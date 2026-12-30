import { baseKeymap, chainCommands, selectAll } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { type Mark, type MarkSpec, type Node as PMNode, Schema } from 'prosemirror-model';
import { type Command, EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import {
  type Align, cleanColor, cleanLink, fontFrom, type ListKind, overText, type Para, type ParaStyle, type Run, type RunStyle, type TextBody, type Theme,
} from './model.ts';
import { flatOf } from '../live/styled.ts';
import { carry, spliceOf } from '../live/tree.ts';
import { markerElement, markerOf, paraCss, paraLook, runCss, type TextLook } from './render.ts';

// Typing in a text box: a small editor over the box's paragraphs that looks just
// as the slide draws them. It's made when someone starts typing in a box, and
// gives back plain paragraphs. The slide's own undo takes over when it closes.

const cssText = (style: Record<string, string | number | undefined>) => Object.entries(style).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}:${v}`).join(';');
const MARKS = ['b', 'i', 'u', 's', 'size', 'font', 'color', 'hl', 'link', 'pos'] as const;
type MarkName = typeof MARKS[number];
const MARK_VALUE: Record<MarkName, (value: unknown) => unknown> = {
  b: (v) => v !== false, i: () => true, u: () => true, s: () => true, size: (v) => (typeof v === 'number' && v >= 2 && v <= 1600 ? Math.round(v) : undefined),
  font: fontFrom, color: cleanColor, hl: cleanColor, link: cleanLink, pos: (v) => (v === 'sup' || v === 'sub' ? v : undefined),
};

// The theme and the box decide how it looks, so each has a schema of its own.
export function textSchema(theme: Theme) {
  const mark = (name: MarkName, parseDOM: MarkSpec['parseDOM'] = []): MarkSpec => ({
    attrs: { v: { default: true } }, inclusive: name !== 'link', parseDOM,
    toDOM: ({ attrs }) => [name === 'link' ? 'a' : 'span', { style: cssText(runCss({ [name]: attrs.v as never }, theme)), 'data-m': name, 'data-v': String(attrs.v) }, 0],
  });
  // A copy from another box brings its marks along with their values.
  const own = (name: MarkName) => ({
    tag: `[data-m="${name}"]`, getAttrs: (dom: HTMLElement) => {
      const raw = dom.dataset.v ?? '';
      const v = MARK_VALUE[name](raw === 'true' ? true : raw === 'false' ? false : name === 'size' ? Number(raw) : raw);
      return v === undefined ? false : { v };
    },
  });
  return new Schema({
    nodes: {
      doc: { content: 'para+' },
      para: {
        content: '(text | br)*', attrs: { align: { default: undefined }, lh: { default: undefined }, before: { default: undefined }, after: { default: undefined }, list: { default: undefined }, level: { default: undefined } },
        parseDOM: [
          { tag: 'p[data-para]', getAttrs: (dom) => { try { return JSON.parse((dom as HTMLElement).dataset.para!) as ParaStyle; } catch { return {}; } } },
          { tag: 'li', getAttrs: (dom) => {
            let level = -1;
            for (let up = (dom as HTMLElement).parentElement; up; up = up.parentElement) if (/^(UL|OL)$/.test(up.tagName)) level += 1;
            return { list: (dom as HTMLElement).parentElement?.tagName === 'OL' ? 'number' : 'bullet', level: Math.min(8, Math.max(0, level)) || undefined };
          } },
          { tag: 'p' }, { tag: 'h1' }, { tag: 'h2' }, { tag: 'h3' }, { tag: 'h4' }, { tag: 'h5' }, { tag: 'h6' }, { tag: 'blockquote' }, { tag: 'pre' }, { tag: 'tr' }, { tag: 'div' },
        ],
        toDOM: ({ attrs }) => ['p', { 'data-para': JSON.stringify(attrs) }, 0],
      },
      br: { inline: true, group: 'inline', selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
      text: {},
    },
    marks: {
      link: mark('link', [own('link'), { tag: 'a[href]', getAttrs: (dom) => { const v = cleanLink((dom as HTMLElement).getAttribute('href')); return v ? { v } : false; } }]),
      size: mark('size', [own('size')]), font: mark('font', [own('font')]), color: mark('color', [own('color')]), hl: mark('hl', [own('hl')]),
      b: mark('b', [own('b'), { tag: 'strong' }, { tag: 'b' }, { style: 'font-weight', getAttrs: (v) => (/^(bold|[6-9]\d\d)$/.test(v as string) ? {} : false) }]),
      i: mark('i', [own('i'), { tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }]), u: mark('u', [own('u'), { tag: 'u' }]), s: mark('s', [own('s'), { tag: 's' }, { tag: 'strike' }, { tag: 'del' }]),
      pos: mark('pos', [own('pos'), { tag: 'sup', attrs: { v: 'sup' } }, { tag: 'sub', attrs: { v: 'sub' } }]),
    },
  });
}

const PARA_KEYS = ['align', 'lh', 'before', 'after', 'list', 'level'] as const;
const marksOf = (schema: Schema, run: RunStyle) => MARKS.flatMap((name) => (run[name] === undefined || (run[name] === false && name !== 'b') ? [] : [schema.marks[name].create({ v: run[name] })]));
export function docOf(schema: Schema, paras: Para[]): PMNode {
  return schema.nodes.doc.create(null, paras.map(({ runs, ...style }) => schema.nodes.para.create(style, runs.flatMap((run) => {
    const { t, ...look } = run;
    const marks = marksOf(schema, look);
    return t.split('\n').flatMap((part, i) => [...(i ? [schema.nodes.br.create(null, null, marks)] : []), ...(part ? [schema.text(part, marks)] : [])]);
  }))));
}
const styleOf = (marks: readonly Mark[]): RunStyle => Object.fromEntries(marks.map((m) => [m.type.name, m.attrs.v as never])) as RunStyle;
export function parasOf(doc: PMNode): Para[] {
  const out: Para[] = [];
  doc.forEach((node) => {
    const runs: Run[] = [];
    node.forEach((child) => {
      const style = styleOf(child.marks);
      const t = child.isText ? child.text! : '\n';
      const last = runs[runs.length - 1];
      if (last) { const { t: _t, ...lastStyle } = last; if (JSON.stringify(lastStyle) === JSON.stringify(style)) { last.t += t; return; } }
      runs.push({ t, ...style });
    });
    const style: ParaStyle = {};
    for (const key of PARA_KEYS) if (node.attrs[key] !== undefined && node.attrs[key] !== null) (style as Record<string, unknown>)[key] = node.attrs[key];
    out.push({ ...style, runs });
  });
  return out;
}

// --- Places in it ---
const FROM_OTHERS = 'fromOthers';
const flatAt = (doc: PMNode, pos: number) => Math.max(0, pos - doc.resolve(pos).index(0) - 1);
function posAt(doc: PMNode, flat: number): number {
  let start = 0;
  let left = flat;
  for (let i = 0; i < doc.childCount; i += 1) {
    const { size } = doc.child(i).content;
    if (left <= size || i === doc.childCount - 1) return start + 1 + Math.min(left, size);
    left -= size + 1;
    start += size + 2;
  }
  return 0;
}

// --- Changing text ---
const eachPara = (state: EditorState, tr: Transaction, change: (attrs: ParaStyle) => ParaStyle) => {
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'para') tr.setNodeMarkup(pos, undefined, change(node.attrs as ParaStyle));
    return false;
  });
  return tr;
};
export type TextPatch = Partial<Record<keyof RunStyle, unknown>> & ParaStyle;
const isParaKey = (key: string): key is keyof ParaStyle => (PARA_KEYS as readonly string[]).includes(key);

// The same change to a whole box: said once for the box, and no longer by
// the runs and paragraphs in it.
export function styledBody(body: TextBody, patch: TextPatch): TextBody {
  const keys = Object.keys(patch);
  const strip = <T extends object>(value: T, only: (key: string) => boolean): T => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key) || !only(key))) as T;
  const { level, ...rest } = patch;
  const style = { ...body.style, ...rest } as Record<string, unknown>;
  // Undefined takes a style away; bold and lists say so, as the layout may have one.
  for (const key of keys) if (style[key] === undefined || (style[key] === false && key !== 'b')) delete style[key];
  return {
    ...body, style: style as TextBody['style'],
    paras: body.paras.map((p) => ({ ...strip(p, isParaKey), ...(level === undefined ? {} : { level: Math.min(8, Math.max(0, (p.level ?? 0) + level)) || undefined }), runs: p.runs.map((run) => strip(run, (key) => !isParaKey(key))) }) as Para),
  };
}

export type TextState = RunStyle & { align: Align; list?: ListKind; lh: number; before: number; after: number; level: number };
export const bodyState = (body: TextBody | undefined): TextState => {
  const style = body?.style ?? {};
  const p = body?.paras[0];
  const { t: _t, ...run } = p?.runs[0] ?? { t: '' };
  const { list: _l, align: _a, lh: _h, before: _b, after: _f, ...base } = style;
  return { size: 36, ...base, ...run, ...paraLook(p ?? {}, style) } as TextState;
};

export type TextEditor = {
  view: EditorView;
  apply: (patch: TextPatch) => void;
  state: () => TextState;
  paras: () => Para[];
  selected: () => string;
  insert: (text: string) => void;
  undo: () => boolean;
  redo: () => boolean;
  // The text is this now, as someone else wrote in it too.
  receive: (paras: Para[]) => void;
  // Where the caret is, counted as live/styled.ts lays out text: every paragraph
  // ends with a mark of its own.
  place: () => { from: number; to: number };
  select: (place: { from: number; to: number }) => void;
  close: () => void;
};

export function createTextEditor({ mount, body, theme, plugins = [], onChange, onState, onKey, onFull }: {
  // `body` with everything it takes from its layout.
  mount: HTMLElement; body: TextBody; theme: Theme; plugins?: Plugin[]; onChange: (paras: Para[]) => void; onState: () => void;
  // Escape, Tab in a table and so on. True when it was dealt with.
  onKey?: (event: KeyboardEvent, view: EditorView) => boolean;
  // Something wasn't added, as there's no room for it.
  onFull?: () => void;
}): TextEditor {
  const schema = textSchema(theme);
  const box: TextLook = body.style ?? {};
  const inPara = (state: EditorState) => state.selection.$head.parent;
  const looks = new Plugin({
    props: {
      decorations(state) {
        const numbers: number[] = [];
        const out: Decoration[] = [];
        const last = state.doc.childCount - 1;
        state.doc.forEach((node, pos, i) => {
          const look = paraLook(node.attrs as ParaStyle, box);
          const size = node.firstChild?.marks.find((m) => m.type.name === 'size')?.attrs.v as number | undefined;
          out.push(Decoration.node(pos, pos + node.nodeSize, { style: cssText(paraCss({ ...look, before: i ? look.before : 0, after: i === last ? 0 : look.after }, size)) }));
          const marker = markerOf(look, numbers);
          if (marker) {
            const color = node.firstChild?.marks.find((m) => m.type.name === 'color')?.attrs.v as string | undefined;
            out.push(Decoration.widget(pos + 1, () => { const mark = markerElement(marker, look.level); if (color) mark.style.color = runCss({ color }, theme).color!; return mark; }, { side: -1, key: `${marker}${look.level}${color ?? ''}`, ignoreSelection: true }));
          }
        });
        return DecorationSet.create(state.doc, out);
      },
    },
  });
  const listAt = (state: EditorState) => paraLook(inPara(state).attrs as ParaStyle, box).list;
  const enter: Command = (state, dispatch) => {
    const node = inPara(state);
    if (!node.content.size && listAt(state)) { dispatch?.(eachPara(state, state.tr, (attrs) => (attrs.level ? { ...attrs, level: attrs.level - 1 || undefined } : { ...attrs, list: 'none', level: undefined }))); return true; }
    if (!dispatch) return true;
    const marks = state.storedMarks ?? state.selection.$from.marks();
    const tr = state.tr.deleteSelection();
    tr.split(tr.selection.from, 1, [{ type: schema.nodes.para, attrs: node.attrs }]);
    dispatch(tr.ensureMarks(marks.filter((m) => m.type.name !== 'link')).scrollIntoView());
    return true;
  };
  const outOfList: Command = (state, dispatch) => {
    const { $from, empty } = state.selection;
    if (!empty || $from.parentOffset || !listAt(state)) return false;
    dispatch?.(eachPara(state, state.tr, (attrs) => (attrs.level ? { ...attrs, level: attrs.level - 1 || undefined } : { ...attrs, list: 'none' })));
    return true;
  };
  const indent = (by: number): Command => (state, dispatch) => {
    if (!listAt(state) && state.selection.empty && by > 0) { dispatch?.(state.tr.insertText('\t')); return true; }
    dispatch?.(eachPara(state, state.tr, (attrs) => ({ ...attrs, level: Math.min(8, Math.max(0, (attrs.level ?? 0) + by)) || undefined })));
    return true;
  };
  // "- " and "1. " at the start of a line begin a list.
  const lists = new Plugin({
    props: {
      handleTextInput(view, from, _to, text) {
        if (text !== ' ') return false;
        const { $from } = view.state.selection;
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
        const list = /^[-*]$/.test(before) ? 'bullet' : /^1[.)]$/.test(before) ? 'number' : undefined;
        if (!list || listAt(view.state)) return false;
        const tr = view.state.tr.delete(from - before.length, from);
        view.dispatch(tr.setNodeMarkup($from.before(), undefined, { ...$from.parent.attrs, list }));
        return true;
      },
    },
  });
  // What wouldn't be there once it's saved isn't put in.
  const room = new Plugin({
    filterTransaction(tr, before) {
      if (!tr.docChanged || tr.getMeta(FROM_OTHERS)) return true;
      const over = overText(parasOf(tr.doc));
      if (!over || over <= overText(parasOf(before.doc))) return true;
      onFull?.();
      return false;
    },
  });
  const toggle = (name: 'b' | 'i' | 'u' | 's'): Command => () => { apply({ [name]: !current()[name] }); return true; };

  const state = EditorState.create({
    doc: docOf(schema, body.paras),
    plugins: [
      looks, lists, room, history(), ...plugins,
      keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, 'Mod-b': toggle('b'), 'Mod-i': toggle('i'), 'Mod-u': toggle('u'), Enter: enter, 'Shift-Enter': (s, d) => { d?.(s.tr.replaceSelectionWith(schema.nodes.br.create(), true).scrollIntoView()); return true; }, Backspace: chainCommands(outOfList, baseKeymap.Backspace), Tab: indent(1), 'Shift-Tab': indent(-1), 'Mod-a': selectAll }),
      keymap(baseKeymap),
    ],
  });
  const view: EditorView = new EditorView({ mount }, {
    state,
    attributes: { class: 'ds-flow', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Text', style: cssText({ width: '100%', 'white-space': 'pre-wrap', 'overflow-wrap': 'break-word', outline: 'none', ...runCss({ ...box, link: undefined }, theme, true) }) },
    handleKeyDown: (v, event) => onKey?.(event, v) ?? false,
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged && !tr.getMeta(FROM_OTHERS)) onChange(parasOf(view.state.doc));
      onState();
    },
  });

  const current = (): TextState => {
    const { state: now } = view;
    const { $from, empty } = now.selection;
    const marks = now.storedMarks ?? (empty ? $from.marks() : $from.nodeAfter?.marks ?? $from.marks());
    const { list: _l, align: _a, lh: _h, before: _b, after: _f, ...base } = box;
    return { size: 36, ...base, ...styleOf(marks), ...paraLook(inPara(now).attrs as ParaStyle, box) } as TextState;
  };
  const apply = (patch: TextPatch) => {
    let { tr } = view.state;
    const { from, to, empty } = view.state.selection;
    const paraPatch = Object.fromEntries(Object.entries(patch).filter(([key]) => isParaKey(key))) as ParaStyle;
    if (Object.keys(paraPatch).length) {
      const { level, ...rest } = paraPatch;
      tr = eachPara(view.state, tr, (attrs) => ({ ...attrs, ...rest, ...(level === undefined ? {} : { level: Math.min(8, Math.max(0, (attrs.level ?? 0) + level)) || undefined }) }));
    }
    for (const [name, value] of Object.entries(patch)) {
      const type = schema.marks[name];
      if (!type) continue;
      // Turning bold off matters where the box itself is bold.
      const off = value === undefined || (value === false && !(name === 'b' && box.b));
      if (empty) tr = off ? tr.removeStoredMark(type) : tr.addStoredMark(type.create({ v: value }));
      else tr = off ? tr.removeMark(from, to, type) : tr.addMark(from, to, type.create({ v: value }));
    }
    view.dispatch(tr);
    view.focus();
  };
  const receive = (paras: Para[]) => {
    const { doc, selection } = view.state;
    const next = docOf(schema, paras);
    const start = doc.content.findDiffStart(next.content);
    if (start === null) return;
    const splice = spliceOf(flatOf(parasOf(doc)).text, flatOf(paras).text);
    const { empty } = selection;
    const stays = (pos: number, first: boolean) => { const at = flatAt(doc, pos); return posAt(next, splice ? carry(at, splice, empty || !first ? 'before' : 'after') : at); };
    const [anchor, head] = [stays(selection.anchor, selection.anchor <= selection.head), stays(selection.head, selection.head < selection.anchor)];
    // Only what's different, so your own undo still fits the rest.
    let { a, b } = doc.content.findDiffEnd(next.content)!;
    const short = start - Math.min(a, b);
    if (short > 0) { a += short; b += short; }
    let tr = view.state.tr;
    try { tr.replace(start, a, next.slice(start, b)); } catch { /* all of it, then */ }
    if (!tr.doc.eq(next)) tr = view.state.tr.replaceWith(0, doc.content.size, next.content);
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, anchor, head)).setMeta('addToHistory', false).setMeta(FROM_OTHERS, true));
  };
  return {
    view, apply, state: current, receive,
    place: () => { const { doc, selection } = view.state; return { from: flatAt(doc, selection.from), to: flatAt(doc, selection.to) }; },
    select: ({ from, to }) => { const { doc, tr } = view.state; view.dispatch(tr.setSelection(TextSelection.create(doc, posAt(doc, from), posAt(doc, to)))); },
    paras: () => parasOf(view.state.doc),
    selected: () => view.state.doc.textBetween(view.state.selection.from, view.state.selection.to, '\n'),
    insert: (text) => { view.dispatch(view.state.tr.insertText(text).scrollIntoView()); view.focus(); },
    undo: () => undo(view.state, view.dispatch), redo: () => redo(view.state, view.dispatch),
    close: () => view.destroy(),
  };
}
export const selectAllText = ({ view }: TextEditor) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 0, view.state.doc.content.size)));
// Words in one paragraph, by where they are in its text.
export const selectWords = ({ view }: TextEditor, { para, from, to }: { para: number; from: number; to: number }) => {
  const { doc } = view.state;
  let start = 1;
  for (let i = 0; i < Math.min(para, doc.childCount - 1); i += 1) start += doc.child(i).nodeSize;
  const end = doc.content.size;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, Math.min(start + from, end), Math.min(start + to, end))).scrollIntoView());
};
export const caretAtEnd = ({ view }: TextEditor) => view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
