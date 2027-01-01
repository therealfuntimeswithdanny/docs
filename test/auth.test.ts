import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { auth } from '../src/worker/auth/index.ts';
import { numbered, suggestHandle } from '../src/worker/auth/signup.ts';
import { destination } from '../src/worker/auth/util.ts';

const ORIGIN = 'https://docs.coffeencode.cc';
const PDS = 'https://account.coffeencode.cc';
const DID = 'did:plc:abcdefghijklmnopqrstuvwx';
const OTHER = 'did:plc:zzzzzzzzzzzzzzzzzzzzzzzz';

function kv() {
  const data = new Map<string, string>();
  return {
    data,
    get: async (key: string, type?: string) => {
      const value = data.get(key);
      return value === undefined ? null : type === 'json' ? JSON.parse(value) : value;
    },
    put: async (key: string, value: string) => { data.set(key, value); },
    delete: async (key: string) => { data.delete(key); },
  };
}

let env: Record<string, unknown> & { AUTH_KV: ReturnType<typeof kv>; LINKS: ReturnType<typeof kv> };
let google: Record<string, unknown>;
let active: boolean;
let signedIn: string;
let calls: string[];
const realFetch = globalThis.fetch;
const jar = new Map<string, string>();

beforeEach(() => {
  env = {
    AUTH_KV: kv(), LINKS: kv(),
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret',
    GITHUB_CLIENT_ID: 'hid', GITHUB_CLIENT_SECRET: 'hsecret',
  };
  google = { sub: 'g-1', email: 'Sam@Example.com', email_verified: true, name: 'Sam' };
  active = true;
  signedIn = DID;
  calls = [];
  jar.clear();
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    const json = (body: unknown, status = 200) => Response.json(body, { status });
    if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 't' });
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') return json(google);
    if (url.includes('describeRepo')) return active ? json({ handle: 'sam.coffeencode.cc' }) : json({}, 400);
    if (url.includes('describeServer')) return json({ availableUserDomains: ['.coffeencode.cc'] });
    if (url.startsWith('https://invite-code.')) return json({ code: 'account-code-12345' });
    if (url.endsWith('createAccount')) {
      const body = JSON.parse(String(init!.body)) as { handle: string };
      if (body.handle === 'sam.coffeencode.cc') return json({ error: 'HandleNotAvailable' }, 400);
      return json({ did: DID, handle: body.handle, accessJwt: 'a', refreshJwt: 'r' });
    }
    if (url.includes('/xrpc/')) return json({});
    if (url.endsWith('oauth-protected-resource')) return json({ authorization_servers: [PDS] });
    if (url.endsWith('oauth-authorization-server')) {
      return json({ issuer: PDS, authorization_endpoint: `${PDS}/authorize`, token_endpoint: `${PDS}/token`, pushed_authorization_request_endpoint: `${PDS}/par` });
    }
    if (url === `${PDS}/par`) return json({ request_uri: 'urn:req' }, 201);
    if (url === `${PDS}/token`) return json({ sub: signedIn });
    if (url.startsWith('https://plc.directory/')) return json({ service: [{ id: '#atproto_pds', serviceEndpoint: PDS }] });
    throw new Error(`Unexpected fetch: ${url}`);
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

// A browser, more or less: keeps cookies and sends this app's Origin.
async function call(path: string, init: { method?: string; body?: unknown; origin?: string } = {}) {
  const headers: Record<string, string> = { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
  if (init.method === 'POST') headers.Origin = init.origin ?? ORIGIN;
  if (init.body) headers['Content-Type'] = 'application/json';
  const response = await auth.request(path, { method: init.method, headers, body: init.body ? JSON.stringify(init.body) : undefined }, env);
  for (const line of response.headers.getSetCookie()) {
    const [pair] = line.split(';');
    const at = pair.indexOf('=');
    const name = pair.slice(0, at);
    if (/max-age=0/i.test(line)) jar.delete(name);
    else jar.set(name, pair.slice(at + 1));
  }
  return response;
}
const stateOf = (location: string) => new URL(location).searchParams.get('state')!;
async function throughGoogle(query = '') {
  const start = await call(`/auth/google/start${query}`);
  return call(`/auth/google/callback?code=c&state=${stateOf(start.headers.get('Location')!)}`);
}

test('signing in from the marketplace goes back to it', () => {
  assert.equal(destination('/marketplace?kind=sheet', undefined).next, '/marketplace?kind=sheet');
  assert.equal(destination('/marketplace.evil', undefined).next, '/app');
});

test('a linked Google account is handed to the sign-in page, once', async () => {
  env.LINKS.data.set('google-signup:sam@example.com', JSON.stringify({ did: DID, handle: 'sam' }));
  const back = await throughGoogle('?next=%2Fapp%2Fsheets&authType=forms');
  assert.equal(back.headers.get('Location'), '/app/login?handoff=1');
  assert.ok(env.LINKS.data.has('google-sub:g-1'), 'upgraded to the stable id');
  const handoff = await call('/api/auth/handoff', { method: 'POST' });
  assert.deepEqual(await handoff.json(), { did: DID, next: '/app/sheets', authType: 'forms' });
  assert.equal((await call('/api/auth/handoff', { method: 'POST' })).status, 404);
});

test('a callback the browser did not start is refused', async () => {
  await call('/auth/google/start');
  const back = await call('/auth/google/callback?code=c&state=someone-elses');
  assert.equal(back.headers.get('Location'), '/app/login?auth_error=expired');
  assert.equal(calls.length, 0);
});

test('an unverified email or an inactive account does not get in', async () => {
  google.email_verified = false;
  assert.match((await throughGoogle()).headers.get('Location')!, /auth_error=failed/);
  google.email_verified = true;
  env.LINKS.data.set('google-sub:g-1', JSON.stringify({ did: DID, handle: 'sam' }));
  active = false;
  assert.match((await throughGoogle()).headers.get('Location')!, /auth_error=unavailable/);
});

test('a new person signs up, gets a numbered handle if needed, and is linked', async () => {
  assert.equal((await throughGoogle()).headers.get('Location'), '/app/signup');
  assert.deepEqual(await (await call('/api/signup')).json(), { provider: 'google', email: 'sam@example.com', handle: 'sam', displayName: 'Sam' });
  const form = { displayName: 'Sam', handle: 'sam', password: 'password1', confirm: 'password2' };
  assert.equal((await call('/api/signup', { method: 'POST', body: form })).status, 400);
  assert.equal((await call('/api/signup', { method: 'POST', body: form, origin: 'https://evil.example' })).status, 403);
  const done = await call('/api/signup', { method: 'POST', body: { ...form, confirm: 'password1' } });
  assert.deepEqual(await done.json(), { redirect: '/app/login?handoff=1' });
  assert.deepEqual(JSON.parse(env.LINKS.data.get('google-sub:g-1')!), { did: DID, handle: 'sam01.coffeencode.cc' });
  assert.ok(calls.some((url) => url.endsWith('deleteSession')));
  assert.equal(((await (await call('/api/auth/handoff', { method: 'POST' })).json()) as { did: string }).did, DID);
});

test('an invite ticket works once, from this site only', async () => {
  assert.equal((await call('/api/invite-ticket', { method: 'POST', origin: 'https://evil.example' })).status, 403);
  const { ticket } = await (await call('/api/invite-ticket', { method: 'POST' })).json() as { ticket: string };
  const first = await call('/api/invite-code', { method: 'POST', body: { ticket } });
  assert.deepEqual(await first.json(), { code: 'account-code-12345' });
  assert.equal((await call('/api/invite-code', { method: 'POST', body: { ticket } })).status, 403);
});

async function link() {
  const started = await call('/api/link/google', { method: 'POST', body: { did: DID } });
  assert.equal(started.status, 200);
  const state = JSON.parse(atob([...jar].find(([name]) => name.endsWith('link_oauth'))![1].replace(/-/g, '+').replace(/_/g, '/'))).state;
  return call(`/auth/coffee/callback?code=c&state=${state}&iss=${encodeURIComponent(PDS)}`);
}

test('linking needs a sign-in as that same account first', async () => {
  signedIn = OTHER;
  assert.equal((await link()).headers.get('Location'), '/app/settings?auth_error=wrong_account');
  signedIn = DID;
  const onward = (await link()).headers.get('Location')!;
  assert.match(onward, /^https:\/\/accounts\.google\.com\//);
  const back = await call(`/auth/google/callback?code=c&state=${stateOf(onward)}`);
  assert.equal(back.headers.get('Location'), '/app/settings?linked=google');
  assert.deepEqual(JSON.parse(env.LINKS.data.get('google-sub:g-1')!), { did: DID, handle: 'sam.coffeencode.cc' });
});

test('a provider account linked elsewhere is not moved', async () => {
  env.LINKS.data.set('google-sub:g-1', JSON.stringify({ did: OTHER, handle: 'other' }));
  const onward = (await link()).headers.get('Location')!;
  const back = await call(`/auth/google/callback?code=c&state=${stateOf(onward)}`);
  assert.equal(back.headers.get('Location'), '/app/settings?auth_error=already_linked');
  assert.equal(JSON.parse(env.LINKS.data.get('google-sub:g-1')!).did, OTHER);
});

test('nothing is offered where it is not set up, and unrelated paths are left alone', async () => {
  delete env.GITHUB_CLIENT_SECRET;
  assert.deepEqual(await (await call('/api/auth/options')).json(), { create: true, google: true, github: false });
  assert.equal((await call('/app/docs')).headers.get('Cache-Control'), null);
});

test('a preview deployment offers what can come back to it, to its own pages', async () => {
  const preview = 'https://0a1b2c3d-atdocs.example.workers.dev';
  assert.deepEqual(await (await call(`${preview}/api/auth/options`)).json(), { create: true, google: false, github: false });
  assert.equal((await call(`${preview}/api/invite-ticket`, { method: 'POST', origin: preview })).status, 201);
  assert.equal((await call(`${preview}/api/invite-ticket`, { method: 'POST', origin: 'https://other.workers.dev' })).status, 403);
  assert.equal((await call('/api/invite-ticket', { method: 'POST', origin: preview })).status, 403, 'nor may a preview use production\'s');
});

test('handles are suggested and numbered within 18 characters', () => {
  assert.equal(suggestHandle({ provider: 'github', id: '1', email: 'x@y.z', login: 'Zoë_Q' }), 'zoe-q');
  assert.equal(suggestHandle({ provider: 'google', id: '1', email: 'al@y.z' }), 'al-reader');
  assert.equal(numbered('a'.repeat(18), 3), `${'a'.repeat(16)}03`);
});
