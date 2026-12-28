import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOps, changesBetween, type Contents, contentsOf, mergeDecks, mergeTrees, sumOf, treeFrom, treeOf } from '../src/client/decks/changes.ts';
import { createHistory } from '../src/client/decks/history.ts';
import { cellAfter } from '../src/client/decks/arrange.ts';
import { LiveDeck, liveDoc, type Place, placeFrom } from '../src/client/decks/live.ts';
import { type Deck, deckFrom, type Item, type TableItem } from '../src/client/decks/model.ts';
import { flatOf, mergeStyled, parasOfFlat, splicePieces, styledSplice } from '../src/client/live/styled.ts';
import { opsFrom, type Tree } from '../src/client/live/tree.ts';
import { bound, type Entry, newKey, Sealer } from '../src/shared/live.ts';
import { sampleDeck } from './deck-sample.ts';
import { act, randomDeck } from './decks-random.ts';
import { randomOf } from './sheets-random.ts';

const sealer = () => Sealer.make(newKey(), 'did:plc:owner', 'group', 'file', 'epoch');
const words = (text: string, more = {}) => ({ paras: [{ runs: [{ t: text, ...more }] }] });
const cell = (text: string) => ({ text: words(text) });
const small = (): Contents => ({ title: 'Talk', deck: deckFrom({
  size: { w: 1920, h: 1080 },
  slides: [
    { id: 's1', layout: 'title', items: [
      { id: 'a', type: 'shape', geom: 'rect', x: 0, y: 0, w: 500, h: 200, text: words('Hello world') },
      { id: 't', type: 'table', x: 0, y: 300, cols: [200, 200], rows: [60, 60], cells: [[cell('A'), cell('B')], [cell('C'), cell('D')]] },
    ] },
    { id: 's2', layout: 'blank', items: [{ id: 'b', type: 'shape', geom: 'ellipse', x: 10, y: 10, w: 90, h: 90 }] },
    { id: 's3', layout: 'blank', items: [] },
  ],
}) });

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
  live: LiveDeck;
  title: string;
  history: ReturnType<typeof createHistory>;
  offline = false;
  at: Place | undefined;
  places = new Map<string, Place>();
  readonly did: string;
  readonly server: Server;
  constructor(did: string, seal: Sealer, server: Server, contents = small(), seq = 0) {
    this.did = did;
    this.server = server;
    this.live = new LiveDeck(seal, did, {
      show: () => { this.title = this.live.contents.title; this.history.receive(this.live.contents.deck); }, selected: () => this.at, page: `page-${did}`,
      send: (after, data) => server.take(this, after, data), cursor: (by, _page, at) => { this.places.set(by, at); },
    }, liveDoc(contents), seq);
    this.title = this.live.contents.title;
    this.history = createHistory(this.live.contents.deck, () => ({ slide: '', items: [] }), () => { this.live.edit({ title: this.title, deck: this.history.deck }); });
    server.people.push(this);
  }
  get deck() { return this.history.deck; }
  item<T extends Item>(id: string) { return this.deck.slides.flatMap((slide) => slide.items).find((one) => one.id === id) as T; }
  words(id: string) { return flatOf((this.item<Item & { text: { paras: never[] } }>(id)).text.paras).text.trimEnd(); }
  do(change: (contents: Contents) => Contents) {
    const next = change({ title: this.title, deck: this.deck });
    this.title = next.title;
    if (next.deck === this.deck) this.live.edit(next); else this.history.set(next.deck);
  }
  change(id: string, change: (item: any) => Item) {
    this.do(({ title, deck }) => ({ title, deck: { ...deck, slides: deck.slides.map((slide) => (slide.items.some((one) => one.id === id) ? { ...slide, items: slide.items.map((one) => (one.id === id ? change(one) : one)) } : slide)) } }));
  }
  type(id: string, text: string, more = {}) { this.change(id, (one) => ({ ...one, text: words(text, more) })); }
  async hear() { await this.inbox.shift()?.(); }
  drop() { this.offline = true; this.inbox = []; }
  back() {
    this.offline = false;
    for (const entry of this.server.entries.slice(this.live.seq)) this.inbox.push(() => this.live.receive(entry));
    this.inbox.push(() => { this.live.refused(); });
  }
}
async function settle(server: Server) {
  for (let i = 0; i < 2000; i += 1) {
    for (const person of server.people) { while (person.inbox.length) await person.hear(); await person.live.push(); }
    if (server.people.every((person) => !person.live.unsent && !person.inbox.length)) return;
  }
  assert.fail('never settles');
}
const pair = async (contents?: Contents) => {
  const seal = await sealer();
  const server = new Server();
  return { seal, server, maya: new Person('did:plc:maya', seal, server, contents), ben: new Person('did:plc:ben', seal, server, contents) };
};
const sameFor = (...people: Person[]) => { for (const person of people) assert.deepEqual({ title: person.title, deck: person.deck }, { title: people[0].title, deck: people[0].deck }); };

test('presentations together: two people typing in the same text box both keep what they wrote', async () => {
  const { server, maya, ben } = await pair();
  maya.type('a', 'Hello big world');
  ben.type('a', 'Hello world, and you');
  await settle(server);
  assert.equal(maya.words('a'), 'Hello big world, and you');
  sameFor(maya, ben);
});

test('presentations together: one makes words bold while another types between them', async () => {
  const { server, maya, ben } = await pair();
  maya.change('a', (one) => ({ ...one, text: { paras: [{ align: 'center', runs: [{ t: 'Hello world', b: true }] }] } }));
  ben.type('a', 'Hello, world', { color: 'a2' });
  await settle(server);
  const [para] = ben.item<Item & { text: { paras: Array<{ align?: string; runs: Array<{ t: string; b?: boolean; color?: string }> }> } }>('a').text.paras;
  assert.equal(para.align, 'center');
  assert.equal(para.runs.map((run) => run.t).join(''), 'Hello, world');
  assert.deepEqual(para.runs.filter((run) => !run.b).map((run) => run.t), [',']);
  assert.ok(para.runs.every((run) => run.color === 'a2'));
  sameFor(maya, ben);
});

test('presentations together: typing from the same spot, nobody ends up inside another\'s words', async () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const r = randomOf(seed);
    const seal = await sealer();
    const server = new Server();
    const all = ['aaaaaa', 'bbbbbb', 'cccccc'].map((word) => ({ word, left: [...word], one: new Person(`did:plc:${word[0]}`, seal, server) }));
    const caret = (text: string, letter: string, start: number) => (text.includes(letter) ? text.lastIndexOf(letter) + 1 : start);
    const notes = (one: Person) => one.deck.slides[0].notes ?? '';
    while (all.some(({ left }) => left.length)) {
      const { left, one } = r.pick(all);
      const letter = left.shift();
      if (letter) {
        const text = one.words('a');
        // A cursor stays before what others add right at it.
        const at = caret(text, letter, 5);
        one.type('a', text.slice(0, at) + letter + text.slice(at));
        const was = notes(one), to = caret(was, letter, 0);
        one.do(({ title, deck }) => ({ title, deck: { ...deck, slides: deck.slides.map((slide, i) => (i ? slide : { ...slide, notes: was.slice(0, to) + letter + was.slice(to) })) } }));
      }
      for (const { one: person } of all) { if (r.int(2)) await person.hear(); if (r.int(2)) await person.live.push(); }
    }
    await settle(server);
    for (const { one } of all) for (const text of [one.words('a'), notes(one)]) {
      assert.ok(all.every(({ word }) => text.includes(word)), `seed ${seed}: ${text}`);
      assert.equal(text.length, text === notes(one) ? 18 : 29);
    }
  }
});

test('presentations together: both start in an empty box at once', async () => {
  const { server, maya, ben } = await pair();
  maya.type('b', 'one');
  ben.type('b', 'two');
  await settle(server);
  assert.match(maya.words('b'), /^(onetwo|twoone)$/);
  sameFor(maya, ben);
});

test('presentations together: a box moved by one and written in by another, and slides in a new order', async () => {
  const { server, maya, ben } = await pair();
  maya.change('a', (one) => ({ ...one, x: 700, rot: 20 }));
  maya.do(({ title, deck }) => ({ title, deck: { ...deck, slides: [deck.slides[2], deck.slides[0], deck.slides[1]] } }));
  ben.type('a', 'Moved');
  ben.do(({ title, deck }) => ({ title: `${title}!`, deck: { ...deck, slides: [...deck.slides, { id: 's4', layout: 'blank', items: [] }] } }));
  await settle(server);
  sameFor(maya, ben);
  assert.deepEqual(maya.deck.slides.map((slide) => slide.id), ['s3', 's4', 's1', 's2'], 'a new slide stays after the one it was made after');
  assert.deepEqual([maya.item('a').x, maya.item('a').rot, maya.words('a'), maya.title], [700, 20, 'Moved', 'Talk!']);
});

test('presentations together: a row added above while someone writes below, and a column', async () => {
  const { server, maya, ben } = await pair();
  maya.change('t', (one: TableItem) => ({ ...one, rows: [60, ...one.rows], cells: [[cell(''), cell('')], ...one.cells] }));
  ben.change('t', (one: TableItem) => ({ ...one, cells: one.cells.map((row, r) => row.map((at, c) => (r === 1 && c === 0 ? cell('C and more') : at))) }));
  ben.change('t', (one: TableItem) => ({ ...one, cols: [...one.cols, 100], cells: one.cells.map((row, r) => [...row, cell(`new ${r}`)]) }));
  await settle(server);
  sameFor(maya, ben);
  const table = maya.item<TableItem>('t');
  assert.deepEqual(table.cells.map((row) => row.map((at) => flatOf(at.text.paras as never).text.trim())), [['', '', ''], ['A', 'B', 'new 0'], ['C and more', 'D', 'new 1']]);
  assert.deepEqual([table.w, table.h], [500, 180]);
});

test('presentations together: undo takes back your own, not the others’', async () => {
  const { server, maya, ben } = await pair();
  maya.type('a', 'Hello there world');
  await settle(server);
  ben.type('a', 'Hello there world!');
  ben.change('a', (one) => ({ ...one, x: 300 }));
  await settle(server);
  maya.history.undo();
  await settle(server);
  sameFor(maya, ben);
  assert.deepEqual([maya.words('a'), maya.item('a').x], ['Hello world!', 300]);
  maya.history.redo();
  await settle(server);
  assert.equal(ben.words('a'), 'Hello there world!');
  ben.history.undo();
  ben.history.undo();
  await settle(server);
  sameFor(maya, ben);
  assert.deepEqual([maya.words('a'), maya.item('a').x], ['Hello there world', 0]);
});

test('presentations together: a slide someone deleted can be put back by them', async () => {
  const { server, maya, ben } = await pair();
  maya.do(({ title, deck }) => ({ title, deck: { ...deck, slides: deck.slides.slice(1) } }));
  await settle(server);
  ben.change('b', (one) => ({ ...one, x: 77 }));
  await settle(server);
  maya.history.undo();
  await settle(server);
  sameFor(maya, ben);
  assert.deepEqual(ben.deck.slides.map((slide) => slide.id), ['s1', 's2', 's3']);
  assert.equal(ben.item('b').x, 77);
});

test('presentations together: in the middle of a drag, someone else’s change stays when it’s given up', async () => {
  const { server, maya, ben } = await pair();
  maya.history.begin();
  maya.change('a', (one) => ({ ...one, x: 50 }));
  ben.type('a', 'Theirs');
  await settle(server);
  maya.history.cancel();
  await settle(server);
  sameFor(maya, ben);
  assert.deepEqual([maya.words('a'), maya.item('a').x], ['Theirs', 0]);
});

test('presentations together: where someone is writing moves along with the text', async () => {
  const { server, maya, ben } = await pair();
  ben.at = { slide: 's1', items: ['a'], text: { item: 'a', from: 14, to: 14 } };
  ben.type('a', 'Hello world!!!');
  maya.type('a', 'So: Hello world');
  await ben.live.push();
  while (maya.inbox.length) await maya.hear();
  assert.deepEqual(maya.places.get('did:plc:ben')!.text, { item: 'a', from: 18, to: 18 });
  // Sent on its own, before mine had reached them.
  const { seq, ...at } = { ...ben.at, seq: 1 };
  assert.deepEqual(maya.live.here(seq, at)!.text, { item: 'a', from: 18, to: 18 });
  await settle(server);
  assert.equal(ben.live.selected()!.seq, 2);
  maya.do(({ title, deck }) => ({ title, deck: { ...deck, slides: deck.slides.slice(1) } }));
  assert.equal(maya.live.here(2, ben.at)!.text, undefined);
});

test('presentations together: what nobody touched is the very same', async () => {
  const { server, maya, ben } = await pair({ title: 'All', deck: sampleDeck() });
  const before = maya.deck;
  ben.do(({ title, deck }) => ({ title, deck: { ...deck, slides: deck.slides.map((slide, i) => (i === 1 ? { ...slide, notes: 'New' } : slide)) } }));
  await settle(server);
  assert.equal(maya.deck.slides[1].notes, 'New');
  maya.deck.slides.forEach((slide, i) => { if (i !== 1) assert.equal(slide, before.slides[i]); });
  assert.equal(maya.deck.slides[1].items[0], before.slides[1].items[0]);
  assert.equal(maya.deck.theme, before.theme);
});

test('changes to a presentation: what doesn’t belong in one is left out', () => {
  const tree = treeOf(small());
  const before = sumOf(tree);
  const bad: unknown = [
    { t: 'set', p: ['owner'], v: 'me' }, { t: 'set', p: ['__proto__', 'x'], v: 1 }, { t: 'set', p: ['slides', 's1', 'items', 'a', 'id'], v: 'z' }, { t: 'set', p: ['slides', 's1', 'items', 'a', 'type'] },
    { t: 'set', p: ['slides', 's1', 'items', 'a', 'type'], v: 'script' }, { t: 'set', p: ['slides', 's1', 'items', 'a', 'link'], v: 'javascript:alert(1)' }, { t: 'add', p: ['slides'], v: { id: 's1' } }, { t: 'add', p: ['slides'], v: 4 },
    { t: 'add', p: ['slides'], v: { id: 'x'.repeat(41) } }, { t: 'set', p: ['theme', 'heading'], v: 'x;}' }, { t: 'set', p: ['theme', 'colors', 'a1'], v: 'red' }, { t: 'set', p: ['slides', 's1', 'items', 'a', 'fill'], v: { type: 'solid', color: 'url(x)' } },
    { t: 'styled', p: ['slides', 's1', 'items', 'a', 'text', 'paras'], at: 90, del: 1, ins: [['x']] }, { t: 'styled', p: ['slides', 's1', 'items', 'b', 'text', 'paras'], at: 0, del: 0, ins: [['x']] }, { t: 'del', p: ['slides'] }, { t: 'set', p: ['slides'], v: [] },
    { t: 'set', p: ['slides', 's1', 'items', 't', 'grid', 'cells', '9', '0', 'fill'], v: { type: 'solid', color: 'a1' } }, { t: 'set', p: ['slides', 's1', 'items', 't', 'grid', 'cols', '0'] }, { t: 'set', p: ['slides', 's1', 'items', 't', 'grid', 'length'], v: 0 },
    { t: 'set', p: ['slides', 's1', 'items', 't', 'grid'], v: { cols: [] } }, { t: 'del', p: ['slides', 's1', 'items', 't', 'grid', 'cells', '0', '0'] }, { t: 'move', p: ['slides', 's1'], after: 's1' }, { t: 'what' }, null, { t: 'set', p: [] },
  ];
  assert.deepEqual(applyOps(tree, opsFrom(bad), false), []);
  assert.equal(sumOf(tree), before);
  // A style that isn't one goes, and the letters stay.
  const said = { ...tree };
  applyOps(said, opsFrom([{ t: 'styled', p: ['slides', 's1', 'items', 'a', 'text', 'paras'], at: 0, del: 0, ins: [['x\u0001y', { color: 'url(x)', onclick: 'z', b: true }]] }]), false);
  assert.deepEqual((contentsOf(said).deck.slides[0].items[0] as { text: unknown }).text, { paras: [{ runs: [{ t: 'xy', b: true }, { t: 'Hello world' }] }] });
});

test('changes to a presentation: applying them leaves the earlier one as it was', () => {
  const contents = small();
  const tree = treeOf(contents);
  const before = JSON.stringify(tree);
  const next = { ...tree };
  applyOps(next, opsFrom([
    { t: 'set', p: ['slides', 's1', 'items', 'a', 'x'], v: 5 }, { t: 'styled', p: ['slides', 's1', 'items', 't', 'grid', 'cells', '0', '0', 'text', 'paras'], at: 0, del: 0, ins: [['z']] }, { t: 'del', p: ['slides', 's2'] }, { t: 'set', p: ['footer', 'num'], v: true },
  ]), true);
  assert.equal(JSON.stringify(tree), before);
  assert.notEqual(sumOf(next), sumOf(tree));
  assert.equal((next.slides as Tree[])[1], (tree.slides as Tree[])[2]);
});

test('changes to a presentation: the one with everything in it comes back as it was', () => {
  const deck = sampleDeck();
  assert.equal(contentsOf(treeOf({ title: 'x', deck })).deck.slides[3], deck.slides[3]);
  // Read by someone else, from what's sent.
  const back = contentsOf(treeFrom(JSON.parse(JSON.stringify(treeOf({ title: 'x', deck })))));
  assert.deepEqual(back, { title: 'x', deck });
  assert.equal(back.deck.slides.length, deck.slides.length);
});

test('styled text: laid out flat and back, and the change between two', () => {
  const paras = [{ align: 'center', runs: [{ t: 'One ' }, { t: 'two', b: true }] }, { runs: [] }, { list: 'bullet', runs: [{ t: 'a\nb' }] }];
  assert.deepEqual(parasOfFlat(flatOf(paras)), paras);
  const to = [paras[0], { runs: [{ t: '👋' }] }, paras[2]];
  const splice = styledSplice(paras, to)!;
  assert.deepEqual(splice, { at: 8, del: 0, ins: [['👋']] });
  assert.deepEqual(splicePieces(paras, splice), to);
  // One takes the last line out while another writes in it.
  assert.deepEqual(mergeStyled(paras, paras.slice(0, 2), [...paras.slice(0, 2), { list: 'bullet', runs: [{ t: 'a\nbc' }] }]).length, 2);
});

test('changes to a presentation: any two, and back', () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const r = randomOf(seed);
    let [from, to] = [randomDeck(), randomDeck()];
    for (let i = 0; i < 25; i += 1) { from = act(r, from); to = act(r, to); }
    const [a, b] = [treeOf(from), treeOf(to)];
    const reached = { ...a };
    applyOps(reached, opsFrom(JSON.parse(JSON.stringify(changesBetween(a, b)))), true);
    assert.equal(sumOf(reached), sumOf(b), `seed ${seed}`);
    const read = treeFrom(JSON.parse(JSON.stringify(b)));
    assert.equal(sumOf(read), sumOf(b), `seed ${seed}: reading it again changes nothing`);
    assert.equal(sumOf(treeOf(structuredClone(contentsOf(read)))), sumOf(b), `seed ${seed}: there and back`);
    assert.equal(sumOf(mergeTrees(a, { ...a }, b)), sumOf(b), `seed ${seed}: only theirs`);
    assert.equal(sumOf(mergeTrees(a, b, { ...a })), sumOf(b), `seed ${seed}: only mine`);
  }
});

test('presentations: undoing everything leads back to the start, and redoing it to the end', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const r = randomOf(seed);
    let contents = randomDeck();
    const first = contents.deck;
    const history = createHistory(first, () => ({ slide: '', items: [] }), () => { /* nothing */ });
    for (let i = 0; i < 30; i += 1) { contents = act(r, { ...contents, deck: history.deck }); history.set(contents.deck); }
    const last = history.deck;
    while (history.can().undo) history.undo();
    assert.equal(history.deck, first, `seed ${seed}`);
    while (history.can().redo) history.redo();
    assert.equal(history.deck, last, `seed ${seed}`);
  }
});

test('presentations together: at random, everyone ends up with the same one', async () => {
  const from = Number(process.env.SEED ?? 1);
  for (let seed = from; seed < from + Number(process.env.RUNS ?? 30); seed += 1) {
    const r = randomOf(seed);
    const seal = await sealer();
    const server = new Server();
    const start = randomDeck();
    const people = ['did:plc:maya', 'did:plc:ben', 'did:plc:cleo'].map((did) => new Person(did, seal, server, structuredClone(start)));
    const snapshot = { seq: 0, data: await seal.seal(bound.snapshot(0), { doc: people[0].live.content(), at: 5 }) };
    for (let i = 0; i < 120; i += 1) {
      const person = r.pick(people);
      const what = r.int(12);
      if (what < 4) person.do((contents) => act(r, contents));
      else if (what < 5) { if (r.int(2)) person.history.undo(); else person.history.redo(); }
      else if (what < 9) await person.hear();
      else if (what < 11) await person.live.push();
      else if (r.int(4) === 0) { if (person.offline) person.back(); else person.drop(); }
    }
    for (const person of people) if (person.offline) person.back();
    await settle(server);
    const sums = people.map((person) => sumOf(person.live.tree));
    assert.equal(new Set(sums).size, 1, `seed ${seed}`);
    for (const person of people) assert.equal(sumOf(treeOf(structuredClone({ title: person.title, deck: person.deck }))), sumOf(treeOf(structuredClone(contentsOf(person.live.tree)))), `seed ${seed}: on screen`);
    const joined = await LiveDeck.open(seal, snapshot, server.entries);
    assert.equal(sumOf(joined.doc.tree), sums[0], `seed ${seed}: joining`);
  }
});

test('changes to a presentation: one that has nothing of theirs is mine', () => {
  const { deck } = small();
  const mine: Deck = { ...deck, loop: true };
  assert.equal(mergeDecks(deck, mine, deck), mine);
  assert.equal(mergeDecks(deck, deck, mine), mine);
});

test('where someone is in a presentation: only what makes sense is read', () => {
  const odd = placeFrom({ slide: 7, items: ['a', 3], mouse: { x: 'left', y: 2 }, text: { item: 'a', from: -4, to: 2.5, cell: [1] }, show: { step: -1, blank: 'red', laser: { x: 1e9, y: 0 }, ink: [{ type: 'image' }, null] } } as never);
  assert.deepEqual(odd, { slide: '7', items: ['a', '3'], text: { item: 'a', from: 0, to: 0 }, show: { step: 0, ink: [] } });
  assert.deepEqual(placeFrom({ slide: 's1', items: [], mouse: { x: 4, y: 5 }, show: null }), { slide: 's1', items: [], mouse: { x: 4, y: 5 }, show: null });
  assert.deepEqual(placeFrom({} as never), { slide: '', items: [] });
});

test('a selected cell of a table stays the same one as rows and columns come and go', () => {
  const table = small().deck.slides[0].items[1] as TableItem;
  const row = { ...table, rows: [60, ...table.rows], cells: [[cell(''), cell('')], ...table.cells] } as TableItem;
  assert.deepEqual(cellAfter(table, row, 1, 1), [2, 1]);
  assert.deepEqual(cellAfter(row, table, 2, 0), [1, 0]);
  const [r, c] = cellAfter(table, { ...table, rows: [60], cells: [table.cells[0]] }, 1, 1);
  assert.ok(r === 0 && c === 1, 'the nearest that is left');
});
