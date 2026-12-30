import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CellError, Engine } from '../src/client/sheets/engine.ts';
import { displayOf } from '../src/client/sheets/format.ts';
import type { CellStyle, Workbook } from '../src/client/sheets/model.ts';

// What other spreadsheets answer, for what used to come out wrong here.

const sheet = (cells: Record<string, string>): Workbook => ({ tabs: [{ id: 'a', name: 'S', cells: Object.fromEntries(Object.entries(cells).map(([at, v]) => [at, { v }])) }] });
const shown = (v: unknown) => (v instanceof CellError ? v.code : v);
const f = (formula: string, cells: Record<string, string> = {}) => shown(new Engine(sheet({ ...cells, Z1: formula })).value(0, 0, 25));
const all = (cases: Array<[string, unknown]>, cells?: Record<string, string>) => { for (const [formula, answer] of cases) assert.equal(f(formula, cells), answer, formula); };
const text = (value: string, pattern: string) => f(`=TEXT(${value}, "${pattern.replace(/"/g, '""')}")`);

test('months later is the same day, or the last one of a shorter month', () => {
  const day = (formula: string) => f(`=TEXT(${formula}, "yyyy-mm-dd")`);
  assert.equal(day('EDATE(DATE(2026,1,31), 1)'), '2026-02-28');
  assert.equal(day('EDATE(DATE(2024,1,31), 1)'), '2024-02-29');
  assert.equal(day('EDATE(DATE(2024,2,29), 12)'), '2025-02-28');
  assert.equal(day('EDATE(DATE(2026,3,31), -1)'), '2026-02-28');
  assert.equal(day('EDATE(DATE(2026,1,15), 13)'), '2027-02-15');
  assert.equal(day('EDATE(DATE(2026,12,31), 2)'), '2027-02-28');
});

test('multiples come out as people write them', () => all([
  ['=FLOOR(0.7, 0.1)', 0.7], ['=FLOOR(1.15, 0.05)', 1.15], ['=FLOOR(7, 2)', 6], ['=FLOOR(-2.5, 2)', -4], ['=FLOOR(-2.5, -2)', -2], ['=FLOOR(0, 0)', 0],
  ['=CEILING(0.3, 0.1)', 0.3], ['=CEILING(6.6, 1.1)', 6.6], ['=CEILING(-2.5, 2)', -2], ['=CEILING(-2.5, -2)', -4], ['=CEILING(5, 0)', 0],
  ['=FLOOR(2.5, -2)', '#NUM!'], ['=CEILING(2.5, -2)', '#NUM!'], ['=FLOOR(5, 0)', '#DIV/0!'],
  ['=MOD(0.3, 0.1)', 0], ['=MOD(1, 0.1)', 0], ['=MOD(-7, 3)', 2], ['=MOD(7, -3)', -2], ['=MOD(5.5, 2)', 1.5],
  ['=INT(4.35*100)', 435], ['=INT(-1.5)', -2], ['=LOG(1000)', 3], ['=LOG(125, 5)', 3], ['=0^-1', '#DIV/0!'], ['=POWER(0, -1)', '#DIV/0!'],
]));

test('numbers that read the same are the same', () => {
  all([
    ['=0.1+0.2=0.3', true], ['=0.1+0.2>0.3', false], ['=0.1+0.2<=0.3', true], ['=0.1+0.2<>0.3', false], ['=1.1*3=3.3', true], ['=IF(0.1*3=0.3, "y", "n")', 'y'],
    ['=1=1.0000001', false], ['=0.1+0.2-0.3', 0], ['=SUM(0.1, 0.2, -0.3)', 0], ['=1e20+1-1e20', 0], ['=1e-20+1e-20', 2e-20], ['=1e-20-1e-21=9e-21', true],
  ]);
  const cells = { A1: '=0.1+0.2', A2: '5', B1: 'found' };
  assert.equal(f('=COUNTIF(A1:A2, 0.3)', cells), 1);
  assert.equal(f('=COUNTIF(A1:A2, "=0.3")', cells), 1);
  assert.equal(f('=VLOOKUP(0.3, A1:B2, 2, FALSE)', cells), 'found');
  assert.equal(f('=MATCH(0.3, A1:A2, 0)', cells), 1);
  assert.equal(f('=SUMPRODUCT(A1:A2, A1:A2)', { A1: '2', A2: '3' }), 13);
  assert.equal(f('=SUMIFS(A1:A2, A1:A2, ">2")', { A1: '2', A2: '3' }), 3);
});

test('TEXT: digits', () => {
  for (const [value, pattern, answer] of [
    ['1234.5', '#,##0.00', '1,234.50'], ['5', '000', '005'], ['0', '#', ''], ['1234.5', '0.##', '1234.5'], ['12', '0.##', '12.'], ['0.5', '#.00', '.50'], ['1.5', '.00', '1.50'],
    ['1.005', '0.00', '1.01'], ['2.675', '0.00', '2.68'], ['-1234.5', '0', '-1235'], ['999.996', '#,##0.00', '1,000.00'], ['-0.001', '0.00', '0.00'], ['-5', '$0.00', '-$5.00'],
    ['0.256', '0.0%', '25.6%'], ['1234567', '0.0,,', '1.2'], ['12345', '#,##0,', '12'], ['1500', '0.0,"K"', '1.5K'], ['1234567', '#,###', '1,234,567'], ['7', '???', '  7'],
    ['12345', '0.00E+00', '1.23E+04'], ['0.00012', '0.0E-00', '1.2E-04'], ['9.99', '0.0E+00', '1.0E+01'], ['5551234567', '(000) 000-0000', '(555) 123-4567'],
    ['5', '0 "apples"', '5 apples'], ['5', '0 \\k\\g', '5 kg'], ['5', '0.00 €', '5.00 €'], ['5', '[Red]0', '5'], ['5', '0_)', '5 '], ['1234.5', 'General', '1234.5'], ['5', '', ''],
  ]) assert.equal(text(value, pattern), answer, `${value} as ${pattern}`);
});

test('TEXT: above, below and at zero, and text', () => {
  for (const [value, pattern, answer] of [
    ['-5', '0;(0)', '(5)'], ['5', '0;(0)', '5'], ['0', '0;(0)', '0'], ['0', '0;-0;"zero"', 'zero'], ['-5', '0;;', ''], ['1500', '[>=1000]0.0,"K";0', '1.5K'], ['500', '[>=1000]0.0,"K";0', '500'],
    ['"abc"', '0', 'abc'], ['"abc"', '@', 'abc'], ['"abc"', '0;-0;0;"to: "@', 'to: abc'], ['"5"', '000', '005'], ['5', '@', '5'], ['TRUE', '0', 'TRUE'], ['A1', '0', '0'],
  ]) assert.equal(text(value, pattern), answer, `${value} as ${pattern}`);
  assert.equal(f('=TEXT(1/0, "0")'), '#DIV/0!');
});

test('TEXT: dates and times', () => {
  const half2 = '46086.604166667', day = 'DATE(2026,3,5)';
  for (const [value, pattern, answer] of [
    [day, 'd mmmm yyyy', '5 March 2026'], [day, 'dddd, mmm d', 'Thursday, Mar 5'], [day, 'dd/mm/yy', '05/03/26'], [day, 'mmmmm', 'M'], [day, '"Due" d mmm', 'Due 5 Mar'], ['"2026-03-05"', 'mmm d', 'Mar 5'],
    [half2, 'h:mm AM/PM', '2:30 PM'], [half2, 'hh:mm', '14:30'], [half2, 'mm:ss', '30:00'], [half2, 'yyyy-mm-dd h:mm:ss', '2026-03-05 14:30:00'], [half2, 'mm/dd hh:mm', '03/05 14:30'],
    ['0', 'h AM/PM', '12 AM'], ['0.5', 'h AM/PM', '12 PM'], ['1.5', '[h]:mm', '36:00'], ['0.0423611', '[mm]:ss', '61:00'], ['45000.999', 'hh:mm:ss', '23:58:34'], ['0.00001', 's.00', '0.86'],
  ]) assert.equal(text(value, pattern), answer, `${value} as ${pattern}`);
});

test('cells round the way people do', () => {
  const cell = (v: string, s: object) => displayOf(new Engine({ tabs: [{ id: 'a', name: 'S', cells: { A1: { v, s } } }] } as Workbook).result(0, 0, 0), s).text;
  assert.equal(cell('1.005', { fmt: 'number' }), '1.01');
  assert.equal(cell('-1234.565', { fmt: 'currency' }), '-$1,234.57');
  assert.equal(cell('-0.001', { fmt: 'currency' }), '$0.00');
  assert.equal(cell('0.12345', { fmt: 'percent', dp: 1 }), '12.3%');
  assert.equal(cell('-2.5', { dp: 0 }), '-3');
});

// Going down column A, each cell made from the one above.
const chain = (n: number, next: (i: number) => string, first = '1') => sheet(Object.fromEntries([['A1', first], ...Array.from({ length: n - 1 }, (_, i) => [`A${i + 2}`, next(i + 1)] as const)]));

test('a chain of formulas can be as long as a sheet', () => {
  const started = Date.now();
  assert.equal(new Engine(chain(50_000, (i) => `=A${i}+1`)).value(0, 49_999, 0), 50_000);
  assert.equal(new Engine(chain(5000, (i) => `=IF(ISNUMBER(A${i}), IFERROR(A${i}, 0) + 1, "lost")`)).value(0, 4999, 0), 5000);
  assert.equal(new Engine(chain(3000, (i) => `=SUM(A${i}, 1)`)).value(0, 2999, 0), 3000);
  // Asked for from the far end first, and a total of all of it.
  const up = sheet({ B1: '=SUM(A1:A3000)', A3000: '1', ...Object.fromEntries(Array.from({ length: 2999 }, (_, i) => [`A${i + 1}`, `=A${i + 2}`])) });
  assert.equal(new Engine(up).value(0, 0, 1), 3000);
  // Long formulas on top of that.
  const long = Array(150).fill('(').join('') + '1' + Array(150).fill('+0)').join('');
  assert.equal(new Engine(chain(400, (i) => `=A${i}+${long}`)).value(0, 399, 0), 400);
  assert.ok(Date.now() - started < 15_000);
});

const GRID = { A1: '1', A2: '2', A3: '3', B1: '10', B2: '20', B3: '30' };

test('a position with a fraction is the one before it', () => {
  for (const [formula, answer] of [
    ['=INDEX(A1:A3, 1.5)', 1], ['=INDEX(A1:A2, 3/2)', 1], ['=INDEX(A1:B3, 2.9, 2.1)', 20], ['=INDEX(A1:B1, 2.5)', 10], ['=INDEX(A1:A3, 0.3/0.1)', 3],
    ['=INDEX(A1:A3, 3.5)', 3], ['=INDEX(A1:A3, 4.5)', '#REF!'], ['=INDEX(A1:A3, -1.5)', '#REF!'],
    ['=VLOOKUP(2, A1:B3, 1.5, FALSE)', 2], ['=VLOOKUP(2, A1:B3, 2.5, FALSE)', 20], ['=VLOOKUP(2, A1:B3, 0.5, FALSE)', '#REF!'], ['=VLOOKUP(2, A1:B3, 3.5, FALSE)', '#REF!'],
    ['=HLOOKUP(10, A1:B3, 1.5, FALSE)', 10], ['=HLOOKUP(10, A1:B3, 2.5, FALSE)', 20], ['=HLOOKUP(10, A1:B3, 0.5, FALSE)', '#REF!'],
  ] as Array<[string, unknown]>) assert.equal(f(formula, GRID), answer, formula);
});

test('INDEX: 0 is all the rows or columns', () => {
  for (const [formula, answer] of [
    ['=INDEX(A1:B3, 0, 0)', 1], ['=SUM(INDEX(A1:B3, 0, 0))', 66], ['=ROWS(INDEX(A1:B3, 0, 0))', 3], ['=COLUMNS(INDEX(A1:B3, 0, 0))', 2], ['=SUM(INDEX(A1:B3, 0))', 66],
    ['=SUM(INDEX(A1:A3, 0))', 6], ['=SUM(INDEX(A1:B1, 0))', 11], ['=SUM(INDEX(A1:B3, 0, 2))', 60], ['=SUM(INDEX(A1:B3, 2, 0))', 22], ['=SUM(INDEX(A1:B3, 0.5, 0.5))', 66],
  ] as Array<[string, unknown]>) assert.equal(f(formula, GRID), answer, formula);
});

test('a formula that goes wrong in a way nobody planned for is only an error in its cell', () => {
  // There's no month to name: working this out throws something that isn't a cell's error.
  const broken = '=TEXT(1E+300, "mmm")';
  const engine = new Engine(sheet({ A1: broken, A2: '=A1', A3: '=IFERROR(A1, "caught")', A4: '=SUM(A1:A1)', A5: '=1+1', A6: `=IF(TRUE, ${broken.slice(1)})` }));
  const column = () => Array.from({ length: 6 }, (_, row) => shown(engine.value(0, row, 0)));
  const answers = ['#ERROR!', '#ERROR!', 'caught', '#ERROR!', 2, '#ERROR!'];
  assert.deepEqual(column(), answers);
  assert.equal(displayOf(engine.result(0, 0, 0)).text, '#ERROR!');
  // Nothing of it is left over for the next time.
  engine.reset();
  assert.deepEqual(column(), answers);
  // Further from the cell asked for than is worked out in one go.
  assert.equal(shown(new Engine(chain(300, (i) => `=A${i}`, broken)).value(0, 299, 0)), '#ERROR!');
});

test('an error, or a date, goes all the way down a long chain', () => {
  assert.equal(shown(new Engine(chain(2000, (i) => `=A${i}+1`, '=1/0')).value(0, 1999, 0)), '#DIV/0!');
  const dates = new Engine(chain(2000, (i) => `=A${i}`, '=DATE(2026,3,5)'));
  assert.equal(displayOf(dates.result(0, 1999, 0)).text, '2026-03-05');
});

test('a circle is still found, however long', () => {
  for (const n of [2, 50, 99, 100, 101, 102, 250, 3000]) {
    const engine = new Engine(chain(n, (i) => `=A${i}+1`, `=A${n}+1`));
    for (const at of [0, Math.floor(n / 2), n - 1]) assert.equal(shown(engine.value(0, at, 0)), '#CIRC!', `${n} long, at ${at}`);
  }
  // One that hangs off a circle, and one that never needs its circular part.
  const engine = new Engine(sheet({ A1: '=B1', B1: '=A1', C1: '=A1+1', D1: '=IF(TRUE, 1, D1)' }));
  assert.deepEqual([shown(engine.value(0, 0, 2)), engine.value(0, 0, 3)], ['#CIRC!', 1]);
});

test('a blank cell counts for nothing, whatever way it is given', () => all([
  ['=AVERAGE(A1, A2, A3)', 6], ['=MIN(A1, A2, A3)', 4], ['=MAX(A2, A3)', 8], ['=PRODUCT(A1, A2, A3)', 32], ['=COUNT(A1, A2, A3)', 2],
  ['=SUM(A1, B1)', 4], ['=AVERAGE(A1, B1)', 4], ['=SUM(A1, 2, "3")', 9], ['=SUM(A1, "x")', '#VALUE!'], ['=SUM(A1, C1)', '#DIV/0!'],
], { A1: '4', A3: '8', B1: 'text', C1: '=1/0' }));

test('amounts keep the currency they were typed in', () => {
  const show = (v: string, s?: CellStyle) => { const book = sheet({ A1: v }); if (s) book.tabs[0].cells.A1.s = s; const e = new Engine(book); return displayOf(e.result(0, 0, 0), s).text; };
  assert.deepEqual(['£5', '€1,234.5', '¥700', '$5', '-£5'].map((v) => show(v)), ['£5', '€1,234.5', '¥700', '$5', '-£5']);
  assert.equal(show('5', { fmt: 'currency', cur: '£' }), '£5.00');
  assert.equal(show('5', { fmt: 'currency' }), '$5.00');
});
