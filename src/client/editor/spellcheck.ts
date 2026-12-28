import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { indexTextblock, rangeFromIndex } from './plugins.ts';
import { schema } from './schema.ts';
import { type Checker, createChecker, createSpellCard, type Lint, setSpellPreference, type SpellDeps, spellPreference } from '../spelling.ts';

// Spelling & grammar checking in the document editor. Each textblock is
// checked on its own (spelling.ts), and problems are drawn as decorations so
// they move with the text as you type.

type SpellState = { enabled: boolean; decorations: DecorationSet };
type LintSpec = { lint: Lint };

export const spellKey = new PluginKey<SpellState>('ccSpell');

const checkable = (node: PMNode) => node.isTextblock && node.type !== schema.nodes.code_block;

// `checker` is given when something else on the page checks with it too.
export function createSpellcheck(deps: SpellDeps, checker: Checker = createChecker(deps)) {
  const card = createSpellCard(checker);
  let timer: number | undefined;
  let generation = 0;
  let activeView: EditorView | undefined;

  const runLint = async (view: EditorView) => {
    const run = ++generation;
    const state = spellKey.getState(view.state);
    if (!state?.enabled) return;
    if (!await checker.ready() || run !== generation) return;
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
      let lints: Lint[];
      try {
        lints = await checker.lint(index.text, node.type === schema.nodes.heading);
      } catch { continue; }
      if (run !== generation) return;
      for (const lint of lints) {
        if (lint.end <= lint.start) continue;
        const range = rangeFromIndex(index, lint.start, lint.end);
        decorations.push(Decoration.inline(range.from, range.to, {
          class: lint.kind === 'Spelling' ? 'doc-lint doc-lint--spelling' : 'doc-lint doc-lint--grammar',
        }, { lint } satisfies LintSpec));
      }
    }
    if (run !== generation || view.state.doc !== doc) return;
    view.dispatch(view.state.tr.setMeta(spellKey, { decorations: DecorationSet.create(doc, decorations) }).setMeta('addToHistory', false));
  };

  const schedule = (view: EditorView, delay = 700) => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => void runLint(view), delay);
  };

  // --- Suggestion card ---
  const lintAtSelection = (state: EditorState) => {
    const spell = spellKey.getState(state);
    if (!spell?.enabled) return undefined;
    const { from, to } = state.selection;
    const found = spell.decorations.find(Math.max(0, from - 1), to + 1, (spec) => Boolean((spec as LintSpec).lint));
    return found.find((item) => item.from <= from && item.to >= to) || undefined;
  };

  const showCard = (view: EditorView) => {
    const found = lintAtSelection(view.state);
    if (!found || !view.hasFocus()) { card.hide(); return; }
    card.show({
      lint: (found.spec as LintSpec).lint,
      problem: view.state.doc.textBetween(found.from, found.to, '', '\uFFFC'),
      at: { left: view.coordsAtPos(found.from).left, top: view.coordsAtPos(found.from).top, bottom: view.coordsAtPos(found.to).bottom },
      replace: (text, after) => {
        const tr = view.state.tr;
        if (!text) tr.delete(found.from, found.to);
        else if (after) tr.insertText(text, found.to);
        else tr.insertText(text, found.from, found.to);
        view.dispatch(tr);
        view.focus();
      },
      recheck: () => schedule(view, 50),
    });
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
      const onScroll = () => card.hide();
      document.addEventListener('scroll', onScroll, { capture: true, passive: true });
      return {
        update(updated, previous) {
          const before = spellKey.getState(previous);
          const now = spellKey.getState(updated.state);
          if (now?.enabled && (updated.state.doc !== previous.doc || !before?.enabled)) schedule(updated);
          // Suggestions follow the caret; fresh lint results arriving in the
          // background never pop a card open on their own.
          if (updated.state.selection !== previous.selection || updated.state.doc !== previous.doc) {
            showCard(updated);
          } else if (before?.decorations !== now?.decorations && card.shown) {
            showCard(updated);
          }
        },
        destroy() {
          document.removeEventListener('scroll', onScroll, { capture: true });
          card.remove();
        },
      };
    },
  });

  const setEnabled = (view: EditorView, enabled: boolean) => {
    setSpellPreference(enabled);
    view.dispatch(view.state.tr.setMeta(spellKey, { enabled }).setMeta('addToHistory', false));
    if (enabled) schedule(view, 50);
    else card.hide();
  };

  return {
    plugin,
    setEnabled,
    isEnabled: (state: EditorState) => Boolean(spellKey.getState(state)?.enabled),
    hide: card.hide,
    get view() { return activeView; },
  };
}
