import { deflateSync, Inflate } from 'fflate';
import { cleanFont } from '../../shared/fonts.ts';

// A deck (AT Deck): its theme, master, layouts and slides, and reading one
// that may have come from someone else. No DOM here: the Worker reads decks too.
//
// Everything is a whole number, because records on a PDS can't hold decimals.
// Lengths are in slide units: a widescreen slide is 1920 × 1080, so one unit is
// half a point (and 6350 of PowerPoint's EMUs). Angles are degrees, opacity and
// line height percentages, crops thousandths, and times milliseconds. Numbers in
// charts are kept as they were typed.

export const UNITS_PER_POINT = 2;
export const EMU_PER_UNIT = 6350;

// --- Types ---
export const THEME_COLORS = ['bg', 'text', 'bg2', 'text2', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'link'] as const;
export type ThemeColor = typeof THEME_COLORS[number];
// '#rrggbb', or one of the theme's colors by name, which changes with it.
export type Color = string;
export type Blob = { $type: 'blob'; ref: { $link: string }; mimeType: string; size: number };

export const PATTERNS = ['dots', 'grid', 'lines', 'diagonal', 'cross', 'waves', 'checks'] as const;
export type Pattern = typeof PATTERNS[number];
export type Fill =
  | { type: 'solid'; color: Color; alpha?: number }
  | { type: 'gradient'; from: Color; to: Color; angle: number; radial?: boolean }
  | { type: 'pattern'; pattern: Pattern; color: Color; back: Color }
  | { type: 'image'; blob: Blob };

export const DASHES = ['solid', 'dash', 'dot', 'dashdot'] as const;
export type Dash = typeof DASHES[number];
export type Stroke = { color: Color; w: number; dash?: Dash };

export type RunStyle = {
  b?: boolean; i?: boolean; u?: boolean; s?: boolean;
  size?: number; font?: string; color?: Color; hl?: Color; link?: string; pos?: 'sup' | 'sub';
};
export type Run = RunStyle & { t: string };
export const ALIGNS = ['left', 'center', 'right', 'justify'] as const;
export type Align = typeof ALIGNS[number];
// 'none' undoes a list that comes from the layout.
export type ListKind = 'bullet' | 'number' | 'none';
export type ParaStyle = { align?: Align; lh?: number; before?: number; after?: number; list?: ListKind; level?: number };
export type Para = ParaStyle & { runs: Run[] };
export type VAlign = 'top' | 'middle' | 'bottom';
export type TextBody = { paras: Para[]; style?: RunStyle & Omit<ParaStyle, 'level'>; valign?: VAlign; inset?: number; fit?: 'shrink' | 'grow' };

export const PLACEHOLDERS = ['title', 'subtitle', 'body', 'picture', 'num', 'date', 'footer'] as const;
export type PlaceholderType = typeof PLACEHOLDERS[number];
export type Placeholder = { type: PlaceholderType; i?: number };

type Base = {
  id: string;
  x: number; y: number; w: number; h: number;
  rot?: number; flipH?: boolean; flipV?: boolean; alpha?: number;
  name?: string; alt?: string; link?: string; group?: string; locked?: boolean;
  shadow?: { x: number; y: number; blur: number; color: Color; alpha: number };
  ph?: Placeholder;
  // A placeholder that's still where its layout puts it.
  inherit?: boolean;
};
// `geom` is one of the shapes in geom.ts, or 'custom', which is drawn by `path`
// (in a box of w × h, stretched to the item's).
export type CustomPath = { d: string; w: number; h: number };
export type ShapeItem = Base & { type: 'shape'; geom: string; adj?: number; path?: CustomPath; fill?: Fill; line?: Stroke; text?: TextBody };
export type Crop = { l: number; t: number; r: number; b: number };
export type ImageItem = Base & {
  type: 'image'; blob: Blob; crop?: Crop; geom?: string; line?: Stroke;
  bright?: number; contrast?: number; tint?: 'gray' | 'sepia' | 'none';
};
export const ENDS = ['none', 'arrow', 'triangle', 'circle', 'diamond', 'bar'] as const;
export type LineEnd = typeof ENDS[number];
// Where a connector is stuck: a side of another object, clockwise from its top.
export type Anchor = { item: string; side: 0 | 1 | 2 | 3 };
export type LineItem = Base & { type: 'line'; kind: 'straight' | 'elbow' | 'curve'; line: Stroke; start?: LineEnd; end?: LineEnd; from?: Anchor; to?: Anchor };
// Freehand: `pts` is "x,y x,y …" in a box of vw × vh, stretched to the item's.
export type DrawItem = Base & { type: 'draw'; pts: string; vw: number; vh: number; line: Stroke; marker?: boolean };
export type Cell = { text: TextBody; fill?: Fill; cs?: number; rs?: number; hidden?: boolean };
export type TableItem = Base & { type: 'table'; cols: number[]; rows: number[]; cells: Cell[][]; look?: 'plain' | 'banded' | 'grid' | 'minimal'; header?: boolean; tone?: Color };
export const CHART_KINDS = ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'] as const;
export type ChartKind = typeof CHART_KINDS[number];
export type Series = { name: string; values: string[]; color?: Color };
export type ChartItem = Base & {
  type: 'chart'; kind: ChartKind; title?: string; cats: string[]; series: Series[];
  stacked?: boolean; labels?: boolean; legend?: boolean; smooth?: boolean;
  // The cells of an AT Sheet it was filled from.
  sheet?: { rkey: string; tab: string; range: string; title: string; at: string };
};
export const DIAGRAM_KINDS = ['process', 'chevrons', 'cycle', 'tree', 'timeline', 'pyramid', 'funnel', 'matrix', 'venn', 'steps', 'list', 'radial'] as const;
export type DiagramKind = typeof DIAGRAM_KINDS[number];
export type DiagramItem = Base & { type: 'diagram'; kind: DiagramKind; nodes: Array<{ t: string; level: number }>; look?: 'solid' | 'soft' | 'outline'; colors?: 'one' | 'many' };
export type MediaItem = Base & {
  type: 'media'; kind: 'video' | 'audio' | 'youtube'; blob?: Blob; poster?: Blob; video?: string;
  auto?: boolean; loop?: boolean; mute?: boolean; from?: number; to?: number;
};
export type Item = ShapeItem | ImageItem | LineItem | DrawItem | TableItem | ChartItem | DiagramItem | MediaItem;
export type ItemType = Item['type'];

export const TRANSITIONS = ['none', 'fade', 'dissolve', 'push', 'cover', 'uncover', 'wipe', 'split', 'zoom', 'flip', 'cube', 'gallery', 'iris', 'blinds', 'clock', 'morph'] as const;
export type TransitionType = typeof TRANSITIONS[number];
export const DIRECTIONS = ['left', 'right', 'up', 'down'] as const;
export type Direction = typeof DIRECTIONS[number];
// `advance`: go on by itself this long after everything on the slide has run.
export type Transition = { type: TransitionType; dir?: Direction; ms: number; advance?: number };

export const EFFECTS = {
  in: ['appear', 'fade', 'fly', 'float', 'zoom', 'wipe', 'spin', 'bounce', 'stretch', 'blur'],
  em: ['pulse', 'grow', 'shrink', 'spin', 'teeter', 'flash', 'dim', 'recolor'],
  out: ['disappear', 'fade', 'fly', 'float', 'zoom', 'wipe', 'spin', 'bounce', 'stretch', 'blur'],
  path: ['line', 'arc', 'loop', 'zigzag', 'custom'],
} as const;
export type EffectClass = keyof typeof EFFECTS;
export type Anim = {
  id: string; item: string; cls: EffectClass; effect: string;
  start: 'click' | 'with' | 'after'; ms: number; delay?: number; dir?: Direction; repeat?: number;
  // One paragraph after another.
  byPara?: boolean;
  // A motion path, "x,y x,y …" in slide units from where the object is.
  path?: string;
};

export type Theme = { id: string; name: string; colors: Record<ThemeColor, string>; heading: string; body: string };
export type Master = { bg: Fill; items: Item[] };
export type Layout = { id: string; name: string; items: Item[]; bg?: Fill; hideMaster?: boolean };
export type Slide = { id: string; layout: string; items: Item[]; bg?: Fill; notes?: string; hidden?: boolean; transition?: Transition; anims?: Anim[]; hideMaster?: boolean };
export type Footer = { num?: boolean; date?: boolean; text?: string; skipTitle?: boolean };
export type Guide = { axis: 'x' | 'y'; at: number };
export type Deck = {
  size: { w: number; h: number };
  theme: Theme; master: Master; layouts: Layout[]; slides: Slide[];
  footer?: Footer; loop?: boolean; guides?: Guide[];
};

// --- Limits ---
export const MAX_SLIDES = 500;
export const MAX_ITEMS = 400;
export const MAX_LAYOUTS = 60;
export const MIN_SIDE = 200;
export const MAX_SIDE = 8000;
export const MAX_TEXT = 20_000;
export const MAX_PARAS = 500;
export const MAX_TABLE = 40;
export const MAX_POINTS = 200;

// --- Reading ---
type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw => (value && typeof value === 'object' && !Array.isArray(value) ? value as Raw : {});
const isObj = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const arr = (value: unknown, max: number): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);
const str = (value: unknown, max = 500) => (typeof value === 'string' ? value.slice(0, max) : '');
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const int = (value: unknown, low: number, high: number, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, low, high)) : fallback);
const maybeInt = (value: unknown, low: number, high: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(clamp(value, low, high)) : undefined);
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | undefined => (list.includes(value as T) ? value as T : undefined);
const idOf = (value: unknown) => (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(value) ? value : undefined);

// Drops what's undefined, and what's only the default.
function tidy<T extends object>(value: T): T {
  for (const key of Object.keys(value) as Array<keyof T>) if (value[key] === undefined || value[key] === false) delete value[key];
  return value;
}

export const cleanColor = (value: unknown): Color | undefined => {
  if (typeof value !== 'string') return undefined;
  if ((THEME_COLORS as readonly string[]).includes(value)) return value;
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
};
const colorOr = (value: unknown, fallback: Color) => cleanColor(value) ?? fallback;

// A link goes to a web page, an address, or another slide ("#slide:{id}",
// "#next", "#prev", "#first", "#last").
export function cleanLink(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const link = value.trim().slice(0, 2000);
  if (/^#(slide:[a-zA-Z0-9_-]{1,40}|next|prev|first|last|end)$/.test(link)) return link;
  return /^(https?:\/\/|mailto:)[^\s<>"]+$/i.test(link) ? link : undefined;
}

export function cleanBlob(value: unknown): Blob | undefined {
  const raw = obj(value);
  const link = obj(raw.ref).$link;
  if (raw.$type !== 'blob' || typeof link !== 'string' || !/^[a-z0-9]{20,120}$/i.test(link)) return undefined;
  const mimeType = str(raw.mimeType, 100);
  return { $type: 'blob', ref: { $link: link }, mimeType: /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType : 'application/octet-stream', size: int(raw.size, 0, 2 ** 40, 0) };
}

export function fillFrom(value: unknown): Fill | undefined {
  const raw = obj(value);
  if (raw.type === 'solid') {
    const color = cleanColor(raw.color);
    return color ? tidy<Fill>({ type: 'solid', color, alpha: maybeInt(raw.alpha, 0, 99) }) : undefined;
  }
  if (raw.type === 'gradient') return tidy<Fill>({ type: 'gradient', from: colorOr(raw.from, 'a1'), to: colorOr(raw.to, 'a2'), angle: int(raw.angle, 0, 359, 90), radial: raw.radial === true });
  if (raw.type === 'pattern') return { type: 'pattern', pattern: oneOf(PATTERNS, raw.pattern) ?? 'dots', color: colorOr(raw.color, 'a1'), back: colorOr(raw.back, 'bg') };
  if (raw.type === 'image') {
    const blob = cleanBlob(raw.blob);
    return blob && { type: 'image', blob };
  }
  return undefined;
}

function strokeFrom(value: unknown): Stroke | undefined {
  if (!isObj(value)) return undefined;
  const w = int(value.w, 0, 200, 4);
  const dash = oneOf(DASHES, value.dash);
  return w ? tidy<Stroke>({ color: colorOr(value.color, 'text'), w, dash: dash === 'solid' ? undefined : dash }) : undefined;
}

// '+heading' and '+body' are the theme's fonts.
export const fontFrom = (value: unknown) => (value === '+heading' || value === '+body' ? value : cleanFont(value));
function runStyleFrom(raw: Raw): RunStyle {
  return tidy<RunStyle>({
    b: typeof raw.b === 'boolean' ? raw.b : undefined, i: raw.i === true, u: raw.u === true, s: raw.s === true,
    size: maybeInt(raw.size, 2, 1600), font: fontFrom(raw.font), color: cleanColor(raw.color), hl: cleanColor(raw.hl),
    link: cleanLink(raw.link), pos: oneOf(['sup', 'sub'] as const, raw.pos),
  });
}
const paraStyleFrom = (raw: Raw): ParaStyle => tidy<ParaStyle>({
  align: oneOf(ALIGNS, raw.align), lh: maybeInt(raw.lh, 50, 400), before: maybeInt(raw.before, 0, 400), after: maybeInt(raw.after, 0, 400),
  list: oneOf(['bullet', 'number', 'none'] as const, raw.list), level: maybeInt(raw.level, 0, 8) || undefined,
});

export function textFrom(value: unknown): TextBody {
  const raw = obj(value);
  let room = MAX_TEXT;
  const paras = arr(raw.paras, MAX_PARAS).filter(isObj).map((para): Para => ({
    ...paraStyleFrom(para),
    runs: arr(para.runs, MAX_PARAS).filter(isObj).flatMap((run) => {
      const t = str(run.t, room).replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
      room -= t.length;
      // `b: false` matters: it undoes a bold that comes from the layout.
      return t ? [{ t, ...runStyleFrom(run), ...(run.b === false ? { b: false } : {}) }] : [];
    }),
  }));
  const rawStyle = obj(raw.style);
  const { level: _level, ...paraStyle } = paraStyleFrom(rawStyle);
  const style = { ...runStyleFrom(rawStyle), ...(rawStyle.b === false ? { b: false } : {}), ...paraStyle };
  return tidy<TextBody>({
    paras: paras.length ? paras : [{ runs: [] }],
    style: Object.keys(style).length ? style : undefined,
    valign: oneOf(['top', 'middle', 'bottom'] as const, raw.valign), inset: maybeInt(raw.inset, 0, 400), fit: oneOf(['shrink', 'grow'] as const, raw.fit),
  });
}

// How much of some text wouldn't be there once it's saved and read again.
export const overText = (paras: Para[]): number => {
  const over = (count: number, max: number) => Math.max(0, count - max);
  return over(paras.length, MAX_PARAS) + over(paras.reduce((sum, p) => sum + p.runs.reduce((n, run) => n + run.t.length, 0), 0), MAX_TEXT) + paras.reduce((sum, p) => sum + over(p.runs.length, MAX_PARAS), 0);
};

const isGeom = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-zA-Z0-9]{1,30}$/.test(value);

// Points of a drawing or a path, as pairs of whole numbers.
export function cleanPoints(value: unknown, low = 0, high = 32_000, max = 20_000): string {
  if (typeof value !== 'string') return '';
  const pairs: string[] = [];
  for (const pair of value.trim().split(/\s+/)) {
    const match = /^(-?\d{1,6}),(-?\d{1,6})$/.exec(pair);
    if (match) pairs.push(`${clamp(Number(match[1]), low, high)},${clamp(Number(match[2]), low, high)}`);
    if (pairs.length >= max) break;
  }
  return pairs.join(' ');
}
export const pointsOf = (pts: string): Array<[number, number]> => (pts ? pts.split(' ').map((pair) => pair.split(',').map(Number) as [number, number]) : []);

// A path drawn by hand or from a PowerPoint file: whole numbers, and only
// lines and curves, so it can go into markup as it is.
export function cleanPath(value: unknown): CustomPath | undefined {
  const raw = obj(value);
  if (typeof raw.d !== 'string' || raw.d.length > 60_000) return undefined;
  const need = { M: 2, L: 2, C: 6, Q: 4, Z: 0 } as const;
  let d = '';
  for (const [, c, rest] of raw.d.matchAll(/([MLCQZ])([\d\s-]*)/g)) {
    const numbers = (rest.match(/-?\d{1,7}/g) ?? []).map(Number);
    if (numbers.length !== need[c as 'M']) return undefined;
    if (!d && c !== 'M') return undefined;
    d += `${c}${numbers.join(' ')}`;
  }
  return d ? { d, w: int(raw.w, 1, 60_000, 1000), h: int(raw.h, 1, 60_000, 1000) } : undefined;
}

function anchorFrom(value: unknown): Anchor | undefined {
  const raw = obj(value);
  const item = idOf(raw.item);
  return item ? { item, side: int(raw.side, 0, 3, 0) as Anchor['side'] } : undefined;
}

function cellFrom(value: unknown): Cell {
  const raw = obj(value);
  const span = (n: unknown) => { const v = int(n, 1, MAX_TABLE, 1); return v > 1 ? v : undefined; };
  return tidy<Cell>({ text: textFrom(raw.text), fill: fillFrom(raw.fill), cs: span(raw.cs), rs: span(raw.rs), hidden: raw.hidden === true });
}

// Which merged cells hide which, worked out again so a wrong one can't break a table.
function spans(cells: Cell[][]) {
  const covered = new Set<string>();
  cells.forEach((row, r) => row.forEach((cell, c) => {
    delete cell.hidden;
    if (covered.has(`${r}:${c}`)) { cell.hidden = true; delete cell.cs; delete cell.rs; return; }
    const cs = Math.min(cell.cs ?? 1, row.length - c);
    const rs = Math.min(cell.rs ?? 1, cells.length - r);
    let ok = true;
    for (let y = r; y < r + rs; y += 1) for (let x = c; x < c + cs; x += 1) if (covered.has(`${y}:${x}`)) ok = false;
    if (!ok) { delete cell.cs; delete cell.rs; return; }
    if (cs > 1) cell.cs = cs; else delete cell.cs;
    if (rs > 1) cell.rs = rs; else delete cell.rs;
    for (let y = r; y < r + rs; y += 1) for (let x = c; x < c + cs; x += 1) if (y !== r || x !== c) covered.add(`${y}:${x}`);
  }));
  return cells;
}
export { spans as fixSpans };

// The id of a YouTube video, from its address or itself.
export function youtubeId(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  if (/^[\w-]{11}$/.test(text)) return text;
  return /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(text)?.[1];
}

export function itemFrom(value: unknown): Item | undefined {
  const raw = obj(value);
  const shadow = isObj(raw.shadow) ? { x: int(raw.shadow.x, -200, 200, 0), y: int(raw.shadow.y, -200, 200, 8), blur: int(raw.shadow.blur, 0, 200, 16), color: colorOr(raw.shadow.color, '#000000'), alpha: int(raw.shadow.alpha, 0, 100, 30) } : undefined;
  const phType = oneOf(PLACEHOLDERS, obj(raw.ph).type);
  const FAR = 60_000;
  const base: Base = tidy<Base>({
    id: idOf(raw.id) ?? newId(),
    x: int(raw.x, -FAR, FAR, 0), y: int(raw.y, -FAR, FAR, 0), w: int(raw.w, 0, FAR, 400), h: int(raw.h, 0, FAR, 200),
    rot: (int(raw.rot, -3600, 3600, 0) % 360 + 360) % 360 || undefined,
    flipH: raw.flipH === true, flipV: raw.flipV === true, alpha: maybeInt(raw.alpha, 0, 99),
    name: str(raw.name, 200) || undefined, alt: str(raw.alt, 2000) || undefined, link: cleanLink(raw.link),
    group: idOf(raw.group), locked: raw.locked === true, shadow,
    ph: phType && tidy<Placeholder>({ type: phType, i: maybeInt(obj(raw.ph).i, 0, 20) || undefined }), inherit: phType !== undefined && raw.inherit === true,
  });
  const line = strokeFrom(raw.line);
  switch (raw.type) {
    case 'shape': {
      const path = raw.geom === 'custom' ? cleanPath(raw.path) : undefined;
      return tidy<ShapeItem>({ ...base, type: 'shape', geom: isGeom(raw.geom) && (raw.geom !== 'custom' || path) ? raw.geom : 'rect', path, adj: maybeInt(raw.adj, 0, 1000), fill: fillFrom(raw.fill), line, text: isObj(raw.text) ? textFrom(raw.text) : undefined });
    }
    case 'image': {
      const blob = cleanBlob(raw.blob);
      if (!blob) return undefined;
      const c = obj(raw.crop);
      const crop = { l: int(c.l, 0, 950, 0), t: int(c.t, 0, 950, 0), r: int(c.r, 0, 950, 0), b: int(c.b, 0, 950, 0) };
      const cropped = (crop.l || crop.t || crop.r || crop.b) && crop.l + crop.r < 980 && crop.t + crop.b < 980;
      return tidy<ImageItem>({ ...base, type: 'image', blob, crop: cropped ? crop : undefined, geom: isGeom(raw.geom) && raw.geom !== 'rect' ? raw.geom : undefined, line, bright: maybeInt(raw.bright, -100, 100) || undefined, contrast: maybeInt(raw.contrast, -100, 100) || undefined, tint: oneOf(['gray', 'sepia'] as const, raw.tint) });
    }
    case 'line':
      return tidy<LineItem>({ ...base, type: 'line', kind: oneOf(['straight', 'elbow', 'curve'] as const, raw.kind) ?? 'straight', line: line ?? { color: 'text', w: 4 }, start: endFrom(raw.start), end: endFrom(raw.end), from: anchorFrom(raw.from), to: anchorFrom(raw.to) });
    case 'draw': {
      const pts = cleanPoints(raw.pts);
      return pts ? tidy<DrawItem>({ ...base, type: 'draw', pts, vw: int(raw.vw, 1, 32_000, 1000), vh: int(raw.vh, 1, 32_000, 1000), line: line ?? { color: 'text', w: 6 }, marker: raw.marker === true }) : undefined;
    }
    case 'table': {
      const cols = arr(raw.cols, MAX_TABLE).map((n) => int(n, 20, 8000, 200));
      const rows = arr(raw.rows, MAX_TABLE).map((n) => int(n, 20, 8000, 60));
      if (!cols.length || !rows.length) return undefined;
      const given = arr(raw.cells, MAX_TABLE);
      const cells = spans(rows.map((_, r) => cols.map((_col, c) => cellFrom(arr(given[r], MAX_TABLE)[c]))));
      return tidy<TableItem>({ ...base, type: 'table', cols, rows, cells, w: cols.reduce((a, b) => a + b, 0), h: rows.reduce((a, b) => a + b, 0), look: oneOf(['plain', 'banded', 'grid', 'minimal'] as const, raw.look), header: raw.header === true, tone: cleanColor(raw.tone) });
    }
    case 'chart': {
      const sheet = obj(raw.sheet);
      const cats = arr(raw.cats, MAX_POINTS).map((c) => str(c, 200));
      return tidy<ChartItem>({
        ...base, type: 'chart', kind: oneOf(CHART_KINDS, raw.kind) ?? 'column', title: str(raw.title, 300) || undefined, cats,
        series: arr(raw.series, 12).filter(isObj).map((s) => tidy<Series>({ name: str(s.name, 200), values: cats.map((_, i) => str(arr(s.values, MAX_POINTS)[i], 40)), color: cleanColor(s.color) })),
        stacked: raw.stacked === true, labels: raw.labels === true, legend: raw.legend === true, smooth: raw.smooth === true,
        sheet: typeof sheet.rkey === 'string' && /^[a-zA-Z0-9._~:-]{1,512}$/.test(sheet.rkey) ? { rkey: sheet.rkey, tab: str(sheet.tab, 100), range: str(sheet.range, 40), title: str(sheet.title), at: str(sheet.at, 40) } : undefined,
      });
    }
    case 'diagram':
      return tidy<DiagramItem>({
        ...base, type: 'diagram', kind: oneOf(DIAGRAM_KINDS, raw.kind) ?? 'process',
        nodes: arr(raw.nodes, 40).filter(isObj).map((n) => ({ t: str(n.t, 500), level: int(n.level, 0, 4, 0) })),
        look: oneOf(['solid', 'soft', 'outline'] as const, raw.look), colors: oneOf(['one', 'many'] as const, raw.colors),
      });
    case 'media': {
      const kind = oneOf(['video', 'audio', 'youtube'] as const, raw.kind);
      const blob = cleanBlob(raw.blob);
      const video = youtubeId(raw.video);
      if (!kind || (kind === 'youtube' ? !video : !blob)) return undefined;
      return tidy<MediaItem>({ ...base, type: 'media', kind, blob: kind === 'youtube' ? undefined : blob, video: kind === 'youtube' ? video : undefined, poster: cleanBlob(raw.poster), auto: raw.auto === true, loop: raw.loop === true, mute: raw.mute === true, from: maybeInt(raw.from, 0, 86_400_000) || undefined, to: maybeInt(raw.to, 0, 86_400_000) || undefined });
    }
    default:
      return undefined;
  }
}
const endFrom = (value: unknown) => { const end = oneOf(ENDS, value); return end === 'none' ? undefined : end; };

// Ids are how animations, connectors and groups find things, so two the same
// on one slide would be trouble.
function itemsFrom(value: unknown): Item[] {
  const seen = new Set<string>();
  return arr(value, MAX_ITEMS).flatMap((raw) => {
    const item = itemFrom(raw);
    if (!item) return [];
    if (seen.has(item.id)) item.id = newId();
    seen.add(item.id);
    return [item];
  });
}

export function transitionFrom(value: unknown): Transition | undefined {
  if (!isObj(value)) return undefined;
  const type = oneOf(TRANSITIONS, value.type) ?? 'none';
  const advance = maybeInt(value.advance, 0, 3_600_000);
  if (type === 'none' && advance === undefined) return undefined;
  return tidy<Transition>({ type, dir: oneOf(DIRECTIONS, value.dir), ms: int(value.ms, 0, 10_000, 600), advance });
}

export function animFrom(value: unknown, items: Set<string>): Anim | undefined {
  const raw = obj(value);
  const item = idOf(raw.item);
  const cls = oneOf(Object.keys(EFFECTS) as EffectClass[], raw.cls);
  if (!item || !items.has(item) || !cls) return undefined;
  const path = cls === 'path' ? cleanPoints(raw.path, -60_000, 60_000, 400) : '';
  if (cls === 'path' && !path) return undefined;
  return tidy<Anim>({
    id: idOf(raw.id) ?? newId(), item, cls, effect: oneOf(EFFECTS[cls] as readonly string[], raw.effect) ?? EFFECTS[cls][0],
    start: oneOf(['click', 'with', 'after'] as const, raw.start) ?? 'click', ms: int(raw.ms, 0, 60_000, 500), delay: maybeInt(raw.delay, 0, 60_000) || undefined,
    dir: oneOf(DIRECTIONS, raw.dir), repeat: maybeInt(raw.repeat, 2, 100), byPara: raw.byPara === true, path: path || undefined,
  });
}

export function slideFrom(value: unknown): Slide {
  const raw = obj(value);
  const items = itemsFrom(raw.items);
  const ids = new Set(items.map((item) => item.id));
  const anims = arr(raw.anims, 500).flatMap((a) => animFrom(a, ids) ?? []);
  return tidy<Slide>({
    id: idOf(raw.id) ?? newId(), layout: idOf(raw.layout) ?? 'blank', items, bg: fillFrom(raw.bg), notes: str(raw.notes, 50_000) || undefined,
    hidden: raw.hidden === true, transition: transitionFrom(raw.transition), anims: anims.length ? anims : undefined, hideMaster: raw.hideMaster === true,
  });
}

const BASE_COLORS: Record<ThemeColor, string> = {
  bg: '#ffffff', text: '#1d2433', bg2: '#eef1f6', text2: '#5a6478', a1: '#2b59c3', a2: '#e4572e', a3: '#17a398', a4: '#f3a712', a5: '#7b4fc9', a6: '#4b7f52', link: '#2b59c3',
};
export function themeFrom(value: unknown): Theme {
  const raw = obj(value);
  const colors = obj(raw.colors);
  const hex = (key: ThemeColor) => { const c = cleanColor(colors[key]); return c?.startsWith('#') ? c : BASE_COLORS[key]; };
  return {
    id: idOf(raw.id) ?? 'daylight', name: str(raw.name, 100) || 'Custom',
    colors: Object.fromEntries(THEME_COLORS.map((key) => [key, hex(key)])) as Record<ThemeColor, string>,
    heading: cleanFont(raw.heading) ?? 'Lato', body: cleanFont(raw.body) ?? 'Lato',
  };
}

// Packed contents are never larger than this once unpacked: a small record from
// someone else could otherwise fill the memory of whoever opens it.
const MAX_UNPACKED = 24 * 1024 * 1024;
const TOO_LARGE = 'This presentation is too large to open.';
export function unpack(text: string): unknown {
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); } catch { return undefined; }
  const parts: Uint8Array[] = [];
  let size = 0;
  const inflate = new Inflate((part) => {
    size += part.length;
    if (size > MAX_UNPACKED) throw new Error(TOO_LARGE);
    parts.push(part);
  });
  for (let at = 0; at < bytes.length; at += 16_384) inflate.push(bytes.subarray(at, at + 16_384), at + 16_384 >= bytes.length);
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return JSON.parse(new TextDecoder().decode(all));
}

// What's in a record, unpacked. Throws when there's something that can't be read:
// it isn't an empty deck, and mustn't be saved over as one.
export function openedDeck(value: unknown): Record<string, unknown> {
  const raw = obj(value);
  if (typeof raw.packed !== 'string') return raw;
  let found: unknown;
  try { found = unpack(raw.packed); } catch (error) { if (error instanceof Error && error.message === TOO_LARGE) throw error; }
  if (!isObj(found)) throw new Error('What’s stored is damaged, or was made by a newer version of AT Deck.');
  return found;
}

// A deck's contents, however they're stored. Never throws for a strange record.
export function deckFrom(value: unknown): Deck {
  let raw: Raw;
  try { raw = openedDeck(value); } catch { raw = {}; }
  const size = obj(raw.size);
  const layouts = arr(raw.layouts, MAX_LAYOUTS).filter(isObj).map((l) => tidy<Layout>({ id: idOf(l.id) ?? newId(), name: str(l.name, 100) || 'Layout', items: itemsFrom(l.items), bg: fillFrom(l.bg), hideMaster: l.hideMaster === true }));
  const master = obj(raw.master);
  const footer = obj(raw.footer);
  const foot = tidy<Footer>({ num: footer.num === true, date: footer.date === true, text: str(footer.text, 300) || undefined, skipTitle: footer.skipTitle === true });
  const seen = new Set<string>();
  const slides = arr(raw.slides, MAX_SLIDES).filter(isObj).map((s) => {
    const slide = slideFrom(s);
    if (seen.has(slide.id)) slide.id = newId();
    seen.add(slide.id);
    return slide;
  });
  const guides = arr(raw.guides, 40).filter(isObj).map((g): Guide => ({ axis: g.axis === 'y' ? 'y' : 'x', at: int(g.at, 0, MAX_SIDE, 0) }));
  return tidy<Deck>({
    size: { w: int(size.w, MIN_SIDE, MAX_SIDE, 1920), h: int(size.h, MIN_SIDE, MAX_SIDE, 1080) },
    theme: themeFrom(raw.theme),
    master: { bg: fillFrom(master.bg) ?? { type: 'solid', color: 'bg' }, items: itemsFrom(master.items) },
    layouts, slides,
    footer: Object.keys(foot).length ? foot : undefined, loop: raw.loop === true, guides: guides.length ? guides : undefined,
  });
}

// --- Storing ---
// Every blob in a deck, once each.
export function deckBlobs(value: unknown, found = new Map<string, Blob>()): Map<string, Blob> {
  if (Array.isArray(value)) value.forEach((v) => deckBlobs(v, found));
  else if (isObj(value)) {
    const blob = value.$type === 'blob' ? cleanBlob(value) : undefined;
    if (blob) found.set(blob.ref.$link, blob); else Object.values(value).forEach((v) => deckBlobs(v, found));
  }
  return found;
}

const PLAIN_LIMIT = 90 * 1024;
const bytesOf = (text: string) => new TextEncoder().encode(text);
function pack(bytes: Uint8Array): string {
  const packed = deflateSync(bytes, { level: 9 });
  let binary = '';
  for (let at = 0; at < packed.length; at += 8192) binary += String.fromCharCode(...packed.subarray(at, at + 8192));
  return btoa(binary);
}
export const packed = (value: unknown) => pack(bytesOf(JSON.stringify(value)));
export type StoredDeck = Record<string, unknown>;
// A small deck is stored as it is, so other apps can read it. A larger one is
// compressed, as an account only takes records up to a size. Its pictures are
// listed beside it then: an account drops files that no record names.
export function storedDeck(deck: Deck, limit = PLAIN_LIMIT): StoredDeck {
  const json = JSON.stringify(deck);
  const bytes = bytesOf(json);
  if (bytes.length <= limit) return JSON.parse(json) as StoredDeck;
  const files = [...deckBlobs(deck).values()];
  return { packed: pack(bytes), ...(files.length ? { files } : {}) };
}

// Whether it could be read again once it's stored: a deck that repeats itself
// packs into a small record, however large it is.
export const reopens = (deck: Deck, limit = MAX_UNPACKED) => bytesOf(JSON.stringify(deck)).length <= limit;

// What a public copy has in it: no notes unless they're wanted, and nothing
// about the spreadsheets its charts came from.
export function publicDeck(deck: Deck, { notes = false } = {}): Deck {
  const { guides: _guides, ...rest } = deck;
  const clean = (items: Item[]) => items.map((item) => {
    if (item.type !== 'chart' || !item.sheet) return item;
    const { sheet: _sheet, ...chart } = item;
    return chart;
  });
  return {
    ...rest,
    master: { ...deck.master, items: clean(deck.master.items) },
    layouts: deck.layouts.map((layout) => ({ ...layout, items: clean(layout.items) })),
    slides: deck.slides.filter((slide) => !slide.hidden).map((slide) => {
      const { notes: text, ...open } = slide;
      return { ...open, items: clean(slide.items), ...(notes && text ? { notes: text } : {}) };
    }),
  };
}

// --- Making things ---
let counter = 0;
export function newId(): string {
  counter = (counter + 1) % 1296;
  const random = Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0');
  return `${random}${counter.toString(36).padStart(2, '0')}`;
}

export const para = (text = '', style: ParaStyle & RunStyle = {}): Para => {
  const { align, lh, before, after, list, level, ...run } = style;
  return tidy<Para>({ align, lh, before, after, list, level, runs: text ? [{ t: text, ...run }] : [] });
};
export const textOf = (body: TextBody | undefined) => (body?.paras ?? []).map((p) => p.runs.map((r) => r.t).join('')).join('\n');
export const isEmptyText = (body: TextBody | undefined) => !body || body.paras.every((p) => p.runs.every((r) => !r.t));

// --- Placeholders and what they inherit ---
export const samePlaceholder = (a?: Placeholder, b?: Placeholder) => Boolean(a && b && a.type === b.type && (a.i ?? 0) === (b.i ?? 0));
export const layoutOf = (deck: Deck, slide: Pick<Slide, 'layout'>): Layout | undefined => deck.layouts.find((l) => l.id === slide.layout);
const holder = (items: Item[] | undefined, ph: Placeholder) => items?.find((i): i is ShapeItem => i.type === 'shape' && samePlaceholder(i.ph, ph))
  ?? undefined;
// The placeholder of the layout, then of the master, that an item follows.
export function parentsOf(deck: Deck, layout: Layout | undefined, item: Item): ShapeItem[] {
  if (!item.ph) return [];
  const own = holder(layout?.items, item.ph);
  // The master has one of each kind.
  const top = deck.master.items.find((i): i is ShapeItem => i.type === 'shape' && i.ph?.type === item.ph!.type);
  return [own, top].filter((i): i is ShapeItem => Boolean(i) && i !== item);
}

// An item with everything it takes from its layout filled in: where it is, and
// how its text and box look.
export function resolved<T extends Item>(deck: Deck, layout: Layout | undefined, item: T): T {
  const parents = parentsOf(deck, layout, item);
  if (!parents.length) return item;
  const result: T = { ...item };
  if (item.inherit) {
    const { x, y, w, h, rot } = parents[0];
    Object.assign(result, { x, y, w, h, ...(rot ? { rot } : {}) });
  }
  if (result.type === 'shape') {
    const shape = result as ShapeItem;
    for (const parent of parents) {
      shape.fill ??= parent.fill;
      shape.line ??= parent.line;
      if (shape.adj === undefined && parent.adj !== undefined && shape.geom === parent.geom) shape.adj = parent.adj;
    }
    if (shape.text) {
      const chain = [shape.text, ...parents.flatMap((p) => p.text ?? [])];
      const pick = <K extends 'valign' | 'inset' | 'fit'>(key: K) => chain.find((t) => t[key] !== undefined)?.[key];
      shape.text = tidy<TextBody>({
        paras: shape.text.paras,
        style: Object.assign({}, ...chain.map((t) => t.style ?? {}).reverse()) as TextBody['style'],
        valign: pick('valign'), inset: pick('inset'), fit: pick('fit'),
      });
    }
  }
  return result;
}

export const PROMPTS: Partial<Record<PlaceholderType, string>> = { title: 'Click to add a title', subtitle: 'Click to add a subtitle', body: 'Click to add text', picture: 'Drop a picture here' };

// The empty placeholders a new slide of a layout starts with.
export const placeholdersFor = (layout: Layout | undefined): ShapeItem[] => (layout?.items ?? []).flatMap((item): ShapeItem[] => (
  item.type === 'shape' && item.ph && !['num', 'date', 'footer'].includes(item.ph.type)
    ? [{ id: newId(), type: 'shape', geom: item.geom, x: item.x, y: item.y, w: item.w, h: item.h, ph: item.ph, inherit: true, text: { paras: [{ runs: [] }] } }] : []));

export const newSlide = (deck: Deck, layoutId: string): Slide => {
  const layout = deck.layouts.find((l) => l.id === layoutId) ?? deck.layouts[0];
  return { id: newId(), layout: layout?.id ?? 'blank', items: placeholdersFor(layout) };
};

export const isUnused = (item: Item) => item.type === 'shape' && Boolean(item.ph) && isEmptyText(item.text) && !item.fill && !item.line;

// A slide on another layout: text in a placeholder goes to the one like it.
// What has no place there keeps where it was; what's empty is left out.
export function withLayout(deck: Deck, slide: Slide, layoutId: string): Slide {
  const old = layoutOf(deck, slide);
  const next = deck.layouts.find((l) => l.id === layoutId);
  if (!next) return slide;
  const free = placeholdersFor(next);
  const LIKE: Partial<Record<PlaceholderType, PlaceholderType[]>> = { title: ['title'], subtitle: ['subtitle', 'body'], body: ['body', 'subtitle'], picture: ['picture'] };
  const items = slide.items.flatMap((item): Item[] => {
    if (!item.ph) return [item];
    if (isUnused(item)) return [];
    const like = LIKE[item.ph.type] ?? [];
    const at = [
      free.findIndex((f) => samePlaceholder(f.ph, item.ph)),
      ...like.map((type) => free.findIndex((f) => f.ph!.type === type)),
    ].find((i) => i >= 0);
    if (at === undefined) {
      const { ph: _ph, inherit: _inherit, ...own } = resolved(deck, old, item);
      return [own as Item];
    }
    const [taken] = free.splice(at, 1);
    const { x, y, w, h } = taken;
    return [{ ...item, ph: taken.ph, ...(item.type === 'shape' || item.inherit ? { x, y, w, h, inherit: true } : {}) } as Item];
  });
  return { ...slide, layout: next.id, items: [...items, ...free] };
}

// --- Geometry ---
export type Box = { x: number; y: number; w: number; h: number };
// The upright box around an item once it's turned.
export function boundsOf(item: Box & { rot?: number }): Box {
  const { x, y, w, h, rot = 0 } = item;
  if (!rot) return { x, y, w, h };
  const a = (rot * Math.PI) / 180;
  const W = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
  const H = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
  return { x: x + (w - W) / 2, y: y + (h - H) / 2, w: W, h: H };
}
export function unionOf(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
export function turned(px: number, py: number, cx: number, cy: number, degrees: number): [number, number] {
  const a = (degrees * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
}
// The middle of one side of an item, where a connector meets it.
export function sideOf(item: Box & { rot?: number; geom?: string; adj?: number; flipH?: boolean; flipV?: boolean }, side: number): [number, number] {
  const { x, y, w, h, rot = 0 } = item;
  // A triangle's sides aren't in the middle of the box around it.
  const tip = item.geom === 'triangle' ? (item.adj ?? 500) / 1000 : item.geom === 'rightTriangle' ? 0 : undefined;
  let [px, py] = [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]][side];
  if (tip !== undefined) {
    const from = item.flipV && side % 2 === 0 ? 2 - side : side;
    const at = item.flipH && from % 2 ? 4 - from : from;
    const fx = [tip, (tip + 1) / 2, 0.5, tip / 2][at];
    px = x + w * (item.flipH ? 1 - fx : fx);
    py = y + (side === 0 ? 0 : side === 2 ? h : h / 2);
  }
  return rot ? turned(px, py, x + w / 2, y + h / 2, rot) : [px, py];
}
export const lineEnds = (item: LineItem): [[number, number], [number, number]] => [
  [item.flipH ? item.x + item.w : item.x, item.flipV ? item.y + item.h : item.y],
  [item.flipH ? item.x : item.x + item.w, item.flipV ? item.y : item.y + item.h],
];
export function lineBetween([x1, y1]: [number, number], [x2, y2]: [number, number]): Pick<LineItem, 'x' | 'y' | 'w' | 'h' | 'flipH' | 'flipV'> {
  const r = Math.round;
  return { x: r(Math.min(x1, x2)), y: r(Math.min(y1, y2)), w: r(Math.abs(x2 - x1)), h: r(Math.abs(y2 - y1)), flipH: x2 < x1 || undefined, flipV: y2 < y1 || undefined };
}
// Connectors follow what they're stuck to. Gives the same slide when none moved.
export function reconnected(deck: Deck, slide: Slide): Slide {
  const layout = layoutOf(deck, slide);
  const at = new Map(slide.items.map((item) => [item.id, item]));
  let moved = false;
  const items = slide.items.map((item) => {
    if (item.type !== 'line' || (!item.from && !item.to)) return item;
    const [a, b] = lineEnds(item);
    const from = item.from && at.get(item.from.item);
    const to = item.to && at.get(item.to.item);
    const line = lineBetween(from ? sideOf(resolved(deck, layout, from), item.from!.side) : a, to ? sideOf(resolved(deck, layout, to), item.to!.side) : b);
    const same = line.x === item.x && line.y === item.y && line.w === item.w && line.h === item.h && Boolean(line.flipH) === Boolean(item.flipH) && Boolean(line.flipV) === Boolean(item.flipV)
      && Boolean(from) === Boolean(item.from) && Boolean(to) === Boolean(item.to);
    if (same) return item;
    moved = true;
    return tidy<LineItem>({ ...item, ...line, from: from ? item.from : undefined, to: to ? item.to : undefined });
  });
  return moved ? { ...slide, items } : slide;
}

// The deck at another size. `fit` keeps everything's shape and centers it;
// otherwise it all stretches to fill.
export function resizedDeck(deck: Deck, size: { w: number; h: number }, fit = true): Deck {
  const sx = size.w / deck.size.w;
  const sy = size.h / deck.size.h;
  const s = Math.min(sx, sy);
  const [kx, ky] = fit ? [s, s] : [sx, sy];
  const [ox, oy] = fit ? [(size.w - deck.size.w * s) / 2, (size.h - deck.size.h * s) / 2] : [0, 0];
  const r = Math.round;
  const textSize = <T extends RunStyle>(style: T): T => (style.size ? { ...style, size: Math.max(2, r(style.size * s)) } : style);
  const body = (text: TextBody): TextBody => ({
    ...text, ...(text.style ? { style: textSize(text.style) } : {}), ...(text.inset ? { inset: r(text.inset * s) } : {}),
    paras: text.paras.map((p) => ({ ...p, runs: p.runs.map(textSize) })),
  });
  const stroke = <T extends { line?: Stroke }>(item: T): T => (item.line ? { ...item, line: { ...item.line, w: Math.max(1, r(item.line.w * s)) } } : item);
  const scale = (item: Item): Item => {
    const next = { ...item, x: r(item.x * kx + ox), y: r(item.y * ky + oy), w: r(item.w * kx), h: r(item.h * ky) } as Item;
    if (next.type === 'shape') return stroke({ ...next, ...(next.text ? { text: body(next.text) } : {}) });
    if (next.type === 'table') return { ...next, cols: next.cols.map((n) => r(n * kx)), rows: next.rows.map((n) => r(n * ky)), cells: next.cells.map((row) => row.map((cell) => ({ ...cell, text: body(cell.text) }))) };
    if (next.type === 'line' || next.type === 'draw' || next.type === 'image') return stroke(next) as Item;
    return next;
  };
  // The background's own decorations always reach the edges.
  const edge = (item: Item): Item => (item.ph ? scale(item) : { ...item, x: r(item.x * sx), y: r(item.y * sy), w: r(item.w * sx), h: r(item.h * sy) } as Item);
  const paths = (anim: Anim): Anim => (anim.path ? { ...anim, path: pointsOf(anim.path).map(([x, y]) => `${r(x * kx)},${r(y * ky)}`).join(' ') } : anim);
  return {
    ...deck, size: { w: size.w, h: size.h },
    master: { ...deck.master, items: deck.master.items.map(edge) },
    layouts: deck.layouts.map((l) => ({ ...l, items: l.items.map(edge) })),
    slides: deck.slides.map((sl) => ({ ...sl, items: sl.items.map(scale), ...(sl.anims ? { anims: sl.anims.map(paths) } : {}) })),
  };
}

// A Font Awesome icon someone put in: a shape with the icon's outline, named after it.
export const isIcon = (item: Item): item is ShapeItem => item.type === 'shape' && item.geom === 'custom' && Boolean(item.name?.endsWith(' icon'));

// --- Reading its words ---
export function itemText(item: Item): string {
  switch (item.type) {
    case 'shape': return textOf(item.text);
    case 'table': return item.cells.map((row) => row.filter((c) => !c.hidden).map((c) => textOf(c.text)).join(' · ')).join('\n');
    case 'chart': return [item.title, ...item.cats, ...item.series.map((s) => s.name)].filter(Boolean).join(' ');
    case 'diagram': return item.nodes.map((n) => n.t).join('\n');
    default: return '';
  }
}
const ITEM_NAMES: Record<ItemType, string> = { shape: 'Shape', image: 'Picture', line: 'Line', draw: 'Drawing', table: 'Table', chart: 'Chart', diagram: 'Diagram', media: 'Video' };
const PLACEHOLDER_NAMES: Record<PlaceholderType, string> = { title: 'Title', subtitle: 'Subtitle', body: 'Text', picture: 'Picture', num: 'Slide number', date: 'Date', footer: 'Footer' };
// What one thing on a slide is called: its name, or its first words, or what it is.
export function itemName(item: Item): string {
  if (item.name) return item.name;
  if (item.type === 'shape') return itemText(item).replace(/\s+/g, ' ').trim().slice(0, 40) || (item.ph ? PLACEHOLDER_NAMES[item.ph.type] : ITEM_NAMES.shape);
  if (item.type === 'media') return { video: 'Video', audio: 'Sound', youtube: 'YouTube video' }[item.kind];
  return item.alt?.slice(0, 40) || ITEM_NAMES[item.type];
}
export const slideText = (slide: Slide) => slide.items.map(itemText).filter((t) => t.trim()).join('\n');
// What a slide is called in lists: its title, or its first words.
export function slideTitle(slide: Slide): string {
  const title = slide.items.find((i) => i.ph?.type === 'title' && itemText(i).trim());
  return (title ? itemText(title) : slideText(slide)).replace(/\s+/g, ' ').trim().slice(0, 120);
}
export const deckSearchText = (contents: unknown) => deckFrom(contents).slides.map((s) => `${slideText(s)}\n${s.notes ?? ''}`).join('\n');

// --- Colors ---
export const colorIn = (theme: Theme, color: Color): string => (color.startsWith('#') ? color : theme.colors[color as ThemeColor] ?? '#000000');
export const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
export const toHex = (rgb: number[]) => `#${rgb.map((n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
export const mixed = (a: string, b: string, part: number) => { const [x, y] = [channels(a), channels(b)]; return toHex(x.map((n, i) => n + (y[i] - n) * part)); };
export const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((n) => { const c = n / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// Whichever of the theme's text and background reads better on a color.
export const readableOn = (theme: Theme, back: string): string => {
  const options = [theme.colors.bg, theme.colors.text, '#ffffff', '#111111'];
  const good = options.slice(0, 2).sort((a, b) => contrast(b, back) - contrast(a, back))[0];
  return contrast(good, back) >= 4.5 ? good : options.slice(2).sort((a, b) => contrast(b, back) - contrast(a, back))[0];
};

// The fonts a deck uses, by name.
export function deckFonts(deck: Deck): string[] {
  const names = new Set([deck.theme.heading, deck.theme.body]);
  const visit = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isObj(value)) for (const [key, v] of Object.entries(value)) if (key === 'font' && typeof v === 'string' && !v.startsWith('+')) names.add(v); else if (typeof v === 'object') visit(v);
  };
  visit([deck.master, deck.layouts, deck.slides]);
  return [...names];
}
