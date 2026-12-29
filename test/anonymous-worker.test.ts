import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { P256Keypair } from '@atproto/crypto';
import { lexParse, lexStringify } from '@atproto/lex-json';
// The host's half of reading a space, which comes with lex-space.
import {
  createDelegationToken, createRecordMacHeaders, createSpaceCredential, decapsulate, parseMacRequest, RECORD_MAC_PROFILE, serializeRecord, spaceHostAud, verifySpaceToken,
} from '@atproto/space';
import config from '../app.config.json' with { type: 'json' };
import { anonymousPath, ANONYMOUS_PATH, ANSWERS_PER_ADDRESS } from '../src/shared/anonymousForm.ts';
import { LOG_MANAGE } from '../src/shared/formLog.ts';
import { startWorker } from './liveWorker.mjs';

const did = (letter: string) => `did:plc:${letter.repeat(24)}` as const;
const [OWNER, OTHER, DESK] = [did('o'), did('b'), did('d')];
const FORM = '3lform';
const OWNER_HOST = 'https://owner.example';
const NOW = '2026-12-28T00:00:00.000Z';
const PIXEL = 'bafkreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

const question = (extra: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) => ({
  $type: 'cc.coffeencode.drive.formQuestions', title: 'Picnic', updatedAt: NOW,
  items: [
    { id: 'name', type: 'short', title: 'Your name?', required: true },
    { id: 'food', type: 'choice', title: 'Food?', options: ['Cake', 'Pie'], optionIds: ['c', 'p'] },
  ],
  settings: { accepting: true, limitOne: false, allowEdit: false, requireSignIn: false, confirmation: '', ...settings },
  ...extra,
});

// The two hosts: the form owner's, and the one of the account that saves the answers.
const host = {
  form: question() as Record<string, unknown> | undefined,
  saved: new Map<string, Record<string, unknown>>(),
  signIns: 0, refreshes: 0, valid: 'none', cleared: [] as string[], human: true, checked: [] as Array<Record<string, unknown>>,
};
const kem = await P256Keypair.create();
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(value, { status, headers });
const token = () => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({ exp: Math.floor(Date.now() / 1000) + 3600, n: Math.random() })}.x`;
};
const session = () => { host.valid = token(); return json({ did: DESK, handle: 'answers.test', accessJwt: host.valid, refreshJwt: token() }); };

async function outside(request: Request, keys: Map<string, P256Keypair>): Promise<Response | undefined> {
  const url = new URL(request.url);
  const method = url.pathname.replace('/xrpc/', '');
  const query = (name: string) => url.searchParams.get(name)!;
  if (url.hostname === 'challenges.cloudflare.com') {
    host.checked.push(await request.json() as Record<string, unknown>);
    return json({ success: host.human });
  }
  if (url.hostname === 'plc.directory') {
    const id = decodeURIComponent(url.pathname.slice(1));
    const key = (name: string, pair: P256Keypair) => ({ id: `${id}#${name}`, type: 'Multikey', controller: id, publicKeyMultibase: pair.did().slice('did:key:'.length) });
    return keys.has(id) ? json({
      '@context': ['https://www.w3.org/ns/did/v1'], id, verificationMethod: [key('atproto', keys.get(id)!), key('atproto_kem', kem)],
      service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: id === DESK ? config.pds : OWNER_HOST }],
    }) : json({ message: 'not found' }, 404);
  }
  if (url.origin === new URL(config.pds).origin) {
    if (method === 'com.atproto.server.createSession') {
      host.signIns += 1;
      const { identifier, password } = await request.json() as Record<string, string>;
      return identifier === DESK && password === 'its-password' ? session() : json({ error: 'AuthenticationRequired' }, 401);
    }
    if (method === 'com.atproto.server.refreshSession') { host.refreshes += 1; return session(); }
    if (request.headers.get('authorization') !== `Bearer ${host.valid}`) return json({ error: 'ExpiredToken', message: 'Token has expired' }, 400);
    if (method === 'com.atproto.space.getDelegationToken') {
      return json({ token: await createDelegationToken({ iss: DESK, sub: query('space') as never, aud: spaceHostAud(OWNER), keypair: keys.get(DESK)! }) });
    }
    const body = lexParse(await request.text()) as { space: string; repo: string; collection: string; rkey: string; record: Record<string, unknown> };
    assert.equal(body.repo, DESK);
    if (method === 'com.atproto.space.createRecord') {
      if (host.saved.has(body.rkey)) return json({ error: 'RecordAlreadyExists', message: 'Record already exists' }, 400);
      host.saved.set(body.rkey, { ...body.record, space: body.space });
      const { cid } = await serializeRecord(body.collection as never, body.rkey as never, body.record as never);
      return new Response(lexStringify({ uri: `${body.space}/${body.repo}/${body.collection}/${body.rkey}`, cid: cid.toString() }), { headers: { 'content-type': 'application/json' } });
    }
    if (method === 'com.atproto.space.clearRecords') { host.cleared.push(body.space); host.saved.clear(); return json({}); }
  }
  if (url.origin === OWNER_HOST) {
    if (method === 'com.atproto.space.authorizeSpaceSync') {
      const body = await request.json() as { space: never; credentialKey: never; delegationToken: string };
      await verifySpaceToken('delegation', body.delegationToken, { getSigningKey: () => keys.get(DESK)!.did(), aud: spaceHostAud(OWNER), sub: body.space });
      return json({ credential: await createSpaceCredential({ iss: OWNER, sub: body.space, keyId: body.credentialKey, keypair: keys.get(OWNER)! }) });
    }
    if (method === 'com.atproto.space.getRecord') {
      assert.match(request.headers.get('authorization') ?? '', /^Atproto-Space-Credential /);
      if (!host.form) return json({ error: 'RecordNotFound' }, 400);
      const { cid } = await serializeRecord(query('collection') as never, query('rkey') as never, host.form as never);
      const uri = `${query('space')}/${query('repo')}/${query('collection')}/${query('rkey')}` as never;
      const asked = parseMacRequest(request.headers.get('accept-signature') ?? undefined, RECORD_MAC_PROFILE)!;
      const { headers } = createRecordMacHeaders(uri, cid as never, { ...asked, sharedSecret: decapsulate(kem, asked.keyShare) });
      return json({ uri, cid: cid.toString(), value: host.form }, 200, headers);
    }
  }
  return undefined;
}

let worker: Awaited<ReturnType<typeof startWorker>>;
const CONFIG = { ANSWERS_DID: DESK, ANSWERS_PASSWORD: 'its-password', TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'turnstile-secret' };
before(async () => { worker = await startWorker({ admin: OWNER, dids: [OWNER, OTHER, DESK], bindings: CONFIG, outside }); });
after(() => worker.stop());

let sent = 0;
const newKey = () => `response-key-${String(sent += 1).padStart(12, '0')}`;
const at = anonymousPath(OWNER, FORM);
const get = (path: string) => fetch(new URL(path, worker.url));
async function send(body: Record<string, unknown> = {}, { origin = config.origin, address = '203.0.113.7' } = {}) {
  const ask = {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': address },
    body: JSON.stringify({ key: newKey(), token: 'turnstile', today: new Date().toISOString().slice(0, 10), answers: [{ question: 'name', value: 'Sam' }], linkValues: [], ...body }),
  };
  // The connection may have ended with the request before this one (one that was
  // too large, say). Browsers connect again by themselves.
  const response = await fetch(new URL(at, worker.url), ask).catch(() => fetch(new URL(at, worker.url), ask));
  return { status: response.status, ...await response.json() as { ok?: boolean; error?: string } };
}

test('the form is read, and answers are saved in its response space, by the account for them', async () => {
  assert.deepEqual(await (await get(ANONYMOUS_PATH)).json(), { available: true, account: DESK });
  const response = await get(at);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { siteKey, form } = await response.json() as { siteKey: string; form: { title: string } };
  assert.equal(siteKey, 'site-key');
  assert.equal(form.title, 'Picnic');

  const key = newKey();
  assert.deepEqual(await send({ key, answers: [{ question: 'name', value: 'Sam' }, { question: 'food', value: 'Pie' }, { question: 'made-up', value: 'x' }] }), { status: 200, ok: true });
  const record = host.saved.get(key) as { answers: unknown[]; space: string; createdAt: string };
  assert.match(record.space, new RegExp(`${OWNER}.*formResponseSpace/${FORM}$`));
  assert.equal(record.answers.length, 2, 'only answers to its own questions');
  assert.ok(Math.abs(Date.parse(record.createdAt) - Date.now()) < 60_000);
  assert.ok(!JSON.stringify(record).includes('203.0.113.7'));
  assert.equal(host.checked.at(-1)!.response, 'turnstile');
  // Sent again after a lost connection: there is still one.
  assert.deepEqual(await send({ key, answers: [{ question: 'name', value: 'Someone else' }] }), { status: 200, ok: true });
  assert.equal(host.saved.size, 1);
  assert.ok(JSON.stringify(host.saved.get(key)).includes('Sam'));
  assert.equal(host.signIns, 1, 'every request shares one sign-in');
});

test('a sign-in the host no longer takes is refreshed, not made again', async () => {
  host.valid = 'revoked';
  assert.equal((await send()).status, 200);
  assert.deepEqual([host.signIns, host.refreshes], [1, 1]);
});

test('a form that needs people to sign in is neither shown nor answered', async () => {
  const needs: Array<[string, Record<string, unknown>]> = [
    ['the setting on', question({}, { requireSignIn: undefined })],
    ['one response', question({}, { limitOne: true })],
    ['editing', question({}, { allowEdit: true })],
    ['copies', question({}, { emailCopy: true })],
    ['hidden scores', question({}, { hideScores: true })],
    ['a file', question({ items: [{ id: 'f', type: 'file', title: 'Photo' }] })],
  ];
  const before = host.saved.size;
  for (const [why, form] of needs) {
    host.form = form;
    const read = await get(at);
    assert.equal(read.status, 403, why);
    assert.deepEqual(await read.json(), { error: 'SignInRequired' }, why);
    assert.equal((await send()).error, 'SignInRequired', why);
  }
  host.form = undefined;
  assert.equal((await get(at)).status, 404);
  assert.equal(host.saved.size, before);
  host.form = question();
});

test('what the browser sends is checked against the form', async () => {
  const before = host.saved.size;
  assert.equal((await send({ answers: [] })).error, 'Changed', 'a required question is empty');
  host.form = question({}, { accepting: false });
  assert.equal((await send()).error, 'Closed');
  host.form = question({}, { closesAt: '2020-01-01T00:00:00.000Z' });
  assert.equal((await send()).error, 'Closed');
  host.form = question();
  assert.equal((await send({}, { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await send({ key: 'short' })).error, 'InvalidRequest');
  // Refused before all of it has arrived, which can end the connection first.
  assert.equal(await send({ answers: [{ question: 'name', value: 'x'.repeat(600_000) }] }).then(({ status }) => status, () => 413), 413);
  host.human = false;
  assert.equal((await send()).error, 'CheckFailed');
  host.human = true;
  assert.equal((await send({ token: '' })).error, 'CheckFailed');
  assert.equal(host.saved.size, before);
});

test('only pictures the form shows can be asked for', async () => {
  assert.equal((await get(`${at}/image/${PIXEL}`)).status, 404);
});

test('one address can only send so many an hour, and another is not held up', async () => {
  const address = '2001:db8:1:2::1';
  const answers = [];
  for (let i = 0; i < ANSWERS_PER_ADDRESS; i += 1) answers.push(send({}, { address }));
  assert.deepEqual((await Promise.all(answers)).filter(({ status }) => status !== 200), []);
  assert.equal((await send({}, { address })).error, 'TooMany');
  assert.equal((await send({}, { address: '2001:db8:1:2:ffff::9' })).error, 'TooMany', 'the same /64');
  assert.equal((await send({}, { address: '2001:db8:1:3::1' })).status, 200);
});

test('only its owner deletes what was sent', async () => {
  const remove = async (by: string, method = LOG_MANAGE) => (await fetch(new URL(at, worker.url), { method: 'DELETE', headers: { Authorization: `Bearer ${await worker.token(by, { method })}` } })).status;
  assert.equal((await fetch(new URL(at, worker.url), { method: 'DELETE' })).status, 401);
  assert.equal(await remove(OTHER), 401);
  assert.deepEqual(host.cleared, []);
  assert.equal(await remove(OWNER), 200);
  assert.equal(host.cleared.length, 1);
  assert.equal(host.saved.size, 0);
});

test('a server without the account says so', async () => {
  const bare = await startWorker({ admin: OWNER, dids: [OWNER], bindings: {}, outside });
  try {
    assert.deepEqual(await (await fetch(new URL(ANONYMOUS_PATH, bare.url))).json(), { available: false });
    assert.equal((await fetch(new URL(at, bare.url))).status, 503);
  } finally { await bare.stop(); }
});

test('with only the check switched off, nothing new is taken and forms can still be deleted', async () => {
  const paused = await startWorker({ admin: OWNER, dids: [OWNER, OTHER, DESK], bindings: { ...CONFIG, TURNSTILE_SECRET_KEY: '' }, outside });
  try {
    assert.deepEqual(await (await fetch(new URL(ANONYMOUS_PATH, paused.url))).json(), { available: false, account: DESK });
    assert.equal((await fetch(new URL(at, paused.url))).status, 503);
    const response = await fetch(new URL(at, paused.url), { method: 'DELETE', headers: { Authorization: `Bearer ${await paused.token(OWNER, { method: LOG_MANAGE })}` } });
    assert.equal(response.status, 200);
  } finally { await paused.stop(); }
});
