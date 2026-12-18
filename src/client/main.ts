import type { OAuthSession } from '@atproto/oauth-client-browser';
import { initAuth, loadProfile, signOut } from './auth.ts';
import { mountLogin } from './login.ts';
import { APP_PATH, DOCUMENT_ROUTE, documentPath, FOLDERS_ROUTE, LOGIN_PATH, loginPath, rememberNewDocumentFolder, safeNext } from './routes.ts';
import { createTid, DocsStore, errorMessage, isRecordKey } from './store.ts';
import { SHARED_ROUTE } from '../shared/share.ts';

// Entry point: restore the session (or finish signing in), then show the
// document list at /app or the editor at /app/document/{rkey}. Without a
// session, every app page sends you to the sign-in page at /app/login,
// except shared documents (/app/document/{did}/{rkey}), which anyone can read.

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

async function showShared(match: RegExpMatchArray, session?: OAuthSession) {
  const { mountShared } = await import('./shared.ts');
  const og = new URLSearchParams(window.location.search).get('view') === 'og';
  await mountShared({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
}

async function showApp(session: OAuthSession) {
  const shared = window.location.pathname.match(SHARED_ROUTE);
  if (shared) { await showShared(shared, session); return; }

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
  if (window.location.pathname !== APP_PATH && !FOLDERS_ROUTE.test(window.location.pathname)) window.history.replaceState(null, '', APP_PATH);
  const { mountHome } = await import('./home.ts');
  await mountHome({
    ...common,
    // Import opens a new document here, without a page load, so the file
    // can be handed to the editor.
    onImport: (file, folder) => {
      const rkey = createTid();
      if (folder) rememberNewDocumentFolder(rkey, folder);
      window.history.pushState(null, '', documentPath(rkey));
      window.addEventListener('popstate', () => window.location.reload(), { once: true });
      document.body.classList.add('is-editor');
      root.innerHTML = '<div class="app-loading"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Importing…</div>';
      void import('./editor/index.ts').then(({ mountEditor }) => mountEditor({ ...common, rkey, importFile: file }));
    },
  });
}

async function start() {
  const shared = window.location.pathname.match(SHARED_ROUTE);
  // The link preview screenshot never signs in.
  if (shared && new URLSearchParams(window.location.search).get('view') === 'og') { await showShared(shared); return; }
  try {
    const { session, returnTo } = await initAuth();
    if (!session) {
      const sharedHere = window.location.pathname.match(SHARED_ROUTE);
      if (sharedHere) { await showShared(sharedHere); return; }
      showSignIn();
      return;
    }
    // Already signed in on the sign-in page: go where it was headed.
    if (!returnTo && window.location.pathname === LOGIN_PATH) {
      window.history.replaceState(null, '', safeNext(new URLSearchParams(window.location.search).get('next')));
    }
    if (returnTo && returnTo !== window.location.pathname) window.history.replaceState(null, '', returnTo);
    // Drop the OAuth callback parameters from the address bar.
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
    await showApp(session);
  } catch (error) {
    // A shared document is readable whether or not sign-in works.
    const sharedHere = window.location.pathname.match(SHARED_ROUTE);
    if (sharedHere) { await showShared(sharedHere); return; }
    showSignIn(`Sign-in failed: ${errorMessage(error)}`);
  }
}

void start();
