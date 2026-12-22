import { baseKeymap, chainCommands, exitCode, setBlockType, toggleMark } from 'prosemirror-commands';
import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type MarkType, type Node as PMNode, type NodeType, type ResolvedPos } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import {
  addColumnAfter, addRowAfter, CellSelection, goToNextCell, isInTable, selectedRect,
} from 'prosemirror-tables';
import { redoCommand, undoCommand } from './history.ts';
import type { LineHeight } from './leafletFormat.ts';
import { schema, type Alignment } from './schema.ts';

// Editing commands shared by the keymap, the menus and the toolbar.

const { nodes, marks } = schema;

export type BlockKind = 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'blockquote' | 'code_block' | 'bullet_list' | 'ordered_list';

// The top-level body block (direct child of the doc) around a position.
export const topBlockDepth = ($pos: ResolvedPos) => ($pos.depth >= 1 ? 1 : 0);
export const topBlockAt = (state: EditorState, $pos = state.selection.$from) => {
  if ($pos.depth < 1) {
    const node = state.selection instanceof NodeSelection ? state.selection.node : undefined;
    return node ? { node, pos: state.selection.from } : undefined;
  }
  return { node: $pos.node(1), pos: $pos.before(1) };
};
const inTitleArea = (state: EditorState) => {
  const name = state.selection.$from.node(1)?.type.name;
  return name === 'title';
};

export const toggle = (type: MarkType, attrs?: Record<string, unknown>): Command => (state, dispatch) => {
  if (inTitleArea(state)) return false;
  return toggleMark(type, attrs)(state, dispatch);
};

export const markActive = (state: EditorState, type: MarkType) => {
  const { from, $from, to, empty } = state.selection;
  if (empty) return Boolean(type.isInSet(state.storedMarks || $from.marks()));
  return state.doc.rangeHasMark(from, to, type);
};

// The block kind under the cursor, for the toolbar's paragraph-style state.
export const currentBlockKind = (state: EditorState): BlockKind | undefined => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type === nodes.bullet_list) return 'bullet_list';
    if (node.type === nodes.ordered_list) return 'ordered_list';
  }
  const parent = $from.parent;
  if (parent.type === nodes.heading) return `heading${Math.min(3, parent.attrs.level)}` as BlockKind;
  if (parent.type === nodes.blockquote) return 'blockquote';
  if (parent.type === nodes.code_block) return 'code_block';
  if (parent.type === nodes.paragraph) return 'paragraph';
  return undefined;
};

const inList = (state: EditorState) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type === nodes.list_item) return true;
  }
  return false;
};
const liftOutOfLists = (state: EditorState, dispatch?: (tr: Transaction) => void) => {
  let current = state;
  let tr: Transaction | undefined;
  let guard = 0;
  while (inList(current) && guard++ < 8) {
    let next: Transaction | undefined;
    if (!liftListItem(nodes.list_item)(current, (t) => { next = t; }) || !next) break;
    tr = tr ? tr : current.tr;
    next.steps.forEach((step) => tr!.step(step));
    tr.setSelection(next.selection.map(tr.doc, tr.mapping.slice(tr.steps.length)));
    current = current.apply(next);
  }
  if (tr && dispatch) dispatch(tr);
  return current;
};

export const setBlock = (kind: BlockKind): Command => (state, dispatch) => {
  if (inTitleArea(state)) return false;
  if (state.selection instanceof CellSelection) return false;
  if (kind === 'bullet_list' || kind === 'ordered_list') {
    const listType = kind === 'bullet_list' ? nodes.bullet_list : nodes.ordered_list;
    if (inList(state)) {
      // Same list type toggles the list off; the other type converts it.
      const { $from } = state.selection;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth);
        if (node.type === nodes.bullet_list || node.type === nodes.ordered_list) {
          if (node.type === listType) return liftListItem(nodes.list_item)(state, dispatch);
          if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(depth), listType, { align: node.attrs.align }));
          return true;
        }
      }
    }
    // Headings, quotes and code become plain paragraphs before wrapping.
    let tr = state.tr;
    const { from, to } = state.selection;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.isTextblock && node.type !== nodes.paragraph && node.type !== nodes.title) {
        tr = tr.setNodeMarkup(pos, nodes.paragraph, { align: node.attrs.align });
      }
    });
    const prepared = state.apply(tr);
    let wrapped: Transaction | undefined;
    if (!wrapInList(listType)(prepared, (t) => { wrapped = t; }) || !wrapped) return false;
    if (dispatch) {
      wrapped.steps.forEach((step) => tr.step(step));
      tr.setSelection(wrapped.selection.map(tr.doc, tr.mapping.slice(tr.steps.length)));
      dispatch(tr.scrollIntoView());
    }
    return true;
  }
  let current = state;
  let tr: Transaction | undefined;
  if (inList(state)) {
    const lifted = liftOutOfLists(state, (t) => { tr = t; });
    current = lifted;
  }
  const [type, attrs]: [NodeType, Record<string, unknown>] = kind.startsWith('heading')
    ? [nodes.heading, { level: Number(kind.slice(7)) }]
    : [nodes[kind], {}];
  let blockTr: Transaction | undefined;
  const align = current.selection.$from.parent.attrs.align ?? null;
  const ok = setBlockType(type, { ...attrs, ...(type === nodes.code_block ? {} : { align }) })(current, (t) => { blockTr = t; });
  if (!ok && !tr) return false;
  if (dispatch) {
    const combined = tr || state.tr;
    if (blockTr) {
      blockTr.steps.forEach((step) => combined.step(step));
      combined.setSelection(blockTr.selection.map(combined.doc, combined.mapping.slice(combined.steps.length)));
    }
    dispatch(combined.scrollIntoView());
  }
  return true;
};

export const currentAlignment = (state: EditorState): Alignment => {
  const block = topBlockAt(state);
  if (!block) return null;
  if (block.node.isTextblock || block.node.type === nodes.bullet_list || block.node.type === nodes.ordered_list) {
    return block.node.attrs.align ?? null;
  }
  return block.node.attrs.align ?? null;
};

export const setAlignment = (align: Alignment): Command => (state, dispatch) => {
  if (inTitleArea(state)) return false;
  const { from, to } = state.selection;
  const tr = state.tr;
  let changed = false;
  state.doc.forEach((node, offset) => {
    const end = offset + node.nodeSize;
    if (end < from || offset > to) return;
    if (node.type === nodes.title) return;
    if (!('align' in node.attrs)) return;
    const next = node.attrs.align === align || align === 'left' ? null : align;
    tr.setNodeAttribute(offset, 'align', next);
    changed = true;
  });
  if (!changed) return false;
  if (dispatch) dispatch(tr);
  return true;
};

// Applies a paragraph layout change to every paragraph the selection touches.
// `indent` toggles (off when the first selected paragraph is already indented);
// `lineHeight` sets spacing, with null meaning the editor default.
export const setParagraphFormat = (change: { indent: true } | { lineHeight: LineHeight }): Command => (state, dispatch) => {
  const paragraphs = selectedParagraphs(state);
  if (!paragraphs.length) return false;
  const tr = state.tr;
  const first = paragraphs[0].node;
  for (const { offset } of paragraphs) {
    if ('indent' in change) tr.setNodeAttribute(offset, 'indent', !first.attrs.indent);
    else tr.setNodeAttribute(offset, 'lineHeight', change.lineHeight);
  }
  if (dispatch) dispatch(tr);
  return true;
};

// The body paragraphs the selection touches, which paragraph layout applies to.
export const selectedParagraphs = (state: EditorState): Array<{ node: PMNode; offset: number }> => {
  if (inTitleArea(state)) return [];
  const { from, to } = state.selection;
  const found: Array<{ node: PMNode; offset: number }> = [];
  state.doc.forEach((node, offset) => {
    if (offset + node.nodeSize < from || offset > to || node.type !== nodes.paragraph) return;
    found.push({ node, offset });
  });
  return found;
};

export const clearFormatting: Command = (state, dispatch) => {
  if (inTitleArea(state)) return false;
  let { from, to } = state.selection;
  if (from === to) {
    const { $from } = state.selection;
    from = $from.start();
    to = $from.end();
  }
  if (dispatch) {
    const tr = state.tr;
    for (const mark of Object.values(marks)) tr.removeMark(from, to, mark);
    tr.setStoredMarks([]);
    dispatch(tr);
  }
  return true;
};

export const normalizeLink = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
  return '';
};

export const linkAtSelection = (state: EditorState): string => {
  const { $from, from, to, empty } = state.selection;
  const found = empty ? marks.link.isInSet($from.marks()) : undefined;
  if (found) return String(found.attrs.href);
  let href = '';
  state.doc.nodesBetween(from, to, (node) => {
    const mark = marks.link.isInSet(node.marks);
    if (mark && !href) href = String(mark.attrs.href);
  });
  return href;
};

// Range of the link mark around a collapsed cursor.
const linkRangeAt = (state: EditorState) => {
  const { $from } = state.selection;
  const mark = marks.link.isInSet($from.marks());
  if (!mark) return undefined;
  const spans: Array<{ from: number; to: number; linked: boolean }> = [];
  let pos = $from.start();
  $from.parent.forEach((child) => {
    spans.push({ from: pos, to: pos + child.nodeSize, linked: Boolean(mark.isInSet(child.marks)) });
    pos += child.nodeSize;
  });
  const here = spans.findIndex((span) => span.from <= $from.pos && span.to >= $from.pos && span.linked);
  if (here < 0) return undefined;
  let lo = here;
  let hi = here;
  while (lo > 0 && spans[lo - 1].linked) lo -= 1;
  while (hi < spans.length - 1 && spans[hi + 1].linked) hi += 1;
  return { from: spans[lo].from, to: spans[hi].to };
};

export const setLink = (href: string, text?: string): Command => (state, dispatch) => {
  if (inTitleArea(state)) return false;
  const url = normalizeLink(href);
  let { from, to } = state.selection;
  if (from === to) {
    const range = linkRangeAt(state);
    if (range) ({ from, to } = range);
  }
  const tr = state.tr;
  if (!url) {
    if (from === to) return false;
    tr.removeMark(from, to, marks.link);
  } else if (from === to) {
    const label = text?.trim() || url;
    tr.insertText(label, from);
    tr.addMark(from, from + label.length, marks.link.create({ href: url }));
  } else {
    tr.removeMark(from, to, marks.link);
    tr.addMark(from, to, marks.link.create({ href: url }));
  }
  if (dispatch) dispatch(tr);
  return true;
};

// Insert a block (an atom or a table) after the current block, replacing the
// current block when it's an empty paragraph. Atoms come out selected, with a
// fresh paragraph below so writing can continue.
export const insertBlock = (node: PMNode, options: { select?: boolean } = {}): Command => (state, dispatch) => {
  const { $from } = state.selection;
  let insertPos: number;
  let replaceTo: number | undefined;
  const top = topBlockAt(state);
  if (!top || $from.node(1)?.type === nodes.title) {
    insertPos = state.doc.child(0).nodeSize;
  } else if (top.node.type === nodes.paragraph && top.node.content.size === 0) {
    insertPos = top.pos;
    replaceTo = top.pos + top.node.nodeSize;
  } else {
    insertPos = top.pos + top.node.nodeSize;
  }
  if (!dispatch) return true;
  const tr = state.tr;
  if (replaceTo !== undefined) tr.replaceWith(insertPos, replaceTo, node);
  else tr.insert(insertPos, node);
  const after = insertPos + node.nodeSize;
  const next = tr.doc.resolve(after).nodeAfter;
  if (!next || !(next.type === nodes.paragraph)) {
    if (!node.isTextblock) tr.insert(after, nodes.paragraph.create());
  }
  if (node.isAtom && options.select !== false) {
    tr.setSelection(NodeSelection.create(tr.doc, insertPos));
  } else {
    tr.setSelection(Selection.near(tr.doc.resolve(insertPos + 1)));
  }
  dispatch(tr.scrollIntoView());
  return true;
};

export const insertNodes = (fragment: Fragment | PMNode[], at?: number): Command => (state, dispatch) => {
  const content = Array.isArray(fragment) ? Fragment.from(fragment) : fragment;
  if (!dispatch) return true;
  const tr = state.tr;
  const pos = at ?? state.selection.from;
  tr.replaceRange(pos, at === undefined ? state.selection.to : pos, new Slice(content, 0, 0));
  dispatch(tr.scrollIntoView());
  return true;
};

export const createTable = (rows: number, columns: number) => nodes.table.create({ headerRow: true, borders: true }, Array.from({ length: rows }, () => nodes.table_row.create(
  null,
  Array.from({ length: columns }, () => nodes.table_cell.create()),
)));

export const insertTable = (rows: number, columns: number): Command => (state, dispatch) => {
  if (isInTable(state)) return false;
  const table = createTable(rows, columns);
  return insertBlock(table, { select: false })(state, dispatch ? (tr) => {
    // Put the cursor in the first cell.
    let cellPos = -1;
    tr.doc.nodesBetween(tr.selection.from - 2, tr.doc.content.size, (node, pos) => {
      if (cellPos >= 0) return false;
      if (node.type === nodes.table_cell) { cellPos = pos; return false; }
      return true;
    });
    if (cellPos >= 0) tr.setSelection(TextSelection.create(tr.doc, cellPos + 1));
    dispatch(tr);
  } : undefined);
};

// Tab in the last cell adds a row, like Docs.
const nextCellOrNewRow: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  if (goToNextCell(1)(state, dispatch)) return true;
  if (!dispatch) return true;
  let added: Transaction | undefined;
  addRowAfter(state, (tr) => { added = tr; });
  if (!added) return false;
  const next = state.apply(added);
  goToNextCell(1)(next, (tr) => {
    added!.setSelection(tr.selection.map(added!.doc, tr.mapping));
  });
  dispatch(added);
  return true;
};

// Move the top-level block under the cursor up or down.
export const moveBlock = (direction: -1 | 1): Command => (state, dispatch) => {
  const top = topBlockAt(state);
  if (!top) return false;
  const { node, pos } = top;
  if (node.type === nodes.title) return false;
  const $pos = state.doc.resolve(pos);
  const index = $pos.index(0);
  const targetIndex = index + direction;
  if (targetIndex < 1 || targetIndex >= state.doc.childCount) return false;
  if (!dispatch) return true;
  const sibling = state.doc.child(targetIndex);
  const tr = state.tr;
  const offsetInBlock = state.selection.from - pos;
  if (direction === -1) {
    const siblingPos = pos - sibling.nodeSize;
    tr.delete(pos, pos + node.nodeSize);
    tr.insert(siblingPos, node);
    const newPos = siblingPos;
    tr.setSelection(state.selection instanceof NodeSelection
      ? NodeSelection.create(tr.doc, newPos)
      : TextSelection.near(tr.doc.resolve(newPos + offsetInBlock)));
  } else {
    const siblingEnd = pos + node.nodeSize + sibling.nodeSize;
    tr.insert(siblingEnd, node);
    tr.delete(pos, pos + node.nodeSize);
    const newPos = pos + sibling.nodeSize;
    tr.setSelection(state.selection instanceof NodeSelection
      ? NodeSelection.create(tr.doc, newPos)
      : TextSelection.near(tr.doc.resolve(newPos + offsetInBlock)));
  }
  dispatch(tr.scrollIntoView());
  return true;
};

// Enter in the title moves to the body instead of splitting it.
const titleEnter: Command = (state, dispatch) => {
  const name = state.selection.$from.parent.type.name;
  if (name !== 'title') return false;
  if (dispatch) {
    const target = state.doc.child(0).nodeSize + 1;
    dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(target))).scrollIntoView());
  }
  return true;
};
const titleBackspace: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0) return false;
  const name = $from.parent.type.name;
  if (name === 'title') return true;
  const index = $from.index(0);
  if (index === 1) {
    if ($from.depth === 1 && $from.parent.content.size === 0 && state.doc.childCount > 2) {
      if (dispatch) {
        const tr = state.tr.delete($from.before(1), $from.after(1));
        tr.setSelection(Selection.near(tr.doc.resolve($from.before(1) - 1), -1));
        dispatch(tr);
      }
      return true;
    }
    if ($from.depth === 1) {
      if (dispatch) dispatch(state.tr.setSelection(Selection.near(state.doc.resolve($from.before(1) - 1), -1)));
      return true;
    }
  }
  return false;
};

export const editorKeymap = (extra: Record<string, Command>) => {
  const mod: Record<string, Command> = {
    'Mod-z': undoCommand,
    'Shift-Mod-z': redoCommand,
    'Mod-y': redoCommand,
    'Mod-b': toggle(marks.strong),
    'Mod-i': toggle(marks.em),
    'Mod-u': toggle(marks.underline),
    'Shift-Mod-x': toggle(marks.strike),
    'Shift-Mod-h': toggle(marks.highlight),
    'Shift-Mod-m': toggle(marks.code),
    'Mod-`': toggle(marks.code),
    'Mod-\\': clearFormatting,
    'Mod-Alt-0': setBlock('paragraph'),
    'Mod-Alt-1': setBlock('heading1'),
    'Mod-Alt-2': setBlock('heading2'),
    'Mod-Alt-3': setBlock('heading3'),
    'Shift-Mod-7': setBlock('ordered_list'),
    'Shift-Mod-8': setBlock('bullet_list'),
    'Shift-Mod-l': setAlignment('left'),
    'Shift-Mod-e': setAlignment('center'),
    'Shift-Mod-r': setAlignment('right'),
    'Shift-Mod-j': setAlignment('justify'),
    'Alt-Shift-ArrowUp': moveBlock(-1),
    'Alt-Shift-ArrowDown': moveBlock(1),
    Enter: chainCommands(titleEnter, splitListItem(nodes.list_item)),
    Backspace: titleBackspace,
    'Shift-Enter': chainCommands(exitCode, (state, dispatch) => {
      if (state.selection.$from.parent.type.spec.marks === '') return false;
      if (dispatch) dispatch(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
      return true;
    }),
    'Mod-Enter': chainCommands(exitCode, () => true),
    Tab: chainCommands(nextCellOrNewRow, sinkListItem(nodes.list_item), () => false),
    'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(nodes.list_item)),
    ...extra,
  };
  // Shift-Mod-7/8 also arrive as Shift-Mod-& / Shift-Mod-* on US layouts.
  mod['Shift-Mod-&'] = mod['Shift-Mod-7'];
  mod['Shift-Mod-*'] = mod['Shift-Mod-8'];
  return [keymap(mod), keymap(baseKeymap)];
};

// Markdown-style shortcuts while typing: "# ", "- ", "1. ", "> ", "```", "---".
export const markdownInputRules = () => inputRules({
  rules: [
    textblockTypeInputRule(/^(#{1,3})\s$/, nodes.heading, (match) => ({ level: match[1].length })),
    wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list),
    wrappingInputRule(/^(\d+)\.\s$/, nodes.ordered_list, (match) => ({ start: Number(match[1]) }), (match, node) => node.childCount + node.attrs.start === Number(match[1])),
    textblockTypeInputRule(/^>\s$/, nodes.blockquote),
    textblockTypeInputRule(/^```$/, nodes.code_block),
    new InputRule(/^(?:---|\*\*\*|___)$/, (state, _match, start) => {
      const $start = state.doc.resolve(start);
      if ($start.depth !== 1 || $start.parent.type !== nodes.paragraph) return null;
      const tr = state.tr.replaceWith($start.before(1), $start.after(1), [nodes.horizontal_rule.create(), nodes.paragraph.create()]);
      tr.setSelection(TextSelection.create(tr.doc, $start.before(1) + 2));
      return tr;
    }),
  ],
});

export const tableColumnAlign = (align: 'left' | 'center' | 'right'): Command => (state, dispatch) => {
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  if (dispatch) {
    const current = [...(rect.table.attrs.columnAlignments as string[] || [])];
    for (let column = rect.left; column < rect.right; column += 1) current[column] = align;
    const width = rect.map.width;
    const next = Array.from({ length: width }, (_, index) => current[index] || 'left');
    dispatch(state.tr.setNodeAttribute(rect.tableStart - 1, 'columnAlignments', next));
  }
  return true;
};

export const tableToggle = (attr: 'headerRow' | 'borders' | 'striped'): Command => (state, dispatch) => {
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  if (dispatch) {
    const pos = rect.tableStart - 1;
    const tr = attr === 'striped'
      ? state.tr.setNodeAttribute(pos, 'style', rect.table.attrs.style === 'striped' ? 'default' : 'striped')
      : state.tr.setNodeAttribute(pos, attr, !rect.table.attrs[attr]);
    dispatch(tr);
  }
  return true;
};

export { addColumnAfter };
