// The app lives under /app; the site root is the landing page.
export const APP_PATH = '/app';
export const documentPath = (rkey: string) => `${APP_PATH}/document/${encodeURIComponent(rkey)}`;
export const DOCUMENT_ROUTE = /^\/app\/document\/([^/]+)\/?$/;
