import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adjustFormula, CellError, Engine, parseLiteral, renameSheetInFormula, shiftFormula, dropSheetInFormula,
} from '../src/client/sheets/engine.ts';
import { displayOf } from '../src/client/sheets/format.ts';
import { workbookFrom, type Workbook } from '../src/client/sheets/model.ts';

const book = (...tabs: Array<[string, Record<string, string>]>): Workbook => ({
  tabs: tabs.map(([name, cells], i) => ({ id: String(i), name, cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, { v }])) })),
});
const calc = (cells: Record<string, string>, at = 'Z1', formula?: string) => {
  const wb = book(['Sheet1', formula ? { ...cells, [at]: formula } : cells]);
  const engine = new Engine(wb);
  const m = /^([A-Z]+)(\d+)$/.exec(at)!;
  const col = m[1].charCodeAt(0) - 65;
  return engine.value(0, Number(m[2]) - 1, col);
};
const f = (formula: string, cells: Record<string, string> = {}) => calc(cells, 'Z1', formula);
const code = (v: unknown) => (v instanceof CellError ? v.code : v);

test('literals: numbers, percents, currency, dates, booleans and text', () => {
  assert.equal(parseLiteral('42').value, 42);
  assert.equal(parseLiteral('-3.5').value, -3.5);
  assert.equal(parseLiteral('1,234.5').value, 1234.5);
  assert.deepEqual(parseLiteral('15%'), { value: 0.15, hint: { fmt: 'percent', dp: 0 } });
  assert.deepEqual(parseLiteral('$1,200.50'), { value: 1200.5, hint: { fmt: 'currency', dp: 2 } });
  assert.equal(parseLiteral('2026-01-31').hint?.fmt, 'date');
  assert.equal(parseLiteral('true').value, true);
  assert.equal(parseLiteral("'42").value, '42');
  assert.equal(parseLiteral('42', 'text').value, '42');
  assert.equal(parseLiteral('12 apples').value, '12 apples');
  assert.equal(parseLiteral('1,2').value, '1,2');
});

test('arithmetic and precedence', () => {
  assert.equal(f('=1+2*3'), 7);
  assert.equal(f('=(1+2)*3'), 9);
  assert.equal(f('=-2^2'), 4);
  assert.equal(f('=2^3^2'), 64);
  assert.equal(f('=50%*10'), 5);
  assert.equal(f('="a"&1&TRUE'), 'a1TRUE');
  assert.equal(f('=1+1=2'), true);
  assert.equal(f('=A1+A2', { A1: '2', A2: '3' }), 5);
  assert.equal(f('=A1*2', { A1: '$10' }), 20);
  assert.equal(f('=A1+1', {}), 1);
  assert.equal(code(f('=1/0')), '#DIV/0!');
  assert.equal(code(f('=A1+1', { A1: 'hello' })), '#VALUE!');
  assert.equal(code(f('=NOPE(1)')), '#NAME?');
  assert.equal(code(f('=1+')), '#ERROR!');
  assert.equal(code(f('=A1', { A1: '=1/0' })), '#DIV/0!');
});

test('comparison treats text case-insensitively and blanks as empty', () => {
  assert.equal(f('="abc"="ABC"'), true);
  assert.equal(f('=A1=0'), true);
  assert.equal(f('=A1=""'), true);
  assert.equal(f('="b">"a"'), true);
  assert.equal(f('=1<"a"'), true);
});

test('aggregates skip text in ranges', () => {
  const cells = { A1: '1', A2: '2', A3: 'x', A4: '', A5: '4' };
  assert.equal(f('=SUM(A1:A5)', cells), 7);
  assert.equal(f('=SUM(A:A)', cells), 7);
  assert.equal(f('=AVERAGE(A1:A5)', cells), 7 / 3);
  assert.equal(f('=COUNT(A1:A5)', cells), 3);
  assert.equal(f('=COUNTA(A1:A5)', cells), 4);
  assert.equal(f('=MAX(A1:A5, 10)', cells), 10);
  assert.equal(f('=MIN(A1:A5)', cells), 1);
  assert.equal(f('=MEDIAN(1,3,2,4)'), 2.5);
  assert.equal(f('=PRODUCT(A1:A2, 3)', cells), 6);
  assert.equal(f('=SUMPRODUCT(A1:A2, B1:B2)', { A1: '2', A2: '3', B1: '4', B2: '5' }), 23);
});

test('rounding and math', () => {
  assert.equal(f('=ROUND(2.345, 2)'), 2.35);
  assert.equal(f('=ROUND(-2.5)'), -3);
  assert.equal(f('=ROUNDUP(1.21, 1)'), 1.3);
  assert.equal(f('=ROUNDDOWN(1.29, 1)'), 1.2);
  assert.equal(f('=MOD(-1, 3)'), 2);
  assert.equal(f('=INT(-1.5)'), -2);
  assert.equal(f('=ABS(-3)+SQRT(16)+POWER(2,3)'), 15);
  assert.equal(code(f('=SQRT(-1)')), '#NUM!');
});

test('logic and errors', () => {
  assert.equal(f('=IF(A1>1, "big", "small")', { A1: '5' }), 'big');
  assert.equal(f('=IF(FALSE, 1)'), false);
  assert.equal(f('=IFERROR(1/0, "none")'), 'none');
  assert.equal(f('=IFERROR(A1, "none")', { A1: '=1/0' }), 'none');
  assert.equal(f('=AND(TRUE, 1, A1)', { A1: 'TRUE' }), true);
  assert.equal(f('=OR(FALSE, 0)'), false);
  assert.equal(f('=NOT(1)'), false);
  assert.equal(f('=IFS(A1<0,"neg",A1=0,"zero",TRUE,"pos")', { A1: '3' }), 'pos');
  assert.equal(f('=ISBLANK(A1)'), true);
  assert.equal(f('=ISERROR(1/0)'), true);
  assert.equal(f('=ISNUMBER("1")'), false);
  assert.equal(f('=SWITCH(2, 1, "a", 2, "b", "c")'), 'b');
});

test('text functions', () => {
  assert.equal(f('=CONCAT("a", A1:A2)', { A1: 'b', A2: '1' }), 'ab1');
  assert.equal(f('=TEXTJOIN(", ", TRUE, A1:A3)', { A1: 'x', A3: 'z' }), 'x, z');
  assert.equal(f('=LEN("héllo")'), 5);
  assert.equal(f('=UPPER("a")&LOWER("B")&PROPER("hello world")'), 'AbHello World');
  assert.equal(f('=TRIM("  a   b ")'), 'a b');
  assert.equal(f('=LEFT("hello", 2)&RIGHT("hello")&MID("hello", 2, 3)'), 'heoell');
  assert.equal(f('=SUBSTITUTE("a-b-c", "-", "+")'), 'a+b+c');
  assert.equal(f('=SUBSTITUTE("a-b-c", "-", "+", 2)'), 'a-b+c');
  assert.equal(f('=FIND("l", "hello")'), 3);
  assert.equal(f('=SEARCH("L", "hello")'), 3);
  assert.equal(f('=TEXT(1234.5, "#,##0.00")'), '1,234.50');
  assert.equal(f('=TEXT(0.256, "0.0%")'), '25.6%');
  assert.equal(f('=TEXT(DATE(2026,3,4), "yyyy-mm-dd")'), '2026-03-04');
  assert.equal(f('=VALUE("1,000")'), 1000);
  assert.equal(f('="say ""hi"""'), 'say "hi"');
});

test('conditional aggregates', () => {
  const cells = { A1: 'apple', A2: 'pear', A3: 'apple', A4: 'plum', B1: '1', B2: '2', B3: '3', B4: '4' };
  assert.equal(f('=SUMIF(A1:A4, "apple", B1:B4)', cells), 4);
  assert.equal(f('=SUMIF(B1:B4, ">2")', cells), 7);
  assert.equal(f('=COUNTIF(A1:A4, "p*")', cells), 2);
  assert.equal(f('=COUNTIF(A1:A4, "<>apple")', cells), 2);
  assert.equal(f('=AVERAGEIF(A1:A4, "apple", B1:B4)', cells), 2);
  assert.equal(f('=SUMIFS(B1:B4, A1:A4, "p*", B1:B4, ">2")', cells), 4);
  assert.equal(f('=COUNTIFS(A1:A4, "apple", B1:B4, ">1")', cells), 1);
});

test('lookups', () => {
  const cells = { A1: 'a', A2: 'b', A3: 'c', B1: '10', B2: '20', B3: '30' };
  assert.equal(f('=VLOOKUP("b", A1:B3, 2, FALSE)', cells), 20);
  assert.equal(code(f('=VLOOKUP("z", A1:B3, 2, FALSE)', cells)), '#N/A');
  assert.equal(f('=VLOOKUP(25, D1:E3, 2)', { D1: '10', D2: '20', D3: '30', E1: 'x', E2: 'y', E3: 'z' }), 'y');
  assert.equal(f('=INDEX(B1:B3, MATCH("c", A1:A3, 0))', cells), 30);
  assert.equal(f('=INDEX(A1:B3, 2, 2)', cells), 20);
  assert.equal(f('=XLOOKUP("c", A1:A3, B1:B3)', cells), 30);
  assert.equal(f('=XLOOKUP("q", A1:A3, B1:B3, "none")', cells), 'none');
  assert.equal(f('=HLOOKUP("y", D1:F2, 2, FALSE)', { D1: 'x', E1: 'y', F1: 'z', D2: '1', E2: '2', F2: '3' }), 2);
});

test('dates', () => {
  assert.equal(f('=DATE(1900,1,1)'), 2);
  assert.equal(f('=YEAR(A1)&"-"&MONTH(A1)&"-"&DAY(A1)', { A1: '2026-12-18' }), '2026-12-18');
  assert.equal(f('=DAYS("2026-01-10", "2026-01-01")'), 9);
  assert.equal(f('=WEEKDAY(DATE(2026,12,18))'), 6);
  assert.equal(f('=TEXT(EDATE(DATE(2026,1,31), 1), "yyyy-mm-dd")'), '2026-02-28');
});

test('cross-sheet references and circular references', () => {
  const wb = book(['Sheet1', { A1: "='My data'!B2*2", A2: '=A2+1', A3: '=Missing!A1' }], ['My data', { B2: '21' }]);
  const engine = new Engine(wb);
  assert.equal(engine.value(0, 0, 0), 42);
  assert.equal(code(engine.value(0, 1, 0)), '#CIRC!');
  assert.equal(code(engine.value(0, 2, 0)), '#REF!');
});

test('results carry a format hint for display', () => {
  const engine = new Engine(book(['Sheet1', { A1: '=DATE(2026,1,2)', A2: '12.5%', A3: '=A2', A4: '=1/3' }]));
  assert.equal(displayOf(engine.result(0, 0, 0)).text, '2026-01-02');
  assert.equal(displayOf(engine.result(0, 1, 0)).text, '12.5%');
  assert.equal(displayOf(engine.result(0, 2, 0)).text, '12.5%');
  assert.equal(displayOf(engine.result(0, 3, 0)).text, '0.333333333333333');
  assert.equal(displayOf(engine.result(0, 3, 0), { fmt: 'currency' }).text, '$0.33');
  assert.equal(displayOf(engine.result(0, 3, 0), { fmt: 'percent', dp: 1 }).text, '33.3%');
  assert.equal(displayOf({ value: -1234.5 }, { fmt: 'number' }).text, '-1,234.50');
});

test('copying a formula shifts relative references only', () => {
  assert.equal(shiftFormula('=A1+$B$1+$C2+D$3', 2, 1), '=B3+$B$1+$C4+E$3');
  assert.equal(shiftFormula('=SUM(A1:B2)', 1, 0), '=SUM(A2:B3)');
  assert.equal(shiftFormula("=Sheet2!A1+'My tab'!B1", 0, 1), "=Sheet2!B1+'My tab'!C1");
  assert.equal(shiftFormula('=A1', -1, 0), '=#REF!');
  assert.equal(shiftFormula('=SUM(A:A)', 5, 1), '=SUM(B:B)');
  assert.equal(shiftFormula('="A1"&A1', 1, 0), '="A1"&A2');
});

test('inserting and deleting rows and columns keeps references pointing at the same cells', () => {
  const ins = { tab: 'Sheet1', axis: 'row' as const, at: 1, count: 2 };
  assert.equal(adjustFormula('=A1+A2+A5', 'Sheet1', ins), '=A1+A4+A7');
  assert.equal(adjustFormula('=SUM(A1:A3)', 'Sheet1', ins), '=SUM(A1:A5)');
  assert.equal(adjustFormula('=Other!A2', 'Sheet1', ins), '=Other!A2');
  assert.equal(adjustFormula('=Sheet1!A2', 'Other', ins), '=Sheet1!A4');
  const del = { tab: 'Sheet1', axis: 'row' as const, at: 1, count: -2 };
  assert.equal(adjustFormula('=A1+A2+A5', 'Sheet1', del), '=A1+#REF!+A3');
  assert.equal(adjustFormula('=SUM(A1:A5)', 'Sheet1', del), '=SUM(A1:A3)');
  assert.equal(adjustFormula('=SUM(A2:A3)', 'Sheet1', del), '=SUM(#REF!)');
  const delCol = { tab: 'Sheet1', axis: 'col' as const, at: 0, count: -1 };
  assert.equal(adjustFormula('=B1+SUM(A1:C1)+SUM(2:2)', 'Sheet1', delCol), '=A1+SUM(A1:B1)+SUM(2:2)');
});

test('renaming and deleting sheets updates references', () => {
  assert.equal(renameSheetInFormula('=Old!A1+old!B2+A3', 'Old', 'New name'), "='New name'!A1+'New name'!B2+A3");
  assert.equal(dropSheetInFormula('=Old!A1+A3', 'Old'), '=#REF!+A3');
});

test('stored workbooks are read defensively', () => {
  const wb = workbookFrom({ tabs: [{ name: 'A', cells: { A1: { v: '1', s: { b: true, color: 'red', dp: 2.5 } }, ZZZZ1: { v: 'x' }, B2: { v: '' } }, cols: { A: 140, B: 3.5 }, frozenRows: 1 }, 'junk'] });
  assert.equal(wb.tabs.length, 1);
  assert.deepEqual(wb.tabs[0].cells, { A1: { v: '1', s: { b: true } } });
  assert.deepEqual(wb.tabs[0].cols, { A: 140 });
  assert.equal(wb.tabs[0].frozenRows, 1);
  assert.equal(workbookFrom(undefined).tabs.length, 1);
});
