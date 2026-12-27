import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { type EndReason, type FromServer, LIVE_PROTOCOL, LIVE_VERSION, livePath, monthOf, type ToServer } from '../src/shared/live.ts';
// @ts-ignore: plain JavaScript, shared with the browser tests.
import { startWorker } from './liveWorker.mjs';

const did = (name: string) => `did:plc:${name.repeat(24).slice(0, 24)}`;
const [ADMIN, ANN, BOB, CAT, EVE] = ['admin', 'ann', 'bob', 'cat', 'eve'].map(did);
const worker = await startWorker({
  admin: ADMIN, dids: [ADMIN, ANN, BOB, CAT, EVE],
  times: { CLAIM_MS: 400, KEEP_SAVED_MS: 500, KEEP_UNSAVED_MS: 1500, ENDING_MS: 500, REPORT_USE_S: 0.05 },
});
after(() => worker.stop());
const { call } = worker;
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
type Got<T extends FromServer['t']> = Extract<FromServer, { t: T }>;

// One open page.
class Tab {
  got: FromServer[] = [];
  closed: { code: number; reason: string } | undefined;
  ws!: WebSocket;
  id = `tab-${Math.random().toString(36).slice(2, 12)}`;
  static async open(who: string, group: string, file: string, { id, token, version = LIVE_VERSION, resume = '' }: { id?: string; token?: string; version?: number; resume?: string } = {}) {
    const tab = new Tab();
    if (id) tab.id = id;
    const url = new URL(`${livePath(ANN, group, file)}?v=${version}&tab=${tab.id}${resume}`, worker.url);
    url.protocol = 'ws:';
    tab.ws = new WebSocket(url, [LIVE_PROTOCOL, token ?? await worker.token(who)]);
    tab.ws.onmessage = (event) => { if (event.data !== 'pong') tab.got.push(JSON.parse(event.data as string) as FromServer); };
    tab.ws.onclose = ({ code, reason }) => { tab.closed = { code, reason }; };
    await tab.until(() => tab.got.length || tab.closed);
    return tab;
  }
  send(message: ToServer) { this.ws.send(JSON.stringify(message)); }
  async until<T>(check: () => T, what = 'something'): Promise<NonNullable<T>> {
    for (let i = 0; i < 300; i += 1) { const found = check(); if (found) return found; await wait(10); }
    throw new Error(`waited for ${what}; got ${JSON.stringify(this.got).slice(-600)} ${JSON.stringify(this.closed)}`);
  }
  async next<T extends FromServer['t']>(t: T, match: (m: Got<T>) => boolean = () => true): Promise<Got<T>> {
    const found = await this.until(() => this.got.find((m): m is Got<T> => m.t === t && match(m as Got<T>)), t);
    this.got.splice(this.got.indexOf(found), 1);
    return found;
  }
  get hello() { return this.got.find((m) => m.t === 'hello') as Got<'hello'>; }
  close() { this.ws.close(1000); }
}
const EPOCH = 'epoch-one';
const begin = async (group: string, file = 'doc', who = ANN) => {
  const tab = await Tab.open(who, group, file);
  tab.send({ t: 'init', epoch: EPOCH, keyId: 'key-number-1', snapshot: 'SNAP', fresh: false });
  await tab.next('session');
  return tab;
};
let groups = 0;
const newGroup = async (members: Array<{ did: string; role: string }> = [{ did: BOB, role: 'editor' }, { did: CAT, role: 'viewer' }]) => {
  const group = `group${groups += 1}`;
  assert.equal((await call(ANN, 'PUT', livePath(ANN, group), { members })).status, 200);
  return group;
};
await call(ADMIN, 'PUT', `/api/live-admin/creators/${ANN}`);

test('only the admin account manages who has it', async () => {
  assert.equal((await fetch(new URL('/api/live-admin', worker.url))).status, 401);
  assert.equal((await call(EVE, 'GET', '/api/live-admin')).status, 404);
  assert.equal((await call(EVE, 'PUT', `/api/live-admin/creators/${EVE}`)).status, 404);
  assert.equal((await call(EVE, 'PUT', '/api/live-admin/cap', { hours: 9999 })).status, 404);
  const admin = await (await call(ADMIN, 'GET', '/api/live-admin')).json() as { cap: number; creators: Array<{ did: string }> };
  assert.equal(admin.cap, 800);
  assert.deepEqual(admin.creators.map((c) => c.did), [ANN]);
  assert.deepEqual(await (await call(ANN, 'GET', '/api/live')).json(), { approved: true });
  assert.deepEqual(await (await call(ADMIN, 'GET', '/api/live')).json(), { approved: false, admin: true });
  assert.deepEqual(await (await call(EVE, 'GET', '/api/live')).json(), { approved: false });
});

test('a token has to be the caller\'s own, for this, and still good', async () => {
  const group = await newGroup();
  for (const token of [
    await worker.token(ANN, { by: EVE }), await worker.token(ANN, { method: 'com.atproto.repo.createRecord' }),
    await worker.token(ANN, { audience: 'did:web:other.example' }), await worker.token(ANN, { life: -10 }), 'aa.bb.cc',
  ]) assert.equal((await Tab.open(ANN, group, 'doc', { token })).closed?.code, 4401);
  assert.equal((await Tab.open(ANN, group, 'doc', { version: LIVE_VERSION + 1 })).closed?.code, 4426);
});

test('only an approved creator\'s own groups, and only the people in them', async () => {
  const group = await newGroup();
  assert.equal((await call(EVE, 'PUT', livePath(EVE, group), { members: [] })).status, 403);
  assert.equal((await call(BOB, 'PUT', livePath(ANN, group), { members: [{ did: EVE, role: 'editor' }] })).status, 403);
  assert.equal((await call(BOB, 'DELETE', livePath(ANN, group))).status, 403);
  assert.equal((await Tab.open(EVE, group, 'doc')).closed?.code, 4403);
  assert.ok((await Tab.open(BOB, group, 'doc')).hello);
});

test('changes are put in one order, for everyone', async () => {
  const group = await newGroup();
  const ann = await begin(group), bob = await Tab.open(BOB, group, 'doc'), cat = await Tab.open(CAT, group, 'doc');
  assert.equal(ann.ws.protocol, LIVE_PROTOCOL);
  assert.deepEqual(bob.hello.session?.snapshot, { seq: 0, data: 'SNAP' });
  assert.equal(bob.hello.lead, ann.id);
  assert.deepEqual(bob.hello.people.map((p) => [p.did, p.role]), [[ANN, 'editor'], [BOB, 'editor']]);
  ann.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  bob.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'B1' });
  const first = await cat.next('steps');
  assert.equal(first.seq, 1);
  const loser = first.by === ANN ? bob : ann;
  assert.equal((await loser.next('refused')).head, 1);
  loser.send({ t: 'steps', epoch: EPOCH, after: 1, data: 'again' });
  const second = await cat.next('steps');
  assert.deepEqual([second.seq, second.data, second.by], [2, 'again', first.by === ANN ? BOB : ANN]);
  // Viewers only listen.
  cat.send({ t: 'steps', epoch: EPOCH, after: 2, data: 'mine' });
  cat.send({ t: 'deleted' });
  await wait(60);
  assert.ok(!cat.got.some((m) => m.t === 'steps' || m.t === 'refused') && !ann.closed);
  // Someone who comes later gets it all, and someone else can't start over.
  const late = await Tab.open(BOB, group, 'doc');
  assert.deepEqual(late.hello.session?.entries.map((e) => e.seq), [1, 2]);
  late.send({ t: 'init', epoch: 'epoch-two', keyId: 'key-number-1', snapshot: 'OTHER', fresh: false });
  assert.equal((await late.next('session')).session.epoch, EPOCH);
  // Another file has nothing to do with it.
  assert.equal((await Tab.open(BOB, group, 'other')).hello.session, undefined);
});

test('only whoever is saving may save, and when they leave someone else takes over', async () => {
  const group = await newGroup();
  const ann = await begin(group), bob = await Tab.open(BOB, group, 'doc');
  ann.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  await bob.next('steps');
  bob.send({ t: 'saving', epoch: EPOCH, seq: 1, data: 'TIME-B' });
  await bob.next('save-refused');
  ann.send({ t: 'saving', epoch: EPOCH, seq: 1, data: 'TIME-A' });
  await ann.next('saving');
  // Everyone learns the time of a copy before it's written.
  assert.equal((await bob.next('saving')).data, 'TIME-A');
  ann.close();
  assert.equal((await bob.next('people', (m) => m.lead === bob.id)).people.length, 1);
  const late = await Tab.open(BOB, group, 'doc');
  assert.deepEqual([late.hello.session?.savedSeq, late.hello.session?.saving], [0, { seq: 1, data: 'TIME-A' }]);
  bob.send({ t: 'saving', epoch: EPOCH, seq: 1, data: 'TIME-B' });
  await bob.next('saving');
  bob.send({ t: 'saved', epoch: EPOCH, seq: 1, data: 'TIME-B' });
  assert.equal((await late.next('saved')).seq, 1);
});

test('someone else can take over from a page that went quiet, but not from one that\'s there', async () => {
  const group = await newGroup();
  const ann = await begin(group), bob = await Tab.open(BOB, group, 'doc');
  ann.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  await bob.next('steps');
  bob.send({ t: 'claim' });
  await wait(450);
  ann.ws.send('ping');
  await wait(50);
  bob.send({ t: 'claim' });
  await wait(60);
  assert.ok(!bob.got.some((m) => m.t === 'people' && m.lead === bob.id), 'still Ann\'s');
  await wait(450);
  bob.send({ t: 'claim' });
  await bob.next('people', (m) => m.lead === bob.id);
  ann.send({ t: 'saving', epoch: EPOCH, seq: 1, data: 'LATE' });
  await ann.next('save-refused');
});

test('a page that comes back catches up, and takes its old place', async () => {
  const group = await newGroup();
  const ann = await begin(group), bob = await Tab.open(BOB, group, 'doc');
  for (let i = 0; i < 4; i += 1) { bob.send({ t: 'steps', epoch: EPOCH, after: i, data: `B${i}` }); await bob.next('steps'); }
  const back = await Tab.open(ANN, group, 'doc', { id: ann.id, resume: `&epoch=${EPOCH}&from=2` });
  assert.equal(back.hello.resumed, true);
  assert.equal(back.hello.session?.snapshot, undefined);
  assert.deepEqual(back.hello.session?.entries.map((e) => e.seq), [3, 4]);
  assert.equal(back.hello.lead, ann.id);
  assert.equal(back.hello.people.length, 2);
  assert.equal((await ann.until(() => ann.closed)).code, 4000);
  // Nobody else can take someone's place.
  assert.equal((await Tab.open(BOB, group, 'doc', { id: ann.id })).closed?.code, 4403);
  // From another session, it starts afresh.
  assert.equal((await Tab.open(BOB, group, 'doc', { resume: '&epoch=epoch-old&from=2' })).hello.resumed, false);
});

test('a newer snapshot is what the next person starts from', async () => {
  const group = await newGroup();
  const ann = await begin(group);
  for (let i = 0; i < 3; i += 1) { ann.send({ t: 'steps', epoch: EPOCH, after: i, data: `A${i}` }); await ann.next('steps'); }
  ann.send({ t: 'snapshot', epoch: EPOCH, seq: 2, data: 'SNAP2' });
  const { session } = (await Tab.open(BOB, group, 'doc')).hello;
  assert.deepEqual([session?.snapshot, session?.entries.map((e) => e.seq)], [{ seq: 2, data: 'SNAP2' }, [3]]);
});

test('kept for a while after the last editor leaves, and longer if not saved', async () => {
  const group = await newGroup();
  const saved = await begin(group, 'saved'), unsaved = await begin(group, 'unsaved');
  unsaved.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'X' });
  await unsaved.next('steps');
  saved.close();
  unsaved.close();
  await wait(100);
  const back = await Tab.open(CAT, group, 'saved');
  assert.ok(back.hello.session, 'still there for someone who comes straight back');
  await back.next('gone');
  assert.equal((await Tab.open(BOB, group, 'saved')).hello.session, undefined, 'then gone');
  const again = await Tab.open(BOB, group, 'unsaved');
  assert.deepEqual([again.hello.session?.head, again.hello.lead], [1, again.id], 'but not what was never saved');
  await wait(1600);
  assert.ok(!again.got.some((m) => m.t === 'gone'), 'and not while someone is editing');
  // Starting over is only for someone editing alone.
  again.send({ t: 'reset', epoch: EPOCH });
  await wait(60);
  assert.equal((await Tab.open(BOB, group, 'unsaved')).hello.session, undefined);
});

test('removing someone puts them out at once, and a new role asks them to reload', async () => {
  const group = await newGroup();
  const ann = await begin(group), bob = await Tab.open(BOB, group, 'doc'), cat = await Tab.open(CAT, group, 'doc');
  await call(ANN, 'PUT', livePath(ANN, group), { members: [{ did: CAT, role: 'editor' }] });
  assert.equal((await bob.next('ending')).why, 'removed');
  assert.equal((await cat.next('ending')).why, 'role');
  assert.deepEqual((await ann.next('people', (m) => m.people.length === 1)).people.map((p) => p.did), [ANN]);
  // Whether or not their page lets go.
  bob.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'B1' });
  ann.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  assert.equal((await ann.next('steps')).by, ANN);
  assert.ok(!bob.got.some((m) => m.t === 'steps'));
  assert.ok(!ann.closed);
  assert.equal((await Tab.open(BOB, group, 'doc')).closed?.code, 4403);
  assert.equal((await Tab.open(CAT, group, 'doc')).hello.people.find((p) => p.did === CAT)?.role, 'editor');
});

test('deleting a file or the group ends it for everyone else', async () => {
  const group = await newGroup();
  const ann = await begin(group), bob = await Tab.open(BOB, group, 'doc'), other = await begin(group, 'other', BOB);
  ann.send({ t: 'deleted' });
  assert.equal((await bob.next('ending')).why, 'deleted');
  assert.ok(!ann.closed && !other.closed);
  await call(ANN, 'DELETE', livePath(ANN, group));
  assert.equal((await other.next('ending')).why, 'group-deleted' satisfies EndReason);
  assert.equal((await Tab.open(BOB, group, 'doc')).closed?.code, 4403);
});

test('withdrawing it gives people a moment to save', async () => {
  const group = await newGroup();
  const ann = await begin(group);
  ann.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  await ann.next('steps');
  await call(ADMIN, 'DELETE', `/api/live-admin/creators/${ANN}`);
  assert.equal((await ann.next('ending')).why, 'withdrawn');
  ann.send({ t: 'saving', epoch: EPOCH, seq: 1, data: 'TIME' });
  await ann.next('saving');
  assert.equal((await Tab.open(BOB, group, 'doc')).closed?.code, 4403);
  // Then it's over.
  await ann.next('ending');
  await call(ADMIN, 'PUT', `/api/live-admin/creators/${ANN}`);
  assert.ok((await Tab.open(BOB, group, 'doc')).hello);
});

test('time is counted, and at the limit it stops', async () => {
  const group = await newGroup();
  const ann = await begin(group);
  ann.close();
  const seconds = async () => (await (await call(ADMIN, 'GET', '/api/live-admin')).json() as { seconds: number }).seconds;
  for (let i = 0; i < 50 && !await seconds(); i += 1) await wait(20);
  assert.ok(await seconds() >= 10, 'someone was there');
  const open = await begin(group, 'second');
  assert.equal((await call(ADMIN, 'PUT', '/api/live-admin/cap', { hours: -1 })).status, 400);
  await call(ADMIN, 'PUT', '/api/live-admin/cap', { hours: 1 });
  await worker.db.prepare('UPDATE live_usage SET seconds = 3600 WHERE month = ?').bind(monthOf(Date.now())).run();
  assert.equal((await Tab.open(BOB, group, 'doc')).closed?.code, 4429, 'nobody new');
  // Those already there are told when their time is next added up.
  await wait(80);
  open.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  assert.equal((await open.next('ending')).why, 'cap');
  await call(ADMIN, 'PUT', '/api/live-admin/cap', { hours: 800 });
  assert.ok((await Tab.open(BOB, await newGroup(), 'doc')).hello, 'a higher limit lets people in again');
});

test('a page that sends too much is cut off', async () => {
  const tab = await begin(await newGroup());
  for (let i = 0; i < 400; i += 1) tab.send({ t: 'cursor', data: 'x' });
  assert.equal((await tab.until(() => tab.closed)).code, 1008);
});

test('the site may connect to its own WebSocket by name', async () => {
  const { default: app } = await import('../src/worker/index.ts');
  const page = await app.request('/', {}, { ASSETS: { fetch: () => new Response('<p>', { headers: { 'Content-Type': 'text/html' } }) } });
  assert.match(page.headers.get('Content-Security-Policy') ?? '', /connect-src [^;]*wss:\/\/docs\.coffeencode\.cc/);
  assert.equal((await app.request('/api/live', {}, {})).status, 503, 'and it\'s off where it isn\'t set up');
});
