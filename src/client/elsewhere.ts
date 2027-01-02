// One of your own files, open in two tabs or on two devices. Each page saves
// the whole file, so before it does it looks whether the stored one is still
// the one it was changed from. If it isn't, nothing is written, and what's here
// can be kept as a copy. Files edited with others don't need this: see
// groups/store.ts and live/session.ts. Forms do the same by themselves.
//
// The account's host has no way to say "only if it hasn't changed", so another
// device saving in the moment between looking and writing isn't noticed. Tabs of
// one browser take turns, so between those there is no such moment.

import { writtenAt } from '../shared/groups.ts';
import { choiceDialog, toast } from './dialog.ts';
import { type PageLife, pageLife } from './pageLife.ts';

type Rec = Record<string, unknown>;
// What's kept in this browser of changes that aren't saved. `base` is the save
// they were made on, and `page` the page that made them: missing on ones from
// before this was kept track of.
export type Kept = { savedAt: number; base?: string; page?: string; record: Rec };

export class ChangedElsewhere extends Error {
  readonly gone: boolean;
  constructor(noun: string, gone: boolean) {
    super(`Not saved: this ${noun} was ${gone ? 'deleted' : 'changed'} in another tab or on another device.`);
    this.gone = gone;
  }
}

// Something other pages change without changing the file itself, like its
// folder. It's taken over, unless it was changed here as well.
export type Outside = { mine: () => unknown; take: (value: unknown) => void };

export type ElsewhereOptions = {
  noun: string;
  // Where this browser keeps what isn't saved.
  key: string;
  read: () => Promise<Rec | undefined>;
  outside: Record<string, Outside>;
  // What's on this page now.
  record: () => Rec;
  // Saves it under a name of its own, and returns where that is.
  saveCopy: (record: Rec) => Promise<string>;
  // The list to go to when there's nothing left to show.
  home: string;
  unsaved: () => boolean;
  // There's nothing here to lose any more, so leaving needs no warning.
  leaving: () => void;
  setStatus: (text: string) => void;
  // Edited together with your other devices (live/own.ts): copies saved by them
  // are known, and only one page saves, when the server says so.
  live?: { times: ReadonlySet<number>; beforeSave: (at: number) => Promise<void>; afterSave: (at: number) => Promise<void> };
  // Said when it's changed by something other than a person.
  why?: () => string | undefined;
};

const LOCK_WAIT_MS = 15_000;
const LOOK_AGAIN_MS = 3000;
const stampOf = (record: Rec) => String(record.updatedAt ?? '');
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// One tab at a time. A tab that's stuck doesn't keep the others from saving.
async function inTurn<T>(name: string, work: () => Promise<T>): Promise<T> {
  if (!globalThis.navigator?.locks) return work();
  let begun = false;
  try {
    return await navigator.locks.request(name, { signal: AbortSignal.timeout(LOCK_WAIT_MS) }, () => { begun = true; return work(); }) as T;
  } catch (error) {
    if (begun) throw error;
    return work();
  }
}

// Changes that couldn't go into the file wait here for the person to choose.
const asideKey = (key: string) => `${key}:conflict`;
const forgetAside = (key: string) => { try { localStorage.removeItem(asideKey(key)); } catch { /* best effort */ } };
export const setAside = (key: string, record: Rec) => { try { localStorage.setItem(asideKey(key), JSON.stringify(record)); } catch { /* full */ } };

type Copying = Pick<ElsewhereOptions, 'key' | 'saveCopy' | 'leaving' | 'setStatus'>;
async function keepCopy({ key, saveCopy, leaving, setStatus }: Copying, record: Rec, life: PageLife) {
  setStatus('Making a copy…');
  try {
    const path = await saveCopy(record);
    forgetAside(key);
    leaving();
    life.go(path, true);
  } catch (error) { setStatus(`Could not make a copy: ${error instanceof Error ? error.message : String(error)}`); }
}

// Offers what was set aside, now or last time. `record` is it, if it's known.
export async function offerAside(options: Copying, record?: Rec) {
  const life = pageLife();
  let found = record;
  try { found ??= JSON.parse(localStorage.getItem(asideKey(options.key)) || 'null') as Rec | null ?? undefined; } catch { /* unreadable */ }
  if (!found || typeof found !== 'object') return;
  const choice = await choiceDialog('It changed since you made edits here that weren\u2019t saved.', [
    { value: 'copy', label: 'Save my edits as a copy' },
    { value: 'drop', label: 'Discard my edits', danger: true },
  ], { title: 'Unsaved edits', cancelLabel: 'Ask me later' });
  if (choice === 'drop') forgetAside(options.key);
  if (choice === 'copy') await keepCopy(options, found, life);
}

export function watchElsewhere(options: ElsewhereOptions) {
  const { noun, key, read, outside, live } = options;
  const life = pageLife();
  const page = crypto.randomUUID();
  const triedKey = `${key}:tried`;
  // The save this page's changes are on, or nothing for a new file.
  let known: Rec | undefined;
  // Saves of this page's own. One can arrive without this page hearing of it.
  const tried: string[] = [];
  let stale: ChangedElsewhere | undefined;
  let asking = false;
  let lookedAt = Date.now();

  // What was just set here, or by another of your devices, counts over what's
  // stored: this page may not have seen every save since it was opened.
  const set = new Set<string>();
  const remember = (record: Rec | undefined) => {
    set.clear();
    known = record && { updatedAt: stampOf(record), ...Object.fromEntries(Object.keys(outside).map((name) => [name, record[name]])) };
  };
  const isKnown = (latest: Rec) => Boolean(known && stampOf(latest) === known.updatedAt) || tried.includes(stampOf(latest)) || Boolean(live?.times.has(writtenAt(latest)));
  const takeOver = (latest: Rec) => {
    for (const [name, { mine, take }] of Object.entries(outside)) {
      if (!known || same(latest[name], known[name])) continue;
      if (!set.has(name) && same(mine(), known[name])) take(latest[name]);
      known[name] = latest[name];
    }
  };
  return {
    page,
    get stale() { return Boolean(stale); },
    // The save that what's here was made on, for what's kept in this browser.
    base: () => (live ? new Date(Math.max(0, ...live.times)).toISOString() : known?.updatedAt as string | undefined),
    justSet: (...names: string[]) => { for (const name of names) set.add(name); },
    // It was opened, or stored by something else on this page.
    opened: remember,

    // Writes it, or throws ChangedElsewhere. `build` comes after what others
    // changed was taken over.
    save: (build: () => Rec, write: (record: Rec) => Promise<unknown>) => inTurn(`save:${key}`, async () => {
      const latest = await read();
      if (latest ? !isKnown(latest) : Boolean(known)) throw new ChangedElsewhere(noun, !latest);
      if (latest) takeOver(latest);
      const record = build();
      tried.push(stampOf(record));
      try { localStorage.setItem(triedKey, JSON.stringify({ page, stamps: tried.slice(-20) })); } catch { /* best effort */ }
      await live?.beforeSave(writtenAt(record));
      await write(record);
      remember(record);
      await live?.afterSave(writtenAt(record));
      return record;
    }),
    // From here on nothing is saved until the person has chosen.
    stop: (error: ChangedElsewhere) => { stale = error; },
    error: () => stale,

    // What to do with changes found in this browser, now that `latest` is what's
    // stored. `careful` is for ones that can't say what they were made on.
    decide(kept: Kept, latest: Rec, careful = false): 'restore' | 'drop' | 'aside' {
      const at = Date.parse(stampOf(latest)) || 0;
      if (!kept.page) return careful && kept.base !== latest.updatedAt ? 'aside' : kept.savedAt > at ? 'restore' : 'drop';
      if (kept.base === stampOf(latest)) return 'restore';
      try {
        const { page: whose, stamps } = JSON.parse(localStorage.getItem(triedKey) || '{}') as { page?: string; stamps?: string[] };
        if (whose === kept.page && stamps?.includes(stampOf(latest))) return kept.savedAt > at ? 'restore' : 'drop';
      } catch { /* not known, so ask */ }
      return 'aside';
    },
    setAside: (record: Rec) => setAside(key, record),
    forget: () => { try { localStorage.removeItem(triedKey); } catch { /* best effort */ } },

    async resolve() {
      if (asking || !stale) return;
      asking = true;
      const { gone } = stale;
      const choice = await choiceDialog(
        gone ? 'It was deleted in another tab or on another device. Your latest changes here haven\u2019t been saved.'
          : options.why?.() ?? 'It was changed in another tab or on another device. Saving from here would undo those changes, so yours haven\u2019t been saved.',
        [{ value: 'copy', label: 'Save mine as a copy' }, { value: 'drop', label: gone ? 'Discard mine' : 'Discard mine and reload', danger: true }],
        { title: `This ${noun} ${gone ? 'was deleted' : 'has changed'}`, cancelLabel: 'Not now' },
      );
      asking = false;
      if (choice === 'copy') await keepCopy(options, options.record(), life);
      if (choice !== 'drop') return;
      forgetAside(key);
      options.leaving();
      if (gone) life.go(options.home, true); else life.reload();
    },

    // Kept for when it's opened next.
    keepAside: () => setAside(key, options.record()),
    offerAside: (record?: Rec) => offerAside(options, record),

    // Coming back to this page: better to hear now than after typing.
    async look() {
      if (stale || options.unsaved() || !known || Date.now() - lookedAt < LOOK_AGAIN_MS) return;
      lookedAt = Date.now();
      const before = known;
      const latest = await read().catch(() => undefined);
      if (!latest || life.over || stale || known !== before || options.unsaved() || isKnown(latest)) return;
      toast(`This ${noun} was changed in another tab or on another device.`, { label: 'Load the latest', run: () => {
        // Something typed meanwhile is asked about when it's saved.
        if (!options.unsaved()) life.reload();
      } });
    },
  };
}
