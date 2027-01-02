import { SHARED_DECK_ROUTE } from './deckShare.ts';
import { type GroupFileKind, GROUP_FILE_ROUTE, GROUP_ROUTE, GROUPS_ROUTE, SHARED_DOCUMENT_ROUTE } from './groups.ts';
import { SHARED_ROUTE } from './share.ts';
import { SHARED_SHEET_ROUTE } from './sheetShare.ts';
import { type TemplateKind, templateRoute } from './templates.ts';

// The app's pages. Each one is its own hand-edited HTML file (public/app/{id}.html) that loads its own script (/assets/pages/{id}.js,
// which scripts/build.mjs writes from the page's id). The URLs are unchanged: the Worker
// maps a request path to the page's file (see worker/routes.ts), and a page
// that stands for many paths (an editor, a folder) reads its record key from
// the URL.

export type PageId =
  | 'all' | 'docs' | 'folders' | 'sheets' | 'forms' | 'settings' | 'login' | 'signup' | 'new'
  | 'document' | 'sheet' | 'form' | 'respond' | 'shared-document' | 'shared-sheet'
  | 'groups' | 'group' | 'group-document' | 'group-sheet' | 'group-form' | 'live-admin'
  | 'template' | 'template-edit' | 'shared-template'
  | 'sheet-template' | 'sheet-template-edit' | 'shared-sheet-template'
  | 'form-template' | 'form-template-edit' | 'shared-form-template'
  | 'marketplace'
  | 'decks' | 'deck' | 'shared-deck' | 'group-deck'
  | 'deck-template' | 'deck-template-edit' | 'shared-deck-template'
  | DemoPageId;
// An editor to try without signing in (client/demo/).
export type DemoPageId = 'demo-document' | 'demo-sheet' | 'demo-deck' | 'demo-form';
export const isDemo = (id: PageId): id is DemoPageId => id.startsWith('demo-');

export type Page = {
  id: PageId;
  title: string;
  bodyClass: string;
};

export const PAGES: Page[] = [
  { id: 'all', title: 'AT Drive', bodyClass: 'app-shell' },
  { id: 'docs', title: 'AT Drive: Docs', bodyClass: 'app-shell' },
  { id: 'folders', title: 'Folders – AT Drive: Docs', bodyClass: 'app-shell' },
  { id: 'sheets', title: 'AT Drive: Sheets', bodyClass: 'app-shell' },
  { id: 'forms', title: 'AT Forms', bodyClass: 'app-shell' },
  { id: 'settings', title: 'Settings – AT Drive: Docs', bodyClass: 'app-shell' },
  { id: 'login', title: 'Sign in – AT Drive', bodyClass: 'app-shell' },
  { id: 'signup', title: 'Create your account – AT Drive', bodyClass: 'app-shell' },
  { id: 'new', title: 'New – AT Drive', bodyClass: 'app-shell' },
  { id: 'groups', title: 'Groups – AT Drive', bodyClass: 'app-shell' },
  { id: 'group', title: 'Group – AT Drive', bodyClass: 'app-shell' },
  { id: 'group-document', title: 'AT Drive: Docs', bodyClass: 'app-shell' },
  { id: 'group-sheet', title: 'AT Drive: Sheets', bodyClass: 'app-shell' },
  { id: 'group-form', title: 'AT Forms', bodyClass: 'app-shell' },
  { id: 'live-admin', title: 'Live editing – AT Drive', bodyClass: 'app-shell' },
  { id: 'document', title: 'AT Drive: Docs', bodyClass: 'app-shell is-editor' },
  { id: 'sheet', title: 'AT Drive: Sheets', bodyClass: 'app-shell is-editor is-sheet' },
  { id: 'form', title: 'AT Forms', bodyClass: 'app-shell is-form' },
  { id: 'respond', title: 'AT Forms', bodyClass: 'app-shell' },
  { id: 'shared-document', title: 'AT Drive: Docs', bodyClass: 'app-shell' },
  { id: 'shared-sheet', title: 'AT Drive: Sheets', bodyClass: 'app-shell' },
  { id: 'template', title: 'Template – AT Drive: Docs', bodyClass: 'app-shell is-shared' },
  { id: 'template-edit', title: 'Edit template – AT Drive: Docs', bodyClass: 'app-shell is-editor' },
  { id: 'shared-template', title: 'Template – AT Drive: Docs', bodyClass: 'app-shell is-shared' },
  { id: 'sheet-template', title: 'Template – AT Drive: Sheets', bodyClass: 'app-shell is-shared is-shared-sheet' },
  { id: 'sheet-template-edit', title: 'Edit template – AT Drive: Sheets', bodyClass: 'app-shell is-editor is-sheet' },
  { id: 'shared-sheet-template', title: 'Template – AT Drive: Sheets', bodyClass: 'app-shell is-shared is-shared-sheet' },
  { id: 'form-template', title: 'Template – AT Forms', bodyClass: 'app-shell is-respond is-form-template' },
  { id: 'form-template-edit', title: 'Edit template – AT Forms', bodyClass: 'app-shell is-form' },
  { id: 'shared-form-template', title: 'Template – AT Forms', bodyClass: 'app-shell is-respond is-form-template' },
  { id: 'decks', title: 'AT Deck', bodyClass: 'app-shell' },
  { id: 'deck', title: 'AT Deck', bodyClass: 'app-shell is-editor is-deck' },
  { id: 'shared-deck', title: 'AT Deck', bodyClass: 'app-shell' },
  { id: 'group-deck', title: 'AT Deck', bodyClass: 'app-shell' },
  { id: 'deck-template', title: 'Template – AT Deck', bodyClass: 'app-shell is-shared is-shared-deck' },
  { id: 'deck-template-edit', title: 'Edit template – AT Deck', bodyClass: 'app-shell is-editor is-deck' },
  { id: 'shared-deck-template', title: 'Template – AT Deck', bodyClass: 'app-shell is-shared is-shared-deck' },
  { id: 'marketplace', title: 'Template marketplace – AT Drive', bodyClass: 'app-shell' },
  { id: 'demo-document', title: 'Try AT Docs – AT Drive', bodyClass: 'app-shell is-editor' },
  { id: 'demo-sheet', title: 'Try AT Sheets – AT Drive', bodyClass: 'app-shell is-editor is-sheet' },
  { id: 'demo-deck', title: 'Try AT Deck – AT Drive', bodyClass: 'app-shell is-editor is-deck' },
  { id: 'demo-form', title: 'Try AT Forms – AT Drive', bodyClass: 'app-shell is-form' },
];

// The pages that list files (home.ts), which switch between each other without
// a page load.
const FILE_LISTS: PageId[] = ['all', 'docs', 'folders', 'sheets', 'forms', 'decks'];
export const isFileList = (id: PageId | undefined) => id !== undefined && FILE_LISTS.includes(id);

// The asset that holds a page's HTML, and its file under public/. The first
// page is app/all.html, though its URL is /app.
export const pageAsset = (id: PageId) => `/app/${id}`;
export const pageFile = (id: PageId) => `app/${id}.html`;
export const pageScript = (id: PageId) => `/assets/pages/${id}.js`;

// The pages for each kind of template: your own, editing it, and a public one.
export const TEMPLATE_PAGES: Record<TemplateKind, { own: PageId; edit: PageId; shared: PageId }> = {
  document: { own: 'template', edit: 'template-edit', shared: 'shared-template' },
  sheet: { own: 'sheet-template', edit: 'sheet-template-edit', shared: 'shared-sheet-template' },
  form: { own: 'form-template', edit: 'form-template-edit', shared: 'shared-form-template' },
  deck: { own: 'deck-template', edit: 'deck-template-edit', shared: 'shared-deck-template' },
};

// A path the page answers, whichever file or group is in it: for its HTML.
const ANY: Partial<Record<PageId, string>> = { all: '/app', new: '/new', group: '/app/groups/did:web:any/any', document: '/app/document/any', sheet: '/app/sheets/any', form: '/app/forms/any', deck: '/app/decks/any' };
export const pagePath = (id: PageId) => ANY[id] ?? (id.startsWith('group-') ? `/app/groups/did:web:any/any/${id.slice('group-'.length)}/any` : `/app/${id}`);

// The pages kept on the device (client/serviceWorker.ts): the ones someone signed in
// goes between. What's in them doesn't depend on who that is, or on the file.
export const KEPT_PAGES: PageId[] = [
  'all', 'docs', 'folders', 'sheets', 'forms', 'decks', 'settings', 'groups', 'group', 'new',
  'document', 'sheet', 'form', 'deck', 'group-document', 'group-sheet', 'group-form', 'group-deck',
];

const RESPOND = /^\/app\/forms\/did:[a-z]+:[a-zA-Z0-9._:%-]+\/[^/]+\/?$/;

const DEMO_PAGES: Record<string, DemoPageId> = { docs: 'demo-document', sheets: 'demo-sheet', decks: 'demo-deck', forms: 'demo-form' };

// Which page answers a path, if it is a path of the app. The shared
// document, spreadsheet and form-answer paths (which have a DID and a record
// key) are checked before the one-key editor paths.
export function pageFor(pathname: string): PageId | undefined {
  if (GROUPS_ROUTE.test(pathname)) return 'groups';
  if (GROUP_ROUTE.test(pathname)) return 'group';
  const file = GROUP_FILE_ROUTE.exec(pathname);
  if (file) return `group-${file[3] as GroupFileKind}`;
  if (SHARED_DOCUMENT_ROUTE.test(pathname)) return 'group-document';
  if (SHARED_ROUTE.test(pathname)) return 'shared-document';
  if (SHARED_SHEET_ROUTE.test(pathname)) return 'shared-sheet';
  if (SHARED_DECK_ROUTE.test(pathname)) return 'shared-deck';
  if (RESPOND.test(pathname)) return 'respond';
  if (/^\/app\/?$/.test(pathname)) return 'all';
  if (/^\/app\/docs\/?$/.test(pathname)) return 'docs';
  if (/^\/app\/folders(?:\/[^/]+)?\/?$/.test(pathname)) return 'folders';
  if (/^\/app\/sheets\/?$/.test(pathname)) return 'sheets';
  if (/^\/app\/forms\/?$/.test(pathname)) return 'forms';
  if (/^\/app\/decks\/?$/.test(pathname)) return 'decks';
  if (/^\/app\/settings\/?$/.test(pathname)) return 'settings';
  if (/^\/app\/live-admin\/?$/.test(pathname)) return 'live-admin';
  if (/^\/marketplace\/?$/.test(pathname)) return 'marketplace';
  if (/^\/app\/login\/?$/.test(pathname)) return 'login';
  if (/^\/app\/signup\/?$/.test(pathname)) return 'signup';
  if (/^\/new\/?$/.test(pathname)) return 'new';
  if (/^\/app\/document\/[^/]+\/?$/.test(pathname)) return 'document';
  if (/^\/app\/sheets\/[^/]+\/?$/.test(pathname)) return 'sheet';
  if (/^\/app\/forms\/[^/]+\/?$/.test(pathname)) return 'form';
  if (/^\/app\/decks\/[^/]+\/?$/.test(pathname)) return 'deck';
  const demo = /^\/demo\/(docs|sheets|decks|forms)\/?$/.exec(pathname);
  if (demo) return DEMO_PAGES[demo[1]];
  const template = templateRoute(pathname);
  return template && TEMPLATE_PAGES[template.kind][template.view];
}
