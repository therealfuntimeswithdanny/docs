import type { OAuthSession } from '@atproto/oauth-client-browser';
import { initAuth, loadProfile, signOut } from './auth.ts';
import { mountLogin } from './login.ts';
import { APP_PATH, DOCUMENT_ROUTE, LOGIN_PATH, loginPath, safeNext } from './routes.ts';
import { DocsStore, errorMessage, isRecordKey } from './store.ts';

// Entry point: restore the session (or finish signing in), then show the
// document list at /app or the editor at /app/document/{rkey}. Without a
// session, every app page sends you to the sign-in page at /app/login.

const root = document.getElementById('app')!;

// Show the sign-in page at /app/login, remembering where to come back to.
function showSignIn(message = '') {
  const here = window.location.pathname;
  const next = here === LOGIN_PATH
    ? safeNext(new URLSearchParams(window.location.search).get('next'))
    : safeNext(`${here}${window.location.search}`);
  window.history.replaceState(null, '', loginPath(next));
  mountLogin(root, { next, message });
}

async function showApp(session: OAuthSession) {
  const store = new DocsStore(session);
  const profile = await loadProfile(session.did);
  const accountLabel = profile.handle ? `@${profile.handle}` : session.did;
  const onSignOut = () => { void signOut(session).then(() => window.location.assign('/')); };
  const common = { root, store, avatarUrl: profile.avatar, accountLabel, onSignOut };

  const match = window.location.pathname.match(DOCUMENT_ROUTE);
  if (match) {
    const rkey = decodeURIComponent(match[1]);
    if (!isRecordKey(rkey)) { window.location.replace(APP_PATH); return; }
    document.body.classList.add('is-editor');
    const { mountEditor } = await import('./editor/index.ts');
    await mountEditor({ ...common, rkey });
    return;
  }
  if (window.location.pathname !== APP_PATH) window.history.replaceState(null, '', APP_PATH);
  const { mountHome } = await import('./home.ts');
  await mountHome(common);
}

async function start() {
  try {
    const { session, returnTo } = await initAuth();
    if (!session) { showSignIn(); return; }
    // Already signed in on the sign-in page: go where it was headed.
    if (!returnTo && window.location.pathname === LOGIN_PATH) {
      window.history.replaceState(null, '', safeNext(new URLSearchParams(window.location.search).get('next')));
    }
    if (returnTo && returnTo !== window.location.pathname) window.history.replaceState(null, '', returnTo);
    // Drop the OAuth callback parameters from the address bar.
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
    await showApp(session);
  } catch (error) {
    showSignIn(`Sign-in failed: ${errorMessage(error)}`);
  }
}

void start();
