import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { indexTextblock, rangeFromIndex } from './plugins.ts';
import { schema } from './schema.ts';

// Spelling & grammar checking with Harper, running locally in WASM. Each
// textblock is linted on its own (results cached by text), and problems are
// drawn as decorations so they move with the text as you type.

type HarperLint = import('harper.js').Lint;
type HarperLinter = import('harper.js').Linter;
type Suggestion = { kind: number; text: string };
type BlockLint = { start: number; end: number; message: string; kind: string; suggestions: Suggestion[]; raw: HarperLint };
type SpellState = { enabled: boolean; decorations: DecorationSet };
type LintSpec = { lint: BlockLint; text: string };

export const spellKey = new PluginKey<SpellState>('ccSpell');

const SPELL_PREF_KEY = 'docs:spellcheck';
const SPELL_WORDS_KEY = 'docs:harper-words';
const SPELL_IGNORED_KEY = 'docs:harper-ignored';

export const spellPreference = () => {
  try { return localStorage.getItem(SPELL_PREF_KEY) !== 'off'; } catch { return true; }
};

type Dictionary = { words: string[]; ignored: string };

export type SpellDeps = {
  loadRemoteDictionary: () => Promise<{ words: string[]; ignored: string[] }>;
  // Reads the stored dictionary, passes it to `merge`, and writes the result.
  saveRemoteDictionary: (merge: (current: Dictionary) => Promise<Dictionary>) => Promise<void>;
};

const checkable = (node: PMNode) => node.isTextblock && node.type !== schema.nodes.code_block;

export function createSpellcheck(deps: SpellDeps) {
  let linterPromise: Promise<HarperLinter | undefined> | undefined;
  const cache = new Map<string, BlockLint[]>();
  let timer: number | undefined;
  let generation = 0;
  let activeView: EditorView | undefined;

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
          const words = JSON.parse(localStorage.getItem(SPELL_WORDS_KEY) || '[]') as unknown;
          if (Array.isArray(words)) await linter.importWords(words.filter((word): word is string => typeof word === 'string'));
          const ignored = localStorage.getItem(SPELL_IGNORED_KEY);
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
            try { localStorage.setItem(SPELL_WORDS_KEY, JSON.stringify(merged)); } catch { /* cache only */ }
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

  let dictionaryTimer: number | undefined;
  const syncDictionary = () => {
    if (dictionaryTimer) window.clearTimeout(dictionaryTimer);
    dictionaryTimer = window.setTimeout(() => {
      void (async () => {
        const linter = await getLinter();
        if (!linter) return;
        const exportAndCache = async (): Promise<Dictionary> => {
          const [words, ignored] = await Promise.all([linter.exportWords(), linter.exportIgnoredLints()]);
          try {
            localStorage.setItem(SPELL_WORDS_KEY, JSON.stringify(words));
            localStorage.setItem(SPELL_IGNORED_KEY, ignored);
          } catch { /* cache only */ }
          return { words, ignored };
        };
        await exportAndCache();
        // Other apps may have added words or ignored warnings since we loaded:
        // take theirs into the linter first, so the write keeps both.
        await deps.saveRemoteDictionary(async (current) => {
          if (current.words.length) await linter.importWords(current.words);
          if (current.ignored) {
            try { await linter.importIgnoredLints(current.ignored); } catch { /* opaque to us if it won't parse */ }
          }
          return exportAndCache();
        }).catch(() => {});
      })();
    }, 1500);
  };

  const lintText = async (linter: HarperLinter, text: string, heading: boolean): Promise<BlockLint[]> => {
    const key = `${heading ? 'h' : 'p'}:${text}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const lints = await linter.lint(text, { language: 'plaintext', ...(heading ? { forceAllHeadings: true } : {}) });
    const result = lints.map((lint) => {
      const span = lint.span();
      return {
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
  };

  const runLint = async (view: EditorView) => {
    const run = ++generation;
    const state = spellKey.getState(view.state);
    if (!state?.enabled) return;
    const linter = await getLinter();
    if (!linter || run !== generation) return;
    const doc = view.state.doc;
    const decorations: Decoration[] = [];
    const blocks: Array<{ node: PMNode; pos: number }> = [];
    doc.descendants((node, pos) => {
      if (node.isTextblock) {
        if (checkable(node) && node.content.size) blocks.push({ node, pos });
        return false;
      }
      return true;
    });
    for (const { node, pos } of blocks) {
      const index = indexTextblock(node, pos + 1);
      if (!index.text.trim()) continue;
      let lints: BlockLint[];
      try {
        lints = await lintText(linter, index.text, node.type === schema.nodes.heading);
      } catch { continue; }
      if (run !== generation) return;
      for (const lint of lints) {
        if (lint.end <= lint.start) continue;
        const range = rangeFromIndex(index, lint.start, lint.end);
        decorations.push(Decoration.inline(range.from, range.to, {
          class: lint.kind === 'Spelling' ? 'doc-lint doc-lint--spelling' : 'doc-lint doc-lint--grammar',
        }, { lint, text: index.text } satisfies LintSpec));
      }
    }
    if (run !== generation || view.state.doc !== doc) return;
    view.dispatch(view.state.tr.setMeta(spellKey, { decorations: DecorationSet.create(doc, decorations) }).setMeta('addToHistory', false));
  };

  const schedule = (view: EditorView, delay = 700) => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => void runLint(view), delay);
  };

  // --- Suggestion popover ---
  const popover = document.createElement('div');
  popover.className = 'draft-spell-pop';
  popover.hidden = true;
  popover.addEventListener('mousedown', (event) => event.preventDefault());
  document.body.append(popover);
  const hide = () => { popover.hidden = true; };

  const lintAtSelection = (state: EditorState) => {
    const spell = spellKey.getState(state);
    if (!spell?.enabled) return undefined;
    const { from, to } = state.selection;
    const found = spell.decorations.find(Math.max(0, from - 1), to + 1, (spec) => Boolean((spec as LintSpec).lint));
    return found.find((item) => item.from <= from && item.to >= to) || undefined;
  };

  const showPopover = (view: EditorView) => {
    const found = lintAtSelection(view.state);
    if (!found || !view.hasFocus()) { hide(); return; }
    const { lint, text } = found.spec as LintSpec;
    const problem = view.state.doc.textBetween(found.from, found.to, '', '\uFFFC');
    popover.replaceChildren();
    const kind = document.createElement('span');
    kind.className = 'draft-spell-pop__kind';
    kind.textContent = lint.kind === 'Spelling' ? 'Spelling' : 'Grammar';
    const message = document.createElement('p');
    message.className = 'draft-spell-pop__message';
    message.textContent = lint.message;
    popover.append(kind, message);
    for (const suggestion of lint.suggestions.slice(0, 5)) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'draft-spell-pop__suggestion';
      item.textContent = suggestion.kind === 1 ? `Remove “${problem}”` : suggestion.text;
      item.addEventListener('click', () => {
        const tr = view.state.tr;
        // Harper: 0 = replace, 1 = remove, 2 = insert after.
        if (suggestion.kind === 1) tr.delete(found.from, found.to);
        else if (suggestion.kind === 2) tr.insertText(suggestion.text, found.to);
        else tr.insertText(suggestion.text, found.from, found.to);
        view.dispatch(tr);
        hide();
        view.focus();
      });
      popover.append(item);
    }
    const actions = document.createElement('div');
    actions.className = 'draft-spell-pop__actions';
    const minor = (label: string, run: () => Promise<void>) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'draft-spell-pop__minor';
      item.textContent = label;
      item.addEventListener('click', () => {
        hide();
        void run().then(() => { cache.clear(); schedule(view, 50); });
      });
      actions.append(item);
    };
    if (lint.kind === 'Spelling') {
      minor('Add to dictionary', async () => {
        const linter = await getLinter();
        const word = problem.trim();
        if (!linter || !word) return;
        await linter.importWords([word]);
        syncDictionary();
      });
    }
    minor('Ignore', async () => {
      const linter = await getLinter();
      if (!linter) return;
      await linter.ignoreLint(text, lint.raw);
      syncDictionary();
    });
    popover.append(actions);
    const coords = view.coordsAtPos(found.from);
    const bottom = view.coordsAtPos(found.to).bottom;
    popover.style.left = `${Math.max(8, Math.min(coords.left, window.innerWidth - 316))}px`;
    popover.style.top = `${Math.min(bottom + 8, window.innerHeight - 10)}px`;
    popover.hidden = false;
  };

  const plugin = new Plugin<SpellState>({
    key: spellKey,
    state: {
      init: () => ({ enabled: spellPreference(), decorations: DecorationSet.empty }),
      apply(tr, value) {
        const meta = tr.getMeta(spellKey) as Partial<SpellState> | undefined;
        let { enabled, decorations } = value;
        if (meta?.enabled !== undefined) {
          enabled = meta.enabled;
          if (!enabled) decorations = DecorationSet.empty;
        }
        if (meta?.decorations) decorations = enabled ? meta.decorations : DecorationSet.empty;
        else if (tr.docChanged) decorations = decorations.map(tr.mapping, tr.doc);
        return { enabled, decorations };
      },
    },
    props: {
      decorations: (state) => spellKey.getState(state)?.decorations,
      // The browser's own checker takes over while Harper is switched off.
      attributes: (state): Record<string, string> => ({ spellcheck: spellKey.getState(state)?.enabled ? 'false' : 'true' }),
    },
    view(view) {
      activeView = view;
      if (spellPreference()) {
        if ('requestIdleCallback' in window) window.requestIdleCallback(() => schedule(view, 0), { timeout: 3000 });
        else schedule(view, 1500);
      }
      const onScroll = () => hide();
      document.addEventListener('scroll', onScroll, { capture: true, passive: true });
      return {
        update(updated, previous) {
          const before = spellKey.getState(previous);
          const now = spellKey.getState(updated.state);
          if (now?.enabled && (updated.state.doc !== previous.doc || !before?.enabled)) schedule(updated);
          // Suggestions follow the caret; fresh lint results arriving in the
          // background never pop a card open on their own.
          if (updated.state.selection !== previous.selection || updated.state.doc !== previous.doc) {
            showPopover(updated);
          } else if (before?.decorations !== now?.decorations && !popover.hidden) {
            showPopover(updated);
          }
        },
        destroy() {
          document.removeEventListener('scroll', onScroll, { capture: true });
          popover.remove();
        },
      };
    },
  });

  const setEnabled = (view: EditorView, enabled: boolean) => {
    try { localStorage.setItem(SPELL_PREF_KEY, enabled ? 'on' : 'off'); } catch { /* best effort */ }
    view.dispatch(view.state.tr.setMeta(spellKey, { enabled }).setMeta('addToHistory', false));
    if (enabled) schedule(view, 50);
    else hide();
  };

  return {
    plugin,
    setEnabled,
    isEnabled: (state: EditorState) => Boolean(spellKey.getState(state)?.enabled),
    hide,
    get view() { return activeView; },
  };
}
