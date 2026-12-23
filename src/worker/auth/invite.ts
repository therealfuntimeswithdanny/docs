// Invite codes for creating a Coffee & Code account, in two steps: get a
// single-use ticket, then trade it for one code.
import { Hono } from 'hono';
import { type App, inviteUrl, rateLimit, sameOrigin, USER_AGENT } from './util.ts';

const TICKET_SECONDS = 15 * 60;

export async function fetchInviteCode(): Promise<string> {
  const res = await fetch(inviteUrl, { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Invite service returned ${res.status}`);
  const { code } = (await res.json()) as { code?: unknown };
  if (typeof code !== 'string' || !/^[a-zA-Z0-9-]{8,128}$/.test(code)) {
    throw new Error('Invite service returned an invalid code');
  }
  return code;
}

export const invite = new Hono<App>();

invite.post('/api/invite-ticket', async (c) => {
  if (!sameOrigin(c)) return c.json({ error: 'Forbidden.' }, 403);
  if (!c.env.AUTH_KV) return c.json({ error: 'Account creation is not available here.' }, 404);
  if (!(await rateLimit(c, 'ticket', 5, 600))) {
    return c.json({ error: 'Too many invite requests. Try again in a few minutes.' }, 429, { 'Retry-After': '600' });
  }
  const ticket = crypto.randomUUID();
  await c.env.AUTH_KV.put(`invite-ticket:${ticket}`, '1', { expirationTtl: TICKET_SECONDS });
  return c.json({ ticket, expiresInSeconds: TICKET_SECONDS }, 201);
});

invite.post('/api/invite-code', async (c) => {
  if (!sameOrigin(c)) return c.json({ error: 'Forbidden.' }, 403);
  if (!c.env.AUTH_KV) return c.json({ error: 'Account creation is not available here.' }, 404);
  const body = (await c.req.json().catch(() => null)) as { ticket?: unknown } | null;
  const ticket = typeof body?.ticket === 'string' ? body.ticket : '';
  if (!/^[0-9a-f-]{36}$/i.test(ticket)) return c.json({ error: 'An invite ticket is required.' }, 401);
  // Rate limit first, so a throttled person keeps their ticket.
  if (!(await rateLimit(c, 'code', 5, 60))) {
    return c.json({ error: 'Too many invite-code requests. Try again shortly.' }, 429, { 'Retry-After': '60' });
  }
  const key = `invite-ticket:${ticket}`;
  if (!(await c.env.AUTH_KV.get(key))) return c.json({ error: 'That ticket was already used or has expired.' }, 403);
  await c.env.AUTH_KV.delete(key); // delete before calling upstream: no replays
  try {
    return c.json({ code: await fetchInviteCode() }, 200);
  } catch (error) {
    console.error('Invite code fetch failed:', error);
    return c.json({ error: 'Could not get an invite code. Try again shortly.' }, 502);
  }
});
