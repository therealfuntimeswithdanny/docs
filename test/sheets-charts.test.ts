import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { cut, drawChart, type Look, slicesOf, ticksFor } from '../src/client/charts/draw.ts';
import { applyOps, cloneSheet, diff, inverse, type Op, opsFrom, over, type Sheet, sheetFrom, sumOf } from '../src/client/sheets/changes.ts';
import { blockAround, chartData, chartSummary, readingOf } from '../src/client/sheets/chartData.ts';
import { cellsFrom, cellsText } from '../src/client/sheets/chartPanel.ts';
import { Engine } from '../src/client/sheets/engine.ts';
import { addr, type Chart, CHART_KINDS, chartsOf, emptyTab, MAX_CHARTS, newChartId, type Tab, workbookFrom } from '../src/client/sheets/model.ts';
import { deleteCols, deleteRows, deleteTab, duplicateTab, insertCols, insertRows, renameTab, sortRange } from '../src/client/sheets/ops.ts';
import { withoutNumbers, withoutResponses } from '../src/client/sheets/template.ts';
import { workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';
import { parseXml } from '../src/client/sheets/xml.ts';
import { packedWorkbook } from '../src/shared/packedSheet.ts';

const QUARTERS = [['Region', 'Q1', 'Q2'], ['North', '$1,200', '$1,800'], ['South', '$900', ''], ['West', '12%', '=B2/2']];
const tabOf = (rows: string[][], id = 'a', name = 'Sales'): Tab => ({ ...emptyTab(name), id, cells: Object.fromEntries(rows.flatMap((row, r) => row.flatMap((v, c) => (v ? [[addr(r, c), { v }]] : [])))) });
const chart = (more: Partial<Chart> = {}): Chart => ({ kind: 'column', tab: 'a', cells: 'A1:C4', row: 5, col: 3, x: 10, y: 4, w: 480, h: 300, heads: true, names: true, ...more });
const sheet = (charts: Record<string, Chart>, rows = QUARTERS): Sheet => ({ title: '', tabs: [{ ...tabOf(rows), charts }, tabOf([['x', '1']], 'b', 'Notes')] });
const read = (rows: string[][], more: Partial<Chart> = {}) => { const wb = { tabs: [tabOf(rows)] }; return chartData(wb, new Engine(wb), chart({ cells: `A1:${'ABCDEFGHIJKLMN'[rows[0].length - 1]}${rows.length}`, ...more })); };
const LOOK: Look = { surface: '#fff', text: '#111', muted: '#555', grid: '#eee', axis: '#ccc', colors: ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006', '#000007', '#000008'], on: ['#fff'] };

test('a chart is kept as it was, and nonsense is left out', () => {
  const full = chart({ title: 'Sales', byRow: true, noKey: true, values: true, stacked: true, smooth: true, colors: ['', '#ff0000'] });
  const stored = JSON.parse(JSON.stringify({ tabs: [{ id: 'a', name: 'Sales', cells: {}, charts: { c1: full } }] }));
  assert.deepEqual(workbookFrom(stored).tabs[0].charts, { c1: full });
  assert.deepEqual(workbookFrom(packedWorkbook(stored)).tabs[0].charts, { c1: full });
  const bad = {
    no1: { ...full, kind: 'gauge' }, no2: { ...full, cells: 'nowhere' }, no3: { ...full, w: 12.5 }, no4: { ...full, row: -1 }, no5: null, no6: 'x', 'NO"7': full, constructor: full, no8: { ...full, w: 1e9 },
    ok: { ...full, title: ` ${'long '.repeat(90)}`, colors: ['red', '"><script>', '#ABCDEF', ''], extra: 1, heads: 'yes' },
  };
  const { charts } = workbookFrom({ tabs: [{ id: 'a', name: 'A', cells: {}, charts: bad }] }).tabs[0];
  assert.deepEqual(Object.keys(charts!), ['ok']);
  assert.deepEqual(charts!.ok.colors, ['', '', '#abcdef']);
  assert.equal(charts!.ok.title!.length, 200);
  assert.ok(!('extra' in charts!.ok) && !('heads' in charts!.ok));
  assert.equal(workbookFrom({ tabs: [{ id: 'a', name: 'A', cells: {}, charts: [] }] }).tabs[0].charts, undefined);
  const lots = Object.fromEntries(Array.from({ length: MAX_CHARTS + 5 }, (_, i) => [`c${i}`, full]));
  assert.equal(Object.keys(workbookFrom({ tabs: [{ id: 'a', name: 'A', cells: {}, charts: lots }] }).tabs[0].charts!).length, MAX_CHARTS);
  // However a host orders them, those made later are on top.
  const [one, two] = [newChartId(), `z${newChartId()}`];
  assert.deepEqual(chartsOf({ ...emptyTab(), charts: { [two]: full, [one]: full } }).map(([id]) => id), [one, two]);
});

test('its cells and its place move with rows and columns', () => {
  const wb = sheet({ c: chart() });
  const now = () => { const { cells, row, col } = wb.tabs[0].charts!.c; return [cells, row, col]; };
  const other = () => { wb.tabs[1].charts = { d: chart({ row: 1 }) }; return wb.tabs[1].charts.d; };
  other();
  const was = wb.tabs[0].charts!.c;
  insertRows(wb, 0, 2, 2);
  assert.deepEqual(now(), ['A1:C6', 7, 3]);
  assert.equal(was.cells, 'A1:C4', 'the one shared with copies is left alone');
  assert.deepEqual([wb.tabs[1].charts!.d.cells, wb.tabs[1].charts!.d.row], ['A1:C6', 1], 'on another sheet only its cells move');
  deleteRows(wb, 0, 2, 2);
  insertCols(wb, 0, 0, 1);
  assert.deepEqual(now(), ['B1:D4', 5, 4]);
  deleteCols(wb, 0, 0, 1);
  deleteRows(wb, 0, 5, 3);
  assert.deepEqual(now(), ['A1:C4', 5, 3], 'its own row deleted, it stays about there');
  deleteRows(wb, 0, 0, 4);
  assert.deepEqual(now(), ['', 1, 3]);
  assert.match(chartData(wb, new Engine(wb), wb.tabs[0].charts!.c).empty!, /were deleted/);
  insertRows(wb, 0, 0, 1);
  assert.equal(now()[0], '');
});

test('sheets copied, renamed, sorted and deleted', () => {
  const wb = sheet({ c: chart(), n: chart({ tab: 'b', cells: 'A1:B1' }) });
  const copy = wb.tabs[duplicateTab(wb, 0)];
  assert.equal(copy.charts!.c.tab, copy.id, 'a copy shows its own cells');
  assert.equal(copy.charts!.n.tab, 'b', 'or the other sheet it showed');
  renameTab(wb, 0, 'Income');
  assert.equal(chartData(wb, new Engine(wb), wb.tabs[0].charts!.c).cats[0], 'North');
  sortRange(wb, 0, { r1: 1, r2: 3, c1: 0, c2: 2 }, 0, false, new Engine(wb));
  assert.deepEqual(chartData(wb, new Engine(wb), wb.tabs[0].charts!.c).cats, ['West', 'South', 'North']);
  deleteTab(wb, 2);
  assert.match(chartData(wb, new Engine(wb), copy.charts!.n).empty!, /was deleted/);
});

test('what it shows', () => {
  const data = read(QUARTERS);
  assert.deepEqual(data.cats, ['North', 'South', 'West']);
  assert.deepEqual(data.series.map((s) => [s.name, s.values]), [['Q1', [1200, 900, 0.12]], ['Q2', [1800, undefined, 600]]]);
  assert.equal(data.write(1500), '$1,500');
  assert.equal(data.write(-2_500_000), '-$2.5M');
  assert.equal(data.written(0, 2), '12%');
  assert.equal(chartSummary(chart({ title: 'T' }), data), 'T. Column chart of Q1 and Q2, 3 values each, from A1:C4. Q1: lowest 12%, highest $1,200.');
  const rows = read(QUARTERS, { byRow: true });
  assert.deepEqual([rows.cats, rows.series.map((s) => s.name)], [['Q1', 'Q2'], ['North', 'South', 'West']]);
  assert.deepEqual(read([['1', '2'], ['3', '4']], { heads: undefined, names: undefined }).series.map((s) => s.name), ['Series 1', 'Series 2']);
  // Whole columns stop where the numbers do, and rows for later don't count.
  const wb = { tabs: [tabOf(QUARTERS)] };
  assert.equal(chartData(wb, new Engine(wb), chart({ cells: 'A1:C50000' })).cats.length, 3);
  assert.deepEqual(read([['', 'v'], ['a', '1'], ['b', ''], ['', '3'], ['', '']]).series[0].values, [1, undefined, 3]);
  // Columns without a number are passed over; errors and words are gaps.
  assert.deepEqual(read([['', 'Note', 'v'], ['a', 'hm', '1'], ['b', 'ok', '=1/0'], ['c', '', 'n/a'], ['d', '', '4']]).series.map((s) => [s.name, s.values]), [['v', [1, undefined, undefined, 4]]]);
  const wide = read([['', ...'abcdefghij'], ['x', ...'1234567890'], ['y', ...'1234567890']]);
  assert.equal(wide.series.length, 8);
  assert.ok(wide.more && !data.more);
  const long = read([['', 'v'], ...Array.from({ length: 1500 }, (_, i) => [`r${i}`, String(i)])]);
  assert.ok(long.more && long.cats.length === 1000);
  const none = read([['a', 'b'], ['c', 'd']]);
  assert.match(drawChart(none, 400, 300, LOOK), /no numbers to show yet/);
});

test('how cells are read to start with', () => {
  const as = (rows: string[][]) => { const wb = { tabs: [tabOf(rows)] }; const { dates, ...reading } = readingOf(0, new Engine(wb), { r1: 0, c1: 0, r2: rows.length - 1, c2: rows[0].length - 1 }); return Object.keys(reading).concat(dates ? 'dates' : []).join(); };
  assert.equal(as([['Region', 'Q1', 'Q2', 'Q3'], ['North', '1', '2', '3'], ['South', '4', '5', '6']]), 'heads,names,byRow');
  assert.equal(as([['Region', 'Sales'], ['North', '1'], ['South', '4']]), 'heads,names');
  assert.equal(as([['Year', 'Sales'], ['2024', '1'], ['2025', '4']]), 'heads,names');
  assert.equal(as([['', '2024', '2025'], ['North', '1', '3'], ['South', '4', '3'], ['West', '4', '3']]), 'heads,names');
  assert.equal(as([['1', '2'], ['3', '4']]), '');
  assert.equal(as([['Price', 'Weight'], ['3', '4'], ['5', '6'], ['5', '9']]), 'heads');
  assert.equal(as([['Sales'], ['3'], ['5']]), 'heads');
  assert.equal(as([['Day', 'v'], ...Array.from({ length: 9 }, (_, i) => [`2026-01-0${i + 1}`, String(i)])]), 'heads,names,dates');
  assert.equal(as([['5']]), '');
  const tab = tabOf([['', '', ''], ['', 'a', '1'], ['', 'b', '2'], ['', '', ''], ['', '', '9']]);
  assert.deepEqual(blockAround(tab, 2, 2), { r1: 1, r2: 2, c1: 1, c2: 2 });
  assert.deepEqual(blockAround(tab, 1, 0), { r1: 1, r2: 2, c1: 1, c2: 2 }, 'from beside it');
  assert.deepEqual(blockAround(tab, 20, 20), { r1: 1, r2: 4, c1: 1, c2: 2 }, 'or all there is');
  assert.equal(blockAround(emptyTab(), 0, 0), undefined);
});

test('cells as they are typed', () => {
  const wb = { tabs: [emptyTab('Sales'), { ...emptyTab('It\u2019s 24'), id: 'b' }, { ...emptyTab('Old'), id: 'c' }] };
  const [{ id }] = wb.tabs;
  assert.deepEqual(cellsFrom(' b2 : $a$9', wb, id), { tab: id, cells: 'A2:B9' });
  assert.deepEqual(cellsFrom('B2', wb, id), { tab: id, cells: 'B2:B2' });
  assert.deepEqual(cellsFrom('\'It\u2019s 24\'!A1:B2', wb, id), { tab: 'b', cells: 'A1:B2' });
  assert.deepEqual(cellsFrom('old!C:A', wb, id), { tab: 'c', cells: 'A1:C50000' });
  for (const bad of ['', 'nope', 'Gone!A1:B2', 'A0:B2', 'ZZZ:ZZZ', 'A1:B2:C3']) assert.equal(cellsFrom(bad, wb, id), undefined, bad);
  const shown = chart({ tab: 'b', cells: 'A1:B2' });
  assert.deepEqual(cellsFrom(cellsText(shown, wb, id), wb, id), { tab: 'b', cells: 'A1:B2' });
  assert.equal(cellsText(chart({ tab: id, cells: 'B2:B2' }), wb, id), 'B2');
});

test('drawing: every kind, at any size, says nothing that could be markup', () => {
  const evil = [['', '<img src=x>', 'b"\'&'], ['<script>', '5', '-3'], ['</svg>', '0', '7'], ['c', '', '1e9']];
  for (const kind of CHART_KINDS) for (const [w, h] of [[160, 120], [480, 300], [2000, 1500]]) for (const flags of [{}, { stacked: true, values: true, smooth: true }]) {
    for (const rows of [evil, QUARTERS, [['', 'v'], ['a', '0']], [['', 'v'], ['a', '-5'], ['b', '-5']], [['', 'v'], ['a', '1234567890123456'], ['b', '1234567890123457']], [['', 'v'], ['a', '1e308'], ['b', '-1e308'], ['c', '5']], [['1', '2']]]) {
      const svg = drawChart(read(rows, { kind, title: '<b>&"', ...flags }), w, h, LOOK);
      assert.ok(!/NaN|Infinity|undefined/.test(svg), `${kind} ${w} ${JSON.stringify(rows)}: ${/.{40}(NaN|Infinity|undefined).{20}/.exec(svg)?.[0]}`);
      assert.ok(!/<(?!\/?(path|rect|circle|text)\b)/.test(svg), kind);
      assert.ok(!/ (width|height|r)="-/.test(svg), kind);
    }
  }
  assert.deepEqual(ticksFor(0, 2400), [0, 500, 1000, 1500, 2000, 2500]);
  assert.deepEqual(ticksFor(-3, 7, 5), [-4, -2, 0, 2, 4, 6, 8]);
  assert.deepEqual(ticksFor(1010, 1030, 4, 1 / 6), [1010, 1015, 1020, 1025, 1030]);
  assert.deepEqual(ticksFor(0, 0), [0, 1]);
  assert.equal(cut('Modern Standard Arabic', 60).endsWith('…'), true);
  const pie = read([['', 'v'], ...Array.from({ length: 12 }, (_, i) => [`n${i}`, String(12 - i)])], { kind: 'pie' });
  const slices = slicesOf(pie, 8);
  assert.deepEqual([slices.length, slices[7].name, slices[7].value, slices[7].from], [8, 'Other (5)', 15, [7, 8, 9, 10, 11]]);
  assert.match(drawChart(read([['', 'v'], ['a', '-1']], { kind: 'pie' }), 300, 200, LOOK), /above zero/);
});

const same = (a: Sheet, b: Sheet) => { if (sumOf(a) !== sumOf(b)) assert.deepEqual(a, b); };
const after = (start: Sheet, ...lists: Op[][]) => { const end = cloneSheet(start); for (const list of lists) applyOps(end, list); return end; };
const sent = (ops: Op[]) => opsFrom(JSON.parse(JSON.stringify(ops)));

test('two people change the same chart', () => {
  const start = sheet({ c: chart() });
  const edit = (parts: Partial<Chart>) => { const next = cloneSheet(start); next.tabs[0].charts = { c: { ...next.tabs[0].charts!.c, ...parts } }; return sent(diff(start, next)); };
  const [title, moved] = [edit({ title: 'Costs' }), edit({ x: 50, w: 600 })];
  assert.deepEqual(title, [{ t: 'tab', tab: 'a', charts: { c: { title: 'Costs' } } }], 'only what changed is sent');
  const both = after(start, title, moved).tabs[0].charts!.c;
  assert.deepEqual([both.title, both.x, both.w], ['Costs', 50, 600], 'both are kept');
  // One gives it other cells while the other adds a row above them.
  const cells = edit({ cells: 'A2:B4' });
  const row: Op[] = [{ t: 'shift', tab: 'a', name: 'Sales', axis: 'row', at: 0, count: 1 }];
  const [mine, theirs] = over(cells, row);
  same(after(start, row, mine), after(start, cells, theirs));
  assert.equal(after(start, row, mine).tabs[0].charts!.c.cells, 'A3:B5');
  // The same from a chart on another sheet, and one on a sheet being added.
  const far = cloneSheet(start);
  far.tabs[1].charts = { d: chart() };
  far.tabs.push({ ...emptyTab('New'), id: 'n', charts: { e: chart() } });
  const made = after(start, row, over(sent(diff(start, far)), row)[0]);
  assert.deepEqual([made.tabs[1].charts!.d.cells, made.tabs[1].charts!.d.row, made.tabs[2].charts!.e.cells], ['A2:C5', 5, 'A2:C5']);
  // Changing one that someone deleted doesn't bring half of it back.
  const gone = cloneSheet(start);
  delete gone.tabs[0].charts;
  assert.equal(after(start, sent(diff(start, gone)), title).tabs[0].charts, undefined);
  // Taking away what it can do without, and undoing that.
  const styled = after(start, edit({ title: 'T', colors: ['#112233'], stacked: true }));
  const plain = cloneSheet(styled);
  const { title: _t, colors: _c, stacked: _s, ...rest } = plain.tabs[0].charts!.c;
  plain.tabs[0].charts = { c: rest as Chart };
  const ops = sent(diff(styled, plain));
  same(after(styled, ops), plain);
  same(after(plain, inverse(ops, styled, plain)), styled);
});

test('charts from someone else: checked, and not on a protected sheet', () => {
  const start = sheet({ c: chart() });
  const op = (charts: unknown) => opsFrom([{ t: 'tab', tab: 'a', charts }]);
  for (const bad of [[], 'x', { c: { kind: 'x' } }, { 'a b': { x: 1 } }, { constructor: chart() }, { c: 5 }, { c: { cells: 'A1:B2' } }, { c: { kind: null, w: null } }]) assert.equal((op(bad)[0] as { charts?: unknown }).charts, undefined, JSON.stringify(bad));
  assert.deepEqual(op({ c: { title: null, x: 5, y: 1.5, colors: ['url(x)', '#AABBCC'] } }), [{ t: 'tab', tab: 'a', charts: { c: { title: null, x: 5, colors: ['', '#aabbcc'] } } }]);
  const locked = cloneSheet(start);
  locked.tabs[0].locked = true;
  assert.equal(applyOps(locked, op({ c: null }), false).denied, true);
  assert.ok(locked.tabs[0].charts!.c);
  const full = cloneSheet(start);
  full.tabs[0].charts = Object.fromEntries(Array.from({ length: MAX_CHARTS }, (_, i) => [`c${i}`, chart()]));
  assert.equal(applyOps(full, op({ zz: chart(), c0: { x: 3 } })).ops.length, 1);
  assert.equal(Object.keys(full.tabs[0].charts).length, MAX_CHARTS);
  same(sheetFrom(JSON.parse(JSON.stringify(start))), start);
});

test('templates keep charts, without anyone\u2019s numbers in them', () => {
  const wb = sheet({ c: chart({ title: 'Sales' }) });
  assert.deepEqual(withoutNumbers(wb).tabs[0].charts, wb.tabs[0].charts);
  assert.deepEqual(withoutResponses(wb, 'a').tabs[0].charts, wb.tabs[0].charts);
});

test('in an Excel file they are charts of the same cells', () => {
  const wb = workbookFrom({ tabs: [{ ...tabOf(QUARTERS, 'a', 'My "sales" & co'), charts: Object.fromEntries(CHART_KINDS.map((kind, i) => [`c${i}`, chart({ kind, title: i ? '<T>' : undefined, values: true, colors: ['#123456'] })])) }, { ...tabOf([['1', '2'], ['3', '4']], 'b', 'Notes'), charts: { d: chart({ tab: 'a', byRow: true }), gone: chart({ tab: 'zz' }) } }] });
  const bytes = workbookToXlsx(wb);
  const files = Object.fromEntries(Object.entries(unzipSync(bytes)).map(([path, data]) => [path, strFromU8(data)]));
  const charts = Object.keys(files).filter((path) => path.startsWith('xl/charts/'));
  assert.equal(charts.length, 8, 'one with nothing in it stays behind');
  for (const path of charts) {
    assert.ok(files['[Content_Types].xml'].includes(`PartName="/${path}"`));
    assert.equal(parseXml(files[path]).children[0].name, 'chartSpace');
    assert.ok(!/NaN|undefined|<T>/.test(files[path]), path);
  }
  const name = '&apos;My &quot;sales&quot; &amp; co&apos;'.replace(/&apos;/g, "'");
  assert.ok(files['xl/charts/chart1.xml'].includes(`<c:f>${name}!$A$2:$A$4</c:f>`) && files['xl/charts/chart1.xml'].includes(`<c:f>${name}!$C$2:$C$4</c:f>`), files['xl/charts/chart1.xml'].slice(0, 900));
  assert.ok(files['xl/charts/chart1.xml'].includes('123456'));
  assert.ok(files['xl/charts/chart8.xml'].includes(`<c:f>${name}!$B$2:$C$2</c:f>`), 'by row');
  assert.match(files['xl/worksheets/sheet1.xml'], /<\/sheetData><drawing r:id="rId1"\/><\/worksheet>$/);
  assert.match(files['xl/worksheets/_rels/sheet2.xml.rels'], /drawing2\.xml/);
  assert.deepEqual(xlsxToTabs(bytes).tabs.map((t) => Object.keys(t.cells).length), [11, 4], 'and the cells read back');
  assert.ok(!Object.keys(unzipSync(workbookToXlsx({ tabs: [tabOf(QUARTERS)] }))).some((path) => /drawing|chart/.test(path)));
});
