import { MARKET_PATH } from '../shared/market.ts';

// The app lives under /app; the site root is the landing page. Each kind of
// page is its own HTML file (src/shared/pages.ts); the patterns here read the
// record key from the address inside the page that stands for many paths.
export const APP_PATH = '/app';
export const LOGIN_PATH = '/app/login';
// The New page: pick a document, spreadsheet, form or presentation to start (not under /app).
export const NEW_PATH = '/new';
export const documentPath = (rkey: string) => `${APP_PATH}/document/${encodeURIComponent(rkey)}`;
export const DOCUMENT_ROUTE = /^\/app\/document\/([^/]+)\/?$/;

// Settings: /app/settings (account, theme, alpha and beta features).
export const SETTINGS_PATH = `${APP_PATH}/settings`;

// Only paths inside the app, and /new (not the sign-in page), are allowed as a return
// address, so a crafted ?next= can't send anyone off-site.
export function safeNext(value: string | null | undefined): string {
  if (!value) return APP_PATH;
  const path = value.split(/[?#]/)[0];
  if (path === NEW_PATH || path === MARKET_PATH) return value;
  if (!value.startsWith(`${APP_PATH}/`)) return APP_PATH;
  return path === LOGIN_PATH || path === `${LOGIN_PATH}/` ? APP_PATH : value;
}

// The sign-in page takes:
// - ?redirectUrl= where to go once signed in: a path in the app, or a full URL
//   on this origin (?next= still works too). Anything else goes to /app.
// - ?authType= what to ask for: "full" (the default) is all of AT Drive;
//   "forms" only what answering a form needs (see RESPONDENT_SCOPE).
export type AuthType = 'full' | 'forms';

export function safeRedirect(value: string | null | undefined, origin: string): string {
  if (!value) return APP_PATH;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) return APP_PATH;
    return safeNext(`${url.pathname}${url.search}${url.hash}`);
  } catch {
    return APP_PATH;
  }
}

export function loginTarget(search: string, origin: string): { next: string; authType: AuthType } {
  const params = new URLSearchParams(search);
  return {
    next: safeRedirect(params.get('redirectUrl') ?? params.get('next'), origin),
    authType: params.get('authType') === 'forms' ? 'forms' : 'full',
  };
}

export function loginPath(next: string, authType: AuthType = 'full'): string {
  const params = new URLSearchParams();
  if (next !== APP_PATH) params.set('redirectUrl', next);
  if (authType !== 'full') params.set('authType', authType);
  const query = params.toString();
  return query ? `${LOGIN_PATH}?${query}` : LOGIN_PATH;
}

// What the authorization server adds to the address it sends you back to.
const OAUTH_CALLBACK_PARAMS = ['code', 'state', 'iss', 'error', 'error_description', 'error_uri'];

// `search` without the OAuth callback parameters, keeping the page's own.
export function withoutOAuthParams(search: string): string {
  const params = new URLSearchParams(search);
  for (const name of OAUTH_CALLBACK_PARAMS) params.delete(name);
  const query = params.toString();
  return query ? `?${query}` : '';
}

// /app lists everything; /app/docs lists just the documents.
export const DOCS_PATH = `${APP_PATH}/docs`;
export const DOCS_ROUTE = /^\/app\/docs\/?$/;

// The Folders tab: /app/folders is the top level, /app/folders/{rkey} one folder.
export const FOLDERS_PATH = `${APP_PATH}/folders`;
export const folderPath = (rkey?: string) => (rkey ? `${FOLDERS_PATH}/${encodeURIComponent(rkey)}` : FOLDERS_PATH);
export const FOLDERS_ROUTE = /^\/app\/folders(?:\/([^/]+))?\/?$/;

// A new document started inside a folder learns its folder from here (the
// sign-in flow drops query strings, so it can't ride in the URL).
const newFolderKey = (rkey: string) => `docs:new-folder:${rkey}`;
export function rememberNewDocumentFolder(rkey: string, folder: string) {
  try { sessionStorage.setItem(newFolderKey(rkey), folder); } catch { /* best effort */ }
}
export function takeNewDocumentFolder(rkey: string): string | undefined {
  try {
    const folder = sessionStorage.getItem(newFolderKey(rkey)) || undefined;
    sessionStorage.removeItem(newFolderKey(rkey));
    return folder;
  } catch { return undefined; }
}

// Spreadsheets (AT Drive: Sheets): /app/sheets lists them, /app/sheets/{rkey}
// opens one. Shared ones are /app/sheets/{did}/{rkey} (see shared/sheetShare.ts).
export const SHEETS_PATH = `${APP_PATH}/sheets`;
export const sheetPath = (rkey: string) => `${SHEETS_PATH}/${encodeURIComponent(rkey)}`;
export const SHEET_ROUTE = /^\/app\/sheets\/([^/]+)\/?$/;
export const SHEETS_ROUTE = /^\/app\/sheets\/?$/;

// Forms (AT Forms): /app/forms lists them, /app/forms/{rkey} opens one in the
// editor, and /app/forms/{did}/{rkey} is the page people answer it on.
export const FORMS_PATH = `${APP_PATH}/forms`;
export const formPath = (rkey: string) => `${FORMS_PATH}/${encodeURIComponent(rkey)}`;
export const FORM_ROUTE = /^\/app\/forms\/([^/]+)\/?$/;
export const FORMS_ROUTE = /^\/app\/forms\/?$/;
export const respondPath = (did: string, rkey: string) => `${FORMS_PATH}/${did}/${encodeURIComponent(rkey)}`;
export const RESPOND_ROUTE = /^\/app\/forms\/(did:[a-z]+:[a-zA-Z0-9._:%-]+)\/([^/]+)\/?$/;

// Presentations (AT Deck): /app/decks lists them, /app/decks/{rkey} opens one,
// and /app/decks/{did}/{rkey} plays a shared one (see shared/deckShare.ts).
export const DECKS_PATH = `${APP_PATH}/decks`;
export const deckPath = (rkey: string) => `${DECKS_PATH}/${encodeURIComponent(rkey)}`;
export const DECK_ROUTE = /^\/app\/decks\/([^/]+)\/?$/;
export const DECKS_ROUTE = /^\/app\/decks\/?$/;
