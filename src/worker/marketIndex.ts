import { LIKE_COLLECTION, parseMarketUri, parseTemplate } from '../shared/market.ts';
import { listingFrom } from '../shared/listing.ts';
import { resolvePds } from '../shared/share.ts';
import { cleanDescription, cleanTitle, TEMPLATE_KIND_IDS, TEMPLATE_KINDS, UNTITLED_TEMPLATE } from '../shared/templates.ts';

// Keeps the marketplace's index up to date with the public template and like
// records on everyone's accounts. Three ways in, which all end in `applyChanges`:
// - `fill`: everything there is, once, from a service that keeps copies of
//   public records (EXPORT). Only needed at the start, or after being away for
//   longer than the live feed goes back.
// - `follow`: what has changed since, from Jetstream, the network's live feed.
//   A scheduled run catches up from where the last one stopped and hangs up
//   (see wrangler.toml), which costs far less than staying connected.
// - `refresh`: one record, straight from its account, as soon as our own pages
//   have changed it.
// Every change says when it was seen, and an older one never replaces a newer.

type Rec = Record<string, unknown>;
// No record: it was deleted. `seen` is in microseconds, as Jetstream counts.
export type Change = { did: string; collection: string; rkey: string; record?: unknown; seen: number };

// https://github.com/flo-bit/alluvium (docs/api.md). Any service that gives the
// same lines will do.
const EXPORT = 'https://backfill.atmo.tools/export';
// https://github.com/bluesky-social/jetstream, its /subscribe endpoint.
const JETSTREAMS = ['https://jetstream.us-east.bsky.network/subscribe', 'https://jetstream.us-west.bsky.network/subscribe'];
export const COLLECTIONS = [...TEMPLATE_KIND_IDS.map((kind) => TEMPLATE_KINDS[kind].shareCollection), LIKE_COLLECTION];

const MINUTE = 60_000, HOUR = 60 * MINUTE;
// Jetstream goes back 36 hours, and quietly skips anything older.
const LOOKBACK = 30 * HOUR;
const FILL_AGAIN = HOUR;
// A deletion is remembered for longer than anything older could still arrive.
const KEEP_GONE = 7 * 24 * HOUR;
const LISTEN_MS = 25_000, SILENCE_MS = 10_000;
const MAX_CHANGES = 2000;
const BATCH = 50;

const isObject = (value: unknown): value is Rec => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const inChunks = <T>(items: T[], size = BATCH) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

// What's kept of a record: a template's contents are never stored here. One
// that can't be read counts as gone.
type Row = { table: 'market_templates' | 'market_likes'; touches: string[]; statement: (db: D1Database) => D1PreparedStatement };
export function rowOf({ did, collection, rkey, record, seen }: Change): Row | undefined {
  const uri = `at://${did}/${collection}/${rkey}`;
  const at = parseMarketUri(uri);
  if (!at) return undefined;
  const value = isObject(record) ? record : undefined;
  if (!at.kind) {
    const subject = parseTemplate(isObject(value?.subject) ? value.subject.uri : undefined)?.uri;
    return {
      table: 'market_likes',
      touches: subject ? [subject] : [],
      statement: (db) => (subject
        ? db.prepare(`INSERT INTO market_likes (did, rkey, subject, seen) VALUES (?, ?, ?, ?)
            ON CONFLICT (did, rkey) DO UPDATE SET subject = excluded.subject, seen = excluded.seen, gone = 0, away = 0 WHERE excluded.seen >= market_likes.seen`)
        : db.prepare(`INSERT INTO market_likes (did, rkey, subject, seen, gone) VALUES (?, ?, ?, ?, 1)
            ON CONFLICT (did, rkey) DO UPDATE SET seen = excluded.seen, gone = 1 WHERE excluded.seen >= market_likes.seen`)
      ).bind(did, rkey, subject ?? '', seen),
    };
  }
  const kind = at.kind;
  if (!value || !isObject(value[TEMPLATE_KINDS[kind].field])) {
    return {
      table: 'market_templates',
      touches: [],
      statement: (db) => db.prepare(`INSERT INTO market_templates (uri, did, kind, rkey, title, description, category, tags, search, created_at, updated_at, listed, seen, gone)
          VALUES (?, ?, ?, ?, '', '', '', '[]', '', 0, 0, 0, ?, 1)
          ON CONFLICT (uri) DO UPDATE SET listed = 0, gone = 1, seen = excluded.seen WHERE excluded.seen >= market_templates.seen`).bind(uri, did, kind, rkey, seen),
    };
  }
  const title = cleanTitle(value.title) || UNTITLED_TEMPLATE, description = cleanDescription(value.description);
  const { listed, category, tags } = listingFrom(value);
  // Nobody gets to the top of the newest ones with a date in the future.
  const now = Math.floor(seen / 1000);
  const created = Math.min(Date.parse(text(value.createdAt)) || now, now), updated = Math.min(Date.parse(text(value.updatedAt)) || created, now);
  return {
    table: 'market_templates',
    touches: [uri],
    statement: (db) => db.prepare(`INSERT INTO market_templates (uri, did, kind, rkey, title, description, category, tags, search, created_at, updated_at, listed, seen)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (uri) DO UPDATE SET title = excluded.title, description = excluded.description, category = excluded.category, tags = excluded.tags, search = excluded.search,
          created_at = excluded.created_at, updated_at = excluded.updated_at, listed = excluded.listed, seen = excluded.seen, gone = 0, away = 0
        WHERE excluded.seen >= market_templates.seen`)
      .bind(uri, did, kind, rkey, title, description, category, JSON.stringify(tags), [title, description, category, ...tags].join('\n').toLowerCase(), created, updated, Number(listed), seen),
  };
}

// Your own like of your own template doesn't count.
const countLikes = (db: D1Database, uris: string[]) => db.prepare(`UPDATE market_templates SET
    likes = (SELECT COUNT(DISTINCT l.did) FROM market_likes l WHERE l.subject = market_templates.uri AND l.gone = 0 AND l.away = 0 AND l.did <> market_templates.did)
  WHERE uri IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(uris));

export async function applyRows(db: D1Database, rows: Row[]) {
  for (const some of inChunks(rows)) await db.batch(some.map(({ statement }) => statement(db)));
  const touched = [...new Set(rows.flatMap(({ touches }) => touches))];
  for (const some of inChunks(touched)) await countLikes(db, some).run();
}
// An unliked template isn't named by what was deleted, so that's looked up first.
export async function applyChanges(db: D1Database, changes: Change[]) {
  const rows = changes.map(rowOf).filter((row) => row !== undefined);
  const unliked = changes.filter(({ collection, record }) => collection === LIKE_COLLECTION && !record);
  const before: string[] = [];
  for (const some of inChunks(unliked)) {
    const found = await db.batch<{ subject: string }>(some.map(({ did, rkey }) => db.prepare('SELECT subject FROM market_likes WHERE did = ? AND rkey = ?').bind(did, rkey)));
    before.push(...found.flatMap(({ results }) => results.map(({ subject }) => subject)));
  }
  await applyRows(db, rows);
  for (const some of inChunks([...new Set(before)])) await countLikes(db, some).run();
}
async function applyAccounts(db: D1Database, everyone: Map<string, boolean>) {
  // Nearly all of them have nothing here.
  const accounts = new Map<string, boolean>();
  for (const some of inChunks([...everyone.keys()], 5000)) {
    const { results } = await db.prepare('SELECT value AS did FROM json_each(?) WHERE value IN (SELECT did FROM market_templates) OR value IN (SELECT did FROM market_likes)')
      .bind(JSON.stringify(some)).all<{ did: string }>();
    for (const { did } of results) accounts.set(did, everyone.get(did)!);
  }
  for (const away of [0, 1]) {
    for (const some of inChunks([...accounts].filter(([, active]) => active !== Boolean(away)).map(([did]) => did), 500)) {
      const dids = JSON.stringify(some);
      await db.batch([
        db.prepare('UPDATE market_templates SET away = ?1 WHERE did IN (SELECT value FROM json_each(?2)) AND away <> ?1').bind(away, dids),
        db.prepare(`UPDATE market_templates SET likes = (SELECT COUNT(DISTINCT l.did) FROM market_likes l WHERE l.subject = market_templates.uri AND l.gone = 0
              AND CASE WHEN l.did IN (SELECT value FROM json_each(?2)) THEN ?1 ELSE l.away END = 0 AND l.did <> market_templates.did)
            WHERE uri IN (SELECT subject FROM market_likes WHERE did IN (SELECT value FROM json_each(?2)) AND away <> ?1)`).bind(away, dids),
        db.prepare('UPDATE market_likes SET away = ?1 WHERE did IN (SELECT value FROM json_each(?2)) AND away <> ?1').bind(away, dids),
      ]);
    }
  }
}

// --- Everything there is ---

async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader(), decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    const parts = (rest + decoder.decode(value, { stream: !done })).split('\n');
    rest = done ? '' : parts.pop()!;
    for (const line of parts) if (line) yield line;
    if (done) return;
  }
}

// Gives the time to follow the live feed from. The copies are up to a few hours
// old, and what was deleted since is still in them: following from then on
// removes it.
export async function fill(db: D1Database): Promise<number> {
  // Plain lines: a Worker can't be relied on to unpack what this service
  // compresses with (its API notes say so).
  const response = await fetch(`${EXPORT}?${new URLSearchParams(COLLECTIONS.map((name) => ['collection', name]))}`, { headers: { 'Accept-Encoding': 'gzip' } });
  if (!response.ok || !response.body) throw new Error(`The export answered ${response.status}`);
  let rows: Row[] = [], count = 0;
  for await (const line of linesOf(response.body)) {
    const entry = JSON.parse(line) as { uri?: unknown; record?: unknown; time_us?: unknown; end?: unknown; records?: unknown };
    const seen = Number(entry.time_us);
    if (entry.end) {
      if (entry.records !== count || !seen) break;
      await applyRows(db, rows);
      return seen - 5 * MINUTE * 1000;
    }
    count += 1;
    const at = parseMarketUri(entry.uri);
    const row = at && seen ? rowOf({ ...at, record: entry.record, seen }) : undefined;
    if (row) rows.push(row);
    if (rows.length >= BATCH) { await applyRows(db, rows); rows = []; }
  }
  throw new Error('The export was cut short');
}

// --- What has changed since ---

// Listens from `cursor` until it has heard everything up to now, or its time is
// up. Gives the time of the last thing heard. Every subscriber also hears about
// accounts coming and going all over the network, so there's always something.
async function listen(url: string, cursor: number, until: number, heard: (event: Rec) => void): Promise<number> {
  const query = new URLSearchParams([...COLLECTIONS.map((name) => ['wantedCollections', name]), ['cursor', String(cursor)]]);
  const { webSocket, status } = await fetch(`${url}?${query}`, { headers: { Upgrade: 'websocket' } });
  if (!webSocket) throw new Error(`Jetstream answered ${status}`);
  webSocket.accept();
  let last = 0, changes = 0;
  await new Promise<void>((resolve, reject) => {
    const done = () => { clearTimeout(total); clearTimeout(silence); resolve(); };
    const total = setTimeout(done, LISTEN_MS);
    let silence = setTimeout(done, SILENCE_MS);
    webSocket.addEventListener('close', done);
    webSocket.addEventListener('error', done);
    webSocket.addEventListener('message', ({ data }) => {
      clearTimeout(silence);
      silence = setTimeout(done, SILENCE_MS);
      try {
        const message = typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer);
        const event = JSON.parse(message) as Rec;
        heard(event);
        if (event.kind === 'commit') changes += 1;
        last = Math.max(last, Number(event.time_us) || 0);
        if (last >= until || changes >= MAX_CHANGES) done();
      } catch (error) { clearTimeout(total); clearTimeout(silence); reject(error); }
    });
  }).finally(() => { try { webSocket.close(1000, 'done'); } catch { /* closed already */ } });
  return last;
}

async function follow(db: D1Database, cursor: number, now: number): Promise<number> {
  let problem: unknown;
  for (const url of JETSTREAMS) {
    const changes: Change[] = [], accounts = new Map<string, boolean>();
    try {
      // From a little earlier, as the two servers' clocks differ. Hearing
      // something twice does no harm.
      const last = await listen(url, cursor - 5_000_000, now * 1000, ({ did, kind, time_us, commit, account }) => {
        if (typeof did !== 'string') return;
        if (kind === 'account' && isObject(account)) accounts.set(did, account.active !== false);
        if (kind !== 'commit' || !isObject(commit)) return;
        const { collection, rkey, operation, record } = commit;
        changes.push({ did, collection: text(collection), rkey: text(rkey), seen: Number(time_us), ...(operation === 'delete' ? {} : { record }) });
      });
      if (!last) throw new Error('Jetstream said nothing');
      await applyChanges(db, changes);
      await applyAccounts(db, accounts);
      return Math.max(last, cursor);
    } catch (error) { problem = error; }
  }
  throw problem;
}

type State = { cursor: number; filled_at: number; tried_at: number };

// Every few minutes (see wrangler.toml).
export async function syncMarket(db: D1Database, now = Date.now()) {
  const state = await db.prepare('SELECT cursor, filled_at, tried_at FROM market_state WHERE id = 1').first<State>() ?? { cursor: 0, filled_at: 0, tried_at: 0 };
  const save = () => db.prepare('INSERT INTO market_state (id, cursor, filled_at, tried_at) VALUES (1, ?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET cursor = ?1, filled_at = ?2, tried_at = ?3')
    .bind(state.cursor, state.filled_at, state.tried_at).run();
  const oldest = (now - LOOKBACK) * 1000;
  // Too far behind to hear all that was missed.
  if (state.cursor < oldest) { state.cursor = oldest; state.filled_at = 0; }
  if (!state.filled_at && now - state.tried_at > FILL_AGAIN) {
    state.tried_at = now;
    try {
      state.cursor = Math.max(oldest, Math.min(await fill(db), state.cursor > oldest ? state.cursor : Infinity));
      state.filled_at = now;
    } catch (error) { console.error('Marketplace: loading what there is', error); }
    await save();
  }
  state.cursor = await follow(db, state.cursor, now);
  await save();
  const old = (now - KEEP_GONE) * 1000;
  await db.batch([
    db.prepare('DELETE FROM market_templates WHERE gone = 1 AND seen < ?').bind(old),
    db.prepare('DELETE FROM market_likes WHERE gone = 1 AND seen < ?').bind(old),
  ]);
}

// --- One record, now ---

const MISSING = ['RecordNotFound', 'RepoNotFound', 'RepoTakendown', 'RepoDeactivated', 'RepoSuspended'];

// Anyone can ask, as it only ever says what's in the record. False: its account
// couldn't be read.
export async function refresh(db: D1Database, uri: string): Promise<boolean> {
  const at = parseMarketUri(uri);
  if (!at) return false;
  const seen = Date.now() * 1000;
  const pds = await resolvePds(at.did).catch(() => undefined);
  if (!pds) return false;
  const response = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo: at.did, collection: at.collection, rkey: at.rkey })}`).catch(() => undefined);
  const body = await response?.json().catch(() => undefined) as { value?: unknown; error?: string } | undefined;
  if (!response?.ok && !MISSING.includes(body?.error ?? '')) return false;
  await applyChanges(db, [{ ...at, seen, ...(response?.ok ? { record: body?.value } : {}) }]);
  return true;
}
