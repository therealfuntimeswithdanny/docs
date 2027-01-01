import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { P256Keypair } from '@atproto/crypto';
import { createDelegationToken, createSpaceCredential, spaceHostAud, verifySpaceToken } from '@atproto/space';
import { rosterSpace } from '../src/shared/atmosphere.ts';
import { LIVE_PROTOCOL, LIVE_VERSION, liveEditorsPath, livePath, liveRosterPath } from '../src/shared/live.ts';
// @ts-ignore: plain JavaScript, shared with the browser tests.
import { startWorker } from './liveWorker.mjs';

// Live editing in a group that is an account of its own: the server reads who's
// in it from the group's host, never from what a page says.
const did = (letter: string) => `did:plc:${letter.repeat(24)}` as const;
const [GROUP, ANN, BOB, EVE] = [did('g'), did('a'), did('b'), did('e')];
const HOST = 'https://groups.example';
const KEY = 'files1';
const roles = new Map<string, string[]>();
const asked: string[] = [];
let keys: Map<string, P256Keypair>;

const worker = await startWorker({ admin: EVE, dids: [GROUP, ANN, BOB, EVE], outside: async (request: Request, all: Map<string, P256Keypair>) => {
  keys = all;
  const url = new URL(request.url);
  if (url.hostname === 'plc.directory' && decodeURIComponent(url.pathname.slice(1)) === GROUP) {
    return Response.json({ id: GROUP, verificationMethod: [{ id: `${GROUP}#atproto`, type: 'Multikey', controller: GROUP, publicKeyMultibase: all.get(GROUP)!.did().slice('did:key:'.length) }], service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: HOST }] });
  }
  if (url.origin !== HOST) return undefined;
  const method = url.pathname.replace('/xrpc/', '');
  if (method === 'com.atproto.space.authorizeSpaceSync') {
    const body = await request.json() as { space: never; credentialKey: never; delegationToken: string };
    try {
      const { payload } = await verifySpaceToken('delegation', body.delegationToken, { getSigningKey: (iss: string) => all.get(iss.split('#')[0])!.did(), aud: spaceHostAud(GROUP), sub: body.space }) as never as { payload: { iss: string } };
      if (!roles.has(payload.iss)) throw new Error('not in it');
    } catch { return Response.json({ error: 'SpaceNotFound' }, { status: 400 }); }
    return Response.json({ credential: await createSpaceCredential({ iss: GROUP, sub: body.space, keyId: body.credentialKey, keypair: all.get(GROUP)! }) });
  }
  asked.push(`${url.searchParams.get('space')} ${url.searchParams.get('collection')}`);
  if (method !== 'com.atproto.space.listRecords') return Response.json({ error: 'MethodNotImplemented' }, { status: 501 });
  return Response.json({ records: [...roles].map(([rkey, held]) => ({ collection: 'org.atgrp.membership', rkey, cid: 'bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy', value: { $type: 'org.atgrp.membership', roles: held } })) });
} });
after(() => worker.stop());
const { call } = worker;

const pass = async (who: string, space = rosterSpace(GROUP)) => createDelegationToken({ iss: who, aud: spaceHostAud(GROUP), sub: space, keypair: keys.get(who)! } as never);
const tell = async (who: string, token?: string, key = KEY) => (await call(who, 'PUT', liveRosterPath(GROUP, key), { pass: token ?? await pass(who) })).status;
const members = async () => Object.fromEntries((await worker.db.prepare('SELECT did, role FROM live_members WHERE owner = ? AND grp = ?').bind(GROUP, KEY).all()).results.map((m: { did: string; role: string }) => [m.did, m.role]));
async function join(who: string) {
  const url = new URL(`${livePath(GROUP, KEY, 'doc')}?v=${LIVE_VERSION}&tab=tab-${Math.random().toString(36).slice(2, 12)}`, worker.url);
  url.protocol = 'ws:';
  const ws = new WebSocket(url, [LIVE_PROTOCOL, await worker.token(who)]);
  let out = (_why: string) => {};
  const ended = new Promise<string>((resolve) => { out = resolve; });
  const first = await new Promise<string>((resolve) => {
    ws.onclose = ({ code }) => { resolve(`closed ${code}`); out(`closed ${code}`); };
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(String(data)) as { t: string; why?: string };
      resolve(message.t);
      if (message.t === 'ending') out(message.why!);
    };
  });
  return { first, ended, close: () => ws.close(1000) };
}

test('only the group itself says who may edit', async () => {
  roles.set(ANN, ['admin', 'member']).set(BOB, ['member']);
  assert.equal(await tell(ANN, 'anything'), 404);
  for (const who of [ANN, EVE]) assert.equal((await call(who, 'PUT', liveEditorsPath(GROUP, KEY), { editors: 'everyone' })).status, 403);
  assert.equal((await call(GROUP, 'PUT', liveEditorsPath(GROUP, KEY), { editors: 'anyone' })).status, 400);
  assert.equal((await call(GROUP, 'PUT', liveEditorsPath(GROUP, KEY), { editors: 'admins' })).status, 200);
});

test('people get in by what the group says of them', async () => {
  assert.equal(await tell(BOB), 200);
  assert.deepEqual(await members(), { [GROUP]: 'editor', [ANN]: 'editor', [BOB]: 'viewer' });
  assert.equal((await call(GROUP, 'PUT', liveEditorsPath(GROUP, KEY), { editors: 'everyone' })).status, 200);
  assert.equal(await tell(BOB), 200);
  assert.deepEqual(await members(), { [GROUP]: 'editor', [ANN]: 'editor', [BOB]: 'editor' });
  // Only the list of people was ever looked at.
  assert.deepEqual([...new Set(asked)], [`${rosterSpace(GROUP)} org.atgrp.membership`]);
});

test('someone outside the group can\'t change who is in it', async () => {
  const before = await members();
  assert.equal(await tell(EVE), 502);
  assert.equal(await tell(EVE, 'made-up'), 502);
  assert.equal(await tell(ANN, await pass(ANN, `at:space/${GROUP}/cc.coffeencode.drive.groupSpace/${KEY}`)), 502);
  assert.equal(await tell(ANN, ''), 400);
  assert.equal(await tell(ANN, undefined, 'another'), 404);
  assert.deepEqual(await members(), before);
  assert.equal((await join(EVE)).first, 'closed 4403');
});

test('someone taken out of the group is put out at the next telling', async () => {
  const [ann, bob] = [await join(ANN), await join(BOB)];
  assert.deepEqual([ann.first, bob.first], ['hello', 'hello']);
  roles.delete(BOB);
  assert.equal(await tell(ANN), 200);
  assert.equal(await bob.ended, 'removed');
  assert.deepEqual(await members(), { [GROUP]: 'editor', [ANN]: 'editor' });
  ann.close();
  bob.close();
});

test('a group that has grown too big has no live editing, for anyone', async () => {
  for (let i = 0; i < 101; i += 1) roles.set(`did:plc:${String(i).padStart(24, 'm')}`, ['member']);
  assert.equal(await tell(ANN), 409);
  assert.deepEqual(await members(), { [GROUP]: 'editor' });
});
