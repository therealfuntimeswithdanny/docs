// Emails someone a copy of the response they just sent to a form, from
// forms-response-copy@. Nothing is stored: the answers pass through to
// Cloudflare's email service.
//
// The address is the account's own. The server asks the account's host for it,
// with a proof the browser made for that one question, so a page can't have it
// sent anywhere else. A host we don't know could still say anything, so
// accounts on those share a smaller limit.
//
// The server can't read the response (it's in the sender's private space): what
// it says comes from the browser. So the email is plain text in a fixed layout
// with a link this server builds, and there are daily limits.
// Off where there's no email binding (preview deployments).

import { Hono, type Context } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import {
  COPIES_FROM_ELSEWHERE, COPIES_PER_ADDRESS, COPIES_PER_DAY, COPIES_PER_SENDER, COPY_FROM, COPY_PATH, COPY_SEND, type CopyBody, type CopyError, type CopyRequest,
} from '../shared/formCopy.ts';
import { logAudience } from '../shared/formLog.ts';
import { resolvePds } from '../shared/share.ts';
import { caller } from './formLog.ts';

export type FormCopyEnv = { EMAIL?: SendEmail; MAIL_LIMIT?: DurableObjectNamespace };

const MAX_BODY = 500_000;
// The longest answer a form takes (MAX_ANSWER_LENGTH in the client).
const MAX_ANSWER = 20_000;
const DID = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]{1,253})$/;
const KEY = /^[a-zA-Z0-9._~-]{1,512}$/;
// One plain address: nothing that could add a second one, or a header.
const ADDRESS = /^[^\s@<>(),;:"\\[\]]{1,64}@[a-zA-Z0-9-]{1,63}(\.[a-zA-Z0-9-]{1,63})+$/;

// name+anything@ reaches the same person as name@, so they count as one.
export const inbox = (address: string) => address.toLowerCase().replace(/\+[^@]*@/, '@');

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value : '')
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029‪-‮⁦-⁩]/g, '')
  .slice(0, max)
  .trim();
// Said when text doesn't fit, so a copy never passes for whole when it isn't.
const whole = (value: unknown, max: number) => {
  const all = clean(value, Infinity);
  return all.length > max ? `${all.slice(0, max)}… (cut short)` : all;
};
const line = (value: unknown, max: number) => clean(value, max).replace(/\s+/g, ' ');
const list = (value: unknown, max: number) => (Array.isArray(value) ? value.slice(0, max) : []) as Array<Record<string, unknown> | null>;
// Indented, so an answer can't pass itself off as part of the email.
const indent = (value: string) => value.split('\n').map((part) => `    ${part}`).join('\n');

export function copyRequest(body: unknown, address: unknown): CopyRequest | undefined {
  const raw = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const to = typeof address === 'string' && address.length <= 254 && ADDRESS.test(address) ? address : '';
  if (!to) return undefined;
  return {
    to,
    title: line(raw.title, 200) || 'Untitled form',
    heading: line(raw.heading, 200),
    message: clean(raw.message, 5000),
    scores: list(raw.scores, 20).map((score) => ({ name: line(score?.name, 100), text: line(score?.text, 100) })),
    answers: list(raw.answers, 300).map((item) => ({ question: line(item?.question, 500), answer: whole(item?.answer, MAX_ANSWER) })),
  };
}

export function copyEmail(copy: CopyRequest, link: string, sender: string) {
  const parts = [
    `Your response to “${copy.title}”`,
    [copy.heading, copy.message].filter(Boolean).join('\n'),
    copy.scores.map(({ name, text }) => `${name}: ${text}`).join('\n'),
    copy.answers.map(({ question, answer }) => `${question}\n${indent(answer || 'No answer')}`).join('\n\n'),
    `The form: ${link}`,
    `Sent by AT Forms because someone signed in as ${sender} asked for a copy. If that wasn't you, you can ignore this email.`,
  ];
  return {
    to: copy.to,
    from: { email: COPY_FROM, name: 'AT Forms' },
    subject: `Your response to “${copy.title}”`,
    text: parts.filter(Boolean).join('\n\n'),
  };
}

const hash = async (value: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
  .map((byte) => byte.toString(16).padStart(2, '0')).join('');

// The day's counts, all in one object so that requests sent at once can't each
// read the count from before the others.
export class MailLimit {
  private state: DurableObjectState;
  constructor(state: DurableObjectState) { this.state = state; }

  async fetch(request: Request) {
    const { sender, address, elsewhere } = await request.json() as { sender: string; address: string; elsewhere?: boolean };
    const { storage } = this.state;
    const today = new Date().toISOString().slice(0, 10);
    if (await storage.get('day') !== today) {
      await storage.deleteAll();
      await storage.put('day', today);
    }
    const bySender = (await storage.get<number>(`s:${sender}`)) ?? 0;
    const byAddress = (await storage.get<number>(`a:${address}`)) ?? 0;
    const all = (await storage.get<number>('all')) ?? 0;
    const others = (await storage.get<number>('elsewhere')) ?? 0;
    if (elsewhere && others >= COPIES_FROM_ELSEWHERE) return new Response(null, { status: 429 });
    if (bySender >= COPIES_PER_SENDER || byAddress >= COPIES_PER_ADDRESS || all >= COPIES_PER_DAY) return new Response(null, { status: 429 });
    // Gone when the day is over, whether or not anyone asks again.
    await storage.setAlarm(Date.parse(`${today}T00:00:00Z`) + 86_400_000);
    await storage.put({ [`s:${sender}`]: bySender + 1, [`a:${address}`]: byAddress + 1, all: all + 1, ...(elsewhere ? { elsewhere: others + 1 } : {}) });
    return new Response(null, { status: 204 });
  }

  async alarm() {
    await this.state.storage.deleteAll();
  }
}

// Bluesky's hosts and ours.
export const knownHost = (pds: string) => /\.host\.bsky\.network$/.test(new URL(pds).hostname) || new URL(pds).origin === new URL(config.pds).origin;

type Asked = { email: unknown } | { again: Response } | undefined;
// The account's address, from its host. `again`: the host wants another proof,
// and the browser is told so in the host's own words.
async function emailOf(sender: string, pds: string, proof: CopyBody['proof'] | undefined): Promise<Asked> {
  const [authorization, dpop] = [proof?.authorization, proof?.dpop];
  if (typeof authorization !== 'string' || !/^DPoP [\x21-\x7e]{1,10000}$/.test(authorization) || typeof dpop !== 'string' || !/^[\w.-]{1,5000}$/.test(dpop)) return undefined;
  const response = await fetch(`${pds}/xrpc/com.atproto.server.getSession`, { headers: { Authorization: authorization, DPoP: dpop }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (response.status === 401) {
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    for (const name of ['WWW-Authenticate', 'DPoP-Nonce']) { const value = response.headers.get(name); if (value) headers.set(name, value); }
    return { again: new Response(null, { status: 401, headers }) };
  }
  const session = await response.json().catch(() => null) as { did?: unknown; email?: unknown } | null;
  return response.ok && session?.did === sender ? { email: session.email } : undefined;
}

export const formCopy = new Hono<{ Bindings: FormCopyEnv }>();

const ready = (c: Context<{ Bindings: FormCopyEnv }>) => Boolean(c.env.EMAIL && c.env.MAIL_LIMIT);

formCopy.use(`${COPY_PATH}/*`, async (c, next) => {
  c.header('Cache-Control', 'no-store');
  return next();
});

formCopy.get(COPY_PATH, (c) => c.json({ available: ready(c) }, 200, { 'Cache-Control': 'no-store' }));

formCopy.post(`${COPY_PATH}/:owner/:form`, async (c) => {
  if (!ready(c)) return c.json({ error: 'NotConfigured' }, 503);
  const { owner, form } = c.req.param();
  const sender = await caller(c.req.header('Authorization'), COPY_SEND, logAudience(config.origin));
  if (!sender) return c.json({ error: 'Unauthorized' }, 401);
  if (!DID.test(owner) || !KEY.test(form)) return c.json({ error: 'InvalidRequest' }, 400);
  if (Number(c.req.header('Content-Length') || 0) > MAX_BODY) return c.json({ error: 'TooLarge' }, 413);
  const text = await c.req.text();
  if (text.length > MAX_BODY) return c.json({ error: 'TooLarge' }, 413);
  let body: Partial<CopyBody> | null = null;
  try { body = JSON.parse(text) as Partial<CopyBody> | null; } catch { /* not JSON */ }
  if (!body || typeof body !== 'object') return c.json({ error: 'InvalidRequest' }, 400);
  const pds = await resolvePds(sender).catch(() => undefined);
  const asked = pds ? await emailOf(sender, pds, body.proof).catch(() => undefined) : undefined;
  if (!pds || !asked) return c.json({ error: 'HostFailed' satisfies CopyError }, 502);
  if ('again' in asked) return asked.again;
  const copy = copyRequest(body, asked.email);
  if (!copy) return c.json({ error: 'NoEmail' satisfies CopyError }, 422);
  const limit = c.env.MAIL_LIMIT!.get(c.env.MAIL_LIMIT!.idFromName('copies'));
  const allowed = await limit.fetch('https://limit/', { method: 'POST', body: JSON.stringify({ sender, address: await hash(inbox(copy.to)), elsewhere: !knownHost(pds) }) });
  if (!allowed.ok) return c.json({ error: 'TooMany' satisfies CopyError }, 429);
  try {
    await c.env.EMAIL!.send(copyEmail(copy, `${config.origin}/app/forms/${owner}/${form}`, sender));
  } catch (error) {
    // The code only: the message can name the address.
    console.error('form copy not sent', (error as { code?: string }).code);
    return c.json({ error: 'NotSent' satisfies CopyError }, 502);
  }
  return c.json({ ok: true });
});
