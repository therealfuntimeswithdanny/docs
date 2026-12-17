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
