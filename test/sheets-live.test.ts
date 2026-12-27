import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloneSheet, type Op, type Sheet, sheetFrom, sumOf } from '../src/client/sheets/changes.ts';
import { LiveSheet, type Selected } from '../src/client/sheets/live.ts';
import { clearHiddenCells, emptyTab } from '../src/client/sheets/model.ts';
import { insertRows, setCell } from '../src/client/sheets/ops.ts';
import { bound, type Entry, newKey, Sealer } from '../src/shared/live.ts';
import { act, randomOf, randomSheet } from './sheets-random.ts';

const OWNER = 'did:plc:owner';
const sealer = () => Sealer.make(newKey(), OWNER, 'group', 'file', 'epoch');
const start = (): Sheet => ({ title: 'Plan', tabs: [{ ...emptyTab('One'), id: 'a', cells: { A1: { v: 'a' }, A2: { v: 'b' }, A3: { v: 'c' }, B1: { v: '=A3' } } }, { ...emptyTab('Two'), id: 'b' }] });

// Puts changes in order as the server does, without being able to read them.
class Server {
  entries: Entry[] = [];
  people: Person[] = [];
  take(from: Person, after: number, data: string) {
    if (from.offline) return;
    if (after !== this.entries.length) { from.inbox.push(() => { from.live.refused(); }); return; }
    const entry = { seq: after + 1, by: from.did, data };
    this.entries.push(entry);
    for (const person of this.people) if (!person.offline) person.inbox.push(() => person.live.receive(entry));
  }
}
class Person {
  inbox: Array<() => void | Promise<void>> = [];
  live: LiveSheet;
  offline = false;
  selected: Selected = { tab: 'a', a: [0, 0], h: [0, 0] };
  cursors = new Map<string, Selected>();
  dropped = 0;
  readonly did: string;
  readonly server: Server;
  constructor(did: string, seal: Sealer, server: Server, sheet = start(), seq = 0) {
    this.did = did;
    this.server = server;
    this.live = new LiveSheet(seal, did, OWNER, {
      show: () => {}, selected: () => this.selected, dropped: () => { this.dropped += 1; }, page: `page-${did}`,
      send: (after, data) => server.take(this, after, data),
      cursor: (by, page, at) => { assert.equal(page, `page-${by}`); this.cursors.set(by, at); },
    }, sheet, seq);
    server.people.push(this);
  }
  do(mutate: (sheet: Sheet) => Op[] | void) {
    const next = cloneSheet(this.live.sheet);
    const known = mutate(next) ?? [];
    for (const tab of next.tabs) clearHiddenCells(tab);
    return this.live.edit(next, known);
  }
  type(v: string, row: number, col: number, tab = 0) { return this.do((sheet) => setCell(sheet.tabs[tab], row, col, { v, s: undefined })); }
  value(key: string, tab = 0) { return this.live.sheet.tabs[tab].cells[key]?.v ?? ''; }
  async hear() { await this.inbox.shift()?.(); }
  drop() { this.offline = true; this.inbox = []; }
  // Back again: what was missed, then what's waiting here, as session.ts does.
  back() {
    this.offline = false;
    for (const entry of this.server.entries.slice(this.live.seq)) this.inbox.push(() => this.live.receive(entry));
    this.inbox.push(() => { this.live.refused(); });
  }
}
const settle = async (server: Server) => {
  for (let i = 0; i < 5000; i += 1) {
    for (const person of server.people) { while (person.inbox.length) await person.hear(); await person.live.push(); }
    if (server.people.every((p) => !p.inbox.length && !p.live.unsent)) return;
  }
  assert.fail('never settled');
};
const two = async () => { const server = new Server(), key = await sealer(); return { server, key, a: new Person(OWNER, key, server), b: new Person('did:plc:b', key, server) }; };

test('everyone ends with the same, whatever they do and whenever they join', async () => {
  let entries = 0;
  for (let seed = 1; seed <= 100; seed += 1) {
    const r = randomOf(seed), server = new Server(), key = await sealer();
    const first = randomSheet(r);
    const snapshot = { seq: 0, data: await key.seal(bound.snapshot(0), { doc: first, at: null }) };
    for (const did of [OWNER, 'did:plc:b', 'did:plc:c']) new Person(did, key, server, first);
    for (let step = 0; step < 240; step += 1) {
      const person = r.pick(server.people);
      switch (r.int(20)) {
        case 0: person.live.undo(); break;
        case 1: person.live.redo(); break;
        case 2: if (person.offline) person.back(); else if (!r.int(4)) person.drop(); break;
        case 3: case 4: case 5: case 6: case 7: await person.live.push(); break;
        case 8: case 9: case 10: case 11: case 12: case 13: case 14: case 15: await person.hear(); break;
        default: person.do((sheet) => act(r, sheet, person.did === OWNER));
      }
      if (step === 120) {
        const opened = await LiveSheet.open(key, snapshot, server.entries, OWNER);
        new Person('did:plc:late', key, server, opened.doc, opened.seq);
      }
    }
    for (const person of server.people) if (person.offline) person.back();
    await settle(server);
    const sums = server.people.map((p) => [sumOf(p.live.sheet), sumOf(p.live.content() as Sheet)]).flat();
    assert.equal(new Set(sums).size, 1, `seed ${seed}`);
    const opened = await LiveSheet.open(key, snapshot, server.entries, OWNER);
    assert.equal(sumOf(opened.doc), sums[0], `seed ${seed}: opened later`);
    assert.equal(sumOf(sheetFrom(JSON.parse(JSON.stringify(opened.doc)))), sums[0], `seed ${seed}: saved and read`);
    entries += server.entries.length;
  }
  assert.ok(entries > 1500, `${entries} changes`);
});

test('two people in one cell: the last to press Enter wins, and undo brings yours back', async () => {
  const { server, a, b } = await two();
  a.type('mine', 0, 0);
  await settle(server);
  b.type('theirs', 0, 0);
  await settle(server);
  assert.deepEqual([a.value('A1'), b.value('A1')], ['theirs', 'theirs']);
  a.live.undo();
  await settle(server);
  assert.deepEqual([a.value('A1'), b.value('A1')], ['mine', 'mine']);
  a.live.undo();
  await settle(server);
  assert.equal(b.value('A1'), 'a');
  a.live.redo();
  assert.equal(a.value('A1'), 'mine');
});

test('undo leaves what others did alone', async () => {
  const { server, a, b } = await two();
  a.do((sheet) => { for (let row = 0; row < 3; row += 1) setCell(sheet.tabs[0], row, 3, { v: `a${row}` }); });
  await settle(server);
  b.type('b', 1, 3);
  b.do((sheet) => { insertRows(sheet, 0, 0, 2); return [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 0, count: 2 }]; });
  await settle(server);
  assert.deepEqual([a.value('D3'), a.value('D4'), a.value('D5'), a.value('B3')], ['a0', 'b', 'a2', '=A5']);
  a.live.undo();
  await settle(server);
  assert.deepEqual([b.value('D3'), b.value('D4'), b.value('D5'), b.value('A3')], ['', 'b', '', 'a']);
  assert.equal(a.live.undo(), undefined);
  b.live.undo();
  b.live.undo();
  await settle(server);
  assert.deepEqual([a.value('A1'), a.value('D2')], ['a', 'a1']);
});

test('deleted rows come back with what was in them, around what was added since', async () => {
  const { server, a, b } = await two();
  a.do((sheet) => { insertRows(sheet, 0, 1, -2); return [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 1, count: -2 }]; });
  await settle(server);
  assert.equal(b.value('B1'), '=#REF!');
  b.do((sheet) => { insertRows(sheet, 0, 0, 1); return [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 0, count: 1 }]; });
  b.type('top', 0, 0);
  await settle(server);
  a.live.undo();
  await settle(server);
  assert.deepEqual(['A1', 'A2', 'A3', 'A4', 'B2'].map((key) => b.value(key)), ['top', 'a', 'b', 'c', '=A4']);
});

test('changed while away: yours goes on top, and undoing it brings back theirs', async () => {
  const { server, a, b } = await two();
  a.drop();
  a.type('one', 0, 0);
  a.type('two', 0, 0);
  a.type('kept', 6, 0);
  b.type('theirs', 0, 0);
  await settle(server).catch(() => {});
  a.back();
  await settle(server);
  assert.deepEqual([b.value('A1'), b.value('A7')], ['two', 'kept']);
  a.live.undo();
  a.live.undo();
  assert.equal(a.value('A1'), 'one');
  a.live.undo();
  await settle(server);
  assert.equal(b.value('A1'), 'theirs');
});

test('a batch that got through before the connection dropped isn\'t sent twice', async () => {
  const { server, a, b } = await two();
  a.do((sheet) => { insertRows(sheet, 0, 0, 1); return [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 0, count: 1 }]; });
  await a.live.push();
  assert.equal(server.entries.length, 1);
  a.drop();
  a.type('new', 0, 0);
  a.back();
  await settle(server);
  assert.deepEqual([b.value('A1'), b.value('A2'), b.value('A3')], ['new', 'a', 'b']);
  assert.equal(server.entries.length, 2);
});

test('cells protected meanwhile keep what they had, and whoever wrote in them hears', async () => {
  const { server, a, b } = await two();
  a.do((sheet) => { sheet.tabs[0].locks = ['A1:A3']; });
  b.type('late', 0, 0);
  b.type('fine', 0, 5);
  await a.live.push();
  await settle(server);
  assert.deepEqual([a.value('A1'), b.value('A1'), a.value('F1'), b.dropped], ['a', 'a', 'fine', 1]);
  assert.equal(b.type('again', 0, 0), 'denied');
  assert.equal(b.value('A1'), 'a');
  assert.ok(Array.isArray(a.type('me', 0, 0)));
});

test('where people are follows the rows around them', async () => {
  const { server, a, b } = await two();
  a.selected = { tab: 'a', a: [2, 0], h: [2, 1] };
  a.type('x', 5, 5);
  b.do((sheet) => { insertRows(sheet, 0, 0, 1); return [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 0, count: 1 }]; });
  assert.equal(a.live.selected(), undefined);
  await a.live.push();
  await b.hear();
  assert.deepEqual(b.cursors.get(OWNER), { tab: 'a', a: [3, 0], h: [3, 1] });
  await settle(server);
  assert.deepEqual(a.live.selected(), { ...a.selected, seq: 2 });
  assert.deepEqual(b.live.here(1, { tab: 'a', a: [0, 0], h: [0, 0] }), { tab: 'a', a: [1, 0], h: [1, 0] });
  assert.equal(b.live.here(2, { tab: 'gone', a: [0, 0], h: [0, 0] })?.tab, 'gone');
});

test('a page that has something else finds out', async () => {
  const { server, a, b } = await two();
  (b.live.content() as Sheet).tabs[0].cells.Z9 = { v: 'odd' };
  a.type('x', 0, 0);
  await a.live.push();
  await assert.rejects(b.live.receive(server.entries[0]), /same spreadsheet/);
});
