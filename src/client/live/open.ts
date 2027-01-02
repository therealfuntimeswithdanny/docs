import { LOCK_MS, LOCK_RENEW_MS, UPLOAD_COLLECTION, writtenAt } from '../../shared/groups.ts';
import type { LiveKey } from '../../shared/live.ts';
import { letGo, letGoOnLeaving } from '../groups/lock.ts';
import { GroupError, type GroupSpace } from '../groups/spaces.ts';
import type { GroupStore } from '../groups/store.ts';
import { createTid } from '../store.ts';
import { LiveRefused, LiveSession, type Refused } from './session.ts';
import type { Kind, Shape } from './turns.ts';
import { everyOnPage } from '../pageLife.ts';

// Opening a group's file together with whoever else has it open. The saved
// copy and the session have to agree: a session carries on from the copy it
// began with and the ones saved since, and is left behind by any other.

export type Together<T extends Shape> = {
  session: LiveSession<T>;
  // The saved copy, or none yet for a new file.
  record?: Record<string, unknown>;
  // What was in an earlier session that never got saved, when that had to be
  // left behind.
  leftBehind?: T['content'];
  // Holds the file for the group while this page is the one saving, so people
  // who can't join don't edit it at the same time.
  hold: (save: () => Promise<void>) => void;
  uploads: Uploads;
};
// An image can only be read from an account that has a record naming it, so
// until the document is saved with it, a small record of its own does.
type Uploads = { add: (blob: unknown) => Promise<void>; saved: (inDocument: Set<string>) => void };

// `solo`: someone has it to themselves. `refused`: it's edited one at a time.
// `changed`: the saved copy isn't the one being edited, and stayed that way.
export type Opened<T extends Shape> = { together: Together<T> } | { solo: string } | { refused: Refused } | { missing: true } | { changed: true };

const wait = (ms: number) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

type Opening<T extends Shape> = {
  space: GroupSpace; shared: GroupStore; keys: LiveKey[]; rkey: string; fresh: boolean;
  // Viewers aren't shown where people point (Where in session.ts).
  quiet?: boolean;
  // Which kind of file, and how its records are read.
  kind: Kind<T>; collection: string;
  read: () => Promise<Record<string, unknown> | undefined>;
  contentOf: (record: Record<string, unknown> | undefined) => T['content'];
};
const TRIES = 5;

export async function openTogether<T extends Shape>(opening: Opening<T>): Promise<Opened<T>> {
  for (let i = 0; i < TRIES; i += 1) {
    const opened = await tryOpening(opening);
    if (opened) return opened;
    // People opening it at the same moment each see the others there, and none
    // can leave the old session behind: at different times, one of them can.
    await wait(300 + Math.random() * 1700);
  }
  return { changed: true };
}

// Nothing back: the session isn't the saved copy's, and someone else is in it.
async function tryOpening<T extends Shape>({ space, shared, keys, rkey, fresh, quiet, kind, collection, read, contentOf }: Opening<T>): Promise<Opened<T> | undefined> {
  const solo = await space.soloEditor(rkey);
  if (solo) return { solo };
  let session: LiveSession<T>;
  try {
    session = await LiveSession.join({ session: space.session, owner: space.owner, group: space.key, file: rkey, keys, quiet }, kind);
  } catch (error) { return { refused: error instanceof LiveRefused ? error.why : 'unreachable' }; }

  try {
    shared.shared = session.times;
    session.onSaved = () => shared.saved?.();
    shared.editing = {
      collection, rkey,
      check: async () => { if (session.ended) throw new GroupError('Editing has stopped here, so this wasn\'t saved. Reload to carry on.'); },
      before: (at) => session.beforeSave(at),
      after: (at) => { void session.afterSave(at); },
    };
    const agreed = await agree(session, { read, contentOf, fresh });
    if (agreed === 'missing') { session.leave(); return { missing: true }; }
    if (!agreed) {
      session.leave();
      shared.editing = undefined;
      shared.shared = new Set();
      return undefined;
    }
    shared.awaitBlobs = true;
    return { together: { session, ...agreed, hold: holdFile(space, rkey, session), uploads: heldUploads(space, rkey) } };
  } catch (error) {
    session.leave();
    shared.editing = undefined;
    shared.shared = new Set();
    if (error instanceof LiveRefused) return { refused: error.why };
    throw error;
  }
}

// Makes sure that the session is about the copy that's saved, or begins one.
// Nothing back: saving from here would write over a copy whose changes nobody in
// it has.
export async function agree<T extends Shape>(session: LiveSession<T>, { read, contentOf, fresh }: Pick<Opening<T>, 'read' | 'contentOf' | 'fresh'>) {
  const record = await read();
  const at = record && writtenAt(record);
  let leftBehind: T['content'] | undefined;
  const fits = () => (at === undefined ? session.info?.savedSeq === -1 : session.times.has(at));
  if (session.info) {
    // A save may be going on right now: hearing about it can take a moment.
    for (let i = 0; i < 20 && !fits(); i += 1) await wait(100);
    if (!fits() && session.alone) {
      if (session.unsaved && session.joined) leftBehind = session.joined.doc;
      await session.reset();
    }
  }
  if (!session.info) {
    if (!record && !fresh) return 'missing' as const;
    await session.begin(contentOf(record), at ?? null);
  }
  return fits() ? { record, leftBehind } : undefined;
}

const SETTLE_MS = 1500;

function holdFile<T extends Shape>(space: GroupSpace, rkey: string, session: LiveSession<T>): Together<T>['hold'] {
  // From when this page joined, so it comes before anyone who sees the file
  // free for the moment it takes to change hands.
  let since = new Date().toISOString();
  return (save) => {
    let held = false;
    let writtenAtMs = 0;
    let queue: Promise<unknown> = Promise.resolve();
    const write = async () => {
      if (!session.leading) return;
      await letGo();
      const first = !held;
      // It lapsed (the computer slept), so someone may have the file by now.
      if (held && Date.now() - writtenAtMs > LOCK_MS) {
        if (await space.soloEditor(rkey)) { session.stop(); return; }
        since = new Date().toISOString();
      }
      held = true;
      await space.writeLock(rkey, since, session.info!.epoch);
      writtenAtMs = Date.now();
      if (!first) return;
      await wait(SETTLE_MS);
      const other = await space.soloEditor(rkey);
      // Someone began editing it alone just before this session did.
      if (other && await space.holder(rkey) === other) session.stop();
    };
    const release = async () => {
      if (!held) return;
      held = false;
      await space.releaseLock(rkey).catch(() => { /* it lapses */ });
    };
    const update = () => {
      if (session.leading) { if (!held) queue = queue.then(write).catch(() => { held = false; }); return; }
      // Whoever saves now has theirs in place by then.
      if (held) window.setTimeout(() => { if (!session.leading) void release(); }, 5000);
    };
    session.onPeople = update;
    update();
    everyOnPage(() => { if (session.leading) queue = queue.then(write).catch(() => { /* next time */ }); }, LOCK_RENEW_MS);
    letGoOnLeaving(save, async () => { await release(); session.leave(); });
  };
}

const OLD_UPLOAD_MS = 8 * 24 * 60 * 60_000;
function heldUploads(space: GroupSpace, file: string): Uploads {
  const held = new Map<string, string>();
  // Any left from a page that closed before the document was saved.
  window.setTimeout(() => {
    void space.readAll(UPLOAD_COLLECTION).then((all) => Promise.all(all
      .filter(({ repo, value }) => repo === space.me && Date.now() - Date.parse(String(value.createdAt)) > OLD_UPLOAD_MS)
      .map(({ rkey }) => space.removeMine(UPLOAD_COLLECTION, rkey)))).catch(() => { /* next time */ });
  }, 20_000);
  return {
    add: async (blob) => {
      const cid = (blob as { ref?: { $link?: unknown } })?.ref?.$link;
      if (typeof cid !== 'string' || held.has(cid)) return;
      const rkey = createTid();
      await space.put(UPLOAD_COLLECTION, rkey, { file, blob, createdAt: new Date().toISOString() });
      held.set(cid, rkey);
    },
    saved: (inDocument) => {
      for (const [cid, rkey] of held) {
        if (!inDocument.has(cid)) continue;
        held.delete(cid);
        void space.removeMine(UPLOAD_COLLECTION, rkey).catch(() => { /* cleared later */ });
      }
    },
  };
}
