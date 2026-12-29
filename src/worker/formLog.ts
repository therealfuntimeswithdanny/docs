// An append-only log of responses to forms that hide their scores, so a form's
// owner can tell when someone changed their answers after the form closed: the
// response itself is in the respondent's own account, where they can edit it.
//
// Each entry is the response as sent, its CID (worked out here, never taken
// from the sender) and the time it arrived. A sender proves who they are with a
// token their account's host signs; only a form's owner can read or erase its
// entries. Off where there's no database (preview deployments).

import { verifySignature } from '@atproto/crypto';
import { cidForLex } from '@atproto/lex-cbor';
import { lexParse, lexStringify } from '@atproto/lex-json';
import { Hono } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { LOG_MANAGE, LOG_PAGE, LOG_PAGE_BYTES, LOG_SEND, LOG_SERVICE, logAudience } from '../shared/formLog.ts';
import { domainsService } from './domains.ts';

export type FormLogEnv = { FORM_LOG?: D1Database };

const RESPONSE_TYPE = 'cc.coffeencode.drive.formResponse';
// As much as a host takes in one record, so any response fits.
const MAX_BODY = 1_100_000;
const MAX_PER_RESPONSE_FORM = 100;
const MAX_PER_DAY = 1000;
// The database is shared with the rest of the site, and anyone can send here.
const MAX_BYTES_PER_DAY = 20_000_000;
export const DID = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]{1,253})$/;
const KEY = /^[a-zA-Z0-9._~-]{1,512}$/;

const decode = (part: string) => Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (part: string) => JSON.parse(new TextDecoder().decode(decode(part))) as Record<string, unknown>;

// The account's signing key, from its DID document.
async function signingKey(did: string): Promise<string | undefined> {
  const url = did.startsWith('did:plc:') ? `https://plc.directory/${did}` : `https://${did.slice('did:web:'.length)}/.well-known/did.json`;
  const res = await fetch(url);
  if (!res.ok) return undefined;
  const doc = await res.json() as { id?: string; verificationMethod?: Array<{ id?: string; type?: string; publicKeyMultibase?: string }> };
  if (doc.id !== did) return undefined;
  const method = doc.verificationMethod?.find((m) => m.id === '#atproto' || m.id === `${did}#atproto`);
  return method?.type === 'Multikey' && method.publicKeyMultibase ? `did:key:${method.publicKeyMultibase}` : undefined;
}

// Who the request is from: its account's DID, if the token is one that account
// signed, for this service and this method, and hasn't run out.
export async function caller(authorization: string | undefined, method: string, audience: string, now = Date.now()): Promise<string | undefined> {
  const token = authorization?.match(/^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/);
  if (!token) return undefined;
  try {
    const header = json(token[1]);
    const claims = json(token[2]);
    const { iss, aud, lxm, exp } = claims;
    if (typeof iss !== 'string' || !DID.test(iss) || aud !== audience || lxm !== method) return undefined;
    if (typeof exp !== 'number' || exp * 1000 < now || exp * 1000 > now + 3_600_000) return undefined;
    if (header.alg !== 'ES256K' && header.alg !== 'ES256') return undefined;
    const key = await signingKey(iss);
    if (!key) return undefined;
    const signed = new TextEncoder().encode(`${token[1]}.${token[2]}`);
    return await verifySignature(key, signed, decode(token[3]), { jwtAlg: header.alg }) ? iss : undefined;
  } catch {
    return undefined;
  }
}

export const formLog = new Hono<{ Bindings: FormLogEnv & { APP_ORIGIN?: string } }>();

formLog.use('/api/form-log/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!c.env.FORM_LOG) return c.json({ error: 'NotConfigured' }, 503);
  if (!DID.test(c.req.path.split('/')[3] ? decodeURIComponent(c.req.path.split('/')[3]) : '')) return c.json({ error: 'InvalidRequest' }, 400);
  return next();
});

formLog.post('/api/form-log/:owner/:form', async (c) => {
  const { owner, form } = c.req.param();
  const respondent = await caller(c.req.header('Authorization'), LOG_SEND, logAudience(config.origin));
  if (!respondent) return c.json({ error: 'Unauthorized' }, 401);
  if (!KEY.test(form)) return c.json({ error: 'InvalidRequest' }, 400);
  if (Number(c.req.header('Content-Length') || 0) > MAX_BODY) return c.json({ error: 'TooLarge' }, 413);
  const text = await c.req.text();
  if (text.length > MAX_BODY) return c.json({ error: 'TooLarge' }, 413);
  let response: string;
  let record: string;
  let cid: string;
  try {
    const body = lexParse(text) as { response?: unknown; record?: { $type?: unknown } };
    if (typeof body.response !== 'string' || !KEY.test(body.response) || body.record?.$type !== RESPONSE_TYPE) throw new Error('Not a response');
    response = body.response;
    record = lexStringify(body.record as Parameters<typeof lexStringify>[0]);
    cid = String(await cidForLex(body.record as Parameters<typeof cidForLex>[0]));
  } catch {
    return c.json({ error: 'InvalidRequest' }, 400);
  }
  const db = c.env.FORM_LOG!;
  const now = Date.now();
  const last = await db.prepare('SELECT cid FROM form_log WHERE owner = ? AND form = ? AND respondent = ? AND response = ? ORDER BY id DESC LIMIT 1')
    .bind(owner, form, respondent, response).first<{ cid: string }>();
  // Sent again unchanged: the first time it arrived is the one that counts.
  if (last?.cid === cid) return c.json({ cid });
  const here = await db.prepare('SELECT COUNT(*) AS n FROM form_log WHERE owner = ? AND form = ? AND respondent = ?').bind(owner, form, respondent).first<{ n: number }>();
  const today = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(record)), 0) AS size FROM form_log WHERE respondent = ? AND at > ?').bind(respondent, now - 86_400_000).first<{ n: number; size: number }>();
  if ((here?.n ?? 0) >= MAX_PER_RESPONSE_FORM || (today?.n ?? 0) >= MAX_PER_DAY || (today?.size ?? 0) + record.length > MAX_BYTES_PER_DAY) return c.json({ error: 'TooMany' }, 429);
  await db.prepare('INSERT INTO form_log (owner, form, respondent, response, cid, record, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(owner, form, respondent, response, cid, record, now).run();
  return c.json({ cid });
});

const asOwner = async (authorization: string | undefined, owner: string) =>
  await caller(authorization, LOG_MANAGE, logAudience(config.origin)) === owner;

formLog.get('/api/form-log/:owner/:form', async (c) => {
  const { owner, form } = c.req.param();
  if (!await asOwner(c.req.header('Authorization'), owner)) return c.json({ error: 'Unauthorized' }, 401);
  const after = Number(c.req.query('after')) || 0;
  // One more than fits is asked about, to say whether there are more. There's
  // always at least one, however large.
  const { results } = await c.env.FORM_LOG!.prepare(`SELECT id, respondent, response, cid, at, CASE WHEN fits THEN record END AS record, fits FROM (
      SELECT *, ROW_NUMBER() OVER (ORDER BY id) = 1 OR (ROW_NUMBER() OVER (ORDER BY id) <= ? AND SUM(LENGTH(record)) OVER (ORDER BY id) <= ?) AS fits
      FROM (SELECT * FROM form_log WHERE owner = ? AND form = ? AND id > ? ORDER BY id LIMIT ?)
    ) ORDER BY id`)
    .bind(LOG_PAGE, LOG_PAGE_BYTES, owner, form, after, LOG_PAGE + 1).all<{ record: string; fits: number }>();
  // The records stay as Lex JSON, for the app to read back with its blobs.
  return c.json({ entries: results.filter(({ fits }) => fits).map(({ fits: _fits, ...entry }) => entry), more: results.some(({ fits }) => !fits) });
});

formLog.delete('/api/form-log/:owner/:form', async (c) => {
  const { owner, form } = c.req.param();
  if (!await asOwner(c.req.header('Authorization'), owner)) return c.json({ error: 'Unauthorized' }, 401);
  await c.env.FORM_LOG!.prepare('DELETE FROM form_log WHERE owner = ? AND form = ?').bind(owner, form).run();
  return c.json({ ok: true });
});

// Names this service in the tokens it's sent.
formLog.get('/.well-known/did.json', (c) => c.json({
  '@context': ['https://www.w3.org/ns/did/v1'],
  id: `did:web:${new URL(config.origin).host}`,
  service: [{ id: `#${LOG_SERVICE}`, type: 'AtDocsForms', serviceEndpoint: config.origin }, domainsService],
}));
