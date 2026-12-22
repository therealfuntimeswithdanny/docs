import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { findBlanks, nextBlank, type Blank } from '../../shared/blanks.ts';
import { indexTextblock, rangeFromIndex } from './plugins.ts';
import { schema } from './schema.ts';

// Filling in a document's blanks: while it's on, they're highlighted, and Tab
// in one goes to the next. Anywhere else Tab does what it always does.
// `current` is the blank being filled in, and grows with what's typed there, but
// not onto a new line. It turns itself off once there are none left.

type FillState = { on: boolean; blanks: Blank[]; current?: Blank };
export const fillKey = new PluginKey<FillState>('ccFill');

export function documentBlanks(doc: PMNode): Blank[] {
  const blanks: Blank[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    const index = indexTextblock(node, pos + 1);
    for (const { from, to } of findBlanks(index.text)) {
      const range = rangeFromIndex(index, from, to);
      if (!doc.rangeHasMark(range.from, range.to, schema.marks.code)) blanks.push(range);
    }
    return false;
  });
  return blanks;
}

const within = (state: Pick<EditorState, 'selection'>, blank?: Blank): blank is Blank =>
  Boolean(blank) && state.selection.from >= blank!.from && state.selection.to <= blank!.to;

// Whether the selection is a whole blank, as Tab leaves it.
export const blankSelected = (state: EditorState) => {
  const { from, to } = state.selection;
  return Boolean(fillKey.getState(state)?.blanks.some((blank) => blank.from === from && blank.to === to));
};

const select = (state: EditorState, blank: Blank) =>
  state.tr.setSelection(TextSelection.create(state.doc, blank.from, blank.to)).setMeta(fillKey, { on: true, current: blank }).scrollIntoView();

// Goes to the next blank, turning this on if it was off. Undefined if there
// are none.
export function goToBlank(state: EditorState, back = false): Transaction | undefined {
  const fill = fillKey.getState(state);
  const at = within(state, fill?.current) ? fill!.current! : state.selection;
  // Where the cursor is just before a blank, that's the next one.
  const blank = nextBlank(documentBlanks(state.doc), (one) => (one.to <= at.from ? -1 : one.from >= at.to ? 1 : 0), back);
  return blank && select(state, blank);
}
export const stopFilling = (state: EditorState) => state.tr.setMeta(fillKey, { on: false });

export const fillPlugin = () => new Plugin<FillState>({
  key: fillKey,
  state: {
    init: () => ({ on: false, blanks: [] }),
    apply(tr, value, _old, state) {
      const meta = tr.getMeta(fillKey) as { on: boolean; current?: Blank } | undefined;
      if (meta && !meta.on) return { on: false, blanks: [] };
      if (!meta && !value.on) return value;
      const mapped = value.current && { from: tr.mapping.map(value.current.from, -1), to: tr.mapping.map(value.current.to, 1) };
      const place = meta?.current ?? mapped;
      const current = within(state, place) && tr.doc.resolve(place.from).sameParent(tr.doc.resolve(place.to)) ? place : undefined;
      const blanks = meta || tr.docChanged ? documentBlanks(tr.doc) : value.blanks;
      return { on: Boolean(blanks.length || current), blanks, current };
    },
  },
  props: {
    decorations(state) {
      const fill = fillKey.getState(state);
      return fill?.on ? DecorationSet.create(state.doc, fill.blanks.map(({ from, to }) => Decoration.inline(from, to, { class: 'doc-blank' }))) : null;
    },
    handleKeyDown(view, event) {
      const fill = fillKey.getState(view.state);
      if (!fill?.on || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return false;
      if (event.key === 'Escape') { view.dispatch(stopFilling(view.state)); return true; }
      if (event.key !== 'Tab' || !(fill.current || blankSelected(view.state))) return false;
      // Out of the last one, this Tab only finishes: it doesn't indent a list
      // or leave the page.
      view.dispatch(goToBlank(view.state, event.shiftKey)
        ?? stopFilling(view.state).setSelection(TextSelection.create(view.state.doc, view.state.selection.to)));
      return true;
    },
    // Clicking a blank selects all of it, ready to type over.
    handleClick(view, pos) {
      const fill = fillKey.getState(view.state);
      const blank = fill?.on ? fill.blanks.find(({ from, to }) => pos > from && pos < to) : undefined;
      if (!blank || blankSelected(view.state)) return false;
      view.dispatch(select(view.state, blank));
      return true;
    },
  },
});
