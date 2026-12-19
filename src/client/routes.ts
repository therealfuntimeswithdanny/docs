// The app lives under /app; the site root is the landing page.
export const APP_PATH = '/app';
export const LOGIN_PATH = '/app/login';
export const documentPath = (rkey: string) => `${APP_PATH}/document/${encodeURIComponent(rkey)}`;
export const DOCUMENT_ROUTE = /^\/app\/document\/([^/]+)\/?$/;

// Only paths inside the app (and not this page) are allowed as a return
// address, so a crafted ?next= can't send anyone off-site.
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith(`${APP_PATH}/`)) return APP_PATH;
  const path = value.split(/[?#]/)[0];
  return path === LOGIN_PATH || path === `${LOGIN_PATH}/` ? APP_PATH : value;
}

export const loginPath = (next: string) => (next === APP_PATH ? LOGIN_PATH : `${LOGIN_PATH}?next=${encodeURIComponent(next)}`);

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
