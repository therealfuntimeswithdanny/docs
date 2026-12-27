// Who may edit together, and how much. Live editing costs money, so it's only
// for groups whose creator the site's owner has approved, up to a number of
// hours a month. The editing itself is in liveGroup.ts, one object per group.
//
// Every call is signed by the caller's own account (atproto service auth, as in
// formLog.ts). Off where it isn't set up, and in preview deployments.

import { Hono } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { logAudience } from '../shared/formLog.ts';
import {
  DEFAULT_CAP_HOURS, INCLUDED_HOURS, LIVE_ADMIN_API, LIVE_METHOD, LIVE_PROTOCOL, LIVE_STATUS_PATH, LIVE_VERSION, type LiveRole, MAX_MESSAGES, monthOf,
} from '../shared/live.ts';
import { caller } from './formLog.ts';
import type { LiveGroup } from './liveGroup.ts';

export type LiveEnv = {
  LIVE?: DurableObjectNamespace<LiveGroup>;
  LIVE_DB?: D1Database;
  // The one account that can open the admin page. A secret: this file is public.
  LIVE_ADMIN_DID?: string;
};
type Ready = Required<LiveEnv>;
const ready = (env: LiveEnv): env is Ready => Boolean(env.LIVE && env.LIVE_DB && env.LIVE_ADMIN_DID);

const DID = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]{1,253})$/;
const KEY = /^[a-zA-Z0-9._~-]{1,200}$/;
const TAB = /^[A-Za-z0-9_-]{8,32}$/;
const MAX_MEMBERS = 100;

export const groupObject = (env: Ready, owner: string, group: string) => env.LIVE.getByName(`${owner}/${group}`);

const signedBy = (authorization: string | undefined) => caller(authorization, LIVE_METHOD, logAudience(config.origin));

export const live = new Hono<{ Bindings: LiveEnv; Variables: { env: Ready; did: string } }>();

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
  const { v, tab, epoch, from } = c.req.query();
  if (protocol !== LIVE_PROTOCOL || !DID.test(owner) || !KEY.test(group) || !KEY.test(file) || !TAB.test(tab || '')) return refuse(4400, 'bad request');
  if (Number(v) !== LIVE_VERSION) return refuse(4426, 'old page');
  const did = await signedBy(token && `Bearer ${token}`);
  if (!did) return refuse(4401, 'not signed in');
  const now = await c.env.LIVE_DB.prepare(`SELECT
      EXISTS (SELECT 1 FROM live_creators WHERE did = ?1) AS approved,
      CASE WHEN ?1 = ?3 THEN 'editor' ELSE (SELECT role FROM live_members WHERE owner = ?1 AND grp = ?2 AND did = ?3) END AS role,
      (SELECT COALESCE(SUM(seconds), 0) FROM live_usage WHERE month = ?4) AS seconds,
      (SELECT COALESCE(SUM(messages), 0) FROM live_usage WHERE month = ?4) AS messages,
      (SELECT cap_hours FROM live_settings WHERE id = 1) AS cap`)
    .bind(owner, group, did, monthOf(Date.now())).first<{ approved: number; role: LiveRole | null; seconds: number; messages: number; cap: number | null }>();
  if (!now?.approved || !now.role) return refuse(4403, 'not allowed');
  if (now.seconds >= (now.cap ?? DEFAULT_CAP_HOURS) * 3600 || now.messages >= MAX_MESSAGES) return refuse(4429, 'cap');
  // Only what was checked here goes on: the token stays behind.
  return groupObject(c.env, owner, group).fetch('https://live/', {
    headers: { Upgrade: 'websocket', 'X-Live': JSON.stringify({ owner, group, file, did, role: now.role, tab, epoch, from: Number(from) || 0 }) },
  });
});

live.on(['GET', 'PUT', 'DELETE'], [`${LIVE_STATUS_PATH}/*`, `${LIVE_ADMIN_API}/*`], async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!ready(c.env)) return c.json({ error: 'NotConfigured' }, 503);
  const did = await signedBy(c.req.header('Authorization'));
  if (!did) return c.json({ error: 'Unauthorized' }, 401);
  c.set('env', c.env);
  c.set('did', did);
  return next();
});

const approved = async (env: Ready, did: string) => Boolean(await env.LIVE_DB.prepare('SELECT 1 FROM live_creators WHERE did = ?').bind(did).first());

// Whether the caller's own groups have it, and whether they decide who does.
live.get(LIVE_STATUS_PATH, async (c) => c.json({
  approved: await approved(c.get('env'), c.get('did')),
  ...(c.get('did') === c.get('env').LIVE_ADMIN_DID ? { admin: true } : {}),
}));

// Who is in a group, from its creator: the group itself is private to its
// members, so this server can't look.
live.put('/api/live/:owner/:group', async (c) => {
  const env = c.get('env');
  const { owner, group } = c.req.param();
  if (c.get('did') !== owner || !KEY.test(group)) return c.json({ error: 'NotAllowed' }, 403);
  if (!await approved(env, owner)) return c.json({ error: 'NotApproved' }, 403);
  const body = await c.req.json().catch(() => undefined) as { members?: Array<{ did?: unknown; role?: unknown }> } | undefined;
  if (!Array.isArray(body?.members) || body.members.length > MAX_MEMBERS) return c.json({ error: 'InvalidRequest' }, 400);
  const members = new Map<string, LiveRole>([[owner, 'editor']]);
  for (const m of body.members) {
    if (typeof m?.did !== 'string' || !DID.test(m.did)) return c.json({ error: 'InvalidRequest' }, 400);
    if (m.did !== owner) members.set(m.did, m.role === 'editor' ? 'editor' : 'viewer');
  }
  const before = (await env.LIVE_DB.prepare('SELECT did, role FROM live_members WHERE owner = ? AND grp = ?').bind(owner, group).all<{ did: string; role: string }>()).results;
  if (before.length === members.size && before.every((m) => members.get(m.did) === m.role)) return c.json({ ok: true });
  const add = env.LIVE_DB.prepare('INSERT INTO live_members (owner, grp, did, role) VALUES (?, ?, ?, ?)');
  await env.LIVE_DB.batch([
    env.LIVE_DB.prepare('DELETE FROM live_members WHERE owner = ? AND grp = ?').bind(owner, group),
    ...[...members].map(([did, role]) => add.bind(owner, group, did, role)),
  ]);
  await groupObject(env, owner, group).setMembers([...members]);
  return c.json({ ok: true });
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
  const month = monthOf(Date.now());
  const [creators, usage, settings] = await db.batch<Record<string, never>>([
    db.prepare('SELECT did, added_at FROM live_creators ORDER BY added_at'),
    db.prepare('SELECT owner, seconds, messages FROM live_usage WHERE month = ?').bind(month),
    db.prepare('SELECT cap_hours FROM live_settings WHERE id = 1'),
  ]) as unknown as [D1Result<{ did: string; added_at: number }>, D1Result<{ owner: string; seconds: number; messages: number }>, D1Result<{ cap_hours: number }>];
  const used = new Map(usage.results.map((u) => [u.owner, u]));
  return c.json({
    month,
    cap: settings.results[0]?.cap_hours ?? DEFAULT_CAP_HOURS,
    included: INCLUDED_HOURS,
    seconds: usage.results.reduce((sum, u) => sum + u.seconds, 0),
    messages: usage.results.reduce((sum, u) => sum + u.messages, 0),
    maxMessages: MAX_MESSAGES,
    creators: creators.results.map(({ did, added_at }) => ({ did, addedAt: added_at, seconds: used.get(did)?.seconds ?? 0 })),
  });
});

live.put(`${LIVE_ADMIN_API}/creators/:did`, async (c) => {
  const did = c.req.param('did');
  if (!DID.test(did)) return c.json({ error: 'InvalidRequest' }, 400);
  await c.get('env').LIVE_DB.prepare('INSERT OR IGNORE INTO live_creators (did, added_at) VALUES (?, ?)').bind(did, Date.now()).run();
  return c.json({ ok: true });
});

live.delete(`${LIVE_ADMIN_API}/creators/:did`, async (c) => {
  const env = c.get('env');
  const did = c.req.param('did');
  await env.LIVE_DB.prepare('DELETE FROM live_creators WHERE did = ?').bind(did).run();
  // Anyone editing in their groups now gets a moment to save.
  const groups = (await env.LIVE_DB.prepare('SELECT DISTINCT grp FROM live_members WHERE owner = ?').bind(did).all<{ grp: string }>()).results;
  await Promise.all(groups.map(({ grp }) => groupObject(env, did, grp).end('withdrawn')));
  return c.json({ ok: true });
});

live.put(`${LIVE_ADMIN_API}/cap`, async (c) => {
  const { hours } = await c.req.json().catch(() => ({})) as { hours?: unknown };
  if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 0 || hours > 10_000) return c.json({ error: 'InvalidRequest' }, 400);
  await c.get('env').LIVE_DB.prepare('INSERT INTO live_settings (id, cap_hours) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET cap_hours = excluded.cap_hours').bind(hours).run();
  return c.json({ ok: true });
});
