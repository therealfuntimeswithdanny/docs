import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { deflateSync } from 'fflate';
import { cloneSheet, type Sheet, sumOf } from '../src/client/sheets/changes.ts';
import { LiveSheet } from '../src/client/sheets/live.ts';
import { addr, emptyTab, MAX_COLS, MAX_ROWS, parseAddr, workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import { insertRows, moveRows, renameTab, setCell } from '../src/client/sheets/ops.ts';
import { UndoHistory } from '../src/client/sheets/undo.ts';
import { bound, MAX_DATA, newKey, Sealer } from '../src/shared/live.ts';
import { isPacked, MAX_SHEET_BYTES, PACKED_SHEET_BYTES, packedWorkbook, PLAIN_SHEET_BYTES, SheetTooLarge, storedSheetRecord, storedWorkbook, unpackedWorkbook } from '../src/shared/packedSheet.ts';
import { sheetShareDescription } from '../src/shared/sheetShare.ts';
import { fetchSharedTemplate, fileFromTemplate, newTemplateRecord, publicTemplateRecord, templateFrom, templateShareDescription } from '../src/shared/templates.ts';
import { act, randomOf, randomSheet } from './sheets-random.ts';

// Put together as the app is: Node can't read all of its TypeScript.
const bundle = await build({ entryPoints: ['src/client/store.ts'], bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', logLevel: 'silent' });
const { DocsStore } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`) as typeof import('../src/client/store.ts');

type Rec = Record<string, unknown>;
const rec = (workbook: Workbook) => workbook as unknown as Rec;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
// Dates, words, prices and formulas, about this many bytes of them.
function ledger(size: number): Workbook {
  const r = randomOf(7);
  const tab = { ...emptyTab('Ledger'), id: 'ledger', cols: { B: 220 }, frozenRows: 1, merges: ['H1:I2'] };
  let have = 0;
  for (let row = 0; have < size; row += 1) {
    const texts = [`2026-0${1 + r.int(9)}-${10 + r.int(18)}`, `${r.pick(['Seeds', 'Lumber', 'Café ☕', 'Paint'])} ${r.pick(['spring', 'autumn'])}`, (r.next() * 900).toFixed(2), `=C${row + 1}*1.2`, r.pick(['Ana', 'Ben', 'Chidi'])];
    texts.forEach((v, col) => {
      const cell = row % 4 || col ? { v } : { v, s: { b: true, fill: '#ffee00' } };
      tab.cells[addr(row, col)] = cell;
      have += bytes(cell) + addr(row, col).length + 4;
    });
  }
  return workbookFrom({ tabs: [tab, { ...emptyTab('Notes'), id: 'notes', cells: { C3: { v: '' , s: { i: true } }, C9: { v: 'far' }, AB4: { v: 'x' } } }] });
}
const large = ledger(MAX_SHEET_BYTES - 40_000);

test('a small spreadsheet is stored as it is', () => {
  const small = rec(ledger(20_000));
  assert.equal(storedWorkbook(small), small);
  const record = { title: 'x', workbook: small };
  assert.deepEqual(storedSheetRecord(record), record);
});

test('nearly 3 MB fits in a record, and comes back the same', () => {
  assert.ok(bytes(large) > MAX_SHEET_BYTES - 60_000 && bytes(large) <= MAX_SHEET_BYTES);
  const stored = storedWorkbook(rec(large));
  assert.ok(isPacked(stored));
  // What an account's host takes for a request.
  assert.ok(bytes({ space: 'x'.repeat(300), record: { title: 'x'.repeat(500), workbook: stored } }) < 1_000_000);
  assert.deepEqual(workbookFrom(stored), large);
  assert.equal(storedWorkbook(stored), stored, 'packed once');
});

test('any spreadsheet is the same once packed and read back', () => {
  const pad = { ...emptyTab('Pad'), id: 'pad', cells: { A1: { v: 'z'.repeat(PLAIN_SHEET_BYTES) } } };
  for (let seed = 1; seed <= 60; seed += 1) {
    const r = randomOf(seed);
    const sheet = randomSheet(r);
    for (let i = 0; i < 15; i += 1) act(r, sheet);
    const workbook = workbookFrom({ tabs: [...sheet.tabs, pad] });
    const stored = packedWorkbook(rec(workbook));
    assert.ok(isPacked(stored));
    assert.deepEqual(workbookFrom(stored), workbook, `seed ${seed}`);
  }
});

test('more than 3 MB, or more than an account takes once compressed, is refused', () => {
  assert.throws(() => storedWorkbook(rec(ledger(MAX_SHEET_BYTES + 100_000))), (error: Error) => error instanceof SheetTooLarge && /3\.1 MB; the most is 3 MB/.test(error.message));
  const r = randomOf(3);
  const tab = emptyTab('Codes');
  for (let row = 0; row < 26_000; row += 1) tab.cells[addr(row, 0)] = { v: Array.from({ length: 90 }, () => String.fromCharCode(48 + r.int(74))).join('').replace(/["\\]/g, 'x') };
  assert.ok(bytes({ tabs: [tab] }) < MAX_SHEET_BYTES);
  assert.throws(() => storedWorkbook({ tabs: [tab] }), (error: Error) => error instanceof SheetTooLarge && /once compressed/.test(error.message));
  // Kept in the browser whatever its size.
  assert.ok(isPacked(packedWorkbook({ tabs: [tab] })));
});

test('a packed one that can\'t be read is an error, never an empty spreadsheet', () => {
  const pack = (value: unknown) => ({ packed: Buffer.from(deflateSync(new TextEncoder().encode(JSON.stringify(value)))).toString('base64') });
  for (const bad of [{ packed: '' }, { packed: '%%%' }, { packed: 'AAAA' }, pack({ v: 2, styles: [], tabs: [] }), pack({ tabs: [{ cells: {} }] }), pack({ v: 1, styles: [], tabs: [{ columns: [['A']] }] })]) {
    assert.throws(() => workbookFrom(bad), /damaged/);
  }
  assert.throws(() => workbookFrom(pack({ v: 1, styles: [], tabs: [{ columns: [['A', ['x'.repeat(20_000_000)]]] }] })), /too large to open/);
  assert.throws(() => workbookFrom(pack({ v: 1, styles: [], tabs: [{ columns: [['A', Array(500_000).fill('')]] }] })), /too large to open/);
  // Nothing in it is taken as it comes.
  const odd = workbookFrom(pack({ v: 1, styles: [{ color: 'red;x', b: true }], tabs: [{ id: 'a', name: 'A', columns: [['A', ['ok', -5, 'above', 1e9, 'below'], [1, 1, 9, 5]], ['__proto__', ['x']], ['ZZZ', ['x']]] }] }));
  assert.deepEqual(odd.tabs[0].cells, { A1: { v: 'ok', s: { b: true } } });
  assert.equal(sheetShareDescription({ packed: 'AAAA' }), '');
  assert.equal(sheetShareDescription({ packed: 'AAAA', about: { x: 1 } }), '');
  assert.equal(sheetShareDescription({ packed: 'AAAA', about: 'x'.repeat(900) }).length, 200);
});

test('templates and shared copies of a large one', () => {
  const now = '2026-01-01T00:00:00.000Z';
  const stored = storedSheetRecord(newTemplateRecord('sheet', { title: 'Ledger', body: rec(large) }, 'did:plc:a', now));
  assert.ok(isPacked(stored.workbook));
  assert.deepEqual(templateFrom('sheet', stored).body, large);
  assert.deepEqual(publicTemplateRecord('sheet', stored, 'did:plc:a', now).workbook, large);
  assert.deepEqual(fileFromTemplate('sheet', templateFrom('sheet', stored), 'did:plc:a', now).workbook, large);
  assert.equal(sheetShareDescription(stored.workbook as Rec), sheetShareDescription(rec(large)));
  assert.match(sheetShareDescription(stored.workbook as Rec), /^2026-/);
});

test('the Worker describes a large template without unpacking it', async () => {
  const record = publicTemplateRecord('sheet', { title: 'Ledger', workbook: rec(large) }, 'did:plc:a', '2026-01-01T00:00:00.000Z');
  const value = storedSheetRecord(record);
  const fetcher = (async (url: string) => Response.json(String(url).includes('getRecord') ? { cid: 'c', value } : { id: 'did:plc:a', service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] })) as typeof fetch;
  const read = await fetchSharedTemplate('sheet', 'did:plc:a', 'x', fetcher, false);
  assert.equal(read?.title, 'Ledger');
  assert.deepEqual(read?.body, (value as Rec).workbook);
  assert.equal(templateShareDescription('sheet', read!), sheetShareDescription(rec(large)));
  assert.deepEqual((await fetchSharedTemplate('sheet', 'did:plc:a', 'x', fetcher))?.body, large);
});

test('everything that saves a spreadsheet stores a large one packed', async () => {
  const wrote: Rec[] = [];
  class Store extends DocsStore {
    protected override async put(record: Rec & { $type: string }) { wrote.push(record); }
    protected override async get() { return wrote.at(-1); }
  }
  const session = { did: 'did:plc:a', fetchHandler: async (_path: string, init: { body?: string }) => { wrote.push((JSON.parse(init.body!) as { record: Rec }).record); return new Response('{}'); } };
  const store = new Store(session as unknown as ConstructorParameters<typeof DocsStore>[0]);
  const record = { title: 'x', workbook: rec(large) };
  await store.putSheet('a', record);
  await store.patchSheet('a', { title: 'y' });
  await store.putTemplate('sheet', 'a', record);
  await store.putSheetVersion('a', { sheet: 'a', content: rec(large) });
  await store.putShare('a', record, 'sheet');
  await store.putShare('a', record, 'sheetTemplate');
  assert.equal(wrote.length, 6);
  for (const one of wrote) {
    const held = one.workbook ?? one.content;
    assert.ok(isPacked(held) && held.packed.length <= PACKED_SHEET_BYTES, String(one.$type));
    assert.deepEqual(workbookFrom(held), large);
  }
  assert.equal(wrote[1].title, 'y');
});

test('a host that takes less says so plainly', async () => {
  const session = { did: 'did:plc:a', fetchHandler: async () => new Response(JSON.stringify({ error: 'PayloadTooLarge', message: 'request entity too large' }), { status: 413 }) };
  const store = new DocsStore(session as unknown as ConstructorParameters<typeof DocsStore>[0]);
  await assert.rejects(store.putShare('a', { workbook: { tabs: [] } }, 'sheet'), /too large for your account.s host/);
});

test('addresses', () => {
  const slow = (text: string) => {
    const match = /^([A-Za-z]{1,3})(\d{1,6})$/.exec(text);
    if (!match) return undefined;
    const col = [...match[1].toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const row = Number(match[2]) - 1;
    return row < 0 || row >= MAX_ROWS || col >= MAX_COLS ? undefined : { row, col };
  };
  for (const text of ['A1', 'a1', 'GR50000', 'GS1', 'A50001', 'A0', 'A01', 'A000001', 'A0000001', 'ABCD1', '', 'A', '1', 'A1 ', ' A1', 'A-1', '@1', '[1', '`1', '{1', 'Á1', 'Ł1', 'A1B', 'A１', 'A1\n', '$A$1']) assert.deepEqual(parseAddr(text), slow(text), JSON.stringify(text));
});

test('copies share their cells, and none of them is ever changed in place', () => {
  for (let seed = 1; seed <= 80; seed += 1) {
    const r = randomOf(seed);
    const first = randomSheet(r);
    for (const tab of first.tabs) for (const cell of Object.values(tab.cells)) { Object.freeze(cell); if (cell.s) Object.freeze(cell.s); }
    const was = JSON.stringify(first);
    const copy = cloneSheet(first);
    for (let i = 0; i < 25; i += 1) act(r, copy);
    assert.equal(JSON.stringify(first), was, `seed ${seed}`);
  }
});

test('undo keeps what changed, and gives back exactly what was there', () => {
  const past = new UndoHistory<number>(100);
  const texts = ['', 'a', 'a😀b', 'a😁b', 'a😁', '😀😁', 'aaaa', 'aaa', 'aaaaaa', '\uFEFFx', 'b\uFEFFx', 'é', 'è'];
  for (let i = 1; i < texts.length; i += 1) past.add(texts[i - 1], texts[i], i);
  let now = texts.at(-1)!;
  for (let round = 0; round < 2; round += 1) {
    for (let i = texts.length - 1; i > 0; i -= 1) { const step = past.undo(now, i)!; assert.deepEqual(step, { text: texts[i - 1], where: i }); now = step.text; }
    assert.equal(past.undo(now, 0), undefined);
    for (let i = 1; i < texts.length; i += 1) { now = past.redo(now, i)!.text; assert.equal(now, texts[i]); }
    assert.ok(!past.canRedo);
  }
  // Read back in, the same can be written another way.
  const odd = new UndoHistory<number>();
  odd.add('{"a":1,"b":1}', '{"a":2,"b":1}', 1);
  odd.add('{"a":2,"b":1}', '{"a":2,"b":2}', 2);
  assert.equal(odd.undo('{"b":2,"a":2}', 3)!.text, '{"a":2,"b":1}');
  assert.equal(odd.undo('{"b":1,"a":2}', 3)!.text, '{"a":1,"b":1}');
  assert.equal(odd.redo('{"b":1,"a":1}', 3)!.text, '{"b":1,"a":2}');
  assert.equal(odd.redo('{"a":2,"b":1}', 3)!.text, '{"b":2,"a":2}');
  odd.add('{"a":9}', '{"a":10}', 4);
  assert.equal(odd.canRedo, false);
  assert.equal(odd.undo('{"a":10}', 5)!.text, '{"a":9}');
  // The oldest go when there are too many, or they're too much together.
  const few = new UndoHistory<number>(3, 1000);
  for (let i = 0; i < 6; i += 1) few.add(`${i}`, `${i + 1}`, i);
  assert.deepEqual([few.undo('6', 0)!.text, few.undo('5', 0)!.text, few.undo('4', 0)!.text, few.undo('3', 0)], ['5', '4', '3', undefined]);
  few.add('x'.repeat(900), 'y', 0);
  few.add('y', 'z'.repeat(900), 0);
  few.add('z'.repeat(900), 'w', 0);
  assert.equal(few.undo('w', 0)!.text, 'z'.repeat(900));
  assert.equal(few.undo('z'.repeat(900), 0)!.text, 'y');
  assert.equal(few.undo('y', 0), undefined);
});

test('a large spreadsheet edited together: importing one, and starting from a snapshot', async () => {
  const owner = 'did:plc:owner';
  const seal = await Sealer.make(newKey(), owner, 'group', 'file', 'epoch');
  const start = (): Sheet => ({ title: 'Plan', tabs: [{ ...emptyTab('One'), id: 'a', cells: { A1: { v: 'a' }, B1: { v: '=Ledger!C2' } } }] });
  const sent: Array<{ after: number; data: string }> = [];
  const host = { show: () => {}, selected: () => undefined, dropped: () => assert.fail('dropped'), send: (after: number, data: string) => { sent.push({ after, data }); } };
  const ann = new LiveSheet(seal, owner, owner, host, start(), 0);
  const ben = new LiveSheet(seal, 'did:plc:ben', owner, { ...host, send: () => assert.fail('nothing to send') }, start(), 0);
  const next = cloneSheet(ann.sheet);
  next.tabs.push(large.tabs[0]);
  assert.ok(Array.isArray(ann.edit(next)));
  assert.equal(sumOf(ann.sheet), sumOf(next));
  let seq = 0;
  const deliver = async () => {
    for (let i = 0; i < 50 && ann.unsent; i += 1) {
      await ann.push();
      const { after, data } = sent[seq];
      assert.ok(data.length <= MAX_DATA);
      assert.equal(after, seq);
      seq += 1;
      for (const side of [ann, ben]) await side.receive({ seq, by: owner, data });
    }
  };
  await deliver();
  assert.ok(seq > 1, 'in several parts');
  assert.equal(sumOf(ben.sheet), sumOf(next));

  // Small changes to it, and ones that move everything.
  const change = async (mutate: (sheet: Sheet) => Parameters<LiveSheet['edit']>[1]) => {
    const copy = cloneSheet(ann.sheet);
    ann.edit(copy, mutate(copy));
    await deliver();
    assert.equal(sumOf(ben.sheet), sumOf(copy));
  };
  await change((sheet) => { setCell(sheet.tabs[1], 5, 1, { v: 'typed' }); return []; });
  await change((sheet) => { insertRows(sheet, 1, 2, 1); return [{ t: 'shift', tab: 'ledger', name: 'Ledger', axis: 'row', at: 2, count: 1 }]; });
  await change((sheet) => {
    const rows = Array.from({ length: 20_000 }, (_, i) => 20_009 - i);
    moveRows(sheet.tabs[1], rows, 0, 4);
    return [{ t: 'sort', tab: 'ledger', rows, c1: 0, c2: 4 }];
  });
  await change((sheet) => { renameTab(sheet, 1, 'Books'); return []; });

  const content = ann.content();
  const data = await seal.seal(bound.snapshot(seq), { doc: content, at: null });
  assert.ok(data.length <= MAX_DATA, 'the snapshot fits in a message');
  const opened = await LiveSheet.open(seal, { seq, data }, [], owner);
  assert.equal(sumOf(opened.doc), sumOf(ann.sheet));

  // And all of it taken back.
  while (ann.canUndo) ann.undo();
  await deliver();
  assert.equal(sumOf(ann.sheet), sumOf(start()));
  assert.equal(sumOf(ben.sheet), sumOf(start()));
});

test('what isn\'t packed is left alone', () => {
  for (const value of [undefined, null, 5, 'x', { tabs: [] }, { packed: 5 }]) assert.equal(unpackedWorkbook(value), value);
});
