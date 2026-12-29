import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { blockPath, NOTICES_API, type Notices, sentNoticePath } from '../src/shared/notices.ts';
// @ts-ignore: plain JavaScript, shared with the browser tests.
import { startWorker } from './liveWorker.mjs';

const did = (name: string) => `did:plc:${name.repeat(24).slice(0, 24)}`;
const [ADMIN, ANN, BOB, EVE] = ['admin', 'ann', 'bob', 'eve'].map(did);
const worker = await startWorker({ admin: ADMIN, dids: [ADMIN, ANN, BOB, EVE] });
after(() => worker.stop());
const status = async (who: string, method: string, path: string, body?: unknown) => (await worker.call(who, method, path, body)).status as number;
const bell = async (who: string) => await (await worker.call(who, 'GET', NOTICES_API)).json() as Notices;
const send = (from: string, key: string, to: string, kind: unknown = 'document') => status(from, 'PUT', sentNoticePath(key, to), { kind });

test('telling someone you shared something with them', async () => {
  assert.equal((await fetch(new URL(NOTICES_API, worker.url))).status, 401);
  assert.equal((await fetch(new URL(sentNoticePath('doc1', BOB), worker.url), { method: 'PUT', body: '{"kind":"document"}' })).status, 401);
  assert.deepEqual(await bell(BOB), { unseen: 0, notices: [], blocked: [] });
  assert.equal(await send(ANN, 'doc1', BOB), 200);
  assert.equal(await send(ANN, 'team', BOB, 'group'), 200);
  const { unseen, notices } = await bell(BOB);
  assert.equal(unseen, 2);
  assert.deepEqual(notices.map(({ kind, from, key, seen }) => [kind, from, key, seen]), [['group', ANN, 'team', false], ['document', ANN, 'doc1', false]]);
  assert.equal((await bell(ANN)).unseen + (await bell(EVE)).unseen, 0, 'nobody else sees them');
  for (const [key, to, kind] of [['doc1', BOB, 'hours-given'], ['doc1', BOB, null], ['a b', BOB, 'document'], ['doc1', 'bob', 'document'], ['doc1', ANN, 'document']]) {
    assert.equal(await send(ANN, key as string, to as string, kind), 400);
  }
});

test('seen, sent again, dismissed and taken back', async () => {
  const [group, document] = (await bell(BOB)).notices;
  assert.equal(await status(BOB, 'PUT', `${NOTICES_API}/seen`, { upTo: 'now' }), 400);
  assert.equal(await status(EVE, 'PUT', `${NOTICES_API}/seen`, { upTo: group.at }), 200);
  assert.equal((await bell(BOB)).unseen, 2, 'only your own');
  assert.equal(await status(BOB, 'PUT', `${NOTICES_API}/seen`, { upTo: document.at }), 200);
  assert.equal((await bell(BOB)).unseen, group.at > document.at ? 1 : 0, 'a newer one still counts');
  await status(BOB, 'PUT', `${NOTICES_API}/seen`, { upTo: group.at });
  assert.equal((await bell(BOB)).unseen, 0);
  // The same one again is new, but there's still one of it.
  await send(ANN, 'doc1', BOB);
  assert.deepEqual([(await bell(BOB)).unseen, (await bell(BOB)).notices.length], [1, 2]);
  assert.equal(await status(EVE, 'DELETE', `${NOTICES_API}/${group.id}`), 200);
  assert.equal((await bell(BOB)).notices.length, 2, 'only your own');
  await status(BOB, 'DELETE', `${NOTICES_API}/${group.id}`);
  assert.deepEqual((await bell(BOB)).notices.map((n) => n.key), ['doc1']);
  // Eve can't take back what Ann sent.
  await status(EVE, 'DELETE', sentNoticePath('doc1', BOB));
  assert.equal((await bell(BOB)).notices.length, 1);
  await send(ANN, 'doc1', EVE);
  await status(ANN, 'DELETE', sentNoticePath('doc1', BOB));
  assert.deepEqual([(await bell(BOB)).notices.length, (await bell(EVE)).notices.length], [0, 1]);
  await status(ANN, 'DELETE', sentNoticePath('doc1'));
  assert.equal((await bell(EVE)).notices.length, 0, 'or from everyone');
});

test('blocking someone', async () => {
  await send(EVE, 'spam', BOB);
  await send(ANN, 'doc2', BOB);
  assert.equal(await status(BOB, 'PUT', blockPath(EVE)), 200);
  assert.deepEqual([(await bell(BOB)).notices.map((n) => n.from), (await bell(BOB)).blocked], [[ANN], [EVE]]);
  assert.equal(await send(EVE, 'spam', BOB), 200, 'they aren\'t told');
  assert.equal((await bell(BOB)).notices.length, 1);
  assert.deepEqual((await bell(EVE)).blocked, []);
  await status(BOB, 'DELETE', blockPath(EVE));
  await send(EVE, 'spam', BOB);
  assert.equal((await bell(BOB)).notices.length, 2);
  assert.equal(await status(BOB, 'PUT', blockPath(BOB)), 400);
});

test('only so many a day, and old ones go', async () => {
  const add = worker.db.prepare("INSERT INTO notices (did, kind, sender, grp, at) VALUES (?, 'document', ?, ?, ?)");
  const now = Date.now(), day = 86_400_000;
  await worker.db.batch(Array.from({ length: 199 }, (_, i) => add.bind(EVE, BOB, `n${i}`, now - 1000)));
  await add.bind(EVE, BOB, 'yesterday', now - 2 * day).run();
  await add.bind(EVE, BOB, 'long-ago', now - 91 * day).run();
  assert.equal((await bell(EVE)).unseen, 200, 'not the one from long ago');
  assert.equal((await bell(EVE)).notices.length, 30, 'the newest are listed');
  assert.equal(await send(BOB, 'one-more', ANN), 200);
  assert.equal(await send(BOB, 'too-many', ANN), 429);
  assert.equal((await worker.db.prepare("SELECT COUNT(*) AS n FROM notices WHERE grp = 'long-ago'").first()).n, 0);
  assert.equal(await send(ANN, 'doc3', EVE), 200, 'that\'s only for them');
});

test('live editing hours: asking, and the answer', async () => {
  const ask = (who: string, hours: number) => status(who, 'PUT', '/api/live/request', { hours });
  const limit = (who: string, hours: number | null) => status(ADMIN, 'PUT', `/api/live-admin/people/${who}`, { hours });
  const hours = async (who: string) => (await bell(who)).notices.filter((n) => n.kind.startsWith('hours')).map((n) => [n.kind, n.from, n.hours]);
  await limit(ANN, 8);
  assert.deepEqual(await hours(ANN), [], 'nothing when they didn\'t ask');
  assert.equal(await ask(ANN, 20), 200);
  assert.equal(await ask(ANN, 25), 200);
  assert.deepEqual(await hours(ADMIN), [['hours-asked', ANN, 25]]);
  assert.equal(await limit(ANN, 15), 200);
  assert.deepEqual(await hours(ADMIN), [], 'answered');
  assert.deepEqual(await hours(ANN), [['hours-given', undefined, 15]]);
  assert.equal(await limit(ANN, 16), 200);
  assert.deepEqual(await hours(ANN), [['hours-given', undefined, 15]], 'only the answer');
  await ask(ANN, 30);
  assert.equal(await status(ADMIN, 'DELETE', `/api/live-admin/requests/${ANN}`), 200);
  assert.equal(await status(ADMIN, 'DELETE', `/api/live-admin/requests/${ANN}`), 200);
  assert.deepEqual(await hours(ANN), [['hours-declined', undefined, 30], ['hours-given', undefined, 15]]);
  assert.deepEqual(await hours(ADMIN), []);
  assert.ok(!JSON.stringify(await bell(ANN)).includes(ADMIN), 'it doesn\'t say who runs the site');
  await ask(ADMIN, 50);
  assert.deepEqual(await hours(ADMIN), [], 'nor your own request');
});
