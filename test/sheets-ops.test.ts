import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine } from '../src/client/sheets/engine.ts';
import type { Workbook } from '../src/client/sheets/model.ts';
import {
  copyClip, deleteCols, deleteRows, deleteTab, duplicateTab, fill, insertCols, insertRows, pasteClip, renameTab, sortRange,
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

test('copy and paste shift formulas; cut and paste keeps them', () => {
  const book = wb({ A1: '1', B1: '=A1*2' });
  const tab = book.tabs[0];
  const clip = copyClip(tab, { r1: 0, c1: 1, r2: 0, c2: 1 });
  pasteClip(tab, clip, 2, 1);
  assert.equal(tab.cells.B3.v, '=A3*2');
  pasteClip(tab, { ...clip, cut: true }, 4, 3);
  assert.equal(tab.cells.D5.v, '=A1*2');
});

test('fill down and right', () => {
  const book = wb({ A1: '1', B1: '=A1+1' });
  const tab = book.tabs[0];
  fill(tab, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'down');
  assert.deepEqual(values(book), { A1: '1', A2: '1', A3: '1', B1: '=A1+1', B2: '=A2+1', B3: '=A3+1' });
  fill(tab, { r1: 0, c1: 1, r2: 0, c2: 2 }, 'right');
  assert.equal(tab.cells.C1.v, '=B1+1');
});
