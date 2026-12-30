import {
  type Anim, boundsOf, type Box, type Cell, fixSpans, type Item, MAX_TABLE, newId, type Slide, type TableItem, unionOf,
} from './model.ts';

// Changes to the things on a slide that don't need a screen: lining up,
// stacking, grouping, copying, and the rows and columns of a table.

type Ids = ReadonlySet<string>;
const r = Math.round;

// --- Lining up ---
export type AlignTo = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
// Things in one group move as one.
const units = (items: Item[], ids: Ids): Item[][] => {
  const out = new Map<string, Item[]>();
  for (const item of items) if (ids.has(item.id) && !item.locked) { const key = item.group ? `g${item.group}` : item.id; out.set(key, [...(out.get(key) ?? []), item]); }
  return [...out.values()];
};
const boxOf = (items: Item[]) => unionOf(items.map(boundsOf));
const moved = (items: Item[], by: Map<string, [number, number]>) => items.map((item) => {
  const d = by.get(item.id);
  if (!d || (!d[0] && !d[1])) return item;
  const next = { ...item, x: r(item.x + d[0]), y: r(item.y + d[1]) } as Item;
  delete next.inherit;
  return next;
});

// One thing lines up with the slide, several with each other.
export function aligned(items: Item[], ids: Ids, to: AlignTo, page: { w: number; h: number }): Item[] {
  const parts = units(items, ids);
  const frame: Box = parts.length > 1 ? boxOf(parts.flat()) : { x: 0, y: 0, ...page };
  const by = new Map<string, [number, number]>();
  for (const part of parts) {
    const box = boxOf(part);
    const dx = to === 'left' ? frame.x - box.x : to === 'right' ? frame.x + frame.w - box.x - box.w : to === 'center' ? frame.x + frame.w / 2 - box.x - box.w / 2 : 0;
    const dy = to === 'top' ? frame.y - box.y : to === 'bottom' ? frame.y + frame.h - box.y - box.h : to === 'middle' ? frame.y + frame.h / 2 - box.y - box.h / 2 : 0;
    for (const item of part) by.set(item.id, [dx, dy]);
  }
  return moved(items, by);
}
export function centered(items: Item[], ids: Ids, axis: 'x' | 'y', page: { w: number; h: number }): Item[] {
  const parts = units(items, ids).flat();
  if (!parts.length) return items;
  const box = boxOf(parts);
  const d: [number, number] = axis === 'x' ? [page.w / 2 - box.x - box.w / 2, 0] : [0, page.h / 2 - box.y - box.h / 2];
  return moved(items, new Map(parts.map((item) => [item.id, d])));
}
// The same room between each: the first and last stay.
export function distributed(items: Item[], ids: Ids, axis: 'x' | 'y'): Item[] {
  const parts = units(items, ids).map((part) => ({ part, box: boxOf(part) }));
  if (parts.length < 3) return items;
  const size = axis === 'x' ? 'w' : 'h';
  parts.sort((a, b) => a.box[axis] - b.box[axis]);
  const [first, last] = [parts[0].box, parts[parts.length - 1].box];
  const gap = (last[axis] + last[size] - first[axis] - parts.reduce((sum, { box }) => sum + box[size], 0)) / (parts.length - 1);
  let at = first[axis];
  const by = new Map<string, [number, number]>();
  for (const { part, box } of parts) {
    const d = at - box[axis];
    for (const item of part) by.set(item.id, axis === 'x' ? [d, 0] : [0, d]);
    at += box[size] + gap;
  }
  return moved(items, by);
}

// --- Front to back ---
export function ordered(items: Item[], ids: Ids, to: 'front' | 'forward' | 'backward' | 'back'): Item[] {
  const [mine, others] = [items.filter((i) => ids.has(i.id)), items.filter((i) => !ids.has(i.id))];
  if (!mine.length || !others.length) return items;
  if (to === 'front') return [...others, ...mine];
  if (to === 'back') return [...mine, ...others];
  const next = [...items];
  if (to === 'forward') { for (let i = next.length - 2; i >= 0; i -= 1) if (ids.has(next[i].id) && !ids.has(next[i + 1].id)) [next[i], next[i + 1]] = [next[i + 1], next[i]]; } else { for (let i = 1; i < next.length; i += 1) if (ids.has(next[i].id) && !ids.has(next[i - 1].id)) [next[i], next[i - 1]] = [next[i - 1], next[i]]; }
  return next;
}

// --- Groups ---
// Grouped, they sit together where the topmost was.
export function grouped(items: Item[], ids: Ids): Item[] {
  const mine = items.filter((i) => ids.has(i.id));
  if (mine.length < 2) return items;
  const group = newId();
  const top = Math.max(...mine.map((i) => items.indexOf(i)));
  const others = (part: Item[]) => part.filter((i) => !ids.has(i.id));
  return [...others(items.slice(0, top + 1)), ...mine.map((i) => ({ ...i, group })), ...others(items.slice(top + 1))];
}
export const ungrouped = (items: Item[], ids: Ids): Item[] => items.map((item) => {
  if (!ids.has(item.id) || !item.group) return item;
  const { group: _group, ...rest } = item;
  return rest as Item;
});

export function flipped(items: Item[], ids: Ids, axis: 'x' | 'y'): Item[] {
  const mine = items.filter((i) => ids.has(i.id) && !i.locked);
  if (!mine.length) return items;
  const box = boxOf(mine);
  const key = axis === 'x' ? 'flipH' : 'flipV';
  return items.map((item) => {
    if (!ids.has(item.id) || item.locked) return item;
    const next = { ...item, [key]: !item[key] || undefined } as Item;
    if (mine.length > 1) { if (axis === 'x') next.x = r(2 * box.x + box.w - item.x - item.w); else next.y = r(2 * box.y + box.h - item.y - item.h); }
    // Turned the other way too.
    if (item.rot) next.rot = (360 - item.rot) % 360 || undefined;
    return next;
  });
}

// --- Copies ---
// New ids for everything, kept pointing at each other.
export function copied(items: Item[], dx = 0, dy = 0): Item[] {
  const ids = new Map(items.map((item) => [item.id, newId()]));
  const groups = new Map<string, string>();
  return items.map((item) => {
    const next = { ...item, id: ids.get(item.id)!, x: item.x + dx, y: item.y + dy } as Item;
    if (item.group) { if (!groups.has(item.group)) groups.set(item.group, newId()); next.group = groups.get(item.group)!; }
    if (next.type === 'line') for (const end of ['from', 'to'] as const) {
      const anchor = next[end];
      if (!anchor) continue;
      const to = ids.get(anchor.item);
      if (to) next[end] = { ...anchor, item: to }; else delete next[end];
    }
    if (dx || dy) delete next.inherit;
    return next;
  });
}
export function copiedSlide(slide: Slide): Slide {
  const items = copied(slide.items);
  const ids = new Map(slide.items.map((item, i) => [item.id, items[i].id]));
  const anims = slide.anims?.flatMap((anim): Anim[] => { const item = ids.get(anim.item); return item ? [{ ...anim, id: newId(), item }] : []; });
  return { ...slide, id: newId(), items: items.map((item, i) => (slide.items[i].inherit ? { ...item, inherit: true } : item)), ...(anims?.length ? { anims } : {}) };
}
// Links to these slides go to the ones they are now, wherever they're in there.
export function relinked<T>(value: T, ids: ReadonlyMap<string, string>): T {
  if (Array.isArray(value)) return value.map((one) => relinked(one, ids)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => {
    const to = key === 'link' && typeof one === 'string' && one.startsWith('#slide:') ? ids.get(one.slice(7)) : undefined;
    return [key, to ? `#slide:${to}` : relinked(one, ids)];
  })) as T;
}
// Slides from another presentation, with new ids, and links that still lead to
// each other.
export function broughtSlides(slides: Slide[]): Slide[] {
  const copies = slides.map(copiedSlide);
  const ids = new Map(slides.map((slide, i) => [slide.id, copies[i].id]));
  return copies.map((slide) => ({ ...slide, items: relinked(slide.items, ids) }));
}
// Without some things, nor anything that was about them.
export function withoutItems(slide: Slide, ids: Ids): Slide {
  const next: Slide = { ...slide, items: slide.items.filter((item) => !ids.has(item.id)) };
  if (slide.anims) { const anims = slide.anims.filter((anim) => !ids.has(anim.item)); if (anims.length) next.anims = anims; else delete next.anims; }
  return next;
}

// --- Tables ---
export type Cells = { r: number; c: number; r2: number; c2: number };
export const rangeOf = ({ r: a, c: b, r2, c2 }: Cells) => ({ top: Math.min(a, r2), left: Math.min(b, c2), bottom: Math.max(a, r2), right: Math.max(b, c2) });
const put = <T>(list: T[], at: number, one: T) => [...list.slice(0, at), one, ...list.slice(at)];
const sized = (table: TableItem): TableItem => {
  const cells = fixSpans(table.cells.map((row) => row.map((cell) => ({ ...cell }))));
  const next = { ...table, cells, w: table.cols.reduce((a, b) => a + b, 0), h: table.rows.reduce((a, b) => a + b, 0) };
  delete next.inherit;
  return next;
};
// A new cell looks like the one beside it, without its words.
const like = (cell: Cell | undefined): Cell => ({ text: { ...(cell?.text ?? {}), paras: [{ ...(cell?.text.paras[0] ?? {}), runs: [] }] }, ...(cell?.fill ? { fill: cell.fill } : {}) });

export function withRow(table: TableItem, at: number, from: number): TableItem {
  if (table.rows.length >= MAX_TABLE) return table;
  const row = table.cells[from].map((cell, c) => {
    // Inside a merged cell it grows with it.
    const inside = table.cells.some((line, y) => { return y < at && !line[c].hidden && y + (line[c].rs ?? 1) > at; });
    return { ...like(cell), ...(inside ? { hidden: true } : {}) };
  });
  const cells = table.cells.map((line, y) => line.map((cell) => (!cell.hidden && cell.rs && y < at && y + cell.rs > at ? { ...cell, rs: cell.rs + 1 } : cell)));
  return sized({ ...table, rows: put(table.rows, at, table.rows[from]), cells: put(cells, at, row) });
}
export function withColumn(table: TableItem, at: number, from: number): TableItem {
  if (table.cols.length >= MAX_TABLE) return table;
  // The table stays as wide as it was.
  const width = table.cols[from];
  const cols = put(table.cols, at, width);
  const total = cols.reduce((a, b) => a + b, 0);
  return sized({
    ...table, cols: cols.map((w) => Math.max(40, r((w * table.w) / total))),
    cells: table.cells.map((line) => put(line.map((cell, x) => (!cell.hidden && cell.cs && x < at && x + cell.cs > at ? { ...cell, cs: cell.cs + 1 } : cell)), at, like(line[from]))),
  });
}
export function withoutRows(table: TableItem, top: number, bottom: number): TableItem | undefined {
  const keep = (y: number) => y < top || y > bottom;
  if (!table.rows.some((_, y) => keep(y))) return undefined;
  const gone = (y: number, span: number) => Array.from({ length: span }, (_, i) => y + i).filter((i) => !keep(i)).length;
  return sized({ ...table, rows: table.rows.filter((_, y) => keep(y)), cells: table.cells.map((line, y) => line.map((cell) => (cell.rs ? { ...cell, rs: Math.max(1, cell.rs - gone(y, cell.rs)) } : cell))).filter((_, y) => keep(y)) });
}
export function withoutColumns(table: TableItem, left: number, right: number): TableItem | undefined {
  const keep = (x: number) => x < left || x > right;
  if (!table.cols.some((_, x) => keep(x))) return undefined;
  const gone = (x: number, span: number) => Array.from({ length: span }, (_, i) => x + i).filter((i) => !keep(i)).length;
  return sized({ ...table, cols: table.cols.filter((_, x) => keep(x)), cells: table.cells.map((line) => line.map((cell, x) => (cell.cs ? { ...cell, cs: Math.max(1, cell.cs - gone(x, cell.cs)) } : cell)).filter((_, x) => keep(x))) });
}
export function mergedCells(table: TableItem, range: Cells): TableItem {
  const { top, left, bottom, right } = rangeOf(range);
  if (top === bottom && left === right) return table;
  const inside = table.cells.slice(top, bottom + 1).flatMap((line) => line.slice(left, right + 1));
  const paras = inside.filter((cell) => !cell.hidden && cell.text.paras.some((p) => p.runs.length)).flatMap((cell) => cell.text.paras);
  return sized({
    ...table,
    cells: table.cells.map((line, y) => line.map((cell, x) => {
      if (y < top || y > bottom || x < left || x > right) return cell;
      const { cs: _cs, rs: _rs, hidden: _hidden, ...rest } = cell;
      if (y === top && x === left) return { ...rest, text: { ...cell.text, paras: paras.length ? paras : cell.text.paras }, cs: right - left + 1, rs: bottom - top + 1 };
      return { ...rest, text: { paras: [{ runs: [] }] } };
    })),
  });
}
export function splitCells(table: TableItem, range: Cells): TableItem {
  const { top, left, bottom, right } = rangeOf(range);
  return sized({ ...table, cells: table.cells.map((line, y) => line.map((cell, x) => { if (y < top || y > bottom || x < left || x > right) return cell; const { cs: _cs, rs: _rs, ...rest } = cell; return rest; })) });
}
export const changedCells = (table: TableItem, range: Cells | undefined, change: (cell: Cell) => Cell): TableItem => {
  const { top, left, bottom, right } = range ? rangeOf(range) : { top: 0, left: 0, bottom: Infinity, right: Infinity };
  return { ...table, cells: table.cells.map((line, y) => (y < top || y > bottom ? line : line.map((cell, x) => (x < left || x > right ? cell : change(cell))))) };
};

// Where a cell is once someone else added or took out rows and columns: it goes
// with the ones around it that stayed the same.
export function cellAfter(was: TableItem, now: TableItem, r: number, c: number): [number, number] {
  const carried = (before: string[], after: string[], at: number) => {
    const least = Math.min(before.length, after.length);
    let [start, end] = [0, 0];
    while (start < least && before[start] === after[start]) start += 1;
    while (end < least - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
    return Math.min(after.length - 1, at >= before.length - end ? at + after.length - before.length : at);
  };
  const rows = ({ cells }: TableItem) => cells.map((line) => JSON.stringify(line));
  const cols = ({ cols: all, cells }: TableItem) => all.map((_, i) => JSON.stringify(cells.map((line) => line[i])));
  return [was.rows.length === now.rows.length ? r : carried(rows(was), rows(now), r), was.cols.length === now.cols.length ? c : carried(cols(was), cols(now), c)];
}
