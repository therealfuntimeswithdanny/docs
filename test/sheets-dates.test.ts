import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { tabFromRows } from '../src/client/sheets/csv.ts';
import { localOrder, orderOf, typedDate, withDate } from '../src/client/sheets/dates.ts';
import { CellError, Engine, FUNCTION_NAMES } from '../src/client/sheets/engine.ts';
import { displayOf, valueOf } from '../src/client/sheets/format.ts';
import { FUNCTION_HELP } from '../src/client/sheets/help.ts';
import { type CellStyle, emptyTab, parseAddr, workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import { printHtml } from '../src/client/sheets/print.ts';
import { formatFromCode, workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';

// Times, dates in the order people type them, printing, and the functions for
// dates, ranking and money.

type Cells = Record<string, string | { v: string; s?: CellStyle }>;
const sheet = (cells: Cells, more = {}): Workbook => workbookFrom({ tabs: [{ id: 'a', name: 'S', cells: Object.fromEntries(Object.entries(cells).map(([at, v]) => [at, typeof v === 'string' ? { v } : v])), ...more }] });
const shownIn = (workbook: Workbook, at: string) => { const { row, col } = parseAddr(at)!; return displayOf(new Engine(workbook).result(0, row, col), workbook.tabs[0].cells[at]?.s).text; };
const shown = (formula: string, cells: Cells = {}) => shownIn(sheet({ ...cells, Z1: formula }), 'Z1');
const value = (formula: string, cells: Cells = {}) => { const v = new Engine(sheet({ ...cells, Z1: formula })).value(0, 0, 25); return v instanceof CellError ? v.code : v; };
const near = (formula: string, answer: number, cells: Cells = {}) => { const v = value(formula, cells); assert.ok(typeof v === 'number' && Math.abs(v - answer) < 1e-6 * Math.max(1, Math.abs(answer)), `${formula}: ${v}, not ${answer}`); };

test('times of day and hours', () => {
  for (const [typed, text] of [['14:30', '14:30'], ['9:05', '9:05'], ['09:05', '9:05'], ['9:05 PM', '21:05'], ['9am', '9:00'], ['12:00 am', '0:00'], ['12:15pm', '12:15'], ['8:30:15', '8:30:15'], ['42:15', '42:15'], ['-1:30', '-1:30'], ['13:00 pm', '13:00 pm'], ['9:5', '9:5'], ['9:75', '9:75']]) assert.equal(shownIn(sheet({ A1: typed }), 'A1'), text, typed);
  const day = { A1: '9:00', B1: '17:30', C1: '0:45', D1: '2026-03-05', E1: '2026-03-05 22:00', F1: '2026-03-06 6:30' };
  for (const [formula, text] of [
    ['=B1-A1', '8:30'], ['=B1-A1-C1', '7:45'], ['=(B1-A1)*24', '8.5'], ['=D1+B1', '2026-03-05 17:30'], ['=F1-E1', '8:30'], ['=A1-B1', '-8:30'], ['=HOUR(B1)', '17'], ['=MINUTE(B1)', '30'], ['=SECOND("8:30:15")', '15'],
    ['=TIME(14,30,0)', '14:30'], ['=TIME(23,90,0)', '0:30'], ['=TIMEVALUE("2:30 PM")', '14:30'], ['=IF(B1>TIME(17,0,0),"late","")', 'late'], ['=TEXT(B1,"h:mm AM/PM")', '5:30 PM'], ['=DATEVALUE("14:30")', '#VALUE!'],
  ]) assert.equal(shown(formula, day), text, formula);
  // A week of work goes past a day.
  assert.equal(shown('=SUM(A1:A5)', Object.fromEntries([1, 2, 3, 4, 5].map((r) => [`A${r}`, '8:30']))), '42:30');
  assert.equal(shown('=AVERAGE(A1:A2)', { A1: '8:00', A2: '9:00' }), '8:30');
});

test('a date is read in the order of whoever types it, and kept the same for everyone', () => {
  for (const [typed, order, v, date] of [
    ['5/3/2026', 'dmy', '2026-03-05', 'dmy'], ['5/3/2026', 'mdy', '2026-05-03', 'mdy'], ['31/12/2026', 'mdy', '2026-12-31', 'mdy'], ['12/31/2026', 'dmy', '2026-12-31', 'dmy'],
    ['5/3/26', 'dmy', '2026-03-05', 'dmy'], ['5/3/85', 'dmy', '1985-03-05', 'dmy'], ['5.3.2026', 'dmy', '2026-03-05', 'dmy'], ['05-03-2026', 'dmy', '2026-03-05', 'dmy'],
    ['5 Mar 2026', 'mdy', '2026-03-05', 'long'], ['5th March 2026', 'mdy', '2026-03-05', 'long'], ['March 5, 2026', 'dmy', '2026-03-05', 'long'], ['Sept 5 2026', 'dmy', '2026-09-05', 'long'], ['5-Mar-2026', 'dmy', '2026-03-05', 'long'],
    ['5/3/2026 14:30', 'dmy', '2026-03-05 14:30', 'dmy'], ['5/3/2026 2:30 PM', 'dmy', '2026-03-05 14:30', 'dmy'], ['5/3/2026, 9:00', 'dmy', '2026-03-05 09:00', 'dmy'],
  ] as const) assert.deepEqual(typedDate(typed, order), { v, date }, typed);
  for (const typed of ['2026-03-05', '30/2/2026', '13/13/2026', '1/2', '1.2.26', '1.2.3', '10/2026', 'May 2026', 'Room 5 2026', '=5/3/2026', '5/3/2026 99:99', '555-1234', '12-34-5678', '', '31 Foo 2026']) assert.equal(typedDate(typed, 'dmy'), undefined, typed);
  assert.deepEqual([localOrder('en-GB'), localOrder('en-US'), localOrder('de-DE'), localOrder('ja-JP')], ['dmy', 'mdy', 'dmy', 'dmy']);
});
test('how a date was written stays, and goes on to what’s worked out from it', () => {
  const typed = withDate('5/3/2026', undefined, 'dmy');
  assert.deepEqual(typed, { v: '2026-03-05', s: { date: 'dmy' } });
  assert.equal(shownIn(sheet({ A1: typed }), 'A1'), '05/03/2026');
  assert.equal(shown('=A1+30', { A1: typed }), '04/04/2026');
  assert.equal(shown('=MAX(A1:A2)', { A1: typed, A2: withDate('6/3/2026', undefined, 'dmy') }), '06/03/2026');
  assert.deepEqual(valueOf({ value: 46086, hint: { fmt: 'date', date: 'dmy' } }, { v: '=A1' }), { v: '2026-03-05', s: { fmt: 'date', date: 'dmy' } });
  assert.deepEqual(withDate('5/3/2026', { fmt: 'text' }, 'dmy').v, '5/3/2026');
  assert.deepEqual(withDate('5/3/2026', { fmt: 'date', date: 'long' }, 'dmy').s, { fmt: 'date', date: 'long' });
  assert.deepEqual(withDate('5/3/2026', { fmt: 'number' }, 'dmy').s, { fmt: 'number' });
  // What's already kept as typed still means what it did.
  assert.equal(shownIn(sheet({ A1: '5/3/2026' }), 'A1'), '2026-05-03');
});
test('dates in a file go by the ones that can only be one way around', () => {
  assert.equal(orderOf(['5/3/2026', '25/12/2026'], 'mdy'), 'dmy');
  assert.equal(orderOf(['5/3/2026', '12/25/2026'], 'dmy'), 'mdy');
  assert.equal(orderOf(['25/12/2026', '12/25/2026'], 'dmy'), 'dmy');
  const { tab } = tabFromRows([['Day', 'Paid', 'Note'], ['5/3/2026', '5/3/2026', '=1'], ['25/12/2026', '12/25/2026', '9:30']], emptyTab(), 'mdy');
  assert.deepEqual(['A2', 'B2', 'C2', 'C3', 'A1'].map((at) => tab.cells[at].v), ['2026-03-05', '2026-05-03', "'=1", '9:30', 'Day']);
});

test('times and dates go to Excel and back', () => {
  const bytes = workbookToXlsx(sheet({ A1: '14:30', A2: '42:15', A3: '8:30:15', A4: { v: '2026-03-05', s: { date: 'dmy' } }, A5: { v: '2026-03-05', s: { fmt: 'date', date: 'long' } }, A6: '=A1+A3' }));
  const styles = strFromU8(unzipSync(bytes)['xl/styles.xml']);
  for (const code of ['[h]:mm', '[h]:mm:ss', 'dd/mm/yyyy', 'd mmm yyyy']) assert.ok(styles.includes(`formatCode="${code}"`), code);
  const { cells } = xlsxToTabs(bytes).tabs[0];
  assert.deepEqual(['A1', 'A2', 'A3', 'A4', 'A5'].map((at) => cells[at].v), ['14:30', '42:15', '8:30:15', '2026-03-05', '2026-03-05']);
  assert.deepEqual([cells.A1.s, cells.A4.s, cells.A5.s], [{ fmt: 'time' }, { fmt: 'date', date: 'dmy' }, { fmt: 'date', date: 'long' }]);
  for (const [code, read] of [
    ['h:mm', { fmt: 'time' }], ['h:mm:ss AM/PM', { fmt: 'time' }], ['mm:ss', { fmt: 'time' }], ['[h]:mm', { fmt: 'time' }], ['m/d/yyyy', { fmt: 'date', date: 'mdy' }], ['[$-809]dd/mm/yyyy;@', { fmt: 'date', date: 'dmy' }], ['d-mmm-yy', { fmt: 'date', date: 'long' }],
    ['yyyy-mm-dd hh:mm', { fmt: 'datetime' }], ['dd/mm/yyyy hh:mm', { fmt: 'datetime', date: 'dmy' }], ['mmm-yy', { fmt: 'date' }], ['0.00', { dp: 2 }], ['General', {}], ['0 "hours"', { dp: 0 }], ['#,##0', { fmt: 'number', dp: 0 }],
  ] as const) assert.deepEqual(formatFromCode(code), read, code);
});

test('functions for dates', () => {
  const d = (formula: string) => value(`=TEXT(${formula},"yyyy-mm-dd")`);
  assert.deepEqual([d('EOMONTH(DATE(2026,1,15),0)'), d('EOMONTH(DATE(2026,1,31),1)'), d('EOMONTH(DATE(2024,3,1),-1)'), d('EOMONTH(DATE(2026,12,1),2)')], ['2026-01-31', '2026-02-28', '2024-02-29', '2027-02-28']);
  // 2026-12-25 is a Friday.
  assert.deepEqual([value('=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,31))'), value('=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,31),A1:A1)', { A1: '2026-12-25' }), value('=NETWORKDAYS(DATE(2026,12,31),DATE(2026,12,21))')], [9, 8, -9]);
  assert.deepEqual([d('WORKDAY(DATE(2026,12,24),1)'), d('WORKDAY(DATE(2026,12,28),-1)'), d('WORKDAY(DATE(2026,12,24),0)')], ['2026-12-25', '2026-12-25', '2026-12-24']);
  assert.deepEqual([value('=WEEKNUM(DATE(2026,1,4))'), value('=WEEKNUM(DATE(2026,1,4),2)'), value('=WEEKNUM(DATE(2026,1,5),2)'), value('=ISOWEEKNUM(DATE(2027,1,1))'), value('=ISOWEEKNUM(DATE(2026,1,1))'), value('=WEEKNUM(DATE(2027,1,4),21)')], [2, 1, 2, 53, 1, 1]);
  const between = (unit: string, from = '2024-01-31', to = '2026-03-01') => value(`=DATEDIF("${from}","${to}","${unit}")`);
  assert.deepEqual(['D', 'M', 'Y', 'YM', 'MD', 'YD'].map((unit) => between(unit)), [760, 25, 2, 1, 1, 29]);
  assert.deepEqual([between('Y', '2000-05-20', '2026-05-19'), between('Y', '2000-05-20', '2026-05-20'), between('D', '2026-02-01', '2026-01-01'), between('Q')], [25, 26, '#NUM!', '#NUM!']);
});
test('functions for ranking and matching', () => {
  const cells = { A1: '10', A2: '30', A3: '20', A4: '30', A5: 'x', B1: 'a', B2: 'b', B3: 'a', B4: 'b' };
  for (const [formula, answer] of [
    ['=LARGE(A1:A5,1)', 30], ['=LARGE(A1:A5,3)', 20], ['=LARGE(A1:A5,9)', '#NUM!'], ['=SMALL(A1:A5,2)', 20], ['=RANK(20,A1:A5)', 3], ['=RANK(20,A1:A5,1)', 2], ['=RANK(5,A1:A5)', '#N/A'], ['=MODE(A1:A5)', 30], ['=MODE(1,2)', '#N/A'],
    ['=MAXIFS(A1:A4,B1:B4,"a")', 20], ['=MINIFS(A1:A4,B1:B4,"b")', 30], ['=MAXIFS(A1:A4,B1:B4,"z")', 0], ['=MAXIFS(A1:A4,B1:B3,"a")', '#VALUE!'], ['=PERCENTILE(A1:A4,0.5)', 25], ['=QUARTILE(A1:A4,1)', 17.5], ['=QUARTILE(A1:A4,4)', 30],
    ['=CHOOSE(2,"x","y")', 'y'], ['=CHOOSE(3,"x","y")', '#VALUE!'], ['=CHOOSE(1,5,1/0)', 5], ['=LOOKUP(25,C1:C3,D1:D3)', '#N/A'], ['=STDEV.P(2,4,4,4,5,5,7,9)', 2], ['=VARP(2,4,4,4,5,5,7,9)', 4], ['=SUMSQ(3,4)', 25],
    ['=XLOOKUP(25,A1:A4,B1:B4,"none",-1)', 'a'], ['=XLOOKUP(25,A1:A4,B1:B4,"none",1)', 'b'], ['=XLOOKUP(5,A1:A4,B1:B4,"none",-1)', 'none'], ['=XLOOKUP(20,A1:A4,B1:B4,"none",0)', 'a'], ['=XLOOKUP("b",B1:B4,A1:A4,,0,-1)', 30], ['=XLOOKUP(99,A1:A4,B1:B4,,0)', '#N/A'],
    ['=QUOTIENT(-7,2)', -3], ['=MROUND(7,5)', 5], ['=MROUND(1.3,0.2)', 1.4], ['=EVEN(3)', 4], ['=EVEN(-1)', -2], ['=ODD(2)', 3], ['=ODD(-2)', -3], ['=ODD(3)', 3], ['=FACT(5)', 120], ['=FACT(-1)', '#NUM!'], ['=ISEVEN(4)', true], ['=ISODD(-3)', true],
    ['=CHAR(65)', 'A'], ['=CODE("A")', 65], ['=CLEAN("a"&CHAR(10)&"b")', 'ab'], ['=DEGREES(PI())', 180], ['=ASIN(2)', '#NUM!'],
  ] as const) assert.equal(value(formula, cells), answer, formula);
  assert.equal(value('=LOOKUP(25,A1:A3,B1:B3)', { A1: '10', A2: '20', A3: '30', B1: 'x', B2: 'y', B3: 'z' }), 'y');
});
test('functions for money, against what Excel’s help gives', () => {
  near('=PMT(0.08/12,10,10000)', -1037.0320893591606);
  near('=PMT(0.08/12,10,10000,0,1)', -1030.164327177979);
  near('=PMT(0,10,1000)', -100);
  near('=PV(0.08/12,12*20,500)', -59777.14585118725);
  near('=FV(0.06/12,10,-200,-500,1)', 2581.4033740601362);
  near('=FV(0.12/12,12,-1000)', 12682.503013196976);
  near('=NPER(0.12/12,-100,-1000,10000,1)', 59.67386567429457);
  near('=NPER(0.01,-100,-1000)', -9.57859403981317);
  near('=RATE(4*12,-200,8000)', 0.007701472488246008);
  near('=NPV(0.1,-10000,3000,4200,6800)', 1188.4434123352207);
  const flows = { A1: '-70000', A2: '12000', A3: '15000', A4: '18000', A5: '21000', A6: '26000' };
  near('=IRR(A1:A6)', 0.08663094803653162, flows);
  near('=IRR(A1:A5)', -0.021244848272975403, flows);
  near('=IRR(A1:A3,-0.1)', -0.4435069413347406, flows);
  assert.equal(value('=IRR(A2:A5)', flows), '#NUM!');
});
test('every function has a line of help', () => assert.deepEqual(FUNCTION_NAMES.filter((name) => !FUNCTION_HELP[name]?.[0].startsWith(`${name}(`)), []));

test('a printed sheet has all of its cells, on as many pages as it takes', () => {
  const print = (workbook: Workbook) => printHtml({ title: 'A <b>', workbook, tab: 0, engine: new Engine(workbook) });
  const small = print(sheet({ A1: { v: 'Total', s: { fill: '#fff2a8' } }, B2: '=1+1', C2: '<img src=x>', D9: { v: '', s: { b: true } } }));
  assert.equal(small.wide, false);
  assert.equal(small.html.match(/<tr>/g)!.length, 2);
  assert.ok(small.html.includes('<h1>A &lt;b&gt;</h1>') && small.html.includes('&lt;img src=x&gt;') && !small.html.includes('<img'));
  assert.ok(small.html.includes('color:#1f1f1f'));
  // The first row at the top of each page, and column A beside the others.
  const wide = print(sheet(Object.fromEntries(Array.from({ length: 40 }, (_, c) => [`${c < 26 ? '' : 'A'}${String.fromCharCode(65 + c % 26)}2`, `n${c}`])), { frozenRows: 1, frozenCols: 1 }));
  assert.equal(wide.wide, true);
  const parts = wide.html.split('<section').length - 1;
  assert.ok(parts > 1);
  assert.equal(wide.html.match(/>n0</g)!.length, parts);
  for (let c = 1; c < 40; c += 1) assert.equal(wide.html.match(new RegExp(`>n${c}<`, 'g'))!.length, 1);
  assert.equal(wide.html.match(/<thead>/g)!.length, parts);
  const merged = print(sheet({ A1: 'Head', A3: 'x', C4: 'end' }, { merges: ['A1:C1', 'A3:B4'] })).html;
  assert.ok(merged.includes('<td colspan="3">Head</td>') && merged.includes('<td rowspan="2" colspan="2">x</td>'));
  assert.equal(merged.match(/<td/g)!.length, 1 + 3 + 2 + 1);
  assert.equal(print(sheet({})).html, '<h1>A &lt;b&gt;</h1>');
});
