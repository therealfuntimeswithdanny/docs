import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, initAuth, loadProfile, signOut } from './auth.ts';
import { RESPONDENT_SCOPE } from './config.ts';
import { FORMS_LOGIN, mountLogin } from './login.ts';
import {
  APP_PATH, type AuthType, DOCS_ROUTE, DOCUMENT_ROUTE, documentPath, FOLDERS_ROUTE, FORM_ROUTE, FORMS_ROUTE, LOGIN_PATH, loginPath, loginTarget,
  rememberNewDocumentFolder, RESPOND_ROUTE, safeNext, SETTINGS_ROUTE, SHEET_ROUTE, sheetPath, SHEETS_ROUTE, withoutOAuthParams,
} from './routes.ts';
import { createTid, DocsStore, errorMessage, isRecordKey } from './store.ts';
import { featureOn, loadSettings } from './features.ts';
import type { FeatureId } from '../shared/features.ts';
import { SHARED_ROUTE } from '../shared/share.ts';
import { SHARED_SHEET_ROUTE } from '../shared/sheetShare.ts';

// Entry point: restore the session (or finish signing in), then show the
// list of everything at /app, the document list at /app/docs, the editor at /app/document/{rkey}, the spreadsheet
// list at /app/sheets or a spreadsheet at /app/sheets/{rkey}. Without a
// session, every app page sends you to the sign-in page at /app/login, except
// shared documents and spreadsheets (/app/document/{did}/{rkey},
// /app/sheets/{did}/{rkey}), which anyone can read. Forms are edited at
// /app/forms/{rkey} and answered at /app/forms/{did}/{rkey}, where signing in
// asks only for what answering needs.
//
// The sign-in page takes ?redirectUrl= (where to go after signing in) and
// ?authType=full|forms (all of AT Drive, or only answering forms); see
// loginTarget in routes.ts.

const root = document.getElementById('app')!;

// Show the sign-in page at /app/login, remembering where to come back to
// and what to ask for.
function showSignIn(message = '') {
  const here = window.location.pathname;
  const { next, authType }: { next: string; authType: AuthType } = here === LOGIN_PATH
    ? loginTarget(window.location.search, window.location.origin)
    : { next: safeNext(`${here}${window.location.search}`), authType: 'full' };
  window.history.replaceState(null, '', loginPath(next, authType));
  if (authType === 'forms') mountLogin(root, { ...FORMS_LOGIN, next, message, scope: RESPONDENT_SCOPE });
  else mountLogin(root, { next, message });
}

async function showShared(match: RegExpMatchArray, session?: OAuthSession) {
  const { mountShared } = await import('./shared.ts');
  const og = new URLSearchParams(window.location.search).get('view') === 'og';
  await mountShared({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
}

async function showSharedSheet(match: RegExpMatchArray, session?: OAuthSession) {
  const { mountSharedSheet } = await import('./sheets/shared.ts');
  const og = new URLSearchParams(window.location.search).get('view') === 'og';
  await mountSharedSheet({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
}

// A shared document or spreadsheet, if this is the address of one.
function sharedHere(session?: OAuthSession): Promise<void> | undefined {
  const doc = window.location.pathname.match(SHARED_ROUTE);
  if (doc) return showShared(doc, session);
  const sheet = window.location.pathname.match(SHARED_SHEET_ROUTE);
  if (sheet) return showSharedSheet(sheet, session);
  return undefined;
}

// The page for answering a form, if this is the address of one. It has its
// own sign-in, which asks for less than AT Drive does.
async function respondHere(session?: OAuthSession, message = ''): Promise<boolean> {
  const match = window.location.pathname.match(RESPOND_ROUTE);
  if (!match) return false;
  const { mountRespond } = await import('./forms/respond.ts');
  await mountRespond({ root, did: decodeURIComponent(match[1]), rkey: decodeURIComponent(match[2]), session, message });
  return true;
}

// The alpha or beta feature this page of the app belongs to, if it's off.
function featureOffHere(): FeatureId | undefined {
  const path = window.location.pathname;
  if ((SHEET_ROUTE.test(path) || SHEETS_ROUTE.test(path)) && !featureOn('sheets')) return 'sheets';
  if ((FORM_ROUTE.test(path) || FORMS_ROUTE.test(path)) && !featureOn('forms')) return 'forms';
  return undefined;
}

async function showApp(session: OAuthSession) {
  const shared = sharedHere(session);
  if (shared) { await shared; return; }
  if (await respondHere(session)) return;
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

  if (SETTINGS_ROUTE.test(window.location.pathname)) {
    const { mountSettings } = await import('./settings.ts');
    mountSettings({ ...common, handle: profile.handle });
    return;
  }
  // A feature that's switched off is hidden: its pages say where to turn it on.
  const off = featureOffHere();
  if (off) {
    const { mountFeatureOff } = await import('./settings.ts');
    mountFeatureOff(root, off);
    return;
  }
  const match = window.location.pathname.match(DOCUMENT_ROUTE);
  if (match) {
    const rkey = decodeURIComponent(match[1]);
    if (!isRecordKey(rkey)) { window.location.replace(APP_PATH); return; }
    document.body.classList.add('is-editor');
    const { mountEditor } = await import('./editor/index.ts');
    await mountEditor({ ...common, rkey });
    return;
  }
  const sheet = window.location.pathname.match(SHEET_ROUTE);
  if (sheet) {
    const rkey = decodeURIComponent(sheet[1]);
    if (!isRecordKey(rkey)) { window.location.replace(APP_PATH); return; }
    document.body.classList.add('is-editor', 'is-sheet');
    const { mountSheetEditor } = await import('./sheets/editor.ts');
    await mountSheetEditor({ ...common, rkey });
    return;
  }
  const form = window.location.pathname.match(FORM_ROUTE);
  if (form) {
    const rkey = decodeURIComponent(form[1]);
    if (!isRecordKey(rkey)) { window.location.replace(APP_PATH); return; }
    document.body.classList.add('is-form');
    const { mountFormEditor } = await import('./forms/editor.ts');
    await mountFormEditor({ ...common, rkey });
    return;
  }
  const path = window.location.pathname;
  if (path !== APP_PATH && !DOCS_ROUTE.test(path) && !FOLDERS_ROUTE.test(path) && !SHEETS_ROUTE.test(path) && !FORMS_ROUTE.test(path)) window.history.replaceState(null, '', APP_PATH);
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
    // The same for a CSV or Excel file, as a new spreadsheet.
    onImportSheet: (file, folder) => {
      const rkey = createTid();
      if (folder) rememberNewDocumentFolder(rkey, folder);
      window.history.pushState(null, '', sheetPath(rkey));
      window.addEventListener('popstate', () => window.location.reload(), { once: true });
      document.body.classList.add('is-editor', 'is-sheet');
      root.innerHTML = '<div class="app-loading"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Importing…</div>';
      void import('./sheets/editor.ts').then(({ mountSheetEditor }) => mountSheetEditor({ ...common, rkey, importFile: file }));
    },
  });
}

async function start() {
  // The link preview screenshot never signs in.
  if (new URLSearchParams(window.location.search).get('view') === 'og') {
    const shared = sharedHere();
    if (shared) { await shared; return; }
  }
  try {
    const { session, returnTo } = await initAuth();
    if (!session) {
      const shared = sharedHere();
      if (shared) { await shared; return; }
      if (await respondHere()) return;
      showSignIn();
      return;
    }
    if (returnTo) {
      // Back from signing in: go where the sign-in was headed.
      window.history.replaceState(null, '', safeNext(returnTo));
    } else if (window.location.pathname === LOGIN_PATH) {
      // Already signed in on the sign-in page: go where it was headed.
      window.history.replaceState(null, '', loginTarget(window.location.search, window.location.origin).next);
    } else {
      // Drop any OAuth callback parameters, keeping the page's own (?tab=…).
      const search = withoutOAuthParams(window.location.search);
      if (search !== window.location.search) window.history.replaceState(null, '', `${window.location.pathname}${search}${window.location.hash}`);
    }
    await showApp(session);
  } catch (error) {
    // A shared document is readable whether or not sign-in works.
    const shared = sharedHere();
    if (shared) { await shared; return; }
    if (await respondHere(undefined, `Sign-in failed: ${errorMessage(error)}`)) return;
    showSignIn(`Sign-in failed: ${errorMessage(error)}`);
  }
}

void start();
