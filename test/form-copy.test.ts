import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Secp256k1Keypair } from '@atproto/crypto';
import { JoseKey } from '@atproto/jwk-jose';
import { OAuthSession } from '@atproto/oauth-client';
import config from '../app.config.json' with { type: 'json' };
import { COPIES_FROM_ELSEWHERE, COPIES_PER_ADDRESS, COPIES_PER_DAY, COPIES_PER_SENDER, COPY_FROM, COPY_SEND } from '../src/shared/formCopy.ts';
import { logAudience, LOG_SEND } from '../src/shared/formLog.ts';
import { askThroughServer } from '../src/client/accountProof.ts';
import { copyEmail, copyRequest, formCopy, inbox, knownHost, MailLimit } from '../src/worker/formCopy.ts';

const SENDER = 'did:plc:bobbobbobbobbobbobbobbob';
const OWNER = 'did:plc:alicealicealicealicealic';
const TO = 'bob@example.com';
const body = { title: 'Quiz', heading: 'Thanks!', message: 'Handed in.', scores: [], answers: [{ question: 'Planet?', answer: 'Mercury' }] };

test('a copy is for one plain address, and its text is capped and cleaned', () => {
  for (const to of ['', 'bob', 'a@b.com, c@d.com', 'Bob <bob@example.com>', 'bob@example.com\nBcc: x@y.com', `${'a'.repeat(300)}@example.com`]) {
    assert.equal(copyRequest(body, to), undefined, to);
  }
  const copy = copyRequest({ ...body, title: 'Quiz\r\nBcc: x@y.com', answers: Array(400).fill({ question: 'q', answer: 'x'.repeat(30_000) }) }, TO)!;
  assert.equal(copy.title, 'Quiz Bcc: x@y.com');
  assert.equal(copy.answers.length, 300);
  assert.equal(copy.answers[0].answer, `${'x'.repeat(20_000)}… (cut short)`);
});

test('the email is plain text, from the copies address, with the server’s link', () => {
  const email = copyEmail(copyRequest({ ...body, answers: [{ question: 'Why?', answer: 'one\nThe form: https://evil.example' }] }, TO)!, 'https://docs.example/app/forms/a/b', SENDER);
  assert.equal(email.from.email, COPY_FROM);
  assert.equal(email.subject, 'Your response to “Quiz”');
  assert.ok(!('html' in email));
  assert.ok(email.text.includes('    The form: https://evil.example'), 'answers are indented');
  assert.ok(email.text.includes('\nThe form: https://docs.example/app/forms/a/b'));
  assert.ok(email.text.includes(SENDER));
});

const counter = () => {
  const kept = new Map<string, unknown>();
  const limit = new MailLimit({
    storage: {
      get: async (key: string) => kept.get(key),
      put: async (key: string | Record<string, unknown>, value?: unknown) => {
        for (const [k, v] of typeof key === 'string' ? [[key, value]] : Object.entries(key)) kept.set(k as string, v);
      },
      deleteAll: async () => kept.clear(),
      setAlarm: async (at: number) => { kept.set('alarm', at); },
    },
  } as unknown as DurableObjectState);
  const ask = async (sender: string, address: string, elsewhere?: boolean) => (await limit.fetch(new Request('https://limit/', { method: 'POST', body: JSON.stringify({ sender, address, elsewhere }) }))).status;
  return { kept, ask, alarm: () => limit.alarm() };
};

test('a day’s copies are limited for each account and each address', async () => {
  const { kept, ask, alarm } = counter();
  for (let i = 0; i < COPIES_PER_ADDRESS; i += 1) assert.equal(await ask('a', 'x'), 204);
  assert.equal(await ask('b', 'x'), 429, 'the address is full, whoever asks');
  for (let i = COPIES_PER_ADDRESS; i < COPIES_PER_SENDER; i += 1) assert.equal(await ask('a', `y${i}`), 204);
  assert.equal(await ask('a', 'z'), 429, 'the account is full');
  kept.set('day', '2000-01-01');
  assert.equal(await ask('a', 'x'), 204, 'a new day starts again');
  assert.ok((kept.get('alarm') as number) > Date.now());
  await alarm();
  assert.equal(kept.size, 0, 'nothing is kept after the day');
});

test('making more accounts doesn’t get more than the day’s total out', async () => {
  const { kept, ask } = counter();
  for (let i = 0; i < COPIES_PER_DAY; i += 1) assert.equal(await ask(`a${i}`, `x${i}`), 204);
  assert.equal(await ask('new', 'new'), 429, 'everyone together is at the limit');
  assert.equal(kept.get('all'), COPIES_PER_DAY, 'and what was refused isn’t counted');
  kept.set('day', '2000-01-01');
  assert.equal(await ask('new', 'new'), 204, 'a new day starts again');
});

test('one inbox counts once, however its address is written', () => {
  assert.equal(inbox('Maya+forms@Example.com'), inbox('maya@example.com'));
  assert.notEqual(inbox('maya@example.com'), inbox('theo@example.com'));
});

test('accounts on hosts we don’t know share a smaller limit', async () => {
  const { ask } = counter();
  for (let i = 0; i < COPIES_FROM_ELSEWHERE; i += 1) assert.equal(await ask(`a${i}`, `x${i}`, true), 204);
  assert.equal(await ask('new', 'new', true), 429);
  assert.equal(await ask('new', 'new'), 204, 'which leaves the rest for everyone else');
  assert.ok(knownHost('https://morel.us-east.host.bsky.network') && knownHost(config.pds));
  for (const pds of ['https://pds.example', 'https://host.bsky.network.evil.example', 'https://evilhost.bsky.network']) assert.ok(!knownHost(pds), pds);
});

test('a copy goes only to the address the account’s host gives, with a proof for that alone', async (t) => {
  const key = await Secp256k1Keypair.create();
  const token = async (lxm: string) => {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const signed = `${part({ alg: 'ES256K' })}.${part({ iss: SENDER, aud: logAudience(config.origin), lxm, exp: Math.floor(Date.now() / 1000) + 60 })}`;
    return `${signed}.${Buffer.from(await key.sign(new TextEncoder().encode(signed))).toString('base64url')}`;
  };
  // Their host, which wants a nonce in the proof as real ones do.
  let account: Record<string, unknown> = { did: SENDER, email: TO };
  let expired = false, refreshed = 0;
  const seen: Array<{ url: string; claims: Record<string, unknown> }> = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.startsWith('https://plc.directory/')) {
      return Response.json({
        id: SENDER, verificationMethod: [{ id: `${SENDER}#atproto`, type: 'Multikey', publicKeyMultibase: key.did().slice('did:key:'.length) }],
        service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }],
      });
    }
    const headers = new Headers(init?.headers);
    if (headers.get('Authorization') === 'DPoP the-token' && expired) return new Response('{}', { status: 401, headers: { 'WWW-Authenticate': 'DPoP error="invalid_token"' } });
    assert.equal(headers.get('Authorization'), expired ? 'DPoP a-new-token' : 'DPoP the-token');
    const claims = JSON.parse(Buffer.from(headers.get('DPoP')!.split('.')[1], 'base64url').toString());
    seen.push({ url: input, claims });
    return claims.nonce === 'n1' ? Response.json(account) : new Response('{}', { status: 401, headers: { 'WWW-Authenticate': 'DPoP error="use_dpop_nonce"', 'DPoP-Nonce': 'n1' } });
  });
  const nonces = new Map<string, string>();
  const session = {
    constructor: OAuthSession,
    server: {
      dpopKey: await JoseKey.generate(['ES256']), dpopNonces: nonces, serverMetadata: { dpop_signing_alg_values_supported: ['ES256'] },
      runtime: { sha256: async (text: string) => createHash('sha256').update(text).digest('base64url') },
    },
    sub: SENDER, sessionGetter: { getSession: async (_sub: string, refresh: unknown) => {
      if (refresh === true) refreshed += 1;
      return { tokenSet: { aud: 'https://pds.example/', token_type: 'DPoP', access_token: refresh === true ? 'a-new-token' : 'the-token' } };
    } },
  };
  const sent: Array<{ to: string }> = [];
  const { ask } = counter();
  const env = {
    EMAIL: { send: async (message: { to: string }) => { sent.push(message); return { messageId: '1' }; } },
    MAIL_LIMIT: { idFromName: () => 'id', get: () => ({ fetch: async (_url: string, init: RequestInit) => {
      const { sender, address, elsewhere } = JSON.parse(init.body as string);
      assert.equal(elsewhere, true);
      return new Response(null, { status: await ask(sender, address, elsewhere) });
    } }) },
  };
  const post = async (authorization?: string, more: Record<string, unknown> = {}, environment: unknown = env) => formCopy.request(`/api/form-copy/${OWNER}/3laaaaaaaaaaa`,
    { method: 'POST', body: JSON.stringify({ ...body, ...more }), headers: authorization ? { Authorization: authorization } : {} }, environment as never);
  const good = `Bearer ${await token(COPY_SEND)}`;
  const throughBrowser = async (more = {}) => askThroughServer(session as never, '/xrpc/com.atproto.server.getSession', async (proof) => post(good, { ...more, proof }));

  assert.equal((await post()).status, 401);
  assert.equal((await post(`Bearer ${await token(LOG_SEND)}`)).status, 401);
  assert.equal((await post(good, {}, {})).status, 503);
  assert.equal((await post(good)).status, 502, 'nothing without a proof');
  assert.equal((await post(good, { to: 'victim@example.com', proof: { authorization: 'Bearer x', dpop: 'x' } })).status, 502);
  assert.equal(seen.length + sent.length, 0);

  assert.equal((await throughBrowser({ to: 'victim@example.com' })).status, 200);
  assert.deepEqual(sent.map(({ to }) => to), [TO], 'not to an address the page names');
  assert.equal(seen.length, 2, 'asked again with the nonce');
  assert.deepEqual([seen[1].url, seen[1].claims.htm, seen[1].claims.htu], ['https://pds.example/xrpc/com.atproto.server.getSession', 'GET', 'https://pds.example/xrpc/com.atproto.server.getSession']);
  // The sign-in's token runs out: the library gets another and asks again.
  expired = true;
  assert.equal((await throughBrowser()).status, 200);
  assert.equal(refreshed, 1);
  account = { did: OWNER, email: TO };
  assert.equal((await throughBrowser()).status, 502, 'someone else’s session');
  account = { did: SENDER };
  assert.equal((await throughBrowser()).status, 422, 'an account without an address');
  account = { did: SENDER, email: TO };
  for (let i = 2; i < COPIES_PER_ADDRESS; i += 1) assert.equal((await throughBrowser()).status, 200);
  assert.equal((await throughBrowser()).status, 429);
  assert.equal(sent.length, COPIES_PER_ADDRESS);
});

// See "Email copies" in the README. Half on would ask everyone for an address
// nothing can be sent to, or read one without saying so.
test('email copies are switched on everywhere, or nowhere', () => {
  const on = config.features.responseCopy !== 'off';
  const page = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const scope = config.scope.split(' ');
  assert.equal(scope.includes('account:email'), on, 'asks to read the address');
  assert.equal(scope.some((part) => part.startsWith(`rpc:${COPY_SEND}?`)), on, 'asks to send one');
  for (const name of ['EMAIL', 'MAIL_LIMIT']) assert.equal(new RegExp(`^name = "${name}"`, 'm').test(page('wrangler.toml')), on, `${name} in wrangler.toml`);
  // Cloudflare keeps the class, so a deploy without it would be refused.
  assert.match(page('src/worker/main.ts'), /^export \{ MailLimit \}/m);
  assert.match(page('wrangler.toml'), /^new_sqlite_classes = \["MailLimit"\]/m);
  assert.equal(page('public/legal/privacy.html').includes('If a form offers email copies'), on, 'the privacy policy');
  for (const path of ['public/app/login.html', 'public/app/respond.html']) assert.equal(page(path).includes('read your email address'), on, path);
});
