import {
  adjustFormula, CellError, dropSheetInFormula, isFormula, renameSheetInFormula, shiftFormula, type Engine, type Scalar, type Structural,
} from './engine.ts';
import {
  addr, cleanTabName, colIndex, colName, MAX_COLS, MAX_ROWS, newTabId, parseAddr, type Cell, type CellStyle, type Tab, type Workbook,
} from './model.ts';

// Changes to a workbook that rewrite formulas so they keep pointing at the
// same cells: inserting and deleting rows and columns, sorting, and renaming,
// deleting and copying tabs. Each changes the workbook in place.

export type Range = { r1: number; c1: number; r2: number; c2: number };
export const normalize = (r: Range): Range => ({
  r1: Math.min(r.r1, r.r2), r2: Math.max(r.r1, r.r2), c1: Math.min(r.c1, r.c2), c2: Math.max(r.c1, r.c2),
});

export function setCell(tab: Tab, row: number, col: number, cell: Cell | undefined) {
  const key = addr(row, col);
  if (!cell || (!cell.v && !(cell.s && Object.keys(cell.s).length))) delete tab.cells[key];
  else tab.cells[key] = cell.s && Object.keys(cell.s).length ? { v: cell.v, s: cell.s } : { v: cell.v };
}

export function setStyle(tab: Tab, range: Range, change: (style: CellStyle) => CellStyle) {
  const { r1, r2, c1, c2 } = normalize(range);
  for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) {
    const cell = tab.cells[addr(r, c)];
    const style = change({ ...(cell?.s || {}) });
    for (const key of Object.keys(style) as Array<keyof CellStyle>) if (style[key] === undefined || style[key] === false) delete style[key];
    setCell(tab, r, c, { v: cell?.v || '', s: style });
  }
}

// Rewrites every formula in the workbook.
function eachFormula(workbook: Workbook, rewrite: (formula: string, tab: Tab) => string) {
  for (const tab of workbook.tabs) {
    for (const cell of Object.values(tab.cells)) {
      if (isFormula(cell.v)) cell.v = rewrite(cell.v, tab);
    }
  }
}

function structural(workbook: Workbook, tabIndex: number, axis: 'row' | 'col', at: number, count: number) {
  const tab = workbook.tabs[tabIndex];
  const change: Structural = { tab: tab.name, axis, at, count };
  eachFormula(workbook, (formula, owner) => adjustFormula(formula, owner.name, change));
  const limit = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const moved: Record<string, Cell> = {};
  for (const [key, cell] of Object.entries(tab.cells)) {
    const p = parseAddr(key)!;
    let index = axis === 'row' ? p.row : p.col;
    if (count > 0) { if (index >= at) index += count; } else if (index >= at) {
      if (index < at - count) continue;
      index += count;
    }
    if (index >= limit) continue;
    moved[axis === 'row' ? addr(index, p.col) : addr(p.row, index)] = cell;
  }
  tab.cells = moved;
  if (axis === 'col' && tab.cols) {
    const cols: Record<string, number> = {};
    for (const [name, width] of Object.entries(tab.cols)) {
      let index = colIndex(name);
      if (count > 0) { if (index >= at) index += count; } else if (index >= at) {
        if (index < at - count) continue;
        index += count;
      }
      if (index < MAX_COLS) cols[colName(index)] = width;
    }
    tab.cols = Object.keys(cols).length ? cols : undefined;
    if (!tab.cols) delete tab.cols;
  }
}

export const insertRows = (wb: Workbook, tab: number, at: number, count = 1) => structural(wb, tab, 'row', at, count);
export const deleteRows = (wb: Workbook, tab: number, at: number, count = 1) => structural(wb, tab, 'row', at, -count);
export const insertCols = (wb: Workbook, tab: number, at: number, count = 1) => structural(wb, tab, 'col', at, count);
export const deleteCols = (wb: Workbook, tab: number, at: number, count = 1) => structural(wb, tab, 'col', at, -count);

const sortRank = (v: Scalar) => (v === null || v === '' ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : v instanceof CellError ? 2.5 : 2);
function sortCompare(a: Scalar, b: Scalar): number {
  const ra = sortRank(a);
  const rb = sortRank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return 0;
}

// Sorts the rows of a range by the values in one of its columns. Blanks go
// last either way. Formulas move with their rows.
export function sortRange(wb: Workbook, tabIndex: number, range: Range, byCol: number, ascending: boolean, engine: Engine) {
  const tab = wb.tabs[tabIndex];
  const { r1, r2, c1, c2 } = normalize(range);
  const rows = [];
  for (let r = r1; r <= r2; r += 1) {
    const cells: Array<Cell | undefined> = [];
    for (let c = c1; c <= c2; c += 1) cells.push(tab.cells[addr(r, c)]);
    rows.push({ from: r, key: engine.value(tabIndex, r, byCol), cells });
  }
  rows.sort((a, b) => {
    const blankA = sortRank(a.key) === 3;
    const blankB = sortRank(b.key) === 3;
    if (blankA || blankB) return Number(blankA) - Number(blankB) || a.from - b.from;
    return (ascending ? sortCompare(a.key, b.key) : sortCompare(b.key, a.key)) || a.from - b.from;
  });
  rows.forEach((row, i) => {
    const r = r1 + i;
    row.cells.forEach((cell, j) => {
      const moved = cell && isFormula(cell.v) ? { ...cell, v: shiftFormula(cell.v, r - row.from, 0) } : cell;
      setCell(tab, r, c1 + j, moved);
    });
  });
}

export function uniqueTabName(wb: Workbook, name: string, except?: number): string {
  const taken = new Set(wb.tabs.filter((_t, i) => i !== except).map((t) => t.name.toLowerCase()));
  const base = cleanTabName(name);
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base.slice(0, 27)} (${n})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function renameTab(wb: Workbook, index: number, name: string): string {
  const tab = wb.tabs[index];
  const next = uniqueTabName(wb, name, index);
  if (next === tab.name) return next;
  const old = tab.name;
  eachFormula(wb, (formula) => renameSheetInFormula(formula, old, next));
  tab.name = next;
  return next;
}

export function deleteTab(wb: Workbook, index: number) {
  if (wb.tabs.length <= 1) throw new Error('A spreadsheet needs at least one sheet.');
  const [removed] = wb.tabs.splice(index, 1);
  eachFormula(wb, (formula) => dropSheetInFormula(formula, removed.name));
}

export function duplicateTab(wb: Workbook, index: number): number {
  const source = wb.tabs[index];
  const copy: Tab = JSON.parse(JSON.stringify(source)) as Tab;
  copy.id = newTabId();
  copy.name = uniqueTabName(wb, `Copy of ${source.name}`);
  wb.tabs.splice(index + 1, 0, copy);
  return index + 1;
}

export function moveTab(wb: Workbook, from: number, to: number) {
  if (to < 0 || to >= wb.tabs.length || from === to) return;
  const [tab] = wb.tabs.splice(from, 1);
  wb.tabs.splice(to, 0, tab);
}

// A block of copied cells, pasted with its top-left corner at (row, col).
// Formulas shift by how far they moved, unless they were cut.
export type Clip = { cells: Array<Array<Cell | undefined>>; from: { row: number; col: number }; cut?: boolean };
export function pasteClip(tab: Tab, clip: Clip, row: number, col: number, valuesOnly = false): Range {
  const dRow = row - clip.from.row;
  const dCol = col - clip.from.col;
  clip.cells.forEach((cells, i) => cells.forEach((cell, j) => {
    const r = row + i;
    const c = col + j;
    if (r >= MAX_ROWS || c >= MAX_COLS) return;
    if (!cell) { setCell(tab, r, c, undefined); return; }
    const v = valuesOnly ? cell.v : isFormula(cell.v) && !clip.cut ? shiftFormula(cell.v, dRow, dCol) : cell.v;
    setCell(tab, r, c, { v, s: cell.s });
  }));
  const height = clip.cells.length;
  const width = Math.max(1, ...clip.cells.map((cells) => cells.length));
  return { r1: row, c1: col, r2: Math.min(MAX_ROWS - 1, row + height - 1), c2: Math.min(MAX_COLS - 1, col + width - 1) };
}

export function copyClip(tab: Tab, range: Range): Clip {
  const { r1, r2, c1, c2 } = normalize(range);
  const cells: Array<Array<Cell | undefined>> = [];
  for (let r = r1; r <= r2; r += 1) {
    const row: Array<Cell | undefined> = [];
    for (let c = c1; c <= c2; c += 1) {
      const cell = tab.cells[addr(r, c)];
      row.push(cell ? JSON.parse(JSON.stringify(cell)) as Cell : undefined);
    }
    cells.push(row);
  }
  return { cells, from: { row: r1, col: c1 } };
}

// Fills a range from its first row (down) or first column (right).
export function fill(tab: Tab, range: Range, direction: 'down' | 'right') {
  const { r1, r2, c1, c2 } = normalize(range);
  if (direction === 'down') {
    for (let c = c1; c <= c2; c += 1) {
      const source = tab.cells[addr(r1, c)];
      for (let r = r1 + 1; r <= r2; r += 1) {
        setCell(tab, r, c, source ? { v: isFormula(source.v) ? shiftFormula(source.v, r - r1, 0) : source.v, s: source.s } : undefined);
      }
    }
  } else {
    for (let r = r1; r <= r2; r += 1) {
      const source = tab.cells[addr(r, c1)];
      for (let c = c1 + 1; c <= c2; c += 1) {
        setCell(tab, r, c, source ? { v: isFormula(source.v) ? shiftFormula(source.v, 0, c - c1) : source.v, s: source.s } : undefined);
      }
    }
  }
}
