// Creates a Coffee & Code account for someone verified by Google or GitHub. The
// page is /app/signup; these are what it reads and sends.
import { type Context, Hono } from 'hono';
import { fetchInviteCode } from './invite.ts';
import { findLink, type ProviderProfile, saveLink } from './links.ts';
import { SIGNUP_COOKIE } from './social.ts';
import {
  type App, clearCookie, type Destination, pdsUrl, rateLimit, readJsonCookie, sameOrigin, setHandoff,
} from './util.ts';

const HANDLE = /^[a-z0-9][a-z0-9-]{1,16}[a-z0-9]$/; // 3-18 characters, the account server's rule
const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const AVATAR_MAX = 1_000_000;

type Pending = Destination & { profile: ProviderProfile };

async function pending(c: Context<App>) {
  const ticket = readJsonCookie<string>(c, SIGNUP_COOKIE);
  if (!ticket || !c.env.AUTH_KV || !c.env.LINKS) return undefined;
  const saved = await c.env.AUTH_KV.get<Pending>(`signup:${ticket}`, 'json');
  return saved ? { ticket, ...saved } : undefined;
}

export function suggestHandle(profile: ProviderProfile): string {
  const source = profile.login || profile.email.split('@')[0] || profile.name || 'reader';
  let handle = source.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!handle) handle = 'reader';
  if (handle.length < 3) handle = `${handle}-reader`;
  return handle.slice(0, 18).replace(/-+$/g, '');
}

/** name, name01, name02 ... name20, kept within 18 characters. */
export function numbered(base: string, n: number): string {
  if (n === 0) return base;
  const suffix = String(n).padStart(2, '0');
  return `${base.slice(0, 18 - suffix.length).replace(/-+$/g, '')}${suffix}`;
}

async function xrpc(pds: string, method: string, token: string, body: BodyInit, type = 'application/json') {
  return fetch(`${pds}/xrpc/${method}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': type },
    body,
  });
}

/** Display name and photo. Failure here never undoes the account. */
async function writeProfile(pds: string, token: string, did: string, displayName: string, photo?: Blob) {
  let avatar: unknown;
  if (photo && AVATAR_TYPES.includes(photo.type) && photo.size > 0 && photo.size <= AVATAR_MAX) {
    const res = await xrpc(pds, 'com.atproto.repo.uploadBlob', token, await photo.arrayBuffer(), photo.type);
    if (res.ok) avatar = ((await res.json()) as { blob?: unknown }).blob;
  }
  const records = [
    { collection: 'app.bsky.actor.profile', record: { $type: 'app.bsky.actor.profile', displayName, ...(avatar ? { avatar } : {}) } },
    { collection: 'cc.coffeencode.profile', record: { $type: 'cc.coffeencode.profile', displayName, createdAt: new Date().toISOString() } },
  ];
  for (const { collection, record } of records) {
    const res = await xrpc(pds, 'com.atproto.repo.putRecord', token, JSON.stringify({ repo: did, collection, rkey: 'self', record }));
    if (!res.ok) throw new Error(`Could not write ${collection} (${res.status})`);
  }
}

/** The provider's photo, only from the two known image hosts. */
async function providerPhoto(url?: string): Promise<Blob | undefined> {
  if (!url || !/^https:\/\/(lh3\.googleusercontent\.com|avatars\.githubusercontent\.com)\//.test(url)) return undefined;
  const res = await fetch(url);
  return res.ok ? res.blob() : undefined;
}

const EXPIRED = 'That sign-up expired. Go back and choose Google or GitHub again.';

export const signup = new Hono<App>();

signup.get('/api/signup', async (c) => {
  const found = await pending(c);
  if (!found) return c.json({ error: EXPIRED }, 404);
  const { profile } = found;
  const handle = suggestHandle(profile);
  return c.json({
    provider: profile.provider,
    email: profile.email,
    handle,
    displayName: [...(profile.name ?? profile.login ?? handle)].slice(0, 64).join(''),
  });
});

signup.post('/api/signup', async (c) => {
  if (!sameOrigin(c)) return c.json({ error: 'Forbidden.' }, 403);
  const found = await pending(c);
  if (!found) return c.json({ error: EXPIRED }, 404);
  if (!(await rateLimit(c, 'signup', 8, 3600))) {
    return c.json({ error: 'Too many sign-up attempts. Try again in about an hour.' }, 429, { 'Retry-After': '3600' });
  }
  const { ticket, profile, next, authType } = found;

  const form = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const displayName = String(form.displayName ?? '').trim();
  const handle = String(form.handle ?? '').trim().toLowerCase();
  const password = String(form.password ?? '');
  const again = (error: string, status: 400 | 409 | 502 = 400) => c.json({ error }, status);

  if (!displayName || [...displayName].length > 64) return again('Choose a display name of 64 characters or fewer.');
  if (!HANDLE.test(handle)) return again('Handles are 3-18 letters, numbers and hyphens, not starting or ending with a hyphen.');
  if (password.length < 8 || password.length > 256) return again('Choose a password between 8 and 256 characters.');
  if (password !== form.confirm) return again('Those passwords do not match.');
  if (await findLink(c.env.LINKS!, profile)) return again('That account already exists. Go back and sign in.', 409);

  const pds = pdsUrl(c.env);
  let inviteCode: string;
  let domain: string;
  try {
    const server = (await (await fetch(`${pds}/xrpc/com.atproto.server.describeServer`)).json()) as { availableUserDomains: string[] };
    domain = server.availableUserDomains.find((d) => d === '.coffeencode.cc') ?? server.availableUserDomains[0];
    inviteCode = await fetchInviteCode();
  } catch (error) {
    console.error('Signup setup failed:', error);
    return again('The account service is unavailable. Try again shortly.', 502);
  }

  let account: { did: string; handle: string; accessJwt: string; refreshJwt: string } | undefined;
  for (let n = 0; n <= 20 && !account; n += 1) {
    const res = await fetch(`${pds}/xrpc/com.atproto.server.createAccount`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The email comes from the provider, never from the form.
      body: JSON.stringify({ email: profile.email, handle: `${numbered(handle, n)}${domain}`, inviteCode, password }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (res.ok) account = data as unknown as NonNullable<typeof account>;
    else if (data.error !== 'HandleNotAvailable') {
      if (/email.*taken/i.test(data.message ?? '')) {
        return again('That email already has a Coffee & Code account. Sign in with its handle, then link this from Settings.', 409);
      }
      return again(data.message || 'The account could not be created.', 502);
    }
  }
  if (!account) return again('That handle and its numbered variations are taken.', 409);

  // From here the account exists, so nothing may fail the request.
  try {
    await saveLink(c.env.LINKS!, profile, account);
  } catch (error) {
    console.error('Could not save the provider link:', error);
  }
  try {
    await writeProfile(pds, account.accessJwt, account.did, displayName, await providerPhoto(profile.picture));
  } catch (error) {
    console.error('Could not initialise the profile:', error);
  }
  // We keep no account tokens: revoke the session createAccount opened.
  await fetch(`${pds}/xrpc/com.atproto.server.deleteSession`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${account.refreshJwt}` },
  }).catch(() => undefined);
  await c.env.AUTH_KV!.delete(`signup:${ticket}`).catch(() => undefined);
  clearCookie(c, SIGNUP_COOKIE);
  setHandoff(c, account.did, { next, authType });
  return c.json({ redirect: '/app/login?handoff=1' });
});
