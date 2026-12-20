// The spreadsheet data model, as stored in a cc.coffeencode.docs.sheet
// record's `workbook`. Cells are kept sparse, keyed by their A1 address, and
// every value is the text the person typed (a number, some text or a formula
// starting with "="), so records never hold floats (the atproto data model
// allows integers only).

export const MAX_ROWS = 10_000;
export const MAX_COLS = 200;
export const DEFAULT_COL_WIDTH = 100;
export const MIN_COL_WIDTH = 24;
export const MAX_COL_WIDTH = 1000;
export const ROW_HEIGHT = 24;

export type NumberFormat = 'auto' | 'number' | 'currency' | 'percent' | 'date' | 'datetime' | 'text';
export const NUMBER_FORMATS: NumberFormat[] = ['auto', 'number', 'currency', 'percent', 'date', 'datetime', 'text'];
export type Align = 'left' | 'center' | 'right';

export type CellStyle = {
  b?: boolean; // bold
  i?: boolean; // italic
  u?: boolean; // underline
  s?: boolean; // strikethrough
  color?: string; // text color, #rrggbb
  fill?: string; // background color, #rrggbb
  align?: Align;
  fmt?: NumberFormat;
  dp?: number; // decimal places (0–10), for numbers
};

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

export function parseAddr(text: string): { row: number; col: number } | undefined {
  const match = /^([A-Za-z]{1,3})(\d{1,6})$/.exec(text);
  if (!match) return undefined;
  const row = Number(match[2]) - 1;
  const col = colIndex(match[1]);
  if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return undefined;
  return { row, col };
}

// A rectangle of cells, both corners included, with r1 <= r2 and c1 <= c2.
export type Rect = { r1: number; c1: number; r2: number; c2: number };

export const MAX_MERGES = 2000;

export function rectAddr(rect: Rect): string {
  return `${addr(rect.r1, rect.c1)}:${addr(rect.r2, rect.c2)}`;
}

// "B2:D3" as a rectangle, or undefined if it isn't a range of two or more cells.
export function parseRect(text: string): Rect | undefined {
  const parts = text.split(':');
  if (parts.length !== 2) return undefined;
  const a = parseAddr(parts[0]);
  const b = parseAddr(parts[1]);
  if (!a || !b) return undefined;
  const rect = { r1: Math.min(a.row, b.row), r2: Math.max(a.row, b.row), c1: Math.min(a.col, b.col), c2: Math.max(a.col, b.col) };
  return rect.r1 === rect.r2 && rect.c1 === rect.c2 ? undefined : rect;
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
  for (const key of Object.keys(tab.cells)) {
    const at = parseAddr(key);
    if (!at) continue;
    if (merges.some((m) => at.row >= m.r1 && at.row <= m.r2 && at.col >= m.c1 && at.col <= m.c2 && (at.row !== m.r1 || at.col !== m.c1))) delete tab.cells[key];
  }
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

const COLOR = /^#[0-9a-fA-F]{6}$/;
const int = (value: unknown, min: number, max: number) =>
  (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined);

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
  if (typeof raw.fmt === 'string' && (NUMBER_FORMATS as string[]).includes(raw.fmt) && raw.fmt !== 'auto') style.fmt = raw.fmt as NumberFormat;
  const dp = int(raw.dp, 0, 10);
  if (dp !== undefined) style.dp = dp;
  return Object.keys(style).length ? style : undefined;
}

// Reads a stored workbook defensively: anything malformed is dropped.
export function workbookFrom(value: unknown): Workbook {
  const raw = value && typeof value === 'object' ? value as { tabs?: unknown } : {};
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
    const frozenRows = int(t.frozenRows, 1, 20);
    const frozenCols = int(t.frozenCols, 1, 10);
    if (frozenRows) tab.frozenRows = frozenRows;
    if (frozenCols) tab.frozenCols = frozenCols;
    const merges = cleanMerges(t.merges);
    if (merges) { tab.merges = merges; clearHiddenCells(tab); }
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
  for (const key of Object.keys(tab.cells)) {
    const at = parseAddr(key);
    if (!at) continue;
    if (at.row > rows) rows = at.row;
    if (at.col > cols) cols = at.col;
  }
  return { rows, cols };
}

export const colWidth = (tab: Tab, col: number) => tab.cols?.[colName(col)] ?? DEFAULT_COL_WIDTH;

export const cloneWorkbook = (workbook: Workbook): Workbook => JSON.parse(JSON.stringify(workbook)) as Workbook;

export const sameStyle = (a?: CellStyle, b?: CellStyle) => JSON.stringify(a || {}) === JSON.stringify(b || {});
