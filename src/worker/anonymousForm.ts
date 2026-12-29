// Answering a form without signing in, for forms whose owner allows it.
//
// A form's questions can be read by any account with the link, and any account
// can add answers that only the owner, and their reviewers, can read. So this
// does both with an account of its own: it reads the form for people who have
// none, and saves what they send in the same space as everyone else's answers.
// Results, reviewers and linked sheets then need nothing special.
//
// Nothing the browser says is taken for granted. The form is read again when
// answers arrive, and whether it takes them, whether they fit its questions and
// what they score are all worked out here. Turnstile and the limits below keep
// scripts from filling a form.
//
// Off unless ANSWERS_DID, ANSWERS_PASSWORD (that account's own password: hosts
// don't let app passwords into spaces) and the two TURNSTILE_ values are all
// set (README, "Answering without signing in").

import { Client } from '@atproto/lex';
import { SpaceClient } from '@atproto/lex-space';
import { type Context, Hono } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { keptUnsaved } from '../client/forms/hidden.ts';
import { linkValuesFrom } from '../client/forms/logic.ts';
import {
  type Answer, answerError, answersFrom, isOpen, isQuestion, itemsFrom, settingsFrom, storedAnswers, takesAnonymous,
} from '../client/forms/model.ts';
import { localDate, outcomeOf, planOf, walk } from '../client/forms/walk.ts';
import * as responseSpace from '../client/lexicons/cc/coffeencode/drive/formResponseSpace.ts';
import * as formSpace from '../client/lexicons/cc/coffeencode/drive/formSpace.ts';
import { plainRecord } from '../client/plainRecord.ts';
import { ANONYMOUS_PATH, type AnonymousError, type AnonymousStatus, ANSWERS_PER_ADDRESS, ANSWERS_PER_FORM } from '../shared/anonymousForm.ts';
import { LOG_MANAGE, logAudience } from '../shared/formLog.ts';
import { caller } from './formLog.ts';

export type AnonymousFormEnv = {
  ANSWERS?: DurableObjectNamespace;
  ANSWERS_DID?: string;
  ANSWERS_PASSWORD?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  // Only for local development (.dev.vars); production uses app.config.json.
  APP_ORIGIN?: string;
  PDS_URL?: string;
};
type Ctx = Context<{ Bindings: AnonymousFormEnv }>;
type Did = `did:${string}:${string}`;
type Nsid = `${string}.${string}.${string}`;

const QUESTIONS = 'cc.coffeencode.drive.formQuestions';
const RESPONSE = 'cc.coffeencode.drive.formResponse';
const MAX_BODY = 500_000;
const DID = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]{1,253})$/;
const KEY = /^[a-zA-Z0-9._~-]{1,512}$/;
// Long enough that nobody can guess the key of someone else's response.
const RESPONSE_KEY = /^[a-zA-Z0-9_-]{22,64}$/;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const pdsUrl = (env: AnonymousFormEnv) => (env.PDS_URL || config.pds).replace(/\/$/, '');
const siteOrigin = (env: AnonymousFormEnv) => env.APP_ORIGIN || config.origin;
const hasAccount = (env: AnonymousFormEnv | undefined) => Boolean(env?.ANSWERS && env.ANSWERS_DID && env.ANSWERS_PASSWORD);
const ready = (env: AnonymousFormEnv | undefined) => hasAccount(env) && Boolean(env!.TURNSTILE_SITE_KEY && env!.TURNSTILE_SECRET_KEY);

// --- What has to be kept in one place ---
type Session = { did: string; accessJwt: string; refreshJwt: string };

// When a token runs out, or 0 if it doesn't say.
const expires = (jwt: string) => {
  try {
    const { exp } = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    return typeof exp === 'number' ? exp * 1000 : 0;
  } catch { return 0; }
};

// The account's sign-in, and the counts for the limits. One object holds both,
// so requests sent at once can't each read a count from before the others, and
// they share one sign-in: hosts only allow a few hundred of those a day.
export class AnswerDesk {
  private state: DurableObjectState;
  private env: AnonymousFormEnv;
  private signingIn: Promise<string | undefined> | undefined;
  constructor(state: DurableObjectState, env: AnonymousFormEnv) { this.state = state; this.env = env; }

  async fetch(request: Request) {
    const body = await request.json() as { address?: string; form?: string; stale?: string };
    if (new URL(request.url).pathname === '/count') return new Response(null, { status: await this.count(body.address!, body.form!) ? 204 : 429 });
    let token = await this.share(body.stale);
    // Joined someone who hadn't heard that this one is no good any more.
    if (token && token === body.stale) token = await this.share(body.stale);
    return token ? Response.json({ token }) : new Response(null, { status: 502 });
  }

  // Everyone who asks at once waits for the same answer.
  private share(stale?: string) {
    this.signingIn ??= this.token(stale).finally(() => { this.signingIn = undefined; });
    return this.signingIn;
  }

  private async count(address: string, form: string): Promise<boolean> {
    const { storage } = this.state;
    const now = Date.now();
    const [byAddress, byForm] = [`a:${Math.floor(now / HOUR)}:${address}`, `f:${Math.floor(now / DAY)}:${form}`];
    const here = (await storage.get<number>(byAddress)) ?? 0;
    const today = (await storage.get<number>(byForm)) ?? 0;
    if (here >= ANSWERS_PER_ADDRESS || today >= ANSWERS_PER_FORM) return false;
    // Counts go once their hour or day is over, whether or not anyone answers.
    await storage.setAlarm((Math.floor(now / HOUR) + 1) * HOUR);
    await storage.put({ [byAddress]: here + 1, [byForm]: today + 1 });
    return true;
  }

  async alarm() {
    const { storage } = this.state;
    const now = Date.now();
    let left = false;
    for (const [prefix, length] of [['a:', HOUR], ['f:', DAY]] as const) {
      const current = `${prefix}${Math.floor(now / length)}:`;
      const old: string[] = [];
      for (const key of (await storage.list({ prefix })).keys()) if (key.startsWith(current)) left = true; else old.push(key);
      // At most 128 at a time.
      for (let i = 0; i < old.length; i += 128) await storage.delete(old.slice(i, i + 128));
    }
    if (left) await storage.setAlarm((Math.floor(now / HOUR) + 1) * HOUR);
  }

  // `stale` is a token the host just refused.
  private async token(stale?: string): Promise<string | undefined> {
    const { storage } = this.state;
    const kept = await storage.get<Session>('session');
    const mine = kept?.did === this.env.ANSWERS_DID ? kept : undefined;
    if (mine && mine.accessJwt !== stale && expires(mine.accessJwt) > Date.now() + 60_000) return mine.accessJwt;
    // After a sign-in that failed, wait: hosts limit how many can be tried.
    if (((await storage.get<number>('retryAt')) ?? 0) > Date.now()) return undefined;
    const ask = async (method: string, init: RequestInit) => {
      const response = await fetch(`${pdsUrl(this.env)}/xrpc/com.atproto.server.${method}`, { method: 'POST', ...init });
      const session = await response.json().catch(() => ({})) as Partial<Session> & { error?: string };
      if (response.ok && session.accessJwt && session.refreshJwt && session.did === this.env.ANSWERS_DID) return session as Session;
      console.error(`anonymous answers: ${method} failed`, response.status, session.error ?? '');
      return undefined;
    };
    let next: Session | undefined;
    try {
      next = (mine && await ask('refreshSession', { headers: { Authorization: `Bearer ${mine.refreshJwt}` } }))
        || await ask('createSession', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: this.env.ANSWERS_DID, password: this.env.ANSWERS_PASSWORD }) });
    } catch (error) {
      console.error('anonymous answers: sign-in failed', String(error));
    }
    if (!next) { await storage.put('retryAt', Date.now() + 60_000); return undefined; }
    await storage.put('session', { did: next.did, accessJwt: next.accessJwt, refreshJwt: next.refreshJwt });
    return next.accessJwt;
  }
}

const desk = (env: AnonymousFormEnv, path: string, body: unknown) => env.ANSWERS!.get(env.ANSWERS!.idFromName('answers'))
  .fetch(`https://desk${path}`, { method: 'POST', body: JSON.stringify(body) });

// --- The account ---
// Requests to the account's own host, signed in.
function agentFor(env: AnonymousFormEnv) {
  let token: string | undefined;
  const signIn = async (stale?: string) => {
    const response = await desk(env, '/session', { stale });
    if (!response.ok) throw new Error('The account for anonymous answers couldn\'t sign in.');
    token = (await response.json() as { token: string }).token;
  };
  const send = (path: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(new URL(path, pdsUrl(env)), { ...init, headers });
  };
  return {
    did: env.ANSWERS_DID as Did,
    fetchHandler: async (path: string, init?: RequestInit) => {
      if (!token) await signIn();
      const response = await send(path, init);
      const refused = response.status === 401
        || (response.status === 400 && (await response.clone().json().catch(() => ({})) as { error?: string }).error === 'ExpiredToken');
      if (!refused) return response;
      await signIn(token);
      return send(path, init);
    },
  };
}

// Requests to other people's hosts, which their DID documents name.
const outside: typeof fetch = async (input, init) => {
  const request = new Request(input as RequestInfo, init as RequestInit);
  if (new URL(request.url).protocol !== 'https:') throw new TypeError('Only https addresses are asked.');
  return fetch(request);
};

function spacesOf(env: AnonymousFormEnv, owner: string, form: string) {
  const { agent } = new Client(agentFor(env) as ConstructorParameters<typeof Client>[0]);
  const at = { authority: owner as Did, skey: form };
  return {
    questions: SpaceClient.openSpace(formSpace.main, at, { agent, fetch: outside }),
    responses: SpaceClient.openSpace(responseSpace.main, at, { agent, fetch: outside }),
  };
}
type Spaces = ReturnType<typeof spacesOf>;

const errorText = (error: unknown) => {
  const { error: code, message } = (error ?? {}) as { error?: unknown; message?: unknown };
  return [code, message].filter((part) => typeof part === 'string' && part).join(': ') || String(error);
};

class Refused extends Error {
  readonly code: AnonymousError;
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502 | 503;
  constructor(code: AnonymousError, status: Refused['status']) { super(code); this.code = code; this.status = status; }
}

// The form as people see it, if its owner lets them answer without signing in.
async function readForm({ questions }: Spaces, owner: string) {
  let record: Record<string, unknown>;
  try {
    const { body } = await questions.getRecord(QUESTIONS as Nsid, 'self', { repo: owner as Did } as Parameters<typeof questions.getRecord>[2]);
    record = plainRecord((body as { value: object }).value);
  } catch (error) {
    if (/RecordNotFound|SpaceNotFound|SpaceDeleted|RepoNotFound/i.test(errorText(error))) throw new Refused('NotFound', 404);
    console.error('anonymous answers: form not read', errorText(error));
    throw new Refused('Unreachable', 502);
  }
  const items = itemsFrom(record.items);
  const settings = settingsFrom(record.settings);
  if (!takesAnonymous(settings, items)) throw new Refused('SignInRequired', 403);
  return { record, items, settings };
}

// --- What someone sent ---
// Their own date, if it can be one somewhere right now.
const dateFrom = (value: unknown, now: number) => {
  const days = [-DAY, 0, DAY].map((by) => localDate(new Date(now + by)));
  return typeof value === 'string' && days.includes(value) ? value : days[1];
};

// The response to save, or nothing if the answers don't fit the form. What was
// shown, where it led and the scores are followed again from the answers.
export function responseTo(
  { items, settings }: Pick<Awaited<ReturnType<typeof readForm>>, 'items' | 'settings'>,
  sent: { answers?: unknown; linkValues?: unknown; today?: unknown }, now = Date.now(),
): Record<string, unknown> | undefined {
  const plan = planOf({ items, settings });
  const linkValues = linkValuesFrom(sent.linkValues).filter(({ name }) => settings.linkValues?.includes(name));
  const given = answersFrom(sent.answers);
  for (const answer of given.values()) if (answer.values) answer.values = [...new Set(answer.values)];
  const at = walk(plan, (item) => given.get(item.id), dateFrom(sent.today, now), new Map(linkValues.map(({ name, value }) => [name, value])));
  // An ending that turns people away saves nothing.
  if (keptUnsaved(settings, at.ending)) return undefined;
  const shown = new Set(at.seen);
  const answers = new Map<string, Answer>();
  for (const item of items) {
    if (!isQuestion(item) || !shown.has(item.id)) continue;
    const answer = given.get(item.id);
    if (answerError({ ...item, required: at.required.has(item.id) || undefined }, answer)) return undefined;
    if (answer) answers.set(item.id, answer);
  }
  const reacts = plan.branches || plan.scores.some(({ parts }) => parts.length > 0);
  const time = new Date(now).toISOString();
  return {
    $type: RESPONSE, createdAt: time, updatedAt: time, answers: storedAnswers(items, answers),
    ...(reacts ? { outcome: outcomeOf(plan, at) } : {}), ...(linkValues.length ? { linkValues } : {}),
  };
}

// Where a request comes from, scrambled with a key only this server has, so
// what's counted can't be turned back into an address. One home or phone has a
// whole /64 of IPv6 addresses.
export async function scrambled(address: string, secret: string): Promise<string> {
  let place = address;
  if (address.includes(':')) {
    const [head, tail] = address.split('::');
    const start = head ? head.split(':') : [];
    const end = tail ? tail.split(':') : [];
    const all = tail === undefined ? start : [...start, ...Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end];
    place = all.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
  }
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(place)))].slice(0, 16).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function passes(env: AnonymousFormEnv, token: unknown, address: string): Promise<boolean> {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, ...(address ? { remoteip: address } : {}) }),
  }).catch(() => undefined);
  const result = await response?.json().catch(() => undefined) as { success?: unknown } | undefined;
  return result?.success === true;
}

// --- The routes ---
export const anonymousForm = new Hono<{ Bindings: AnonymousFormEnv }>();

anonymousForm.onError((error, c) => {
  c.header('Cache-Control', 'no-store');
  if (error instanceof Refused) return c.json({ error: error.code }, error.status);
  console.error('anonymous answers:', errorText(error));
  return c.json({ error: 'Unreachable' satisfies AnonymousError }, 502);
});

anonymousForm.use(`${ANONYMOUS_PATH}/*`, async (c, next) => {
  c.header('Cache-Control', 'no-store');
  return next();
});

// The account is named even when answers aren't being taken just now, so the
// ones already sent can still be told apart.
anonymousForm.get(ANONYMOUS_PATH, (c) => c.json({
  available: ready(c.env), ...(c.env?.ANSWERS_DID ? { account: c.env.ANSWERS_DID } : {}),
} satisfies AnonymousStatus, 200, { 'Cache-Control': 'no-store' }));

const asked = (c: Ctx, enough = ready) => {
  if (!enough(c.env)) throw new Refused('NotConfigured', 503);
  const { owner, form } = c.req.param() as { owner: string; form: string };
  if (!DID.test(owner) || !KEY.test(form)) throw new Refused('InvalidRequest', 400);
  return { owner, form, spaces: spacesOf(c.env, owner, form) };
};

anonymousForm.get(`${ANONYMOUS_PATH}/:owner/:form`, async (c) => {
  const { owner, spaces } = asked(c);
  const { record } = await readForm(spaces, owner);
  return c.json({ siteKey: c.env.TURNSTILE_SITE_KEY, form: record });
});

// A picture in the form. As plain bytes: an SVG opened from this address must
// never run as a page of this site. The page knows what kind it is.
anonymousForm.get(`${ANONYMOUS_PATH}/:owner/:form/image/:cid`, async (c) => {
  const { owner, spaces } = asked(c);
  const { cid } = c.req.param();
  const { record } = await readForm(spaces, owner);
  if (!/^[a-z0-9]{20,100}$/.test(cid) || !JSON.stringify(record).includes(`{"$link":"${cid}"}`)) throw new Refused('NotFound', 404);
  const { questions } = spaces;
  const { body } = await questions.getBlob({ repo: owner as Did, cid } as Parameters<typeof questions.getBlob>[0]).catch(() => { throw new Refused('NotFound', 404); });
  return new Response(body as BodyInit, { headers: {
    'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=300',
  } });
});

anonymousForm.post(`${ANONYMOUS_PATH}/:owner/:form`, async (c) => {
  const { owner, form, spaces } = asked(c);
  if (c.req.header('Origin') !== siteOrigin(c.env)) throw new Refused('InvalidRequest', 403);
  if (Number(c.req.header('Content-Length') || 0) > MAX_BODY) throw new Refused('TooLarge', 413);
  const text = await c.req.text();
  if (text.length > MAX_BODY) throw new Refused('TooLarge', 413);
  let sent: Record<string, unknown> | undefined;
  try { sent = JSON.parse(text) as Record<string, unknown>; } catch { /* not JSON */ }
  if (!sent || typeof sent !== 'object' || typeof sent.key !== 'string' || !RESPONSE_KEY.test(sent.key)) throw new Refused('InvalidRequest', 400);
  const address = c.req.header('CF-Connecting-IP') || '';
  if (!await passes(c.env, sent.token, address)) throw new Refused('CheckFailed', 403);
  const found = await readForm(spaces, owner);
  if (!isOpen(found.settings)) throw new Refused('Closed', 409);
  const response = responseTo(found, sent);
  if (!response) throw new Refused('Changed', 409);
  const counted = await desk(c.env, '/count', { address: await scrambled(address, c.env.TURNSTILE_SECRET_KEY!), form: `${owner}/${form}` });
  if (!counted.ok) throw new Refused('TooMany', 429);
  const { responses } = spaces;
  try {
    await responses.createRecord(response as Parameters<typeof responses.createRecord>[0], sent.key);
  } catch (error) {
    const reason = errorText(error);
    // Sent before, and only the answer to that was lost.
    if (/RecordAlreadyExists|already exists/i.test(reason)) return c.json({ ok: true });
    console.error('anonymous answers: not saved', reason);
    if (/RateLimit/i.test(reason)) throw new Refused('TooMany', 429);
    throw new Refused('NotSaved', 502);
  }
  return c.json({ ok: true });
});

// Its owner is deleting the form. The token is the one for the other copies
// this server keeps, so nobody has to sign in again to approve another.
anonymousForm.delete(`${ANONYMOUS_PATH}/:owner/:form`, async (c) => {
  // Even when new answers aren't being taken.
  const { owner, spaces } = asked(c, hasAccount);
  if (await caller(c.req.header('Authorization'), LOG_MANAGE, logAudience(config.origin)) !== owner) throw new Refused('Unauthorized', 401);
  try {
    await spaces.responses.clearRecords();
  } catch (error) {
    // Nobody answered it this way.
    if (!/RepoNotFound|SpaceNotFound/i.test(errorText(error))) {
      console.error('anonymous answers: not deleted', errorText(error));
      throw new Refused('NotSaved', 502);
    }
  }
  return c.json({ ok: true });
});
