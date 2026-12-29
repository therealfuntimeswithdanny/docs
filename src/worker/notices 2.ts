import { Hono } from 'hono';
import { KEEP_NOTICES_MS, MAX_LISTED, MAX_SENT_A_DAY, type Notice, NOTICES_API, type NoticeKind, type Notices } from '../shared/notices.ts';
import { DID, KEY, type LiveEnv, signed } from './live.ts';
import { noticeRow } from './noticeRows.ts';

// Notifications: kept here until they're dismissed or 90 days old. Whoever
// shares something tells this server who with, signed by their own account, and
// it says only that. This server can't check that it's true, as it can't open
// what's shared: the app of whoever gets it does, before showing it.

export const notices = new Hono<{ Bindings: LiveEnv; Variables: { env: Required<LiveEnv>; did: string } }>();
notices.on(['GET', 'PUT', 'DELETE'], [NOTICES_API, `${NOTICES_API}/*`], signed);

type Row = { id: number; kind: NoticeKind; sender: string; grp: string; hours: number | null; at: number; seen_at: number | null };
const noticeOf = ({ id, kind, sender, grp, hours, at, seen_at }: Row): Notice => ({
  id, kind, at, seen: seen_at !== null, ...(sender && { from: sender }), ...(grp && { key: grp }), ...(hours !== null && { hours }),
});

notices.get(NOTICES_API, async (c) => {
  const { LIVE_DB: db } = c.get('env');
  const did = c.get('did'), since = Date.now() - KEEP_NOTICES_MS;
  const [unseen, listed, blocked] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT COUNT(*) AS n FROM notices WHERE did = ? AND at > ? AND seen_at IS NULL').bind(did, since),
    db.prepare('SELECT id, kind, sender, grp, hours, at, seen_at FROM notices WHERE did = ? AND at > ? ORDER BY at DESC, id DESC LIMIT ?').bind(did, since, MAX_LISTED),
    db.prepare('SELECT blocked FROM notice_blocks WHERE did = ? ORDER BY blocked').bind(did),
  ]);
  return c.json({
    unseen: Number(unseen.results[0].n), notices: (listed.results as Row[]).map(noticeOf), blocked: blocked.results.map((row) => String(row.blocked)),
  } satisfies Notices);
});

// Seen, up to the newest one that was shown: another could have come since.
notices.put(`${NOTICES_API}/seen`, async (c) => {
  const { upTo } = await c.req.json().catch(() => ({})) as { upTo?: unknown };
  if (typeof upTo !== 'number' || !Number.isFinite(upTo)) return c.json({ error: 'InvalidRequest' }, 400);
  await c.get('env').LIVE_DB.prepare('UPDATE notices SET seen_at = ? WHERE did = ? AND seen_at IS NULL AND at <= ?').bind(Date.now(), c.get('did'), upTo).run();
  return c.json({ ok: true });
});

// Telling someone you shared something with them. It never says whether they
// have blocked you.
notices.put(`${NOTICES_API}/sent/:key/:did`, async (c) => {
  const { LIVE_DB: db } = c.get('env');
  const sender = c.get('did');
  const { key, did } = c.req.param();
  const { kind } = await c.req.json().catch(() => ({})) as { kind?: unknown };
  if (!KEY.test(key) || !DID.test(did) || did === sender || (kind !== 'document' && kind !== 'group')) return c.json({ error: 'InvalidRequest' }, 400);
  const now = Date.now();
  const sent = await db.prepare('SELECT COUNT(*) AS n FROM notices WHERE sender = ? AND at > ?').bind(sender, now - 86_400_000).first<{ n: number }>();
  if (sent!.n >= MAX_SENT_A_DAY) return c.json({ error: 'TooMany' }, 429);
  await db.batch([
    noticeRow(db, { did, kind, sender, key }),
    db.prepare('DELETE FROM notices WHERE at < ?').bind(now - KEEP_NOTICES_MS),
  ]);
  return c.json({ ok: true });
});

// Not shared any more: with one person, or with anyone.
notices.delete(`${NOTICES_API}/sent/:key/:did?`, async (c) => {
  const { key, did } = c.req.param() as { key: string; did?: string };
  await c.get('env').LIVE_DB.prepare('DELETE FROM notices WHERE sender = ?1 AND grp = ?2 AND (?3 IS NULL OR did = ?3)').bind(c.get('did'), key, did ?? null).run();
  return c.json({ ok: true });
});

// Someone you don't want to hear from. What they sent goes too.
notices.put(`${NOTICES_API}/blocked/:did`, async (c) => {
  const { LIVE_DB: db } = c.get('env');
  const me = c.get('did'), did = c.req.param('did');
  if (!DID.test(did) || did === me) return c.json({ error: 'InvalidRequest' }, 400);
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO notice_blocks (did, blocked) VALUES (?, ?)').bind(me, did),
    db.prepare('DELETE FROM notices WHERE did = ? AND sender = ?').bind(me, did),
  ]);
  return c.json({ ok: true });
});
notices.delete(`${NOTICES_API}/blocked/:did`, async (c) => {
  await c.get('env').LIVE_DB.prepare('DELETE FROM notice_blocks WHERE did = ? AND blocked = ?').bind(c.get('did'), c.req.param('did')).run();
  return c.json({ ok: true });
});

notices.delete(`${NOTICES_API}/:id{[0-9]+}`, async (c) => {
  await c.get('env').LIVE_DB.prepare('DELETE FROM notices WHERE did = ? AND id = ?').bind(c.get('did'), Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});
