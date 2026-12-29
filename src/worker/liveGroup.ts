import { DurableObject } from 'cloudflare:workers';
import {
  CLAIM_MS, type EndReason, ENDING_MS, type Entry, type FromServer, isOwnRoom, KEEP_ENTRIES, KEEP_SAVED_MS, KEEP_UNSAVED_MS, LIVE_PROTOCOL,
  LIVE_VERSION, type LiveRole, MAX_DATA, MAX_STORED, MAX_TIME_DATA, monthOf, type Person, PING, PONG, REPORT_USE_S, type SessionStart, type ToServer,
} from '../shared/live.ts';
import type { LiveEnv } from './live.ts';
import { useOf, useQuery } from './liveLimits.ts';

// One group's live editing. For each document being edited it puts changes in
// order, passes them on, and keeps them until they're saved. They are encrypted
// with a key only the group's members have (src/shared/live.ts): it sees who is
// editing which file, when and how much, and not a word of it.
//
// It costs money for as long as it's in memory, so there are no timers: between
// messages it goes to sleep with its connections still open, and what it needs
// afterwards is in its database or attached to the connections.

type Row = {
  file: string; epoch: string; key_id: string; head: number; saved_seq: number;
  saved_at: number | null; saved: string | null; saving_at: number | null; saving: string | null;
  snap_seq: number; snap: string; lead: string | null; unsaved_since: number | null; expires: number | null;
};
type Seat = { id: string; did: string; role: LiveRole; file: string; joined: number; solo?: true };
// Whether it's one of those editing together.
const writes = (seat: Seat) => seat.role === 'editor' && !seat.solo;
type Join = { owner: string; group: string; file: string; did: string; role: LiveRole; tab: string; epoch?: string; from: number; solo?: boolean };

// Awake this long after a message before it can sleep, at most. Used to
// estimate what it costs, a little high.
const AWAKE_S = 10;
// For a page on its own, which only says hello and goodbye. It isn't charged
// for once it could sleep, so this is still more than it costs.
const BRIEF_S = 0.5;
const KEEP_USE_S = 5;
// Messages a second from one page, and how many at once.
const RATE = 30, BURST = 150;
const EPOCH = /^[A-Za-z0-9_-]{8,32}$/;
const CLOSE: Record<EndReason, number> = { cap: 4429, withdrawn: 4403, removed: 4403, role: 4409, deleted: 4410, 'group-deleted': 4410 };

export class LiveGroup extends DurableObject<LiveEnv> {
  private readonly sql: SqlStorage;
  // Lost when it sleeps, which is fine for all of these.
  private last: number | undefined;
  private use = { seconds: 0, messages: 0 };
  private kept = 0;
  private heard = new Map<string, number>();
  private rate = new Map<string, { left: number; at: number }>();
  // Nothing is stored any more, not even the tables.
  private bare = false;

  constructor(ctx: DurableObjectState, env: LiveEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.tables();
    const use = this.meta<{ seconds: number; messages: number }>('use');
    if (use) this.use = use;
    // Answered without waking it up.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  private tables() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS files (
        file TEXT PRIMARY KEY, epoch TEXT NOT NULL, key_id TEXT NOT NULL, head INTEGER NOT NULL, saved_seq INTEGER NOT NULL,
        saved_at INTEGER, saved TEXT, saving_at INTEGER, saving TEXT,
        snap_seq INTEGER NOT NULL, snap TEXT NOT NULL, lead TEXT, unsaved_since INTEGER, expires INTEGER
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS entries (file TEXT NOT NULL, seq INTEGER NOT NULL, by TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (file, seq)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;`);
  }

  private meta<T>(k: string): T | undefined {
    const row = this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k = ?', k).toArray()[0];
    return row && JSON.parse(row.v) as T;
  }
  private setMeta(k: string, value: unknown) {
    if (value === undefined) this.sql.exec('DELETE FROM meta WHERE k = ?', k);
    else this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(value));
  }

  private row(file: string) { return this.sql.exec<Row>('SELECT * FROM files WHERE file = ?', file).toArray()[0]; }
  private seat(ws: WebSocket) { return ws.deserializeAttachment() as Seat | null; }
  // The connections to a file that haven't closed.
  private seats(file: string, except?: WebSocket) {
    return this.ctx.getWebSockets(file).filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN)
      .flatMap((ws) => { const seat = this.seat(ws); return seat ? [{ ws, seat }] : []; }).sort((a, b) => a.seat.joined - b.seat.joined);
  }
  private send(ws: WebSocket, message: FromServer) { try { ws.send(JSON.stringify(message)); } catch { /* it's closing */ } }
  private tell(file: string, message: FromServer, to: (seat: Seat) => boolean = (seat) => !seat.solo, except?: WebSocket) {
    const text = JSON.stringify(message);
    for (const { ws, seat } of this.seats(file, except)) if (to(seat)) { try { ws.send(text); } catch { /* it's closing */ } }
  }

  // --- Joining (called by live.ts, which has checked who it is) ---
  override async fetch(request: Request): Promise<Response> {
    const join = JSON.parse(request.headers.get('X-Live') || '{}') as Join;
    const pair = new WebSocketPair();
    const [client, ws] = [pair[0], pair[1]];
    const answer = () => new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': LIVE_PROTOCOL } });
    if (this.bare) { this.bare = false; this.tables(); }
    this.wake(join.solo);
    this.setMeta('group', { owner: join.owner, group: join.group });
    const members = this.meta<Array<[string, LiveRole]>>('members');
    const role = members ? new Map(members).get(join.did) : join.role;
    const ending = this.meta<{ why: EndReason }>('ending');
    // The same page coming back takes the place of its old connection.
    const old = this.ctx.getWebSockets().filter((other) => this.seat(other)?.id === join.tab);
    if (!role || ending || old.some((other) => this.seat(other)!.did !== join.did)) {
      ws.accept();
      ws.close(ending ? CLOSE[ending.why] : 4403, ending?.why ?? 'not allowed');
      return answer();
    }
    const joined = Math.min(Date.now(), ...old.map((other) => this.seat(other)!.joined));
    for (const other of old) { other.serializeAttachment(null); try { other.close(4000, 'replaced'); } catch { /* already closed */ } }
    this.ctx.acceptWebSocket(ws, [join.file]);
    const seat: Seat = { id: join.tab, did: join.did, role, file: join.file, joined, ...(join.solo ? { solo: true as const } : {}) };
    ws.serializeAttachment(seat);
    this.heard.set(seat.id, Date.now());

    let row: Row | undefined = this.row(join.file);
    if (join.solo) {
      // With nobody in it and everything saved, what's left of a session is done.
      if (row && row.saved_seq === row.head && !this.seats(join.file).some((s) => writes(s.seat))) { this.drop(join.file); row = undefined; this.schedule(); }
      this.send(ws, { t: 'hello', v: LIVE_VERSION, you: seat.id, people: this.people(join.file), resumed: false, ...(row && row.saved_seq < row.head ? { left: true as const } : {}) });
      this.tell(join.file, { t: 'people', people: this.people(join.file), lead: row?.lead ?? undefined }, () => true, ws);
      return answer();
    }
    if (row && role === 'editor') {
      const { lead: before } = row;
      const lead = this.seats(join.file).some((s) => s.seat.id === before) ? row.lead : seat.id;
      this.sql.exec('UPDATE files SET lead = ?, expires = NULL WHERE file = ?', lead, join.file);
      row = this.row(join.file);
      this.schedule();
    }
    const resumed = Boolean(row && join.epoch === row.epoch && join.from <= row.head && join.from >= this.oldest(row) - 1);
    this.send(ws, {
      t: 'hello', v: LIVE_VERSION, you: seat.id, people: this.people(join.file), lead: row?.lead ?? undefined, resumed,
      session: row && this.start(row, resumed ? join.from : undefined), quiet: this.meta<boolean>('quiet'),
    });
    this.tell(join.file, { t: 'people', people: this.people(join.file), lead: row?.lead ?? undefined }, () => true, ws);
    return answer();
  }

  private people(file: string, except?: WebSocket): Person[] { return this.seats(file, except).map(({ seat: { id, did, role, solo } }) => ({ id, did, role, ...(solo ? { solo } : {}) })); }
  private oldest(row: Row) {
    return this.sql.exec<{ seq: number | null }>('SELECT MIN(seq) AS seq FROM entries WHERE file = ?', row.file).one().seq ?? row.head + 1;
  }
  // What someone needs to open the document, or to catch up after `from`.
  private start(row: Row, from?: number): SessionStart {
    const after = from ?? row.snap_seq;
    return {
      epoch: row.epoch, keyId: row.key_id, head: row.head, savedSeq: row.saved_seq,
      ...(row.saved !== null ? { saved: { seq: row.saved_at!, data: row.saved } } : {}),
      ...(row.saving !== null ? { saving: { seq: row.saving_at!, data: row.saving } } : {}),
      ...(from === undefined ? { snapshot: { seq: row.snap_seq, data: row.snap } } : {}),
      entries: this.sql.exec<Entry>('SELECT seq, by, data FROM entries WHERE file = ? AND seq > ? ORDER BY seq', row.file, after).toArray(),
    };
  }

  // --- Messages ---
  override webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const seat = this.seat(ws);
    if (this.bare) return;
    this.wake(seat?.solo);
    if (!seat) return;
    this.use.messages += 1;
    this.heard.set(seat.id, Date.now());
    if (this.tooMany(seat.id)) { this.leave(ws); ws.close(1008, 'too many messages'); return; }
    let message: ToServer;
    try {
      if (typeof raw !== 'string' || raw.length > MAX_DATA + 2000) throw new Error('too large');
      message = JSON.parse(raw) as ToServer;
    } catch { this.leave(ws); ws.close(1009, 'not understood'); return; }
    // Viewers only listen.
    if (writes(seat)) this.take(ws, seat, message);
    this.report();
  }

  // Everything here happens at once, with nothing in between: that's what puts
  // changes in one order.
  private take(ws: WebSocket, seat: Seat, message: ToServer) {
    const { file } = seat;
    const row = this.row(file);
    const now = Date.now();
    const text = (value: unknown, most = MAX_DATA): value is string => typeof value === 'string' && value.length <= most;
    const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
    // Only a page that isn't ours fills it up. Storage costs money too, and the
    // limits on time don't stop that. It's emptied a while after everyone left.
    if ((message.t === 'init' || message.t === 'steps' || message.t === 'snapshot') && this.sql.databaseSize > MAX_STORED) { this.end('cap'); return; }
    switch (message.t) {
      case 'init': {
        // Someone else was first: theirs is the one.
        if (row) { this.send(ws, { t: 'session', session: this.start(row) }); return; }
        if (!text(message.snapshot) || !EPOCH.test(message.epoch) || !EPOCH.test(message.keyId)) return;
        const saved = message.fresh ? -1 : 0;
        this.sql.exec('INSERT INTO files (file, epoch, key_id, head, saved_seq, snap_seq, snap, lead, unsaved_since) VALUES (?, ?, ?, 0, ?, 0, ?, ?, ?)',
          file, message.epoch, message.keyId, saved, message.snapshot, seat.id, saved < 0 ? now : null);
        this.tell(file, { t: 'session', session: this.start(this.row(file)!) });
        this.tell(file, { t: 'people', people: this.people(file), lead: seat.id }, () => true);
        return;
      }
      case 'steps': {
        if (!row || row.epoch !== message.epoch) { this.send(ws, { t: 'gone' }); return; }
        if (!text(message.data)) return;
        if (message.after !== row.head) { this.send(ws, { t: 'refused', head: row.head }); return; }
        const seq = row.head + 1;
        this.sql.exec('INSERT INTO entries (file, seq, by, data) VALUES (?, ?, ?, ?)', file, seq, seat.did, message.data);
        this.sql.exec('UPDATE files SET head = ?, unsaved_since = COALESCE(unsaved_since, ?) WHERE file = ?', seq, now, file);
        this.tell(file, { t: 'steps', epoch: row.epoch, seq, by: seat.did, data: message.data });
        return;
      }
      case 'cursor':
        if (row && text(message.data)) {
          const quiet = message.all !== true && (this.meta<boolean>('quiet') ?? message.quiet === true);
          this.tell(file, { t: 'cursor', id: seat.id, by: seat.did, data: message.data }, (s) => !s.solo && (!quiet || s.role === 'editor'), ws);
        }
        return;
      case 'quiet': {
        // For every file in the group. It's in the group's own record as well,
        // for when nobody is here and this is forgotten.
        if (seat.did !== this.meta<{ owner: string }>('group')?.owner) return;
        const on = message.on === true;
        this.setMeta('quiet', on);
        for (const other of this.ctx.getWebSockets()) if (this.seat(other)) this.send(other, { t: 'quiet', on });
        return;
      }
      case 'saving':
        // Asked before each save, so someone who was away can't save what they
        // had, and the time of every copy that gets written is known to all.
        if (!row || row.epoch !== message.epoch || row.lead !== seat.id || !count(message.seq) || message.seq > row.head || !text(message.data, MAX_TIME_DATA)) {
          this.send(ws, { t: 'save-refused' });
          return;
        }
        this.sql.exec('UPDATE files SET saving_at = ?, saving = ? WHERE file = ?', message.seq, message.data, file);
        this.tell(file, { t: 'saving', epoch: row.epoch, seq: message.seq, data: message.data, id: seat.id }, writes);
        return;
      case 'saved':
        if (!row || row.epoch !== message.epoch || !count(message.seq) || message.seq > row.head || message.seq < row.saved_seq || !text(message.data, MAX_TIME_DATA)) return;
        this.sql.exec('UPDATE files SET saved_seq = ?, saved_at = ?, saved = ?, unsaved_since = ? WHERE file = ?',
          message.seq, message.seq, message.data, message.seq === row.head ? null : now, file);
        this.tell(file, { t: 'saved', epoch: row.epoch, seq: message.seq, data: message.data, id: seat.id });
        return;
      case 'snapshot':
        if (!row || row.epoch !== message.epoch || !count(message.seq) || message.seq > row.head || message.seq <= row.snap_seq || !text(message.data)) return;
        this.sql.exec('UPDATE files SET snap_seq = ?, snap = ? WHERE file = ?', message.seq, message.data, file);
        this.sql.exec('DELETE FROM entries WHERE file = ? AND seq <= ?', file, Math.min(message.seq, row.head - KEEP_ENTRIES));
        return;
      case 'claim': {
        // For when whoever saves has gone quiet with the connection still open.
        if (!row || row.lead === seat.id || row.unsaved_since === null || now - row.unsaved_since < CLAIM_MS) return;
        const lead = this.seats(file).find((s) => s.seat.id === row.lead);
        const heard = lead ? Math.max(this.heard.get(lead.seat.id) ?? 0, this.ctx.getWebSocketAutoResponseTimestamp(lead.ws)?.getTime() ?? 0) : 0;
        if (now - heard < CLAIM_MS && now - row.unsaved_since < CLAIM_MS * 3) return;
        this.sql.exec('UPDATE files SET lead = ?, unsaved_since = ? WHERE file = ?', seat.id, now, file);
        this.tell(file, { t: 'people', people: this.people(file), lead: seat.id }, () => true);
        return;
      }
      case 'note':
        if (row && text(message.data, MAX_TIME_DATA * 100)) this.tell(file, { t: 'note', by: seat.did, data: message.data }, writes, ws);
        return;
      case 'save-please':
        if (row) this.tell(file, { t: 'save-please' }, (s) => s.id === row.lead);
        return;
      case 'reset':
        // The saved copy isn't this session's any more. Not while others edit.
        if (!row || row.epoch !== message.epoch || this.seats(file, ws).some((s) => writes(s.seat))) return;
        this.drop(file);
        this.tell(file, { t: 'gone' });
        return;
      case 'deleted':
        this.drop(file);
        for (const other of this.seats(file, ws)) this.putOut(other.ws, 'deleted');
        return;
      default:
    }
  }

  private drop(file: string) {
    this.sql.exec('DELETE FROM files WHERE file = ?', file);
    this.sql.exec('DELETE FROM entries WHERE file = ?', file);
  }

  private tooMany(id: string) {
    const now = Date.now();
    const bucket = this.rate.get(id) ?? { left: BURST, at: now };
    bucket.left = Math.min(BURST, bucket.left + ((now - bucket.at) / 1000) * RATE) - 1;
    bucket.at = now;
    this.rate.set(id, bucket);
    return bucket.left < 0;
  }

  // --- Leaving ---
  override webSocketClose(ws: WebSocket) { this.gone(ws); }
  override webSocketError(ws: WebSocket) { this.gone(ws); }
  private gone(ws: WebSocket) {
    if (this.bare) return;
    this.wake(this.seat(ws)?.solo);
    this.leave(ws);
    const reported = this.report();
    // There's one of these for every file someone has of their own, so nothing
    // is kept of one that's closed.
    if (this.done()) this.ctx.waitUntil((async () => { await reported; if (this.done() && !this.use.seconds) await this.clear(); })());
  }
  private done() {
    return !this.bare && isOwnRoom(this.meta<{ group: string }>('group')?.group ?? '') && !this.ctx.getWebSockets().some((ws) => this.seat(ws))
      && !this.sql.exec('SELECT 1 FROM files LIMIT 1').toArray().length;
  }
  private async clear() {
    this.bare = true;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    // Someone came back meanwhile.
    if (!this.bare) this.tables();
  }

  // Ends one connection. It's told why in a message, as a page doesn't always
  // hear that its connection was closed; from here on it is ignored.
  private putOut(ws: WebSocket, why: EndReason) {
    this.send(ws, { t: 'ending', why });
    this.leave(ws);
    try { ws.close(CLOSE[why], why); } catch { /* already closed */ }
  }

  private leave(ws: WebSocket) {
    const seat = this.seat(ws);
    if (!seat) return;
    ws.serializeAttachment(null);
    this.heard.delete(seat.id);
    this.rate.delete(seat.id);
    const row = this.row(seat.file);
    const editors = this.seats(seat.file, ws).filter((s) => writes(s.seat));
    let lead = row?.lead ?? undefined;
    if (row && lead === seat.id) {
      lead = editors[0]?.seat.id;
      this.sql.exec('UPDATE files SET lead = ? WHERE file = ?', lead ?? null, seat.file);
    }
    if (row && !editors.length && !seat.solo) {
      this.sql.exec('UPDATE files SET expires = ? WHERE file = ?', Date.now() + (row.saved_seq === row.head ? KEEP_SAVED_MS : KEEP_UNSAVED_MS), seat.file);
      this.schedule();
    }
    this.tell(seat.file, { t: 'people', people: this.people(seat.file, ws), lead }, () => true, ws);
  }

  // --- From live.ts ---
  // The group's people changed. Whoever isn't in it any more is out at once.
  setMembers(members: Array<[string, LiveRole]>) {
    this.wake();
    this.setMeta('members', members);
    const roles = new Map(members);
    for (const ws of this.ctx.getWebSockets()) {
      const seat = this.seat(ws);
      if (!seat || roles.get(seat.did) === seat.role) continue;
      this.putOut(ws, roles.has(seat.did) ? 'role' : 'removed');
    }
    if (!this.ctx.getWebSockets().length && !this.sql.exec('SELECT 1 FROM files LIMIT 1').toArray().length) this.empty();
  }

  // Stops everything, with a moment to save first.
  end(why: EndReason) {
    this.wake();
    const open = this.ctx.getWebSockets().filter((ws) => this.seat(ws));
    if (!open.length || this.meta('ending')) return;
    this.setMeta('ending', { why, at: Date.now() + ENDING_MS });
    for (const ws of open) this.send(ws, { t: 'ending', why });
    this.schedule();
  }

  // The group was deleted.
  forget() {
    this.wake();
    for (const ws of this.ctx.getWebSockets()) {
      if (this.seat(ws)) this.putOut(ws, 'group-deleted');
    }
    this.empty();
  }

  // --- Clearing up ---
  // There is only one alarm, set for whatever comes first.
  private schedule() {
    const next = this.sql.exec<{ at: number | null }>('SELECT MIN(expires) AS at FROM files').one().at;
    const times = [next, this.meta<{ at: number }>('ending')?.at].filter((at) => typeof at === 'number');
    void (times.length ? this.ctx.storage.setAlarm(Math.min(...times)) : this.ctx.storage.deleteAlarm());
  }

  override async alarm() {
    if (this.bare) return;
    this.wake();
    const now = Date.now();
    const ending = this.meta<{ why: EndReason; at: number }>('ending');
    if (ending && ending.at <= now) {
      for (const ws of this.ctx.getWebSockets()) if (this.seat(ws)) this.putOut(ws, ending.why);
      this.setMeta('ending', undefined);
    }
    for (const { file } of this.sql.exec<{ file: string }>('SELECT file FROM files WHERE expires <= ?', now).toArray()) {
      this.drop(file);
      this.tell(file, { t: 'gone' });
    }
    await this.report(true);
    if (!this.sql.exec('SELECT 1 FROM files LIMIT 1').toArray().length && !this.ctx.getWebSockets().some((ws) => this.seat(ws))) {
      if (this.done() && !this.use.seconds) await this.clear(); else this.empty();
    } else this.schedule();
  }

  private empty() {
    void this.ctx.storage.deleteAlarm();
    this.sql.exec('DELETE FROM files');
    this.sql.exec('DELETE FROM entries');
    // What it used is still to be reported, if it couldn't be.
    this.sql.exec("DELETE FROM meta WHERE k NOT IN ('use', 'group')");
  }

  // --- What it costs ---
  // Counts the time since the last message, up to how long it can have stayed
  // awake, so this comes out a little above what Cloudflare charges for.
  private wake(brief = false) {
    const now = Date.now();
    const most = brief ? BRIEF_S : AWAKE_S;
    this.use.seconds += this.last === undefined ? most : Math.min(most, (now - this.last) / 1000);
    this.last = now;
    if (this.use.seconds - this.kept >= KEEP_USE_S) { this.kept = this.use.seconds; this.setMeta('use', this.use); }
  }

  private reporting = false;
  // Adds it to what the group's creator has used this month now and then, and
  // stops if that's all they have, or all there is for everyone.
  private report(now = false): Promise<void> | undefined {
    const idle = !this.ctx.getWebSockets().some((ws) => this.seat(ws));
    if (this.reporting || !this.env.LIVE_DB || !(now || idle || this.use.seconds >= REPORT_USE_S)) return undefined;
    const group = this.meta<{ owner: string }>('group');
    const use = { seconds: Math.ceil(this.use.seconds), messages: this.use.messages };
    if (!group || !use.seconds) return undefined;
    this.reporting = true;
    const month = monthOf(Date.now());
    const db = this.env.LIVE_DB;
    const work = (async () => {
      try {
        const [, usage] = await db.batch<Record<string, unknown>>([
          db.prepare(`INSERT INTO live_usage (month, owner, seconds, messages) VALUES (?1, ?2, ?3, ?4)
            ON CONFLICT (month, owner) DO UPDATE SET seconds = seconds + excluded.seconds, messages = messages + excluded.messages`).bind(month, group.owner, use.seconds, use.messages),
          useQuery(db, group.owner),
        ]);
        this.use = { seconds: Math.max(0, this.use.seconds - use.seconds), messages: Math.max(0, this.use.messages - use.messages) };
        this.kept = this.use.seconds;
        this.setMeta('use', this.use);
        const { stop } = useOf(usage);
        if (stop) this.end(stop);
      } catch { /* counted next time */ } finally { this.reporting = false; }
    })();
    this.ctx.waitUntil(work);
    return work;
  }
}
