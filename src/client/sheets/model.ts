import { cleanFont } from '../../shared/fonts.ts';
import { iconFrom, type IconAttrs } from '../../shared/icons.ts';
import { unpackedWorkbook } from '../../shared/packedSheet.ts';

export { cleanFont };

// The spreadsheet data model, as stored in a cc.coffeencode.docs.sheet
// record's `workbook`. Cells are kept sparse, keyed by their A1 address, and
// every value is the text the person typed (a number, some text or a formula
// starting with "="), so records never hold floats (the atproto data model
// allows integers only). A large one is compressed (shared/packedSheet.ts).

export const MAX_ROWS = 50_000;
export const MAX_COLS = 200;
export const DEFAULT_COL_WIDTH = 100;
export const MIN_COL_WIDTH = 24;
export const MAX_COL_WIDTH = 1000;
export const ROW_HEIGHT = 24;

export type NumberFormat = 'auto' | 'number' | 'currency' | 'percent' | 'date' | 'datetime' | 'time' | 'text';
// How a date is written, when it isn't 2026-01-31: 31/01/2026, 01/31/2026 or 31 Jan 2026.
export const DATE_LOOKS = { dmy: 'dd/mm/yyyy', mdy: 'mm/dd/yyyy', long: 'd mmm yyyy' } as const;
export type DateLook = keyof typeof DATE_LOOKS;
export const datePattern = (look: DateLook | undefined) => (look ? DATE_LOOKS[look] : 'yyyy-mm-dd');
export const NUMBER_FORMATS: NumberFormat[] = ['auto', 'number', 'currency', 'percent', 'date', 'datetime', 'time', 'text'];
export type Align = 'left' | 'center' | 'right';
export const BORDER_KINDS = ['thin', 'medium', 'thick', 'dashed', 'dotted', 'double'] as const;
export type BorderKind = typeof BORDER_KINDS[number];

export type CellStyle = {
  b?: boolean; // bold
  i?: boolean; // italic
  u?: boolean; // underline
  s?: boolean; // strikethrough
  color?: string; // text color, #rrggbb
  fill?: string; // background color, #rrggbb
  align?: Align;
  va?: 'top' | 'middle'; // where text is in a taller row, when it isn't at the bottom
  wrap?: boolean; // goes on to more lines when it's wider than its column
  // Lines on its top, right, bottom and left, like "thin" or "thick #ff0000" (borders.ts).
  bt?: string; br?: string; bb?: string; bl?: string;
  fmt?: NumberFormat;
  dp?: number; // decimal places (0–10), for numbers
  date?: DateLook; // how a date is written
  cur?: string; // the currency's sign, like "£", when it isn't "$"
  font?: string; // font family name, when it isn't the tab's
  size?: number; // font size in whole points, when it isn't the tab's
  icon?: string; // a Font Awesome icon before the text, like "solid/star"
  iconColor?: string; // #rrggbb, when it isn't the text's
};

// What a cell looks like when neither it nor its tab says otherwise.
export const DEFAULT_FONT = 'Arial';
export const DEFAULT_FONT_SIZE = 10;
export const MIN_FONT_SIZE = 6;
export const MAX_FONT_SIZE = 96;
export const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96];

// A size in points, rounded (records can't hold floats) and kept in range.
export function cleanFontSize(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(value)));
}

export type Cell = { v: string; s?: CellStyle };

export type Tab = {
  id: string;
  name: string;
  cells: Record<string, Cell>;
  // Column widths in pixels, keyed by column letter.
  cols?: Record<string, number>;
  frozenRows?: number;
  frozenCols?: number;
  // Merged cells, as A1 ranges like "B2:D3". The top-left cell holds the
  // contents; the rest are hidden and empty.
  merges?: string[];
  // Rows and columns something else fills in (AT Forms, see
  // forms/sheetLink.ts), by row or column number from 0. They move when rows
  // and columns are inserted, deleted or sorted.
  rowKeys?: Record<string, string>;
  colKeys?: Record<string, string>;
  // The font and size of cells that don't set their own, such as the default
  // of an imported file. DEFAULT_FONT and DEFAULT_FONT_SIZE when unset.
  font?: string;
  size?: number;
  // Only the owner of a spreadsheet others can edit changes these: the whole
  // tab, or blocks of cells as A1 ranges, a single one as "B2:B2".
  locked?: boolean;
  locks?: string[];
  // Charts over the cells, by id. Those made later sort last, and are on top.
  charts?: Record<string, Chart>;
  // Which rows show (filters.ts).
  filter?: Filter;
  // Lists to pick from and looks that go by what's in cells (rules.ts), by id.
  rules?: Record<string, Rule>;
};

// `cells`: the ranges a rule is about. A formula in one is written for the first
// cell of the first of them.
// What can be picked is typed (`items`) or in some cells (`from`, a tab by id).
// `only`: nothing else may be typed.
export type ListRule = { t: 'list'; cells: string[]; items?: string[]; from?: { tab: string; cells: string }; only?: boolean };
export const COLOR_OPS = ['dup', 'once', 'formula', 'scale'] as const;
// `on`: the column that's looked at, to color whole rows by it. `n`: its turn,
// the lowest first. `a` and `b` can be formulas.
export type ColorRule = { t: 'color'; n: number; cells: string[]; op: FilterOp | typeof COLOR_OPS[number]; a?: string; b?: string; on?: string; look?: Pick<CellStyle, 'b' | 'i' | 'u' | 's' | 'color' | 'fill'>; colors?: string[] };
export type Rule = ListRule | ColorRule;
export const MAX_RULES = 100;
export const MAX_LIST = 1000;

export const FILTER_OPS = ['has', 'hasnt', 'starts', 'ends', 'is', 'isnt', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'filled'] as const;
export type FilterOp = typeof FILTER_OPS[number];
// What a row has to have in a column: none of the texts in `hide`, one of those
// in `show`, and what the condition says, whichever of them there are.
export type ColumnFilter = { hide?: string[]; show?: string[]; op?: FilterOp; a?: string; b?: string };
// `cells` start with the row of headings. `cols` go by letter.
export type Filter = { cells: string; cols?: Record<string, ColumnFilter> };
export const MAX_FILTER_VALUES = 5000;

export const CHART_KINDS = ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'] as const;
export type ChartKind = typeof CHART_KINDS[number];
// A chart holds no numbers of its own: it's drawn from the cells it shows.
export type Chart = {
  kind: ChartKind;
  // The id of the tab those are in and which they are, like "A1:C9". No longer
  // any once they've all been deleted.
  tab: string;
  cells: string;
  // The cell its top left corner is in, how far into it, and its size in pixels.
  row: number; col: number; x: number; y: number; w: number; h: number;
  title?: string;
  // The first row says what each column is; the first column, what each row is.
  heads?: boolean;
  names?: boolean;
  // Each row is a line or color of its own, rather than each column.
  byRow?: boolean;
  noKey?: boolean; // without the key to its colors
  values?: boolean; // with the numbers written on it
  stacked?: boolean;
  smooth?: boolean;
  // Other colors for its series, in order; '' for its usual one.
  colors?: string[];
};

export type Workbook = { tabs: Tab[] };

// --- Addresses ---
export function colName(index: number): string {
  let name = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export const addr = (row: number, col: number) => `${colName(col)}${row + 1}`;

// Up to three letters, then up to six digits. Read by hand, as it's done for
// every cell of a spreadsheet at a time.
export function parseAddr(text: string): { row: number; col: number } | undefined {
  const { length } = text;
  let i = 0;
  let col = 0;
  for (; i < length; i += 1) {
    const letter = text.charCodeAt(i) | 32;
    if (letter < 97 || letter > 122 || text.charCodeAt(i) > 122) break;
    col = col * 26 + letter - 96;
  }
  if (!i || i > 3 || i === length || length - i > 6) return undefined;
  let row = 0;
  for (; i < length; i += 1) {
    const digit = text.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return undefined;
    row = row * 10 + digit;
  }
  if (row < 1 || row > MAX_ROWS || col > MAX_COLS) return undefined;
  return { row: row - 1, col: col - 1 };
}

// A rectangle of cells, both corners included, with r1 <= r2 and c1 <= c2.
export type Rect = { r1: number; c1: number; r2: number; c2: number };

export const MAX_MERGES = 2000;

export function rectAddr(rect: Rect): string {
  return `${addr(rect.r1, rect.c1)}:${addr(rect.r2, rect.c2)}`;
}

// "B2:D3" as a rectangle, or undefined if it isn't a range of cells. One of a
// single cell is "B2:B2".
export function parseRange(text: string): Rect | undefined {
  const parts = text.split(':');
  if (parts.length !== 2) return undefined;
  const a = parseAddr(parts[0]);
  const b = parseAddr(parts[1]);
  if (!a || !b) return undefined;
  return { r1: Math.min(a.row, b.row), r2: Math.max(a.row, b.row), c1: Math.min(a.col, b.col), c2: Math.max(a.col, b.col) };
}

// The same, of two or more cells.
export function parseRect(text: string): Rect | undefined {
  const rect = parseRange(text);
  return !rect || (rect.r1 === rect.r2 && rect.c1 === rect.c2) ? undefined : rect;
}

export const rectsOverlap = (a: Rect, b: Rect) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;

// The merges of a tab as rectangles. Anything unreadable is skipped.
export function mergeRects(tab: Tab): Rect[] {
  const rects: Rect[] = [];
  for (const text of tab.merges || []) {
    const rect = parseRect(text);
    if (rect) rects.push(rect);
  }
  return rects;
}

// --- Protected cells ---
export const MAX_LOCKS = 200;
export const lockRects = (tab: Tab): Rect[] => (tab.locks || []).flatMap((text) => parseRange(text) ?? []);
export const isLocked = (tab: Tab, row: number, col: number): boolean =>
  Boolean(tab.locked) || Boolean(tab.locks && lockRects(tab).some((r) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2));

// Read from storage: valid blocks, none inside another, in a stable order.
export function cleanLocks(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const inside = (a: Rect, b: Rect) => a.r1 >= b.r1 && a.r2 <= b.r2 && a.c1 >= b.c1 && a.c2 <= b.c2;
  let kept: Rect[] = [];
  for (const entry of value) {
    const rect = typeof entry === 'string' ? parseRange(entry) : undefined;
    if (!rect || kept.some((other) => inside(rect, other))) continue;
    kept = [...kept.filter((other) => !inside(other, rect)), rect].slice(0, MAX_LOCKS);
  }
  return kept.length ? kept.sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1 || a.r2 - b.r2 || a.c2 - b.c2).map(rectAddr) : undefined;
}

// The same blocks with these cells free: what's left of each around them.
export const locksWithout = (tab: Tab, free: Rect): string[] | undefined => cleanLocks(without(lockRects(tab), free).map(rectAddr));
// For a copy, which has nobody to protect them from yet.
export const withoutLocks = (workbook: Workbook): Workbook => ({ ...workbook, tabs: workbook.tabs.map(({ locked: _locked, locks: _locks, ...tab }) => tab) });

// --- Charts ---
export const MAX_CHARTS = 50;
// Its default colors are one each for this many.
export const MAX_SERIES = 8;
export const CHART_MIN = { w: 160, h: 120 };
export const CHART_MAX = { w: 2000, h: 1500 };
export const MAX_CHART_TITLE = 200;
const chartNumbers = { row: [0, MAX_ROWS - 1], col: [0, MAX_COLS - 1], x: [0, MAX_COL_WIDTH], y: [0, 500], w: [CHART_MIN.w, CHART_MAX.w], h: [CHART_MIN.h, CHART_MAX.h] } as const;
const chartFlags = ['heads', 'names', 'byRow', 'noKey', 'values', 'stacked', 'smooth'] as const;
// In order of when they were made, so it's also the order they're drawn in.
export const newChartId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const chartRect = (chart: Chart): Rect | undefined => parseRange(chart.cells);
export const chartsOf = (tab: Tab): Array<[string, Chart]> => Object.entries(tab.charts ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));

// The valid parts of one, or of a change to one.
export function cleanChartParts(value: unknown): Partial<Chart> {
  if (!value || typeof value !== 'object') return {};
  const raw = value as Record<string, unknown>;
  const chart: Partial<Chart> = {};
  if ((CHART_KINDS as readonly unknown[]).includes(raw.kind)) chart.kind = raw.kind as ChartKind;
  const rect = typeof raw.cells === 'string' ? parseRange(raw.cells) : undefined;
  if (typeof raw.tab === 'string' && raw.tab && raw.tab.length <= 32 && (rect || raw.cells === '')) { chart.tab = raw.tab; chart.cells = rect ? rectAddr(rect) : ''; }
  for (const [field, [low, high]] of Object.entries(chartNumbers)) {
    const number = int(raw[field], low, high);
    if (number !== undefined) chart[field as keyof typeof chartNumbers] = number;
  }
  if (typeof raw.title === 'string' && raw.title.trim()) chart.title = raw.title.trim().slice(0, MAX_CHART_TITLE);
  for (const flag of chartFlags) if (raw[flag] === true) chart[flag] = true;
  if (Array.isArray(raw.colors)) {
    const colors = raw.colors.slice(0, MAX_SERIES).map((color) => (typeof color === 'string' && COLOR.test(color) ? color.toLowerCase() : ''));
    while (colors.length && !colors[colors.length - 1]) colors.pop();
    if (colors.length) chart.colors = colors;
  }
  return chart;
}
export function cleanChart(value: unknown): Chart | undefined {
  const chart = cleanChartParts(value);
  return chart.kind && chart.tab && chart.cells !== undefined && Object.keys(chartNumbers).every((field) => field in chart) ? chart as Chart : undefined;
}
// Not a name every object has, which would look like a chart that's there.
export const isChartId = (id: string) => /^[a-z0-9]{1,32}$/.test(id) && !(id in {});
function cleanCharts(value: unknown): Record<string, Chart> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const kept = Object.entries(value).flatMap(([id, raw]) => { const chart = isChartId(id) ? cleanChart(raw) : undefined; return chart ? [[id, chart] as const] : []; });
  return kept.length ? Object.fromEntries(kept.slice(0, MAX_CHARTS)) : undefined;
}

// Read from storage or from someone else. The columns are in order, so the same
// filter is always written the same way.
export function cleanFilter(value: unknown): Filter | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const rect = typeof raw.cells === 'string' ? parseRange(raw.cells) : undefined;
  if (!rect) return undefined;
  const texts = (list: unknown) => (Array.isArray(list) ? [...new Set(list.filter((text): text is string => typeof text === 'string'))].slice(0, MAX_FILTER_VALUES) : undefined);
  const cols: Record<string, ColumnFilter> = {};
  const given = raw.cols && typeof raw.cols === 'object' ? raw.cols as Record<string, unknown> : {};
  for (let col = rect.c1; col <= rect.c2; col += 1) {
    const name = colName(col);
    const one = Object.hasOwn(given, name) ? given[name] as Record<string, unknown> | null : undefined;
    if (!one || typeof one !== 'object') continue;
    const [hide, show] = [texts(one.hide), texts(one.show)];
    const op = FILTER_OPS.find((known) => known === one.op);
    const text = (part: unknown) => (typeof part === 'string' ? part.slice(0, 500) : '');
    const next: ColumnFilter = {
      ...(hide?.length ? { hide } : {}), ...(show ? { show } : {}),
      ...(op ? { op, ...(op === 'empty' || op === 'filled' ? {} : { a: text(one.a) }), ...(op === 'between' ? { b: text(one.b) } : {}) } : {}),
    };
    if (Object.keys(next).length) cols[name] = next;
  }
  return { cells: rectAddr(rect), ...(Object.keys(cols).length ? { cols } : {}) };
}

export const rulesOf = (tab: Tab): Array<[string, Rule]> => Object.entries(tab.rules ?? {}).sort(([a, x], [b, y]) => (x.t === 'color' && y.t === 'color' ? x.n - y.n : 0) || (a < b ? -1 : 1));
// Read from storage or from someone else.
export function cleanRule(value: unknown): Rule | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const cells = (Array.isArray(raw.cells) ? raw.cells.slice(0, 50) : []).flatMap((text) => { const rect = typeof text === 'string' ? parseRange(text) : undefined; return rect ? [rectAddr(rect)] : []; });
  if (!cells.length) return undefined;
  const text = (part: unknown) => (typeof part === 'string' ? part.slice(0, 500) : '');
  if (raw.t === 'list') {
    const from = raw.from as { tab?: unknown; cells?: unknown } | undefined;
    const rect = typeof from?.cells === 'string' ? parseRange(from.cells) : undefined;
    const only = raw.only === true ? { only: true } : {};
    if (from && typeof from.tab === 'string' && from.tab.length <= 32 && (rect || from.cells === '')) return { t: 'list', cells, from: { tab: from.tab, cells: rect ? rectAddr(rect) : '' }, ...only };
    const items = Array.isArray(raw.items) ? [...new Set(raw.items.flatMap((item) => (typeof item === 'string' && item.trim() ? [item.trim().slice(0, 200)] : [])))].slice(0, MAX_LIST) : [];
    return items.length ? { t: 'list', cells, items, ...only } : undefined;
  }
  if (raw.t !== 'color') return undefined;
  const op = [...FILTER_OPS, ...COLOR_OPS].find((one) => one === raw.op);
  const n = int(raw.n, 0, 1_000_000) ?? 0;
  if (!op) return undefined;
  if (op === 'scale') {
    const colors = (Array.isArray(raw.colors) ? raw.colors : []).filter((color): color is string => typeof color === 'string' && COLOR.test(color)).map((color) => color.toLowerCase()).slice(0, 3);
    return colors.length > 1 ? { t: 'color', n, cells, op, colors } : undefined;
  }
  const { b, i, u, s, color, fill } = cleanStyle(raw.look) ?? {};
  const look = Object.fromEntries(Object.entries({ b, i, u, s, color, fill }).filter(([, part]) => part !== undefined));
  const bare = op === 'empty' || op === 'filled' || op === 'dup' || op === 'once';
  if (!Object.keys(look).length || (op === 'formula' && !text(raw.a).startsWith('='))) return undefined;
  const on = op !== 'formula' && typeof raw.on === 'string' && /^[A-Z]{1,3}$/.test(raw.on) && colIndex(raw.on) < MAX_COLS ? raw.on : undefined;
  return { t: 'color', n, cells, op, ...(bare ? {} : { a: text(raw.a) }), ...(op === 'between' ? { b: text(raw.b) } : {}), ...(on ? { on } : {}), look };
}
function cleanRules(value: unknown): Record<string, Rule> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const kept = Object.entries(value).flatMap(([id, raw]) => { const rule = isChartId(id) ? cleanRule(raw) : undefined; return rule ? [[id, rule] as const] : []; });
  return kept.length ? Object.fromEntries(kept.slice(0, MAX_RULES)) : undefined;
}
// Some ranges without the cells of another.
export const without = (rects: Rect[], free: Rect): Rect[] => rects.flatMap((r) => (!rectsOverlap(r, free) ? [r] : [
  { ...r, r2: free.r1 - 1 }, { ...r, r1: free.r2 + 1 },
  { ...r, r1: Math.max(r.r1, free.r1), r2: Math.min(r.r2, free.r2), c2: free.c1 - 1 }, { ...r, r1: Math.max(r.r1, free.r1), r2: Math.min(r.r2, free.r2), c1: free.c2 + 1 },
].filter((part) => part.r1 <= part.r2 && part.c1 <= part.c2)));

// The merge a cell belongs to, if any.
export function mergeAt(tab: Tab, row: number, col: number): Rect | undefined {
  if (!tab.merges?.length) return undefined;
  return mergeRects(tab).find((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2);
}

// Merges read from storage or a file: valid ranges inside the sheet, none
// overlapping another (the first one wins), in a stable order.
export function cleanMerges(value: unknown, maxRow = MAX_ROWS - 1, maxCol = MAX_COLS - 1): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const kept: Rect[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const rect = parseRect(entry);
    if (!rect || rect.r2 > maxRow || rect.c2 > maxCol) continue;
    if (kept.some((other) => rectsOverlap(other, rect))) continue;
    kept.push(rect);
    if (kept.length >= MAX_MERGES) break;
  }
  if (!kept.length) return undefined;
  return kept.sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1).map(rectAddr);
}

// Empties the cells a merge hides: only its top-left cell can hold anything.
export function clearHiddenCells(tab: Tab) {
  const merges = mergeRects(tab);
  if (!merges.length) return;
  // Whichever is fewer: the cells in the merges, or those with anything in them.
  const keys = Object.keys(tab.cells);
  if (merges.reduce((sum, m) => sum + (m.r2 - m.r1 + 1) * (m.c2 - m.c1 + 1), 0) < keys.length) {
    for (const m of merges) for (let r = m.r1; r <= m.r2; r += 1) for (let c = m.c1; c <= m.c2; c += 1) if (r !== m.r1 || c !== m.c1) delete tab.cells[addr(r, c)];
    return;
  }
  for (const key of keys) {
    const at = parseAddr(key);
    if (!at) continue;
    if (merges.some((m) => at.row >= m.r1 && at.row <= m.r2 && at.col >= m.c1 && at.col <= m.c2 && (at.row !== m.r1 || at.col !== m.c1))) delete tab.cells[key];
  }
}

// A cell's style with its tab's default font and size filled in.
export function styleIn(tab: Tab, style: CellStyle | undefined): CellStyle {
  const full: CellStyle = { ...style };
  const font = style?.font ?? tab.font;
  const size = style?.size ?? tab.size;
  if (font) full.font = font;
  if (size) full.size = size;
  return full;
}

// --- Row heights ---
// Rows aren't resized by hand: each is as tall as its largest text needs.

// The height of a row whose largest text is this size, in pixels.
export function heightForSize(size: number | undefined): number {
  return size && size > DEFAULT_FONT_SIZE ? Math.max(ROW_HEIGHT, Math.ceil(size * (4 / 3) * 1.25) + 2) : ROW_HEIGHT;
}

export type RowLayout = {
  height: (row: number) => number;
  // Pixels from the top of the first row to the top of this one.
  top: (row: number) => number;
  // The row a distance down from the top falls in.
  at: (y: number) => number;
};

// `hidden`: rows a filter leaves out, which take no room.
// `needs`: how tall cells with several lines have to be (lines.ts).
export function rowLayout(tab: Tab, hidden?: ReadonlySet<number>, needs?: ReadonlyMap<string, number>): RowLayout {
  const merges = mergeRects(tab);
  const heights = new Map<number, number>();
  const height = (row: number) => heights.get(row) ?? ROW_HEIGHT;
  const spanning: Array<{ rect: Rect; need: number }> = [];
  for (const key in tab.cells) {
    const need = needs?.get(key) ?? heightForSize(tab.cells[key].s?.size ?? tab.size);
    if (need === ROW_HEIGHT) continue;
    const at = parseAddr(key);
    if (!at) continue;
    const merge = merges.find((m) => m.r1 === at.row && m.c1 === at.col);
    if (merge && merge.r2 > merge.r1) spanning.push({ rect: merge, need });
    else if (need > height(at.row)) heights.set(at.row, need);
  }
  // Text merged over several rows only grows the first if together they're too short.
  for (const { rect, need } of spanning) {
    let have = 0;
    for (let r = rect.r1; r <= rect.r2 && have < need; r += 1) have += height(r);
    if (have < need) heights.set(rect.r1, height(rect.r1) + need - have);
  }
  if (hidden) for (const row of hidden) heights.set(row, 0);
  const tall = [...heights.keys()].sort((a, b) => a - b);
  // extra[i]: how much taller than usual the first i tall rows are together.
  const extra = [0];
  for (const row of tall) extra.push(extra[extra.length - 1] + height(row) - ROW_HEIGHT);
  const top = (row: number) => {
    let low = 0;
    let high = tall.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (tall[mid] < row) low = mid + 1; else high = mid;
    }
    return row * ROW_HEIGHT + extra[low];
  };
  const at = (y: number) => {
    let low = 0;
    let high = MAX_ROWS - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (top(mid) <= y) low = mid; else high = mid - 1;
    }
    return low;
  };
  return { height, top, at };
}

// --- Construction and validation ---
export const newTabId = () => Math.random().toString(36).slice(2, 10);

export function emptyTab(name = 'Sheet1'): Tab {
  return { id: newTabId(), name, cells: {} };
}

export function emptyWorkbook(): Workbook {
  return { tabs: [emptyTab()] };
}

export function nextTabName(workbook: Workbook, base = 'Sheet'): string {
  const names = new Set(workbook.tabs.map((tab) => tab.name.toLowerCase()));
  for (let n = workbook.tabs.length + 1; ; n += 1) {
    const name = `${base}${n}`;
    if (!names.has(name.toLowerCase())) return name;
  }
}

// A currency's sign or short name. Dollars are what it is without one.
export const cleanCurrency = (value: unknown): string | undefined => (typeof value === 'string' && value !== '$' && /^[\p{Sc}\p{L}.]{1,5}$/u.test(value) ? value : undefined);
// How many decimals an amount has when nothing says.
export const currencyPlaces = (cur: string | undefined) => (cur === '¥' ? 0 : 2);

const COLOR = /^#[0-9a-fA-F]{6}$/;
const BORDER = new RegExp(`^(${BORDER_KINDS.join('|')})( #[0-9a-fA-F]{6})?$`);
const int = (value: unknown, min: number, max: number) =>
  (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined);

// The icon in a cell. It goes with the cell's look, so it's copied, sorted and
// undone with the cell, and changing its text leaves it there.
export function cellIcon(style: CellStyle | undefined): IconAttrs | undefined {
  if (typeof style?.icon !== 'string') return undefined;
  const slash = style.icon.indexOf('/');
  return iconFrom({ style: style.icon.slice(0, slash), name: style.icon.slice(slash + 1), color: style.iconColor });
}
export const withoutIcon = ({ icon: _icon, iconColor: _color, ...style }: CellStyle): CellStyle => style;

export function cleanStyle(value: unknown): CellStyle | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const style: CellStyle = {};
  if (raw.b === true) style.b = true;
  if (raw.i === true) style.i = true;
  if (raw.u === true) style.u = true;
  if (raw.s === true) style.s = true;
  if (typeof raw.color === 'string' && COLOR.test(raw.color)) style.color = raw.color.toLowerCase();
  if (typeof raw.fill === 'string' && COLOR.test(raw.fill)) style.fill = raw.fill.toLowerCase();
  if (raw.align === 'left' || raw.align === 'center' || raw.align === 'right') style.align = raw.align;
  if (raw.va === 'top' || raw.va === 'middle') style.va = raw.va;
  if (raw.wrap === true) style.wrap = true;
  for (const side of ['bt', 'br', 'bb', 'bl'] as const) { const line = raw[side]; if (typeof line === 'string' && BORDER.test(line)) style[side] = line.toLowerCase(); }
  if (typeof raw.fmt === 'string' && (NUMBER_FORMATS as string[]).includes(raw.fmt) && raw.fmt !== 'auto') style.fmt = raw.fmt as NumberFormat;
  const dp = int(raw.dp, 0, 10);
  if (dp !== undefined) style.dp = dp;
  if (typeof raw.date === 'string' && Object.hasOwn(DATE_LOOKS, raw.date)) style.date = raw.date as DateLook;
  const cur = cleanCurrency(raw.cur);
  if (cur) style.cur = cur;
  const font = cleanFont(raw.font);
  if (font) style.font = font;
  const size = cleanFontSize(raw.size);
  if (size !== undefined) style.size = size;
  const icon = cellIcon(raw as CellStyle);
  if (icon) style.icon = `${icon.style}/${icon.name}`;
  if (typeof raw.iconColor === 'string' && COLOR.test(raw.iconColor)) style.iconColor = raw.iconColor.toLowerCase();
  return Object.keys(style).length ? style : undefined;
}

// Reads a stored workbook defensively: anything malformed is dropped.
function cleanKeys(value: unknown, limit: number): Record<string, string> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const entries = Object.entries(value).filter(([at, key]) => /^\d+$/.test(at) && Number(at) < limit && typeof key === 'string' && key.length <= 80);
  return entries.length ? Object.fromEntries(entries) as Record<string, string> : undefined;
}

// Throws for one that's packed and can't be read (shared/packedSheet.ts).
export function workbookFrom(value: unknown): Workbook {
  const stored = unpackedWorkbook(value);
  const raw = stored && typeof stored === 'object' ? stored as { tabs?: unknown } : {};
  const tabs: Tab[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const entry of Array.isArray(raw.tabs) ? raw.tabs : []) {
    if (!entry || typeof entry !== 'object') continue;
    const t = entry as Record<string, unknown>;
    let id = typeof t.id === 'string' && t.id ? t.id.slice(0, 32) : newTabId();
    while (ids.has(id)) id = newTabId();
    let name = typeof t.name === 'string' && t.name.trim() ? cleanTabName(t.name) : `Sheet${tabs.length + 1}`;
    while (names.has(name.toLowerCase())) name = `${name} (${tabs.length + 1})`;
    ids.add(id);
    names.add(name.toLowerCase());
    const cells: Record<string, Cell> = {};
    if (t.cells && typeof t.cells === 'object') {
      for (const [key, cellValue] of Object.entries(t.cells as Record<string, unknown>)) {
        const at = parseAddr(key);
        if (!at || !cellValue || typeof cellValue !== 'object') continue;
        const c = cellValue as Record<string, unknown>;
        const v = typeof c.v === 'string' ? c.v : '';
        const s = cleanStyle(c.s);
        if (!v && !s) continue;
        cells[addr(at.row, at.col)] = s ? { v, s } : { v };
      }
    }
    const tab: Tab = { id, name, cells };
    if (t.cols && typeof t.cols === 'object') {
      const cols: Record<string, number> = {};
      for (const [key, width] of Object.entries(t.cols as Record<string, unknown>)) {
        const w = int(width, MIN_COL_WIDTH, MAX_COL_WIDTH);
        if (/^[A-Z]{1,3}$/.test(key) && colIndex(key) < MAX_COLS && w !== undefined) cols[key] = w;
      }
      if (Object.keys(cols).length) tab.cols = cols;
    }
    const rowKeys = cleanKeys(t.rowKeys, MAX_ROWS);
    const colKeys = cleanKeys(t.colKeys, MAX_COLS);
    if (rowKeys) tab.rowKeys = rowKeys;
    if (colKeys) tab.colKeys = colKeys;
    const font = cleanFont(t.font);
    const size = cleanFontSize(t.size);
    if (font) tab.font = font;
    if (size) tab.size = size;
    const frozenRows = int(t.frozenRows, 1, 20);
    const frozenCols = int(t.frozenCols, 1, 10);
    if (frozenRows) tab.frozenRows = frozenRows;
    if (frozenCols) tab.frozenCols = frozenCols;
    const merges = cleanMerges(t.merges);
    if (merges) { tab.merges = merges; clearHiddenCells(tab); }
    if (t.locked === true) tab.locked = true;
    const locks = cleanLocks(t.locks);
    if (locks) tab.locks = locks;
    const charts = cleanCharts(t.charts);
    if (charts) tab.charts = charts;
    const filter = cleanFilter(t.filter);
    if (filter) tab.filter = filter;
    const rules = cleanRules(t.rules);
    if (rules) tab.rules = rules;
    tabs.push(tab);
  }
  return tabs.length ? { tabs } : emptyWorkbook();
}

export function cleanTabName(name: string): string {
  // Characters that would break a reference like 'Name'!A1, and Excel's own limit of 31.
  return name.replace(/[\\/?*[\]:']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
}

// The furthest row and column with anything in them (-1 when empty).
export function usedExtent(tab: Tab): { rows: number; cols: number } {
  let rows = -1;
  let cols = -1;
  for (const key in tab.cells) {
    const at = parseAddr(key);
    if (!at) continue;
    if (at.row > rows) rows = at.row;
    if (at.col > cols) cols = at.col;
  }
  return { rows, cols };
}

export const colWidth = (tab: Tab, col: number) => tab.cols?.[colName(col)] ?? DEFAULT_COL_WIDTH;

export const cloneWorkbook = (workbook: Workbook): Workbook => JSON.parse(JSON.stringify(workbook)) as Workbook;
