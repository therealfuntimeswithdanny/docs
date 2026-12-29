// Notifications in the app: someone shared a document with you, added you to a
// group, or something about live editing hours or custom domains. The server (src/worker/notices.ts)
// knows who, which and when, but not what anything is called: your app looks
// that up when you open the bell (src/client/notices/bell.ts).

export const NOTICES_API = '/api/notices';
export const sentNoticePath = (key: string, did?: string) => `${NOTICES_API}/sent/${encodeURIComponent(key)}${did ? `/${encodeURIComponent(did)}` : ''}`;
export const blockPath = (did: string) => `${NOTICES_API}/blocked/${encodeURIComponent(did)}`;

export type ShareKind = 'document' | 'group';
// Those ending in `-asked` are only for whoever runs the site.
export type LimitKind = 'hours-asked' | 'hours-given' | 'hours-declined' | 'domains-asked' | 'domains-given' | 'domains-declined';
export type NoticeKind = ShareKind | LimitKind;
// `from` is left out when it's from AT Drive itself. `hours` is how many hours,
// or domains.
export type Notice = { id: number; kind: NoticeKind; from?: string; key?: string; hours?: number; at: number; seen: boolean };
export type Notices = { unseen: number; notices: Notice[]; blocked: string[] };

// As many as the bell lists, and how long they're kept.
export const MAX_LISTED = 30;
export const KEEP_NOTICES_MS = 90 * 24 * 60 * 60_000;
// A group can have 100 people, so this is above that.
export const MAX_SENT_A_DAY = 200;
