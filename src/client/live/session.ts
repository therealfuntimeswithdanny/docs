import type { OAuthSession } from '@atproto/oauth-client-browser';
import {
  AUTOSAVE_MS, bound, CLAIM_MS, type EndReason, type Entry, type FromServer, hasTimeToSave, LIVE_PROTOCOL, LIVE_VERSION, type LiveKey, livePath, type Person, PING, PING_MS, PONG,
  randomId, Sealer, type SessionInfo, type SessionStart, SNAPSHOT_EVERY, type ToServer,
} from '../../shared/live.ts';
import { LivePermissionError, liveToken } from './api.ts';
import type { Kind, Shape } from './turns.ts';
import { pageLife } from '../pageLife.ts';

// A page's connection to a document or spreadsheet being edited together:
// joining, coming back after losing it, and agreeing on who saves. One editor at
// a time does, the "lead"; the server picks them. The changes themselves are in
// doc.ts and sheets/live.ts.

const PUSH_MS = 250, CURSOR_MS = 500;
// The longest between tries at something that keeps failing.
const MAX_WAIT_MS = 10 * 60_000;
const HELLO_MS = 8000, PONG_MS = 8000;
const RETRY_MS = [500, 1000, 2000, 4000, 8000, 15_000];

export type Refused = 'off' | 'not-allowed' | 'cap' | 'old-page' | 'permission' | 'unreachable';
const REFUSED: Record<number, Refused> = { 4503: 'off', 4400: 'off', 4401: 'unreachable', 4403: 'not-allowed', 4429: 'cap', 4426: 'old-page' };
export class LiveRefused extends Error {
  readonly why: Refused;
  constructor(why: Refused) { super(why); this.why = why; }
}

export type Cursor<At> = At & { id: string; did: string };
export type LiveHost<T extends Shape> = T['view'] & {
  // Time to save: only asked of the lead.
  save: () => void;
  // A copy was saved, by you or someone else, with everything up to now or not.
  saved: (at: number, mine: boolean) => void;
  people: () => void;
  // Another editor told the rest something (tell).
  note?: (value: Record<string, unknown>) => void;
  // Whether viewers see where people point was changed.
  quiet?: () => void;
  cursor: (cursor: Cursor<T['at']>) => void;
  // The connection was lost, or is back.
  connection: (up: boolean) => void;
  // No more changes: there's a moment left to save.
  stopping: () => void;
  // It's over. `unsent`: changes made here never reached anyone.
  ended: (why: EndReason | 'changed' | 'broken', unsent: boolean) => void;
};
type Snapshot = { doc: unknown; at: number | null };

const wait = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });

// `quiet`: viewers don't see where people are, as the group's record has it.
export type Where = { session: OAuthSession; owner: string; group: string; file: string; keys: LiveKey[]; quiet?: boolean };

export class LiveSession<T extends Shape> {
  readonly tab = randomId();
  people: Person[] = [];
  lead: string | undefined;
  info: SessionInfo | undefined;
  // Times of the saved copies that are part of this session.
  readonly times = new Set<number>();
  // The latest of those, as the records have them.
  stamps() { return [...this.times].slice(-20).map((at) => new Date(at).toISOString()); }
  get seq() { return this.doc?.seq ?? this.joined?.seq ?? 0; }
  // The document as it was when this page joined.
  joined: { doc: T['content']; seq: number } | undefined;
  // Someone else began a session, or it went away (for a page that only reads).
  onSession: (() => void) | undefined;
  onGone: (() => void) | undefined;
  onPeople: (() => void) | undefined;
  onSaved: (() => void) | undefined;
  // It ended before the document was on screen.
  onEnded: (() => void) | undefined;

  private ws: WebSocket | undefined;
  private up = false;
  private over = false;
  private sealer: Sealer | undefined;
  private doc: T['side'] | undefined;
  private host: LiveHost<T> | undefined;
  // Messages are handled one after the other, as decrypting takes a moment.
  private queue: Promise<void> = Promise.resolve();
  // Those that came before the document was on screen.
  private early: Array<Extract<FromServer, { t: 'steps' }>> = [];
  private waiters: Array<{ match: (m: FromServer) => boolean; done: (m: FromServer) => void }> = [];
  private beginning = false;
  private snapSeq = 0;
  private savedOnce = 0;
  private unsavedSince: number | undefined;
  private tries = 0;
  // Saves that failed in a row, and claims since the last save. Each wakes the
  // server, which costs money, so they get rarer.
  private fails = 0;
  private claims = 0;
  private claimedAt = 0;
  private get saveDue() { return Date.now() - this.savedOnce > Math.min(MAX_WAIT_MS, AUTOSAVE_MS * 2 ** this.fails); }
  saveFailed() { this.fails += 1; }
  private pushTimer: number | undefined;
  private lastPush = 0;
  private cursorTimer: number | undefined;
  private lastCursor = '';
  private ponged = 0;

  private readonly where: Where;
  private readonly gone = new AbortController();
  private readonly kind: Kind<T>;
  private constructor(where: Where, kind: Kind<T>) { this.where = where; this.kind = kind; }

  get me() { return this.where.session.did; }
  get mine() { return this.where.owner === this.me; }
  // What's been said since the page opened is newer than the group's record.
  private told: boolean | undefined;
  get quiet() { return this.told ?? this.where.quiet ?? false; }
  // Only its owner's page is listened to.
  setQuiet(on: boolean) { this.told = on; this.send({ t: 'quiet', on }); this.host?.quiet?.(); }
  get leading() { return !this.over && this.lead === this.tab; }
  get editing() { return this.people.some((p) => p.id === this.tab && p.role === 'editor'); }
  get editors() { return this.people.filter((p) => p.role === 'editor'); }
  get alone() { return this.editors.every((p) => p.id === this.tab); }
  // Not everything everyone typed is in the saved copy.
  get unsaved() { return Boolean(this.info && (this.info.savedSeq < this.info.head || this.doc?.unsent)); }
  get unsent() { return Boolean(this.doc?.unsent); }
  get connected() { return this.up; }
  get ended() { return this.over; }

  // --- Joining ---
  // `reading`: takes on whatever session begins, as this page won't begin one.
  static async join<T extends Shape>(where: Where, kind: Kind<T>, reading = false): Promise<LiveSession<T>> {
    const live = new LiveSession<T>(where, kind);
    pageLife().onEnd(() => live.leave());
    live.beginning = reading;
    try {
      await live.connect();
    } catch (error) {
      live.leave();
      throw error instanceof LiveRefused ? error : new LiveRefused(error instanceof LivePermissionError ? 'permission' : 'unreachable');
    }
    const { signal } = live.gone;
    const timer = window.setInterval(() => { live.tick(); }, 5000);
    signal.addEventListener('abort', () => { window.clearInterval(timer); });
    window.addEventListener('online', () => { if (!live.up) live.retryNow(); }, { signal });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') live.tick(); }, { signal });
    return live;
  }

  private async connect(): Promise<void> {
    const { session, owner, group, file } = this.where;
    const token = await liveToken(session);
    if (this.over) throw new LiveRefused('unreachable');
    const url = new URL(livePath(owner, group, file), window.location.href);
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
    url.search = new URLSearchParams({ v: String(LIVE_VERSION), tab: this.tab, ...(this.doc && this.info ? { epoch: this.info.epoch, from: String(this.doc.seq) } : {}) }).toString();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, [LIVE_PROTOCOL, token]);
      const old = this.ws;
      this.ws = ws;
      old?.close();
      const late = window.setTimeout(() => { reject(new LiveRefused('unreachable')); ws.close(); }, HELLO_MS);
      ws.onmessage = ({ data }) => {
        if (data === PONG) { this.ponged = Date.now(); return; }
        const message = JSON.parse(String(data)) as FromServer;
        if (message.t === 'hello') {
          window.clearTimeout(late);
          this.up = true;
          this.ponged = Date.now();
          // In the queue, so what comes right after it waits for it.
          this.queue = this.queue.then(() => this.welcome(message)).then(resolve, reject);
          return;
        }
        this.queue = this.queue.then(() => this.hear(message)).catch((error: unknown) => { console.error(error); this.finish('broken'); });
      };
      ws.onclose = ({ code }) => {
        window.clearTimeout(late);
        reject(new LiveRefused(REFUSED[code] ?? 'unreachable'));
        if (this.ws !== ws || this.over || !this.up) return;
        this.up = false;
        this.dropped();
      };
    });
  }

  private async welcome(hello: Extract<FromServer, { t: 'hello' }>) {
    this.people = hello.people.filter(({ solo }) => !solo);
    this.lead = hello.lead;
    // Its owner may have changed that while away.
    if (this.mine && this.told !== undefined) this.send({ t: 'quiet', on: this.told }); else this.told = hello.quiet ?? this.told;
    if (this.doc) { await this.back(hello); return; }
    if (hello.session && !this.info) await this.adopt(hello.session);
    this.onSession?.();
    this.onPeople?.();
  }

  // Takes on a session: the key for it, the document so far, and when it was saved.
  private async adopt(start: SessionStart) {
    const key = this.where.keys.find((k) => k.id === start.keyId);
    if (!key) throw new LiveRefused('not-allowed');
    const { owner, group, file } = this.where;
    this.sealer = await Sealer.make(key, owner, group, file, start.epoch);
    const { doc, seq, at } = await this.kind.open(this.sealer, start.snapshot!, start.entries, owner);
    this.joined = { doc, seq };
    this.info = { epoch: start.epoch, keyId: start.keyId, head: start.head, savedSeq: start.savedSeq };
    this.snapSeq = start.snapshot!.seq;
    if (at !== null) this.times.add(at);
    await this.learnTimes(start);
    this.unsavedSince = start.savedSeq < start.head ? Date.now() : undefined;
  }

  private async learnTimes({ saved, saving }: Pick<SessionInfo, 'saved' | 'saving'>) {
    for (const save of [saving, saved]) if (save) this.times.add(await this.sealer!.open<number>(bound.save(save.seq), save.data));
  }

  // Begins a session with the saved copy, or none for a new file. If someone
  // else just did, theirs is the one.
  async begin(doc: T['content'], at: number | null): Promise<void> {
    const key = this.where.keys[0];
    const { owner, group, file } = this.where;
    const epoch = randomId();
    const sealer = await Sealer.make(key, owner, group, file, epoch);
    const snapshot = await sealer.seal(bound.snapshot(0), { doc: this.kind.json(doc), at } satisfies Snapshot);
    const began = this.next((m) => m.t === 'session');
    this.beginning = true;
    this.send({ t: 'init', epoch, keyId: key.id, snapshot, fresh: at === null });
    await began;
    this.beginning = false;
  }

  // The saved copy isn't this session's: it's left behind. Only when alone.
  async reset(): Promise<void> {
    if (this.info) this.send({ t: 'reset', epoch: this.info.epoch });
    this.info = undefined;
    this.joined = undefined;
    this.times.clear();
  }

  // The document is on screen: from here, changes go in and out.
  attach(host: LiveHost<T>): void {
    const early = this.early;
    this.early = [];
    this.host = host;
    this.savedOnce = Date.now();
    this.queue = this.queue.then(async () => {
      for (const entry of early) await this.apply(entry);
      host.people();
      this.changed();
    }).catch((error: unknown) => { console.error(error); this.finish('broken'); });
  }

  // Has to exist before the page that shows it does.
  makeDoc(): T['side'] {
    this.doc = this.kind.side({
      sealer: this.sealer!, me: this.me, owner: this.where.owner, joined: this.joined!, page: this.tab, quiet: () => this.quiet,
      view: () => this.host!,
      cursor: (by, id, at) => { if (this.people.some((p) => p.id === id && p.did === by)) this.host!.cursor({ ...at, id, did: by }); },
      send: (after, data) => { if (!this.send({ t: 'steps', epoch: this.info!.epoch, after, data })) this.doc!.refused(); },
    });
    return this.doc;
  }

  // --- Messages ---
  private send(message: ToServer): boolean {
    if (!this.up || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(message));
    return true;
  }
  private next(match: (m: FromServer) => boolean, ms = HELLO_MS): Promise<FromServer> {
    return new Promise((resolve, reject) => {
      const waiter = { match, done: (m: FromServer) => { window.clearTimeout(late); resolve(m); } };
      const late = window.setTimeout(() => { this.waiters = this.waiters.filter((w) => w !== waiter); reject(new LiveRefused('unreachable')); }, ms);
      this.waiters.push(waiter);
    });
  }

  private async hear(message: FromServer): Promise<void> {
    if (this.over) return;
    await this.take(message);
    for (const waiter of this.waiters.filter((w) => w.match(message))) { this.waiters = this.waiters.filter((w) => w !== waiter); waiter.done(message); }
  }

  private async take(message: FromServer): Promise<void> {
    switch (message.t) {
      case 'session':
        if (this.info || !(this.beginning || this.onSession)) return;
        await this.adopt(message.session);
        this.onSession?.();
        return;
      case 'steps':
        if (message.epoch !== this.info?.epoch) return;
        this.info.head = Math.max(this.info.head, message.seq);
        this.unsavedSince ??= Date.now();
        if (!this.host) { this.early.push(message); return; }
        await this.apply(message);
        this.changed();
        // Background tabs are slowed down, but messages still come in.
        if (this.leading && this.saveDue) this.host.save();
        return;
      case 'refused': this.doc?.refused(); this.changed(); return;
      case 'cursor': await this.hearCursor(message); return;
      case 'note': this.host?.note?.(await this.sealer!.open<Record<string, unknown>>(bound.note(message.by), message.data)); return;
      case 'quiet': this.told = message.on; this.lastCursor = ''; this.host?.quiet?.(); this.moved(); return;
      case 'people': {
        const before = this.lead;
        // A page that has it to itself isn't in this (own.ts).
        const people = message.people.filter(({ solo }) => !solo);
        // Someone new doesn't know yet where you are.
        if (people.some(({ id }) => !this.people.some((p) => p.id === id))) this.lastCursor = '';
        this.people = people;
        this.lead = message.lead;
        // Taking over saving: at once if it's overdue.
        if (this.leading && before !== this.lead) this.savedOnce = this.unsavedSince && Date.now() - this.unsavedSince > AUTOSAVE_MS ? 0 : Date.now();
        this.host?.people();
        this.onPeople?.();
        if (!this.lastCursor) this.moved();
        return;
      }
      case 'saving': this.times.add(await this.sealer!.open<number>(bound.save(message.seq), message.data)); return;
      case 'saved': {
        if (message.epoch !== this.info?.epoch) return;
        const at = await this.sealer!.open<number>(bound.save(message.seq), message.data);
        this.times.add(at);
        this.info.savedSeq = message.seq;
        this.unsavedSince = message.seq < this.info.head ? Date.now() : undefined;
        this.fails = 0;
        this.claims = 0;
        this.host?.saved(at, message.id === this.tab);
        this.onSaved?.();
        return;
      }
      case 'save-please': if (this.leading) this.host?.save(); return;
      case 'gone':
        if (this.host && this.doc) { this.finish('changed'); return; }
        this.info = undefined;
        this.joined = undefined;
        this.early = [];
        this.onGone?.();
        return;
      case 'ending': await this.end(message.why); return;
      default:
    }
  }

  private async apply(entry: Entry) { if (this.doc) await this.doc.receive(entry); }

  private async hearCursor({ id, by, data }: Extract<FromServer, { t: 'cursor' }>) {
    if (!this.host || !this.doc || !this.sealer) return;
    const { seq, ...at } = await this.sealer.open<T['at'] & { seq: number }>(bound.cursor(by), data);
    const here = seq <= this.doc.seq ? this.doc.here(seq, at as T['at']) : undefined;
    if (here) this.host.cursor({ ...here, id, did: by });
  }

  // --- What you do ---
  // Something changed here, or may still have to be sent.
  changed() {
    if (this.over || !this.doc || !this.host || this.pushTimer) return;
    if (!this.doc.unsent) { this.moved(); return; }
    this.pushTimer = window.setTimeout(() => {
      this.pushTimer = undefined;
      this.lastPush = Date.now();
      if (this.up) void this.doc!.push().catch((error: unknown) => { console.error(error); this.finish('broken'); });
    }, Math.max(20, PUSH_MS - (Date.now() - this.lastPush)));
  }

  // The cursor is somewhere else. Not sent when nobody is there to see it.
  moved() {
    if (this.over || !this.doc || this.cursorTimer || this.people.length < 2 || !this.editing) return;
    this.cursorTimer = window.setTimeout(() => {
      this.cursorTimer = undefined;
      const at = this.doc?.selected();
      const text = JSON.stringify(at);
      if (!at || text === this.lastCursor || !this.sealer || !this.up) return;
      this.lastCursor = text;
      void this.sealer.seal(bound.cursor(this.me), at).then((data) => { this.send({ t: 'cursor', data, ...(this.quiet ? { quiet: true } : {}), ...(this.kind.forAll?.(at) ? { all: true } : {}) }); });
    }, this.kind.cursorMs ?? CURSOR_MS);
  }

  // Something the other editors should know that isn't a change to the file.
  async tell(value: Record<string, unknown>): Promise<void> {
    if (this.sealer) this.send({ t: 'note', data: await this.sealer.seal(bound.note(this.me), value) });
  }
  // Whoever saves does it now, with everything typed here so far.
  async saveSoon(): Promise<void> {
    await this.settle();
    if (this.leading) this.host?.save(); else this.send({ t: 'save-please' });
  }

  // Everything typed here has reached the server.
  async settle(ms = 10_000): Promise<void> {
    const until = Date.now() + ms;
    while (this.unsent) {
      if (Date.now() > until || this.over) throw new Error('Your latest changes haven\'t reached the others yet. They\'re kept in this browser meanwhile.');
      this.changed();
      await wait(40);
    }
  }

  // The document is about to be saved as it is now. Only right after settle().
  mark() { this.marked = this.doc!.seq; this.savedOnce = Date.now(); }
  private marked = 0;

  // Asks to save that with this time, and waits for the go-ahead.
  async beforeSave(at: number): Promise<void> {
    const seq = this.marked;
    if (!this.leading) throw new Error('Someone else is saving this.');
    const data = await this.sealer!.seal(bound.save(seq), at);
    const answer = this.next((m) => m.t === 'save-refused' || (m.t === 'saving' && m.id === this.tab && m.data === data));
    if (!this.send({ t: 'saving', epoch: this.info!.epoch, seq, data }) || (await answer).t !== 'saving') throw new Error('Someone else is saving this.');
  }
  async afterSave(at: number): Promise<void> {
    const seq = this.marked;
    this.info!.savedSeq = Math.max(this.info!.savedSeq, seq);
    this.send({ t: 'saved', epoch: this.info!.epoch, seq, data: await this.sealer!.seal(bound.save(seq), at) });
    // Shorter for whoever joins next, and for the server to keep.
    if (seq - this.snapSeq >= SNAPSHOT_EVERY && !this.unsent && this.doc!.seq === seq) {
      this.snapSeq = seq;
      const snapshot: Snapshot = { doc: this.doc!.content(), at };
      this.send({ t: 'snapshot', epoch: this.info!.epoch, seq, data: await this.sealer!.seal(bound.snapshot(seq), snapshot) });
    }
  }
  // Has whoever saves do it now, and waits until everything typed here so far is in.
  async savedByLead(ms = 25_000): Promise<void> {
    await this.settle();
    const { seq } = this.doc!;
    const until = Date.now() + ms;
    for (let asked = 0; this.info!.savedSeq < seq;) {
      if (this.over || this.leading || Date.now() > until) throw new Error('Not saved yet. Your changes have reached the others, and are saved in a moment.');
      if (Date.now() - asked > 5000) { this.send({ t: 'save-please' }); asked = Date.now(); }
      await wait(50);
    }
  }
  deleted() { this.send({ t: 'deleted' }); this.leave(); }

  leave() {
    this.over = true;
    this.up = false;
    this.gone.abort();
    window.clearTimeout(this.retryTimer);
    this.ws?.close();
  }

  // --- Staying connected ---
  private tick() {
    if (this.over) return;
    if (!this.up) return;
    const now = Date.now();
    if (this.asked && now - this.asked > PONG_MS && this.ponged < this.asked) { this.asked = 0; this.up = false; this.dropped(); return; }
    if (!this.asked || now - this.asked >= PING_MS) { this.asked = now; try { this.ws?.send(PING); } catch { /* noticed soon */ } }
    // Whoever should be saving isn't.
    if (this.host && !this.leading && this.unsavedSince && now - Math.max(this.unsavedSince, this.claimedAt) > Math.min(MAX_WAIT_MS, CLAIM_MS * 2 ** this.claims) && this.editing) {
      this.claimedAt = now;
      this.claims += 1;
      this.send({ t: 'claim' });
    }
    if (this.leading && this.info && this.info.savedSeq < this.info.head && this.saveDue) this.host?.save();
  }
  private asked = 0;

  private retryTimer: number | undefined;
  private dropped() {
    this.doc?.refused();
    this.host?.connection(false);
    this.again();
  }
  private again() {
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => { void this.reconnect(); }, RETRY_MS[Math.min(this.tries, RETRY_MS.length - 1)]);
    this.tries += 1;
  }
  private retryNow() { this.tries = 0; window.clearTimeout(this.retryTimer); void this.reconnect(); }
  private reconnecting = false;
  private async reconnect() {
    if (this.over || this.up || this.reconnecting) return;
    this.reconnecting = true;
    try {
      // What came in on the old connection is dealt with first.
      await this.queue;
      await this.connect();
      this.tries = 0;
      this.asked = 0;
    } catch (error) {
      const why = error instanceof LiveRefused ? error.why : 'unreachable';
      if (why === 'unreachable') this.again();
      else this.finish(why === 'cap' ? 'cap' : why === 'not-allowed' ? 'removed' : 'changed');
    } finally { this.reconnecting = false; }
  }
  // Connected again: what was missed, then what's waiting here.
  private async back(hello: Extract<FromServer, { t: 'hello' }>) {
    if (!hello.resumed || !hello.session || !this.info) { this.finish('changed'); return; }
    this.info.head = hello.session.head;
    this.info.savedSeq = hello.session.savedSeq;
    await this.learnTimes(hello.session);
    for (const entry of hello.session.entries) await this.apply(entry);
    this.doc!.refused();
    this.host?.connection(true);
    this.host?.people();
    this.onPeople?.();
    this.changed();
  }

  // --- Stopping ---
  private async end(why: EndReason) {
    if (!hasTimeToSave(why) || !this.host || !this.doc) { this.finish(why); return; }
    this.host.stopping();
    // Not awaited: the messages this waits for come through the same queue.
    void (async () => {
      try {
        await this.settle(8000);
        if (this.leading && this.unsaved) this.host!.save();
        for (let i = 0; i < 100 && this.unsaved && !this.over; i += 1) await wait(200);
      } catch { /* offered as a copy */ }
      this.finish(why);
    })();
  }

  // The saved copy was changed by something that isn't in this session, so it's
  // over for everyone in it. Only for a file of your own.
  outside(gone: boolean) { this.send({ t: 'deleted' }); this.finish(gone ? 'deleted' : 'changed'); }

  // Something else has the file now.
  stop() { this.finish('changed'); }

  private finish(why: EndReason | 'changed' | 'broken') {
    if (this.over) return;
    const unsent = this.unsent;
    this.leave();
    window.clearTimeout(this.pushTimer);
    if (this.host) this.host.ended(why, unsent);
    else this.onEnded?.();
  }
}
