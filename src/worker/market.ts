import { Hono } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { logAudience } from '../shared/formLog.ts';
import { LIVE_METHOD } from '../shared/live.ts';
import { isDid, isSort, MARKET_API, MARKET_PAGE, type MarketHidden, type MarketList, type MarketSort, type MarketTemplate, parseMarketUri, parseTemplate } from '../shared/market.ts';
import { TEMPLATE_KINDS, type TemplateKind } from '../shared/templates.ts';
import { caller } from './formLog.ts';
import { refresh } from './marketIndex.ts';

// The template marketplace: lists the public templates on people's accounts,
// from the index in marketIndex.ts, with how many like and have used each.
// Reading needs no sign-in, and works from other sites. Off (503) without the
// database, as in preview deployments.

export type MarketEnv = {
  MARKET?: D1Database;
  // Who can hide templates: the account that runs the site (see live.ts).
  LIVE_ADMIN_DID?: string;
};

type Row = Omit<MarketTemplate, 'tags' | 'createdAt' | 'updatedAt'> & { tags: string; created_at: number; updated_at: number };
const view = ({ uri, kind, did, rkey, title, description, category, tags, created_at, updated_at, likes, uses }: Row): MarketTemplate => ({
  uri, kind, did, rkey, title, description, category, tags: JSON.parse(tags) as string[], createdAt: created_at, updatedAt: updated_at, likes, uses,
});

const HIDDEN = 'EXISTS (SELECT 1 FROM market_hidden h WHERE h.target IN (t.uri, t.did))';
const SHOWN = `t.listed = 1 AND t.gone = 0 AND t.away = 0 AND NOT ${HIDDEN}`;
// Popular fades with age, so new ones get a turn.
const ORDER: Record<MarketSort, string> = {
  popular: '(t.likes * 3 + t.uses + 1.0) / (MAX(0, ?1 - t.created_at) / 86400000.0 + 14) DESC',
  new: 't.created_at DESC', liked: 't.likes DESC, t.uses DESC', used: 't.uses DESC, t.likes DESC',
};
const MAX_WORDS = 8;
const TAGS_SHOWN = 12;

export const market = new Hono<{ Bindings: MarketEnv; Variables: { db: D1Database; did: string } }>();

market.use(`${MARKET_API}/*`, async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!c.env.MARKET) return c.json({ error: 'NotConfigured' }, 503);
  c.set('db', c.env.MARKET);
  if (c.req.method === 'GET') c.header('Access-Control-Allow-Origin', '*');
  return next();
});

market.get(`${MARKET_API}/templates`, async (c) => {
  const db = c.get('db');
  const { q = '', kind, category, tag, by, sort, offset } = c.req.query();
  // ?1 is the time; the rest are added in order.
  const values: unknown[] = [Date.now()], where = [SHOWN];
  const add = (sql: string, value: unknown) => { values.push(value); where.push(sql.replace('?', `?${values.length}`)); };
  if (kind && Object.hasOwn(TEMPLATE_KINDS, kind)) add('t.kind = ?', kind as TemplateKind);
  if (category) add('t.category = ?', category);
  if (tag) add('EXISTS (SELECT 1 FROM json_each(t.tags) WHERE value = ?)', tag.toLowerCase());
  if (by) add('t.did = ?', by);
  for (const word of q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS)) add('instr(t.search, ?) > 0', word);
  const from = Math.max(0, Math.floor(Number(offset)) || 0);
  // `?1` is always used, or there would be a value too many.
  const list = db.prepare(`SELECT t.* FROM market_templates t WHERE ?1 > 0 AND ${where.join(' AND ')} ORDER BY ${ORDER[isSort(sort) ? sort : 'popular']}, t.uri LIMIT ${MARKET_PAGE + 1} OFFSET ${from}`).bind(...values);
  const tags = db.prepare(`SELECT j.value AS tag FROM market_templates t, json_each(t.tags) j WHERE ${SHOWN} GROUP BY j.value ORDER BY COUNT(*) DESC, j.value LIMIT ${TAGS_SHOWN}`);
  const [found, popular] = await db.batch<Record<string, unknown>>(from ? [list] : [list, tags]);
  const rows = found.results as unknown as Row[];
  return c.json({
    templates: rows.slice(0, MARKET_PAGE).map(view), more: rows.length > MARKET_PAGE, ...(popular ? { tags: popular.results.map((row) => String(row.tag)) } : {}),
  } satisfies MarketList);
});

// One template's numbers, for its own page: also if it isn't listed.
market.get(`${MARKET_API}/template`, async (c) => {
  const row = await c.get('db').prepare('SELECT * FROM market_templates WHERE uri = ? AND gone = 0').bind(c.req.query('uri') ?? '').first<Row>();
  return row ? c.json(view(row)) : c.json({ error: 'NotFound' }, 404);
});

const bodyOf = async (request: { json: () => Promise<unknown> }) => (await request.json().catch(() => null) ?? {}) as Record<string, unknown>;

// Our own pages say when they've changed a record, so it shows at once.
market.post(`${MARKET_API}/refresh`, async (c) => {
  const { uri } = await bodyOf(c.req);
  if (!parseMarketUri(uri)) return c.json({ error: 'InvalidRequest' }, 400);
  return await refresh(c.get('db'), uri as string) ? c.json({ ok: true }) : c.json({ error: 'Unreachable' }, 502);
});

// --- From here on, signed by the caller's own account ---
market.on(['PUT', 'DELETE', 'GET'], [`${MARKET_API}/uses`, `${MARKET_API}/hidden`], async (c, next) => {
  const did = await caller(c.req.header('Authorization'), LIVE_METHOD, logAudience(config.origin));
  if (!did) return c.json({ error: 'Unauthorized' }, 401);
  c.set('did', did);
  return next();
});

// Someone made a file from a template, or saved it to their own. Nobody is told
// who, and it isn't kept: only a hash, so that each account counts once.
market.put(`${MARKET_API}/uses`, async (c) => {
  const db = c.get('db'), did = c.get('did');
  const template = parseTemplate((await bodyOf(c.req)).uri);
  if (!template) return c.json({ error: 'InvalidRequest' }, 400);
  if (template.did === did) return c.json({ ok: true });
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${did} ${template.uri}`)));
  const who = [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO market_uses (uri, who) SELECT uri, ?2 FROM market_templates WHERE uri = ?1 AND gone = 0').bind(template.uri, who),
    db.prepare('UPDATE market_templates SET uses = (SELECT COUNT(*) FROM market_uses WHERE uri = ?1) WHERE uri = ?1').bind(template.uri),
  ]);
  return c.json({ ok: true });
});

// --- Hiding templates ---
// Only the marketplace leaves them out: the record is its author's, and its
// link keeps working.
market.use(`${MARKET_API}/hidden`, async (c, next) => (c.env.LIVE_ADMIN_DID && c.get('did') === c.env.LIVE_ADMIN_DID ? next() : c.json({ error: 'NotFound' }, 404)));

market.get(`${MARKET_API}/hidden`, async (c) => {
  const db = c.get('db');
  const [templates, authors] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT t.* FROM market_templates t JOIN market_hidden h ON h.target = t.uri WHERE t.gone = 0 ORDER BY h.at DESC'),
    db.prepare("SELECT target FROM market_hidden WHERE target LIKE 'did:%' ORDER BY at DESC"),
  ]);
  return c.json({ templates: (templates.results as unknown as Row[]).map(view), authors: authors.results.map((row) => String(row.target)) } satisfies MarketHidden);
});
market.on(['PUT', 'DELETE'], `${MARKET_API}/hidden`, async (c) => {
  const { target } = await bodyOf(c.req);
  const named = isDid(target) ? target : parseTemplate(target)?.uri;
  if (!named) return c.json({ error: 'InvalidRequest' }, 400);
  await (c.req.method === 'PUT'
    ? c.get('db').prepare('INSERT OR IGNORE INTO market_hidden (target, at) VALUES (?, ?)').bind(named, Date.now())
    : c.get('db').prepare('DELETE FROM market_hidden WHERE target = ?').bind(named)).run();
  return c.json({ ok: true });
});
