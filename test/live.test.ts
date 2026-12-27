import assert from 'node:assert/strict';
import { test } from 'node:test';
import { history, undo } from 'prosemirror-history';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { addColumnAfter, addRowAfter, CellSelection, deleteColumn, deleteRow, TableMap } from 'prosemirror-tables';
import { docFromLeaflet } from '../src/client/editor/leaflet.ts';
import { schema } from '../src/client/editor/schema.ts';
import { keepSelection, LiveDoc, liveTableEditing, repairFirst } from '../src/client/live/doc.ts';
import { bound, type Entry, INCLUDED_HOURS, DEFAULT_CAP_HOURS, liveKeysFrom, MAX_KEYS, newKey, Sealer, withNewKey } from '../src/shared/live.ts';

const WHERE = ['did:plc:owner', 'group', 'file', 'epoch'] as const;
const n = schema.nodes;
const cell = (text: string) => n.table_cell.create(null, schema.text(text));
const start = () => docFromLeaflet({ title: 'Plan' }).type.create(null, [
  n.title.create(null, schema.text('Plan')),
  n.paragraph.create(null, schema.text('Bring gloves and bags to the beach.')),
  n.table.create(null, [n.table_row.create(null, [cell('a'), cell('b')]), n.table_row.create(null, [cell('c'), cell('d')])]),
  n.paragraph.create(null, schema.text('See you there.')),
]);

// Puts changes in order as the server does, without being able to read them.
class Server {
  entries: Entry[] = [];
  people: Person[] = [];
  take(from: Person, after: number, data: string) {
    if (after !== this.entries.length) { from.inbox.push(() => { from.live.refused(); }); return; }
    const entry = { seq: after + 1, by: from.did, data };
    this.entries.push(entry);
    for (const person of this.people) person.inbox.push(() => person.live.receive(entry));
  }
}
class Person {
  inbox: Array<() => void | Promise<void>> = [];
  state: EditorState;
  live: LiveDoc;
  cursors = new Map<string, { a: number; h: number }>();
  readonly did: string;
  readonly server: Server;
  constructor(did: string, sealer: Sealer, server: Server, doc = start(), seq = 0) {
    this.did = did;
    this.server = server;
    this.live = new LiveDoc(sealer, did, {
      state: () => this.state,
      dispatch: (tr) => this.apply(tr),
      send: (after, data) => server.take(this, after, data),
      page: `page-${did}`,
      cursor: (by, page, at) => { assert.equal(page, `page-${by}`); this.cursors.set(by, at); },
    }, seq);
    this.state = EditorState.create({ doc, plugins: [history(), this.live.plugin(), liveTableEditing(() => server.people[0] === this)] });
    server.people.push(this);
  }
  do(command: (state: EditorState, dispatch: (tr: ReturnType<EditorState['tr']['setMeta']>) => void) => boolean) {
    return command(this.state, (tr) => this.apply(tr as Transaction));
  }
  table(command: Parameters<Person['do']>[0]) { repairFirst(this.state, (tr) => this.apply(tr)); this.do(command); }
  apply(tr: Transaction) { this.state = this.state.apply(keepSelection(tr, this.state.selection)); }
  type(text: string, pos: number) { this.apply(this.state.tr.insertText(text, pos)); }
  async hear() { await this.inbox.shift()?.(); }
}
const settle = async (server: Server) => {
  for (let i = 0; i < 2000; i += 1) {
    for (const person of server.people) { while (person.inbox.length) await person.hear(); await person.live.push(); }
    if (server.people.every((p) => !p.inbox.length && !p.live.unsent)) return;
  }
  assert.fail('never settled');
};
const sealer = (key = newKey()) => Sealer.make(key, ...WHERE);

test('only the key opens a message, and only as what it was sent as', async () => {
  const key = newKey();
  const one = await sealer(key);
  const data = await one.seal(bound.steps(4, 'did:plc:a'), { hi: 'Wörld' });
  assert.deepEqual(await one.open(bound.steps(4, 'did:plc:a'), data), { hi: 'Wörld' });
  assert.ok(!atob(data).includes('hi'));
  assert.notEqual(data, await one.seal(bound.steps(4, 'did:plc:a'), { hi: 'Wörld' }));
  await assert.rejects(one.open(bound.steps(5, 'did:plc:a'), data), 'in another place');
  await assert.rejects(one.open(bound.steps(4, 'did:plc:b'), data), 'as someone else');
  await assert.rejects(one.open(bound.snapshot(4), data), 'as something else');
  await assert.rejects((await sealer()).open(bound.steps(4, 'did:plc:a'), data), 'with another key');
  await assert.rejects((await Sealer.make(key, 'did:plc:owner', 'group', 'other', 'epoch')).open(bound.steps(4, 'did:plc:a'), data), 'in another file');
});

test('a group keeps its newest keys, and odd ones are left out', () => {
  let keys = [newKey()];
  for (let i = 0; i < 8; i += 1) keys = withNewKey(keys);
  assert.equal(keys.length, MAX_KEYS);
  assert.deepEqual(liveKeysFrom({ keys }), keys);
  assert.deepEqual(liveKeysFrom({ keys: [{ id: 'x', key: 'short' }, null, keys[0]] }), [keys[0]]);
  assert.deepEqual(liveKeysFrom(undefined), []);
  assert.ok(DEFAULT_CAP_HOURS < INCLUDED_HOURS);
});

test('typing in the same place at once ends the same for both, and undo takes back only your own', async () => {
  const server = new Server(), key = await sealer();
  const a = new Person('did:plc:a', key, server), b = new Person('did:plc:b', key, server);
  a.type('AAA', 7);
  b.type('BBB', 7);
  await settle(server);
  assert.ok(a.state.doc.eq(b.state.doc));
  assert.match(a.state.doc.child(1).textContent, /^(AAABBB|BBBAAA)Bring/);
  a.do(undo);
  await settle(server);
  assert.ok(a.state.doc.eq(b.state.doc));
  assert.match(b.state.doc.child(1).textContent, /^BBBBring/);
});

test('people typing from the same spot never end up inside each other\'s words', async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    let s = seed * 7919;
    const random = (max: number) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * max); };
    const server = new Server(), key = await sealer();
    const words = ['aaaaaa', 'bbbbbb', 'cccccc'];
    const all = words.map((word) => new Person(`did:plc:${word[0]}`, key, server));
    for (const person of all) person.apply(person.state.tr.setSelection(TextSelection.create(person.state.doc, 7)));
    const left = words.map((word) => [...word]);
    while (left.some((letters) => letters.length)) {
      const i = random(3);
      const letter = left[i].shift();
      if (letter) all[i].apply(all[i].state.tr.insertText(letter));
      for (const person of all) { if (random(2)) await person.hear(); if (random(2)) await person.live.push(); }
    }
    await settle(server);
    const text = all[0].state.doc.child(1).textContent;
    assert.ok(words.every((word) => text.includes(word)), `seed ${seed}: ${text}`);
    assert.ok(all.every((person) => person.state.doc.eq(all[0].state.doc)));
  }
});

test('someone\'s cursor lands after what they typed, wherever you are typing', async () => {
  const server = new Server(), key = await sealer();
  const a = new Person('did:plc:a', key, server), b = new Person('did:plc:b', key, server);
  a.state = a.state.apply(a.state.tr.setSelection(TextSelection.create(a.state.doc, 13)).insertText('warm ', 13));
  await a.live.push();
  b.type('Please ', 7);
  while (b.inbox.length) await b.hear();
  const at = b.cursors.get('did:plc:a')!;
  assert.equal(b.state.doc.textBetween(at.a - 5, at.a), 'warm ');
});

test('joining later starts from the snapshot and what came after', async () => {
  const server = new Server(), key = await sealer();
  const a = new Person('did:plc:a', key, server), b = new Person('did:plc:b', key, server);
  a.type('One ', 7);
  await settle(server);
  const snapshot = { seq: a.live.seq, data: await key.seal(bound.snapshot(a.live.seq), { doc: a.state.doc.toJSON(), at: null }) };
  b.type('Two ', 7);
  a.type('Three ', 1);
  await settle(server);
  const { doc, seq } = await LiveDoc.open(key, snapshot, server.entries);
  assert.ok(doc.eq(a.state.doc));
  assert.equal(seq, server.entries.length);
  const late = new Person('did:plc:late', key, server, doc, seq);
  late.type('Late ', 7);
  await settle(server);
  assert.ok(a.state.doc.eq(late.state.doc) && b.state.doc.eq(late.state.doc));
  await assert.rejects(LiveDoc.open(key, snapshot, server.entries.slice(snapshot.seq + 1)), /missing/);
});

// Adding a row and a column at the same moment leaves a table with uneven rows.
const inTable = (person: Person, row: number, col: number) => {
  let pos = -1;
  person.state.doc.descendants((node, at) => { if (node.type === n.table && pos < 0) pos = at; return pos < 0; });
  if (pos < 0) return false;
  const table = person.state.doc.nodeAt(pos)!, map = TableMap.get(table);
  const offset = map.map[(row % map.height) * map.width + (col % map.width)];
  // A gap in a table that hasn't been repaired yet has no cell to pick.
  if (!offset) return false;
  const at = pos + 1 + offset;
  person.state = person.state.apply(person.state.tr.setSelection(CellSelection.create(person.state.doc, at) as never));
  return true;
};
const even = (person: Person) => {
  person.state.doc.check();
  person.state.doc.descendants((node) => { if (node.type === n.table) assert.equal(TableMap.get(node).problems, null, 'a table was left uneven'); });
};

test('a row and a column added at once leave an even table for everyone', async () => {
  const server = new Server(), key = await sealer();
  const all = ['a', 'b', 'c'].map((name) => new Person(`did:plc:${name}`, key, server));
  inTable(all[1], 0, 0); all[1].do(addRowAfter);
  inTable(all[2], 0, 1); all[2].do(addColumnAfter);
  await settle(server);
  for (const person of all) { even(person); assert.ok(person.state.doc.eq(all[0].state.doc)); }
  const map = TableMap.get(all[0].state.doc.child(2));
  assert.deepEqual([map.width, map.height], [3, 3]);
});

test('random editing by three people always ends the same for all', async () => {
  // A small generator, so a failure can be run again from its seed.
  for (let seed = 1; seed <= 60; seed += 1) {
    let s = seed * 7919;
    const random = (max: number) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * max); };
    const server = new Server(), key = await sealer();
    const all = ['a', 'b', 'c'].map((name) => new Person(`did:plc:${name}`, key, server));
    for (let turn = 0; turn < 90; turn += 1) {
      const person = all[random(3)];
      const { state } = person;
      const pos = () => TextSelection.near(state.doc.resolve(random(state.doc.content.size))).from;
      switch (random(10)) {
        case 0: case 1: case 2: person.type('xyz'.slice(random(3)), pos()); break;
        case 3: { const a = pos(), b = Math.min(state.doc.content.size - 1, a + random(12)); if (state.doc.resolve(a).sameParent(state.doc.resolve(b))) person.apply(state.tr.delete(a, b)); break; }
        case 4: { const $p = state.doc.resolve(pos()); if ($p.depth === 1 && $p.parent.type === n.paragraph) person.apply(state.tr.split($p.pos)); break; }
        case 5: { const a = pos(), $a = state.doc.resolve(a); if ($a.parent.type === n.paragraph) person.apply(state.tr.addMark($a.start(), $a.end(), schema.marks.strong.create())); break; }
        case 6: if (inTable(person, random(4), random(4))) person.table([addRowAfter, addColumnAfter][random(2)]); break;
        case 7: if (random(3) === 0 && inTable(person, random(4), random(4))) person.table([deleteRow, deleteColumn][random(2)]); break;
        case 8: person.do(undo); break;
        default: await person.live.push();
      }
      // Messages arrive in order, but at any time.
      for (const p of all) if (random(2)) await p.hear();
    }
    await settle(server);
    for (const person of all) {
      assert.ok(person.state.doc.eq(all[0].state.doc), `seed ${seed}: ${person.did} differs`);
      assert.doesNotThrow(() => even(person), `seed ${seed}`);
    }
  }
});
