// One of your own files, open on two of your devices or in two tabs: they're
// edited together, like a file shared with someone else, so what you type in one
// shows up in the other and only one of them saves.
//
// Alone, a page keeps a connection open (Watch) that says nothing, so the server
// sleeps and it costs next to nothing, and the page saves by itself. When the
// file is opened somewhere else, that page is told, saves, and loads again to
// join. The other one waits for that. Once one of them is alone again for a
// while, it goes back to saving by itself.
//
// Without a connection, or hours left for it, each page saves by itself after
// looking whether the file has changed (elsewhere.ts).

import type { OAuthSession } from '@atproto/oauth-client-browser';
import {
  type EndReason, type FromServer, LIVE_PROTOCOL, LIVE_VERSION, livePath, OWN_ALONE_MS, OWN_ARRIVE_MS, OWN_CLEAR_MS, OWN_IDLE_MS, OWN_LOST_MS, ownRoom,
  type Person, PING, PONG, randomId,
} from '../../shared/live.ts';
import { toast } from '../dialog.ts';
import { featureOn } from '../features.ts';
import { letGoOnLeaving } from '../groups/lock.ts';
import { DECK_COLLECTION, DOCUMENT_COLLECTION, type DocsStore, FORM_COLLECTION, SHEET_COLLECTION } from '../store.ts';
import { LivePermissionError, liveToken } from './api.ts';
import { endedNotice } from './notice.ts';
import { agree, type Together } from './open.ts';
import { faceIs } from './presence.ts';
import { LiveRefused, LiveSession } from './session.ts';
import type { Kind, Shape } from './turns.ts';
import { everyOnPage, onPage, pageLife } from '../pageLife.ts';

type Rec = Record<string, unknown>;

// What an editor is given for a file of your own: `live` when it's open
// somewhere else too, or `watch` to hear of it when it is.
export type OwnFile<T extends Shape = Shape> = { watch?: Watch; live?: Together<T> };
export type OwnKind = 'document' | 'sheet' | 'deck' | 'form';

const wait = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });
const RETRY_MS = [1000, 3000, 10_000, 30_000, 60_000];
const LOOK_MS = 60_000;

// The same after reloading, so a tab takes the place of its own old connection
// and isn't taken for another one. A copy of the tab has it as well, so it's
// only used by whichever holds it.
let tabId: Promise<string> | undefined;
const thisTab = () => {
  tabId ??= (async () => {
    const KEY = 'docs:live-tab';
    const hold = (id: string) => new Promise<boolean>((resolve) => {
      if (!navigator.locks) { resolve(false); return; }
      void navigator.locks.request(`live-tab:${id}`, { ifAvailable: true }, (lock) => { resolve(Boolean(lock)); return lock ? new Promise<void>(() => {}) : undefined; }).catch(() => resolve(false));
    });
    try {
      const kept = sessionStorage.getItem(KEY);
      if (kept && await hold(kept)) return kept;
      const made = randomId();
      sessionStorage.setItem(KEY, made);
      await hold(made);
      return made;
    } catch { return randomId(); }
  })();
  return tabId;
};

export class Watch {
  // Everyone else who has it open, which is you.
  others: Person[] = [];
  // Changes from an earlier session never got saved.
  left = false;
  onChange: (() => void) | undefined;
  private ws: WebSocket | undefined;
  private over = false;
  private tries = 0;
  private timer: number | undefined;
  private asked = 0;
  private ponged = 0;
  private id = '';
  private first: (() => void) | undefined;
  private readonly session: OAuthSession;
  private readonly file: string;
  private readonly gone = new AbortController();

  private constructor(session: OAuthSession, file: string) { this.session = session; this.file = file; }

  // Nothing back if this can't be used at all. One that couldn't connect yet
  // goes on trying.
  static async arrive(session: OAuthSession, file: string): Promise<Watch | undefined> {
    const watch = new Watch(session, file);
    watch.id = await thisTab();
    const said = new Promise<void>((resolve) => { watch.first = resolve; });
    void watch.connect();
    await Promise.race([said, wait(OWN_ARRIVE_MS)]);
    if (watch.over) return undefined;
    pageLife().onEnd(() => watch.close());
    const { signal } = watch.gone;
    const look = window.setInterval(() => watch.look(), LOOK_MS);
    signal.addEventListener('abort', () => window.clearInterval(look));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') watch.look(); }, { signal });
    window.addEventListener('online', () => { watch.tries = 0; watch.again(0); }, { signal });
    window.addEventListener('pagehide', () => { watch.ws?.close(); }, { signal });
    window.addEventListener('pageshow', (event) => { if (event.persisted) watch.again(0); }, { signal });
    return watch;
  }

  private async connect() {
    try {
      const token = await liveToken(this.session);
      if (this.over) return;
      const url = new URL(livePath(this.session.did, ownRoom(this.file), this.file), window.location.href);
      url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
      url.search = new URLSearchParams({ v: String(LIVE_VERSION), tab: this.id, solo: '1' }).toString();
      const ws = new WebSocket(url, [LIVE_PROTOCOL, token]);
      this.ws = ws;
      ws.onmessage = ({ data }) => { if (this.ws === ws) this.hear(String(data)); };
      ws.onclose = ({ code }) => {
        if (this.ws !== ws || this.over) return;
        this.ws = undefined;
        // Switched off, out of hours, or an old page: it won't change by asking.
        if (code >= 4400 && code !== 4401) { this.close(); return; }
        this.again();
      };
    } catch (error) {
      if (error instanceof LivePermissionError) this.close(); else this.again();
    }
  }
  private again(ms = RETRY_MS[Math.min(this.tries, RETRY_MS.length - 1)]) {
    if (this.over || this.ws) return;
    // The file is opened without waiting for the next try.
    this.first?.();
    window.clearTimeout(this.timer);
    this.tries += 1;
    this.timer = window.setTimeout(() => { if (!this.ws) void this.connect(); }, ms);
  }
  // Whether the connection is still there. The answer doesn't wake the server.
  private look() {
    if (this.over || !this.ws) { this.again(0); return; }
    if (this.ws.readyState !== WebSocket.OPEN) return;
    const ws = this.ws;
    const asked = this.asked = Date.now();
    ws.send(PING);
    window.setTimeout(() => { if (this.ws === ws && this.ponged < asked) { this.ws = undefined; ws.close(); this.again(0); } }, 8000);
  }

  private hear(data: string) {
    if (data === PONG) { this.ponged = Date.now(); return; }
    const message = JSON.parse(data) as FromServer;
    if (message.t !== 'hello' && message.t !== 'people') {
      if (message.t === 'ending' && message.why === 'cap') this.close();
      return;
    }
    if (message.t === 'hello') { this.tries = 0; this.left = message.left === true; }
    this.others = message.people.filter(({ id }) => id !== this.id);
    this.first?.();
    this.onChange?.();
  }

  // Waits for the pages that have it to themselves to save and let go of it.
  async clear(): Promise<void> {
    const before = new Set(this.others.filter(({ solo }) => solo).map(({ id }) => id));
    const until = Date.now() + OWN_CLEAR_MS;
    while (!this.over && Date.now() < until && this.others.some(({ id, solo }) => solo && before.has(id))) await wait(50);
  }

  close() {
    this.over = true;
    this.first?.();
    this.gone.abort();
    window.clearTimeout(this.timer);
    this.ws?.close();
  }
}

// Which kind of file it is, and how its records are read.
type Reading<T extends Shape> = { kind: Kind<T>; collection: string; read: () => Promise<Rec | undefined>; contentOf: (record: Rec | undefined) => T['content'] };
async function readingOf(store: DocsStore, kind: OwnKind, rkey: string): Promise<Reading<Shape>> {
  const of = async (): Promise<unknown> => {
    if (kind === 'sheet') {
      const [{ spreadsheets }, { sheetFrom }, { workbookFrom }] = await Promise.all([import('../sheets/live.ts'), import('../sheets/changes.ts'), import('../sheets/model.ts')]);
      return { kind: spreadsheets, collection: SHEET_COLLECTION, read: () => store.getSheet(rkey), contentOf: (value: Rec | undefined) => sheetFrom({ title: value?.title, ...workbookFrom(value?.workbook) }) };
    }
    if (kind === 'deck') {
      const [{ decks, liveDoc }, { wholeDeck }] = await Promise.all([import('../decks/live.ts'), import('../decks/themes.ts')]);
      return { kind: decks, collection: DECK_COLLECTION, read: () => store.getDeck(rkey), contentOf: (value: Rec | undefined) => liveDoc({ title: String(value?.title ?? '').trim(), deck: wholeDeck(value?.deck) }) };
    }
    if (kind === 'form') {
      const [{ forms }, { formToEdit }] = await Promise.all([import('../forms/live.ts'), import('../groups/formFile.ts')]);
      return { kind: forms, collection: FORM_COLLECTION, read: () => store.getForm(rkey), contentOf: formToEdit(store.did) };
    }
    const [{ documents }, { docFromLeaflet }] = await Promise.all([import('./doc.ts'), import('../editor/leaflet.ts')]);
    return { kind: documents, collection: DOCUMENT_COLLECTION, read: () => store.getDocument(rkey), contentOf: (value: Rec | undefined) => docFromLeaflet(value?.document ?? {}) };
  };
  return await of() as Reading<Shape>;
}

const TRIES = 5;
async function join(store: DocsStore, file: string, { kind, read, contentOf }: Reading<Shape>): Promise<Together<Shape> | 'cap' | undefined> {
  for (let i = 0; i < TRIES; i += 1) {
    if (i) await wait(300 + Math.random() * 900);
    let session: LiveSession<Shape>;
    try {
      const keys = await store.ownLiveKeys();
      session = await LiveSession.join({ session: store.oauthSession, owner: store.did, group: ownRoom(file), file, keys }, kind);
    } catch (error) {
      if (error instanceof LiveRefused && error.why === 'cap') return 'cap';
      // Two devices can each have made a key just now: then the other one's is
      // there the next time.
      if (error instanceof LiveRefused && error.why === 'not-allowed') continue;
      return undefined;
    }
    try {
      const agreed = await agree(session, { read, contentOf, fresh: false });
      if (agreed === 'missing') { session.leave(); return undefined; }
      if (agreed) {
        return {
          session, ...agreed,
          hold: (save) => letGoOnLeaving(save, async () => { session.leave(); }),
          // The other device can only show a picture once it's in the saved copy.
          uploads: { add: async () => { window.setTimeout(() => { void session.saveSoon().catch(() => { /* saved before long */ }); }, 600); }, saved: () => {} },
        };
      }
    } catch { /* tried again */ }
    session.leave();
  }
  return undefined;
}

export async function openOwn<T extends Shape>(store: DocsStore, kind: OwnKind, rkey: string): Promise<OwnFile<T>> {
  if (!featureOn('liveEditing') || !featureOn('ownDevices')) return {};
  // Keys are only sure to be different within a kind.
  const file = `${kind}.${rkey}`;
  const watch = await Watch.arrive(store.oauthSession, file);
  if (!watch || (!watch.others.length && !watch.left)) return { watch };
  // What was read already may be from before the others saved.
  store.forgetAhead();
  await watch.clear();
  const live = await readingOf(store, kind, rkey).then((reading) => join(store, file, reading)).catch(() => undefined);
  watch.close();
  if (!live) return {};
  if (live === 'cap') {
    toast('You\'ve used this month\'s hours for editing on two devices at once. If this file changes on the other one, you\'re asked before anything is saved over.');
    return {};
  }
  store.awaitBlobs = true;
  faceIs(store.did, 'Your other device');
  return { live: live as unknown as Together<T> };
}

// --- Going from one to the other ---
// By loading the page again, where it was.
const PLACE_KEY = 'docs:live-place';
const scrollers = () => [document.scrollingElement, ...document.querySelectorAll('[data-doc-workspace]')].filter((element): element is Element => Boolean(element));
function reload() {
  try { sessionStorage.setItem(PLACE_KEY, JSON.stringify({ path: window.location.pathname, tops: scrollers().map((element) => element.scrollTop) })); } catch { /* from the top, then */ }
  window.location.reload();
}
export function backInPlace() {
  try {
    const { path, tops } = JSON.parse(sessionStorage.getItem(PLACE_KEY) || '{}') as { path?: string; tops?: number[] };
    sessionStorage.removeItem(PLACE_KEY);
    if (path === window.location.pathname) scrollers().forEach((element, i) => { if (tops?.[i]) element.scrollTop = tops[i]; });
  } catch { /* from the top, then */ }
}

type Going = {
  // Whether this page may go now: not while it's being deleted, moved or asked about.
  ready: () => boolean;
  save: () => Promise<unknown>;
  // Keeps what isn't saved in this browser, and lets the page go without a warning.
  leaving: () => void;
};

// On its own until now, and it was opened somewhere else.
export function joinWhenOpened(watch: Watch, { ready, save, leaving }: Going) {
  const life = pageLife();
  let going = false;
  let later: number | undefined;
  const go = async () => {
    window.clearTimeout(later);
    if (life.over || going || !watch.others.length) return;
    // Presenting, say, or asking something: once that's done.
    if (!ready()) { later = window.setTimeout(() => void go(), 1500); return; }
    going = true;
    // Others who are editing already have it: saving from here would be over theirs.
    if (watch.others.every(({ solo }) => solo)) await save().catch(() => { /* kept in this browser */ });
    if (!ready()) { going = false; void go(); return; }
    if (life.over) return;
    leaving();
    watch.close();
    reload();
  };
  watch.onChange = () => void go();
  void go();
}

// Editing with your other devices: back to its own when they've gone.
export function leaveWhenAlone<T extends Shape>(session: LiveSession<T>, { ready, leaving }: Omit<Going, 'save'>) {
  let typed = Date.now(), withOthers = Date.now(), up = Date.now();
  for (const type of ['keydown', 'pointerdown', 'paste'] as const) onPage(window, type, () => { typed = Date.now(); }, { capture: true, passive: true });
  const timer = everyOnPage(() => {
    const now = Date.now();
    if (session.ended) { window.clearInterval(timer); return; }
    if (!session.alone) withOthers = now;
    if (session.connected || !navigator.onLine) up = now;
    const lost = now - up > OWN_LOST_MS;
    const done = session.connected && !session.unsaved && now - withOthers > OWN_ALONE_MS && (document.hidden || now - typed > OWN_IDLE_MS);
    if ((!lost && !done) || !ready()) return;
    window.clearInterval(timer);
    leaving();
    session.leave();
    reload();
  }, Math.min(5000, OWN_ALONE_MS / 4));
}

// It stopped here. `aside` keeps what the others don't have, to be offered.
export async function ownEnded({ why, lost, unsaved, page, noun, back, stillThere, aside, leaving, copy }: {
  why: EndReason | 'changed' | 'broken'; lost: boolean; unsaved: boolean; page: HTMLElement; noun: string; back: string;
  stillThere: () => Promise<boolean>; aside: () => void; leaving: () => void; copy: () => Promise<void>;
}) {
  const life = pageLife();
  if (why === 'deleted' && !await stillThere().catch(() => true)) {
    leaving();
    endedNotice(page, why, { unsaved: lost || unsaved, back, copy, shared: true, noun });
    return;
  }
  if (life.over) return;
  leaving();
  if (lost && why !== 'changed') aside();
  reload();
}

// Says so, at the top, while another device has it open too.
export function showDevices(box: HTMLElement, others: number) {
  box.hidden = !others;
  if (!others || box.firstChild) return;
  const mark = document.createElement('span');
  mark.className = 'live-face live-face--device';
  mark.title = 'Also open on another device or in another tab. You see changes from both as they\'re made.';
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', mark.title);
  mark.innerHTML = '<i class="fa-solid fa-laptop" aria-hidden="true"></i>';
  box.append(mark);
}
