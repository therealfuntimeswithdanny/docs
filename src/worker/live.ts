// Who may edit together, and how much. Live editing costs money, so everyone
// has a number of hours a month for the groups they make and the documents they
// share, and can ask for more (liveLimits.ts). The site's owner answers that on
// the admin page. The editing itself is in liveGroup.ts, one object per group.
//
// Every call is signed by the caller's own account (atproto service auth, as in
// formLog.ts). Off where it isn't set up, and in preview deployments.

import { SpaceReader } from '@atproto/lex-space';
import { Hono, type MiddlewareHandler } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { MEMBERSHIP_COLLECTION, membersFrom, policyFor, ROSTER_KEY } from '../shared/atmosphere.ts';
import { logAudience } from '../shared/formLog.ts';
import {
  DEFAULT_CAP_HOURS, INCLUDED_HOURS, isOwnRoom, LIVE_ADMIN_API, LIVE_METHOD, LIVE_PROTOCOL, LIVE_REQUEST_PATH, LIVE_STATUS_PATH, LIVE_VERSION,
  type LiveOverview, type LiveRole, type LiveStatus, MAX_ASK_HOURS, MAX_MESSAGES, MAX_NOTE, monthOf, ownRoom,
} from '../shared/live.ts';
import { listAll, rosterType } from '../shared/roster.ts';
import { outside } from './anonymousForm.ts';
import { caller } from './formLog.ts';
import type { LiveGroup } from './liveGroup.ts';
import { defaultHours, EVERYONE, secondsOf, useOf, useQuery } from './liveLimits.ts';
import { noticeRow } from './noticeRows.ts';

export type LiveEnv = {
  LIVE?: DurableObjectNamespace<LiveGroup>;
  LIVE_DB?: D1Database;
  // The one account that can open the admin page. A secret: this file is public.
  LIVE_ADMIN_DID?: string;
};
type Ready = Required<LiveEnv>;
const ready = (env: LiveEnv): env is Ready => Boolean(env.LIVE && env.LIVE_DB && env.LIVE_ADMIN_DID);

export const DID = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]{1,253})$/;
export const KEY = /^[a-zA-Z0-9._~-]{1,200}$/;
const TAB = /^[A-Za-z0-9_-]{8,32}$/;
const MAX_MEMBERS = 100;
// How many groups and shared documents of one person's are kept track of. Past
// that, new ones are edited one person at a time.
const MAX_GROUPS = 500;
// The admin page shows everyone who has used it or has a limit of their own,
// whoever used the most first, up to this many.
const MAX_PEOPLE = 1000;

export const groupObject = (env: Ready, owner: string, group: string) => env.LIVE.getByName(`${owner}/${group}`);

const signedBy = (authorization: string | undefined) => caller(authorization, LIVE_METHOD, logAudience(config.origin));

export const live = new Hono<{ Bindings: LiveEnv; Variables: { env: Ready; did: string } }>();

const hasRoom = async (env: Ready, owner: string) => (await env.LIVE_DB.prepare('SELECT COUNT(*) AS n FROM live_members WHERE owner = ?1 AND did = ?1')
  .bind(owner).first<{ n: number }>())!.n < MAX_GROUPS;

// A page can't read why a WebSocket was refused, only how it was closed.
function refuse(code: number, reason: string): Response {
  const pair = new WebSocketPair();
  pair[1].accept();
  pair[1].close(code, reason);
  return new Response(null, { status: 101, webSocket: pair[0], headers: { 'Sec-WebSocket-Protocol': LIVE_PROTOCOL } });
}

live.get('/api/live/:owner/:group/:file', async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'InvalidRequest' }, 426);
  if (!ready(c.env)) return refuse(4503, 'off');
  const { owner, group, file } = c.req.param();
  const [protocol, token] = (c.req.header('Sec-WebSocket-Protocol') || '').split(',').map((part) => part.trim());
  const { v, tab, epoch, from, solo } = c.req.query();
  if (protocol !== LIVE_PROTOCOL || !DID.test(owner) || !KEY.test(group) || !KEY.test(file) || !TAB.test(tab || '')) return refuse(4400, 'bad request');
  if (Number(v) !== LIVE_VERSION) return refuse(4426, 'old page');
  const did = await signedBy(token && `Bearer ${token}`);
  if (!did) return refuse(4401, 'not signed in');
  // Your own files have nobody else in them, so there's no list of who is.
  const own = isOwnRoom(group);
  if (own && (did !== owner || group !== ownRoom(file))) return refuse(4403, 'not allowed');
  const [member, usage] = await c.env.LIVE_DB.batch<Record<string, unknown>>([
    c.env.LIVE_DB.prepare('SELECT role FROM live_members WHERE owner = ? AND grp = ? AND did = ?').bind(owner, group, did),
    useQuery(c.env.LIVE_DB, owner),
  ]);
  let role = own ? 'editor' : member.results[0]?.role as LiveRole | undefined;
  const { stop } = useOf(usage);
  // Their app may not have said who's in it yet. They always are.
  if (!role && did === owner && !stop && await hasRoom(c.env, owner)) {
    await c.env.LIVE_DB.prepare("INSERT OR IGNORE INTO live_members (owner, grp, did, role) VALUES (?, ?, ?, 'editor')").bind(owner, group, owner).run();
    role = 'editor';
  }
  if (stop === 'cap' && (role || did === owner)) return refuse(4429, 'cap');
  if (!role || stop) return refuse(4403, 'not allowed');
  // Only what was checked here goes on: the token stays behind.
  return groupObject(c.env, owner, group).fetch('https://live/', {
    headers: { Upgrade: 'websocket', 'X-Live': JSON.stringify({ owner, group, file, did, role, tab, epoch, from: Number(from) || 0, solo: own && solo === '1' }) },
  });
});

// Only for calls signed by an account: `did` is whose. Notifications use the
// same permission (notices.ts).
export const signed: MiddlewareHandler<{ Bindings: LiveEnv; Variables: { env: Ready; did: string } }> = async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!ready(c.env)) return c.json({ error: 'NotConfigured' }, 503);
  const did = await signedBy(c.req.header('Authorization'));
  if (!did) return c.json({ error: 'Unauthorized' }, 401);
  c.set('env', c.env);
  c.set('did', did);
  return next();
};
live.on(['GET', 'PUT', 'DELETE'], [`${LIVE_STATUS_PATH}/*`, `${LIVE_ADMIN_API}/*`], signed);

// What the caller has used and may use this month. Shown in Settings.
live.get(LIVE_STATUS_PATH, async (c) => {
  const { LIVE_DB: db, LIVE_ADMIN_DID } = c.get('env');
  const did = c.get('did');
  const [usage, asked, waiting] = await db.batch<Record<string, unknown>>([
    useQuery(db, did),
    db.prepare('SELECT hours, asked_at, declined_at FROM live_requests WHERE did = ?').bind(did),
    ...(did === LIVE_ADMIN_DID ? [db.prepare('SELECT COUNT(*) AS n FROM live_requests WHERE declined_at IS NULL')] : []),
  ]);
  const { seconds, hours, everyone } = useOf(usage);
  const request = asked.results[0] as { hours: number; asked_at: number; declined_at: number | null } | undefined;
  return c.json({
    month: monthOf(Date.now()), seconds, hours, everyone,
    ...(request && { request: { hours: request.hours, askedAt: request.asked_at, declined: request.declined_at !== null } }),
    ...(waiting && { admin: { waiting: Number(waiting.results[0].n) } }),
  } satisfies LiveStatus);
});

const isHours = (value: unknown, from: number, to: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= from && value <= to;

// Asking for more hours. One request each: a new one takes the old one's place.
live.put(LIVE_REQUEST_PATH, async (c) => {
  const { LIVE_DB: db, LIVE_ADMIN_DID } = c.get('env');
  const did = c.get('did');
  const { hours, note = '' } = await c.req.json().catch(() => ({})) as { hours?: unknown; note?: unknown };
  const has = useOf(await useQuery(db, did).all()).hours;
  if (!isHours(hours, has + 1, MAX_ASK_HOURS) || typeof note !== 'string' || note.trim().length > MAX_NOTE) return c.json({ error: 'InvalidRequest' }, 400);
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO live_requests (did, hours, note, asked_at, declined_at) VALUES (?, ?, ?, ?, NULL)').bind(did, hours, note.trim(), Date.now()),
    ...(did === LIVE_ADMIN_DID ? [] : [noticeRow(db, { did: LIVE_ADMIN_DID, kind: 'hours-asked', sender: did, hours })]),
  ]);
  return c.json({ ok: true });
});

// Who is in a group, from its creator: the group itself is private to its
// members, so this server can't look. Taken whatever hours are left: someone
// removed now mustn't be let in when there are more.
live.put('/api/live/:owner/:group', async (c) => {
  const env = c.get('env');
  const { owner, group } = c.req.param();
  if (c.get('did') !== owner || !KEY.test(group) || isOwnRoom(group)) return c.json({ error: 'NotAllowed' }, 403);
  const body = await c.req.json().catch(() => undefined) as { members?: Array<{ did?: unknown; role?: unknown }> } | undefined;
  if (!Array.isArray(body?.members) || body.members.length > MAX_MEMBERS) return c.json({ error: 'InvalidRequest' }, 400);
  const members = new Map<string, LiveRole>([[owner, 'editor']]);
  for (const m of body.members) {
    if (typeof m?.did !== 'string' || !DID.test(m.did)) return c.json({ error: 'InvalidRequest' }, 400);
    if (m.did !== owner) members.set(m.did, m.role === 'editor' ? 'editor' : 'viewer');
  }
  return await keepMembers(env, owner, group, members) ? c.json({ ok: true }) : c.json({ error: 'TooMany' }, 409);
});

async function keepMembers(env: Ready, owner: string, group: string, members: Map<string, LiveRole>): Promise<boolean> {
  const before = (await env.LIVE_DB.prepare('SELECT did, role FROM live_members WHERE owner = ? AND grp = ?').bind(owner, group).all<{ did: string; role: string }>()).results;
  if (before.length === members.size && before.every((m) => members.get(m.did) === m.role)) return true;
  if (!before.length && !await hasRoom(env, owner)) return false;
  const add = env.LIVE_DB.prepare('INSERT INTO live_members (owner, grp, did, role) VALUES (?, ?, ?, ?)');
  await env.LIVE_DB.batch([
    env.LIVE_DB.prepare('DELETE FROM live_members WHERE owner = ? AND grp = ?').bind(owner, group),
    ...[...members].map(([did, role]) => add.bind(owner, group, did, role)),
  ]);
  await groupObject(env, owner, group).setMembers([...members]);
  return true;
}

// An Atmosphere Group has no creator to say who's in it. It says itself, once,
// who may edit: this call is signed by the group's own account.
live.put('/api/live/:owner/:group/editors', async (c) => {
  const { LIVE_DB: db } = c.get('env');
  const { owner, group } = c.req.param();
  if (c.get('did') !== owner || !KEY.test(group) || isOwnRoom(group)) return c.json({ error: 'NotAllowed' }, 403);
  const { editors } = await c.req.json().catch(() => ({})) as { editors?: unknown };
  if (editors !== 'everyone' && editors !== 'admins') return c.json({ error: 'InvalidRequest' }, 400);
  const held = await db.prepare('SELECT COUNT(*) AS n FROM live_editors WHERE owner = ?').bind(owner).first<{ n: number }>();
  if (held!.n >= MAX_GROUPS) return c.json({ error: 'TooMany' }, 409);
  await db.prepare('INSERT OR REPLACE INTO live_editors (owner, grp, editors) VALUES (?, ?, ?)').bind(owner, group, editors).run();
  return c.json({ ok: true });
});

// Who's in it is read from the group's host, with a pass that anyone in the
// group can get for its list of members. Nothing the caller says counts, and
// the pass doesn't open the files, or the key they're edited with.
live.put('/api/live/:owner/:group/roster', async (c) => {
  const env = c.get('env');
  const { owner, group } = c.req.param();
  const { pass } = await c.req.json().catch(() => ({})) as { pass?: unknown };
  if (!DID.test(owner) || !KEY.test(group) || typeof pass !== 'string' || !pass || pass.length > 4096) return c.json({ error: 'InvalidRequest' }, 400);
  const told = await env.LIVE_DB.prepare('SELECT editors FROM live_editors WHERE owner = ? AND grp = ?').bind(owner, group).first<{ editors: string }>();
  if (!told) return c.json({ error: 'NotFound' }, 404);
  let members: Map<string, LiveRole>;
  try {
    const roster = SpaceReader.openSpace(rosterType, { authority: owner as `did:plc:${string}`, skey: ROSTER_KEY }, { delegationTokenProvider: async () => pass, fetch: outside });
    const found = membersFrom(await listAll(roster, owner, MEMBERSHIP_COLLECTION), { policy: policyFor(told.editors === 'everyone' ? 'everyone' : 'admins') });
    if (found.length > MAX_MEMBERS) {
      // Nobody, rather than whoever was in it when it was smaller.
      await keepMembers(env, owner, group, new Map([[owner, 'editor']]));
      return c.json({ error: 'TooMany' }, 409);
    }
    members = new Map([[owner, 'editor'], ...found.map(({ did, role }): [string, LiveRole] => [did, role])]);
  } catch (error) {
    console.error('live: roster not read', String(error));
    return c.json({ error: 'NotRead' }, 502);
  }
  return await keepMembers(env, owner, group, members) ? c.json({ ok: true }) : c.json({ error: 'TooMany' }, 409);
});

live.delete('/api/live/:owner/:group', async (c) => {
  const env = c.get('env');
  const { owner, group } = c.req.param();
  if (c.get('did') !== owner || !KEY.test(group)) return c.json({ error: 'NotAllowed' }, 403);
  const gone = await env.LIVE_DB.prepare('DELETE FROM live_members WHERE owner = ? AND grp = ?').bind(owner, group).run();
  if (gone.meta.changes) await groupObject(env, owner, group).forget();
  return c.json({ ok: true });
});

// --- The admin page ---
live.use(`${LIVE_ADMIN_API}/*`, async (c, next) => (c.get('did') === c.get('env').LIVE_ADMIN_DID ? next() : c.json({ error: 'NotFound' }, 404)));

live.get(LIVE_ADMIN_API, async (c) => {
  const { LIVE_DB: db } = c.get('env');
  const month = monthOf(Date.now()), each = await defaultHours(db);
  const [total, settings, requests, people] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT COALESCE(SUM(seconds), 0) AS seconds, COALESCE(SUM(messages), 0) AS messages FROM live_usage WHERE month = ?').bind(month),
    db.prepare('SELECT cap_hours FROM live_settings WHERE id = 1'),
    db.prepare(`SELECT r.did, r.hours, r.note, r.asked_at AS askedAt, COALESCE(u.seconds, 0) AS seconds, COALESCE(u.messages, 0) AS messages, COALESCE(l.hours, ?2) AS has
      FROM live_requests r LEFT JOIN live_usage u ON u.month = ?1 AND u.owner = r.did LEFT JOIN live_limits l ON l.did = r.did
      WHERE r.declined_at IS NULL ORDER BY r.asked_at LIMIT ?3`).bind(month, each, MAX_PEOPLE),
    db.prepare(`SELECT did, MAX(seconds) AS seconds, MAX(messages) AS messages, MAX(hours) AS hours FROM (
        SELECT owner AS did, seconds, messages, NULL AS hours FROM live_usage WHERE month = ?1
        UNION ALL SELECT did, 0, 0, hours FROM live_limits WHERE did <> ?3
        UNION ALL SELECT DISTINCT owner, 0, 0, NULL FROM live_usage
        UNION ALL SELECT DISTINCT owner, 0, 0, NULL FROM live_members)
      GROUP BY did ORDER BY 2 DESC, MAX(hours) IS NULL, did LIMIT ?2`).bind(month, MAX_PEOPLE, EVERYONE),
  ]);
  const { seconds, messages } = total.results[0] as { seconds: number; messages: number };
  const inTime = <T extends { seconds: number; messages: number }>({ messages: sent, ...rest }: T) => ({ ...rest, seconds: secondsOf(rest.seconds, sent) });
  return c.json({
    month, seconds, messages, maxMessages: MAX_MESSAGES, included: INCLUDED_HOURS, each,
    cap: (settings.results[0]?.cap_hours as number | undefined) ?? DEFAULT_CAP_HOURS,
    requests: (requests.results as Array<LiveOverview['requests'][number] & { messages: number }>).map(inTime),
    people: (people.results as Array<{ did: string; seconds: number; messages: number; hours: number | null }>).map(inTime)
      .map(({ hours, ...person }) => (hours === null ? person : { ...person, hours })),
  } satisfies LiveOverview);
});

// Tells someone the answer, if they're waiting for one. Goes before what ends
// the request.
const answer = (env: Ready, did: string, kind: 'hours-given' | 'hours-declined', hours: number) => [
  noticeRow(env.LIVE_DB, { did, kind, hours }, 'EXISTS (SELECT 1 FROM live_requests WHERE did = ?1 AND declined_at IS NULL)'),
  env.LIVE_DB.prepare("DELETE FROM notices WHERE did = ? AND kind = 'hours-asked' AND sender = ?").bind(env.LIVE_ADMIN_DID, did),
];

// A limit of someone's own, every month until it's changed. Null is the usual
// one again. It also answers what they asked for.
live.put(`${LIVE_ADMIN_API}/people/:did`, async (c) => {
  const env = c.get('env'), db = env.LIVE_DB;
  const did = c.req.param('did');
  const { hours } = await c.req.json().catch(() => ({})) as { hours?: unknown };
  if (!DID.test(did) || (hours !== null && !isHours(hours, 0, 10_000))) return c.json({ error: 'InvalidRequest' }, 400);
  const [usage, groups] = (await db.batch<Record<string, unknown>>([
    ...answer(env, did, 'hours-given', hours ?? await defaultHours(db)),
    hours === null
      ? db.prepare('DELETE FROM live_limits WHERE did = ?').bind(did)
      : db.prepare('INSERT OR REPLACE INTO live_limits (did, hours) VALUES (?, ?)').bind(did, hours),
    db.prepare('DELETE FROM live_requests WHERE did = ?').bind(did),
    useQuery(db, did),
    db.prepare('SELECT DISTINCT grp FROM live_members WHERE owner = ?').bind(did),
  ])).slice(-2);
  // Lowered to what they've used, anyone editing now gets a moment to save.
  const { stop } = useOf(usage);
  if (stop) await Promise.all(groups.results.map(({ grp }) => groupObject(env, did, String(grp)).end(stop)));
  return c.json({ ok: true });
});

// Everyone on the default with no more than it in what they asked for has their
// answer. `own`: whose limits of their own still count.
async function covered(env: Ready, each: number, own: string): Promise<D1PreparedStatement[]> {
  const where = `hours <= ?1 AND did NOT IN (SELECT did FROM live_limits WHERE ${own})`;
  const { results } = await env.LIVE_DB.prepare(`SELECT did FROM live_requests WHERE declined_at IS NULL AND ${where}`).bind(each).all<{ did: string }>();
  return [...results.flatMap(({ did }) => answer(env, did, 'hours-given', each)), env.LIVE_DB.prepare(`DELETE FROM live_requests WHERE ${where}`).bind(each)];
}

// The default, for everyone without a limit of their own. As with the limit for
// everyone together, whoever is past a lower one is stopped when their use is
// next counted (liveGroup.ts).
live.put(`${LIVE_ADMIN_API}/default`, async (c) => {
  const env = c.get('env'), db = env.LIVE_DB;
  const { hours } = await c.req.json().catch(() => ({})) as { hours?: unknown };
  if (!isHours(hours, 0, 10_000)) return c.json({ error: 'InvalidRequest' }, 400);
  await db.batch([
    ...await covered(env, hours, 'TRUE'),
    db.prepare('INSERT OR REPLACE INTO live_limits (did, hours) VALUES (?, ?)').bind(EVERYONE, hours),
  ]);
  return c.json({ ok: true });
});

// Everyone back to the default, but for whoever it's turned off for.
live.delete(`${LIVE_ADMIN_API}/people`, async (c) => {
  const env = c.get('env'), db = env.LIVE_DB;
  await db.batch([
    ...await covered(env, await defaultHours(db), 'hours = 0'),
    db.prepare('DELETE FROM live_limits WHERE hours > 0 AND did <> ?').bind(EVERYONE),
  ]);
  return c.json({ ok: true });
});

// Not now. They see that in Settings, and can ask again. What they wrote goes.
live.delete(`${LIVE_ADMIN_API}/requests/:did`, async (c) => {
  const env = c.get('env'), db = env.LIVE_DB;
  const did = c.req.param('did');
  const asked = await db.prepare('SELECT hours FROM live_requests WHERE did = ?').bind(did).first<{ hours: number }>();
  if (asked) await db.batch([...answer(env, did, 'hours-declined', asked.hours), db.prepare("UPDATE live_requests SET declined_at = ?, note = '' WHERE did = ?").bind(Date.now(), did)]);
  return c.json({ ok: true });
});

live.put(`${LIVE_ADMIN_API}/cap`, async (c) => {
  const { hours } = await c.req.json().catch(() => ({})) as { hours?: unknown };
  if (!isHours(hours, 0, 10_000)) return c.json({ error: 'InvalidRequest' }, 400);
  await c.get('env').LIVE_DB.prepare('INSERT INTO live_settings (id, cap_hours) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET cap_hours = excluded.cap_hours').bind(hours).run();
  return c.json({ ok: true });
});
