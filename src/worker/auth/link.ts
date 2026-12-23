// Adding Google or GitHub to a Coffee & Code account, from Settings. A link is
// a permanent way in, and the browser's word about who is signed in can't be
// trusted here, so the person first signs in to the account server again, to
// this Worker (identity only). Then they go on to Google or GitHub.
import { Hono } from 'hono';
import { dpopPost, generateDpopKey } from './dpop.ts';
import type { Provider } from './links.ts';
import { configured } from './providers.ts';
import { startProvider } from './social.ts';
import {
  type App, appOrigin, type AuthEnv, base64url, fail, pdsUrl, randomToken, sameOrigin,
  setJsonCookie, sha256, takeJsonCookie,
} from './util.ts';

const COOKIE = 'link_oauth';
const LINK_SECONDS = 10 * 60;
// Apart from the app's own client metadata, which asks for all of AT Drive.
export const LINK_METADATA_PATH = '/oauth-link-client-metadata.json';

interface AuthServer {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  pushed_authorization_request_endpoint: string;
}

async function authServer(env: AuthEnv): Promise<AuthServer> {
  const resource = await fetch(`${pdsUrl(env)}/.well-known/oauth-protected-resource`);
  const { authorization_servers } = (await resource.json()) as { authorization_servers: string[] };
  const meta = await fetch(`${authorization_servers[0]}/.well-known/oauth-authorization-server`);
  return (await meta.json()) as AuthServer;
}

const redirectUri = (env: AuthEnv) => `${appOrigin(env)}/auth/coffee/callback`;

/** In production client_id is the URL of our metadata document. */
function clientId(env: AuthEnv): string {
  if (appOrigin(env).startsWith('http://127.0.0.1')) {
    // AT Protocol's special client_id for local development.
    return `http://localhost?${new URLSearchParams({ redirect_uri: redirectUri(env), scope: 'atproto' })}`;
  }
  return `${appOrigin(env)}${LINK_METADATA_PATH}`;
}

/** The PDS listed in the account's DID document. */
async function pdsOfDid(did: string): Promise<string | undefined> {
  const url = did.startsWith('did:plc:')
    ? `https://plc.directory/${did}`
    : did.startsWith('did:web:')
      ? `https://${did.slice('did:web:'.length)}/.well-known/did.json`
      : undefined;
  if (!url) return undefined;
  const res = await fetch(url);
  if (!res.ok) return undefined;
  const doc = (await res.json()) as { service?: { id?: string; serviceEndpoint?: string }[] };
  return doc.service?.find((s) => s.id?.endsWith('#atproto_pds'))?.serviceEndpoint?.replace(/\/$/, '');
}

type Saved = { state: string; verifier: string; dpop: JsonWebKey; issuer: string; provider: Provider; did: string };

export const link = new Hono<App>();

link.get(LINK_METADATA_PATH, (c) =>
  c.json({
    client_id: clientId(c.env),
    client_name: 'AT Drive (link a sign-in)',
    client_uri: appOrigin(c.env),
    redirect_uris: [redirectUri(c.env)],
    scope: 'atproto', // identity only
    grant_types: ['authorization_code'],
    response_types: ['code'],
    application_type: 'web',
    token_endpoint_auth_method: 'none',
    dpop_bound_access_tokens: true,
  }),
);

// Answers with the address to go to: a form posted straight here couldn't
// follow the redirect, under the pages' form-action policy.
link.post('/api/link/:provider', async (c) => {
  if (!sameOrigin(c)) return c.json({ error: 'Forbidden.' }, 403);
  const provider = c.req.param('provider');
  if ((provider !== 'google' && provider !== 'github') || !configured(c.env, provider)) {
    return c.json({ error: 'That sign-in method is not available.' }, 404);
  }
  const { did } = ((await c.req.json().catch(() => null)) ?? {}) as { did?: unknown };
  if (typeof did !== 'string' || !did.startsWith('did:')) return c.json({ error: 'Which account?' }, 400);
  try {
    const server = await authServer(c.env);
    const state = randomToken(24);
    const verifier = randomToken(48);
    const dpop = await generateDpopKey();
    const params = new URLSearchParams({
      client_id: clientId(c.env),
      redirect_uri: redirectUri(c.env),
      response_type: 'code',
      scope: 'atproto',
      state,
      code_challenge: base64url(await sha256(verifier)),
      code_challenge_method: 'S256',
      prompt: 'login', // the password again, not just an open session
      login_hint: did,
    });
    const par = await dpopPost(dpop, server.pushed_authorization_request_endpoint, params);
    if (!par.ok) throw new Error(`PAR ${par.status}: ${await par.text()}`);
    const { request_uri } = (await par.json()) as { request_uri: string };
    setJsonCookie(c, COOKIE, { state, verifier, dpop, issuer: server.issuer, provider, did } satisfies Saved, LINK_SECONDS);
    const url = new URL(server.authorization_endpoint);
    url.searchParams.set('client_id', clientId(c.env));
    url.searchParams.set('request_uri', request_uri);
    return c.json({ url: url.toString() });
  } catch (error) {
    console.error('Could not start linking:', error);
    return c.json({ error: 'The account service is unavailable. Try again shortly.' }, 502);
  }
});

link.get('/auth/coffee/callback', async (c) => {
  const saved = takeJsonCookie<Saved>(c, COOKIE);
  const { code, state, iss, error } = c.req.query();
  const stop = (reason: string) => fail(c, reason, undefined, '/app/settings');
  if (error) return stop(error === 'access_denied' ? 'denied' : 'failed');
  if (!saved || !code || state !== saved.state || iss !== saved.issuer) return stop('expired');
  if (!configured(c.env, saved.provider)) return stop('unavailable');
  try {
    const server = await authServer(c.env);
    if (server.issuer !== saved.issuer) return stop('failed');
    const res = await dpopPost(saved.dpop, server.token_endpoint, new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(c.env),
      client_id: clientId(c.env),
      code_verifier: saved.verifier,
    }));
    if (!res.ok) throw new Error(`Token exchange ${res.status}: ${await res.text()}`);
    // `sub` is who just signed in: it has to be the account Settings was
    // showing, and one of ours.
    const { sub } = (await res.json()) as { sub?: string };
    if (sub !== saved.did) return stop('wrong_account');
    if ((await pdsOfDid(sub)) !== pdsUrl(c.env)) return stop('wrong_server');
    const ticket = crypto.randomUUID();
    await c.env.AUTH_KV!.put(`link:${ticket}`, sub, { expirationTtl: LINK_SECONDS });
    return c.redirect(await startProvider(c, saved.provider, { next: '/app/settings', authType: 'full' }, ticket));
  } catch (failure) {
    console.error('Linking failed:', failure);
    return stop('failed');
  }
});
