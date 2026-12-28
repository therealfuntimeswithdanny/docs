import { atom, dict, fields, grid, list, quickSum, readShape, styled, text, type Tree, treeKind, when } from '../live/tree.ts';
import type { Para as FlatPara } from '../live/styled.ts';
import type { TreeRules } from '../live/treeSide.ts';
import {
  animFrom, CHART_KINDS, clamp, type Deck, deckFrom, DIAGRAM_KINDS, fillFrom, type Item, itemFrom, type Layout, MAX_ITEMS, MAX_SLIDES, MAX_TABLE, type Slide, slideFrom,
  textFrom, THEME_COLORS, themeFrom, transitionFrom,
} from './model.ts';

// What a presentation is made of, for editing it together: see live/tree.ts for
// how changes to it are applied and put together, and live.ts for who does it
// when. Slides, what's on them, layouts and animations have ids. Text is put
// together letter by letter, and a table cell by cell.
//
// Everything else is read as model.ts reads it, one field at a time.

const flag = when((value) => value === true);
const id = when((value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(value));
type Raw = Record<string, unknown>;
// A field of a kind of object, as itemFrom reads it.
const SAMPLES: Record<string, Raw> = {
  shape: { type: 'shape' }, line: { type: 'line' },
  image: { type: 'image', blob: { $type: 'blob', ref: { $link: 'a'.repeat(59) }, mimeType: 'image/png', size: 1 } },
  draw: { type: 'draw', pts: '0,0' }, table: { type: 'table', cols: [100], rows: [100] }, chart: { type: 'chart' }, diagram: { type: 'diagram' },
  video: { type: 'media', kind: 'video', blob: { $type: 'blob', ref: { $link: 'a'.repeat(59) }, mimeType: 'video/mp4', size: 1 } }, youtube: { type: 'media', kind: 'youtube', video: 'aaaaaaaaaaa' },
};
const of = (sample: keyof typeof SAMPLES, key: string) => (value: unknown) => (itemFrom({ id: 'a', ...SAMPLES[sample], [key]: value }) as unknown as Raw | undefined)?.[key];
const field = (sample: keyof typeof SAMPLES, key: string) => atom(of(sample, key));
const all = (sample: keyof typeof SAMPLES, keys: string[]) => Object.fromEntries(keys.map((key) => [key, field(sample, key)]));

const STYLE = ['b', 'i', 'u', 's', 'size', 'font', 'color', 'hl', 'link', 'pos', 'align', 'lh', 'before', 'after', 'list'];
const BODY = fields({
  paras: styled((value) => textFrom({ paras: value }).paras as unknown as FlatPara[]),
  style: fields(Object.fromEntries(STYLE.map((key) => [key, atom((value) => (textFrom({ style: { [key]: value } }).style as Raw | undefined)?.[key])]))),
  ...Object.fromEntries(['valign', 'inset', 'fit'].map((key) => [key, atom((value) => (textFrom({ [key]: value }) as unknown as Raw)[key])])),
});
const whole = (low: number, high: number) => atom((value) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, low, high)) : undefined));

const ITEM = fields({
  id,
  type: when((value) => typeof value === 'string' && ['shape', 'image', 'line', 'draw', 'table', 'chart', 'diagram', 'media'].includes(value)),
  ...all('shape', ['x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV', 'alpha', 'link', 'group', 'locked', 'shadow', 'ph', 'adj', 'fill', 'line']),
  name: text(200), alt: text(2000),
  inherit: flag,
  // A shape's, a picture's or a drawing's.
  geom: when((value) => typeof value === 'string' && /^[a-z][a-zA-Z0-9]{1,30}$/.test(value)),
  path: atom((value) => (itemFrom({ id: 'a', type: 'shape', geom: 'custom', path: value }) as { path?: unknown } | undefined)?.path),
  text: BODY,
  ...all('image', ['blob', 'crop', 'bright', 'contrast', 'tint']),
  ...all('draw', ['pts', 'vw', 'vh', 'marker']),
  // A line's ends, where a line is stuck, and the part of a video that plays.
  ...all('line', ['start', 'end']),
  from: atom((value) => of(typeof value === 'number' ? 'video' : 'line', 'from')(value)),
  to: atom((value) => of(typeof value === 'number' ? 'video' : 'line', 'to')(value)),
  // These mean something else for each type, so they're checked again there.
  kind: when((value) => typeof value === 'string' && ['straight', 'elbow', 'curve', 'video', 'audio', 'youtube', ...CHART_KINDS, ...DIAGRAM_KINDS].includes(value)),
  look: when((value) => typeof value === 'string' && ['plain', 'banded', 'grid', 'minimal', 'solid', 'soft', 'outline'].includes(value)),
  ...all('table', ['header', 'tone']),
  grid: grid(MAX_TABLE, whole(20, 8000), fields({ text: BODY, fill: atom(fillFrom), cs: whole(2, MAX_TABLE), rs: whole(2, MAX_TABLE) }), () => ({ text: { paras: [{ runs: [] }] } })),
  title: text(300),
  // A chart's numbers only make sense together.
  data: atom((value) => {
    const { cats, series } = itemFrom({ id: 'a', type: 'chart', ...value as Raw }) as unknown as Raw;
    return { cats, series };
  }),
  ...all('chart', ['stacked', 'labels', 'legend', 'smooth', 'sheet']),
  ...all('diagram', ['nodes', 'colors']),
  ...all('video', ['poster', 'auto', 'loop', 'mute']), video: field('youtube', 'video'),
}, { needs: 'type' });
const ITEMS = list('id', MAX_ITEMS, ITEM);

const LAYOUT = fields({ id, name: text(100), items: ITEMS, bg: atom(fillFrom), hideMaster: flag });
const SLIDE = fields({
  id, layout: id, items: ITEMS, bg: atom(fillFrom), notes: text(50_000), hidden: flag, hideMaster: flag, transition: atom(transitionFrom),
  anims: list('id', 500, atom((value) => animFrom(value, new Set([(value as { item: string }).item])))),
});
const DECK = fields({
  title: text(500),
  size: atom((value) => deckFrom({ size: value }).size),
  theme: fields({
    ...Object.fromEntries(['id', 'name', 'heading', 'body'].map((key) => [key, atom((value) => (themeFrom({ [key]: value }) as unknown as Raw)[key])])),
    colors: dict(new RegExp(`^(${THEME_COLORS.join('|')})$`), when((value) => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value))),
  }),
  master: fields({ bg: atom(fillFrom), items: ITEMS }),
  layouts: list('id', 60, LAYOUT),
  slides: list('id', MAX_SLIDES, SLIDE),
  footer: fields({ num: flag, date: flag, text: text(300), skipTitle: flag }),
  loop: flag,
  guides: atom((value) => deckFrom({ guides: value }).guides),
});

const kind = treeKind(DECK);
export const { applyOps, changesBetween } = kind;
export const treeFrom = (value: unknown): Tree => kind.from(value);
// The top one is changed in place as changes are applied, so what's remembered
// about it wouldn't hold.
export const sumOf = (tree: Tree) => quickSum({ ...tree });
export const mergeTrees = kind.merge;
export const rules: TreeRules = { applyOps, changesBetween, merge: mergeTrees, sumOf, noun: 'presentation' };

// --- As the editor has it ---
// Each slide and object is only read again when it's a new one, and what comes
// back for one that hasn't changed is the very same: whatever draws them can
// tell what to leave alone.
export type Contents = { title: string; deck: Deck };
const pairs = <T extends object>(read: (tree: Tree) => T, write: (value: T) => unknown) => {
  const values = new WeakMap<object, T>();
  const trees = new WeakMap<object, Tree>();
  const tie = (tree: Tree, value: T) => { values.set(tree, value); trees.set(value, tree); };
  return {
    value: (tree: Tree): T => { let value = values.get(tree); if (!value) { value = read(tree); tie(tree, value); } return value; },
    tree: (value: T): Tree => { let tree = trees.get(value); if (!tree) { tree = write(value) as Tree; tie(tree, value); } return tree; },
  };
};

const items = pairs<Item>((tree) => {
  const { grid: table, data, ...rest } = tree;
  return itemFrom({ ...rest, ...table as Raw | undefined, ...data as Raw | undefined }) ?? { id: String(tree.id), type: 'shape', geom: 'rect', x: 0, y: 0, w: 0, h: 0 };
}, (item) => {
  if (item.type === 'table') {
    const { cols, rows, cells, w: _w, h: _h, ...rest } = item;
    return readShape(ITEM, { ...rest, grid: { cols, rows, cells } });
  }
  if (item.type === 'chart') {
    const { cats, series, ...rest } = item;
    return readShape(ITEM, { ...rest, data: { cats, series } });
  }
  return readShape(ITEM, item);
});
const entries = (tree: Tree, key: string) => (tree[key] as Tree[] | undefined) ?? [];
const itemsOf = (tree: Tree) => entries(tree, 'items').map(items.value);
// Only which ones there are matters for the rest of a slide.
const stubs = (tree: Tree) => entries(tree, 'items').map((item) => ({ id: item.id, type: 'shape' }));
const slides = pairs<Slide>(
  (tree) => ({ ...slideFrom({ ...tree, items: stubs(tree) }), items: itemsOf(tree) }),
  (slide) => ({ ...readShape(SLIDE, { ...slide, items: [] }) as Tree, ...(slide.items.length ? { items: slide.items.map(items.tree) } : {}) }),
);
const layouts = pairs<Layout>(
  (tree) => ({ ...deckFrom({ layouts: [{ ...tree, items: [] }] }).layouts[0], items: itemsOf(tree) }),
  (layout) => ({ ...readShape(LAYOUT, { ...layout, items: [] }) as Tree, ...(layout.items.length ? { items: layout.items.map(items.tree) } : {}) }),
);
const themes = pairs((tree) => themeFrom(tree), (theme: Deck['theme']) => readShape(DECK.of.theme, theme));
const masters = pairs<Deck['master']>(
  (tree) => ({ ...deckFrom({ master: { ...tree, items: [] } }).master, items: itemsOf(tree) }),
  (master) => ({ ...readShape(DECK.of.master, { ...master, items: [] }) as Tree, ...(master.items.length ? { items: master.items.map(items.tree) } : {}) }),
);

export function treeOf({ title, deck }: Contents): Tree {
  const { theme, master, layouts: made, slides: shown, ...rest } = deck;
  return {
    ...treeFrom({ ...rest, title }),
    theme: themes.tree(theme), master: masters.tree(master),
    ...(made.length ? { layouts: made.map(layouts.tree) } : {}),
    ...(shown.length ? { slides: shown.map(slides.tree) } : {}),
  };
}

export function contentsOf(tree: Tree): Contents {
  const { title, theme, master, layouts: _l, slides: _s, ...rest } = tree;
  return {
    title: (title as string | undefined) ?? '',
    deck: {
      ...deckFrom(rest),
      theme: themes.value((theme as Tree | undefined) ?? {}), master: masters.value((master as Tree | undefined) ?? {}),
      layouts: entries(tree, 'layouts').map(layouts.value), slides: entries(tree, 'slides').map(slides.value),
    },
  };
}

// One presentation with what changed from `base` to `mine` done to `theirs`.
export function mergeDecks(base: Deck, mine: Deck, theirs: Deck): Deck {
  if (base === mine) return theirs;
  if (base === theirs) return mine;
  const [a, b, c] = [base, mine, theirs].map((deck) => treeOf({ title: '', deck }));
  return contentsOf(mergeTrees(a, b, c)).deck;
}
