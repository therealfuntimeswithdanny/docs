import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Secp256k1Keypair } from '@atproto/crypto';
import config from '../app.config.json' with { type: 'json' };
import { customPath, DOMAINS_ADMIN_API, DOMAINS_MANAGE, domainsAudience, domainsPath, normalizeHostname, normalizeSlug } from '../src/shared/domains.ts';
import app from '../src/worker/index.ts';
import { cleanUpDomains, customTarget, hostRole } from '../src/worker/domains.ts';

const ALICE = `did:plc:${'a'.repeat(24)}`;
const BOB = `did:plc:${'b'.repeat(24)}`;

test('hostnames are cleaned up, and ones that can\'t be a customer\'s refused', () => {
  assert.equal(normalizeHostname(' https://Docs.Example.com/ '), 'docs.example.com');
  assert.equal(normalizeHostname('bücher.example'), 'xn--bcher-kva.example');
  for (const bad of ['', 'localhost', 'example', '1.2.3.4', 'a.coffeencode.cc', 'coffeencode.cc', 'x.workers.dev', 'example.com/a', 'example.com:80', '*.example.com', 'a@b.com', '-a.com']) {
    assert.equal(normalizeHostname(bad), undefined, bad);
  }
});

test('slugs may have slashes but not take the domain\'s own paths', () => {
  assert.equal(normalizeSlug('/Team/Survey/'), 'team/survey');
  for (const bad of ['', 'form/x', 'document', 'assets/x', 'theme.js', '.well-known', 'a b', 'a//b', '../x']) assert.equal(normalizeSlug(bad), undefined, bad);
  assert.deepEqual(customPath('/form/team/survey/'), { kind: 'form', key: 'team/survey' });
  assert.deepEqual(customPath('/survey'), { key: 'survey' });
  assert.equal(customPath('/'), undefined);
  assert.equal(customPath('/%E0%A4%A'), undefined);
});

test('only other people\'s hosts are custom domains', () => {
  assert.equal(hostRole('docs.coffeencode.cc', {}), 'app');
  assert.equal(hostRole('x.workers.dev', {}), 'app');
  assert.equal(hostRole('docs-dns.coffeencode.cc', {}), 'target');
  assert.equal(hostRole('alice.coffeencode.cc', {}), 'neighbor');
  assert.equal(hostRole('notcoffeencode.cc', {}), 'custom');
});

// --- The API and serving, against a real SQLite and pretend DNS and Cloudflare ---

function database() {
  const db = new DatabaseSync(':memory:');
  for (const file of ['0002_custom_domains', '0005_notices', '0006_domain_limits']) db.exec(readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), 'utf8'));
  return {
    batch: async (statements: Array<{ run: () => Promise<unknown> }>) => { for (const statement of statements) await statement.run(); return []; },
    prepare(sql: string) {
      let args: Array<string | number | null> = [];
      const statement = {
        bind: (...values: Array<string | number | null>) => { args = values; return statement; },
        first: async () => db.prepare(sql).get(...args) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) }),
        run: async () => { db.prepare(sql).run(...args); return {}; },
      };
      return statement;
    },
  };
}

const keys = new Map(await Promise.all([ALICE, BOB].map(async (did) => [did, await Secp256k1Keypair.create()] as const)));
const txt = new Map<string, string>();
const cf = new Map<string, { id: string; hostname: string; active: boolean }>();
let made = 0;

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.host === 'plc.directory') {
    const did = url.pathname.slice(1);
    return Response.json({ id: did, verificationMethod: [{ id: `${did}#atproto`, type: 'Multikey', publicKeyMultibase: keys.get(did)!.did().slice(8) }] });
  }
  if (url.host === 'cloudflare-dns.com') {
    const value = txt.get(url.searchParams.get('name')!);
    return Response.json({ Answer: value ? [{ type: 16, data: `"${value}"` }] : [] });
  }
  if (url.host === 'api.cloudflare.com') {
    const id = url.pathname.split('/custom_hostnames/')[1];
    const shape = (entry: { id: string; hostname: string; active: boolean }) => ({ id: entry.id, hostname: entry.hostname, status: entry.active ? 'active' : 'pending', ssl: { status: entry.active ? 'active' : 'pending_validation' } });
    if (init?.method === 'POST') {
      const { hostname } = JSON.parse(String(init.body)) as { hostname: string };
      const entry = { id: `cf${++made}`, hostname, active: false };
      cf.set(entry.id, entry);
      return Response.json({ success: true, result: shape(entry) });
    }
    if (init?.method === 'DELETE') { cf.delete(id); return Response.json({ success: true }); }
    const entry = cf.get(id);
    return entry ? Response.json({ success: true, result: shape(entry) }) : Response.json({ success: false }, { status: 404 });
  }
  return realFetch(input, init);
}) as typeof fetch;

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
async function token(did: string) {
  const unsigned = `${part({ alg: 'ES256K' })}.${part({ iss: did, aud: domainsAudience(config.origin), lxm: DOMAINS_MANAGE, exp: Math.floor(Date.now() / 1000) + 60 })}`;
  return `${unsigned}.${Buffer.from(await keys.get(did)!.sign(new TextEncoder().encode(unsigned))).toString('base64url')}`;
}

const env: { LIVE_ADMIN_DID?: string } & Parameters<typeof customTarget>[0] & { ASSETS: Fetcher } = { DOMAINS: database() as unknown as D1Database, CF_ZONE_ID: 'z', CF_API_TOKEN: 't', ASSETS: { fetch: async () => new Response('asset') } as unknown as Fetcher };
const as = async (did: string, method: string, path: string, body?: unknown, owner = did) => {
  const response = await app.request(`${config.origin}${path.replace('@', domainsPath(owner))}`, {
    method, headers: { Authorization: `Bearer ${await token(did)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
  }, env);
  return { status: response.status, body: await response.json() as any };
};
const at = (address: string) => customTarget(env, new URL(address));

test('a domain serves only what its proved owner puts on it', async () => {
  assert.equal((await as(BOB, 'GET', '@', undefined, ALICE)).status, 401, 'no reading another account\'s domains');
  assert.equal((await as(ALICE, 'POST', '@', { hostname: 'a.coffeencode.cc' })).status, 400);
  await as(BOB, 'POST', '@', { hostname: 'my.example' });
  await as(ALICE, 'POST', '@', { hostname: 'my.example' });
  assert.equal((await as(ALICE, 'PUT', '@/items/document/3labc', { hostname: 'my.example' })).status, 403, 'not before it\'s proved');
  assert.equal((await as(ALICE, 'POST', '@/my.example/check')).body.status, 'pending');
  assert.equal(cf.size, 0, 'nothing registered without proof');

  txt.set('_atdrive.my.example', `did=${ALICE}`);
  assert.equal((await as(BOB, 'POST', '@/my.example/check')).body.status, 'pending', 'someone else\'s claim doesn\'t pass');
  assert.equal((await as(ALICE, 'POST', '@/my.example/check')).body.status, 'verified');
  assert.equal(cf.size, 1);
  [...cf.values()][0].active = true;
  assert.equal((await as(ALICE, 'POST', '@/my.example/check')).body.status, 'active');

  assert.equal((await as(ALICE, 'PUT', '@/items/form/3lform', { hostname: 'my.example', slug: 'Survey' })).body.slug, 'survey');
  assert.equal((await as(ALICE, 'PUT', '@/items/document/3labc', { hostname: 'my.example', slug: 'survey' })).status, 409);
  assert.equal((await as(ALICE, 'PUT', '@/items/document/3labc', { hostname: 'my.example', slug: 'form/x' })).status, 400);
  assert.equal((await as(ALICE, 'PUT', '@/items/document/3labc', { hostname: 'my.example' })).status, 200);
  assert.equal((await as(ALICE, 'PUT', '@/items/sheet/3lsheet', { hostname: 'my.example', slug: 'numbers' })).status, 200);
  assert.equal((await as(ALICE, 'PUT', '@/items/sheet/3lother', { hostname: 'my.example', slug: 'numbers', replace: true })).status, 200, 'an address can be moved');
  assert.equal(((await at('https://my.example/numbers')) as { rkey: string }).rkey, '3lother');

  assert.equal((await as(ALICE, 'PUT', '@/items/deck/3ldeck', { hostname: 'my.example', slug: 'talk' })).status, 200);
  assert.deepEqual(await at('https://my.example/talk'), { kind: 'deck', did: ALICE, rkey: '3ldeck', canonical: 'https://my.example/talk' });
  assert.equal(((await at('https://my.example/deck/3ldeck')) as { rkey: string }).rkey, '3ldeck');
  // Addresses that were taken before presentations had /deck/.
  assert.equal((await as(ALICE, 'PUT', '@/items/document/3lold', { hostname: 'my.example', slug: 'deck/intro' })).status, 400);
  await env.DOMAINS!.prepare('INSERT INTO domain_items (did, kind, rkey, hostname, slug) VALUES (?, ?, ?, ?, ?)').bind(ALICE, 'document', '3lold', 'my.example', 'deck/intro').run();
  assert.equal(((await at('https://my.example/deck/intro')) as { rkey: string }).rkey, '3lold');

  const form = { redirect: `${config.origin}/app/forms/${ALICE}/3lform?ref=x` };
  for (const path of ['survey', 'Survey/', 'form/survey', 'form/3lform']) assert.deepEqual(await at(`https://my.example/${path}?ref=x`), form, path);
  assert.deepEqual(await at('https://my.example/document/3labc'), { kind: 'document', did: ALICE, rkey: '3labc', canonical: 'https://my.example/document/3labc' });
  for (const path of ['', 'nothing', 'sheet/3labc', 'document/other']) assert.deepEqual(await at(`https://my.example/${path}`), { redirect: config.origin }, path);
  assert.deepEqual(await at('https://other.example/survey'), { redirect: config.origin });
});

test('a custom domain reaches none of the app\'s own routes', async () => {
  const get = (path: string, method = 'GET') => app.request(`https://my.example${path}`, { method }, env);
  for (const path of ['/app', '/app/login', '/oauth-client-metadata.json', '/healthz', '/auth/github/start']) {
    const response = await get(path);
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get('Location'), config.origin);
  }
  assert.equal((await get('/.well-known/did.json')).status, 404);
  assert.equal((await get(domainsPath(ALICE), 'POST')).status, 405);
  assert.equal(await (await get('/assets/app.css')).text(), 'asset');
  const form = await get('/survey?a=1');
  assert.equal(form.headers.get('Location'), `${config.origin}/app/forms/${ALICE}/3lform?a=1`);
  assert.equal(form.headers.get('Cache-Control'), 'no-store');
});

test('a new TXT record moves a domain, and takes its files off', async () => {
  txt.set('_atdrive.my.example', `did=${BOB}`);
  assert.equal((await as(BOB, 'POST', '@/my.example/check')).body.status, 'active');
  assert.equal(cf.size, 1, 'the same registration');
  assert.deepEqual((await as(ALICE, 'GET', '@')).body, { domains: [], items: [], limit: 3, mayAsk: false });
  assert.deepEqual(await at('https://my.example/survey'), { redirect: config.origin });
  assert.equal((await as(BOB, 'DELETE', '@/my.example')).status, 200);
  assert.equal(cf.size, 0);
});

test('domains that never worked are removed after a week', async () => {
  for (const hostname of ['never.example', 'late.example', 'works.example']) await as(ALICE, 'POST', '@', { hostname });
  for (const hostname of ['late.example', 'works.example']) {
    txt.set(`_atdrive.${hostname}`, `did=${ALICE}`);
    await as(ALICE, 'POST', `@/${hostname}/check`);
  }
  [...cf.values()].find((entry) => entry.hostname === 'works.example')!.active = true;
  await cleanUpDomains(env, Date.now() + 8 * 86_400_000);
  assert.deepEqual((await as(ALICE, 'GET', '@')).body.domains.map((d: any) => [d.hostname, d.status]), [['works.example', 'active']]);
  assert.deepEqual([...cf.values()].map((entry) => entry.hostname), ['works.example']);
});

test('three domains each, and more when asked for', async () => {
  const domainsOf = async (did: string) => (await as(did, 'GET', '@')).body;
  for (const { hostname } of (await domainsOf(ALICE)).domains) await as(ALICE, 'DELETE', `@/${hostname}`);
  const add = async (hostname: string) => (await as(ALICE, 'POST', '@', { hostname })).status;
  // Sent at once, they still can't get past it.
  const added = await Promise.all(['a.example', 'b.example', 'c.example', 'd.example', 'e.example'].map(add));
  assert.deepEqual(added.sort(), [200, 200, 200, 409, 409]);
  const [first] = (await domainsOf(ALICE)).domains;
  assert.equal(await add(first.hostname), 200, 'one that is there already is fine');
  await as(ALICE, 'DELETE', `@/${first.hostname}`);
  assert.equal(await add('f.example'), 200, 'and removing one makes room');

  const ask = async (body: unknown) => (await as(ALICE, 'PUT', '@/request', body)).status;
  assert.equal(await ask({ domains: 5 }), 503, 'nobody to ask');
  assert.equal((await as(BOB, 'GET', DOMAINS_ADMIN_API)).status, 503);
  env.LIVE_ADMIN_DID = BOB;
  for (const bad of [{ domains: 3 }, { domains: 4.5 }, { domains: 51 }, { domains: '5' }, { domains: 5, note: 'x'.repeat(301) }, null]) assert.equal(await ask(bad), 400, JSON.stringify(bad));
  assert.equal(await ask({ domains: 5, note: ' For my clubs ' }), 200);
  assert.equal(await add('g.example'), 409, 'asking isn\'t having');
  assert.deepEqual([(await domainsOf(ALICE)).request.domains, (await domainsOf(ALICE)).admin, (await domainsOf(BOB)).admin], [5, undefined, { waiting: 1 }]);

  assert.equal((await as(ALICE, 'GET', DOMAINS_ADMIN_API)).status, 404, 'only for whoever runs the site');
  assert.equal((await as(ALICE, 'PUT', `${DOMAINS_ADMIN_API}/people/${ALICE}`, { domains: 50 })).status, 404);
  const { requests, people } = (await as(BOB, 'GET', DOMAINS_ADMIN_API)).body;
  assert.deepEqual(requests.map(({ did, domains, note, used, has }: any) => [did, domains, note, used, has]), [[ALICE, 5, 'For my clubs', 3, 3]]);
  assert.deepEqual(people, [{ did: ALICE, used: 3 }]);

  const told = async (did: string) => (await env.DOMAINS!.prepare('SELECT kind, hours FROM notices WHERE did = ? ORDER BY id').bind(did).all<{ kind: string; hours: number }>()).results.map(({ kind, hours }) => [kind, hours]);
  assert.deepEqual(await told(BOB), [['domains-asked', 5]]);
  assert.equal((await as(BOB, 'DELETE', `${DOMAINS_ADMIN_API}/requests/${ALICE}`)).status, 200);
  assert.deepEqual([await told(BOB), await told(ALICE)], [[], [['domains-declined', 5]]]);
  assert.equal((await domainsOf(ALICE)).request.declined, true);

  assert.equal(await ask({ domains: 4 }), 200, 'they can ask again');
  assert.equal((await as(BOB, 'PUT', `${DOMAINS_ADMIN_API}/people/${ALICE}`, { domains: 4 })).status, 200);
  assert.deepEqual(await told(ALICE), [['domains-declined', 5], ['domains-given', 4]]);
  assert.deepEqual([(await domainsOf(ALICE)).limit, (await domainsOf(ALICE)).request], [4, undefined]);
  assert.deepEqual([await add('g.example'), await add('h.example')], [200, 409]);

  // Lowered: nothing new goes to Cloudflare, and the usual limit can come back.
  await as(BOB, 'PUT', `${DOMAINS_ADMIN_API}/people/${ALICE}`, { domains: 0 });
  txt.set('_atdrive.g.example', `did=${ALICE}`);
  const registered = cf.size;
  assert.equal((await as(ALICE, 'POST', '@/g.example/check')).status, 409);
  assert.equal(cf.size, registered);
  await as(BOB, 'PUT', `${DOMAINS_ADMIN_API}/people/${ALICE}`, { domains: null });
  assert.equal((await domainsOf(ALICE)).limit, 3);
  assert.equal((await as(ALICE, 'POST', '@/g.example/check')).status, 200);
});

test('the API is off without Cloudflare set up', async () => {
  const response = await app.request(`${config.origin}${domainsPath(ALICE)}`, {}, { DOMAINS: env.DOMAINS });
  assert.equal(response.status, 503);
});
