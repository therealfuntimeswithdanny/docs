import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FUNCTION_NAMES } from '../src/client/sheets/engine.ts';
import { FUNCTION_HELP } from '../src/client/sheets/help.ts';
import { SHARED_ROUTE } from '../src/shared/share.ts';
import { SHARED_SHEET_ROUTE, sharedSheetPath, sheetShareDescription } from '../src/shared/sheetShare.ts';
import { previewImagePrefix, previewTags } from '../src/worker/share.ts';

const workbook = {
  tabs: [
    { id: 'a', name: 'Budget', cells: { B1: { v: 'Amount' }, A1: { v: 'Item' }, A2: { v: 'Rent' }, B2: { v: '1200' }, B3: { v: '=SUM(B2)' }, A10: { v: "'007" } } },
    { id: 'b', name: 'Notes', cells: {} },
  ],
};

test('every function has help', () => {
  const missing = FUNCTION_NAMES.filter((name) => !FUNCTION_HELP[name]);
  assert.deepEqual(missing, []);
});

test('a shared spreadsheet is described by its first rows, without formulas', () => {
  assert.equal(sheetShareDescription(workbook), 'Item · Amount — Rent · 1200 — 007 (2 sheets)');
  assert.equal(sheetShareDescription({ tabs: [] }), '');
});

test('shared spreadsheet links have their own route', () => {
  const path = sharedSheetPath('did:plc:abc', '3l');
  assert.equal(path, '/app/sheets/did:plc:abc/3l');
  assert.ok(SHARED_SHEET_ROUTE.test(path));
  assert.ok(!SHARED_ROUTE.test(path));
  // A spreadsheet of your own is /app/sheets/{rkey}, not a shared one.
  assert.ok(!SHARED_SHEET_ROUTE.test('/app/sheets/3l'));
});

test('shared spreadsheet preview tags point at the sheet image and page', () => {
  const html = previewTags({ did: 'did:plc:abc', rkey: '3l', cid: 'bafyreiabcdefghijklmnop', title: 'Budget', workbook }, 'https://docs.example', 'sheet');
  assert.match(html, /<meta property="og:site_name" content="AT Drive: Sheets">/);
  assert.match(html, /<meta property="og:description" content="Item · Amount — Rent · 1200 — 007 \(2 sheets\)">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/docs\.example\/og\/sheet\/did:plc:abc\/3l\.png\?v=efghijklmnop">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/docs\.example\/app\/sheets\/did:plc:abc\/3l">/);
  assert.equal(
    previewImagePrefix(new URL('https://docs.coffeencode.cc/og/sheet/did:plc:abc/3l.png'), 'did:plc:abc', '3l', 'sheet'),
    'sessions/docs.coffeencode.cc/app/sheets/did:plc:abc/3l/',
  );
});
