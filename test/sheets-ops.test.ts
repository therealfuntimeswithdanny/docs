import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustFormula, Engine } from '../src/client/sheets/engine.ts';
import { emptyTab, type Workbook } from '../src/client/sheets/model.ts';
import {
  copyClip, deleteCols, deleteRows, deleteTab, duplicateTab, fill, insertCols, insertRows, moveBlock, pasteClip, pasteValues, renameTab, sortRange,
} from '../src/client/sheets/ops.ts';

const wb = (cells: Record<string, string>, other: Record<string, string> = {}): Workbook => ({
  tabs: [
    { id: '1', name: 'Sheet1', cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, { v }])) },
    { id: '2', name: 'Sheet2', cells: Object.fromEntries(Object.entries(other).map(([k, v]) => [k, { v }])) },
  ],
});
const values = (book: Workbook, tab = 0) => Object.fromEntries(Object.entries(book.tabs[tab].cells).map(([k, c]) => [k, c.v]));

test('inserting a row moves cells down and keeps formulas pointing at them', () => {
  const book = wb({ A1: '1', A2: '2', A3: '=SUM(A1:A2)' }, { A1: '=Sheet1!A2' });
  insertRows(book, 0, 1);
  assert.deepEqual(values(book), { A1: '1', A3: '2', A4: '=SUM(A1:A3)' });
  assert.deepEqual(values(book, 1), { A1: '=Sheet1!A3' });
  assert.equal(new Engine(book).value(0, 3, 0), 3);
});

test('deleting rows and columns', () => {
  const book = wb({ A1: '1', A2: '2', A3: '3', A4: '=A1+A3', B1: '=A2' });
  deleteRows(book, 0, 1);
  assert.deepEqual(values(book), { A1: '1', A2: '3', A3: '=A1+A2', B1: '=#REF!' });
  const cols = wb({ A1: 'a', B1: 'b', C1: '=B1&A1' });
  cols.tabs[0].cols = { B: 50, C: 70 };
  deleteCols(cols, 0, 0);
  assert.deepEqual(values(cols), { A1: 'b', B1: '=A1&#REF!' });
  assert.deepEqual(cols.tabs[0].cols, { A: 50, B: 70 });
  insertCols(cols, 0, 0, 2);
  assert.deepEqual(values(cols), { C1: 'b', D1: '=C1&#REF!' });
});

test('sorting moves whole rows with their formulas, blanks last', () => {
  const book = wb({ A1: 'pear', B1: '3', C1: '=B1*2', A2: '', B2: '9', A3: 'apple', B3: '1', C3: '=B3*2' });
  sortRange(book, 0, { r1: 0, c1: 0, r2: 2, c2: 2 }, 0, true, new Engine(book));
  assert.deepEqual(values(book), { A1: 'apple', B1: '1', C1: '=B1*2', A2: 'pear', B2: '3', C2: '=B2*2', B3: '9' });
  sortRange(book, 0, { r1: 0, c1: 0, r2: 2, c2: 2 }, 1, false, new Engine(book));
  assert.equal(book.tabs[0].cells.B1.v, '9');
});

test('renaming, copying and deleting tabs', () => {
  const book = wb({ A1: '=Sheet2!A1' }, { A1: '5' });
  assert.equal(renameTab(book, 1, 'Data: 2026'), 'Data  2026'.replace('  ', ' '));
  assert.equal(book.tabs[0].cells.A1.v, "='Data 2026'!A1");
  assert.equal(renameTab(book, 1, 'sheet1'), 'sheet1 (2)');
  const at = duplicateTab(book, 0);
  assert.equal(book.tabs[at].name, 'Copy of Sheet1');
  deleteTab(book, 2);
  assert.equal(book.tabs[0].cells.A1.v, '=#REF!');
  assert.throws(() => deleteTab({ tabs: [book.tabs[0]] }, 0), /at least one sheet/);
});

test('copy and paste shift formulas', () => {
  const book = wb({ A1: '1', B1: '=A1*2' });
  const tab = book.tabs[0];
  const clip = copyClip(tab, { r1: 0, c1: 1, r2: 0, c2: 1 });
  pasteClip(tab, clip, 2, 1);
  assert.equal(tab.cells.B3.v, '=A3*2');
});

const block = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
test('formulas and charts follow cells that are cut and pasted', () => {
  const book = wb({ A1: '5', A2: '6', B1: '=A1*2', B2: '=SUM(A1:A2)', B3: '=SUM(A1:A9)', B4: '=$A$1' });
  book.tabs[0].charts = { c: { kind: 'bar', tab: book.tabs[0].id, cells: 'A1:A2', row: 0, col: 5, x: 0, y: 0, w: 200, h: 200 } };
  moveBlock(book, 0, block(0, 0, 1, 0), 0, 4, 3);
  // A range that reaches past what moved stays.
  assert.deepEqual(values(book), { D5: '5', D6: '6', B1: '=D5*2', B2: '=SUM(D5:D6)', B3: '=SUM(A1:A9)', B4: '=$D$5' });
  assert.equal(book.tabs[0].charts.c.cells, 'D5:D6');
  // Over some of the cells themselves.
  moveBlock(book, 0, block(4, 3, 5, 3), 0, 5, 3);
  assert.deepEqual([book.tabs[0].cells.D5, book.tabs[0].cells.D6.v, book.tabs[0].cells.D7.v, book.tabs[0].cells.B2.v], [undefined, '5', '6', '=SUM(D6:D7)']);
  assert.throws(() => moveBlock(book, 0, block(5, 3, 6, 3), 0, 49_999, 0), /fit there/);
});
test('cells moved to another sheet keep using the cells they did', () => {
  const book = { tabs: [{ ...emptyTab('My data'), cells: { A1: { v: '5' }, B1: { v: '=A1*2' }, C1: { v: '=B1+Other!A1' } } }, { ...emptyTab('Other'), cells: { A1: { v: '100' }, A2: { v: "='My data'!B1" } } }] };
  moveBlock(book, 0, block(0, 1, 0, 2), 1, 0, 1);
  assert.equal(book.tabs[1].cells.B1.v, "='My data'!A1*2");
  assert.equal(book.tabs[1].cells.C1.v, '=B1+Other!A1');
  assert.equal(book.tabs[1].cells.A2.v, '=Other!B1');
});
test('a whole column that moves takes references to it along', () => {
  const book = wb({ A1: '1', A2: '2', C1: '=SUM(A:A)', C2: '=SUM(A1:A50)' });
  moveBlock(book, 0, block(0, 0, 1, 0), 0, 0, 1, block(0, 0, 49_999, 0));
  assert.deepEqual([book.tabs[0].cells.C1.v, book.tabs[0].cells.C2.v], ['=SUM(B:B)', '=SUM(B1:B50)']);
});
test('values go over what is there without its looks changing', () => {
  const tab = { ...emptyTab('S'), cells: { A1: { v: 'x', s: { b: true } }, B1: { v: '1', s: { fmt: 'percent' as const } } } };
  pasteValues(tab, [[{ v: '3', s: { fmt: 'currency', cur: '£' } }, { v: '0.5', s: { fmt: 'number' } }]], 0, 0);
  assert.deepEqual(tab.cells, { A1: { v: '3', s: { b: true, fmt: 'currency', cur: '£' } }, B1: { v: '0.5', s: { fmt: 'percent' } } });
});
test('deleting a row elsewhere leaves a range written backwards alone', () => {
  const change = (at: number, count: number) => adjustFormula('=SUM(A5:$A1)', 'S', { tab: 'S', axis: 'row', at, count });
  assert.equal(change(19, -1), '=SUM(A5:$A1)');
  assert.equal(change(1, -1), '=SUM(A4:$A1)');
  assert.equal(change(4, -1), '=SUM(A4:$A1)');
  assert.equal(change(0, -5), '=SUM(#REF!)');
  assert.equal(change(2, 1), '=SUM(A6:$A1)');
});

test('fill down and right', () => {
  const book = wb({ A1: '1', B1: '=A1+1' });
  const tab = book.tabs[0];
  fill(tab, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'down');
  assert.deepEqual(values(book), { A1: '1', A2: '1', A3: '1', B1: '=A1+1', B2: '=A2+1', B3: '=A3+1' });
  fill(tab, { r1: 0, c1: 1, r2: 0, c2: 2 }, 'right');
  assert.equal(tab.cells.C1.v, '=B1+1');
});
