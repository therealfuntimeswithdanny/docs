import { type Engine, exactText, isFormula, type Scalar, shiftFormula } from './engine.ts';
import { shownText, testOf } from './filters.ts';
import { displayOf, valueOf } from './format.ts';
import { addr, type CellStyle, colIndex, type ColorRule, type ListRule, MAX_LIST, parseRange, type Rect, rulesOf, type Workbook } from './model.ts';

// What a tab's rules come to: which cells have a list to pick from, and how
// cells look because of what's in them. Worked out for the cells that are
// drawn, and kept until something changes.

export type Item = { text: string; v: string };
export type Listed = { id: string; rule: ListRule; items: () => Item[] };
export type Rules = {
  list: (row: number, col: number) => Listed | undefined;
  // Whether what's in a cell isn't in its list.
  strays: (row: number, col: number) => boolean;
  look: (row: number, col: number) => CellStyle | undefined;
  any: boolean;
};

const within = (r: Rect, row: number, col: number) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2;
const mixed = (a: string, b: string, share: number) => `#${[1, 3, 5].map((i) => { const [x, y] = [a, b].map((hex) => parseInt(hex.slice(i, i + 2), 16)); return Math.round(x + (y - x) * share).toString(16).padStart(2, '0'); }).join('')}`;
const truthy = (v: Scalar) => v === true || (typeof v === 'number' && v !== 0) || (typeof v === 'string' && v.toUpperCase() === 'TRUE');

const known = new WeakMap<Engine, { version: number; tabs: Map<number, Rules> }>();
export function rulesFor(workbook: Workbook, tabIndex: number, engine: Engine): Rules {
  let kept = known.get(engine);
  if (!kept || kept.version !== engine.version) known.set(engine, kept = { version: engine.version, tabs: new Map() });
  let rules = kept.tabs.get(tabIndex);
  if (!rules) kept.tabs.set(tabIndex, rules = read(workbook, tabIndex, engine));
  return rules;
}

function read(workbook: Workbook, tabIndex: number, engine: Engine): Rules {
  const tab = workbook.tabs[tabIndex];
  const all = rulesOf(tab).map(([id, rule]) => ({ id, rule, rects: rule.cells.map((text) => parseRange(text)!) }));
  const textAt = (row: number, col: number) => shownText(engine.result(tabIndex, row, col), tab.cells[addr(row, col)]);

  const lists = all.flatMap(({ id, rule, rects }) => {
    if (rule.t !== 'list') return [];
    let items: Item[] | undefined;
    return [{ id, rule, rects, items: () => (items ??= itemsOf(rule, workbook, engine)), texts: undefined as Set<string> | undefined }];
  }).reverse();
  const listAt = (row: number, col: number) => lists.find(({ rects }) => rects.some((r) => within(r, row, col)));

  const looks = all.flatMap(({ rule, rects }) => (rule.t === 'color' ? [{ rects, look: lookOf(rule, rects) }] : []));
  function lookOf(rule: ColorRule, rects: Rect[]): (row: number, col: number) => CellStyle | undefined {
    const { op, look, on } = rule;
    const place = (row: number, col: number): [number, number] => [row, on ? colIndex(on) : col];
    // Every filled cell of the rule, down to the last one in use.
    const used = engine.extent(tabIndex);
    const each = (visit: (row: number, col: number) => void) => { for (const r of rects) for (let row = r.r1; row <= Math.min(r.r2, used.rows); row += 1) for (let col = r.c1; col <= Math.min(r.c2, used.cols); col += 1) if (tab.cells[addr(row, col)]) visit(row, col); };
    if (op === 'dup' || op === 'once') {
      let counts: Map<string, number> | undefined;
      const count = () => { const found = new Map<string, number>(); const seen = new Set<string>(); each((row, col) => { const [r, c] = place(row, col); const key = addr(r, c); if (seen.has(key)) return; seen.add(key); const text = textAt(r, c).toLowerCase(); if (text) found.set(text, (found.get(text) ?? 0) + 1); }); return found; };
      return (row, col) => { const text = textAt(...place(row, col)).toLowerCase(); counts ??= count(); return text && (op === 'dup') === ((counts.get(text) ?? 0) > 1) ? look : undefined; };
    }
    if (op === 'scale') {
      const [low, high] = [rule.colors![0], rule.colors![rule.colors!.length - 1]];
      const middle = rule.colors!.length > 2 ? rule.colors![1] : undefined;
      let ends: [number, number] | undefined;
      return (row, col) => {
        const value = engine.value(tabIndex, row, col);
        if (typeof value !== 'number') return undefined;
        if (!ends) { let [a, b] = [Infinity, -Infinity]; each((r, c) => { const v = engine.value(tabIndex, r, c); if (typeof v === 'number') { a = Math.min(a, v); b = Math.max(b, v); } }); ends = [a, b]; }
        const share = ends[1] > ends[0] ? (value - ends[0]) / (ends[1] - ends[0]) : 0.5;
        return { fill: middle ? share < 0.5 ? mixed(low, middle, share * 2) : mixed(middle, high, share * 2 - 1) : mixed(low, high, share) };
      };
    }
    // Written for the first cell, and moved along for the others.
    const [from] = rects;
    const worth = (text: string | undefined, row: number, col: number) => (text && isFormula(text) ? engine.formulaAt(tabIndex, row, col, shiftFormula(text, row - from.r1, col - from.c1)) : undefined);
    if (op === 'formula') return (row, col) => (truthy(worth(rule.a, row, col) ?? null) ? look : undefined);
    const plain = (text: string | undefined, row: number, col: number) => { const v = worth(text, row, col); return v === undefined ? text : typeof v === 'number' ? exactText(v) : v === null ? '' : String(v); };
    const moves = isFormula(rule.a ?? '') || isFormula(rule.b ?? '');
    const fixed = moves ? undefined : testOf({ op, a: rule.a, b: rule.b });
    return (row, col) => {
      const [r, c] = place(row, col);
      const cell = tab.cells[addr(r, c)];
      const test = fixed ?? testOf({ op, a: plain(rule.a, row, col), b: plain(rule.b, row, col) });
      return test(engine.result(tabIndex, r, c), cell) ? look : undefined;
    };
  }

  return {
    any: all.length > 0,
    list: listAt,
    strays: (row, col) => {
      const list = listAt(row, col);
      const cell = tab.cells[addr(row, col)];
      if (!list || !cell?.v) return false;
      list.texts ??= new Set(list.items().flatMap(({ text, v }) => [text.toLowerCase(), v.toLowerCase()]));
      const text = textAt(row, col).toLowerCase();
      return text !== '' && !list.texts.has(text) && !list.texts.has(cell.v.toLowerCase());
    },
    look: (row, col) => {
      let found: CellStyle | undefined;
      // The first rule that says something about a part of the look has it.
      for (const { rects, look } of looks) if (rects.some((r) => within(r, row, col))) { const more = look(row, col); if (more) found = found ? { ...more, ...found } : more; }
      return found;
    },
  };
}

// What there is to pick, once each: typed, or what's in some cells.
export function itemsOf(rule: ListRule, workbook: Workbook, engine: Engine): Item[] {
  if (rule.items) return rule.items.map((text) => ({ text, v: text }));
  const index = workbook.tabs.findIndex(({ id }) => id === rule.from?.tab);
  const rect = rule.from?.cells ? parseRange(rule.from.cells) : undefined;
  if (index < 0 || !rect) return [];
  const used = engine.extent(index);
  const items = new Map<string, Item>();
  for (let row = rect.r1; row <= Math.min(rect.r2, used.rows) && items.size < MAX_LIST; row += 1) for (let col = rect.c1; col <= Math.min(rect.c2, used.cols); col += 1) {
    const cell = workbook.tabs[index].cells[addr(row, col)];
    if (!cell) continue;
    const result = engine.result(index, row, col);
    const { text, error } = displayOf(result, cell.s);
    if (text && !error && !items.has(text)) items.set(text, { text, v: valueOf(result, cell).v });
  }
  return [...items.values()];
}
// The item someone meant by what they typed, whatever the capitals.
export const itemFor = (items: Item[], typed: string) => { const wanted = typed.trim().toLowerCase(); return items.find(({ text, v }) => text.toLowerCase() === wanted || v.toLowerCase() === wanted); };
