// The spreadsheet a form fills in, after its owner has rearranged it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemsFrom, responseFrom, type FormResponse } from '../src/client/forms/model.ts';
import { syncResponses, type SheetLink } from '../src/client/forms/sheetLink.ts';
import { Engine } from '../src/client/sheets/engine.ts';
import { workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import { deleteRows, insertCols, insertRows, sortRange } from '../src/client/sheets/ops.ts';
import { withoutResponses } from '../src/client/sheets/template.ts';

const items = itemsFrom([{ id: 'name', type: 'short', title: 'Name' }]);
const who = (did: string) => `@${did.slice(-1)}.test`;
const response = (id: string, value: string, day: number, edited = day): FormResponse => responseFrom(`did:plc:${id}`, 'self', {
  createdAt: `2026-12-0${day}T12:00:00Z`, updatedAt: `2026-12-0${edited}T12:00:00Z`, answers: [{ question: 'name', value }],
});
const alice = response('a', 'Alice', 1);
const bob = response('b', 'Bob', 2);
const carol = response('c', 'Carol', 4);
const sync = (workbook: Workbook, link: SheetLink, responses: FormResponse[], list = items) => {
  // As it is after being saved and read again.
  const result = syncResponses(workbookFrom(workbook), link, list, responses, who, new Set(), '2026-12-03T00:00:00Z');
  return { ...result, column: (col: string) => [2, 3, 4, 5, 6].map((row) => result.workbook.tabs.find((tab) => tab.id === result.link.tab)!.cells[col + row]?.v ?? '') };
};
const start = () => syncResponses({ tabs: [] }, { rkey: 's', tab: '', columns: [], rows: [] }, items, [alice, bob], who, new Set(), '2026-12-03T00:00:00Z');

test('rows inserted above the responses don’t get one written over another', () => {
  const { workbook, link } = start();
  insertRows(workbook, 0, 1, 1);
  assert.deepEqual(sync(workbook, link, [alice, bob, carol]).column('C'), ['', 'Alice', 'Bob', 'Carol', '']);
});

test('an edit follows its row through a sort', () => {
  const { workbook, link } = start();
  sortRange(workbook, 0, { r1: 1, c1: 0, r2: 2, c2: 2 }, 2, false, new Engine(workbook));
  assert.deepEqual(sync(workbook, link, [response('a', 'Alicia', 1, 5), bob]).column('C'), ['Bob', 'Alicia', '', '', '']);
});

test('a column the owner inserted is left to them', () => {
  const { workbook, link } = start();
  insertCols(workbook, 0, 2, 1);
  workbook.tabs[0].cells.C2 = { v: 'called' };
  const after = sync(workbook, link, [response('a', 'Alicia', 1, 5), bob, carol], [...items, ...itemsFrom([{ id: 'more', type: 'short', title: 'More' }])]);
  assert.deepEqual(after.column('C'), ['called', '', '', '', '']);
  assert.deepEqual(after.column('D'), ['Alicia', 'Bob', 'Carol', '', '']);
});

test('a deleted row stays deleted, and a late edit still arrives', () => {
  const { workbook, link } = start();
  deleteRows(workbook, 0, 1, 1);
  // Stamped before the last sync: a slow clock, or edited while it ran.
  const after = sync(workbook, link, [response('a', 'Alicia', 1, 2), response('b', 'Bobby', 2, 1)]);
  assert.deepEqual(after.column('C'), ['Bobby', '', '', '', '']);
});

test('cells moved by hand are followed, and someone else’s are never written over', () => {
  const { workbook, link } = start();
  const { cells } = workbook.tabs[0];
  for (const col of ['A', 'B', 'C']) [cells[`${col}2`], cells[`${col}3`]] = [cells[`${col}3`], cells[`${col}2`]];
  const after = sync(workbook, link, [response('a', 'Alicia', 1, 5), bob]);
  assert.deepEqual(after.column('C'), ['Bob', 'Alice', '', '', '']);
});

test('a link from before rows had keys finds its rows by what they say', () => {
  const { workbook, link } = start();
  const tab = workbook.tabs[0];
  delete tab.rowKeys;
  delete tab.colKeys;
  sortRange(workbook, 0, { r1: 1, c1: 0, r2: 2, c2: 2 }, 2, false, new Engine(workbook));
  const { salt: _salt, updated: _updated, ...old } = link;
  assert.deepEqual(sync(workbook, old, [response('a', 'Alicia', 1, 5), bob, carol]).column('C'), ['Bob', 'Alicia', 'Carol', '', '']);
});

test('row keys don’t name accounts, and templates leave them out', () => {
  const { workbook } = start();
  assert.ok(!JSON.stringify(workbook.tabs[0].rowKeys).includes('plc'));
  assert.equal(withoutResponses(workbook).tabs[0].rowKeys, undefined);
});

test('an old link matches by time when the name is written differently now', () => {
  const { workbook, link } = start();
  delete workbook.tabs[0].rowKeys;
  workbook.tabs[0].cells.B2 = { v: 'Ally' };
  const { salt: _salt, ...old } = link;
  const after = sync(workbook, old, [response('a', 'Alicia', 1, 5), bob]);
  assert.deepEqual(after.column('C'), ['Alicia', 'Bob', '', '', '']);
  assert.equal(after.unmatched, 0);
});

test('renaming a question to the owner’s heading leaves their column alone', () => {
  const { workbook, link } = start();
  workbook.tabs[0].cells.D1 = { v: 'Notes' };
  workbook.tabs[0].cells.D2 = { v: 'called' };
  const renamed = itemsFrom([{ id: 'name', type: 'short', title: 'Notes' }]);
  const after = sync(workbook, link, [response('a', 'Alicia', 1, 5), bob], renamed);
  assert.deepEqual(after.column('D'), ['called', '', '', '', '']);
  assert.deepEqual(after.column('C'), ['Alicia', 'Bob', '', '', '']);
});

test('headings and the frozen row stay as someone made them', () => {
  const { workbook, link } = start();
  const [tab] = workbook.tabs;
  assert.deepEqual([tab.cells.A1.s, tab.cells.C1.s, tab.frozenRows], [{ b: true }, { b: true }, 1]);
  tab.cells.A1.s = { b: true, fill: '#ffcc00' };
  delete tab.cells.C1.s;
  delete tab.frozenRows;
  const after = sync(workbook, link, [alice, bob, carol]).workbook.tabs[0];
  assert.deepEqual([after.cells.A1.s, after.cells.C1.s, after.frozenRows, after.cells.C4.v], [{ b: true, fill: '#ffcc00' }, undefined, undefined, 'Carol']);
  // Emptied, it's written again.
  delete tab.cells.A1;
  assert.deepEqual(sync(workbook, link, [alice, bob]).workbook.tabs[0].cells.A1, { v: 'Timestamp', s: { b: true } });
});
