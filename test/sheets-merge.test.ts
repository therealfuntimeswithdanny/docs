import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine } from '../src/client/sheets/engine.ts';
import { cleanMerges, mergeAt, workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import {
  deleteCols, deleteRows, expandToMerges, insertCols, insertRows, mergeBlocker, mergeCells, mergeLosesContent, sortRange, unmergeCells,
} from '../src/client/sheets/ops.ts';

const book = (cells: Record<string, string>, merges?: string[]): Workbook => ({
  tabs: [{ id: '1', name: 'Sheet1', cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, { v }])), ...(merges ? { merges } : {}) }],
});
const tabOf = (b: Workbook) => b.tabs[0];

test('merges are read leniently: bad, single-cell, overlapping and out-of-range ranges are dropped', () => {
  assert.deepEqual(cleanMerges(['B2:A1', 'A1:A1', 'nope', 3, 'A1:B2', 'B2:C3', 'D1:D4', 'A1:ZZZ5']), ['A1:B2', 'D1:D4']);
  assert.equal(cleanMerges('A1:B2'), undefined);
  assert.equal(cleanMerges([]), undefined);
  const loaded = workbookFrom({ tabs: [{ id: 'a', name: 'S', cells: { A1: { v: 'x' }, B1: { v: 'hidden' }, A2: { v: 'y' } }, merges: ['A1:B1', 'A1:A5'] }] });
  assert.deepEqual(loaded.tabs[0].merges, ['A1:B1']);
  // Anything a merge hides is gone on load.
  assert.deepEqual(Object.keys(loaded.tabs[0].cells), ['A1', 'A2']);
});

test('merging keeps the top-left cell and clears the rest', () => {
  const b = book({ A1: 'title', B1: 'x', A2: 'y', C3: 'z' });
  tabOf(b).cells.A1.s = { b: true };
  assert.equal(mergeLosesContent(tabOf(b), { r1: 0, c1: 0, r2: 1, c2: 1 }), true);
  assert.equal(mergeLosesContent(tabOf(b), { r1: 2, c1: 2, r2: 3, c2: 3 }), false);
  const rect = mergeCells(tabOf(b), { r1: 1, c1: 1, r2: 0, c2: 0 });
  assert.deepEqual(rect, { r1: 0, c1: 0, r2: 1, c2: 1 });
  assert.deepEqual(tabOf(b).merges, ['A1:B2']);
  assert.deepEqual(Object.keys(tabOf(b).cells).sort(), ['A1', 'C3']);
  assert.deepEqual(tabOf(b).cells.A1.s, { b: true });
  assert.deepEqual(mergeAt(tabOf(b), 1, 1), rect);
  assert.equal(mergeAt(tabOf(b), 2, 1), undefined);
});

test('merging over an existing merge joins them; unmerging splits only what the range touches', () => {
  const b = book({ A1: 'a' }, ['A1:B1', 'D1:E1']);
  assert.deepEqual(expandToMerges(tabOf(b), { r1: 0, c1: 1, r2: 1, c2: 2 }), { r1: 0, c1: 0, r2: 1, c2: 2 });
  mergeCells(tabOf(b), { r1: 0, c1: 1, r2: 1, c2: 2 });
  assert.deepEqual(tabOf(b).merges, ['A1:C2', 'D1:E1']);
  assert.equal(unmergeCells(tabOf(b), { r1: 1, c1: 2, r2: 1, c2: 2 }), 1);
  assert.deepEqual(tabOf(b).merges, ['D1:E1']);
  assert.equal(unmergeCells(tabOf(b), { r1: 0, c1: 3, r2: 0, c2: 3 }), 1);
  assert.equal(tabOf(b).merges, undefined);
});

test('a single cell, or a merge across the frozen rows or columns, is refused', () => {
  const b = book({});
  assert.match(mergeBlocker(tabOf(b), { r1: 0, c1: 0, r2: 0, c2: 0 }) || '', /two or more/);
  tabOf(b).frozenRows = 1;
  assert.match(mergeBlocker(tabOf(b), { r1: 0, c1: 0, r2: 1, c2: 1 }) || '', /frozen rows/);
  assert.equal(mergeBlocker(tabOf(b), { r1: 1, c1: 0, r2: 2, c2: 1 }), undefined);
  tabOf(b).frozenCols = 2;
  assert.match(mergeBlocker(tabOf(b), { r1: 1, c1: 1, r2: 2, c2: 2 }) || '', /frozen columns/);
  assert.throws(() => mergeCells(tabOf(b), { r1: 0, c1: 0, r2: 1, c2: 1 }), /frozen/);
});

test('inserting rows and columns moves merges, and grows one that is split', () => {
  const b = book({}, ['B2:C3']);
  insertRows(b, 0, 0, 2);
  assert.deepEqual(tabOf(b).merges, ['B4:C5']);
  insertRows(b, 0, 4);
  assert.deepEqual(tabOf(b).merges, ['B4:C6']);
  insertRows(b, 0, 6);
  assert.deepEqual(tabOf(b).merges, ['B4:C6']);
  insertCols(b, 0, 2);
  assert.deepEqual(tabOf(b).merges, ['B4:D6']);
  insertCols(b, 0, 0);
  assert.deepEqual(tabOf(b).merges, ['C4:E6']);
});

test('deleting rows and columns shrinks merges and drops those that disappear', () => {
  const b = book({}, ['B2:D5', 'F1:G1']);
  deleteRows(b, 0, 0);
  assert.deepEqual(tabOf(b).merges, ['B1:D4']);
  deleteRows(b, 0, 1, 2);
  assert.deepEqual(tabOf(b).merges, ['B1:D2']);
  deleteCols(b, 0, 2);
  assert.deepEqual(tabOf(b).merges, ['B1:C2']);
  deleteCols(b, 0, 0);
  assert.deepEqual(tabOf(b).merges, ['A1:B2']);
  deleteCols(b, 0, 0, 2);
  assert.equal(tabOf(b).merges, undefined);
  // Down to one cell: not a merge any more.
  const small = book({}, ['A1:A2', 'C1:D1']);
  deleteRows(small, 0, 1);
  deleteCols(small, 0, 3);
  assert.equal(small.tabs[0].merges, undefined);
  // Deleting everything before a merge, and a deletion that straddles its top.
  const top = book({}, ['A3:A6']);
  deleteRows(top, 0, 1, 3);
  assert.deepEqual(top.tabs[0].merges, ['A2:A3']);
});

test('sorting a range that has merged cells is refused; one that starts below them is fine', () => {
  const b = book({ A1: 'title', A2: 'b', A3: 'a' }, ['A1:C1']);
  const engine = new Engine(b);
  assert.throws(() => sortRange(b, 0, { r1: 0, c1: 0, r2: 2, c2: 2 }, 0, true, engine), /merged cells/);
  sortRange(b, 0, { r1: 1, c1: 0, r2: 2, c2: 2 }, 0, true, engine);
  assert.deepEqual(Object.fromEntries(Object.entries(tabOf(b).cells).map(([k, c]) => [k, c.v])), { A1: 'title', A2: 'a', A3: 'b' });
});
