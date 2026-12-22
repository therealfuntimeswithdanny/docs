import type { Dictionary, LoadedDictionary } from './dictionary.ts';

// Spelling & grammar checking with Harper, running locally in WASM, and the
// card that offers its suggestions. The document editor draws what it finds as
// decorations (editor/spellcheck.ts), text boxes as underlines
// (fieldSpelling.ts). Nothing that's checked leaves the browser.

type HarperLint = import('harper.js').Lint;
type HarperLinter = import('harper.js').Linter;
type Suggestion = { kind: number; text: string };
// A problem in `text`, from `start` to `end`.
export type Lint = { text: string; start: number; end: number; message: string; kind: string; suggestions: Suggestion[]; raw: HarperLint };

const PREF_KEY = 'docs:spellcheck';
// One copy of the dictionary per account: what is in the checker is written to
// the account's public record, so nobody else's words may get into it.
const wordsKey = (did: string) => `docs:harper-words:${did}`;
const ignoredKey = (did: string) => `docs:harper-ignored:${did}`;
const OLD_WORDS_KEY = 'docs:harper-words';
const OLD_IGNORED_KEY = 'docs:harper-ignored';

// Whether checking is on in this browser, in documents and forms alike.
export const spellPreference = () => {
  try { return localStorage.getItem(PREF_KEY) !== 'off'; } catch { return true; }
};
export const setSpellPreference = (on: boolean) => {
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch { /* best effort */ }
};

// The copy from when there was one for everybody goes to the first account to
// open AT Drive. Not to someone only answering a form, who may not be the
// person whose browser it is.
export function adoptOldDictionary(did: string) {
  try {
    for (const [old, key] of [[OLD_WORDS_KEY, wordsKey(did)], [OLD_IGNORED_KEY, ignoredKey(did)]]) {
      const value = localStorage.getItem(old);
      if (value !== null && localStorage.getItem(key) === null) localStorage.setItem(key, value);
      localStorage.removeItem(old);
    }
  } catch { /* best effort */ }
}

export type SpellDeps = {
  did: string;
  loadRemoteDictionary: () => Promise<LoadedDictionary>;
  // Reads the stored dictionary, passes it to `merge`, and writes the result.
  saveRemoteDictionary: (merge: (current: Dictionary) => Promise<Dictionary>) => Promise<void>;
  // A change to the dictionary is only in this browser for now.
  onUnsaved?: (error: unknown) => void;
};
export type Checker = ReturnType<typeof createChecker>;

const SYNC_DELAY_MS = 1500;

export function createChecker(deps: SpellDeps) {
  let linterPromise: Promise<HarperLinter | undefined> | undefined;
  const cache = new Map<string, Lint[]>();

  const getLinter = () => {
    linterPromise ??= (async () => {
      try {
        const { LocalLinter, Dialect, createBinaryModuleFromUrl } = await import('harper.js');
        const linter = new LocalLinter({
          binary: createBinaryModuleFromUrl('/assets/harper_wasm_slim_bg.wasm', 'slim'),
          dialect: Dialect.American,
        });
        await linter.setup();
        try {
          const words = JSON.parse(localStorage.getItem(wordsKey(deps.did)) || '[]') as unknown;
          if (Array.isArray(words)) await linter.importWords(words.filter((word): word is string => typeof word === 'string'));
          const ignored = localStorage.getItem(ignoredKey(deps.did));
          if (ignored) await linter.importIgnoredLints(ignored);
        } catch { /* A corrupt local cache isn't worth blocking the linter for. */ }
        try {
          // The personal dictionary is the shared cc.coffeencode.dictionary record
          // in the person's repo, so it follows them across browsers and apps
          // (Coffee & Code uses it too); localStorage is the offline cache.
          const remote = await deps.loadRemoteDictionary();
          if (remote.words.length) {
            await linter.importWords(remote.words);
            const merged = [...new Set([...(await linter.exportWords()), ...remote.words])];
            try { localStorage.setItem(wordsKey(deps.did), JSON.stringify(merged)); } catch { /* cache only */ }
          }
          for (const ignored of remote.ignored) {
            try { await linter.importIgnoredLints(ignored); } catch { /* skip one that won't parse */ }
          }
        } catch { /* Missing record or pre-permission session — local only. */ }
        return linter as HarperLinter;
      } catch {
        return undefined;
      }
    })();
    return linterPromise;
  };

  // --- Dictionary ---
  const exportAndCache = async (linter: HarperLinter): Promise<Dictionary> => {
    const [words, ignored] = await Promise.all([linter.exportWords(), linter.exportIgnoredLints()]);
    try {
      localStorage.setItem(wordsKey(deps.did), JSON.stringify(words));
      localStorage.setItem(ignoredKey(deps.did), ignored);
    } catch { /* cache only */ }
    return { words, ignored };
  };
  const sync = async () => {
    const linter = await getLinter();
    if (!linter) return;
    // Other apps may have added words or ignored warnings since we loaded:
    // take theirs into the linter first, so the write keeps both.
    await deps.saveRemoteDictionary(async (current) => {
      if (current.words.length) await linter.importWords(current.words);
      if (current.ignored) {
        try { await linter.importIgnoredLints(current.ignored); } catch { /* opaque to us if it won't parse */ }
      }
      return exportAndCache(linter);
    }).catch((error: unknown) => deps.onUnsaved?.(error));
  };
  let syncTimer: number | undefined;
  // Sends what's waiting to be saved now, before the person may leave.
  const flush = async () => {
    if (syncTimer === undefined) return;
    window.clearTimeout(syncTimer);
    syncTimer = undefined;
    await sync();
  };
  const changed = async (linter: HarperLinter) => {
    cache.clear();
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => void flush(), SYNC_DELAY_MS);
    await exportAndCache(linter);
  };

  return {
    // Loads the checker, and says whether it could.
    ready: async () => Boolean(await getLinter()),

    // The problems in a piece of text, remembered by the text.
    lint: async (text: string, heading = false): Promise<Lint[]> => {
      const linter = await getLinter();
      if (!linter) return [];
      const key = `${heading ? 'h' : 'p'}:${text}`;
      const cached = cache.get(key);
      if (cached) return cached;
      const lints = await linter.lint(text, { language: 'plaintext', ...(heading ? { forceAllHeadings: true } : {}) });
      const result = lints.map((lint) => {
        const span = lint.span();
        return {
          text,
          start: span.start,
          end: span.end,
          message: lint.message(),
          kind: lint.lint_kind(),
          suggestions: lint.suggestions().map((item) => ({ kind: item.kind(), text: item.get_replacement_text() })),
          raw: lint,
        };
      });
      cache.set(key, result);
      if (cache.size > 2000) cache.delete(cache.keys().next().value as string);
      return result;
    },

    // Only for whole passages: a few words with typos in them don't pass.
    isEnglish: async (text: string) => Boolean(await (await getLinter())?.isLikelyEnglish(text)),

    addWord: async (word: string) => {
      const linter = await getLinter();
      if (!linter || !word) return;
      await linter.importWords([word]);
      await changed(linter);
    },
    ignore: async (lint: Lint) => {
      const linter = await getLinter();
      if (!linter) return;
      await linter.ignoreLint(lint.text, lint.raw);
      await changed(linter);
    },
    flush,
  };
}

// --- The suggestion card ---
export type SpellCard = {
  lint: Lint;
  // The words the problem is about, as they are now.
  problem: string;
  // The words' place on screen. The card goes under them, or above when
  // there's no room (a phone's keyboard, say).
  at: { left: number; top: number; bottom: number };
  // Where the card goes: a dialog's text can only have one inside the dialog.
  parent?: HTMLElement;
  // Said under the suggestions.
  note?: string;
  // Puts `text` where the problem is, or after it.
  replace: (text: string, after: boolean) => void;
  // The dictionary changed, so everything should be checked again.
  recheck: () => void;
  // More to offer besides adding the word and ignoring the problem.
  more?: Array<{ label: string; run: () => void }>;
};

export function createSpellCard(checker: Checker) {
  const card = document.createElement('div');
  card.className = 'draft-spell-pop';
  card.hidden = true;
  card.addEventListener('mousedown', (event) => event.preventDefault());
  document.body.append(card);
  const hide = () => { card.hidden = true; };

  const show = ({ lint, problem, at, parent = document.body, note, replace, recheck, more = [] }: SpellCard) => {
    card.replaceChildren();
    const kind = document.createElement('span');
    kind.className = 'draft-spell-pop__kind';
    kind.textContent = lint.kind === 'Spelling' ? 'Spelling' : 'Grammar';
    const message = document.createElement('p');
    message.className = 'draft-spell-pop__message';
    message.textContent = lint.message;
    card.append(kind, message);
    for (const suggestion of lint.suggestions.slice(0, 5)) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'draft-spell-pop__suggestion';
      item.textContent = suggestion.kind === 1 ? `Remove “${problem}”` : suggestion.text;
      // Harper: 0 = replace, 1 = remove, 2 = insert after.
      item.addEventListener('click', () => {
        replace(suggestion.kind === 1 ? '' : suggestion.text, suggestion.kind === 2);
        hide();
      });
      card.append(item);
    }
    const actions = document.createElement('div');
    actions.className = 'draft-spell-pop__actions';
    const minor = (label: string, run: () => void | Promise<void>) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'draft-spell-pop__minor';
      item.textContent = label;
      item.addEventListener('click', () => { hide(); void run(); });
      actions.append(item);
    };
    if (lint.kind === 'Spelling') minor('Add to dictionary', async () => { await checker.addWord(problem.trim()); recheck(); });
    minor('Ignore', async () => { await checker.ignore(lint); recheck(); });
    for (const { label, run } of more) minor(label, run);
    card.append(actions);
    if (note && lint.kind === 'Spelling') {
      const line = document.createElement('p');
      line.className = 'draft-spell-pop__note';
      line.textContent = note;
      card.append(line);
    }
    if (card.parentElement !== parent) parent.append(card);
    card.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - 316))}px`;
    card.hidden = false;
    const below = at.bottom + 8, above = at.top - 8 - card.offsetHeight;
    const room = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
    card.style.top = `${below + card.offsetHeight > room && above > 0 ? above : Math.min(below, window.innerHeight - 10)}px`;
  };
  return { show, hide, get shown() { return !card.hidden; }, remove: () => card.remove() };
}
