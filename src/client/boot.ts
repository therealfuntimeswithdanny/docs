import { clearDrafts } from './forms/draft.ts';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, initAuth, loadProfile, type Profile, signOut } from './auth.ts';
import { askForDeckAccess } from './deckAccess.ts';
import { PDS_URL, RESPONDENT_SCOPE } from './config.ts';
import { toast } from './dialog.ts';
import { failedSignInFrom } from './finishSignIn.ts';
import { wireLogin } from './login.ts';
import { resumeHandoff } from './altSignIn.ts';
import {
  APP_PATH, type AuthType, DECK_ROUTE, deckPath, DOCUMENT_ROUTE, documentPath, FORM_ROUTE, LOGIN_PATH, loginPath, loginTarget,
  rememberNewDocumentFolder, RESPOND_ROUTE, safeNext, SHEET_ROUTE, sheetPath, withoutOAuthParams,
} from './routes.ts';
import { createTid, DECK_COLLECTION, DOCUMENT_COLLECTION, DocsStore, errorMessage, FORM_COLLECTION, isRecordKey, SHEET_COLLECTION } from './store.ts';
import { GROUP_REF_COLLECTION } from '../shared/groups.ts';
import { checkSettings, currentSettings, featureOn, loadSettings, openSettings, sameFeatures } from './features.ts';
import { pageHtml } from './pageHtml.ts';
import { keepApp } from './keep.ts';
import { goTo, inShell, isEditor, loadNext, pageShown, startShell } from './shell.ts';
import { pageLife } from './pageLife.ts';
import type { OwnKind } from './live/own.ts';
import type { DeckShape } from './decks/live.ts';
import type { FormShape } from './forms/live.ts';
import type { DocShape } from './live/doc.ts';
import type { Shape } from './live/turns.ts';
import type { SheetShape } from './sheets/live.ts';
import type { FeatureId } from '../shared/features.ts';
import { SHARED_DOCUMENT_ROUTE } from '../shared/groups.ts';
import { isDemo, isFileList, type PageId, TEMPLATE_PAGES } from '../shared/pages.ts';
import type { DomainPage } from '../shared/domains.ts';
import { SHARED_ROUTE } from '../shared/share.ts';
import { SHARED_SHEET_ROUTE } from '../shared/sheetShare.ts';
import { SHARED_DECK_ROUTE } from '../shared/deckShare.ts';
import { TEMPLATE_KIND_IDS, TEMPLATE_KINDS, templateRoute } from '../shared/templates.ts';

// Start-up for every page of the app. Each page is its own HTML file with its
// own entry script (written by scripts/build.mjs), which calls boot() with the
// page's id (see shared/pages.ts). boot() restores the session (or finishes
// signing in), then mounts that one page. Without a session, every page sends
// you to the sign-in page at /app/login, except shared documents,
// spreadsheets and templates, and the template marketplace (anyone can read them) and the page for answering a form,
// which has its own sign-in.
//
// The OAuth callback always comes back to /app, so whichever page that is
// forwards to where the sign-in was headed (the `returnTo` below).
//
// The sign-in page takes ?redirectUrl= (where to go after signing in) and
// ?authType=full|forms (all of AT Drive, or only answering forms); see
// loginTarget in routes.ts.

let root = document.getElementById('app')!;
const here = () => window.location.pathname;

// The alpha or beta features a page needs. While one is off, the page says
// where to turn it on.
const PAGE_FEATURES: Partial<Record<PageId, FeatureId[]>> = {
  groups: ['groups'], group: ['groups'], 'group-document': ['groups'], 'group-sheet': ['groups'], 'group-form': ['groups'],
  sheets: ['sheets'], sheet: ['sheets'], forms: ['forms'], form: ['forms'], decks: ['decks'], deck: ['decks'], 'group-deck': ['groups', 'decks'],
  'deck-template': ['templates', 'decks'], 'deck-template-edit': ['templates', 'decks'],
  template: ['templates'], 'template-edit': ['templates'],
  'sheet-template': ['templates', 'sheets'], 'sheet-template-edit': ['templates', 'sheets'],
  'form-template': ['templates', 'forms'], 'form-template-edit': ['templates', 'forms'],
};
const SHARED_TEMPLATE_PAGES = TEMPLATE_KIND_IDS.map((kind) => TEMPLATE_PAGES[kind].shared);

// What the sign-in page is asked to say beyond its usual text, kept across the
// jump to it from another page: an id of a message in login.html, or an error.
const LOGIN_EXTRA_KEY = 'docs:login-extra';
type LoginExtra = { notice?: string; message?: string };

// Show the sign-in page's form (login.html is its own page, with all its
// text): from another page, go there first. `extra` says what to add.
function showSignIn(extra: LoginExtra = {}, next = `${here()}${window.location.search}`) {
  if (here() !== LOGIN_PATH) {
    try { sessionStorage.setItem(LOGIN_EXTRA_KEY, JSON.stringify(extra)); } catch { /* best effort */ }
    // On the way to answering a form, ask only for what that needs.
    window.location.replace(loginPath(safeNext(next), RESPOND_ROUTE.test(next.split('?')[0]) ? 'forms' : 'full'));
    return;
  }
  let saved: LoginExtra = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(LOGIN_EXTRA_KEY) || '{}') as LoginExtra;
    sessionStorage.removeItem(LOGIN_EXTRA_KEY);
  } catch { /* nothing saved */ }
  const target: { next: string; authType: AuthType } = loginTarget(window.location.search, window.location.origin);
  const { authType } = target;
  wireLogin(root, {
    next: target.next,
    variant: authType === 'forms' ? 'forms' : 'full',
    scope: authType === 'forms' ? RESPONDENT_SCOPE : undefined,
    ...saved,
    ...extra,
  });
}

// Signing in again didn't work, but the sign-in from before still does: said
// on the page they started from, which is a page load away.
const FAILED_KEY = 'docs:sign-in-failed';
function sayFailedSignIn() {
  try {
    const failed = sessionStorage.getItem(FAILED_KEY);
    if (!failed) return;
    sessionStorage.removeItem(FAILED_KEY);
    toast(failed);
  } catch { /* best effort */ }
}

// Leave for the sign-in page, which brings you back here afterwards.
function goToSignIn() {
  window.location.replace(loginPath(safeNext(`${here()}${window.location.search}`)));
}

async function showShared(page: PageId, session?: OAuthSession) {
  if (page === 'marketplace') {
    const { mountMarket } = await import('./market/page.ts');
    await mountMarket({ root, session });
    return;
  }
  const og = new URLSearchParams(window.location.search).get('view') === 'og';
  if (page === 'shared-sheet') {
    const match = here().match(SHARED_SHEET_ROUTE);
    if (!match) { window.location.replace(APP_PATH); return; }
    const { mountSharedSheet } = await import('./sheets/shared.ts');
    await mountSharedSheet({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
    return;
  }
  if (page === 'shared-deck') {
    const match = here().match(SHARED_DECK_ROUTE);
    if (!match) { window.location.replace(APP_PATH); return; }
    const { mountSharedDeck } = await import('./decks/shared.ts');
    await mountSharedDeck({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
    return;
  }
  if (SHARED_TEMPLATE_PAGES.includes(page)) {
    const route = templateRoute(here());
    if (route?.view !== 'shared') { window.location.replace(APP_PATH); return; }
    const { mountSharedTemplate } = await import('./templates/shared.ts');
    await mountSharedTemplate({ root, kind: route.kind, did: route.did, rkey: route.rkey, session, og });
    return;
  }
  const match = here().match(SHARED_ROUTE);
  if (!match) { window.location.replace(APP_PATH); return; }
  const { mountShared } = await import('./shared.ts');
  await mountShared({ root, did: match[1], rkey: decodeURIComponent(match[2]), session, og });
}

// The pages anyone can read, signed in or not.
const isShared = (page: PageId) => page === 'marketplace' || page === 'shared-document' || page === 'shared-sheet' || page === 'shared-deck' || SHARED_TEMPLATE_PAGES.includes(page);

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
  return checkedKey(decodeURIComponent(here().match(route)?.[1] ?? ''));
}
function checkedKey(rkey: string): string | undefined {
  if (!isRecordKey(rkey)) { window.location.replace(APP_PATH); return undefined; }
  return rkey;
}

// The name and picture in the corner come from another service, which no page
// has to wait for: last time's do until the next page.
async function profileFor(did: string): Promise<Profile> {
  const key = `docs:profile:${did}`;
  const asked = loadProfile(did).then((profile) => {
    if (profile.handle) { try { localStorage.setItem(key, JSON.stringify(profile)); } catch { /* best effort */ } }
    return profile;
  });
  try {
    const kept = JSON.parse(localStorage.getItem(key) || 'null') as Profile | null;
    if (kept && typeof kept.handle === 'string') return kept;
  } catch { /* unreadable */ }
  return asked;
}

// Where each editor's file is, to ask for it while the rest of the page starts.
const COLLECTIONS: Partial<Record<PageId, string>> = { document: DOCUMENT_COLLECTION, sheet: SHEET_COLLECTION, form: FORM_COLLECTION, deck: DECK_COLLECTION };
function readAhead(store: DocsStore, page: PageId) {
  const template = templateRoute(here());
  const collection = template ? template.view !== 'shared' && TEMPLATE_KINDS[template.kind].collection : COLLECTIONS[page];
  const rkey = template ? template.rkey : decodeURIComponent(here().split('/')[3] ?? '');
  if (!collection || !isRecordKey(rkey)) return;
  store.readAhead(collection, rkey);
  // Whether it has been shared with someone, which moves it.
  if (!template && page !== 'form') store.readAhead(GROUP_REF_COLLECTION, rkey);
}

// The code of a page, before it's opened.
const loadCode = (id: PageId): Promise<unknown> => (
  id === 'settings' ? import('./settings.ts')
    : id === 'groups' || id === 'group' ? import('./groups/pages.ts')
      : id === 'document' || id === 'group-document' ? Promise.all([import('./editor/index.ts'), id === 'document' ? import('./live/own.ts') : import('./groups/file.ts')])
        : id === 'sheet' || id === 'group-sheet' ? Promise.all([import('./sheets/editor.ts'), id === 'sheet' ? import('./live/own.ts') : import('./groups/file.ts')])
          : id === 'form' || id === 'group-form' ? Promise.all([import('./forms/editor.ts'), id === 'form' ? import('./live/own.ts') : import('./groups/file.ts')])
            : id === 'deck' || id === 'group-deck' ? Promise.all([import('./decks/editor.ts'), id === 'deck' ? import('./live/own.ts') : import('./groups/file.ts')])
              : import('./home.ts')
);

async function showApp(page: PageId, session: OAuthSession) {
  // Signed in only to answer a form: AT Drive itself needs its permissions.
  if (!await hasDriveAccess(session)) {
    showSignIn({ notice: 'forms-only' });
    return;
  }

  const store = new DocsStore(session);
  // Settings decide the theme and which alpha and beta features show.
  readAhead(store, page);
  let changed = false, off = false;
  const [profile] = await Promise.all([
    profileFor(session.did),
    // Settings shows them, so there they have to be right.
    page === 'settings' ? loadSettings(store) : openSettings(store, (now, before) => {
      changed = !sameFeatures(now, before);
      // An editor may have something in it by now, so it's left as it is.
      const shown = pageShown() ?? page;
      if (changed && (off || (inShell(shown) && !isEditor(shown)))) window.location.reload();
    }),
  ]);
  if (await askForDeckAccess(store)) return;
  const accountLabel = profile.handle ? `@${profile.handle}` : session.did;
  const onSignOut = () => { clearDrafts(session.did); void signOut(session).then(() => window.location.assign('/')); };
  const profileParts = { store, avatarUrl: profile.avatar, accountLabel, onSignOut };
  const common = { ...profileParts, root };

  // Your own file may be open on another device too.
  const openYours = async <T extends Shape>(kind: OwnKind, rkey: string) => (await import('./live/own.ts')).openOwn<T>(store, kind, rkey);
  if (page === 'new') {
    const { mountNewPage } = await import('./newPage.ts');
    mountNewPage(common);
    return;
  }
  // A feature that's switched off is hidden: its pages say where to turn it on.
  // A document shared with you opens whether or not you use groups.
  const feature = SHARED_DOCUMENT_ROUTE.test(here()) ? undefined : PAGE_FEATURES[page]?.find((id) => !featureOn(id));
  if (feature) {
    if (changed) { window.location.reload(); return; }
    off = true;
    const { mountFeatureOff } = await import('./settings.ts');
    mountFeatureOff(root, feature);
    return;
  }
  if (page === 'live-admin') {
    const { mountLiveAdmin } = await import('./live/admin.ts');
    await mountLiveAdmin(common);
    return;
  }
  const template = templateRoute(here());
  if (template) {
    const rkey = checkedKey(template.rkey);
    if (!rkey) return;
    if (template.view === 'own') {
      const { mountTemplate } = await import('./templates/page.ts');
      await mountTemplate({ root, store, kind: template.kind, rkey });
    } else if (template.kind === 'document') {
      const { mountEditor } = await import('./editor/index.ts');
      await mountEditor({ ...common, rkey, template: true });
    } else if (template.kind === 'sheet') {
      const { mountSheetEditor } = await import('./sheets/editor.ts');
      await mountSheetEditor({ ...common, rkey, template: true });
    } else if (template.kind === 'deck') {
      const { mountDeckEditor } = await import('./decks/editor.ts');
      await mountDeckEditor({ ...common, rkey, template: true });
    } else {
      const { mountFormEditor } = await import('./forms/editor.ts');
      await mountFormEditor({ ...common, rkey, template: true });
    }
    return;
  }
  // The pages that are gone between without a page load.
  const loaded = pageLife();
  let listsAgain = () => {};
  let listsWith = currentSettings();
  // A file being imported, for the editor of the new file it goes into.
  let importing: { path: string; file: File } | undefined;
  const openWith = (id: PageId, path: string, file: File) => {
    // Kept from going by a page load, which would lose the file.
    void pageHtml(id).then(() => { importing = { path, file }; goTo(path); }, (error) => toast(`The file couldn't be imported: ${errorMessage(error)}`));
  };
  const openEditor = async (id: PageId, common: typeof profileParts & { root: HTMLElement }) => {
    // The one that was loaded has been asked for, above.
    if (pageLife() !== loaded) readAhead(store, id);
    // What was set for the last one, and asked for and never read.
    pageLife().onEnd(() => { store.awaitBlobs = false; store.forgetAhead(); });
    const importFile = importing?.path === here() ? importing.file : undefined;
    importing = undefined;
    if (importFile) {
      // The "Importing…" screen is a <template> in the file-list pages' HTML.
      const screen = document.querySelector<HTMLTemplateElement>('template#importing');
      if (screen) root.replaceChildren(screen.content.cloneNode(true));
    }
    if (id === 'document') {
      const rkey = recordKey(DOCUMENT_ROUTE);
      if (!rkey) return;
      const [{ mountEditor }, own] = await Promise.all([import('./editor/index.ts'), openYours<DocShape>('document', rkey)]);
      await mountEditor({ ...common, rkey, importFile, own });
    } else if (id === 'sheet') {
      const rkey = recordKey(SHEET_ROUTE);
      if (!rkey) return;
      const [{ mountSheetEditor }, own] = await Promise.all([import('./sheets/editor.ts'), openYours<SheetShape>('sheet', rkey)]);
      await mountSheetEditor({ ...common, rkey, importFile, own });
    } else if (id === 'deck') {
      const rkey = recordKey(DECK_ROUTE);
      if (!rkey) return;
      const [{ mountDeckEditor }, own] = await Promise.all([import('./decks/editor.ts'), openYours<DeckShape>('deck', rkey)]);
      await mountDeckEditor({ ...common, rkey, importFile, own });
    } else if (id === 'form') {
      const rkey = recordKey(FORM_ROUTE);
      if (!rkey) return;
      const [{ mountFormEditor }, own] = await Promise.all([import('./forms/editor.ts'), openYours<FormShape>('form', rkey)]);
      await mountFormEditor({ ...common, rkey, own });
    } else {
      const { mountGroupFile } = await import('./groups/file.ts');
      await mountGroupFile(common);
      return;
    }
    void import('./live/own.ts').then(({ backInPlace }) => backInPlace());
  };
  const mount = async (id: PageId, into: HTMLElement) => {
    root = into;
    const common = { ...profileParts, root };
    if (isEditor(id)) { await openEditor(id, common); return; }
    if (id === 'settings') {
      const { mountSettings } = await import('./settings.ts');
      // Only Coffee & Code accounts can have Google or GitHub linked to them.
      const server = await session.getTokenInfo(false).then((info) => info.aud.replace(/\/$/, ''), () => '');
      mountSettings({ ...common, handle: profile.handle, displayName: profile.displayName, linkDid: server === PDS_URL ? session.did : undefined });
      return;
    }
    if (id === 'groups' || id === 'group') {
      const { mountGroups, mountGroup } = await import('./groups/pages.ts');
      await (id === 'groups' ? mountGroups(common) : mountGroup(common));
      return;
    }
    listsWith = currentSettings();
    const { mountHome } = await import('./home.ts');
    // Import opens a new file here, where the editor can be handed what's in it.
    const importer = (kind: PageId, pathTo: (rkey: string) => string) => (file: File, folder?: string) => {
      const rkey = createTid();
      if (folder) rememberNewDocumentFolder(rkey, folder);
      openWith(kind, pathTo(rkey), file);
    };
    await mountHome({
      ...common,
      onMount: (again) => { listsAgain = again; },
      onImport: importer('document', documentPath),
      onImportSheet: importer('sheet', sheetPath),
      onImportDeck: importer('deck', deckPath),
    });
  };
  const starting = startShell(page, {
    mount: async (id, into) => {
      if (id === 'settings') checkSettings(store, () => window.location.reload());
      await mount(id, into);
    },
    // The lists were made with the features that were on.
    // A document shared with you opens whether or not you use groups.
    may: (id, pathname) => (SHARED_DOCUMENT_ROUTE.test(pathname) || !PAGE_FEATURES[id]?.some((need) => !featureOn(need))) && (!isFileList(id) || sameFeatures(listsWith, currentSettings())),
    soon: (id) => { void Promise.all([pageHtml(id), loadCode(id)]).catch(() => { /* asked for again when it's opened */ }); },
    back: () => { root = document.getElementById('app')!; listsAgain(); },
  });
  // The others, so they open at once.
  const others = () => window.setTimeout(() => {
    const ids: PageId[] = ['all', 'settings', 'document', 'sheet', 'form', 'deck', ...(featureOn('groups') ? ['groups', 'group', 'group-document', 'group-sheet', 'group-form', 'group-deck'] as const : [])];
    for (const id of ids) if (id !== page && !PAGE_FEATURES[id]?.some((need) => !featureOn(need))) void pageHtml(id).catch(() => { /* asked for again when it's opened */ });
    // An editor's code is more, so that waits for a sign that it's wanted (shell.ts).
    for (const id of ids) if (!isEditor(id)) void loadCode(id).catch(() => { /* the same */ });
  }, 300);
  await starting;
  others();
  keepApp(loadNext);
}

// A file served on its owner's own domain. There's no signing in there (that
// only works on the app's own address), and the path doesn't say whose file it
// is: the Worker does, in the page.
async function showOnDomain({ kind, did, rkey, app }: DomainPage) {
  if (kind === 'sheet') {
    const { mountSharedSheet } = await import('./sheets/shared.ts');
    await mountSharedSheet({ root, did, rkey });
  } else if (kind === 'deck') {
    const { mountSharedDeck } = await import('./decks/shared.ts');
    await mountSharedDeck({ root, did, rkey });
  } else {
    const { mountShared } = await import('./shared.ts');
    await mountShared({ root, did, rkey });
  }
  // The page's links to the rest of the app lead back to it.
  document.querySelectorAll<HTMLAnchorElement>('a[href^="/"]:not([href^="//"])').forEach((link) => {
    link.href = `${app}${link.getAttribute('href')}`;
  });
}

export async function boot(page: PageId) {
  const domain = document.getElementById('docs-domain');
  if (domain) {
    await showOnDomain(JSON.parse(domain.textContent!) as DomainPage);
    return;
  }
  // Nobody is signed in to a demo, whoever is signed in here.
  if (isDemo(page)) {
    const { mountDemo } = await import('./demo/index.ts');
    await mountDemo(page, root);
    return;
  }
  // The link preview screenshot never signs in.
  if (isShared(page) && new URLSearchParams(window.location.search).get('view') === 'og') {
    await showShared(page);
    return;
  }
  // Making an account after Google or GitHub: nobody is signed in yet.
  if (page === 'signup') {
    const { mountSignUp } = await import('./signup.ts');
    await mountSignUp(root);
    return;
  }
  // Back from Google, GitHub or sign-up: go on to sign in to that account,
  // whoever is signed in here now.
  if (page === 'login' && new URLSearchParams(window.location.search).has('handoff')) {
    showSignIn();
    await resumeHandoff(root);
    return;
  }
  let signedIn = false;
  try {
    const { session, returnTo, failed, notice } = await initAuth();
    if (!session) {
      if (isShared(page)) { await showShared(page); return; }
      if (page === 'respond') { await showRespond(); return; }
      if (page === 'login') { showSignIn(); return; }
      goToSignIn();
      return;
    }
    const problem = notice ?? (failed && `Signing in again didn't work: ${failed}`);
    if (problem) { try { sessionStorage.setItem(FAILED_KEY, problem); } catch { /* best effort */ } }
    if (returnTo) {
      // Back from signing in (always at /app): go where the sign-in was headed.
      const target = safeNext(returnTo);
      if (target !== here()) { window.location.replace(target); return; }
      window.history.replaceState(null, '', target);
    } else if (page === 'login') {
      // Already signed in on the sign-in page: go where it was headed. But a
      // sign-in made only to answer a form can't open AT Drive, so going there
      // would come straight back here: ask for the full one.
      const target = loginTarget(window.location.search, window.location.origin);
      if (target.authType === 'full' && !await hasDriveAccess(session)) { showSignIn({ notice: 'forms-only' }); return; }
      window.location.replace(target.next);
      return;
    } else {
      // Drop any OAuth callback parameters, keeping the page's own (?tab=…).
      const search = withoutOAuthParams(window.location.search);
      if (search !== window.location.search) window.history.replaceState(null, '', `${here()}${search}${window.location.hash}`);
    }
    sayFailedSignIn();
    signedIn = true;
    if (isShared(page)) { await showShared(page, session); return; }
    if (page === 'respond') { await showRespond(session); return; }
    await showApp(page, session);
  } catch (error) {
    // A shared document is readable whether or not sign-in works.
    if (isShared(page)) { await showShared(page); return; }
    if (page === 'respond') { await showRespond(undefined, `Sign-in failed: ${errorMessage(error)}`); return; }
    // The app itself opens from the device (serviceWorker.ts), but not much else.
    if (!navigator.onLine) {
      toast('You\'re offline. AT Drive needs a connection to open your files.', { label: 'Try again', run: () => window.location.reload() });
      window.addEventListener('online', () => window.location.reload(), { once: true });
      return;
    }
    // A mistake in the page itself. The sign-in page would only send someone
    // who's signed in back here, over and over.
    if (signedIn && (error instanceof TypeError || error instanceof ReferenceError)) {
      console.error(error);
      toast(`This page couldn't open: ${errorMessage(error)}`, { label: 'Try again', run: () => window.location.reload() });
      return;
    }
    // From the sign-in that failed, keep where it was headed.
    showSignIn({ message: `Sign-in failed: ${errorMessage(error)}` }, failedSignInFrom(error));
  }
}
