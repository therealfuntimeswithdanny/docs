import {
  BrowserOAuthClient,
  atprotoLoopbackClientMetadata,
  type OAuthClientMetadataInput,
  type OAuthSession,
} from '@atproto/oauth-client-browser';
import { clientMetadata as clientMetadataFor, signInOrigin } from '../shared/metadata.ts';
import { cdnAvatar } from '../shared/cdn.ts';
import { rememberSignIn } from './access.ts';
export { askThroughServer } from './accountProof.ts';
import { finishSignIn, type SignInResult } from './finishSignIn.ts';
import { type Connecting, connectingFrom, connectingPath } from '../shared/atmosphere.ts';
import { APP_NAME, APP_ORIGIN, APP_SCOPE, DRIVE_AND_GROUPS_SCOPE, DRIVE_SPACE_SCOPE, GROUP_SCOPE, OAUTH_SCOPE, SET_UP_SCOPE } from './config.ts';

// Sign-in with any AT Protocol account (Bluesky or any PDS) over OAuth. In
// production, and on a preview deployment, the client is the metadata document
// served by the Worker there; on 127.0.0.1 it is a loopback client, so local
// development needs no setup.

const HANDLE_RESOLVER = 'https://public.api.bsky.app';
const LAST_ACCOUNT_KEY = 'docs:last-account';
// Set while the sign-in on this device was one made only to answer a form.
const RESPONDENT_SIGN_IN_KEY = 'docs:respondent-sign-in';

const isLoopback = ['127.0.0.1', '[::1]', 'localhost'].includes(window.location.hostname);

function clientMetadata(): OAuthClientMetadataInput {
  if (isLoopback) {
    // Loopback clients must redirect to 127.0.0.1 (not localhost).
    const redirect = `http://127.0.0.1:${window.location.port || '80'}/app`;
    const clientId = `http://localhost?${new URLSearchParams({ redirect_uri: redirect, scope: DRIVE_AND_GROUPS_SCOPE })}`;
    return atprotoLoopbackClientMetadata(clientId) as OAuthClientMetadataInput;
  }
  return clientMetadataFor({ name: APP_NAME, origin: signInOrigin(APP_ORIGIN, window.location), scope: APP_SCOPE, groupScope: GROUP_SCOPE }) as OAuthClientMetadataInput;
}

let client: BrowserOAuthClient | undefined;
const getClient = () => {
  if (!client) {
    client = new BrowserOAuthClient({
      clientMetadata: clientMetadata(),
      handleResolver: HANDLE_RESOLVER,
      responseMode: 'query',
    });
  }
  return client;
};

// Restores the current session, or finishes a sign-in that just came back
// from the authorization server.
export async function initAuth(): Promise<SignInResult> {
  if (isLoopback && window.location.hostname === 'localhost') {
    // The loopback redirect goes to 127.0.0.1; keep everything on one origin
    // so the session storage is shared.
    window.location.replace(window.location.href.replace('//localhost', '//127.0.0.1'));
    return new Promise(() => {});
  }
  const result = await finishSignIn(getClient());
  // Back from signing in as a group, which is only for setting it up.
  if (connectingFrom(result.returnTo)) return (await import('./groups/connecting.ts')).finishConnecting(getClient(), result);
  if (!result.session) return {};
  try { localStorage.setItem(LAST_ACCOUNT_KEY, result.session.did); } catch { /* best effort */ }
  if (result.signedIn) {
    let full = true;
    try { full = localStorage.getItem(RESPONDENT_SIGN_IN_KEY) !== '1'; } catch { /* best effort */ }
    rememberSignIn(result.session.did, full);
  }
  return result;
}

// `scope` is everything AT Drive asks for, unless the person is only
// answering a form (see RESPONDENT_SCOPE).
// `handle` may also be a DID, or a server's address: with `prompt: 'create'`
// that opens the server's own screen for making an account.
export async function signIn(handle: string, returnTo = window.location.pathname, scope = OAUTH_SCOPE, prompt?: 'create') {
  const input = handle.trim().replace(/^@/, '');
  if (!input) throw new Error('Enter your handle, like you.bsky.social.');
  try {
    if (scope === OAUTH_SCOPE) localStorage.removeItem(RESPONDENT_SIGN_IN_KEY);
    else localStorage.setItem(RESPONDENT_SIGN_IN_KEY, '1');
  } catch { /* best effort */ }
  await getClient().signInRedirect(input, { scope, state: returnTo, ...(prompt ? { prompt } : {}) });
}

// Signs the same account in again, to approve permissions the app didn't ask
// for last time, and comes back to this page. The current sign-in stays until
// the new one is done, so changing your mind loses nothing.
export async function signInAgain(did: string, scope = OAUTH_SCOPE, returnTo = `${window.location.pathname}${window.location.search}`) {
  await getClient().signInRedirect(did, { scope, prompt: 'consent', state: returnTo });
}
// The same, with permission to see who's in the Atmosphere Groups they're in.
export const approveGroups = (did: string, returnTo?: string) => signInAgain(did, DRIVE_AND_GROUPS_SCOPE, returnTo);
// An admin signing in as a group to set it up. They come back as themselves.
export async function signInAsGroup(connecting: Connecting) {
  await getClient().signInRedirect(connecting.group, { scope: SET_UP_SCOPE, state: connectingPath(connecting) });
}

// Whether this session was granted AT Drive itself, rather than only what
// answering a form needs. Only a sign-in started from a form's answer page
// can lack it, so any other session counts as a full one. Authorization
// servers may rewrite the scopes they grant (merging the space scope with its
// ?manage= variant, say), so any form of the space scope counts.
export async function hasDriveAccess(session: OAuthSession): Promise<boolean> {
  try {
    if (localStorage.getItem(RESPONDENT_SIGN_IN_KEY) !== '1') return true;
  } catch {
    return true;
  }
  try {
    const { scope } = await session.getTokenInfo(false);
    const granted = String(scope || '').split(/\s+/).filter(Boolean);
    if (!granted.length || granted.some((part) => part === DRIVE_SPACE_SCOPE || part.startsWith(`${DRIVE_SPACE_SCOPE}?`))) {
      try { localStorage.removeItem(RESPONDENT_SIGN_IN_KEY); } catch { /* best effort */ }
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export async function signOut(session: OAuthSession) {
  try { await session.signOut(); } catch { /* the token may already be gone */ }
  try { localStorage.removeItem(LAST_ACCOUNT_KEY); localStorage.removeItem(RESPONDENT_SIGN_IN_KEY); } catch { /* best effort */ }
}

export type Profile = { handle?: string; displayName?: string; avatar?: string };

export async function loadProfile(did: string): Promise<Profile> {
  try {
    const response = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`);
    if (!response.ok) return {};
    const data = await response.json() as { handle?: unknown; displayName?: unknown; avatar?: unknown };
    return {
      handle: typeof data.handle === 'string' ? data.handle : undefined,
      displayName: typeof data.displayName === 'string' && data.displayName.trim() ? data.displayName : undefined,
      avatar: cdnAvatar(data.avatar),
    };
  } catch {
    return {};
  }
}
