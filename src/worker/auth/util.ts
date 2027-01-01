import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import config from '../../../app.config.json' with { type: 'json' };
import { MARKET_PATH } from '../../shared/market.ts';
import { isPreview, signInOrigin } from '../../shared/metadata.ts';

// Creating Coffee & Code accounts, signing in with Google or GitHub, and
// linking them. None of it opens AT Drive by itself: it only works out which
// account someone is, then the browser signs in to that account over OAuth as
// usual (see the handoff below), so this Worker keeps no passwords or tokens.

export type AuthEnv = {
  // Both are missing on preview deployments, where all of this is switched off.
  AUTH_KV?: KVNamespace;
  LINKS?: KVNamespace;
  // Only for local development (.dev.vars); production uses app.config.json.
  APP_ORIGIN?: string;
  PDS_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
};
export type App = { Bindings: AuthEnv };
type Ctx = Context<App>;

export const appOrigin = (env: AuthEnv) => env.APP_ORIGIN || config.origin;
export const pdsUrl = (env: AuthEnv) => (env.PDS_URL || config.pds).replace(/\/$/, '');
export const inviteUrl = config.inviteUrl;
export const USER_AGENT = 'at-drive';

export function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const base64urlText = (text: string) => base64url(new TextEncoder().encode(text));
export const randomToken = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));
export async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

// The __Host- prefix stops other coffeencode.cc subdomains planting these.
const cookieName = (c: Ctx, name: string) => (appOrigin(c.env).startsWith('https:') ? `__Host-${name}` : name);

// Short-lived JSON cookies hold the state of a flow while the person is away.
export function setJsonCookie(c: Ctx, name: string, value: unknown, maxAge: number) {
  setCookie(c, cookieName(c, name), base64urlText(JSON.stringify(value)), {
    path: '/',
    maxAge,
    httpOnly: true,
    sameSite: 'Lax', // Lax so the cookie survives the redirect back from the provider
    secure: appOrigin(c.env).startsWith('https:'),
  });
}

export function readJsonCookie<T>(c: Ctx, name: string): T | undefined {
  const raw = getCookie(c, cookieName(c, name));
  if (!raw) return undefined;
  try {
    const binary = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)))) as T;
  } catch {
    return undefined;
  }
}

export function clearCookie(c: Ctx, name: string) {
  deleteCookie(c, cookieName(c, name), { path: '/', secure: appOrigin(c.env).startsWith('https:') });
}

/** Reads the cookie once: it is deleted whether or not it parses. */
export function takeJsonCookie<T>(c: Ctx, name: string): T | undefined {
  const value = readJsonCookie<T>(c, name);
  clearCookie(c, name);
  return value;
}

/** For POSTs that use cookies or cost something: only this app's own pages. */
export const sameOrigin = (c: Ctx) => c.req.header('Origin') === signInOrigin(appOrigin(c.env), new URL(c.req.url));

/** Google and GitHub only send people back to the app's own address. */
export const onPreview = (c: Ctx) => isPreview(new URL(c.req.url));

/** Fixed-window limit per IP. KV is not atomic, so this is best effort. */
export async function rateLimit(c: Ctx, name: string, limit: number, windowSeconds: number) {
  const ip = c.req.header('CF-Connecting-IP') || 'unknown';
  const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
  const key = `rate:${name}:${base64url(await sha256(`${ip}:${bucket}`))}`;
  const count = Number(await c.env.AUTH_KV!.get(key)) || 0;
  if (count >= limit) return false;
  await c.env.AUTH_KV!.put(key, String(count + 1), { expirationTtl: Math.max(60, windowSeconds * 2) });
  return true;
}

/** The account's handle if it is on our server and active, otherwise nothing
 * (deleted, deactivated or taken down). */
export async function activeHandle(env: AuthEnv, did: string): Promise<string | undefined> {
  const res = await fetch(`${pdsUrl(env)}/xrpc/com.atproto.repo.describeRepo?repo=${encodeURIComponent(did)}`);
  if (!res.ok) return undefined;
  return ((await res.json()) as { handle?: string }).handle;
}

// Where to go after signing in. The browser checks it again (safeNext).
export type Destination = { next: string; authType: 'full' | 'forms' };

export function destination(next: unknown, authType: unknown): Destination {
  return {
    next: typeof next === 'string' && next.length < 500 && (next === '/app' || next.startsWith('/app/') || next === '/new' || next.split('?')[0] === MARKET_PATH) ? next : '/app',
    authType: authType === 'forms' ? 'forms' : 'full',
  };
}

export const HANDOFF_COOKIE = 'handoff';

/** We know which account this is: the sign-in page now signs in to it. */
export function setHandoff(c: Ctx, did: string, to: Destination) {
  setJsonCookie(c, HANDOFF_COOKIE, { did, ...to }, 5 * 60);
}

/** A failure goes back to a page of the app with a short code. */
export function fail(c: Ctx, code: string, to?: Destination, page = '/app/login') {
  const params = new URLSearchParams({ auth_error: code });
  if (to && to.next !== '/app') params.set('redirectUrl', to.next);
  if (to && to.authType !== 'full') params.set('authType', to.authType);
  return c.redirect(`${page}?${params}`);
}
