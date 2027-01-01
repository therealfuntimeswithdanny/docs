import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { type EndReason, type FromServer, LIVE_PROTOCOL, LIVE_VERSION, type LiveOverview, livePath, type LiveStatus, monthAfter, monthOf, ownRoom, type ToServer } from '../src/shared/live.ts';
// @ts-ignore: plain JavaScript, shared with the browser tests.
import { startWorker } from './liveWorker.mjs';

const did = (name: string) => `did:plc:${name.repeat(24).slice(0, 24)}`;
const [ADMIN, ANN, BOB, CAT, EVE] = ['admin', 'ann', 'bob', 'cat', 'eve'].map(did);
const worker = await startWorker({
  admin: ADMIN, dids: [ADMIN, ANN, BOB, CAT, EVE],
  times: { CLAIM_MS: 400, KEEP_SAVED_MS: 500, KEEP_UNSAVED_MS: 1500, ENDING_MS: 500, REPORT_USE_S: 0.05, MAX_STORED: 4_000_000 },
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
  static async open(who: string, group: string, file: string, { id, token, version = LIVE_VERSION, resume = '', owner = ANN, solo = false }: { id?: string; token?: string; version?: number; resume?: string; owner?: string; solo?: boolean } = {}) {
    const tab = new Tab();
    if (id) tab.id = id;
    const url = new URL(`${livePath(owner, group, file)}?v=${version}&tab=${tab.id}${resume}${solo ? '&solo=1' : ''}`, worker.url);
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
const status = async (who: string) => await (await call(who, 'GET', '/api/live')).json() as LiveStatus;
const overview = async () => await (await call(ADMIN, 'GET', '/api/live-admin')).json() as LiveOverview;
const limit = async (who: string, hours: number | null) => (await call(ADMIN, 'PUT', `/api/live-admin/people/${who}`, { hours })).status;
const MONTH = monthOf(Date.now());
const used = (who: string, seconds: number, month = MONTH) => worker.db.prepare('INSERT OR REPLACE INTO live_usage (month, owner, seconds, messages) VALUES (?, ?, ?, 0)').bind(month, who, seconds).run();

test('everyone has six hours a month, and only the admin account sees them all', async () => {
  assert.equal((await fetch(new URL('/api/live-admin', worker.url))).status, 401);
  assert.equal((await fetch(new URL('/api/live', worker.url))).status, 401);
  assert.equal((await call(EVE, 'GET', '/api/live-admin')).status, 404);
  assert.equal((await call(EVE, 'PUT', `/api/live-admin/people/${EVE}`, { hours: 100 })).status, 404);
  assert.equal((await call(EVE, 'DELETE', `/api/live-admin/requests/${ANN}`)).status, 404);
  assert.equal((await call(EVE, 'PUT', '/api/live-admin/cap', { hours: 9999 })).status, 404);
  const { cap, each, people, requests } = await overview();
  assert.deepEqual([cap, each, people, requests], [800, 6, [], []]);
  assert.deepEqual(await status(EVE), { month: MONTH, seconds: 0, hours: 6, everyone: false });
  assert.deepEqual((await status(ADMIN)).admin, { waiting: 0 });
});

test('the month after', () => {
  assert.deepEqual(['2026-12', '2027-01'].map((month) => monthAfter(month).toISOString().slice(0, 10)), ['2027-01-01', '2027-02-01']);
});

test('a token has to be the caller\'s own, for this, and still good', async () => {
  const group = await newGroup();
  for (const token of [
    await worker.token(ANN, { by: EVE }), await worker.token(ANN, { method: 'com.atproto.repo.createRecord' }),
    await worker.token(ANN, { audience: 'did:web:other.example' }), await worker.token(ANN, { life: -10 }), 'aa.bb.cc',
  ]) assert.equal((await Tab.open(ANN, group, 'doc', { token })).closed?.code, 4401);
  assert.equal((await Tab.open(ANN, group, 'doc', { version: LIVE_VERSION + 1 })).closed?.code, 4426);
});

test('only a creator says who is in their groups, and only those people get in', async () => {
  const group = await newGroup();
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

test('viewers see where people point, until whoever has the group says no', async () => {
  const group = await newGroup();
  const ann = await begin(group), bob = await Tab.open(BOB, group, 'doc'), cat = await Tab.open(CAT, group, 'doc');
  assert.ok(!cat.hello.quiet);
  bob.send({ t: 'cursor', data: 'one' });
  assert.equal((await cat.next('cursor')).data, 'one');
  // A page that knows it's off says so itself, for when it's forgotten here.
  bob.send({ t: 'cursor', data: 'two', quiet: true });
  await ann.next('cursor', (m) => m.data === 'two');
  // Only its owner decides, for every file in it.
  bob.send({ t: 'quiet', on: true });
  cat.send({ t: 'quiet', on: true });
  const other = await Tab.open(CAT, group, 'other');
  bob.send({ t: 'cursor', data: 'three' });
  await cat.next('cursor', (m) => m.data === 'three');
  assert.ok(![...cat.got, ...other.got].some((m) => m.t === 'quiet' || (m.t === 'cursor' && m.data === 'two')));
  ann.send({ t: 'quiet', on: true });
  for (const tab of [ann, bob, cat, other]) assert.equal((await tab.next('quiet')).on, true);
  bob.send({ t: 'cursor', data: 'four', quiet: false });
  await ann.next('cursor', (m) => m.data === 'four');
  // Someone presenting is for everyone.
  bob.send({ t: 'cursor', data: 'five', all: true });
  await cat.next('cursor', (m) => m.data === 'five');
  assert.ok(!cat.got.some((m) => m.t === 'cursor'));
  assert.equal((await Tab.open(CAT, group, 'doc')).hello.quiet, true);
  // What a viewer sends goes nowhere.
  cat.send({ t: 'cursor', data: 'mine' });
  ann.send({ t: 'quiet', on: false });
  assert.equal((await cat.next('quiet')).on, false);
  bob.send({ t: 'cursor', data: 'six' });
  await cat.next('cursor', (m) => m.data === 'six');
  assert.ok(!ann.got.some((m) => m.t === 'cursor' && m.data === 'mine'));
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

test('turning it off for someone gives people a moment to save', async () => {
  const group = await newGroup();
  const ann = await begin(group);
  ann.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  await ann.next('steps');
  // The answer comes once every group of hers has been told, which can take
  // longer than the moment there is to save.
  const limited = limit(ANN, 0);
  assert.equal((await ann.next('ending')).why, 'withdrawn');
  ann.send({ t: 'saving', epoch: EPOCH, seq: 1, data: 'TIME' });
  await ann.next('saving');
  assert.equal(await limited, 200);
  assert.equal((await Tab.open(BOB, group, 'doc')).closed?.code, 4403);
  // Then it's over.
  await ann.next('ending');
  assert.equal(await limit(ANN, null), 200);
  assert.ok((await Tab.open(BOB, group, 'doc')).hello);
});

test('time is counted for whoever made the group, and at their limit only theirs stops', async () => {
  const group = await newGroup();
  await used(ANN, 0);
  const bob = await begin(group, 'doc', BOB);
  bob.close();
  for (let i = 0; i < 50 && !(await status(ANN)).seconds; i += 1) await wait(20);
  assert.ok((await status(ANN)).seconds >= 10, 'Bob was there');
  assert.equal((await status(BOB)).seconds, 0, 'and it isn\'t his time');

  const open = await begin(group, 'second');
  await used(ANN, 6 * 3600);
  assert.equal((await Tab.open(BOB, group, 'doc')).closed?.code, 4429, 'nobody new');
  assert.equal((await Tab.open(ANN, 'unheard-of', 'doc')).closed?.code, 4429, 'nor in another group of hers');
  assert.equal((await Tab.open(EVE, group, 'doc')).closed?.code, 4403, 'and it says nothing to people who aren\'t in it');
  // Those already there are told when their time is next added up.
  await wait(80);
  open.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  assert.equal((await open.next('ending')).why, 'cap');
  open.send({ t: 'saving', epoch: EPOCH, seq: 1, data: 'TIME' });
  await open.next('saving');
  // Someone else's carry on.
  assert.equal((await call(BOB, 'PUT', livePath(BOB, 'his'), { members: [{ did: ANN, role: 'editor' }] })).status, 200);
  assert.ok((await Tab.open(ANN, 'his', 'doc', { owner: BOB })).hello);
  // More hours of their own, or a new month.
  assert.equal(await limit(ANN, 7), 200);
  assert.ok((await Tab.open(BOB, await newGroup(), 'doc')).hello);
  await limit(ANN, null);
  assert.equal((await Tab.open(BOB, await newGroup(), 'doc')).closed?.code, 4429);
  await worker.db.prepare("UPDATE live_usage SET month = '2020-01' WHERE owner = ?").bind(ANN).run();
  // Pages still open can add a little to it.
  assert.ok((await status(ANN)).seconds < 600, 'starts again');
  assert.ok((await Tab.open(BOB, await newGroup(), 'doc')).hello);
});

test('a limit lowered to what they\'ve used stops it now', async () => {
  const ann = await begin(await newGroup());
  await used(ANN, 3 * 3600);
  assert.equal(await limit(ANN, 4), 200);
  assert.ok(!ann.got.some((m) => m.t === 'ending'));
  assert.equal(await limit(ANN, 3), 200);
  assert.equal((await ann.next('ending')).why, 'cap');
  for (const hours of [-1, 2.5, '9', undefined, 1e9]) assert.equal((await call(ADMIN, 'PUT', `/api/live-admin/people/${ANN}`, { hours })).status, 400);
  assert.equal((await call(ADMIN, 'PUT', '/api/live-admin/people/nobody', { hours: 5 })).status, 400);
  await limit(ANN, null);
  await used(ANN, 0);
});

test('someone removed while the hours are used up stays out when there are more', async () => {
  const group = await newGroup();
  await used(ANN, 6 * 3600);
  assert.equal((await call(ANN, 'PUT', livePath(ANN, group), { members: [{ did: CAT, role: 'viewer' }] })).status, 200);
  await used(ANN, 0);
  assert.equal((await Tab.open(BOB, group, 'doc')).closed?.code, 4403);
  assert.ok((await Tab.open(CAT, group, 'doc')).hello);
});

test('one limit is for everyone together', async () => {
  const open = await begin(await newGroup());
  assert.equal((await call(ADMIN, 'PUT', '/api/live-admin/cap', { hours: -1 })).status, 400);
  await call(ADMIN, 'PUT', '/api/live-admin/cap', { hours: 1 });
  await used(EVE, 3600);
  assert.equal((await Tab.open(BOB, await newGroup(), 'doc')).closed?.code, 4429);
  assert.equal((await status(ANN)).everyone, true);
  await wait(80);
  open.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  assert.equal((await open.next('ending')).why, 'cap');
  await call(ADMIN, 'PUT', '/api/live-admin/cap', { hours: 800 });
  assert.ok((await Tab.open(BOB, await newGroup(), 'doc')).hello, 'a higher limit lets people in again');
});

test('asking for more hours, and the answer', async () => {
  const ask = async (hours: unknown, note?: unknown) => (await call(EVE, 'PUT', '/api/live/request', { hours, note })).status;
  for (const [hours, note] of [[6], [501], [7.5], ['20'], [undefined], [20, 5], [20, 'x'.repeat(301)]]) assert.equal(await ask(hours, note), 400);
  assert.equal((await status(EVE)).request, undefined);
  assert.equal(await ask(20, '  For our book club.  '), 200);
  assert.equal(await ask(25, '  For our book club.  '), 200);
  const { request } = await status(EVE);
  assert.deepEqual([request?.hours, request?.declined], [25, false]);
  const [waiting, ...others] = (await overview()).requests;
  assert.deepEqual([waiting.did, waiting.hours, waiting.note, waiting.seconds, waiting.has, others.length], [EVE, 25, 'For our book club.', 3600, 6, 0]);
  assert.deepEqual((await status(ADMIN)).admin, { waiting: 1 });

  // Declined: they see that, and what they wrote is gone.
  assert.equal((await call(ADMIN, 'DELETE', `/api/live-admin/requests/${EVE}`)).status, 200);
  assert.deepEqual((await overview()).requests, []);
  assert.equal((await status(EVE)).request?.declined, true);
  assert.deepEqual((await worker.db.prepare('SELECT note FROM live_requests').all()).results, [{ note: '' }]);

  // Asked again and given.
  assert.equal(await ask(12), 200);
  assert.equal(await limit(EVE, 12), 200);
  const now = await status(EVE);
  assert.deepEqual([now.hours, now.seconds, now.request], [12, 3600, undefined]);
  const { people, requests } = await overview();
  assert.deepEqual(requests, []);
  assert.deepEqual(people.find((p) => p.did === EVE), { did: EVE, seconds: 3600, hours: 12 });
  assert.ok(people.find((p) => p.did === ANN && p.hours === undefined));
  assert.equal(await ask(12), 400, 'no more than they have');
});

test('the default can be changed, and everyone put back on it', async () => {
  const set = async (hours: unknown) => (await call(ADMIN, 'PUT', '/api/live-admin/default', { hours })).status;
  const hoursOf = async (who: string) => (await (await call(who, 'GET', '/api/live')).json()).hours;
  for (const hours of [-1, 2.5, '9', undefined, 1e9]) assert.equal(await set(hours), 400);
  for (const [method, path] of [['PUT', 'default'], ['DELETE', 'people']]) assert.equal((await call(EVE, method, `/api/live-admin/${path}`, { hours: 9 })).status, 404);
  await limit(ANN, null);
  await limit(BOB, 20);
  await limit(EVE, 0);
  await call(ANN, 'PUT', '/api/live/request', { hours: 9 });
  await call(BOB, 'PUT', '/api/live/request', { hours: 30 });
  assert.equal(await set(10), 200);
  assert.deepEqual(await Promise.all([ANN, BOB, EVE].map(hoursOf)), [10, 20, 0]);
  const seen = await (await call(ADMIN, 'GET', '/api/live-admin')).json();
  assert.equal(seen.each, 10);
  assert.deepEqual(seen.requests.map((r: { did: string }) => r.did), [BOB], 'what the default covers is answered');
  assert.ok(!seen.people.some((p: { did: string }) => p.did === '*'));
  const told = await worker.db.prepare("SELECT hours FROM notices WHERE did = ? AND kind = 'hours-given' ORDER BY rowid DESC").bind(ANN).first();
  assert.equal(told.hours, 10);
  assert.equal((await call(ADMIN, 'DELETE', '/api/live-admin/people')).status, 200);
  assert.deepEqual(await Promise.all([ANN, BOB, EVE].map(hoursOf)), [10, 10, 0], 'whoever it\'s off for stays off');
  await call(ADMIN, 'DELETE', `/api/live-admin/requests/${BOB}`);
  await limit(EVE, null);
  await set(6);
});

test('one person\'s groups are kept track of up to a number', async () => {
  const add = worker.db.prepare("INSERT INTO live_members (owner, grp, did, role) VALUES (?1, ?2, ?1, 'editor')");
  await worker.db.batch(Array.from({ length: 499 }, (_, i) => add.bind(CAT, `g${i}`)));
  assert.ok((await Tab.open(CAT, 'the-last', 'doc', { owner: CAT })).hello, 'the creator gets in before saying who is in it');
  assert.equal((await Tab.open(CAT, 'too-many', 'doc', { owner: CAT })).closed?.code, 4403);
  assert.equal((await call(CAT, 'PUT', livePath(CAT, 'too-many'), { members: [] })).status, 409);
  assert.equal((await call(CAT, 'PUT', livePath(CAT, 'g1'), { members: [{ did: BOB, role: 'viewer' }] })).status, 200, 'those there can still change');
});

test('sending far more than people do counts as time', async () => {
  await worker.db.prepare('INSERT OR REPLACE INTO live_usage (month, owner, seconds, messages) VALUES (?, ?, 60, 150000)').bind(MONTH, ANN).run();
  assert.equal((await status(ANN)).seconds, 5400);
  assert.equal((await overview()).people.find((p) => p.did === ANN)?.seconds, 5400);
  await worker.db.prepare('UPDATE live_usage SET messages = 600000 WHERE owner = ?').bind(ANN).run();
  assert.equal((await Tab.open(BOB, await newGroup(), 'doc')).closed?.code, 4429);
  await used(ANN, 0);
});

test('a page can\'t fill up the server', async () => {
  const group = await newGroup();
  const ann = await begin(group);
  const big = 'x'.repeat(1_400_000);
  for (let after = 0; after < 3; after += 1) { ann.send({ t: 'steps', epoch: EPOCH, after, data: big }); await ann.next('steps'); }
  ann.send({ t: 'steps', epoch: EPOCH, after: 3, data: big });
  assert.equal((await ann.next('ending')).why, 'cap');
  assert.ok(!ann.got.some((m) => m.t === 'steps'), 'the last one isn\'t kept');
  // What was there can still be saved, and then it's cleared.
  ann.send({ t: 'saving', epoch: EPOCH, seq: 3, data: 'TIME' });
  await ann.next('saving');
  ann.send({ t: 'saving', epoch: EPOCH, seq: 3, data: 'x'.repeat(2001) });
  await ann.next('save-refused');
  ann.send({ t: 'saved', epoch: EPOCH, seq: 3, data: 'TIME' });
  await ann.next('saved');
  await ann.until(() => ann.closed, 'the end');
  await wait(900);
  const again = await begin(group);
  again.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  await again.next('steps');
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

test('a file of your own: pages on their own hear of each other, and nobody else gets in', async () => {
  const room = ownRoom('mine');
  const alone = await Tab.open(ANN, room, 'mine', { solo: true });
  assert.deepEqual(alone.hello.people, [{ id: alone.id, did: ANN, role: 'editor', solo: true }]);
  assert.equal((await Tab.open(BOB, room, 'mine')).closed?.code, 4403);
  assert.equal((await Tab.open(ANN, room, 'another')).closed?.code, 4403);
  assert.equal((await call(ANN, 'PUT', livePath(ANN, room), { members: [{ did: BOB, role: 'editor' }] })).status, 403);
  // It isn't one of the groups that are kept track of.
  assert.equal(await worker.db.prepare('SELECT COUNT(*) AS n FROM live_members WHERE grp = ?').bind(room).first('n'), 0);
  // Another device: the first is told, and doesn't become the one that saves.
  const second = await Tab.open(ANN, room, 'mine');
  assert.deepEqual((await alone.next('people')).people.map((p) => p.solo ?? false), [true, false]);
  second.send({ t: 'init', epoch: EPOCH, keyId: 'key-number-1', snapshot: 'SNAP', fresh: false });
  await second.next('session');
  second.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  await second.next('steps');
  // Nor does it get the changes, or make any.
  alone.send({ t: 'steps', epoch: EPOCH, after: 1, data: 'B1' });
  alone.send({ t: 'deleted' });
  await wait(60);
  assert.ok(!alone.got.some((m) => m.t === 'steps' || m.t === 'session') && !second.got.some((m) => m.t === 'steps') && !second.closed);
  second.close();
  assert.equal((await alone.next('people', (m) => m.people.length === 1)).lead, undefined);
  alone.close();
});

test('what a session of your own never saved is still there, and nothing else is kept', async () => {
  const room = ownRoom('left');
  const page = await Tab.open(ANN, room, 'left');
  page.send({ t: 'init', epoch: EPOCH, keyId: 'key-number-1', snapshot: 'SNAP', fresh: false });
  await page.next('session');
  page.send({ t: 'steps', epoch: EPOCH, after: 0, data: 'A1' });
  await page.next('steps');
  page.close();
  await wait(60);
  const back = await Tab.open(ANN, room, 'left', { solo: true });
  assert.equal(back.hello.left, true);
  const again = await Tab.open(ANN, room, 'left');
  assert.deepEqual(again.hello.session?.entries.map((e) => e.data), ['A1']);
  assert.equal(again.hello.lead, again.id);
  // Something said to the others, that isn't a change.
  const third = await Tab.open(ANN, room, 'left');
  third.send({ t: 'note', data: 'in a folder' });
  assert.equal((await again.next('note')).data, 'in a folder');
  again.send({ t: 'saved', epoch: EPOCH, seq: 1, data: 'T' });
  await third.next('saved');
  assert.ok(!back.got.some((m) => m.t === 'note' || m.t === 'saved'));
  for (const tab of [back, again, third]) tab.close();
  await wait(60);
  const later = await Tab.open(ANN, room, 'left', { solo: true });
  assert.equal(later.hello.left, undefined);
  assert.equal((await Tab.open(ANN, room, 'left')).hello.session, undefined);
  later.close();
});

test('opening and closing a file of your own uses next to nothing, and can be done again and again', async () => {
  const seconds = async () => (await status(EVE)).seconds;
  const before = await seconds();
  for (let i = 0; i < 12; i += 1) {
    const page = await Tab.open(EVE, ownRoom(`f${i % 3}`), `f${i % 3}`, { solo: true, owner: EVE });
    assert.equal(page.hello.people.length, 1);
    page.close();
    await wait(i % 2 ? 5 : 40);
  }
  await wait(150);
  const used = await seconds() - before;
  assert.ok(used <= 24, String(used));
});
