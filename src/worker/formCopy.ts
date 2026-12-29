// Emails someone a copy of the response they just sent to a form, from
// forms-response-copy@. No answers are stored: they pass through to
// Cloudflare's email service.
//
// The server can't read the response (it's in the sender's private space) or
// that the address is theirs: both come from the browser, and so could be
// anything. So an address gets nothing but a code, in words of our own, until
// whoever asked has typed it: nobody can write to someone else from here. The
// sender is known by a token their account's host signs, and the email is plain
// text in a fixed layout with a link this server builds.
// Off where there's no email binding or database (preview deployments), and
// until the tables for codes are there (migrations/0007_copy_addresses.sql).

import { Hono, type Context } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import {
  CODE_DIGITS, CODE_MINUTES, CODE_TRIES, CODES_PER_DAY, COPIES_PER_ADDRESS, COPIES_PER_DAY, COPIES_PER_SENDER, COPY_FROM, COPY_PATH, COPY_SEND, type CopyError, type CopyRequest,
} from '../shared/formCopy.ts';
import { logAudience } from '../shared/formLog.ts';
import { caller } from './formLog.ts';

export type FormCopyEnv = { EMAIL?: SendEmail; MAIL_LIMIT?: DurableObjectNamespace; FORM_LOG?: D1Database };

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

export function copyRequest(body: unknown): CopyRequest | undefined {
  const raw = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const to = typeof raw.to === 'string' && raw.to.length <= 254 && ADDRESS.test(raw.to) ? raw.to : '';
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

// The only thing an address that hasn't been confirmed is sent. Nothing in it
// comes from the sender but their account's ID.
export const codeEmail = (to: string, code: string, sender: string) => ({
  to,
  from: { email: COPY_FROM, name: 'AT Forms' },
  subject: 'Your AT Forms code',
  text: [
    `Your code is ${code}`,
    `Type it on the form's page to get a copy of your response at this address. It works for ${CODE_MINUTES} minutes.`,
    `Sent by AT Forms because someone signed in as ${sender} gave this address. If that wasn't you, ignore this email: without the code, nothing more is sent.`,
  ].join('\n\n'),
});
const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0');

const hash = async (value: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
  .map((byte) => byte.toString(16).padStart(2, '0')).join('');

// The day's counts, all in one object so that requests sent at once can't each
// read the count from before the others.
export class MailLimit {
  private state: DurableObjectState;
  constructor(state: DurableObjectState) { this.state = state; }

  async fetch(request: Request) {
    const { sender, address, code } = await request.json() as { sender: string; address: string; code?: boolean };
    const { storage } = this.state;
    const today = new Date().toISOString().slice(0, 10);
    if (await storage.get('day') !== today) {
      await storage.deleteAll();
      await storage.put('day', today);
    }
    // Codes are counted apart from copies.
    const kind = code ? 'code:' : '';
    const [s, a, everyone] = [`${kind}s:${sender}`, `${kind}a:${address}`, `${kind}all`];
    const bySender = (await storage.get<number>(s)) ?? 0;
    const byAddress = (await storage.get<number>(a)) ?? 0;
    const all = (await storage.get<number>(everyone)) ?? 0;
    if (bySender >= COPIES_PER_SENDER || byAddress >= COPIES_PER_ADDRESS || all >= (code ? CODES_PER_DAY : COPIES_PER_DAY)) return new Response(null, { status: 429 });
    // Gone when the day is over, whether or not anyone asks again.
    await storage.setAlarm(Date.parse(`${today}T00:00:00Z`) + 86_400_000);
    await storage.put({ [s]: bySender + 1, [a]: byAddress + 1, [everyone]: all + 1 });
    return new Response(null, { status: 204 });
  }

  async alarm() {
    await this.state.storage.deleteAll();
  }
}

export const formCopy = new Hono<{ Bindings: FormCopyEnv }>();

const ready = (c: Context<{ Bindings: FormCopyEnv }>) => Boolean(c.env.EMAIL && c.env.MAIL_LIMIT && c.env.FORM_LOG);

const refuse = (c: Context<{ Bindings: FormCopyEnv }>, error: CopyError, status: 403 | 429 | 502) => c.json({ error }, status);

formCopy.use(`${COPY_PATH}/*`, async (c, next) => {
  c.header('Cache-Control', 'no-store');
  return next();
});

// Not offered before the tables are there, as after a deploy that came first.
formCopy.get(COPY_PATH, async (c) => {
  const available = ready(c) && await c.env.FORM_LOG!.prepare('SELECT 1 FROM copy_codes, copy_addresses LIMIT 1').first().then(() => true, () => false);
  return c.json({ available }, 200, { 'Cache-Control': 'no-store' });
});

const MINUTE = 60_000;
// After this long, an address is asked about again.
const CONFIRMED_FOR = 365 * 24 * 60 * MINUTE;

formCopy.post(`${COPY_PATH}/:owner/:form`, async (c) => {
  if (!ready(c)) return c.json({ error: 'NotConfigured' }, 503);
  const { owner, form } = c.req.param();
  const sender = await caller(c.req.header('Authorization'), COPY_SEND, logAudience(config.origin));
  if (!sender) return c.json({ error: 'Unauthorized' }, 401);
  if (!DID.test(owner) || !KEY.test(form)) return c.json({ error: 'InvalidRequest' }, 400);
  if (Number(c.req.header('Content-Length') || 0) > MAX_BODY) return c.json({ error: 'TooLarge' }, 413);
  const text = await c.req.text();
  if (text.length > MAX_BODY) return c.json({ error: 'TooLarge' }, 413);
  let copy: CopyRequest | undefined;
  let typed = '';
  try {
    const body = JSON.parse(text) as { code?: unknown } | null;
    copy = copyRequest(body);
    // However it was typed: "1234 5678" too.
    if (typeof body?.code === 'string') typed = body.code.replace(/\D/g, '');
    if (body?.code && !typed) return refuse(c, 'WrongCode', 403);
  } catch { /* not JSON */ }
  if (!copy) return c.json({ error: 'InvalidRequest' }, 400);
  const { to } = copy;
  const inboxHash = await hash(inbox(to));
  const limit = c.env.MAIL_LIMIT!.get(c.env.MAIL_LIMIT!.idFromName('copies'));
  const allowed = async (code: boolean) => (await limit.fetch('https://limit/', { method: 'POST', body: JSON.stringify({ sender, address: inboxHash, code }) })).ok;
  const send = (email: ReturnType<typeof copyEmail>) => c.env.EMAIL!.send(email).then(() => true, (error: { code?: string }) => {
    // The error's code only: its message can name the address.
    console.error('form copy not sent', error.code);
    return false;
  });

  const db = c.env.FORM_LOG!;
  const now = Date.now();
  // This account at this address, which says neither.
  const who = await hash(`${sender} ${to.toLowerCase()}`);
  if (!await db.prepare('SELECT 1 FROM copy_addresses WHERE who = ? AND confirmed_at > ?').bind(who, now - CONFIRMED_FOR).first()) {
    if (!typed) {
      if (!await allowed(true)) return refuse(c, 'TooMany', 429);
      const code = newCode();
      await db.batch([
        db.prepare('DELETE FROM copy_codes WHERE expires_at <= ?').bind(now),
        db.prepare('DELETE FROM copy_addresses WHERE confirmed_at <= ?').bind(now - CONFIRMED_FOR),
        db.prepare('INSERT OR REPLACE INTO copy_codes (who, code, tries, expires_at) VALUES (?, ?, 0, ?)').bind(who, code, now + CODE_MINUTES * MINUTE),
      ]);
      return await send(codeEmail(to, code, sender)) ? refuse(c, 'CodeSent', 403) : refuse(c, 'NotSent', 502);
    }
    // Counted as it's read, so guesses sent at once count too.
    const kept = await db.prepare('UPDATE copy_codes SET tries = tries + 1 WHERE who = ? AND expires_at > ? AND tries < ? RETURNING code').bind(who, now, CODE_TRIES).first<{ code: string }>();
    if (!kept) return refuse(c, 'CodeExpired', 403);
    if (kept.code !== typed) return refuse(c, 'WrongCode', 403);
    await db.batch([
      db.prepare('INSERT OR REPLACE INTO copy_addresses (who, confirmed_at) VALUES (?, ?)').bind(who, now),
      db.prepare('DELETE FROM copy_codes WHERE who = ?').bind(who),
    ]);
  }
  if (!await allowed(false)) return refuse(c, 'TooMany', 429);
  return await send(copyEmail(copy, `${config.origin}/app/forms/${owner}/${form}`, sender)) ? c.json({ ok: true }) : refuse(c, 'NotSent', 502);
});
