import { SHARED_ROUTE } from './share.ts';
import { SHARED_SHEET_ROUTE } from './sheetShare.ts';
import { SHARED_TEMPLATE_ROUTE, TEMPLATE_EDIT_ROUTE, TEMPLATE_ROUTE } from './templates.ts';

// The app's pages. Each one is its own hand-edited HTML file (public/app.html,
// or public/app/{id}.html) that loads its own script (src/client/pages/{id}.ts,
// built to /assets/pages/{id}.js). The URLs are unchanged: the Worker
// maps a request path to the page's file (see worker/routes.ts), and a page
// that stands for many paths (an editor, a folder) reads its record key from
// the URL.

export type PageId =
  | 'all' | 'docs' | 'folders' | 'sheets' | 'forms' | 'settings' | 'login'
  | 'document' | 'sheet' | 'form' | 'respond' | 'shared-document' | 'shared-sheet'
  | 'template' | 'template-edit' | 'shared-template';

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
  { id: 'login', title: 'Sign in – AT Drive: Docs', bodyClass: 'app-shell' },
  { id: 'document', title: 'AT Drive: Docs', bodyClass: 'app-shell is-editor' },
  { id: 'sheet', title: 'AT Drive: Sheets', bodyClass: 'app-shell is-editor is-sheet' },
  { id: 'form', title: 'AT Forms', bodyClass: 'app-shell is-form' },
  { id: 'respond', title: 'AT Forms', bodyClass: 'app-shell' },
  { id: 'shared-document', title: 'AT Drive: Docs', bodyClass: 'app-shell' },
  { id: 'shared-sheet', title: 'AT Drive: Sheets', bodyClass: 'app-shell' },
  { id: 'template', title: 'Template – AT Drive: Docs', bodyClass: 'app-shell is-shared' },
  { id: 'template-edit', title: 'Edit template – AT Drive: Docs', bodyClass: 'app-shell is-editor' },
  { id: 'shared-template', title: 'Template – AT Drive: Docs', bodyClass: 'app-shell is-shared' },
];

// Where a page's HTML is served: /app for the first page, /app/{id} for the rest.
export const pageAsset = (id: PageId) => (id === 'all' ? '/app' : `/app/${id}`);
export const pageFile = (id: PageId) => (id === 'all' ? 'app.html' : `app/${id}.html`);
export const pageScript = (id: PageId) => `/assets/pages/${id}.js`;

const RESPOND = /^\/app\/forms\/did:[a-z]+:[a-zA-Z0-9._:%-]+\/[^/]+\/?$/;

// Which page answers a path, if it is a path of the app. The shared
// document, spreadsheet, template and form-answer paths (which have a DID and a record
// key) are checked before the one-key editor paths.
export function pageFor(pathname: string): PageId | undefined {
  if (SHARED_ROUTE.test(pathname)) return 'shared-document';
  if (SHARED_SHEET_ROUTE.test(pathname)) return 'shared-sheet';
  if (SHARED_TEMPLATE_ROUTE.test(pathname)) return 'shared-template';
  if (RESPOND.test(pathname)) return 'respond';
  if (/^\/app\/?$/.test(pathname)) return 'all';
  if (/^\/app\/docs\/?$/.test(pathname)) return 'docs';
  if (/^\/app\/folders(?:\/[^/]+)?\/?$/.test(pathname)) return 'folders';
  if (/^\/app\/sheets\/?$/.test(pathname)) return 'sheets';
  if (/^\/app\/forms\/?$/.test(pathname)) return 'forms';
  if (/^\/app\/settings\/?$/.test(pathname)) return 'settings';
  if (/^\/app\/login\/?$/.test(pathname)) return 'login';
  if (/^\/app\/document\/[^/]+\/?$/.test(pathname)) return 'document';
  if (/^\/app\/sheets\/[^/]+\/?$/.test(pathname)) return 'sheet';
  if (/^\/app\/forms\/[^/]+\/?$/.test(pathname)) return 'form';
  if (TEMPLATE_EDIT_ROUTE.test(pathname)) return 'template-edit';
  if (TEMPLATE_ROUTE.test(pathname)) return 'template';
  return undefined;
}
