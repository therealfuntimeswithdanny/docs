import {
  adjustFormula, CellError, dropSheetInFormula, isFormula, moveInFormula, renameSheetInFormula, renameSheetsInFormula, shiftFormula, type Engine, type Scalar, type Moved, type Structural,
} from './engine.ts';
import {
  addr, cleanLocks, cleanMerges, cleanTabName, colIndex, colName, lockRects, MAX_COLS, MAX_ROWS, mergeRects, newTabId, parseAddr, parseRange, rectAddr, rectsOverlap,
  type Cell, type CellStyle, type Chart, cleanFilter, cleanRule, type Filter, type Rule, type Rect, type Tab, type Workbook,
} from './model.ts';

// Changes to a workbook that rewrite formulas so they keep pointing at the
// same cells: inserting and deleting rows and columns, sorting, and renaming,
// deleting and copying tabs. Each changes the workbook in place, but never a
// cell: copies of a workbook share those (cloneSheet in changes.ts), so one
// that changes is replaced.

export type Range = { r1: number; c1: number; r2: number; c2: number };
export const normalize = (r: Range): Range => ({
  r1: Math.min(r.r1, r.r2), r2: Math.max(r.r1, r.r2), c1: Math.min(r.c1, r.c2), c2: Math.max(r.c1, r.c2),
});

export function setCell(tab: Tab, row: number, col: number, cell: Cell | undefined) {
  const key = addr(row, col);
  if (!cell || (!cell.v && !(cell.s && Object.keys(cell.s).length))) delete tab.cells[key];
  else tab.cells[key] = cell.s && Object.keys(cell.s).length ? { v: cell.v, s: cell.s } : { v: cell.v };
}

// Rows a filter hides are left alone by whatever is done to those around them.
export type Hidden = ReadonlySet<number>;
export function setStyle(tab: Tab, range: Range, change: (style: CellStyle) => CellStyle, hidden?: Hidden) {
  const { r1, r2, c1, c2 } = normalize(range);
  for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2 && !hidden?.has(r); c += 1) {
    const cell = tab.cells[addr(r, c)];
    const style = change({ ...(cell?.s || {}) });
    for (const key of Object.keys(style) as Array<keyof CellStyle>) if (style[key] === undefined || style[key] === false) delete style[key];
    setCell(tab, r, c, { v: cell?.v || '', s: style });
  }
}

// Rewrites every formula in the workbook.
function eachFormula(workbook: Workbook, rewrite: (formula: string, tab: Tab) => string) {
  for (const tab of workbook.tabs) {
    for (const [key, cell] of Object.entries(tab.cells)) {
      if (!isFormula(cell.v)) continue;
      const v = rewrite(cell.v, tab);
      if (v !== cell.v) tab.cells[key] = { ...cell, v };
    }
  }
}

// Where a row or column ends up when some are inserted (count > 0) or deleted
// at `at`. Undefined: it was one of those deleted, or went past the end.
export function moveLine(index: number, axis: 'row' | 'col', at: number, count: number): number | undefined {
  if (index < at) return index;
  if (count < 0 && index < at - count) return undefined;
  const moved = index + count;
  return moved < (axis === 'row' ? MAX_ROWS : MAX_COLS) ? moved : undefined;
}

export function structural(workbook: Workbook, tabIndex: number, axis: 'row' | 'col', at: number, count: number) {
  const tab = workbook.tabs[tabIndex];
  const change: Structural = { tab: tab.name, axis, at, count };
  eachFormula(workbook, (formula, owner) => adjustFormula(formula, owner.name, change));
  const moved: Record<string, Cell> = {};
  for (const [key, cell] of Object.entries(tab.cells)) {
    const p = parseAddr(key)!;
    const index = moveLine(axis === 'row' ? p.row : p.col, axis, at, count);
    if (index !== undefined) moved[axis === 'row' ? addr(index, p.col) : addr(p.row, index)] = cell;
  }
  tab.cells = moved;
  const field = axis === 'row' ? 'rowKeys' : 'colKeys';
  if (tab[field]) {
    const keys: Record<string, string> = {};
    for (const [name, key] of Object.entries(tab[field]!)) {
      const index = moveLine(Number(name), axis, at, count);
      if (index !== undefined) keys[index] = key;
    }
    if (Object.keys(keys).length) tab[field] = keys; else delete tab[field];
  }
  // Merges go once they're down to a single cell; a protected one stays.
  if (tab.merges) {
    const merges = mergeRects(tab).flatMap((m) => moveRect(m, axis, at, count) ?? []).filter((m) => m.r1 !== m.r2 || m.c1 !== m.c2);
    const kept = cleanMerges(merges.map(rectAddr));
    if (kept) tab.merges = kept; else delete tab.merges;
  }
  if (tab.locks) {
    const kept = cleanLocks(lockRects(tab).flatMap((r) => moveRect(r, axis, at, count) ?? []).map(rectAddr));
    if (kept) tab.locks = kept; else delete tab.locks;
  }
  for (const owner of workbook.tabs) {
    if (owner.rules) setRules(owner, Object.entries(owner.rules).map(([id, rule]) => [id, moveRule(rule, { here: owner === tab, own: owner.name, tabId: tab.id }, change)]));
  }
  if (tab.filter) { const filter = moveFilter(tab.filter, axis, at, count); if (filter) tab.filter = filter; else delete tab.filter; }
  for (const owner of workbook.tabs) {
    if (owner.charts) owner.charts = Object.fromEntries(Object.entries(owner.charts).map(([id, chart]) => [id, moveChart(chart, owner === tab, chart.tab === tab.id, axis, at, count)]));
  }
  if (axis === 'col' && tab.cols) {
    const cols: Record<string, number> = {};
    for (const [name, width] of Object.entries(tab.cols)) {
      const index = moveLine(colIndex(name), axis, at, count);
      if (index !== undefined) cols[colName(index)] = width;
    }
    if (Object.keys(cols).length) tab.cols = cols; else delete tab.cols;
  }
}

// A block of cells follows an insert or delete: it moves with the cells beside
// it, grows when rows or columns are inserted inside it, and shrinks when some
// of its own are deleted. Undefined once nothing is left.
export function moveRect(rect: Rect, axis: 'row' | 'col', at: number, count: number): Rect | undefined {
  const limit = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const [from, to] = axis === 'row' ? [rect.r1, rect.r2] : [rect.c1, rect.c2];
  let start = from;
  let end = to;
  if (count > 0) {
    if (at <= from) { start += count; end += count; } else if (at <= to) end += count;
  } else {
    const removed = -count;
    const overlap = Math.max(0, Math.min(to, at + removed - 1) - Math.max(from, at) + 1);
    const length = to - from + 1 - overlap;
    if (length <= 0) return undefined;
    start = from - Math.max(0, Math.min(at + removed, from) - at);
    end = start + length - 1;
  }
  if (start >= limit) return undefined;
  end = Math.min(end, limit - 1);
  return axis === 'row' ? { ...rect, r1: start, r2: end } : { ...rect, c1: start, c2: end };
}

// A filter does too, with what's asked of each column. Without its headings it's gone.
export function moveFilter(filter: Filter, axis: 'row' | 'col', at: number, count: number): Filter | undefined {
  const was = parseRange(filter.cells)!;
  const rect = moveRect(was, axis, at, count);
  if (!rect || (axis === 'row' && moveLine(was.r1, 'row', at, count) === undefined)) return undefined;
  const cols = axis === 'row' ? filter.cols : Object.fromEntries(Object.entries(filter.cols ?? {}).flatMap(([name, column]) => { const to = moveLine(colIndex(name), 'col', at, count); return to === undefined ? [] : [[colName(to), column]]; }));
  return cleanFilter({ cells: rectAddr(rect), cols });
}
// --- Rules ---
export function setRules(tab: Tab, rules: Array<[string, Rule | undefined]>) {
  const kept = rules.filter((entry): entry is [string, Rule] => entry[1] !== undefined);
  if (kept.length) tab.rules = Object.fromEntries(kept); else delete tab.rules;
}
export function withRuleFormulas(rule: Rule, rewrite: (formula: string) => string): Rule {
  if (rule.t !== 'color') return rule;
  const [a, b] = [rule.a, rule.b].map((text) => (text && isFormula(text) ? rewrite(text) : text));
  return a === rule.a && b === rule.b ? rule : { ...rule, ...(a === undefined ? {} : { a }), ...(b === undefined ? {} : { b }) };
}
// A rule goes along with its cells, as a filter does. `here`: it's on the tab
// with the insert or delete, whose id is `tabId`; `own`: the name of the one it's on.
export function moveRule(rule: Rule, { here, own, tabId }: { here: boolean; own: string; tabId: string }, change: Structural): Rule | undefined {
  const { axis, at, count } = change;
  const [last, end] = axis === 'row' ? ['r2' as const, MAX_ROWS - 1] : ['c2' as const, MAX_COLS - 1];
  // One down to the last row stays that way.
  const move = (rect: Rect): Rect | undefined => { const to = moveRect(rect, axis, at, count); return to && rect[last] === end ? { ...to, [last]: end } : to; };
  let next: Rule = rule;
  if (rule.t === 'list' && rule.from?.tab === tabId && rule.from.cells) { const to = move(parseRange(rule.from.cells)!); next = { ...rule, from: { tab: tabId, cells: to ? rectAddr(to) : '' } }; }
  if (!here) return withRuleFormulas(next, (formula) => adjustFormula(formula, own, change));
  const rects = rule.cells.map((text) => parseRange(text)!);
  const cells = rects.flatMap((rect) => { const to = move(rect); return to ? [rectAddr(to)] : []; });
  if (!cells.length) return undefined;
  if (next.t === 'color') {
    if (next.on && axis === 'col') { const on = moveLine(colIndex(next.on), 'col', at, count); if (on === undefined) return undefined; next = { ...next, on: colName(on) }; }
    // Formulas are for the first cell. If that goes, they're for the next one left.
    const start = axis === 'row' ? 'r1' as const : 'c1' as const;
    const left = rects.flatMap((rect) => { const first = count < 0 && rect[start] >= at && rect[start] < at - count ? at - count : rect[start]; return first <= rect[last] ? [{ ...rect, [start]: first }] : []; })[0];
    const [dRow, dCol] = [left.r1 - rects[0].r1, left.c1 - rects[0].c1];
    next = withRuleFormulas(next, (formula) => adjustFormula(shiftFormula(formula, dRow, dCol), own, change));
  }
  return cleanRule({ ...next, cells });
}
const eachRuleFormula = (workbook: Workbook, rewrite: (formula: string) => string) => { for (const tab of workbook.tabs) if (tab.rules) tab.rules = Object.fromEntries(Object.entries(tab.rules).map(([id, rule]) => [id, withRuleFormulas(rule, rewrite)])); };

// Why there can't be a filter here: a cell over several rows can't be half hidden.
export const filterBlocker = (tab: Tab, range: Range): string | undefined => (mergeRects(tab).some((m) => m.r1 !== m.r2 && rectsOverlap(m, range))
  ? 'Can\u2019t filter cells that are merged over several rows. Unmerge them first.' : undefined);
// Rows written right under a filter become part of it, as in a table that grows.
// Called before a change; what it gives, after.
export function growingFilters(workbook: Workbook): (after: Workbook) => void {
  const filled = (tab: Tab, row: number, c1: number, c2: number) => { for (let c = c1; c <= c2; c += 1) if (tab.cells[addr(row, c)]?.v) return true; return false; };
  const free = new Map<string, string>();
  for (const tab of workbook.tabs) {
    const rect = tab.filter && parseRange(tab.filter.cells);
    if (rect && rect.r2 + 1 < MAX_ROWS && !filled(tab, rect.r2 + 1, rect.c1, rect.c2)) free.set(tab.id, tab.filter!.cells);
  }
  return (after) => {
    for (const tab of after.tabs) {
      if (!tab.filter || free.get(tab.id) !== tab.filter.cells) continue;
      const rect = parseRange(tab.filter.cells)!;
      let { r2 } = rect;
      while (r2 + 1 < MAX_ROWS && filled(tab, r2 + 1, rect.c1, rect.c2)) r2 += 1;
      if (r2 === rect.r2) continue;
      tab.filter = { ...tab.filter, cells: rectAddr({ ...rect, r2 }) };
      // Lists and colors down to its last row go on as well.
      if (tab.rules) setRules(tab, Object.entries(tab.rules).map(([id, rule]) => [id, { ...rule, cells: rule.cells.map((text) => { const one = parseRange(text)!; return one.r2 === rect.r2 && one.r1 > rect.r1 && one.c1 <= rect.c2 && one.c2 >= rect.c1 ? rectAddr({ ...one, r2 }) : text; }) }]));
    }
  };
}

// A chart, or a change to one, does the same: `placed` when it's on the tab with
// the insert or delete, `shown` when that's where the cells it shows are.
export function moveChart<T extends Partial<Chart>>(chart: T, placed: boolean, shown: boolean, axis: 'row' | 'col', at: number, count: number): T {
  const next = { ...chart };
  const line = chart[axis];
  // On a row that was deleted, it goes to the one now in its place.
  if (placed && line !== undefined) next[axis] = Math.min(moveLine(line, axis, at, count) ?? at, (axis === 'row' ? MAX_ROWS : MAX_COLS) - 1);
  const rect = shown && chart.cells ? parseRange(chart.cells) : undefined;
  if (rect) { const moved = moveRect(rect, axis, at, count); next.cells = moved ? rectAddr(moved) : ''; }
  return next;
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

// Rows can't move past merged cells, so a range with any in it isn't sorted.
export function sortBlocker(tab: Tab, range: Range): string | undefined {
  return mergeRects(tab).some((m) => rectsOverlap(m, normalize(range)))
    ? 'Can\u2019t sort a range that has merged cells. Unmerge them first, or sort below them.' : undefined;
}

// The rows of a range in the order they go in when sorted by the values in one
// of its columns. Blanks go last either way.
export function sortOrder(tabIndex: number, range: Range, byCol: number, ascending: boolean, engine: Engine): number[] {
  const { r1, r2 } = normalize(range);
  const rows = Array.from({ length: r2 - r1 + 1 }, (_, i) => ({ from: r1 + i, key: engine.value(tabIndex, r1 + i, byCol) }));
  rows.sort((a, b) => {
    const blankA = sortRank(a.key) === 3;
    const blankB = sortRank(b.key) === 3;
    if (blankA || blankB) return Number(blankA) - Number(blankB) || a.from - b.from;
    return (ascending ? sortCompare(a.key, b.key) : sortCompare(b.key, a.key)) || a.from - b.from;
  });
  return rows.map(({ from }) => from);
}

// Puts what's in these rows, between two columns, in this order: the first goes
// in the topmost of them, and so on. Formulas move with their rows.
export function moveRows(tab: Tab, order: number[], c1: number, c2: number) {
  const rows = order.map((from) => ({
    from, mark: tab.rowKeys?.[from],
    cells: Array.from({ length: c2 - c1 + 1 }, (_, j) => tab.cells[addr(from, c1 + j)]),
  }));
  [...order].sort((a, b) => a - b).forEach((r, i) => {
    const row = rows[i];
    // What says which response a row holds goes with its first column.
    if (c1 === 0 && tab.rowKeys) {
      if (row.mark === undefined) delete tab.rowKeys[r]; else tab.rowKeys[r] = row.mark;
    }
    row.cells.forEach((cell, j) => {
      const moved = cell && isFormula(cell.v) ? { ...cell, v: shiftFormula(cell.v, r - row.from, 0) } : cell;
      setCell(tab, r, c1 + j, moved);
    });
  });
}

export function sortRange(wb: Workbook, tabIndex: number, range: Range, byCol: number, ascending: boolean, engine: Engine) {
  const tab = wb.tabs[tabIndex];
  const { c1, c2 } = normalize(range);
  const blocked = sortBlocker(tab, range);
  if (blocked) throw new Error(blocked);
  moveRows(tab, sortOrder(tabIndex, range, byCol, ascending, engine), c1, c2);
}

// --- Merging cells ---

// The rectangle that covers a range and every merge it touches.
export function expandToMerges(tab: Tab, range: Range): Rect {
  let rect = normalize(range);
  const merges = mergeRects(tab);
  for (let changed = true; changed;) {
    changed = false;
    for (const m of merges) {
      if (!rectsOverlap(m, rect)) continue;
      const next = { r1: Math.min(rect.r1, m.r1), r2: Math.max(rect.r2, m.r2), c1: Math.min(rect.c1, m.c1), c2: Math.max(rect.c2, m.c2) };
      if (next.r1 !== rect.r1 || next.r2 !== rect.r2 || next.c1 !== rect.c1 || next.c2 !== rect.c2) { rect = next; changed = true; }
    }
  }
  return rect;
}

// Why a range can't be merged, if it can't.
export function mergeBlocker(tab: Tab, range: Range): string | undefined {
  const rect = expandToMerges(tab, range);
  if (rect.r1 === rect.r2 && rect.c1 === rect.c2) return 'Select two or more cells to merge.';
  const fr = tab.frozenRows || 0;
  const fc = tab.frozenCols || 0;
  if (rect.r1 < fr && rect.r2 >= fr) return 'Can\u2019t merge cells across the frozen rows. Unfreeze them first.';
  if (rect.c1 < fc && rect.c2 >= fc) return 'Can\u2019t merge cells across the frozen columns. Unfreeze them first.';
  const filter = tab.filter && parseRange(tab.filter.cells);
  if (filter && rect.r1 !== rect.r2 && rectsOverlap(rect, filter)) return 'Can\u2019t merge several rows in a filter. Remove the filter first.';
  return undefined;
}

// Whether merging would throw away anything but the top-left cell's contents.
export function mergeLosesContent(tab: Tab, range: Range): boolean {
  const rect = expandToMerges(tab, range);
  for (const [key, cell] of Object.entries(tab.cells)) {
    const at = parseAddr(key);
    if (!at || !cell.v) continue;
    if (at.row >= rect.r1 && at.row <= rect.r2 && at.col >= rect.c1 && at.col <= rect.c2 && (at.row !== rect.r1 || at.col !== rect.c1)) return true;
  }
  return false;
}

// Merges a range into one cell. The top-left cell keeps its contents and
// formatting; the other cells are emptied. Returns the merged rectangle.
export function mergeCells(tab: Tab, range: Range): Rect {
  const blocked = mergeBlocker(tab, range);
  if (blocked) throw new Error(blocked);
  const rect = expandToMerges(tab, range);
  const kept = mergeRects(tab).filter((m) => !rectsOverlap(m, rect));
  tab.merges = [...kept, rect].sort((a, b) => a.r1 - b.r1 || a.c1 - b.c1).map(rectAddr);
  for (const key of Object.keys(tab.cells)) {
    const at = parseAddr(key);
    if (at && at.row >= rect.r1 && at.row <= rect.r2 && at.col >= rect.c1 && at.col <= rect.c2 && (at.row !== rect.r1 || at.col !== rect.c1)) delete tab.cells[key];
  }
  return rect;
}

// Splits every merge a range touches back into single cells. Returns how many.
export function unmergeCells(tab: Tab, range: Range): number {
  const rect = normalize(range);
  const merges = mergeRects(tab);
  const kept = merges.filter((m) => !rectsOverlap(m, rect));
  if (kept.length) tab.merges = kept.map(rectAddr); else delete tab.merges;
  return merges.length - kept.length;
}

export function uniqueTabName(wb: Workbook, name: string, except?: number): string {
  const taken = new Set(wb.tabs.filter((_t, i) => i !== except).map((t) => t.name.toLowerCase()));
  const base = cleanTabName(name);
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) {
    // Still a name cleanTabName leaves as it is.
    const end = ` (${n})`;
    const candidate = base.slice(0, 31 - end.length).trimEnd() + end;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function renameTab(wb: Workbook, index: number, name: string): string {
  const tab = wb.tabs[index];
  const next = uniqueTabName(wb, name, index);
  if (next === tab.name) return next;
  const old = tab.name;
  eachFormula(wb, (formula) => renameSheetInFormula(formula, old, next));
  eachRuleFormula(wb, (formula) => renameSheetInFormula(formula, old, next));
  tab.name = next;
  return next;
}

// Puts tabs from a file at the end. One whose name is taken gets another, and
// the formulas that came with it go by that one, not by the tab that has it.
export function addTabs(wb: Workbook, tabs: Tab[]) {
  const names = new Map<string, string>();
  const added = tabs.map((tab): Tab => {
    const name = uniqueTabName(wb, tab.name);
    names.set(tab.name.toLowerCase(), name);
    const next = { ...tab, name, cells: { ...tab.cells } };
    wb.tabs.push(next);
    return next;
  });
  for (const tab of added) renameSheets(tab, names);
}
export function renameSheets(tab: Tab, names: Map<string, string>) {
  for (const [key, cell] of Object.entries(tab.cells)) {
    const v = isFormula(cell.v) && cell.s?.fmt !== 'text' ? renameSheetsInFormula(cell.v, names) : cell.v;
    if (v !== cell.v) tab.cells[key] = { ...cell, v };
  }
  if (tab.rules) tab.rules = Object.fromEntries(Object.entries(tab.rules).map(([id, rule]) => [id, withRuleFormulas(rule, (formula) => renameSheetsInFormula(formula, names))]));
}

export function deleteTab(wb: Workbook, index: number) {
  if (wb.tabs.length <= 1) throw new Error('A spreadsheet needs at least one sheet.');
  const [removed] = wb.tabs.splice(index, 1);
  eachFormula(wb, (formula) => dropSheetInFormula(formula, removed.name));
  eachRuleFormula(wb, (formula) => dropSheetInFormula(formula, removed.name));
}

export function duplicateTab(wb: Workbook, index: number): number {
  const source = wb.tabs[index];
  const copy: Tab = JSON.parse(JSON.stringify(source)) as Tab;
  copy.id = newTabId();
  copy.name = uniqueTabName(wb, `Copy of ${source.name}`);
  // Its charts show the copy's own cells, as its formulas do.
  for (const chart of Object.values(copy.charts ?? {})) if (chart.tab === source.id) chart.tab = copy.id;
  for (const rule of Object.values(copy.rules ?? {})) if (rule.t === 'list' && rule.from?.tab === source.id) rule.from.tab = copy.id;
  wb.tabs.splice(index + 1, 0, copy);
  return index + 1;
}

export function moveTab(wb: Workbook, from: number, to: number) {
  if (to < 0 || to >= wb.tabs.length || from === to) return;
  const [tab] = wb.tabs.splice(from, 1);
  wb.tabs.splice(to, 0, tab);
}

// A block of copied cells, pasted with its top-left corner at (row, col).
// Formulas shift by how far they are from there. Cut cells are moved instead,
// with moveBlock.
// `rows`: which row each came from, when a filter hid some between them. `to`:
// which row the nth goes in, when one hides some there.
export type Clip = { cells: Array<Array<Cell | undefined>>; from: { row: number; col: number }; rows?: number[] };
export function pasteClip(tab: Tab, clip: Clip, row: number, col: number, to = (n: number) => row + n): Range {
  const dCol = col - clip.from.col;
  clip.cells.forEach((cells, i) => cells.forEach((cell, j) => {
    const r = to(i);
    const dRow = r - (clip.rows?.[i] ?? clip.from.row + i);
    const c = col + j;
    if (r >= MAX_ROWS || c >= MAX_COLS) return;
    if (!cell) { setCell(tab, r, c, undefined); return; }
    const v = isFormula(cell.v) ? shiftFormula(cell.v, dRow, dCol) : cell.v;
    setCell(tab, r, c, { v, s: cell.s });
  }));
  const height = clip.cells.length;
  const width = Math.max(1, ...clip.cells.map((cells) => cells.length));
  return { r1: row, c1: col, r2: Math.min(MAX_ROWS - 1, row + height - 1), c2: Math.min(MAX_COLS - 1, col + width - 1) };
}

// Values alone, over what's there: it keeps its looks, and how numbers are
// written comes along only where nothing says so yet.
export function pasteValues(tab: Tab, values: Clip['cells'], row: number, col: number, to = (n: number) => row + n) {
  values.forEach((cells, i) => cells.forEach((cell, j) => {
    const [r, c] = [to(i), col + j];
    if (r >= MAX_ROWS || c >= MAX_COLS) return;
    const s = tab.cells[addr(r, c)]?.s;
    setCell(tab, r, c, { v: cell?.v ?? '', s: s?.fmt ? s : { ...s, ...cell?.s } });
  }));
}

// Moves a block of cells to (row, col) on a tab, over what's there. Every
// formula and chart that uses cells in it follows them. `follow`: the cells
// that counts for, if there are more than those with anything in them, as when
// whole columns are moved.
export function moveBlock(workbook: Workbook, from: number, rect: Rect, to: number, row: number, col: number, follow: Rect = rect) {
  const [source, target] = [workbook.tabs[from], workbook.tabs[to]];
  const [dRow, dCol] = [row - rect.r1, col - rect.c1];
  if (rect.r2 + dRow >= MAX_ROWS || rect.c2 + dCol >= MAX_COLS) throw new Error('Those cells don\u2019t fit there. Paste them further up or to the left.');
  const within = (r: Rect, outer: Rect) => r.r1 >= outer.r1 && r.r2 <= outer.r2 && r.c1 >= outer.c1 && r.c2 <= outer.c2;
  const change: Moved = { from: source.name, to: target.name, rect: follow, dRow, dCol };
  for (const tab of workbook.tabs) {
    for (const [key, cell] of Object.entries(tab.cells)) {
      if (!isFormula(cell.v)) continue;
      const at = tab === source ? parseAddr(key)! : undefined;
      const goes = at && within({ r1: at.row, r2: at.row, c1: at.col, c2: at.col }, rect);
      const v = moveInFormula(cell.v, tab.name, change, goes ? target.name : tab.name);
      if (v !== cell.v) tab.cells[key] = { ...cell, v };
    }
    for (const [id, chart] of Object.entries(tab.charts ?? {})) {
      const shown = chart.tab === source.id ? parseRange(chart.cells) : undefined;
      if (!shown || !within(shown, follow) || shown.r2 + dRow >= MAX_ROWS || shown.c2 + dCol >= MAX_COLS) continue;
      tab.charts = { ...tab.charts, [id]: { ...chart, tab: target.id, cells: rectAddr({ r1: shown.r1 + dRow, r2: shown.r2 + dRow, c1: shown.c1 + dCol, c2: shown.c2 + dCol }) } };
    }
  }
  // A list of what was in those cells goes with them.
  for (const tab of workbook.tabs) for (const [id, rule] of Object.entries(tab.rules ?? {})) {
    const shown = rule.t === 'list' && rule.from?.tab === source.id ? parseRange(rule.from.cells) : undefined;
    if (!shown || !within(shown, follow) || shown.r2 + dRow >= MAX_ROWS || shown.c2 + dCol >= MAX_COLS) continue;
    tab.rules = { ...tab.rules, [id]: { ...rule as Rule & { t: 'list' }, from: { tab: target.id, cells: rectAddr({ r1: shown.r1 + dRow, r2: shown.r2 + dRow, c1: shown.c1 + dCol, c2: shown.c2 + dCol }) } } };
  }
  const cells: Array<[number, number, Cell | undefined]> = [];
  for (let r = rect.r1; r <= rect.r2; r += 1) for (let c = rect.c1; c <= rect.c2; c += 1) {
    cells.push([r + dRow, c + dCol, source.cells[addr(r, c)]]);
    delete source.cells[addr(r, c)];
  }
  for (const [r, c, cell] of cells) setCell(target, r, c, cell);
}

export function copyClip(tab: Tab, range: Range, hidden?: Hidden): Clip {
  const { r1, r2, c1, c2 } = normalize(range);
  const cells: Array<Array<Cell | undefined>> = [];
  const rows: number[] = [];
  for (let r = r1; r <= r2; r += 1) {
    if (hidden?.has(r)) continue;
    rows.push(r);
    const row: Array<Cell | undefined> = [];
    for (let c = c1; c <= c2; c += 1) {
      const cell = tab.cells[addr(r, c)];
      row.push(cell ? JSON.parse(JSON.stringify(cell)) as Cell : undefined);
    }
    cells.push(row);
  }
  return { cells, from: { row: rows[0] ?? r1, col: c1 }, ...(rows.length < r2 - r1 + 1 ? { rows } : {}) };
}

// Fills a range from its first row (down) or first column (right).
export function fill(tab: Tab, range: Range, direction: 'down' | 'right', hidden?: Hidden) {
  const { r1, r2, c1, c2 } = normalize(range);
  if (direction === 'down') {
    for (let c = c1; c <= c2; c += 1) {
      const source = tab.cells[addr(r1, c)];
      for (let r = r1 + 1; r <= r2; r += 1) {
        if (hidden?.has(r)) continue;
        setCell(tab, r, c, source ? { v: isFormula(source.v) ? shiftFormula(source.v, r - r1, 0) : source.v, s: source.s } : undefined);
      }
    }
  } else {
    for (let r = r1; r <= r2; r += 1) {
      if (hidden?.has(r)) continue;
      const source = tab.cells[addr(r, c1)];
      for (let c = c1 + 1; c <= c2; c += 1) {
        setCell(tab, r, c, source ? { v: isFormula(source.v) ? shiftFormula(source.v, 0, c - c1) : source.v, s: source.s } : undefined);
      }
    }
  }
}
