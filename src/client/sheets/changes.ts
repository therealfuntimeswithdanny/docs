import { adjustFormula, dropSheetInFormula, isFormula, renameSheetInFormula, shiftFormula } from './engine.ts';
import {
  addr, cleanFilter, cleanRule, type Filter, MAX_RULES, parseRange, type Rule, cleanChart, cleanChartParts, cleanLocks, cleanMerges, cleanStyle, cleanTabName, clearHiddenCells, colIndex, colName, isChartId, isLocked, lockRects, MAX_CHARTS, MAX_COL_WIDTH, MAX_COLS, MAX_ROWS, mergeRects,
  MIN_COL_WIDTH, parseAddr, parseRect, rectAddr, rectsOverlap, workbookFrom, type Cell, type CellStyle, type Chart, type Rect, type Tab, type Workbook,
} from './model.ts';
import { deleteTab, moveChart, moveFilter, moveRule, setRules, withRuleFormulas, moveLine, moveRect, moveRows, moveTab, renameTab, setCell, sortBlocker, structural, uniqueTabName } from './ops.ts';

// Changes to a spreadsheet as data, for editing it together (live.ts). Everyone
// applies the same changes in the same order, so what applying one does may
// depend on nothing but the spreadsheet, the change and whether its author owns
// the spreadsheet: no settings, no clock, nothing random.
//
// Tabs go by their id. Rows and columns go by number, so a change made before
// someone else's inserted a row is carried over that first (`over`).

export type Sheet = Workbook & { title: string };
// `null` takes a part of the formatting away.
export type StylePatch = { [K in keyof CellStyle]?: CellStyle[K] | null };
export type CellPatch = { v?: string; s?: StylePatch };
type Patch<T> = Record<string, T | null>;
// Where the cells a chart shows are is one thing: `tab` and `cells` go together.
export type ChartPatch = { [K in keyof Chart]?: Chart[K] | null };
export type TabPatch = {
  cols?: Patch<number>; rowKeys?: Patch<string>; colKeys?: Patch<string>;
  frozenRows?: number | null; frozenCols?: number | null; font?: string | null; size?: number | null;
  unmerge?: string[]; merge?: string[];
  locked?: boolean; locks?: string[];
  charts?: Patch<ChartPatch>;
  // All of it, or null for none.
  filter?: Filter | null;
  rules?: Patch<Rule>;
};
// `name` is what the tab is called at that point, which formulas know it by.
type Shift = { t: 'shift'; tab: string; name: string; axis: 'row' | 'col'; at: number; count: number };
// What's in `rows`, between two columns, goes in the order given.
type Sort = { t: 'sort'; tab: string; rows: number[]; c1: number; c2: number };
export type Op =
  | { t: 'title'; title: string }
  | { t: 'set'; tab: string; cells: Record<string, CellPatch> }
  | ({ t: 'tab'; tab: string } & TabPatch)
  | Shift | Sort
  // `after`: the tab before it, or null for the first place.
  | { t: 'add'; tab: Tab; after: string | null }
  | { t: 'remove'; tab: string; name: string }
  | { t: 'name'; tab: string; from: string; name: string }
  | { t: 'move'; tab: string; after: string | null };

export const MAX_TITLE = 500;
const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
// Cells and charts are shared with the original: they're replaced, never changed.
const cloneTab = (tab: Tab): Tab => ({
  ...tab, cells: { ...tab.cells },
  ...(tab.cols && { cols: { ...tab.cols } }), ...(tab.rowKeys && { rowKeys: { ...tab.rowKeys } }), ...(tab.colKeys && { colKeys: { ...tab.colKeys } }),
  ...(tab.merges && { merges: [...tab.merges] }), ...(tab.locks && { locks: [...tab.locks] }), ...(tab.charts && { charts: { ...tab.charts } }), ...(tab.rules && { rules: { ...tab.rules } }),
});
export const cloneSheet = (sheet: Sheet): Sheet => ({ ...sheet, tabs: sheet.tabs.map(cloneTab) });
export const sheetFrom = (value: unknown): Sheet => {
  const title = (value as { title?: unknown } | null)?.title;
  return { title: typeof title === 'string' ? title.slice(0, MAX_TITLE) : '', tabs: workbookFrom(value).tabs };
};

const opTab = (op: Op): string | undefined => (op.t === 'title' ? undefined : op.t === 'add' ? op.tab.id : op.tab);
const empty = (value: object | undefined) => !value || !Object.keys(value).length;
const formulasIn = (op: Op) => (op.t === 'set' ? op.cells : op.t === 'add' ? op.tab.cells : undefined);

// --- Applying ---

const NUMBERS = { frozenRows: 20, frozenCols: 10 } as const;

function patchKeys<T>(tab: Tab, field: 'cols' | 'rowKeys' | 'colKeys', patch: Patch<T> | undefined) {
  if (!patch) return;
  const next = { ...(tab[field] as Record<string, T> | undefined) };
  for (const [key, value] of Object.entries(patch)) if (value === null) delete next[key]; else next[key] = value;
  if (empty(next)) delete tab[field]; else (tab as Record<string, unknown>)[field] = next;
}

function patched(cell: Cell | undefined, patch: CellPatch): Cell {
  const s: Record<string, unknown> = { ...cell?.s };
  for (const [key, value] of Object.entries(patch.s ?? {})) if (value === null || value === undefined) delete s[key]; else s[key] = value;
  return { v: patch.v ?? cell?.v ?? '', ...(empty(s) ? {} : { s: s as CellStyle }) };
}

// Changes a tab's charts, and gives what came of it. One that's been deleted
// isn't made again by a change to part of it.
function patchCharts(tab: Tab, patch: Patch<ChartPatch> | undefined): Patch<ChartPatch> | undefined {
  const charts = { ...tab.charts };
  const done: Patch<ChartPatch> = {};
  for (const [id, parts] of Object.entries(patch ?? {})) {
    if (parts === null) { if (charts[id]) { delete charts[id]; done[id] = null; } continue; }
    const next = cleanChart({ ...charts[id], ...parts });
    if (!next || (!charts[id] && Object.keys(charts).length >= MAX_CHARTS)) continue;
    charts[id] = next;
    done[id] = parts;
  }
  if (empty(done)) return undefined;
  if (empty(charts)) delete tab.charts; else tab.charts = charts;
  return done;
}

const hidden = (merges: Rect[], row: number, col: number) => merges.some((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2 && (row !== m.r1 || col !== m.c1));

export type Applied = {
  // What was done, as it turned out: a name that was taken has another by now,
  // and what no longer makes sense was left out.
  ops: Op[];
  // Part of it was left out because only the owner may do that.
  denied: boolean;
};

// Changes the spreadsheet in place. `owner`: whether these are its owner's.
export function applyOps(sheet: Sheet, ops: Op[], owner = true): Applied {
  const applied: Applied = { ops: [], denied: false };
  for (const op of ops) {
    const done = applyOne(sheet, op, owner, applied);
    if (done) applied.ops.push(done);
  }
  return applied;
}

function applyOne(sheet: Sheet, op: Op, owner: boolean, applied: Applied): Op | undefined {
  const deny = () => { applied.denied = true; return undefined; };
  if (op.t === 'title') {
    if (sheet.title === op.title) return undefined;
    sheet.title = op.title;
    return op;
  }
  const place = (after: string | null) => { const at = sheet.tabs.findIndex((t) => t.id === after); return after === null ? 0 : at < 0 ? sheet.tabs.length : at + 1; };
  if (op.t === 'add') {
    if (sheet.tabs.some((t) => t.id === op.tab.id)) return undefined;
    const tab = copyOf(op.tab);
    if (!owner) { delete tab.locked; delete tab.locks; }
    tab.name = uniqueTabName(sheet, tab.name);
    sheet.tabs.splice(place(op.after), 0, tab);
    return { ...op, tab: copyOf(tab) };
  }
  const index = sheet.tabs.findIndex((t) => t.id === op.tab);
  const tab = sheet.tabs[index];
  if (!tab) return undefined;
  const locks = owner ? [] : lockRects(tab);
  const shut = !owner && Boolean(tab.locked);
  switch (op.t) {
    case 'move': {
      if (op.after === op.tab) return undefined;
      const rest = sheet.tabs.filter((t) => t !== tab);
      const at = rest.findIndex((t) => t.id === op.after);
      moveTab(sheet, index, op.after === null ? 0 : at < 0 ? rest.length : at + 1);
      return sheet.tabs[index] === tab ? undefined : op;
    }
    case 'name': {
      if (shut) return deny();
      const from = tab.name;
      const name = renameTab(sheet, index, op.name);
      return name === from ? undefined : { ...op, from, name };
    }
    case 'remove':
      // The last one stays, whoever deletes the others.
      if (sheet.tabs.length < 2) return undefined;
      if (shut || locks.length) return deny();
      deleteTab(sheet, index);
      return { ...op, name: tab.name };
    case 'shift': {
      const { axis, at, count } = op;
      const [from, to] = axis === 'row' ? ['r1', 'r2'] as const : ['c1', 'c2'] as const;
      // Around protected cells rows come and go; they're never taken out or split.
      if (shut || locks.some((r) => (count > 0 ? at > r[from] && at <= r[to] : at <= r[to] && at - count > r[from]))) return deny();
      structural(sheet, index, axis, at, count);
      return { ...op, name: tab.name };
    }
    case 'sort': {
      const range = { r1: Math.min(...op.rows), r2: Math.max(...op.rows), c1: op.c1, c2: op.c2 };
      if (sortBlocker(tab, range)) return undefined;
      if (shut || locks.some((r) => rectsOverlap(r, range))) return deny();
      moveRows(tab, op.rows, op.c1, op.c2);
      return op;
    }
    case 'set': {
      if (shut) return deny();
      const merges = mergeRects(tab);
      const cells: Record<string, CellPatch> = {};
      for (const [key, patch] of Object.entries(op.cells)) {
        const p = parseAddr(key)!;
        if (hidden(merges, p.row, p.col)) continue;
        if (locks.length && isLocked(tab, p.row, p.col)) { deny(); continue; }
        setCell(tab, p.row, p.col, patched(tab.cells[key], patch));
        cells[key] = patch;
      }
      return empty(cells) ? undefined : { ...op, cells };
    }
    case 'tab': {
      const { locked, locks: blocks, charts: parts, filter, rules, ...rest } = op;
      if (shut) return deny();
      if (!owner && (locked !== undefined || blocks !== undefined)) deny();
      const free = (text: string) => { const rect = parseRect(text)!; if (!locks.some((r) => rectsOverlap(r, rect))) return true; deny(); return false; };
      const done = { ...rest, ...(rest.merge ? { merge: rest.merge.filter(free) } : {}), ...(rest.unmerge ? { unmerge: rest.unmerge.filter(free) } : {}), ...(owner && locked !== undefined ? { locked } : {}), ...(owner && blocks ? { locks: blocks } : {}) };
      patchKeys(tab, 'cols', done.cols);
      patchKeys(tab, 'rowKeys', done.rowKeys);
      patchKeys(tab, 'colKeys', done.colKeys);
      for (const field of ['frozenRows', 'frozenCols', 'font', 'size'] as const) {
        const value = done[field];
        if (value === null) delete tab[field]; else if (value !== undefined) (tab as Record<string, unknown>)[field] = value;
      }
      if (done.merge || done.unmerge) {
        const added = (done.merge ?? []).map((text) => parseRect(text)!);
        const kept = mergeRects(tab).filter((m) => !done.unmerge?.includes(rectAddr(m)) && !added.some((r) => rectsOverlap(r, m)));
        const merges = cleanMerges([...kept, ...added].map(rectAddr));
        if (merges) { tab.merges = merges; clearHiddenCells(tab); } else delete tab.merges;
      }
      const charts = patchCharts(tab, parts);
      if (done.locked !== undefined) { if (done.locked) tab.locked = true; else delete tab.locked; }
      if (done.locks) { const kept = cleanLocks(done.locks); if (kept) tab.locks = kept; else delete tab.locks; }
      if (filter === null) delete tab.filter; else if (filter) tab.filter = filter;
      const ruled: Patch<Rule> = {};
      for (const [id, rule] of Object.entries(rules ?? {})) {
        const was = tab.rules?.[id];
        if ((!was && !rule) || (!was && Object.keys(tab.rules ?? {}).length >= MAX_RULES)) continue;
        if ([was, rule].some((one) => one?.cells.some((text) => locks.some((r) => rectsOverlap(r, parseRange(text)!))))) { deny(); continue; }
        const { [id]: _was, ...others } = tab.rules ?? {};
        setRules(tab, Object.entries(rule ? { ...others, [id]: rule } : others));
        ruled[id] = rule;
      }
      return { ...done, ...(charts ? { charts } : {}), ...(filter === undefined ? {} : { filter }), ...(empty(ruled) ? {} : { rules: ruled }) };
    }
    default: return undefined;
  }
}

// --- Finding out what changed ---

function patchOf<T>(before: Record<string, T> | undefined, after: Record<string, T> | undefined): Patch<T> | undefined {
  const patch: Patch<T> = {};
  for (const key of Object.keys(before ?? {})) if (!after || !(key in after)) patch[key] = null;
  for (const [key, value] of Object.entries(after ?? {})) if (before?.[key] !== value) patch[key] = value;
  return empty(patch) ? undefined : patch;
}

function chartsPatch(before: Tab['charts'], after: Tab['charts']): Patch<ChartPatch> | undefined {
  if (before === after) return undefined;
  const patch: Patch<ChartPatch> = {};
  for (const id of Object.keys(before ?? {})) if (!after?.[id]) patch[id] = null;
  for (const [id, chart] of Object.entries(after ?? {})) {
    const was = before?.[id];
    if (was === chart) continue;
    const parts = patchOf<unknown>(was && { ...was, colors: String(was.colors ?? '') }, { ...chart, colors: String(chart.colors ?? '') }) as ChartPatch | undefined;
    if (!parts) continue;
    if ('colors' in parts) { if (chart.colors) parts.colors = [...chart.colors]; else if (was) parts.colors = null; else delete parts.colors; }
    if ('tab' in parts || 'cells' in parts) Object.assign(parts, { tab: chart.tab, cells: chart.cells });
    patch[id] = parts;
  }
  return empty(patch) ? undefined : patch;
}

function cellPatch(before: Cell | undefined, after: Cell | undefined): CellPatch | undefined {
  const s = patchOf(before?.s as Record<string, unknown> | undefined, after?.s as Record<string, unknown> | undefined) as StylePatch | undefined;
  const v = (before?.v ?? '') === (after?.v ?? '') ? undefined : after?.v ?? '';
  return v === undefined && !s ? undefined : { ...(v === undefined ? {} : { v }), ...(s ? { s } : {}) };
}

// The changes that make one spreadsheet into another. Inserted, deleted and
// sorted rows come out as every cell they moved, so whoever knows that's what
// happened says so instead.
export function diff(before: Sheet, after: Sheet): Op[] {
  // Copied once there's something to apply: mostly only cells have changed.
  let now = before;
  const ops: Op[] = [];
  const add = (op: Op) => { if (now === before) now = cloneSheet(before); applyOps(now, [op]); ops.push(op); };
  if (before.title !== after.title) add({ t: 'title', title: after.title });
  // New ones first, as one always has to stay. Their names may be in use until
  // the old ones are gone, and changing places takes a second round.
  after.tabs.forEach((tab, i) => { if (!now.tabs.some((t) => t.id === tab.id)) add({ t: 'add', tab: copyOf(tab), after: after.tabs[i - 1]?.id ?? null }); });
  for (const tab of [...now.tabs]) if (!after.tabs.some((t) => t.id === tab.id)) add({ t: 'remove', tab: tab.id, name: tab.name });
  for (let round = 0; round < 3; round += 1) {
    for (const { id, name } of after.tabs) {
      const from = now.tabs.find((t) => t.id === id)!.name;
      if (from !== name) add({ t: 'name', tab: id, from, name });
    }
  }
  after.tabs.forEach((tab, i) => { if (now.tabs[i].id !== tab.id) add({ t: 'move', tab: tab.id, after: after.tabs[i - 1]?.id ?? null }); });
  for (const tab of after.tabs) {
    const old = () => now.tabs.find((t) => t.id === tab.id)!;
    const was = old();
    const patch: TabPatch = {};
    for (const field of ['cols', 'rowKeys', 'colKeys'] as const) { const p = patchOf<unknown>(was[field], tab[field]); if (p) (patch as Record<string, unknown>)[field] = p; }
    for (const field of ['frozenRows', 'frozenCols', 'font', 'size'] as const) if (was[field] !== tab[field]) (patch as Record<string, unknown>)[field] = tab[field] ?? null;
    const gone = (was.merges ?? []).filter((m) => !tab.merges?.includes(m));
    const made = (tab.merges ?? []).filter((m) => !was.merges?.includes(m));
    if (gone.length) patch.unmerge = gone;
    if (made.length) patch.merge = made;
    if (Boolean(was.locked) !== Boolean(tab.locked)) patch.locked = Boolean(tab.locked);
    if ((was.locks ?? []).join() !== (tab.locks ?? []).join()) patch.locks = tab.locks ?? [];
    const charts = chartsPatch(was.charts, tab.charts);
    if (charts) patch.charts = charts;
    if (was.filter !== tab.filter && JSON.stringify(cleanFilter(was.filter)) !== JSON.stringify(cleanFilter(tab.filter))) patch.filter = cleanFilter(tab.filter) ?? null;
    if (was.rules !== tab.rules) {
      const rules: Patch<Rule> = {};
      for (const id of Object.keys(was.rules ?? {})) if (!tab.rules?.[id]) rules[id] = null;
      for (const [id, rule] of Object.entries(tab.rules ?? {})) if (was.rules?.[id] !== rule && JSON.stringify(sorted(was.rules?.[id])) !== JSON.stringify(sorted(rule))) rules[id] = rule;
      if (!empty(rules)) patch.rules = rules;
    }
    if (!empty(patch)) add({ t: 'tab', tab: tab.id, ...patch });
    const { cells: from } = old();
    const cells: Record<string, CellPatch> = {};
    const compare = (key: string) => { const p = from[key] === tab.cells[key] ? undefined : cellPatch(from[key], tab.cells[key]); if (p) cells[key] = p; };
    for (const key in from) compare(key);
    for (const key in tab.cells) if (!(key in from)) compare(key);
    // Nothing after this looks at the cells of this tab again.
    if (!empty(cells)) ops.push({ t: 'set', tab: tab.id, cells });
  }
  return ops;
}

// The changes that lead from one to the other, given what's known to have
// happened: rows inserted, deleted or sorted.
export function changesBetween(before: Sheet, after: Sheet, known: Op[] = []): Op[] {
  if (!known.length) return diff(before, after);
  const now = cloneSheet(before);
  const { ops } = applyOps(now, known);
  return [...ops, ...diff(now, after)];
}

const slotsOf = (rows: number[]) => [...rows].sort((a, b) => a - b);

// What takes these changes back, once made: `after` is how that left it.
export function inverse(ops: Op[], before: Sheet, after: Sheet): Op[] {
  const now = ops.some((op) => op.t === 'shift' || op.t === 'sort') ? cloneSheet(after) : after;
  const back: Op[] = [];
  for (const op of [...ops].reverse()) {
    if (op.t !== 'shift' && op.t !== 'sort') continue;
    const tab = now.tabs.find((t) => t.id === op.tab);
    if (!tab) continue;
    const slots = op.t === 'sort' ? slotsOf(op.rows) : [];
    const from = op.t === 'sort' ? new Map(op.rows.map((row, i) => [row, slots[i]])) : undefined;
    const undone: Op = op.t === 'shift' ? { ...op, name: tab.name, count: -op.count } : { ...op, rows: slots.map((slot) => from!.get(slot)!) };
    back.push(...applyOps(now, [undone]).ops);
  }
  return [...back, ...diff(now, before)];
}

// --- Carrying one change over another ---

const NO_TAB = '\u0000';

// The rules a change makes, or a tab it adds has, changed. One that's gone
// after is taken away.
function withRules(op: Op, change: (rule: Rule | null, own: string) => Rule | null | undefined): Op {
  if (op.t === 'tab' && op.rules) return { ...op, rules: Object.fromEntries(Object.entries(op.rules).map(([id, rule]) => [id, change(rule, NO_TAB) ?? null])) };
  if (op.t !== 'add' || !op.tab.rules) return op;
  const tab = { ...op.tab };
  setRules(tab, Object.entries(op.tab.rules).map(([id, rule]) => [id, change(rule, op.tab.name) ?? undefined]));
  return { ...op, tab };
}

// Every formula a change writes, rewritten.
function withFormulas(given: Op, rewrite: (formula: string, own: string) => string): Op {
  const op = withRules(given, (rule, own) => rule && withRuleFormulas(rule, (formula) => rewrite(formula, own)));
  if (op.t !== 'set' && op.t !== 'add') return op;
  const own = op.t === 'add' ? op.tab.name : NO_TAB;
  let touched = false;
  const cells: Record<string, CellPatch> = {};
  for (const [key, cell] of Object.entries(formulasIn(op)!)) {
    const v = cell.v !== undefined && isFormula(cell.v) ? rewrite(cell.v, own) : cell.v;
    touched ||= v !== cell.v;
    cells[key] = v === cell.v ? cell : { ...cell, v };
  }
  if (!touched) return op;
  return op.t === 'set' ? { ...op, cells } : { ...op, tab: { ...op.tab, cells: cells as Record<string, Cell> } };
}

function keyed<T>(patch: Patch<T> | undefined, move: (key: string) => string | undefined): Patch<T> | undefined {
  if (!patch) return undefined;
  const next = Object.fromEntries(Object.entries(patch).flatMap(([key, value]) => { const to = move(key); return to === undefined ? [] : [[to, value]]; }));
  return empty(next) ? undefined : next;
}
const rects = (list: string[] | undefined, move: (rect: Rect) => Rect | undefined, single = false) => list?.flatMap((text) => {
  const [a, b] = text.split(':').map((part) => parseAddr(part)!);
  const rect = move({ r1: a.row, c1: a.col, r2: b.row, c2: b.col });
  return rect && (single || rect.r1 !== rect.r2 || rect.c1 !== rect.c2) ? [rectAddr(rect)] : [];
});
const without = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

// `op`, made without knowing of `by`, as it should be once `by` has happened.
// `first`: `op` comes before `by` in the end, which settles who's on top when
// both insert at the same place.
function overOne(op: Op, by: Op, first: boolean): Op[] {
  switch (by.t) {
    case 'name': {
      const next = withFormulas(op, (formula) => renameSheetInFormula(formula, by.from, by.name));
      if (opTab(op) !== by.tab) return [next];
      return [next.t === 'shift' || next.t === 'remove' ? { ...next, name: by.name } : next.t === 'name' ? { ...next, from: by.name } : next];
    }
    case 'remove':
      return op.t !== 'add' && opTab(op) === by.tab ? [] : [withFormulas(op, (formula) => dropSheetInFormula(formula, by.name))];
    case 'shift': return overShift(op, by, first);
    case 'sort': return overSort(op, by);
    default: return [op];
  }
}

function overShift(op: Op, by: Shift, first: boolean): Op[] {
  const { axis, at, count } = by;
  const here = opTab(op) === by.tab && op.t !== 'add';
  const chartsMoved = <T extends ChartPatch | null>(charts: Record<string, T> | undefined) => charts && Object.fromEntries(Object.entries(charts).map(([id, chart]) => [id, chart && moveChart(chart as Partial<Chart>, here, chart.tab === by.tab, axis, at, count)])) as Record<string, T>;
  const moved = op.t === 'tab' && op.charts ? { ...op, charts: chartsMoved(op.charts) } : op.t === 'add' && op.tab.charts ? { ...op, tab: { ...op.tab, charts: chartsMoved(op.tab.charts) } } : op;
  // Rules have more than formulas to move, and all of it is done at once.
  const shift = { tab: by.name, axis, at, count };
  const ruled = withRules(moved, (rule, own) => rule && moveRule(rule, { here, own: here ? by.name : own, tabId: by.tab }, shift));
  const formulas = withFormulas(moved, (formula, own) => adjustFormula(formula, here ? by.name : own, shift));
  const next = formulas.t === 'tab' && ruled.t === 'tab' && ruled.rules ? { ...formulas, rules: ruled.rules } : formulas.t === 'add' && ruled.t === 'add' && ruled.tab.rules ? { ...formulas, tab: { ...formulas.tab, rules: ruled.tab.rules } } : formulas;
  if (!here) return [next];
  const line = (index: number) => moveLine(index, axis, at, count);
  const cell = (key: string) => {
    const p = parseAddr(key)!;
    const to = line(axis === 'row' ? p.row : p.col);
    return to === undefined ? undefined : axis === 'row' ? addr(to, p.col) : addr(p.row, to);
  };
  const block = (rect: Rect) => moveRect(rect, axis, at, count);
  switch (next.t) {
    case 'set': {
      const cells = keyed(next.cells, cell) as Record<string, CellPatch> | undefined;
      return cells ? [{ ...next, cells }] : [];
    }
    case 'tab': {
      const number = (key: string) => { const to = line(Number(key)); return to === undefined ? undefined : String(to); };
      return [without({
        ...next,
        ...(axis === 'row' ? { rowKeys: keyed(next.rowKeys, number) } : { colKeys: keyed(next.colKeys, number), cols: keyed(next.cols, (key) => { const to = line(colIndex(key)); return to === undefined ? undefined : colName(to); }) }),
        merge: rects(next.merge, block), unmerge: rects(next.unmerge, block), locks: rects(next.locks, block, true),
        ...(next.filter ? { filter: moveFilter(next.filter, axis, at, count) ?? null } : {}),
      })];
    }
    case 'sort': {
      if (axis === 'row') {
        const rows = next.rows.flatMap((row) => line(row) ?? []);
        return rows.length > 1 ? [{ ...next, rows }] : [];
      }
      const rect = block({ r1: 0, r2: 0, c1: next.c1, c2: next.c2 });
      return rect ? [{ ...next, c1: rect.c1, c2: rect.c2 }] : [];
    }
    case 'shift': {
      if (next.axis !== axis) return [next];
      if (next.count > 0) {
        const to = next.at === at ? (count > 0 && !first ? at + count : at) : next.at < at ? next.at : Math.max(at, next.at + count);
        return to < (axis === 'row' ? MAX_ROWS : MAX_COLS) ? [{ ...next, at: to }] : [];
      }
      const end = next.at - next.count;
      // Rows added in the middle of those being deleted stay.
      if (count > 0 && at > next.at && at < end) return [{ ...next, at: at + count, count: at - end }, { ...next, count: next.at - at }];
      const left = moveRect(axis === 'row' ? { r1: next.at, r2: end - 1, c1: 0, c2: 0 } : { r1: 0, r2: 0, c1: next.at, c2: end - 1 }, axis, at, count);
      if (!left) return [];
      const [a, b] = axis === 'row' ? [left.r1, left.r2] : [left.c1, left.c2];
      return [{ ...next, at: a, count: a - b - 1 }];
    }
    default: return [next];
  }
}

function overSort(op: Op, by: Sort): Op[] {
  if (opTab(op) !== by.tab) return [op];
  const slots = slotsOf(by.rows);
  const places = new Map(by.rows.map((row, i) => [row, slots[i]]));
  const to = (row: number) => places.get(row) ?? row;
  if (op.t === 'sort') return op.c1 <= by.c2 && by.c1 <= op.c2 ? [{ ...op, rows: op.rows.map(to) }] : [op];
  if (op.t === 'tab') return [without({ ...op, ...(by.c1 === 0 ? { rowKeys: keyed(op.rowKeys, (key) => String(to(Number(key)))) } : {}) })];
  if (op.t !== 'set') return [op];
  const cells: Record<string, CellPatch> = {};
  for (const [key, patch] of Object.entries(op.cells)) {
    const p = parseAddr(key)!;
    const row = p.col >= by.c1 && p.col <= by.c2 ? to(p.row) : p.row;
    cells[addr(row, p.col)] = row !== p.row && patch.v !== undefined && isFormula(patch.v) ? { ...patch, v: shiftFormula(patch.v, row - p.row, 0) } : patch;
  }
  return [{ ...op, cells }];
}

const STILL = new Set<Op['t']>(['title', 'set', 'tab', 'add', 'move']);

// Two lists of changes made on the same spreadsheet, one of which (`by`) came
// first: each as it is on top of the other.
export function over(ops: Op[], by: Op[]): [Op[], Op[]] {
  // Nothing in either moves anything, as when people type in different cells.
  if (ops.every((op) => STILL.has(op.t)) && by.every((op) => STILL.has(op.t))) return [ops, by];
  const done: Op[] = [];
  let carried = by;
  for (const op of ops) {
    let mine = [op];
    const next: Op[] = [];
    for (const b of carried) {
      if (mine.length === 1) {
        next.push(...overOne(b, mine[0], true));
        mine = overOne(mine[0], b, false);
      } else {
        const [m, rest] = over(mine, [b]);
        mine = m;
        next.push(...rest);
      }
    }
    done.push(...mine);
    carried = next;
  }
  return [done, carried];
}

// --- Places ---

export type Place = { tab: string; row: number; col: number };
const clamp = (n: number, max: number) => Math.max(0, Math.min(max - 1, n));

// Where a cell is after these changes, or undefined if it was deleted. Sorting
// takes it along when `content` is what matters rather than the spot.
export function carry(ops: Op[], place: Place, content = false): Place | undefined {
  let { row, col } = place;
  for (const op of ops) {
    if (opTab(op) !== place.tab) continue;
    if (op.t === 'remove') return undefined;
    if (op.t === 'shift') {
      const to = moveLine(op.axis === 'row' ? row : col, op.axis, op.at, op.count);
      if (to === undefined) return undefined;
      if (op.axis === 'row') row = to; else col = to;
    }
    if (op.t === 'sort' && content && col >= op.c1 && col <= op.c2) { const i = op.rows.indexOf(row); if (i >= 0) row = slotsOf(op.rows)[i]; }
  }
  return { ...place, row, col };
}

// The same for a corner of a selection: next to where it was, if that's gone.
export function carryNear(ops: Op[], place: Place): Place | undefined {
  let { row, col } = place;
  for (const op of ops) {
    if (opTab(op) !== place.tab) continue;
    if (op.t === 'remove') return undefined;
    if (op.t !== 'shift') continue;
    const [n, max] = op.axis === 'row' ? [row, MAX_ROWS] : [col, MAX_COLS];
    const to = clamp(moveLine(n, op.axis, op.at, op.count) ?? op.at, max);
    if (op.axis === 'row') row = to; else col = to;
  }
  return { ...place, row, col };
}

// The cells these changes wrote to, where they are once all of them are made.
export function written(ops: Op[], most = Infinity): Place[] {
  const found: Place[] = [];
  ops.forEach((op, i) => {
    if (op.t !== 'set') return;
    for (const key of Object.keys(op.cells)) {
      if (found.length >= most) return;
      const at = carry(ops.slice(i + 1), { tab: op.tab, ...parseAddr(key)! }, true);
      if (at) found.push(at);
    }
  });
  return found;
}

// --- Reading what someone sent ---

const whole = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 32;
const after = (value: unknown): value is string | null => value === null || id(value);

function cleanPatch<T>(value: unknown, ok: (key: string, value: unknown) => boolean): Patch<T> | undefined {
  if (!isObject(value)) return undefined;
  const kept = Object.fromEntries(Object.entries(value).filter(([key, v]) => ok(key, v)));
  return empty(kept) ? undefined : kept as Patch<T>;
}

// What a chart can do without can be taken away.
const CHART_EXTRAS: Array<keyof Chart> = ['title', 'heads', 'names', 'byRow', 'noKey', 'values', 'stacked', 'smooth', 'colors'];
function cleanCharts(value: unknown): Patch<ChartPatch> | undefined {
  if (!isObject(value)) return undefined;
  const kept = Object.entries(value).flatMap(([key, raw]): Array<[string, ChartPatch | null]> => {
    if (!isChartId(key) || (raw !== null && !isObject(raw))) return [];
    if (raw === null) return [[key, null]];
    const parts = { ...cleanChartParts(raw), ...Object.fromEntries(CHART_EXTRAS.filter((field) => raw[field] === null).map((field) => [field, null])) };
    return empty(parts) ? [] : [[key, parts]];
  });
  return kept.length ? Object.fromEntries(kept) : undefined;
}

// Whatever isn't a change anyone could have made here is left out. It ends up in
// everyone's page, styles included, so nothing is taken as it comes.
export function opsFrom(value: unknown): Op[] {
  return (Array.isArray(value) ? value : []).flatMap((raw): Op[] => {
    if (!isObject(raw)) return [];
    if (raw.t === 'title') return typeof raw.title === 'string' ? [{ t: 'title', title: raw.title.slice(0, MAX_TITLE) }] : [];
    if (raw.t === 'add') {
      if (!isObject(raw.tab) || !id(raw.tab.id) || !after(raw.after)) return [];
      return [{ t: 'add', tab: workbookFrom({ tabs: [raw.tab] }).tabs[0], after: raw.after }];
    }
    const { tab } = raw;
    if (!id(tab)) return [];
    const line = (key: string, max: number) => /^\d{1,5}$/.test(key) && String(Number(key)) === key && Number(key) < max;
    switch (raw.t) {
      case 'move': return after(raw.after) ? [{ t: 'move', tab, after: raw.after }] : [];
      case 'remove': return [{ t: 'remove', tab, name: String(raw.name) }];
      case 'name': return typeof raw.name === 'string' ? [{ t: 'name', tab, from: String(raw.from), name: cleanTabName(raw.name) }] : [];
      case 'shift': {
        const max = raw.axis === 'row' ? MAX_ROWS : MAX_COLS;
        if ((raw.axis !== 'row' && raw.axis !== 'col') || !whole(raw.at, 0, max - 1) || !whole(raw.count, -max, max) || !raw.count) return [];
        return [{ t: 'shift', tab, name: String(raw.name), axis: raw.axis, at: raw.at, count: raw.count }];
      }
      case 'sort': {
        const { rows, c1, c2 } = raw;
        if (!Array.isArray(rows) || rows.length < 2 || !rows.every((r) => whole(r, 0, MAX_ROWS - 1)) || new Set(rows).size !== rows.length) return [];
        return whole(c1, 0, MAX_COLS - 1) && whole(c2, c1, MAX_COLS - 1) ? [{ t: 'sort', tab, rows: rows as number[], c1, c2 }] : [];
      }
      case 'set': {
        const cells: Record<string, CellPatch> = {};
        for (const [key, patch] of Object.entries(isObject(raw.cells) ? raw.cells : {})) {
          const p = parseAddr(key);
          if (!p || !isObject(patch)) continue;
          const s: Record<string, unknown> = {};
          for (const [name, part] of Object.entries(isObject(patch.s) ? patch.s : {})) {
            const kept = part === null ? null : (cleanStyle({ [name]: part }) as Record<string, unknown> | undefined)?.[name];
            if (kept !== undefined) s[name] = kept;
          }
          const v = typeof patch.v === 'string' ? patch.v : undefined;
          if (v !== undefined || !empty(s)) cells[addr(p.row, p.col)] = { ...(v === undefined ? {} : { v }), ...(empty(s) ? {} : { s: s as StylePatch }) };
        }
        return empty(cells) ? [] : [{ t: 'set', tab, cells }];
      }
      case 'tab': {
        const one = (field: keyof typeof NUMBERS) => (raw[field] === null || whole(raw[field], 1, NUMBERS[field]) ? { [field]: raw[field] } : {});
        const [font, size] = [raw.font === null ? null : cleanStyle({ font: raw.font })?.font, raw.size === null ? null : cleanStyle({ size: raw.size })?.size];
        const list = (value: unknown) => (Array.isArray(value) ? value.flatMap((text) => { const rect = typeof text === 'string' ? parseRect(text) : undefined; return rect ? [rectAddr(rect)] : []; }) : undefined);
        const text = (v: unknown) => v === null || (typeof v === 'string' && v.length <= 80);
        return [without<Op>({
          t: 'tab', tab, ...one('frozenRows'), ...one('frozenCols'), font, size, merge: list(raw.merge), unmerge: list(raw.unmerge),
          cols: cleanPatch<number>(raw.cols, (key, v) => /^[A-Z]{1,3}$/.test(key) && colIndex(key) < MAX_COLS && (v === null || whole(v, MIN_COL_WIDTH, MAX_COL_WIDTH))),
          rowKeys: cleanPatch<string>(raw.rowKeys, (key, v) => line(key, MAX_ROWS) && text(v)),
          colKeys: cleanPatch<string>(raw.colKeys, (key, v) => line(key, MAX_COLS) && text(v)),
          locked: typeof raw.locked === 'boolean' ? raw.locked : undefined,
          locks: Array.isArray(raw.locks) ? cleanLocks(raw.locks) ?? [] : undefined,
          charts: cleanCharts(raw.charts),
          filter: raw.filter === null ? null : cleanFilter(raw.filter),
          rules: isObject(raw.rules) ? Object.fromEntries(Object.entries(raw.rules).flatMap(([key, one]) => { const rule = one === null ? null : cleanRule(one); return isChartId(key) && rule !== undefined ? [[key, rule]] : []; })) : undefined,
        })];
      }
      default: return [];
    }
  });
}

// --- Telling whether two pages have the same ---

const sorted = (value: unknown): unknown => (Array.isArray(value) ? value.map(sorted) : isObject(value) ? Object.keys(value).sort().map((key) => [key, sorted(value[key])]) : value);

// The same for the same contents, however they came about.
export function sumOf(sheet: Sheet): string {
  const text = JSON.stringify(sorted(sheet));
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b) + i | 0;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

// A copied or cut block: where its cells are after these changes, with its
// formulas still meaning the same ones. Undefined when it isn't one block any more.
type Block = Array<Array<Cell | undefined>>;
export function carryCells(ops: Op[], tab: string, from: { row: number; col: number }, cells: Block): { from: { row: number; col: number }; cells: Block } | undefined {
  if (!ops.some((op) => opTab(op) === tab || !STILL.has(op.t))) return { from, cells };
  const first = carry(ops, { tab, ...from }, true);
  if (!first) return undefined;
  for (let i = 0; i < cells.length; i += 1) {
    for (let j = 0; j < cells[i].length; j += 1) {
      const at = carry(ops, { tab, row: from.row + i, col: from.col + j }, true);
      if (!at || at.row !== first.row + i || at.col !== first.col + j) return undefined;
    }
  }
  const typed: Record<string, { v: string }> = {};
  cells.forEach((row, i) => row.forEach((cell, j) => { if (cell) typed[addr(from.row + i, from.col + j)] = { v: cell.v }; }));
  const now = new Map(over([{ t: 'set', tab, cells: typed }], ops)[0].flatMap((op) => (op.t === 'set' ? Object.entries(op.cells) : [])));
  return {
    from: { row: first.row, col: first.col },
    cells: cells.map((row, i) => row.map((cell, j) => cell && { ...cell, v: now.get(addr(first.row + i, first.col + j))?.v ?? cell.v })),
  };
}
