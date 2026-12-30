import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellAnchorAt, findCells } from '../src/client/sheets/findCells.ts';
import { addr, cloneWorkbook, parseAddr, type Workbook } from '../src/client/sheets/model.ts';
import { moveRows, setCell, structural } from '../src/client/sheets/ops.ts';
import { cellAnchorFrom, MAX_CELL_TEXT } from '../src/shared/cellAnchor.ts';

const book = (rows: string[][]): Workbook => ({
  tabs: [{ id: 'one', name: 'One', cells: Object.fromEntries(rows.flatMap((row, r) => row.flatMap((v, c) => (v ? [[addr(r, c), { v }]] : [])))) }],
});
const budget = () => book([
  ['Item', 'Cost', 'Paid', 'Twice'],
  ['Rent', '500', 'Yes', '=B2*2'],
  ['Food', '200', 'No', '=B3*2'],
  ['Heat', '200', 'Yes', '=B4*2'],
  ['Phone', '30', 'No', '=B5*2'],
]);
// Where a comment on `from` is after a change, as an address.
const after = (from: string, change: (workbook: Workbook) => void, workbook = budget()) => {
  const at = parseAddr(from)!;
  const anchor = cellAnchorFrom(JSON.parse(JSON.stringify(cellAnchorAt(workbook.tabs[0], at.row, at.col))));
  const next = cloneWorkbook(workbook);
  change(next);
  const [place] = findCells(next, [anchor]);
  return place && addr(place.row, place.col);
};
const every = budget().tabs[0].cells;
const set = (at: string, v: string) => (workbook: Workbook) => { const p = parseAddr(at)!; setCell(workbook.tabs[0], p.row, p.col, v ? { v } : undefined); };

test('a comment stays where it is when nothing changed', () => {
  for (const at of [...Object.keys(every), 'H20', 'A6', 'B9']) assert.equal(after(at, () => {}), at);
});

test('it follows its cell when rows and columns are added', () => {
  for (const at of Object.keys(every)) {
    const { row, col } = parseAddr(at)!;
    assert.equal(after(at, (w) => structural(w, 0, 'row', 1, 3)), addr(row >= 1 ? row + 3 : row, col), `rows, ${at}`);
    assert.equal(after(at, (w) => structural(w, 0, 'col', 1, 2)), addr(row, col >= 1 ? col + 2 : col), `columns, ${at}`);
  }
});

test('it follows its row when the sheet is sorted', () => {
  const order = [4, 2, 1, 3];
  for (const at of Object.keys(every)) {
    const { row, col } = parseAddr(at)!;
    assert.equal(after(at, (w) => moveRows(w.tabs[0], order, 0, 3)), addr(row ? order.indexOf(row) + 1 : 0, col), at);
  }
});

test('it goes when its row, column or tab is deleted, and is never put on another', () => {
  for (const at of ['A3', 'B3', 'C3', 'D3']) assert.equal(after(at, (w) => structural(w, 0, 'row', 2, -1)), undefined, at);
  for (const at of ['B1', 'B2', 'B3', 'B4', 'B5']) assert.equal(after(at, (w) => structural(w, 0, 'col', 1, -1)), undefined, at);
  assert.equal(after('B3', (w) => { w.tabs[0].id = 'other'; }), undefined);
});

test('it is not put on the next person who gave the same answer', () => {
  const answers = () => book([['Name', 'Coming'], ['Ann', 'Yes'], ['Bob', 'Yes'], ['Cat', 'Yes'], ['Dan', 'No']]);
  assert.equal(after('A3', (w) => structural(w, 0, 'row', 2, -1), answers()), undefined);
  assert.equal(after('B3', (w) => structural(w, 0, 'row', 2, -1), answers()), undefined);
  assert.equal(after('A3', set('A3', 'Rob'), answers()), 'A3');
  assert.equal(after('B3', set('B3', 'No'), answers()), 'B3');
  assert.equal(after('A3', (w) => moveRows(w.tabs[0], [4, 3, 2, 1], 0, 1), answers()), 'A4');
});

test('it stays when someone does what it asked, and changes the cell', () => {
  assert.equal(after('B2', set('B2', '600')), 'B2');
  assert.equal(after('B2', set('B2', '30')), 'B2');
  assert.equal(after('B2', set('B2', '')), 'B2');
  assert.equal(after('A2', set('A2', 'Rent and tax')), 'A2');
  assert.equal(after('B1', set('B1', 'Price')), 'B1');
  assert.equal(after('B2', (w) => { set('B2', '600')(w); structural(w, 0, 'row', 0, 2); }), 'B4');
  // Rows that share a label.
  const twice = () => book([['Item', 'Cost'], ['Rent', '500'], ['Rent', '450'], ['Food', '600']]);
  assert.equal(after('B2', set('B2', '600'), twice()), 'B2');
});

test('a cell on its own is found by what was in it', () => {
  const list = () => book([['Apples'], ['Pears'], ['Plums']]);
  assert.equal(after('A2', (w) => structural(w, 0, 'row', 0, 1), list()), 'A3');
  assert.equal(after('A2', set('A2', 'Peaches'), list()), 'A2');
  assert.equal(after('A2', (w) => structural(w, 0, 'row', 1, -1), list()), undefined);
});

test('comments on merged cells are on the cell that shows', () => {
  assert.equal(after('B3', (w) => { w.tabs[0].merges = ['B2:B3']; }), 'B2');
});

test('someone else\'s record is read warily', () => {
  assert.equal(cellAnchorFrom(undefined), undefined);
  assert.equal(cellAnchorFrom({ tab: 'one' }), undefined);
  assert.equal(cellAnchorFrom({ tab: 'one', cell: '<b>' }), undefined);
  assert.equal(cellAnchorFrom({ tab: 7, cell: 'A1' }), undefined);
  assert.deepEqual(cellAnchorFrom({ tab: 'one', cell: 'A1', shown: 4, row: ['x', 5, ...Array(20).fill('y')], other: 1 }), { tab: 'one', cell: 'A1', row: ['x', 'y', 'y', 'y', 'y', 'y'] });
  assert.equal(cellAnchorFrom({ tab: 'one', cell: 'A1', value: 'z'.repeat(9999) })?.value?.length, MAX_CELL_TEXT);
  // An address past the edge of a sheet, and names every object has.
  assert.deepEqual(findCells(budget(), [{ tab: 'one', cell: 'ZZZ999999' }, { tab: 'one', cell: 'B2', value: 'constructor', row: ['__proto__'] }, undefined]), [undefined, undefined, undefined]);
});

test('many comments on a large sheet are found quickly', () => {
  const cells: Workbook['tabs'][0]['cells'] = {};
  for (let r = 0; r < 20_000; r += 1) { cells[`A${r + 1}`] = { v: `Name ${r}` }; cells[`B${r + 1}`] = { v: String(r % 7) }; cells[`C${r + 1}`] = { v: r % 2 ? 'Yes' : 'No' }; }
  const workbook = { tabs: [{ id: 'one', name: 'One', cells }] };
  const anchors = Array.from({ length: 50 }, (_, i) => cellAnchorAt(workbook.tabs[0], i * 390 + 1, i % 3));
  structural(workbook, 0, 'row', 0, 1);
  const start = performance.now();
  const places = findCells(workbook, anchors);
  assert.ok(performance.now() - start < 2000, `${performance.now() - start} ms`);
  places.forEach((place, i) => assert.deepEqual(place, { tab: 0, row: i * 390 + 2, col: i % 3 }));
});
