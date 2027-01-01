// Editing a group's document together. What people type goes through one
// Durable Object per group (src/worker/liveGroup.ts), which puts it in order and
// passes it on. It never sees the text: everything is encrypted here with a key
// that lives in the group's own record, which only members can read.
//
// This module is what the app and the Worker agree on: the messages, the limits
// and the encryption.

// Goes up when the messages change: a page from before that is asked to reload.
// 2: a large spreadsheet's snapshot is compressed, and they have charts.
export const LIVE_VERSION = 2;
// The WebSocket protocol the server answers with. The caller's token is offered
// next to it, as a browser can't send headers with a WebSocket, and an address
// can end up in logs.
export const LIVE_PROTOCOL = 'atdrive.live';
// The one method (atproto service auth) for joining, members and the admin page.
export const LIVE_METHOD = 'cc.coffeencode.drive.liveEditing';

export const livePath = (owner: string, group: string, file?: string) =>
  `/api/live/${encodeURIComponent(owner)}/${encodeURIComponent(group)}${file ? `/${encodeURIComponent(file)}` : ''}`;
// The room for a file of your own, that nobody else is in: only you, on more
// than one device or in more than one tab (src/client/live/own.ts).
export const ownRoom = (file: string) => `own.${file}`;
// For an Atmosphere Group: who may edit, which it says itself when it's set up,
// and a pass to read who's in it, from anyone who is.
export const liveEditorsPath = (group: string, key: string) => `${livePath(group, key)}/editors`;
export const liveRosterPath = (group: string, key: string) => `${livePath(group, key)}/roster`;
export const isOwnRoom = (group: string) => group.startsWith('own.');
export const LIVE_STATUS_PATH = '/api/live';
export const LIVE_REQUEST_PATH = '/api/live/request';
export const LIVE_ADMIN_API = '/api/live-admin';
export const LIVE_ADMIN_PATH = '/app/live-admin';

// The longest a message's encrypted part may be, in characters. A document is
// at most 140 KB when saved, and a spreadsheet, compressed, under 1 MB.
export const MAX_DATA = 1_500_000;
// The same for a save's time, which is short.
export const MAX_TIME_DATA = 2_000;
// The most one group's object keeps, in bytes. Far more than it needs: each
// document has a snapshot and its latest changes there, and no images.
export const MAX_STORED = 50_000_000;
export const PING = 'ping', PONG = 'pong';
export const PING_MS = 25_000;
// How often whoever saves does, while there are changes.
export const AUTOSAVE_MS = 15_000;
// How long an unsaved change waits before someone else may take over saving.
export const CLAIM_MS = 45_000;
// Kept after the last editor leaves: a while in case they come straight back,
// and longer when something wasn't saved.
export const KEEP_SAVED_MS = 10 * 60_000;
export const KEEP_UNSAVED_MS = 7 * 24 * 60 * 60_000;
// A file of your own, open on more than one device (src/client/live/own.ts).
// How long a page opening one waits for the server before going ahead alone, and
// for the page that has it open already to save.
export const OWN_ARRIVE_MS = 2500;
export const OWN_CLEAR_MS = 8000;
// Alone again for this long, and with nothing typed for this long, it goes back
// to saving by itself: staying costs hours. The same if it can't reconnect.
export const OWN_ALONE_MS = 60_000;
export const OWN_IDLE_MS = 90_000;
export const OWN_LOST_MS = 45_000;
// Once live editing stops, how long there is to save.
export const ENDING_MS = 30_000;
// A new snapshot after this many changes; this many are kept for reconnecting.
export const SNAPSHOT_EVERY = 200;
export const KEEP_ENTRIES = 500;

// What Workers Paid includes each month is 400,000 GB-s, and an object counts
// as 0.125 GB, so about 888 hours. Requests: 1 million, with 20 messages to one.
export const INCLUDED_HOURS = Math.floor(400_000 / 0.125 / 3600);
export const DEFAULT_CAP_HOURS = 800;
export const MAX_MESSAGES = 15_000_000;
// What each person gets a month, until the admin page sets another default, or a
// limit of someone's own. The landing, pricing and help pages say it too. Sending
// more messages than this in an hour, far more than people writing do, counts as
// more time, so one account can't use up everyone's.
export const DEFAULT_USER_HOURS = 6;
export const MESSAGES_PER_HOUR = 100_000;
// Asking for more, in Settings.
export const MAX_ASK_HOURS = 500;
export const MAX_NOTE = 300;
// How much use an object adds up before it's added to the month's.
export const REPORT_USE_S = 60;
// Months are in UTC. A new one starts everyone from nothing.
export const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);
export const monthAfter = (month: string) => { const [year, number] = month.split('-').map(Number); return new Date(Date.UTC(year, number, 1)); };

// What Settings shows someone: the hours they've used and have, whether
// everyone's together are used up, and what they asked for. `admin`: they run
// the site, and this many people are waiting for an answer.
export type LiveStatus = {
  month: string; seconds: number; hours: number; everyone: boolean;
  request?: { hours: number; askedAt: number; declined: boolean };
  admin?: { waiting: number };
};
// And the admin page. `each` is the default, and `hours` is only there for people
// with a limit of their own.
export type LiveOverview = {
  month: string; cap: number; included: number; each: number; seconds: number; messages: number; maxMessages: number;
  requests: Array<{ did: string; hours: number; note: string; askedAt: number; seconds: number; has: number }>;
  people: Array<{ did: string; seconds: number; hours?: number }>;
};

export type LiveRole = 'editor' | 'viewer';
// `solo`: a page with the file to itself. It's only here to hear of others, and
// is passed over by everything that's about editing together.
export type Person = { id: string; did: string; role: LiveRole; solo?: true };
export type Entry = { seq: number; by: string; data: string };
// Why editing stops. For `cap` and `withdrawn` there's a moment to save first.
export type EndReason = 'cap' | 'withdrawn' | 'removed' | 'role' | 'deleted' | 'group-deleted';
export const hasTimeToSave = (why: EndReason) => why === 'cap' || why === 'withdrawn';

// A file being edited. `head` is the number of changes so far; `savedSeq` how
// many of them are in the saved copy (-1: it has never been saved).
export type SessionInfo = {
  epoch: string; keyId: string; head: number; savedSeq: number;
  // The saved copy's time, and that of a save that was started, encrypted.
  saved?: { seq: number; data: string }; saving?: { seq: number; data: string };
};
export type SessionStart = SessionInfo & { snapshot?: { seq: number; data: string }; entries: Entry[] };

export type ToServer =
  | { t: 'init'; epoch: string; keyId: string; snapshot: string; fresh: boolean }
  | { t: 'steps'; epoch: string; after: number; data: string }
  // `quiet`: not for viewers, as whoever made the group or shared the file wants.
  // `all`: for them all the same, as it says that someone is presenting.
  | { t: 'cursor'; data: string; quiet?: boolean; all?: boolean }
  // Only from them: that's been turned on or off.
  | { t: 'quiet'; on: boolean }
  | { t: 'saving' | 'saved'; epoch: string; seq: number; data: string }
  | { t: 'snapshot'; epoch: string; seq: number; data: string }
  | { t: 'claim' } | { t: 'save-please' }
  // Something for the other editors that isn't a change to the file, encrypted.
  | { t: 'note'; data: string }
  | { t: 'reset'; epoch: string } | { t: 'deleted' };

// `left`: only for a page on its own. An earlier session has changes that were
// never saved.
export type FromServer =
  | { t: 'hello'; v: number; you: string; people: Person[]; lead?: string; session?: SessionStart; resumed: boolean; quiet?: boolean; left?: true }
  | { t: 'session'; session: SessionStart }
  | { t: 'steps'; epoch: string; seq: number; by: string; data: string }
  | { t: 'refused'; head: number }
  | { t: 'cursor'; id: string; by: string; data: string }
  | { t: 'quiet'; on: boolean }
  | { t: 'people'; people: Person[]; lead?: string }
  | { t: 'saving' | 'saved'; epoch: string; seq: number; data: string; id: string }
  | { t: 'save-refused' } | { t: 'save-please' }
  | { t: 'note'; by: string; data: string }
  | { t: 'gone' }
  | { t: 'ending'; why: EndReason };

// --- Keys ---
// Made by the group's creator, newest first. A new one is added when someone is
// removed; older ones stay for documents still being edited with them.
export type LiveKey = { id: string; key: string };
export const MAX_KEYS = 5;
const KEY_TEXT = /^[A-Za-z0-9_-]{43}$/, KEY_ID = /^[A-Za-z0-9_-]{8,32}$/;

const toText = (bytes: Uint8Array) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
const toBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const urlSafe = (text: string) => text.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomId = (bytes = 12) => urlSafe(toText(crypto.getRandomValues(new Uint8Array(bytes))));

export const newKey = (): LiveKey => ({ id: randomId(), key: randomId(32) });
export const withNewKey = (keys: LiveKey[]) => [newKey(), ...keys].slice(0, MAX_KEYS);
export function liveKeysFrom(value: unknown): LiveKey[] {
  const keys = (value as { keys?: unknown } | undefined)?.keys;
  if (!Array.isArray(keys)) return [];
  return keys.flatMap((k: { id?: unknown; key?: unknown }) => (typeof k?.id === 'string' && KEY_ID.test(k.id) && typeof k.key === 'string' && KEY_TEXT.test(k.key) ? [{ id: k.id, key: k.key }] : [])).slice(0, MAX_KEYS);
}

// Encrypts and decrypts for one editing session of one file. What a message is
// (its kind, place in the order and author) is bound to it, so the server
// can't pass one off as another, out of order or as someone else's.
export class Sealer {
  private readonly key: CryptoKey;
  private readonly about: string;
  private constructor(key: CryptoKey, about: string) { this.key = key; this.about = about; }

  static async make({ key }: LiveKey, owner: string, group: string, file: string, epoch: string): Promise<Sealer> {
    const about = JSON.stringify([owner, group, file, epoch]);
    const base = await crypto.subtle.importKey('raw', toBytes(key), 'HKDF', false, ['deriveKey']);
    const derived = await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('atdrive live 1'), info: new TextEncoder().encode(about) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
    return new Sealer(derived, about);
  }

  private bound(what: Array<string | number>) { return new TextEncoder().encode(JSON.stringify([this.about, ...what])); }

  async seal(what: Array<string | number>, value: unknown): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: this.bound(what) }, this.key, new TextEncoder().encode(JSON.stringify(value))));
    const all = new Uint8Array(iv.length + sealed.length);
    all.set(iv);
    all.set(sealed, iv.length);
    return toText(all);
  }

  async open<T>(what: Array<string | number>, data: string): Promise<T> {
    const all = toBytes(data);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: this.bound(what) }, this.key, all.subarray(12));
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  }
}

// What each kind of message is bound to.
export const bound = {
  steps: (after: number, by: string) => ['steps', after, by],
  snapshot: (seq: number) => ['snapshot', seq],
  save: (seq: number) => ['save', seq],
  cursor: (by: string) => ['cursor', by],
  note: (by: string) => ['note', by],
};
