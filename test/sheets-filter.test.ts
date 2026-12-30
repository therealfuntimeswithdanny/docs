import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { chartData } from '../src/client/sheets/chartData.ts';
import { applyOps, changesBetween, cloneSheet, opsFrom, over, type Sheet } from '../src/client/sheets/changes.ts';
import { Engine } from '../src/client/sheets/engine.ts';
import { displayOf } from '../src/client/sheets/format.ts';
import { valuesIn } from '../src/client/sheets/filters.ts';
import { cleanFilter, type ColumnFilter, parseAddr, rowLayout, ROW_HEIGHT, type Tab, workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import { copyClip, deleteCols, deleteRows, fill, filterBlocker, growingFilters, insertCols, insertRows, mergeBlocker, pasteClip, setCell, setStyle } from '../src/client/sheets/ops.ts';
import { printHtml } from '../src/client/sheets/print.ts';
import { withoutNumbers, withoutResponses } from '../src/client/sheets/template.ts';
import { workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';
import { packedWorkbook } from '../src/shared/packedSheet.ts';

// Filters: which rows show, and that those that don't are left alone.

const ROWS = [['Name', 'City', 'Paid', 'Day'], ['Ada', 'Leeds', '£120', '2026-01-05'], ['Bo', 'York', '£80', '2026-02-10'], ['Cy', 'leeds', '£300', '2026-03-01'], ['Di', '', '£80', '2026-01-20'], ['Ed', 'York', 'n/a', '']];
const book = (cols?: Record<string, ColumnFilter>, more: Record<string, string> = {}, cells = 'A1:D6'): Workbook => workbookFrom({ tabs: [{ id: 'a', name: 'S', filter: { cells, cols }, cells: Object.fromEntries([...ROWS.flatMap((row, r) => row.flatMap((v, c) => (v ? [[`${'ABCD'[c]}${r + 1}`, { v }]] : []))), ...Object.entries(more).map(([at, v]) => [at, { v }])]) }] });
const names = (cols: Record<string, ColumnFilter>) => { const hidden = new Engine(book(cols)).hidden(0); return ROWS.slice(1).filter((_, i) => !hidden.has(i + 1)).map(([name]) => name).join(''); };
const shown = (workbook: Workbook, at: string) => { const { row, col } = parseAddr(at)!; return displayOf(new Engine(workbook).result(0, row, col), workbook.tabs[0].cells[at]?.s).text; };

test('which rows show', () => {
  for (const [cols, left] of [
    [{}, 'AdaBoCyDiEd'], [{ B: { hide: ['York'] } }, 'AdaCyDi'], [{ B: { show: ['York', ''] } }, 'BoDiEd'], [{ C: { hide: ['£80'] } }, 'AdaCyEd'],
    [{ B: { op: 'is', a: 'LEEDS' } }, 'AdaCy'], [{ B: { op: 'isnt', a: 'leeds' } }, 'BoDiEd'], [{ B: { op: 'has', a: 'EE' } }, 'AdaCy'], [{ B: { op: 'hasnt', a: 'ee' } }, 'BoDiEd'], [{ B: { op: 'starts', a: 'y' } }, 'BoEd'], [{ B: { op: 'ends', a: 'DS' } }, 'AdaCy'],
    [{ B: { op: 'empty' } }, 'Di'], [{ B: { op: 'filled' } }, 'AdaBoCyEd'],
    [{ C: { op: 'gt', a: '80' } }, 'AdaCy'], [{ C: { op: 'gte', a: '£80' } }, 'AdaBoCyDi'], [{ C: { op: 'lt', a: '120' } }, 'BoDi'], [{ C: { op: 'lte', a: '120' } }, 'AdaBoDi'], [{ C: { op: 'between', a: '120', b: '80' } }, 'AdaBoDi'], [{ C: { op: 'is', a: '80' } }, 'BoDi'],
    [{ D: { op: 'gte', a: '2026-02-10' } }, 'BoCy'], [{ D: { op: 'lt', a: '2026-02-01' } }, 'AdaDi'], [{ C: { op: 'gt', a: 'lots' } }, ''],
    [{ B: { hide: ['York'] }, C: { op: 'gt', a: '100' } }, 'AdaCy'], [{ C: { hide: ['£120'], op: 'gt', a: '80' } }, 'Cy'],
  ] as Array<[Record<string, ColumnFilter>, string]>) assert.equal(names(cols), left, JSON.stringify(cols));
});
test('the values in a column, in order, with how often', () => {
  const workbook = book();
  const engine = new Engine(workbook);
  const list = (col: number, at: string) => valuesIn([1, 2, 3, 4, 5].map((row) => ({ result: engine.result(0, row, col), cell: workbook.tabs[0].cells[`${at}${row + 1}`] }))).map(({ text, count }) => `${text}:${count}`);
  assert.deepEqual(list(2, 'C'), ['£80:2', '£120:1', '£300:1', 'n/a:1']);
  assert.deepEqual(list(1, 'B').at(-1), ':1');
  // What one column hides isn't offered by another, only by itself.
  assert.deepEqual([...new Engine(book({ B: { hide: ['York'] }, C: { op: 'gt', a: '100' } })).hiddenBut(0, 1)], [2, 4, 5]);
});
test('SUBTOTAL counts what shows, and nothing twice', () => {
  const more = { C8: '=SUBTOTAL(9,C2:C6)', C9: '=SUM(C2:C6)', C10: '=SUBTOTAL(109,C2:C9)', C11: '=SUBTOTAL(3,A2:A6)', C12: '=SUBTOTAL(1,C2:C6)', C13: '=SUBTOTAL(4,C:C)', C14: '=SUBTOTAL(12,C2:C6)' };
  const all = book(undefined, more), some = book({ B: { op: 'is', a: 'leeds' } }, more);
  assert.deepEqual(['C8', 'C9', 'C11', 'C12'].map((at) => shown(all, at)), ['£580', '£580', '5', '145']);
  assert.deepEqual(['C8', 'C9', 'C11', 'C12', 'C14'].map((at) => shown(some, at)), ['£420', '£580', '2', '210', '#VALUE!']);
  // Its own column being filtered isn't a circle, as it's not one of the rows.
  assert.equal(shown(book({ C: { op: 'gt', a: '100' } }, { C8: '=SUBTOTAL(9,C2:C6)' }), 'C8'), '£420');
});
test('a row written in stays until the filter is applied again', () => {
  const workbook = book({ B: { hide: ['York'] } });
  const engine = new Engine(workbook);
  assert.deepEqual([...engine.hidden(0)], [2, 5]);
  setCell(workbook.tabs[0], 1, 1, { v: 'York' });
  engine.kept.set('a', new Set([1])); engine.reset(workbook);
  assert.deepEqual([...engine.hidden(0)], [2, 5]);
  engine.kept.clear(); engine.reset(workbook);
  assert.deepEqual([...engine.hidden(0)], [1, 2, 5]);
});

test('hidden rows are left alone', () => {
  const workbook = book({ B: { hide: ['York'] } });
  const [tab] = workbook.tabs;
  const hidden = new Engine(workbook).hidden(0);
  const range = { r1: 1, c1: 0, r2: 5, c2: 0 };
  setStyle(tab, range, (s) => ({ ...s, b: true }), hidden);
  assert.deepEqual([2, 3, 4, 5, 6].map((r) => Boolean(tab.cells[`A${r}`].s?.b)), [true, false, true, true, false]);
  const clip = copyClip(tab, range, hidden);
  assert.deepEqual([clip.cells.map(([cell]) => cell?.v), clip.rows], [['Ada', 'Cy', 'Di'], [1, 3, 4]]);
  fill(tab, { r1: 1, c1: 0, r2: 5, c2: 0 }, 'down', hidden);
  assert.deepEqual([2, 3, 4, 5, 6].map((r) => tab.cells[`A${r}`].v), ['Ada', 'Bo', 'Ada', 'Ada', 'Ed']);
  // Formulas go by the rows they came from and go to.
  tab.cells.F2 = { v: '=C2*2' }; tab.cells.F4 = { v: '=C4*2' };
  const formulas = copyClip(tab, { r1: 1, c1: 5, r2: 3, c2: 5 }, hidden);
  pasteClip(tab, formulas, 1, 6, (n) => [1, 3][n]);
  assert.deepEqual([tab.cells.G2.v, tab.cells.G3, tab.cells.G4.v], ['=D2*2', undefined, '=D4*2']);
});
test('a filter goes along with rows and columns, and grows', () => {
  const change = (run: (workbook: Workbook) => void) => { const workbook = book({ B: { hide: ['York'] }, D: { op: 'filled' } }); run(workbook); return workbook.tabs[0].filter; };
  assert.deepEqual(change((w) => insertRows(w, 0, 0, 2)), { cells: 'A3:D8', cols: { B: { hide: ['York'] }, D: { op: 'filled' } } });
  assert.deepEqual(change((w) => insertCols(w, 0, 1, 1)), { cells: 'A1:E6', cols: { C: { hide: ['York'] }, E: { op: 'filled' } } });
  assert.deepEqual(change((w) => deleteCols(w, 0, 1, 1)), { cells: 'A1:C6', cols: { C: { op: 'filled' } } });
  assert.equal(change((w) => deleteRows(w, 0, 0, 1)), undefined);
  assert.equal(change((w) => deleteCols(w, 0, 0, 4)), undefined);
  const written = (row: number, col = 0) => change((w) => { const grown = growingFilters(w); setCell(w.tabs[0], row, col, { v: 'Flo' }); grown(w); })?.cells;
  assert.deepEqual([written(6), written(7), written(6, 5)], ['A1:D7', 'A1:D6', 'A1:D6']);
  // Something was already there: it isn't part of the table.
  const total = book({}, { A7: 'Total' });
  const grown = growingFilters(total); setCell(total.tabs[0], 6, 1, { v: 'x' }); grown(total);
  assert.equal(total.tabs[0].filter?.cells, 'A1:D6');
});
test('merged rows and filters keep apart', () => {
  const [tab] = book().tabs;
  assert.match(mergeBlocker(tab, { r1: 1, c1: 0, r2: 2, c2: 0 }) ?? '', /filter/);
  assert.equal(mergeBlocker(tab, { r1: 1, c1: 0, r2: 1, c2: 1 }), undefined);
  assert.equal(mergeBlocker(tab, { r1: 8, c1: 0, r2: 9, c2: 1 }), undefined);
  assert.match(filterBlocker({ ...tab, merges: ['A2:A3'] }, { r1: 0, c1: 0, r2: 5, c2: 3 }) ?? '', /merged/);
});
test('hidden rows take no room, aren’t charted and aren’t printed', () => {
  const workbook = book({ B: { hide: ['York'] } });
  const [tab] = workbook.tabs;
  const engine = new Engine(workbook);
  const rows = rowLayout(tab, engine.hidden(0));
  assert.deepEqual([rows.height(2), rows.top(3), rows.top(6), rows.at(ROW_HEIGHT * 2 + 1)], [0, 2 * ROW_HEIGHT, 4 * ROW_HEIGHT, 3]);
  const chart = { kind: 'column', tab: 'a', cells: 'A1:C6', row: 0, col: 5, x: 0, y: 0, w: 300, h: 200, heads: true, names: true } as const;
  const { cats, series } = chartData(workbook, engine, chart);
  assert.deepEqual([cats, series[0].values], [['Ada', 'Cy', 'Di'], [120, 300, 80]]);
  assert.equal(chartData(workbook, engine, chart, true).cats.length, 5);
  const { html } = printHtml({ title: 'T', workbook, tab: 0, engine });
  assert.ok(html.includes('Ada') && !html.includes('>Bo<') && html.match(/<tr>/g)!.length === 4);
});

test('read warily, and kept however it’s stored', () => {
  assert.equal(cleanFilter({ cells: 'nope' }), undefined);
  assert.deepEqual(cleanFilter({ cells: 'C3:A1', cols: { B: { op: 'between', a: 1, b: '<b>' }, A: { hide: ['x', 5, 'x'] }, Z: { hide: ['x'] }, C: { op: 'run' }, __proto__: { hide: ['x'] } } }), { cells: 'A1:C3', cols: { A: { hide: ['x'] }, B: { op: 'between', a: '', b: '<b>' } } });
  const workbook = book({ B: { show: [] } });
  assert.equal(new Engine(workbook).hidden(0).size, 5);
  const large = book({ B: { hide: ['York'] } }, Object.fromEntries(Array.from({ length: 9000 }, (_, i) => [`A${i + 10}`, `some longer text ${i}`])));
  const packed = packedWorkbook(large as unknown as Record<string, unknown>);
  assert.equal(typeof packed.packed, 'string');
  assert.deepEqual(workbookFrom(packed).tabs[0].filter, large.tabs[0].filter);
});
test('a template doesn’t keep what a filter knows of the answers', () => {
  const workbook = book({ A: { hide: ['Ada'] } });
  assert.deepEqual(withoutNumbers(workbook).tabs[0].filter, { cells: 'A1:D6' });
  assert.equal(withoutResponses(workbook, 'a').tabs[0].filter, undefined);
});
test('together: one filters while another inserts rows', () => {
  const start: Sheet = { title: '', tabs: book().tabs };
  const change = (run: (tab: Tab, sheet: Sheet) => void, known: Parameters<typeof changesBetween>[2] = []) => { const next = cloneSheet(start); run(next.tabs[0], next); return changesBetween(start, next, known); };
  const filter = opsFrom(JSON.parse(JSON.stringify(change((tab) => { tab.filter = cleanFilter({ cells: 'A1:D6', cols: { B: { hide: ['York'] } } }); }))));
  const insert = change((_tab, sheet) => insertRows(sheet, 0, 0, 1), [{ t: 'shift', tab: 'a', name: 'S', axis: 'row', at: 0, count: 1 }]);
  const [one, two] = [cloneSheet(start), cloneSheet(start)];
  const [mine, theirs] = over(filter, insert);
  applyOps(one, insert); applyOps(one, mine);
  applyOps(two, filter); applyOps(two, theirs);
  assert.deepEqual(one.tabs[0].filter, { cells: 'A2:D7', cols: { B: { hide: ['York'] } } });
  assert.deepEqual(two.tabs[0].filter, one.tabs[0].filter);
  const gone = change((tab) => { delete tab.filter; });
  assert.deepEqual(gone, [{ t: 'tab', tab: 'a', filter: null }]);
});

test('filters go to Excel and back', () => {
  for (const cols of [undefined, { B: { hide: ['York'] } }, { B: { op: 'has', a: 'ee' } }, { B: { op: 'hasnt', a: '5*' } }, { B: { op: 'starts', a: 'y' } }, { B: { op: 'ends', a: 's' } }, { B: { op: 'empty' } }, { B: { op: 'filled' } }, { C: { op: 'gt', a: '100' } }, { C: { op: 'between', a: '80', b: '120' } }, { B: { op: 'is', a: 'Leeds' } }, { B: { op: 'isnt', a: 'York' } }, { D: { op: 'gte', a: '2026-02-10' } }, { C: { hide: ['£80'], op: 'lt', a: '200' }, B: { hide: [''] } }] as Array<Record<string, ColumnFilter> | undefined>) {
    const workbook = book(cols);
    const bytes = workbookToXlsx(workbook);
    const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
    const hidden = new Engine(workbook).hidden(0);
    assert.equal(xml.match(/ hidden="1"/g)?.length ?? 0, hidden.size);
    assert.ok(xml.indexOf('<autoFilter ref="A1:D6">') > xml.indexOf('</sheetData>'));
    const { tabs } = xlsxToTabs(bytes);
    assert.deepEqual([...new Engine({ tabs }).hidden(0)], [...hidden], JSON.stringify(cols));
  }
});
test('kinds of filter that aren’t here go by the rows a file hides', () => {
  const row = (r: number, a: string, b: number, hidden = false) => `<row r="${r}"${hidden ? ' hidden="1"' : ''}><c r="A${r}" t="str"><v>${a}</v></c><c r="B${r}"><v>${b}</v></c></row>`;
  const file = (column: string) => zipSync(Object.fromEntries(Object.entries({
    'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${row(1, 'n', 0)}${row(2, 'a', 5, true)}${row(3, 'b', 9)}${row(4, 'c', 7)}</sheetData><autoFilter ref="A1:B4">${column}</autoFilter></worksheet>`,
  }).map(([path, text]) => [path, strToU8(text)])));
  for (const column of ['<filterColumn colId="1"><top10 val="2"/></filterColumn>', '<filterColumn colId="1"><filters><dateGroupItem year="2026" dateTimeGrouping="year"/></filters></filterColumn>']) {
    const [tab] = xlsxToTabs(file(column)).tabs;
    assert.deepEqual(tab.filter, { cells: 'A1:B4', cols: { B: { hide: ['5'] } } });
  }
  assert.deepEqual(xlsxToTabs(file('')).tabs[0].filter, { cells: 'A1:B4' });
});
