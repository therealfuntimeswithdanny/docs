// The log of what was sent to forms that hide their scores, as the app and the
// Worker both name it. Each call is signed by the caller's own account (atproto
// service auth), for one of these methods and this service.

export const LOG_SEND = 'cc.coffeencode.drive.logFormResponse';
export const LOG_MANAGE = 'cc.coffeencode.drive.manageFormLog';
export const LOG_SERVICE = 'docs_forms';
export const logAudience = (origin: string) => `did:web:${new URL(origin).host}#${LOG_SERVICE}`;
export const logPath = (owner: string, form: string) => `/api/form-log/${encodeURIComponent(owner)}/${encodeURIComponent(form)}`;

export type LogEntry = { id: number; respondent: string; response: string; cid: string; record: unknown; at: number };
// Entries come this many at a time, or fewer if they're large.
export const LOG_PAGE = 50;
export const LOG_PAGE_BYTES = 5_000_000;
