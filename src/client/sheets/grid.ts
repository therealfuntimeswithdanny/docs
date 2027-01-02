import { fontStack } from '../../shared/fonts.ts';
import type { IconAttrs } from '../../shared/icons.ts';
import { readableOn } from '../charts/draw.ts';
import { iconHtml, iconReady, readyIcon } from '../icons/kit.ts';
import { lineCss, linesAround, lineWidth, type Side, stylesOf } from './borders.ts';
import type { Engine } from './engine.ts';
import { displayOf } from './format.ts';
import { rulesFor } from './rules.ts';
import { forgetHeights, heightsNeeded, isWrapped, linesCss } from './lines.ts';
import {
  addr, cellIcon, chartsOf, colName, colWidth, emptyTab, heightForSize, MAX_COLS, MAX_ROWS, mergeRects, parseRange, MIN_COL_WIDTH, MAX_COL_WIDTH, ROW_HEIGHT, rowLayout, styleIn, usedExtent,
  type CellStyle, type Rect, type RowLayout, type Tab,
} from './model.ts';
import { normalize, type Range } from './ops.ts';
import { onPage } from '../pageLife.ts';

export { fontStack };

// The cell grid: a table inside a scrolling box. Only the rows in view are
// drawn (rows have a fixed height), so a sheet can hold thousands of rows.
// Column and row headers and frozen rows and columns stay put with sticky
// positioning. The grid draws and selects; editing belongs to its owner.

export const HEADER_HEIGHT = 24;
export const ROW_HEADER_WIDTH = 46;
const BUFFER_ROWS = 12;

export type Point = { row: number; col: number };
export type GridModel = {
  tab: () => Tab;
  tabIndex: () => number;
  engine: () => Engine;
  showFormulas?: () => boolean;
};
export type GridOptions = {
  readOnly?: boolean;
  onSelectionChange?: () => void;
  // Double-click (or a tap on the active cell) asks to edit.
  onActivate?: () => void;
  onResizeColumn?: (col: number, width: number) => void;
  onContextMenu?: (event: MouseEvent, at: Point) => void;
  // While a formula is being edited, a click on a cell inserts a reference
  // instead of selecting: the owner says whether to take the pointer.
  capturePointer?: (at: Point, phase: 'down' | 'move' | 'up', event: MouseEvent) => boolean;
  // Extra classes for a cell, such as find matches.
  cellClass?: (row: number, col: number) => string;
  // How others being there shows on a cell, or on all those merged into it.
  cellMark?: (r1: number, c1: number, r2: number, c2: number, active: boolean) => CellMark | undefined;
  onRender?: () => void;
  // The button on the heading of a column in a filter was used.
  onFilter?: (col: number, at: DOMRect) => void;
  // The arrow in a cell with a list to pick from was.
  onPick?: (at: Point) => void;
};
export type CellMark = { css: string; className: string; title: string };

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// height is how tall the cell is drawn, which its line of text mustn't exceed.
export function styleCss(style: CellStyle | undefined, align: string, height = Infinity): string {
  const parts: string[] = [];
  if (style?.font) parts.push(`font-family:${fontStack(style.font)}`);
  if (style?.size) parts.push(`font-size:${style.size}pt`, `line-height:${Math.min(heightForSize(style.size), height) - 1}px`);
  if (style?.b) parts.push('font-weight:700');
  if (style?.i) parts.push('font-style:italic');
  const lines = [style?.u ? 'underline' : '', style?.s ? 'line-through' : ''].filter(Boolean);
  if (lines.length) parts.push(`text-decoration:${lines.join(' ')}`);
  if (style?.color) parts.push(`color:${style.color}`);
  if (style?.fill) parts.push(`background-color:${style.fill}`);
  if (align !== 'left') parts.push(`text-align:${align}`);
  return parts.join(';');
}

export class Grid {
  readonly container: HTMLElement;
  private readonly model: GridModel;
  private readonly options: GridOptions;
  private readonly table: HTMLTableElement;
  anchor: Point = { row: 0, col: 0 };
  focus: Point = { row: 0, col: 0 };
  rowCount = 100;
  colCount = 26;
  private window = { start: 0, end: -1 };
  private frame = 0;
  // Asked for the icons' outlines, which only a sheet with icons needs.
  private askedForIcons = new Set<string>();
  private iconsCame: number | undefined;
  // Row heights of the tab, as of the last render.
  private rows: RowLayout = rowLayout(emptyTab());
  // The tab it was read from.
  private drawn: Tab | undefined;
  private dragging = false;
  private lastPointer = 'mouse';

  constructor(container: HTMLElement, model: GridModel, options: GridOptions = {}) {
    this.container = container;
    this.model = model;
    this.options = options;
    container.classList.add('sheet-scroll');
    if (!container.hasAttribute('tabindex')) container.tabIndex = 0;
    container.setAttribute('role', 'grid');
    this.table = document.createElement('table');
    this.table.className = 'sheet-grid';
    container.replaceChildren(this.table);
    container.addEventListener('scroll', () => this.queueRender(), { passive: true });
    onPage(window, 'resize', () => this.queueRender());
    // A font that has come takes another amount of room.
    document.fonts?.addEventListener('loadingdone', () => { forgetHeights(); if (container.isConnected && Object.values(this.model.tab()?.cells ?? {}).some(isWrapped)) this.render(); });
    this.table.addEventListener('pointerdown', (event) => { this.lastPointer = event.pointerType; });
    this.table.addEventListener('mousedown', (event) => this.onMouseDown(event));
    this.table.addEventListener('contextmenu', (event) => {
      const at = this.pointAt(event.target as HTMLElement);
      if (!at || !options.onContextMenu) return;
      event.preventDefault();
      if (!this.inSelection(at)) this.select(at);
      options.onContextMenu(event, at);
    });
  }

  // --- Merged cells ---
  private mergeCache: { src: string[] | undefined; rects: Rect[] } = { src: undefined, rects: [] };
  // The tab's merges as rectangles (read again only when they change).
  merges(): Rect[] {
    const tab = this.model.tab();
    if (tab.merges !== this.mergeCache.src) this.mergeCache = { src: tab.merges, rects: mergeRects(tab) };
    return this.mergeCache.rects;
  }
  mergeAt(p: Point): Rect | undefined {
    return this.merges().find((m) => p.row >= m.r1 && p.row <= m.r2 && p.col >= m.c1 && p.col <= m.c2);
  }
  // Where one step from a cell lands. From inside a merge it starts at the
  // merge's far edge, so the step leaves it instead of landing on a hidden cell.
  step(p: Point, dRow: number, dCol: number): Point {
    const m = this.mergeAt(p);
    const row = m ? (dRow > 0 ? m.r2 : dRow < 0 ? m.r1 : p.row) : p.row;
    const col = m ? (dCol > 0 ? m.c2 : dCol < 0 ? m.c1 : p.col) : p.col;
    return { row: dRow ? this.nextRow(row, dRow) : row, col: col + dCol };
  }

  // --- Rows a filter hides ---
  hidden(): ReadonlySet<number> { return this.model.engine().hidden(this.model.tabIndex()); }
  // The next one that shows, or where it was if there's none that way.
  private nextRow(row: number, by: number): number {
    const hidden = this.hidden();
    let next = row + by;
    while (hidden.has(next)) next += Math.sign(by);
    return next < 0 ? row : next;
  }
  // Somewhere that shows: that row, one below it, or one above.
  private seen(p: Point): Point {
    const hidden = this.hidden();
    if (!hidden.has(p.row)) return p;
    let row = p.row;
    while (hidden.has(row)) row += 1;
    if (row >= MAX_ROWS) { row = p.row; while (row > 0 && hidden.has(row)) row -= 1; }
    return { ...p, row };
  }

  // --- Selection ---
  // The selected cells, widened to take in every merge they touch.
  range(): Range {
    let r = normalize({ r1: this.anchor.row, c1: this.anchor.col, r2: this.focus.row, c2: this.focus.col });
    const merges = this.merges();
    for (let changed = merges.length > 0; changed;) {
      changed = false;
      for (const m of merges) {
        if (m.r1 > r.r2 || m.r2 < r.r1 || m.c1 > r.c2 || m.c2 < r.c1) continue;
        if (m.r1 < r.r1 || m.r2 > r.r2 || m.c1 < r.c1 || m.c2 > r.c2) {
          r = { r1: Math.min(r.r1, m.r1), r2: Math.max(r.r2, m.r2), c1: Math.min(r.c1, m.c1), c2: Math.max(r.c2, m.c2) };
          changed = true;
        }
      }
    }
    return r;
  }
  get active(): Point { return this.anchor; }
  inSelection(p: Point) {
    const r = this.range();
    return p.row >= r.r1 && p.row <= r.r2 && p.col >= r.c1 && p.col <= r.c2;
  }
  private clamp(p: Point): Point {
    return { row: Math.max(0, Math.min(MAX_ROWS - 1, p.row)), col: Math.max(0, Math.min(MAX_COLS - 1, p.col)) };
  }
  select(anchor: Point, focus: Point = anchor, scroll = true) {
    // A merge is selected by its top-left cell, the one that holds its contents.
    const start = this.seen(this.clamp(anchor));
    const merge = this.mergeAt(start);
    this.anchor = merge ? { row: merge.r1, col: merge.c1 } : start;
    this.focus = focus.row === anchor.row ? { ...this.clamp(focus), row: start.row } : this.clamp(focus);
    this.grow(this.focus);
    this.render(true);
    if (scroll) this.scrollTo(this.focus);
    this.options.onSelectionChange?.();
  }
  selectRange(range: Range, scroll = true) {
    this.select({ row: range.r1, col: range.c1 }, { row: range.r2, col: range.c2 }, scroll);
  }

  // Arrow keys and friends. Returns whether the key was used.
  handleNavKey(event: KeyboardEvent): boolean {
    const mod = event.ctrlKey || event.metaKey;
    const extend = event.shiftKey;
    const from = extend ? this.focus : this.anchor;
    const go = (p: Point) => { if (extend) this.select(this.anchor, p); else this.select(p); };
    const step: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (event.key in step) {
      const [dr, dc] = step[event.key];
      go(mod ? this.edge(from, dr, dc) : this.step(from, dr, dc));
      return true;
    }
    if (event.key === 'PageDown' || event.key === 'PageUp') {
      // A screenful, less a couple of rows of overlap; always at least one row.
      const down = event.key === 'PageDown' ? 1 : -1;
      const page = Math.max(ROW_HEIGHT, this.container.clientHeight - 2 * ROW_HEIGHT);
      const row = this.rows.at(this.rows.top(from.row) + down * page);
      go({ row: row === from.row ? from.row + down : row, col: from.col });
      return true;
    }
    if (event.key === 'Home') { go(mod ? { row: 0, col: 0 } : { row: from.row, col: 0 }); return true; }
    if (event.key === 'End') {
      const used = usedExtent(this.model.tab());
      go(mod ? { row: Math.max(0, used.rows), col: Math.max(0, used.cols) } : { row: from.row, col: Math.max(0, used.cols) });
      return true;
    }
    return false;
  }

  // Ctrl+arrow: to the edge of the block of filled cells, or the next filled cell.
  private edge(from: Point, dr: number, dc: number): Point {
    const cells = this.model.tab().cells;
    const filled = (p: Point) => Boolean(cells[addr(p.row, p.col)]?.v);
    const inBounds = (p: Point) => p.row >= 0 && p.col >= 0 && p.row < MAX_ROWS && p.col < MAX_COLS;
    const used = usedExtent(this.model.tab());
    const limit = { row: dr > 0 ? Math.max(used.rows, from.row) : 0, col: dc > 0 ? Math.max(used.cols, from.col) : 0 };
    let p = from;
    const hidden = this.hidden();
    const next = (q: Point) => { let row = q.row + dr; while (dr && hidden.has(row)) row += dr; return { row, col: q.col + dc }; };
    if (filled(p) && inBounds(next(p)) && filled(next(p))) {
      while (inBounds(next(p)) && filled(next(p))) p = next(p);
      return p;
    }
    p = next(p);
    while (inBounds(p) && !filled(p)) {
      if ((dr > 0 && p.row >= limit.row) || (dc > 0 && p.col >= limit.col) || (dr < 0 && p.row <= 0) || (dc < 0 && p.col <= 0)) break;
      p = next(p);
    }
    const at = this.clamp(p);
    return hidden.has(at.row) ? from : at;
  }

  // --- Layout ---
  private grow(p: Point) {
    if (p.row >= this.rowCount - 5) this.rowCount = Math.min(MAX_ROWS, p.row + 50);
    if (p.col >= this.colCount - 1) this.colCount = Math.min(MAX_COLS, p.col + 5);
  }
  private fit() {
    const used = usedExtent(this.model.tab());
    for (const [, chart] of chartsOf(this.model.tab())) { used.rows = Math.max(used.rows, chart.row); used.cols = Math.max(used.cols, chart.col); }
    this.rowCount = Math.min(MAX_ROWS, Math.max(this.rowCount, 100, used.rows + 50));
    this.colCount = Math.min(MAX_COLS, Math.max(this.colCount, 26, used.cols + 5));
  }
  // Called when the tab changes: start from the defaults again.
  resetSize() { this.rowCount = 100; this.colCount = 26; this.drawn = undefined; }

  colLeft(col: number) {
    let x = ROW_HEADER_WIDTH;
    const tab = this.model.tab();
    for (let c = 0; c < col; c += 1) x += colWidth(tab, c);
    return x;
  }

  // Where a cell's corner is over the cells, and which cell a spot there is in:
  // how whatever lies on top of them (charts.ts) finds its place.
  cornerOf(p: Point) { return { left: this.colLeft(p.col), top: HEADER_HEIGHT + this.rows.top(p.row) }; }
  cellAt(left: number, top: number): Point & { x: number; y: number } {
    const tab = this.model.tab();
    const row = this.rows.at(Math.max(0, top - HEADER_HEIGHT));
    let col = 0;
    let edge = ROW_HEADER_WIDTH;
    while (col < MAX_COLS - 1 && edge + colWidth(tab, col) <= left) { edge += colWidth(tab, col); col += 1; }
    return { row, col, x: Math.max(0, Math.min(MAX_COL_WIDTH, Math.round(left - edge))), y: Math.max(0, Math.min(ROW_HEIGHT * 20, Math.round(top - HEADER_HEIGHT - this.rows.top(row)))) };
  }

  scrollTo(p: Point) {
    const tab = this.model.tab();
    const fr = tab.frozenRows || 0;
    const fc = tab.frozenCols || 0;
    const box = this.container;
    if (p.row >= fr) {
      const top = HEADER_HEIGHT + this.rows.top(p.row);
      const bottom = top + this.rows.height(p.row);
      const frozen = this.rows.top(fr);
      if (top < box.scrollTop + HEADER_HEIGHT + frozen) box.scrollTop = top - HEADER_HEIGHT - frozen;
      else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
    }
    if (p.col >= fc) {
      const left = this.colLeft(p.col);
      const right = left + colWidth(tab, p.col);
      const frozenRight = this.colLeft(fc);
      if (left < box.scrollLeft + frozenRight) box.scrollLeft = left - frozenRight;
      else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth;
    }
    this.queueRender();
  }

  // Draws the rows that scrolled into view, if any did.
  private queueRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const { start, end } = this.visibleRows();
      if (start < this.window.start || end > this.window.end) this.render(true);
    });
  }

  private visibleRows() {
    const fr = this.model.tab().frozenRows || 0;
    const top = this.container.scrollTop;
    const first = this.rows.at(top + this.rows.top(fr));
    const last = this.rows.at(top + (this.container.clientHeight || 600)) + 1;
    return { start: Math.max(fr, first), end: Math.min(this.rowCount - 1, last) };
  }

  // The cell element for a point, if it's drawn.
  cellElement(p: Point): HTMLElement | null {
    return this.table.querySelector<HTMLElement>(`td[data-r="${p.row}"][data-c="${p.col}"]`);
  }

  // Where a cell is on screen, unless it's scrolled away or under what's frozen.
  // `edge`: where the cells begin, below the headings.
  visibleRect(p: Point): { left: number; top: number; bottom: number; edge: number } | undefined {
    const rect = this.cellElement(p)?.getBoundingClientRect();
    if (!rect) return undefined;
    const tab = this.model.tab();
    const box = this.container.getBoundingClientRect();
    const [fr, fc] = [tab.frozenRows || 0, tab.frozenCols || 0];
    const edge = box.top + HEADER_HEIGHT + (p.row >= fr ? this.rows.top(fr) : 0);
    const side = box.left + (p.col >= fc ? this.colLeft(fc) : ROW_HEADER_WIDTH);
    if (rect.top < edge - 1 || rect.left < side - 1 || rect.top > box.bottom || rect.left > box.right) return undefined;
    return { left: rect.left, top: rect.top, bottom: rect.bottom, edge };
  }

  // `moved`: only what's selected or in view has changed, so what takes reading
  // every cell is as it was.
  render(moved = false) {
    const tab = this.model.tab();
    const same = moved && tab === this.drawn;
    this.drawn = tab;
    if (!same) this.fit();
    const tabIndex = this.model.tabIndex();
    const engine = this.model.engine();
    const showFormulas = this.model.showFormulas?.() ?? false;
    const hidden = engine.hidden(tabIndex);
    const rows = this.rows = same ? this.rows : rowLayout(tab, hidden, showFormulas ? undefined : heightsNeeded(tab, (r, c) => { const result = engine.result(tabIndex, r, c); return typeof result.value === 'string' ? displayOf(result, tab.cells[addr(r, c)]?.s).text : undefined; }));
    const styleAt = stylesOf(tab);
    const rules = rulesFor(engine.book, tabIndex, engine);
    const nextShown = (r: number, by: number) => { let next = r + by; while (hidden.has(next)) next += by; return next; };
    const filter = tab.filter && parseRange(tab.filter.cells);
    // How many of some rows show, and the first that does.
    const showing = (a: number, b: number) => { let [first, count] = [-1, 0]; for (let r = a; r <= b; r += 1) if (!hidden.has(r)) { if (first < 0) first = r; count += 1; } return { first, count }; };
    const fr = Math.min(tab.frozenRows || 0, this.rowCount);
    const fc = Math.min(tab.frozenCols || 0, this.colCount);
    const { start, end } = this.visibleRows();
    const from = Math.max(fr, start - BUFFER_ROWS);
    const to = Math.min(this.rowCount - 1, end + BUFFER_ROWS);
    this.window = { start: from, end: to };
    const sel = this.range();
    const widths: number[] = [];
    for (let c = 0; c < this.colCount; c += 1) widths.push(colWidth(tab, c));
    const lefts: number[] = [];
    let x = ROW_HEADER_WIDTH;
    for (let c = 0; c < fc; c += 1) { lefts.push(x); x += widths[c]; }
    const totalWidth = ROW_HEADER_WIDTH + widths.reduce((a, b) => a + b, 0);
    const extra = this.options.cellClass;

    // Merged cells: the top-left cell is drawn once, spanning the rest, which
    // aren't drawn. Only the rows being drawn count, so a merge that starts
    // above them is drawn from the first row in view, and one that crosses the
    // frozen rows (a separate part of the table) is drawn in two pieces.
    type Span = { rows: number; until: number; cols: number; merge: Rect };
    const spans = new Map<string, Span>();
    const covered = new Set<string>();
    for (const m of this.merges()) {
      if (m.c1 >= this.colCount) continue;
      const lastCol = Math.min(m.c2, this.colCount - 1);
      const pieces: Array<[number, number]> = [];
      if (m.r1 < fr) pieces.push([m.r1, Math.min(m.r2, fr - 1)]);
      const first = Math.max(m.r1, from);
      const last = Math.min(m.r2, to);
      if (first <= last && last >= fr) pieces.push([Math.max(first, fr), last]);
      for (const [top, bottom] of pieces) {
        const { first: head, count } = showing(top, bottom);
        if (!count) continue;
        spans.set(`${head}:${m.c1}`, { rows: count, until: bottom, cols: lastCol - m.c1 + 1, merge: m });
        for (let r = head; r <= bottom; r += 1) for (let c = m.c1; c <= lastCol; c += 1) if (r !== head || c !== m.c1) covered.add(`${r}:${c}`);
      }
    }

    const cell = (row: number, col: number, top?: number) => {
      const span = spans.get(`${row}:${col}`);
      // A merge is its top-left cell, wherever the piece being drawn begins.
      const r = span ? span.merge.r1 : row;
      const c = span ? span.merge.c1 : col;
      const lastRow = span?.until ?? row;
      const lastCol = col + (span?.cols ?? 1) - 1;
      const key = addr(r, c);
      const height = rows.top(lastRow + 1) - rows.top(row);
      const stored = tab.cells[key];
      const inRange = r >= sel.r1 && r <= sel.r2 && c >= sel.c1 && c <= sel.c2;
      const classes = [];
      if (inRange) classes.push('is-sel');
      if (r === this.anchor.row && c === this.anchor.col) classes.push('is-active');
      if (span) classes.push('is-merged');
      if (col < fc) classes.push('is-frozen-col');
      if (lastCol === fc - 1) classes.push('is-frozen-edge-col');
      if (lastRow === fr - 1) classes.push('is-frozen-edge-row');
      const more = extra?.(r, c);
      if (more) classes.push(more);
      const mark = this.options.cellMark?.(r, c, span?.merge.r2 ?? r, span?.merge.c2 ?? c, r === this.anchor.row && c === this.anchor.col);
      if (mark?.className) classes.push(mark.className);
      let text = '';
      let icon = '';
      let css = '';
      let title = mark?.title ?? '';
      // How it looks by the rules goes over how it looks by itself.
      const look = rules.any ? rules.look(r, c) : undefined;
      const own = look ? { ...stored?.s, ...look } : stored?.s;
      if (stored) {
        const shape = cellIcon(stored.s);
        if (shape) { icon = iconHtml(shape); this.waitForIcon(shape); }
        if (showFormulas && stored.v.startsWith('=')) {
          text = stored.v;
          css = styleCss(styleIn(tab, own), 'left', height);
          if (own?.fill && !own.color) css += `;color:${readableOn(own.fill)}`;
        } else {
          const shown = displayOf(engine.result(tabIndex, r, c), stored.s);
          text = shown.text;
          css = styleCss(styleIn(tab, own), shown.align, height);
          // The text's own color is light in the dark theme, and a fill isn't.
          if (own?.fill && !own.color && !shown.error) css += `;color:${readableOn(own.fill)}`;
          if (shown.error) { classes.push('is-error'); title = shown.error; }
        }
      } else if (look) css = styleCss(look, 'left');
      const list = rules.any ? rules.list(r, c) : undefined;
      if (list && rules.strays(r, c)) { classes.push('is-stray'); title ||= 'This isn\u2019t in the list for this cell'; }
      const lines = linesAround(styleAt, { r1: span?.merge.r1 ?? row, r2: span?.merge.r2 ?? row, c1: c, c2: span?.merge.c2 ?? col }, nextShown(span?.merge.r1 ?? row, -1), nextShown(span?.merge.r2 ?? row, 1));
      // The cell above or to the left draws the line between them.
      const drawn: Array<[Side, string]> = [['br', 'right'], ['bb', 'bottom'], ...(nextShown(row, -1) < 0 ? [['bt', 'top'] as [Side, string]] : []), ...(col === 0 ? [['bl', 'left'] as [Side, string]] : [])];
      // What lines take of its height, the thicker one under frozen rows too.
      const taken = Math.max(lastRow === fr - 1 ? 2 : 1, lineWidth(lines.bb)) + (nextShown(row, -1) < 0 ? lineWidth(lines.bt) : 0);
      for (const [side, name] of drawn) if (lines[side]) css += `${css ? ';' : ''}border-${name}:${lineCss(lines[side]!)}`;
      const several = isWrapped(stored) && !(showFormulas && stored!.v.startsWith('=')) && typeof engine.value(tabIndex, r, c) === 'string';
      if (several) css += `${css ? ';' : ''}line-height:1`;
      else if (taken > 1) css += `;line-height:${Math.min(heightForSize(styleIn(tab, stored?.s).size), height) - taken}px`;
      if (stored?.s?.va) css += `${css ? ';' : ''}vertical-align:${stored.s.va}`;
      let button = '';
      if (filter && row === filter.r1 && col >= filter.c1 && col <= filter.c2) {
        const on = Boolean(tab.filter!.cols?.[colName(col)]);
        const inside = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${on ? 'M1 2h10L7.2 6.6V11L4.8 9.6v-3z' : 'M2 4h8L6 9z'}"/></svg>`;
        if (this.options.onFilter) button = `<button type="button" class="sheet-filter${on ? ' is-on' : ''}" data-filter="${col}" tabindex="-1" title="Filter this column" aria-label="Filter column ${colName(col)}${on ? ', on' : ''}">${inside}</button>`;
        else if (on) button = `<span class="sheet-filter is-on" title="This column is filtered">${inside}</span>`;
        if (button) classes.push('has-filter');
      }
      if (list && !button && this.options.onPick) { button = `<button type="button" class="sheet-filter sheet-pick${r > engine.extent(tabIndex).rows ? ' is-idle' : ''}" data-pick tabindex="-1" title="Pick from the list" aria-label="Pick from the list"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4h8L6 9z"/></svg></button>`; classes.push('has-filter'); }
      const sticky = [col < fc ? `left:${lefts[col]}px` : '', top !== undefined ? `top:${top}px` : ''].filter(Boolean).join(';');
      const style = [css, sticky, mark?.css].filter(Boolean).join(';');
      const spanAttrs = `${span && span.rows > 1 ? ` rowspan="${span.rows}"` : ''}${span && span.cols > 1 ? ` colspan="${span.cols}"` : ''}`;
      return `<td data-r="${r}" data-c="${c}"${spanAttrs}${classes.length ? ` class="${classes.join(' ')}"` : ''}${style ? ` style="${esc(style)}"` : ''}${title ? ` title="${esc(title)}"` : ''}>${several ? `<div class="cell-lines" style="${linesCss(styleIn(tab, stored!.s))};margin-bottom:${Math.max(0, 3 - taken)}px;max-height:${height - 2 - Math.max(3, taken)}px">${icon}${esc(text)}${text.endsWith('\n') ? '\u200b' : ''}</div>` : `${icon}${esc(text)}`}${button}</td>`;
    };
    const rowHtml = (r: number, top?: number) => {
      if (hidden.has(r)) return '';
      const head = [r >= sel.r1 && r <= sel.r2 ? 'is-sel' : '', filter && tab.filter!.cols && r > filter.r1 && r <= filter.r2 ? 'is-filtered' : ''].filter(Boolean).join(' ');
      const headClass = head ? ` class="${head}"` : '';
      let html = `<tr style="height:${rows.height(r)}px"><th scope="row" data-row-head="${r}"${headClass}${top !== undefined ? ` style="top:${top}px"` : ''}>${r + 1}</th>`;
      for (let c = 0; c < this.colCount; c += 1) if (!covered.has(`${r}:${c}`)) html += cell(r, c, top);
      return `${html}</tr>`;
    };

    let html = `<colgroup><col class="sheet-grid__row-header-col">${widths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup><thead><tr class="sheet-grid__head">`;
    html += '<th class="sheet-grid__corner" data-corner title="Select all"></th>';
    for (let c = 0; c < this.colCount; c += 1) {
      const classes = [c >= sel.c1 && c <= sel.c2 ? 'is-sel' : '', c < fc ? 'is-frozen-col' : ''].filter(Boolean).join(' ');
      html += `<th scope="col" data-col-head="${c}"${classes ? ` class="${classes}"` : ''}${c < fc ? ` style="left:${lefts[c]}px"` : ''}>${colName(c)}${this.options.readOnly ? '' : `<span class="sheet-grid__resize" data-resize="${c}" aria-hidden="true"></span>`}</th>`;
    }
    html += '</tr>';
    for (let r = 0; r < fr; r += 1) html += rowHtml(r, HEADER_HEIGHT + rows.top(r));
    html += '</thead><tbody>';
    if (from > fr) html += `<tr class="sheet-grid__spacer" style="height:${rows.top(from) - rows.top(fr)}px"><td colspan="${this.colCount + 1}"></td></tr>`;
    for (let r = from; r <= to; r += 1) html += rowHtml(r);
    if (to < this.rowCount - 1) html += `<tr class="sheet-grid__spacer" style="height:${rows.top(this.rowCount) - rows.top(to + 1)}px"><td colspan="${this.colCount + 1}"></td></tr>`;
    html += '</tbody>';
    this.table.style.width = `${totalWidth}px`;
    this.table.innerHTML = html;
    this.options.onRender?.();
  }

  // They can be drawn only once they've come.
  private waitForIcon(icon: IconAttrs) {
    // Font Awesome's come together, and each emoji by itself.
    const key = icon.did ? `${icon.did}/${icon.name}` : '';
    if (iconReady(icon) || this.askedForIcons.has(key)) return;
    this.askedForIcons.add(key);
    void readyIcon(icon).then(() => {
      // Once for all that came together.
      this.iconsCame ??= window.setTimeout(() => { this.iconsCame = undefined; this.render(); });
    }, () => { /* their names stay */ });
  }

  refresh() { this.render(); }

  // --- Pointer ---
  private pointAt(target: HTMLElement): Point | undefined {
    const td = target.closest<HTMLElement>('td[data-r]');
    if (!td) return undefined;
    return { row: Number(td.dataset.r), col: Number(td.dataset.c) };
  }

  private pointFromEvent(event: MouseEvent): Point | undefined {
    // The cells go on under a chart.
    const el = document.elementsFromPoint(event.clientX, event.clientY).find((e) => this.table.contains(e)) as HTMLElement | undefined;
    if (!el) {
      // Past the edge while dragging: keep extending toward the pointer.
      const box = this.container.getBoundingClientRect();
      if (event.clientY > box.bottom) this.container.scrollTop += ROW_HEIGHT;
      if (event.clientX > box.right) this.container.scrollLeft += 40;
      if (event.clientY < box.top + HEADER_HEIGHT) this.container.scrollTop -= ROW_HEIGHT;
      return undefined;
    }
    const at = this.pointAt(el);
    if (at) return at;
    const colHead = el.closest<HTMLElement>('[data-col-head]');
    if (colHead) return { row: 0, col: Number(colHead.dataset.colHead) };
    const rowHead = el.closest<HTMLElement>('[data-row-head]');
    if (rowHead) return { row: Number(rowHead.dataset.rowHead), col: 0 };
    return undefined;
  }

  private onMouseDown(event: MouseEvent) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    const resize = target.closest<HTMLElement>('[data-resize]');
    if (resize) { this.startResize(event, Number(resize.dataset.resize)); return; }
    const filter = target.closest<HTMLElement>('[data-filter]');
    if (filter) { event.preventDefault(); this.options.onFilter?.(Number(filter.dataset.filter), filter.getBoundingClientRect()); return; }
    const at = this.pointAt(target);
    if (at && target.closest('[data-pick]')) { event.preventDefault(); this.select(at, at, false); this.options.onPick?.(at); return; }
    if (at && this.options.capturePointer?.(at, 'down', event)) {
      event.preventDefault();
      const move = (e: MouseEvent) => { const p = this.pointFromEvent(e); if (p) this.options.capturePointer?.(p, 'move', e); };
      const up = (e: MouseEvent) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        const p = this.pointFromEvent(e);
        if (p) this.options.capturePointer?.(p, 'up', e);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      return;
    }
    const colHead = target.closest<HTMLElement>('[data-col-head]');
    const rowHead = target.closest<HTMLElement>('[data-row-head]');
    const corner = target.closest('[data-corner]');
    event.preventDefault();
    this.container.focus({ preventScroll: true });
    const lastRow = Math.max(this.rowCount - 1, usedExtent(this.model.tab()).rows);
    const lastCol = this.colCount - 1;
    let kind: 'cell' | 'col' | 'row';
    if (corner) { this.select({ row: 0, col: 0 }, { row: lastRow, col: lastCol }, false); return; }
    if (colHead) {
      kind = 'col';
      const c = Number(colHead.dataset.colHead);
      if (event.shiftKey) this.select({ row: 0, col: this.anchor.col }, { row: lastRow, col: c }, false);
      else this.select({ row: 0, col: c }, { row: lastRow, col: c }, false);
    } else if (rowHead) {
      kind = 'row';
      const r = Number(rowHead.dataset.rowHead);
      if (event.shiftKey) this.select({ row: this.anchor.row, col: 0 }, { row: r, col: lastCol }, false);
      else this.select({ row: r, col: 0 }, { row: r, col: lastCol }, false);
    } else if (at) {
      kind = 'cell';
      if (event.shiftKey) this.select(this.anchor, at, false);
      else {
        const wasActive = at.row === this.anchor.row && at.col === this.anchor.col && this.range().r1 === this.range().r2 && this.range().c1 === this.range().c2;
        this.select(at, at, false);
        // A double-click edits it, as does a second tap (phones have no
        // double-click). Told by the press: the cells are drawn again after the
        // first, so the browser doesn't say that both were on this one.
        if (wasActive && (this.lastPointer === 'touch' || event.detail === 2) && this.options.onActivate) { this.options.onActivate(); return; }
      }
    } else return;
    this.dragging = true;
    const move = (e: MouseEvent) => {
      if (!this.dragging) return;
      const p = this.pointFromEvent(e);
      if (!p) return;
      if (kind === 'col') this.select(this.anchor, { row: lastRow, col: p.col }, false);
      else if (kind === 'row') this.select(this.anchor, { row: p.row, col: lastCol }, false);
      else if (p.row !== this.focus.row || p.col !== this.focus.col) this.select(this.anchor, p, false);
    };
    const up = () => {
      this.dragging = false;
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  // The column being made wider or narrower. Others can add and delete some
  // meanwhile, so whoever has the grid says when it's another one.
  resizing: { col: number } | undefined;
  private startResize(event: MouseEvent, col: number) {
    event.preventDefault();
    event.stopPropagation();
    const resizing = this.resizing = { col };
    const tab = this.model.tab();
    const startX = event.clientX;
    const startWidth = colWidth(tab, col);
    const colEl = this.table.querySelectorAll('col')[col + 1] as HTMLElement | undefined;
    let width = startWidth;
    document.body.classList.add('is-resizing-col');
    const move = (e: MouseEvent) => {
      width = Math.round(Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, startWidth + e.clientX - startX)));
      if (colEl) colEl.style.width = `${width}px`;
      this.table.style.width = `${this.colLeft(this.colCount) - startWidth + width}px`;
    };
    const up = () => {
      document.body.classList.remove('is-resizing-col');
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (width !== startWidth && this.resizing === resizing) this.options.onResizeColumn?.(resizing.col, width);
      this.resizing = undefined;
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }
}
