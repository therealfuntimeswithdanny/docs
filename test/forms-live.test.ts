import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOps, changesBetween, contentsOf, type LiveContents, merge, opsFrom, spliceOf, sumOf, treeFrom, treeOf } from '../src/client/forms/changes.ts';
import { LiveForm, liveDoc, type Pointer } from '../src/client/forms/live.ts';
import { questionsRecord, settingsFrom } from '../src/client/forms/model.ts';
import { bound, type Entry, newKey, Sealer } from '../src/shared/live.ts';
import { act, randomForm } from './forms-random.ts';
import { randomOf } from './sheets-random.ts';

const MAYA = 'did:plc:maya';
const sealer = () => Sealer.make(newKey(), 'did:plc:owner', 'group', 'file', 'epoch');
const small = (): LiveContents => ({ title: 'Trip', description: '', settings: settingsFrom({}), items: [
  { id: 'a', type: 'short', title: 'Name' }, { id: 'b', type: 'choice', title: 'Color', options: ['Red', 'Blue'], optionIds: ['r', 'b'] }, { id: 'c', type: 'date', title: 'Day' },
] });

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
  live: LiveForm;
  form: LiveContents;
  offline = false;
  selected: Pointer | undefined = { tab: 'questions', block: 'a', x: 0.5, y: 0.5 };
  pointers = new Map<string, Pointer>();
  shown = 0;
  readonly did: string;
  readonly server: Server;
  constructor(did: string, seal: Sealer, server: Server, form = small(), seq = 0) {
    this.did = did;
    this.server = server;
    this.live = new LiveForm(seal, did, {
      show: () => { this.form = this.live.contents; this.shown += 1; }, selected: () => this.selected, page: `page-${did}`,
      send: (after, data) => server.take(this, after, data),
      cursor: (by, page, at) => { assert.equal(page, `page-${by}`); this.pointers.set(by, at); },
    }, liveDoc(MAYA, form), seq);
    this.form = this.live.contents;
    server.people.push(this);
  }
  do(mutate: (form: LiveContents) => void) { mutate(this.form); this.live.edit(this.form); }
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
const pair = async (form?: LiveContents) => {
  const seal = await sealer();
  const server = new Server();
  return { seal, server, maya: new Person(MAYA, seal, server, form && structuredClone(form)), ben: new Person('did:plc:ben', seal, server, form && structuredClone(form)) };
};

test('forms together: two people typing in the same question both keep what they wrote', async () => {
  const { server, maya, ben } = await pair();
  maya.do((form) => { form.items[0].title = 'Your name'; });
  ben.do((form) => { form.items[0].title = 'Name?'; });
  await settle(server);
  for (const { form } of [maya, ben]) assert.match(form.items[0].title, /^Your [nN].*\?$/);
  assert.deepEqual(maya.form, ben.form);
});

test('forms together: moved by one, changed by another, and an option each', async () => {
  const { server, maya, ben } = await pair();
  maya.do((form) => { form.items.push(form.items.splice(1, 1)[0]); });
  ben.do((form) => { form.items[1].title = 'Favorite color'; form.items[1].options![0] = 'Dark red'; });
  ben.do((form) => { form.items[1].options!.push('Green'); form.items[1].optionIds!.push('g'); });
  await settle(server);
  for (const { form } of [maya, ben]) {
    assert.deepEqual(form.items.map((item) => item.id), ['a', 'c', 'b']);
    assert.equal(form.items[2].title, 'Favorite color');
    assert.deepEqual(form.items[2].options, ['Dark red', 'Blue', 'Green']);
  }
});

test('forms together: a question deleted while someone changes it is gone, and can be put back', async () => {
  const { server, maya, ben } = await pair();
  const gone = structuredClone(ben.form.items[0]);
  ben.do((form) => { form.items.shift(); });
  await ben.live.push();
  maya.do((form) => { form.items[0].title = 'Full name'; form.items.splice(1, 0, { id: 'n', type: 'short', title: 'After name' }); });
  await settle(server);
  assert.deepEqual(maya.form.items.map((item) => item.id), ['n', 'b', 'c']);
  ben.do((form) => { form.items.unshift(gone); });
  await settle(server);
  assert.deepEqual(maya.form.items.map((item) => item.title), ['Name', 'After name', 'Color', 'Day']);
});

test('forms together: only who made it says whether it is live', async () => {
  const { server, maya, ben } = await pair();
  ben.do((form) => { form.published = true; form.title = 'Party'; });
  await settle(server);
  assert.equal(maya.form.published, undefined);
  assert.equal(maya.form.title, 'Party');
  maya.do((form) => { form.published = true; });
  await settle(server);
  assert.equal(ben.form.published, true);
  ben.do((form) => { form.published = undefined; form.title = 'Party!'; });
  await settle(server);
  assert.equal(maya.form.published, true);
  // Sent by hand, it's left out as well.
  const tree = treeOf(maya.form);
  assert.deepEqual(applyOps(tree, [{ t: 'set', p: ['own', 'published'] }], false), []);
  assert.equal(applyOps(tree, [{ t: 'set', p: ['own', 'published'] }], true).length, 1);
});

test('forms together: more than fits is left out, and not sent forever', async () => {
  const many = small();
  many.items = Array.from({ length: 299 }, (_, i) => ({ id: `i${i}`, type: 'short' as const, title: '' }));
  const { server, maya, ben } = await pair(many);
  maya.do((form) => { form.items.push({ id: 'm', type: 'short', title: 'Mine' }); });
  ben.do((form) => { form.items.push({ id: 'b', type: 'short', title: 'Theirs' }); });
  await settle(server);
  assert.equal(maya.form.items.length, 300);
  assert.deepEqual(maya.form, ben.form);
});

test('forms together: where someone’s mouse is comes along with what they do', async () => {
  const { server, maya, ben } = await pair();
  ben.selected = { tab: 'questions', block: 'b', x: 0.2, y: 0.1, drag: 'b' };
  ben.do((form) => { form.title = 'Trips'; });
  await settle(server);
  assert.deepEqual(maya.pointers.get('did:plc:ben'), ben.selected);
  assert.equal(ben.live.selected()!.seq, 1);
});

test('forms together: a page with another form finds out', async () => {
  const seal = await sealer();
  const server = new Server();
  const [maya, ben] = [new Person(MAYA, seal, server), new Person('did:plc:ben', seal, server, { ...small(), title: 'Other' })];
  maya.do((form) => { form.description = 'x'; });
  await maya.live.push();
  await assert.rejects(async () => { await ben.hear(); }, /same form/);
});

test('changes to a form: what doesn’t belong in one is left out', () => {
  const tree = treeOf(small());
  const before = sumOf(tree);
  const bad: unknown = [
    { t: 'set', p: ['owner'], v: 'me' }, { t: 'set', p: ['__proto__', 'x'], v: 1 }, { t: 'set', p: ['items', 'a', 'id'], v: 'z' }, { t: 'set', p: ['items', 'a', 'type'] },
    { t: 'set', p: ['items', 'a', 'type'], v: 'script' }, { t: 'add', p: ['items'], v: { id: 'a', type: 'short' } }, { t: 'add', p: ['items'], v: { type: 'short' } }, { t: 'add', p: ['items'], v: 4 },
    { t: 'set', p: ['settings', 'look', 'accent'], v: 'red;}' }, { t: 'set', p: ['settings', 'look', 'brand', 'url'], v: 'javascript:alert(1)' }, { t: 'text', p: ['title'], at: 90, del: 1, ins: 'x' },
    { t: 'text', p: ['items', 'zz', 'title'], at: 0, del: 0, ins: 'x' }, { t: 'del', p: ['settings'] }, { t: 'del', p: ['items'] }, { t: 'set', p: ['items'], v: [] }, { t: 'move', p: ['items', 'a'], after: 'a' }, { t: 'what' }, null, { t: 'set', p: [] },
    { t: 'add', p: ['settings', 'logic', 'rules'], v: { id: 'r', match: 'all', when: 'x', then: 'go' } }, { t: 'add', p: ['settings', 'endings'], v: { id: '@start' } },
  ];
  assert.deepEqual(applyOps(tree, opsFrom(bad), false), []);
  assert.equal(sumOf(tree), before);
  assert.equal(JSON.stringify(tree), JSON.stringify(treeOf(small())));
  const odd = treeFrom(JSON.parse('{"title":7,"items":[{"id":"a","type":"short","title":["x"],"__proto__":{"y":1}},{"id":"a","type":"short"},null],"settings":{"logic":{"rules":[{"id":"r","match":"all","when":[],"then":"show","items":5}]}},"hiddenResponses":["did:plc:x"]}'));
  assert.deepEqual(odd, { items: [{ id: 'a', type: 'short' }], settings: { logic: { rules: [{ id: 'r', match: 'all', when: [], then: 'show', items: [] }] } } });
});

test('changes to a form: an emoji is never cut in half', () => {
  assert.deepEqual(spliceOf('👋', '👍'), { at: 0, del: 2, ins: '👍' });
  assert.deepEqual(spliceOf('a👋b', 'ab'), { at: 1, del: 2, ins: '' });
  const contents = small();
  contents.items[0].title = `${'x'.repeat(4999)}👋`;
  assert.equal(contentsOf(treeOf(contents)).items[0].title.length, 4999);
});

test('changes to a form: the form it came from is what comes back', () => {
  const form = randomForm();
  form.settings.thanksHeading = 'Thanks ';
  form.items[0].required = true;
  const back = contentsOf(treeOf(form));
  assert.deepEqual(questionsRecord(back, 'now'), questionsRecord(form, 'now'));
  assert.equal(back.settings.thanksHeading, 'Thanks ');
});

test('changes to a form: any two forms, and back', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = randomOf(seed);
    const [from, to] = [randomForm(), randomForm()];
    for (let i = 0; i < 25; i += 1) { act(r, from); act(r, to); }
    const [a, b] = [treeOf(from), treeOf(to)];
    const reached = structuredClone(a);
    const ops = changesBetween(a, b);
    applyOps(reached, opsFrom(JSON.parse(JSON.stringify(ops))), false);
    assert.equal(sumOf(reached), sumOf(b), `seed ${seed}`);
    assert.equal(sumOf(treeFrom(b)), sumOf(b), `seed ${seed}: reading it again changes nothing`);
    assert.equal(sumOf(treeOf(contentsOf(b))), sumOf(b), `seed ${seed}: there and back`);
    assert.equal(sumOf(merge(a, a, b)), sumOf(b));
    assert.equal(sumOf(merge(a, b, a)), sumOf(b));
  }
});

test('forms together: at random, everyone ends up with the same form', async () => {
  const from = Number(process.env.SEED ?? 1);
  for (let seed = from; seed < from + Number(process.env.RUNS ?? 40); seed += 1) {
    const r = randomOf(seed);
    const seal = await sealer();
    const server = new Server();
    const start = randomForm();
    const people = [MAYA, 'did:plc:ben', 'did:plc:cleo'].map((did) => new Person(did, seal, server, structuredClone(start)));
    const snapshot = { seq: 0, data: await seal.seal(bound.snapshot(0), { doc: people[0].live.content(), at: 5 }) };
    for (let i = 0; i < 120; i += 1) {
      const person = r.pick(people);
      const what = r.int(10);
      if (what < 4) person.do((form) => act(r, form));
      else if (what < 8) await person.hear();
      else if (what < 9) await person.live.push();
      else if (r.int(4) === 0) { if (person.offline) person.back(); else person.drop(); }
    }
    for (const person of people) if (person.offline) person.back();
    await settle(server);
    const sums = people.map((person) => sumOf(person.live.form));
    assert.deepEqual(new Set(sums).size, 1, `seed ${seed}`);
    for (const person of people) assert.equal(sumOf(treeOf(person.form)), sums[0], `seed ${seed}: on screen`);
    const joined = await LiveForm.open(seal, snapshot, server.entries);
    assert.equal(sumOf(joined.doc.tree), sums[0], `seed ${seed}: joining`);
    assert.equal(joined.seq, server.entries.length);
  }
});

test('forms together: every switch in Settings reaches the others', async () => {
  const { server, maya, ben } = await pair();
  const switches = ['accepting', 'limitOne', 'allowEdit', 'progressBar', 'numbers', 'celebrate', 'hideScores', 'emailCopy'] as const;
  for (const name of switches) {
    const to = !maya.form.settings[name];
    maya.do((form) => { form.settings[name] = to; });
    await settle(server);
    assert.equal(Boolean(ben.form.settings[name]), to, name);
  }
});
