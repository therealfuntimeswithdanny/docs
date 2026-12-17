import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { schema } from './schema.ts';

// Small decoration plugins: placeholders, table column alignment and
// find & replace.

// A textblock's text with a map from each character to its document
// position. Inline atoms (mentions, line breaks) count as one character.
export type TextIndex = { text: string; positions: number[]; end: number };
export const indexTextblock = (node: PMNode, start: number): TextIndex => {
  let text = '';
  const positions: number[] = [];
  node.forEach((child, offset) => {
    const pos = start + offset;
    if (child.isText) {
      const value = child.text || '';
      for (let index = 0; index < value.length; index += 1) positions.push(pos + index);
      text += value;
    } else {
      positions.push(pos);
      text += child.type.name === 'hard_break' ? '\n' : '\uFFFC';
    }
  });
  return { text, positions, end: start + node.content.size };
};
export const rangeFromIndex = (index: TextIndex, from: number, to: number) => ({
  from: index.positions[from] ?? index.end,
  to: to > 0 ? (index.positions[to - 1] ?? index.end - 1) + 1 : index.positions[0] ?? index.end,
});

export const placeholderPlugin = () => new Plugin({
  props: {
    decorations(state) {
      const decorations: Decoration[] = [];
      const { doc, selection } = state;
      const bodyEmpty = doc.childCount === 2 && doc.child(1).type === schema.nodes.paragraph && doc.child(1).content.size === 0;
      doc.forEach((node, offset, index) => {
        let label = '';
        if (node.type === schema.nodes.title && !node.content.size) label = 'Untitled document';
        else if (index === 1 && bodyEmpty) label = 'Start writing — type / for blocks, @ to mention someone';
        else if (node.type === schema.nodes.heading && !node.content.size) label = `Heading ${node.attrs.level}`;
        else if (node.type === schema.nodes.blockquote && !node.content.size) label = 'Quote';
        else if (node.type === schema.nodes.paragraph && !node.content.size && selection.empty
          && selection.$from.depth === 1 && selection.$from.index(0) === index) label = 'Type / for blocks';
        if (label) decorations.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-empty', 'data-placeholder': label }));
      });
      return DecorationSet.create(doc, decorations);
    },
  },
});

// Column alignment lives on the table node; cells pick it up as a style.
export const tableAlignPlugin = () => new Plugin({
  props: {
    decorations(state) {
      const decorations: Decoration[] = [];
      state.doc.descendants((node, pos) => {
        if (node.type !== schema.nodes.table) return !node.isTextblock;
        const alignments = (node.attrs.columnAlignments as string[]) || [];
        if (!alignments.some((value) => value && value !== 'left')) return false;
        node.forEach((row, rowOffset) => {
          row.forEach((cell, cellOffset, column) => {
            const align = alignments[column];
            if (!align || align === 'left') return;
            const cellPos = pos + 1 + rowOffset + 1 + cellOffset;
            decorations.push(Decoration.node(cellPos, cellPos + cell.nodeSize, { style: `text-align:${align}` }));
          });
        });
        return false;
      });
      return DecorationSet.create(state.doc, decorations);
    },
  },
});

// --- Find & replace ---
type FindState = { query: string; matchCase: boolean; matches: Array<{ from: number; to: number }>; current: number };
export const findKey = new PluginKey<FindState>('ccFind');

const findMatches = (doc: PMNode, query: string, matchCase: boolean) => {
  const matches: Array<{ from: number; to: number }> = [];
  if (!query) return matches;
  const needle = matchCase ? query : query.toLowerCase();
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const index = indexTextblock(node, pos + 1);
    const haystack = matchCase ? index.text : index.text.toLowerCase();
    let at = haystack.indexOf(needle);
    while (at >= 0 && matches.length < 2000) {
      matches.push(rangeFromIndex(index, at, at + needle.length));
      at = haystack.indexOf(needle, at + Math.max(1, needle.length));
    }
    return false;
  });
  return matches;
};

export const findPlugin = () => new Plugin<FindState>({
  key: findKey,
  state: {
    init: () => ({ query: '', matchCase: false, matches: [], current: 0 }),
    apply(tr, value) {
      const meta = tr.getMeta(findKey) as Partial<FindState> | undefined;
      if (!meta && !tr.docChanged) return value;
      const query = meta?.query ?? value.query;
      const matchCase = meta?.matchCase ?? value.matchCase;
      const matches = findMatches(tr.doc, query, matchCase);
      let current = meta?.current ?? value.current;
      if (!matches.length) current = 0;
      else current = ((current % matches.length) + matches.length) % matches.length;
      return { query, matchCase, matches, current };
    },
  },
  props: {
    decorations(state) {
      const find = findKey.getState(state);
      if (!find?.query || !find.matches.length) return null;
      return DecorationSet.create(state.doc, find.matches.map((match, index) => Decoration.inline(match.from, match.to, {
        class: index === find.current ? 'doc-find-match is-current' : 'doc-find-match',
      })));
    },
  },
});

export const setFind = (state: EditorState, patch: Partial<FindState>): Transaction => {
  const tr = state.tr.setMeta(findKey, patch).setMeta('addToHistory', false);
  return tr;
};
export const selectFindMatch = (state: EditorState, delta: number): Transaction | undefined => {
  const find = findKey.getState(state);
  if (!find?.matches.length) return undefined;
  const current = ((find.current + delta) % find.matches.length + find.matches.length) % find.matches.length;
  const match = find.matches[current];
  return state.tr.setMeta(findKey, { current }).setSelection(TextSelection.create(state.doc, match.from, match.to)).scrollIntoView();
};
export const replaceFindMatch = (state: EditorState, replacement: string, all: boolean): Transaction | undefined => {
  const find = findKey.getState(state);
  if (!find?.matches.length) return undefined;
  const tr = state.tr;
  const targets = all ? [...find.matches].reverse() : [find.matches[find.current]];
  for (const match of targets) {
    const marks = state.doc.resolve(match.from).marksAcross(state.doc.resolve(match.to)) || [];
    if (replacement) tr.replaceWith(match.from, match.to, schema.text(replacement, marks));
    else tr.delete(match.from, match.to);
  }
  return tr.scrollIntoView();
};
