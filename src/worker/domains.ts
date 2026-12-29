// Custom domains through Cloudflare for SaaS.
//
// Someone adds a hostname, proves it's theirs with a TXT record naming their
// DID, and only then is it registered with Cloudflare, so an unproved name
// costs nothing and can't be squatted. They point it at DNS_TARGET with a
// CNAME. On such a domain the Worker serves only the public files they chose:
// documents, spreadsheets and presentations are shown there; a form, which needs signing in,
// sends people on to the app. Everything else goes to the app too.
//
// Each account may have a few, and can ask for more. Whoever runs the site (the
// same account as for live editing) answers that on the admin page.
//
// Off (503) without the database, the zone and an API token.

import { Hono, type MiddlewareHandler } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import {
  customPath, DEFAULT_DOMAINS, DNS_TARGET, type Domain, type DomainItem, type DomainList, type DomainOverview, DOMAINS_ADMIN_API, DOMAINS_MANAGE, DOMAINS_SERVICE, domainsAudience,
  type DomainStatus, isItemKind, type ItemKind, MAX_ASK_DOMAINS, MAX_DOMAIN_NOTE, type ServedKind, normalizeHostname, normalizeSlug, OWN_ZONE, txtName, txtValue,
} from '../shared/domains.ts';
import { caller, DID } from './formLog.ts';
import { noticeRow } from './noticeRows.ts';

export type DomainsEnv = {
  DOMAINS?: D1Database;
  CF_ZONE_ID?: string;
  CF_API_TOKEN?: string;
  APP_ORIGIN?: string;
  // Who answers requests for more domains (see live.ts).
  LIVE_ADMIN_DID?: string;
};

const UNVERIFIED_FOR = 7 * 86_400_000;
const RKEY = /^[a-zA-Z0-9._~:-]{1,512}$/;

type DomainRow = { hostname: string; did: string; status: DomainStatus; cf_id: string | null; created_at: number; activated_at: number | null };
type ItemRow = { did: string; kind: ItemKind; rkey: string; hostname: string; slug: string | null };

const appOrigin = (env: DomainsEnv) => env.APP_ORIGIN || config.origin;
const configured = (env: DomainsEnv) => Boolean(env.DOMAINS && env.CF_ZONE_ID && env.CF_API_TOKEN);
const view = (row: DomainRow): Domain => ({ hostname: row.hostname, status: row.status, createdAt: row.created_at });
const itemView = (row: ItemRow): DomainItem => ({ kind: row.kind, rkey: row.rkey, hostname: row.hostname, ...(row.slug ? { slug: row.slug } : {}) });

// --- Which host is this? ---

export type HostRole =
  | 'app' // the app itself, previews and local development
  | 'target' // DNS_TARGET, typed into a browser
  | 'neighbor' // another service on our zone, which the catch-all route also sees
  | 'custom';

export function hostRole(hostname: string, env: DomainsEnv): HostRole {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === new URL(appOrigin(env)).hostname || host === new URL(config.origin).hostname) return 'app';
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.workers.dev')) return 'app';
  if (host === DNS_TARGET) return 'target';
  if (host === OWN_ZONE || host.endsWith(`.${OWN_ZONE}`)) return 'neighbor';
  return 'custom';
}

// --- Serving ---

export type Served = { kind: ServedKind; did: string; rkey: string; canonical: string };

// What a request on a custom domain gets: a file to show, or somewhere else to
// go. Only files the domain's proved owner put on it are ever found.
export async function customTarget(env: DomainsEnv, url: URL): Promise<Served | { redirect: string }> {
  const home = { redirect: appOrigin(env) };
  const asked = customPath(url.pathname);
  if (!asked || !env.DOMAINS) return home;
  const byKey = (column: 'rkey' | 'slug', value: string) => env.DOMAINS!.prepare(
    `SELECT i.* FROM domain_items i JOIN domains d ON d.hostname = i.hostname AND d.did = i.did
     WHERE i.hostname = ? AND d.status <> 'pending' AND i.${column} = ?${asked.kind ? ' AND i.kind = ?' : ''} LIMIT 1`,
  ).bind(...[url.hostname, value, ...(asked.kind ? [asked.kind] : [])]).first<ItemRow>();
  const slugOf = (slug: string) => env.DOMAINS!.prepare(
    `SELECT i.* FROM domain_items i JOIN domains d ON d.hostname = i.hostname AND d.did = i.did
     WHERE i.hostname = ? AND d.status <> 'pending' AND i.slug = ? LIMIT 1`,
  ).bind(url.hostname, slug).first<ItemRow>();
  const item = (asked.kind ? await byKey('rkey', asked.key) : null) ?? await byKey('slug', asked.key.toLowerCase())
    // An address like "deck/intro" from before presentations had that place.
    ?? (asked.kind === 'deck' ? await slugOf(`deck/${asked.key}`.toLowerCase()) : null);
  if (!item) return home;
  // The query string is the form's link values.
  if (item.kind === 'form') return { redirect: `${appOrigin(env)}/app/forms/${item.did}/${encodeURIComponent(item.rkey)}${url.search}` };
  return { kind: item.kind, did: item.did, rkey: item.rkey, canonical: `https://${item.hostname}/${item.slug ?? `${item.kind}/${encodeURIComponent(item.rkey)}`}` };
}

// The address a shared file is best known by, if it's on a working domain.
export async function canonicalFor(env: DomainsEnv, did: string, kind: ItemKind, rkey: string): Promise<string | undefined> {
  // Until it's set up, the tables may not be there either.
  if (!configured(env)) return undefined;
  try {
    const item = await env.DOMAINS!.prepare(
      `SELECT i.* FROM domain_items i JOIN domains d ON d.hostname = i.hostname AND d.did = i.did
       WHERE i.did = ? AND i.kind = ? AND i.rkey = ? AND d.status = 'active'`,
    ).bind(did, kind, rkey).first<ItemRow>();
    return item ? `https://${item.hostname}/${item.slug ?? `${kind}/${encodeURIComponent(rkey)}`}` : undefined;
  } catch {
    return undefined; // The shared page matters more than its address.
  }
}

// --- DNS and Cloudflare ---

async function hasTxt(hostname: string, value: string): Promise<boolean> {
  const query = new URLSearchParams({ name: txtName(hostname), type: 'TXT' });
  const response = await fetch(`https://cloudflare-dns.com/dns-query?${query}`, { headers: { Accept: 'application/dns-json' } });
  if (!response.ok) throw new Error(`DNS lookup failed (${response.status})`);
  const body = await response.json() as { Answer?: Array<{ type?: number; data?: string }> };
  // A TXT value comes quoted, in pieces if it's long.
  return (body.Answer ?? []).some((answer) => answer.type === 16 && (answer.data ?? '').replace(/"\s*"/g, '').replace(/^"|"$/g, '') === value);
}

type CustomHostname = { id: string; hostname: string; status?: string; ssl?: { status?: string } };

async function cloudflare<T>(env: DomainsEnv, path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; result?: T }> {
  const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${env.CF_ZONE_ID}/custom_hostnames${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
  });
  const body = await response.json().catch(() => null) as { success?: boolean; result?: T } | null;
  return { ok: response.ok && body?.success === true, status: response.status, result: body?.result };
}

// The hostname's id at Cloudflare, registering it if need be.
async function register(env: DomainsEnv, hostname: string): Promise<string> {
  const made = await cloudflare<CustomHostname>(env, '', { method: 'POST', body: JSON.stringify({ hostname, ssl: { method: 'http', type: 'dv' } }) });
  if (made.ok && made.result) return made.result.id;
  const found = await cloudflare<CustomHostname[]>(env, `?${new URLSearchParams({ hostname })}`);
  const id = found.result?.find((entry) => entry.hostname === hostname)?.id;
  if (!id) throw new Error(`Cloudflare didn't accept ${hostname} (${made.status})`);
  return id;
}

async function unregister(env: DomainsEnv, id: string) {
  const gone = await cloudflare(env, `/${id}`, { method: 'DELETE' });
  if (!gone.ok && gone.status !== 404) throw new Error(`Cloudflare didn't remove the domain (${gone.status})`);
}

// Asks Cloudflare how a proved domain is getting on, and notes it.
async function refresh(env: DomainsEnv, row: DomainRow): Promise<DomainRow> {
  const db = env.DOMAINS!;
  if (!row.cf_id) {
    row = { ...row, cf_id: await register(env, row.hostname) };
    await db.prepare('UPDATE domains SET cf_id = ? WHERE hostname = ? AND did = ?').bind(row.cf_id, row.hostname, row.did).run();
  }
  const found = await cloudflare<CustomHostname>(env, `/${row.cf_id}`);
  if (found.status === 404) {
    // Removed at Cloudflare: register it again next time.
    await db.prepare("UPDATE domains SET cf_id = NULL, status = 'verified' WHERE hostname = ? AND did = ?").bind(row.hostname, row.did).run();
    return { ...row, cf_id: null, status: 'verified' };
  }
  if (!found.ok || !found.result) return row;
  const active = found.result.status === 'active' && found.result.ssl?.status === 'active';
  const next: DomainRow = { ...row, status: active ? 'active' : 'verified', activated_at: active ? row.activated_at ?? Date.now() : row.activated_at };
  await db.prepare('UPDATE domains SET status = ?, activated_at = ? WHERE hostname = ? AND did = ?').bind(next.status, next.activated_at, row.hostname, row.did).run();
  return next;
}

async function remove(env: DomainsEnv, row: DomainRow) {
  const db = env.DOMAINS!;
  // Cloudflare first: if it can't, the row stays to try again.
  if (row.cf_id) await unregister(env, row.cf_id);
  await db.prepare('DELETE FROM domain_items WHERE hostname = ? AND did = ?').bind(row.hostname, row.did).run();
  await db.prepare('DELETE FROM domains WHERE hostname = ? AND did = ?').bind(row.hostname, row.did).run();
}

// Once a day (see index.ts): domains that have never worked go after a week.
export async function cleanUpDomains(env: DomainsEnv, now = Date.now()) {
  if (!configured(env)) return;
  const db = env.DOMAINS!;
  await db.prepare("DELETE FROM domains WHERE status = 'pending' AND activated_at IS NULL AND created_at < ?").bind(now - UNVERIFIED_FOR).run();
  const { results } = await db.prepare("SELECT * FROM domains WHERE status = 'verified'").bind().all<DomainRow>();
  for (const row of results) {
    try {
      // It may have started working since anyone last looked.
      const current = await refresh(env, row);
      if (current.status !== 'active' && !current.activated_at && current.created_at < now - UNVERIFIED_FOR) await remove(env, current);
    } catch (error) {
      console.error('Domain cleanup', row.hostname, error);
    }
  }
}

// --- The API ---

export const domains = new Hono<{ Bindings: DomainsEnv; Variables: { did: string } }>();

domains.use('/api/domains/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!configured(c.env)) return c.json({ error: 'NotConfigured' }, 503);
  // Everything here is the signed-in account's own, whatever the path says.
  const did = await caller(c.req.header('Authorization'), DOMAINS_MANAGE, domainsAudience(config.origin));
  if (!did || did !== decodeURIComponent(c.req.path.split('/')[3] ?? '')) return c.json({ error: 'Unauthorized' }, 401);
  c.set('did', did);
  return next();
});

// How many domains the account in ?1 may have.
const LIMIT = `COALESCE((SELECT domains FROM domain_limits WHERE did = ?1), ${DEFAULT_DOMAINS})`;
const usage = async (env: DomainsEnv, did: string) => (await env.DOMAINS!.prepare(
  `SELECT ${LIMIT} AS most, (SELECT COUNT(*) FROM domains WHERE did = ?1 AND status <> 'pending') AS proved`,
).bind(did).first<{ most: number; proved: number }>())!;
const dropStale = (env: DomainsEnv, did: string) =>
  env.DOMAINS!.prepare("DELETE FROM domains WHERE did = ? AND status = 'pending' AND created_at < ?").bind(did, Date.now() - UNVERIFIED_FOR).run();
const isCount = (value: unknown, from: number, to: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= from && value <= to;

const ownRow = (env: DomainsEnv, hostname: string, did: string) =>
  env.DOMAINS!.prepare('SELECT * FROM domains WHERE hostname = ? AND did = ?').bind(hostname, did).first<DomainRow>();

domains.get('/api/domains/:did', async (c) => {
  const db = c.env.DOMAINS!;
  const did = c.get('did');
  const admin = c.env.LIVE_ADMIN_DID;
  await dropStale(c.env, did);
  const [own, items, { most }, asked, waiting] = await Promise.all([
    db.prepare('SELECT * FROM domains WHERE did = ? ORDER BY hostname').bind(did).all<DomainRow>(),
    db.prepare('SELECT * FROM domain_items WHERE did = ?').bind(did).all<ItemRow>(),
    usage(c.env, did),
    db.prepare('SELECT domains, asked_at, declined_at FROM domain_requests WHERE did = ?').bind(did).first<{ domains: number; asked_at: number; declined_at: number | null }>(),
    did === admin ? db.prepare('SELECT COUNT(*) AS n FROM domain_requests WHERE declined_at IS NULL').first<{ n: number }>() : null,
  ]);
  return c.json({
    domains: own.results.map(view), items: items.results.map(itemView), limit: most, mayAsk: Boolean(admin),
    ...(asked && { request: { domains: asked.domains, askedAt: asked.asked_at, declined: asked.declined_at !== null } }),
    ...(waiting && { admin: { waiting: waiting.n } }),
  } satisfies DomainList);
});

domains.post('/api/domains/:did', async (c) => {
  const body = await c.req.json().catch(() => null) as { hostname?: unknown } | null;
  const hostname = typeof body?.hostname === 'string' ? normalizeHostname(body.hostname) : undefined;
  if (!hostname) return c.json({ error: 'InvalidHostname' }, 400);
  const did = c.get('did');
  await dropStale(c.env, did);
  // Counted as it's added, so several at once can't get past the limit.
  await c.env.DOMAINS!.prepare(`INSERT OR IGNORE INTO domains (did, hostname, created_at)
    SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM domains WHERE did = ?1) < ${LIMIT}`).bind(did, hostname, Date.now()).run();
  const row = await ownRow(c.env, hostname, did);
  return row ? c.json(view(row)) : c.json({ error: 'TooManyDomains' }, 409);
});

// Asking for more. One request each: a new one takes the old one's place.
domains.put('/api/domains/:did/request', async (c) => {
  const db = c.env.DOMAINS!;
  const admin = c.env.LIVE_ADMIN_DID;
  const did = c.get('did');
  if (!admin) return c.json({ error: 'NotConfigured' }, 503);
  const { domains: count, note = '' } = await c.req.json().catch(() => null) as { domains?: unknown; note?: unknown } | null ?? {};
  if (!isCount(count, (await usage(c.env, did)).most + 1, MAX_ASK_DOMAINS) || typeof note !== 'string' || note.trim().length > MAX_DOMAIN_NOTE) return c.json({ error: 'InvalidRequest' }, 400);
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO domain_requests (did, domains, note, asked_at, declined_at) VALUES (?, ?, ?, ?, NULL)').bind(did, count, note.trim(), Date.now()),
    ...(did === admin ? [] : [noticeRow(db, { did: admin, kind: 'domains-asked', sender: did, hours: count })]),
  ]);
  return c.json({ ok: true });
});

domains.post('/api/domains/:did/:hostname/check', async (c) => {
  const db = c.env.DOMAINS!;
  const did = c.get('did');
  let row = await ownRow(c.env, c.req.param('hostname'), did);
  if (!row) return c.json({ error: 'NotFound' }, 404);
  try {
    if (row.status === 'pending') {
      if (!await hasTxt(row.hostname, txtValue(did))) return c.json(view(row));
      // Their limit may have been lowered since they added it.
      const { most, proved } = await usage(c.env, did);
      if (proved >= most) return c.json({ error: 'TooManyDomains' }, 409);
      // The TXT record says it's this account's now, whoever had it before.
      const before = await db.prepare("SELECT * FROM domains WHERE hostname = ? AND status <> 'pending'").bind(row.hostname).first<DomainRow>();
      if (before) {
        await db.prepare('DELETE FROM domain_items WHERE hostname = ? AND did = ?').bind(before.hostname, before.did).run();
        await db.prepare('DELETE FROM domains WHERE hostname = ? AND did = ?').bind(before.hostname, before.did).run();
      }
      await db.prepare("UPDATE domains SET status = 'verified', cf_id = ? WHERE hostname = ? AND did = ?").bind(before?.cf_id ?? null, row.hostname, did).run();
      row = { ...row, status: 'verified', cf_id: before?.cf_id ?? null };
    }
    return c.json(view(await refresh(c.env, row)));
  } catch (error) {
    console.error('Domain check', row.hostname, error);
    return c.json({ error: 'CheckFailed' }, 502);
  }
});

domains.delete('/api/domains/:did/:hostname', async (c) => {
  const row = await ownRow(c.env, c.req.param('hostname'), c.get('did'));
  if (!row) return c.json({ ok: true });
  try {
    await remove(c.env, row);
  } catch (error) {
    console.error('Domain removal', row.hostname, error);
    return c.json({ error: 'RemoveFailed' }, 502);
  }
  return c.json({ ok: true });
});

domains.put('/api/domains/:did/items/:kind/:rkey', async (c) => {
  const db = c.env.DOMAINS!;
  const did = c.get('did');
  const { kind, rkey } = c.req.param();
  if (!isItemKind(kind) || !RKEY.test(rkey)) return c.json({ error: 'InvalidRequest' }, 400);
  const body = await c.req.json().catch(() => null) as { hostname?: unknown; slug?: unknown; replace?: unknown } | null;
  if (typeof body?.hostname !== 'string') return c.json({ error: 'InvalidRequest' }, 400);
  const typed = typeof body.slug === 'string' ? body.slug.trim() : '';
  const slug = typed ? normalizeSlug(typed) : undefined;
  if (typed && !slug) return c.json({ error: 'InvalidSlug' }, 400);
  const row = await ownRow(c.env, body.hostname, did);
  if (!row || row.status === 'pending') return c.json({ error: 'NotVerified' }, 403);
  if (slug) {
    const taken = await db.prepare('SELECT kind, rkey FROM domain_items WHERE hostname = ? AND slug = ?').bind(row.hostname, slug).first<ItemRow>();
    if (taken && (taken.kind !== kind || taken.rkey !== rkey)) {
      // All of a hostname's files are its owner's, so they may move an address
      // from one to another (say from a file they've since deleted).
      if (body.replace !== true) return c.json({ error: 'SlugTaken' }, 409);
      await db.prepare('UPDATE domain_items SET slug = NULL WHERE hostname = ? AND slug = ?').bind(row.hostname, slug).run();
    }
  }
  await db.prepare(
    `INSERT INTO domain_items (did, kind, rkey, hostname, slug) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (did, kind, rkey) DO UPDATE SET hostname = excluded.hostname, slug = excluded.slug`,
  ).bind(did, kind, rkey, row.hostname, slug ?? null).run();
  return c.json({ kind, rkey, hostname: row.hostname, ...(slug ? { slug } : {}) } satisfies DomainItem);
});

domains.delete('/api/domains/:did/items/:kind/:rkey', async (c) => {
  const { kind, rkey } = c.req.param();
  await c.env.DOMAINS!.prepare('DELETE FROM domain_items WHERE did = ? AND kind = ? AND rkey = ?').bind(c.get('did'), kind, rkey).run();
  return c.json({ ok: true });
});

// --- The admin page ---
const onlyAdmin: MiddlewareHandler<{ Bindings: DomainsEnv; Variables: { did: string } }> = async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!configured(c.env) || !c.env.LIVE_ADMIN_DID) return c.json({ error: 'NotConfigured' }, 503);
  const did = await caller(c.req.header('Authorization'), DOMAINS_MANAGE, domainsAudience(config.origin));
  if (!did) return c.json({ error: 'Unauthorized' }, 401);
  return did === c.env.LIVE_ADMIN_DID ? next() : c.json({ error: 'NotFound' }, 404);
};
domains.use(DOMAINS_ADMIN_API, onlyAdmin);
domains.use(`${DOMAINS_ADMIN_API}/*`, onlyAdmin);

domains.get(DOMAINS_ADMIN_API, async (c) => {
  const db = c.env.DOMAINS!;
  const used = '(SELECT COUNT(*) FROM domains d WHERE d.did = p.did) AS used';
  const [total, requests, people] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM domains WHERE status <> 'pending'").first<{ n: number }>(),
    db.prepare(`SELECT p.did, p.domains, p.note, p.asked_at AS askedAt, ${used}, COALESCE(l.domains, ${DEFAULT_DOMAINS}) AS has
      FROM domain_requests p LEFT JOIN domain_limits l ON l.did = p.did WHERE p.declined_at IS NULL ORDER BY p.asked_at LIMIT 1000`).all<DomainOverview['requests'][number]>(),
    db.prepare(`SELECT p.did, l.domains AS most, ${used} FROM (SELECT did FROM domains UNION SELECT did FROM domain_limits) p
      LEFT JOIN domain_limits l ON l.did = p.did ORDER BY used DESC, p.did LIMIT 1000`).all<{ did: string; most: number | null; used: number }>(),
  ]);
  return c.json({
    total: total!.n, each: DEFAULT_DOMAINS, requests: requests.results,
    people: people.results.map(({ most, ...person }) => (most === null ? person : { ...person, limit: most })),
  } satisfies DomainOverview);
});

// Tells someone the answer, if they're waiting for one. Goes before what ends
// the request.
const answer = (env: DomainsEnv, did: string, kind: 'domains-given' | 'domains-declined', count: number) => [
  noticeRow(env.DOMAINS!, { did, kind, hours: count }, 'EXISTS (SELECT 1 FROM domain_requests WHERE did = ?1 AND declined_at IS NULL)'),
  env.DOMAINS!.prepare("DELETE FROM notices WHERE did = ? AND kind = 'domains-asked' AND sender = ?").bind(env.LIVE_ADMIN_DID!, did),
];

// A limit of someone's own, until it's changed. Null is the usual one again. It
// also answers what they asked for. Domains they have already keep working.
domains.put(`${DOMAINS_ADMIN_API}/people/:did`, async (c) => {
  const db = c.env.DOMAINS!;
  const did = c.req.param('did');
  const { domains: count } = await c.req.json().catch(() => null) as { domains?: unknown } | null ?? {};
  if (!DID.test(did) || (count !== null && !isCount(count, 0, 1000))) return c.json({ error: 'InvalidRequest' }, 400);
  await db.batch([
    ...answer(c.env, did, 'domains-given', count ?? DEFAULT_DOMAINS),
    count === null
      ? db.prepare('DELETE FROM domain_limits WHERE did = ?').bind(did)
      : db.prepare('INSERT OR REPLACE INTO domain_limits (did, domains) VALUES (?, ?)').bind(did, count),
    db.prepare('DELETE FROM domain_requests WHERE did = ?').bind(did),
  ]);
  return c.json({ ok: true });
});

// Not now. They see that in Settings, and can ask again. What they wrote goes.
domains.delete(`${DOMAINS_ADMIN_API}/requests/:did`, async (c) => {
  const db = c.env.DOMAINS!;
  const did = c.req.param('did');
  const asked = await db.prepare('SELECT domains FROM domain_requests WHERE did = ? AND declined_at IS NULL').bind(did).first<{ domains: number }>();
  if (asked) await db.batch([...answer(c.env, did, 'domains-declined', asked.domains), db.prepare("UPDATE domain_requests SET declined_at = ?, note = '' WHERE did = ?").bind(Date.now(), did)]);
  return c.json({ ok: true });
});

export const domainsService = { id: `#${DOMAINS_SERVICE}`, type: 'AtDocsDomains', serviceEndpoint: config.origin };
