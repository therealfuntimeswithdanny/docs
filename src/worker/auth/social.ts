// The Google and GitHub routes. Coming back, someone is handed to the sign-in
// page for their account, linked (if they asked to be), or sent to sign-up.
import { type Context, Hono } from 'hono';
import { findLink, type Provider, type ProviderProfile, saveLink } from './links.ts';
import { authorizeUrl, configured, readProfile } from './providers.ts';
import {
  activeHandle, type App, type Destination, destination, fail, randomToken, setHandoff,
  setJsonCookie, takeJsonCookie,
} from './util.ts';

const STATE_COOKIE = 'social_oauth';
export const SIGNUP_COOKIE = 'signup';
export const SIGNUP_SECONDS = 15 * 60;

interface OAuthState extends Destination {
  provider: Provider;
  state: string;
  verifier: string;
  // Set when linking: the KV ticket naming the account, which the browser
  // can't forge (see link.ts).
  linkTicket?: string;
}

export async function startProvider(c: Context<App>, provider: Provider, to: Destination, linkTicket?: string) {
  const saved: OAuthState = { provider, state: randomToken(24), verifier: randomToken(48), linkTicket, ...to };
  setJsonCookie(c, STATE_COOKIE, saved, 600);
  return authorizeUrl(c.env, provider, saved.state, saved.verifier);
}

async function finishLink(c: Context<App>, profile: ProviderProfile, ticket: string) {
  const key = `link:${ticket}`;
  const did = await c.env.AUTH_KV!.get(key);
  if (!did) return fail(c, 'expired', undefined, '/app/settings');
  await c.env.AUTH_KV!.delete(key);
  const existing = await findLink(c.env.LINKS!, profile);
  if (existing && existing.did !== did) return fail(c, 'already_linked', undefined, '/app/settings');
  const handle = await activeHandle(c.env, did);
  if (!handle) return fail(c, 'unavailable', undefined, '/app/settings');
  await saveLink(c.env.LINKS!, profile, { did, handle });
  return c.redirect(`/app/settings?linked=${profile.provider}`);
}

async function finishSignIn(c: Context<App>, profile: ProviderProfile, to: Destination) {
  const existing = await findLink(c.env.LINKS!, profile);
  if (existing) {
    if (!(await activeHandle(c.env, existing.did))) return fail(c, 'unavailable', to);
    setHandoff(c, existing.did, to);
    return c.redirect('/app/login?handoff=1');
  }
  // New person: keep the verified profile server-side while they pick a handle.
  const ticket = crypto.randomUUID();
  await c.env.AUTH_KV!.put(`signup:${ticket}`, JSON.stringify({ profile, ...to }), { expirationTtl: SIGNUP_SECONDS });
  setJsonCookie(c, SIGNUP_COOKIE, ticket, SIGNUP_SECONDS);
  return c.redirect('/app/signup');
}

export const social = new Hono<App>();

for (const provider of ['google', 'github'] as const) {
  social.get(`/auth/${provider}/start`, async (c) => {
    const to = destination(c.req.query('next'), c.req.query('authType'));
    if (!configured(c.env, provider)) return fail(c, 'unavailable', to);
    return c.redirect(await startProvider(c, provider, to));
  });

  social.get(`/auth/${provider}/callback`, async (c) => {
    // Only the browser that started a flow can finish it.
    const saved = takeJsonCookie<OAuthState>(c, STATE_COOKIE);
    const { code, state, error } = c.req.query();
    const to = saved && destination(saved.next, saved.authType);
    const page = saved?.linkTicket ? '/app/settings' : '/app/login';
    if (error) return fail(c, error === 'access_denied' ? 'denied' : 'failed', to, page);
    if (!code || !saved || !to || saved.provider !== provider || saved.state !== state) return fail(c, 'expired', to, page);
    if (!configured(c.env, provider)) return fail(c, 'unavailable', to, page);
    try {
      const profile = await readProfile(c.env, provider, code, saved.verifier);
      return saved.linkTicket ? await finishLink(c, profile, saved.linkTicket) : await finishSignIn(c, profile, to);
    } catch (failure) {
      console.error(`${provider} sign-in failed:`, failure);
      return fail(c, 'failed', to, page);
    }
  });
}
