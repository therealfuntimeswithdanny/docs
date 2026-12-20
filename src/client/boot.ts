import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, initAuth, loadProfile, signOut } from './auth.ts';
import { RESPONDENT_SCOPE } from './config.ts';
import { FORMS_LOGIN, mountLogin } from './login.ts';
import {
  APP_PATH, type AuthType, DOCUMENT_ROUTE, documentPath, FORM_ROUTE, LOGIN_PATH, loginPath, loginTarget,
  rememberNewDocumentFolder, RESPOND_ROUTE, safeNext, SHEET_ROUTE, sheetPath, withoutOAuthParams,
} from './routes.ts';
import { createTid, DocsStore, errorMessage, isRecordKey } from './store.ts';
import { featureOn, loadSettings } from './features.ts';
import type { FeatureId } from '../shared/features.ts';
import type { PageId } from '../shared/pages.ts';
import { SHARED_ROUTE } from '../shared/share.ts';
import { SHARED_SHEET_ROUTE } from '../shared/sheetShare.ts';

// Start-up for every page of the app. Each page is its own HTML file with its
// own entry script (src/client/pages/{id}.ts), which calls boot() with the
// page's id (see shared/pages.ts). boot() restores the session (or finishes
// signing in), then mounts that one page. Without a session, every page sends
// you to the sign-in page at /app/login, except shared documents and
// spreadsheets (anyone can read them) and the page for answering a form,
// which has its own sign-in.
//
// The OAuth callback always comes back to /app, so whichever page that is
// forwards to where the sign-in was headed (the `returnTo` below).
//
// The sign-in page takes ?redirectUrl= (where to go after signing in) and
// ?authType=full|forms (all of AT Drive, or only answering forms); see
// loginTarget in routes.ts.

const root = document.getElementById('app')!;
const here = () => window.location.pathname;
const loadingHtml = (text: string) => `<div class="app-loading"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> ${text}</div>`;

// The alpha or beta feature a page belongs to. While it's off, the page says
// where to turn it on.
const PAGE_FEATURE: Partial<Record<PageId, FeatureId>> = { sheets: 'sheets', sheet: 'sheets', forms: 'forms', form: 'forms' };

// Show the sign-in form in this page, remembering where to come back to and
// what to ask for. Used where a message goes with it; otherwise a page without
// a session goes to the sign-in page itself.
function showSignIn(message = '') {
  const { next, authType }: { next: string; authType: AuthType } = here() === LOGIN_PATH
    ? loginTarget(window.location.search, window.location.origin)
    : { next: safeNext(`${here()}${window.location.search}`), authType: 'full' };
  window.history.replaceState(null, '', loginPath(next, authType));
  document.body.className = 'app-shell';
  if (authType === 'forms') mountLogin(root, { ...FORMS_LOGIN, next, message, scope: RESPONDENT_SCOPE });
  else mountLogin(root, { next, message });
}

// Leave for the sign-in page, which brings you back here afterwards.
function goToSignIn() {
  window.location.replace(loginPath(safeNext(`${here()}${window.location.search}`)));
}

async function showShared(page: PageId, session?: OAuthSession) {
  const og = new URLSearchParams(window.location.search).get('view') === 'og';
  if (page === 'shared-sheet') {
    const match = here().match(SHARED_SHEET_ROUTE);
    if (!match) { window.location.replace(APP_PATH); return; }
    const { mountSharedSheet } = await import('./sheets/shared.ts');
    await mountSharedSheet({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
    return;
  }
  const match = here().match(SHARED_ROUTE);
  if (!match) { window.location.replace(APP_PATH); return; }
  const { mountShared } = await import('./shared.ts');
  await mountShared({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
}

const isShared = (page: PageId) => page === 'shared-document' || page === 'shared-sheet';

// The page for answering a form. It has its own sign-in, which asks for less
// than AT Drive does.
async function showRespond(session?: OAuthSession, message = '') {
  const match = here().match(RESPOND_ROUTE);
  if (!match) { window.location.replace(APP_PATH); return; }
  const { mountRespond } = await import('./forms/respond.ts');
  await mountRespond({ root, did: decodeURIComponent(match[1]), rkey: decodeURIComponent(match[2]), session, message });
}

// The key in a one-record page's address (/app/document/{rkey}, …), or back
// to the file list when it isn't a valid record key.
function recordKey(route: RegExp): string | undefined {
  const rkey = decodeURIComponent(here().match(route)?.[1] ?? '');
  if (!isRecordKey(rkey)) { window.location.replace(APP_PATH); return undefined; }
  return rkey;
}

async function showApp(page: PageId, session: OAuthSession) {
  // Signed in only to answer a form: AT Drive itself needs its permissions.
  if (!await hasDriveAccess(session)) {
    showSignIn('You signed in only to answer a form. To open AT Drive, sign in again and approve its permissions.');
    return;
  }

  const store = new DocsStore(session);
  // Settings decide the theme and which alpha and beta features show.
  const [profile] = await Promise.all([loadProfile(session.did), loadSettings(store)]);
  const accountLabel = profile.handle ? `@${profile.handle}` : session.did;
  const onSignOut = () => { void signOut(session).then(() => window.location.assign('/')); };
  const common = { root, store, avatarUrl: profile.avatar, accountLabel, onSignOut };

  if (page === 'settings') {
    const { mountSettings } = await import('./settings.ts');
    mountSettings({ ...common, handle: profile.handle });
    return;
  }
  // A feature that's switched off is hidden: its pages say where to turn it on.
  const feature = PAGE_FEATURE[page];
  if (feature && !featureOn(feature)) {
    const { mountFeatureOff } = await import('./settings.ts');
    mountFeatureOff(root, feature);
    return;
  }
  if (page === 'document') {
    const rkey = recordKey(DOCUMENT_ROUTE);
    if (!rkey) return;
    document.body.classList.add('is-editor');
    const { mountEditor } = await import('./editor/index.ts');
    await mountEditor({ ...common, rkey });
    return;
  }
  if (page === 'sheet') {
    const rkey = recordKey(SHEET_ROUTE);
    if (!rkey) return;
    document.body.classList.add('is-editor', 'is-sheet');
    const { mountSheetEditor } = await import('./sheets/editor.ts');
    await mountSheetEditor({ ...common, rkey });
    return;
  }
  if (page === 'form') {
    const rkey = recordKey(FORM_ROUTE);
    if (!rkey) return;
    document.body.classList.add('is-form');
    const { mountFormEditor } = await import('./forms/editor.ts');
    await mountFormEditor({ ...common, rkey });
    return;
  }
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
      root.innerHTML = loadingHtml('Importing…');
      void import('./editor/index.ts').then(({ mountEditor }) => mountEditor({ ...common, rkey, importFile: file }));
    },
    // The same for a CSV or Excel file, as a new spreadsheet.
    onImportSheet: (file, folder) => {
      const rkey = createTid();
      if (folder) rememberNewDocumentFolder(rkey, folder);
      window.history.pushState(null, '', sheetPath(rkey));
      window.addEventListener('popstate', () => window.location.reload(), { once: true });
      document.body.classList.add('is-editor', 'is-sheet');
      root.innerHTML = loadingHtml('Importing…');
      void import('./sheets/editor.ts').then(({ mountSheetEditor }) => mountSheetEditor({ ...common, rkey, importFile: file }));
    },
  });
}

export async function boot(page: PageId) {
  // The link preview screenshot never signs in.
  if (isShared(page) && new URLSearchParams(window.location.search).get('view') === 'og') {
    await showShared(page);
    return;
  }
  try {
    const { session, returnTo } = await initAuth();
    if (!session) {
      if (isShared(page)) { await showShared(page); return; }
      if (page === 'respond') { await showRespond(); return; }
      if (page === 'login') { showSignIn(); return; }
      goToSignIn();
      return;
    }
    if (returnTo) {
      // Back from signing in (always at /app): go where the sign-in was headed.
      const target = safeNext(returnTo);
      if (target !== here()) { window.location.replace(target); return; }
      window.history.replaceState(null, '', target);
    } else if (page === 'login') {
      // Already signed in on the sign-in page: go where it was headed.
      window.location.replace(loginTarget(window.location.search, window.location.origin).next);
      return;
    } else {
      // Drop any OAuth callback parameters, keeping the page's own (?tab=…).
      const search = withoutOAuthParams(window.location.search);
      if (search !== window.location.search) window.history.replaceState(null, '', `${here()}${search}${window.location.hash}`);
    }
    if (isShared(page)) { await showShared(page, session); return; }
    if (page === 'respond') { await showRespond(session); return; }
    await showApp(page, session);
  } catch (error) {
    // A shared document is readable whether or not sign-in works.
    if (isShared(page)) { await showShared(page); return; }
    if (page === 'respond') { await showRespond(undefined, `Sign-in failed: ${errorMessage(error)}`); return; }
    showSignIn(`Sign-in failed: ${errorMessage(error)}`);
  }
}
