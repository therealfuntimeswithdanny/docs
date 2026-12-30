import { type Drawn } from '../charts/draw.ts';
import type { Engine } from './engine.ts';
import { displayOf, formatNumber } from './format.ts';
import { addr, type Chart, type ChartKind, chartRect, MAX_SERIES, parseAddr, type Rect, type Tab, type Workbook } from './model.ts';

// What a chart shows, read from its cells each time it's drawn.

// Rows past this many aren't drawn: there'd be nothing to tell apart.
export const MAX_POINTS = 1000;
// How many columns are looked through for numbers.
const MAX_LINES = 100;

export const KIND_NAMES: Record<ChartKind, string> = { column: 'Column', bar: 'Bar', line: 'Line', area: 'Area', pie: 'Pie', donut: 'Donut', scatter: 'Scatter' };

type At = { row: number; col: number };
// `shown`: the cells behind each part of it, for Excel (xlsx.ts) and what's
// said on hovering.
export type ChartData = Drawn & {
  written: (series: number, cat: number) => string;
  shown: { tab: number; cats?: At[]; series: Array<{ name?: At; values: At[] }> };
  // Whether some of it isn't on the chart.
  more: boolean;
};

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const short = (value: number) => (Math.abs(value) >= 10_000 ? compact.format(value) : Math.abs(value) < 0.1 && value ? String(Number(value.toPrecision(3))) : plain.format(value));

// `whole`: with the rows a filter hides, which otherwise aren't on it.
export function chartData(workbook: Workbook, engine: Engine, chart: Chart, whole = false): ChartData {
  const { kind, title } = chart;
  const none = (empty?: string): ChartData => ({
    kind, title, cats: [], series: [], key: false, labels: false, stacked: false, smooth: false, write: short, empty, written: () => '', shown: { tab, series: [] }, more: false,
  });
  const tab = workbook.tabs.findIndex(({ id }) => id === chart.tab);
  if (tab < 0) return none('The sheet with this chart\u2019s numbers was deleted');
  const rect = chartRect(chart);
  if (!rect) return none('The cells this chart showed were deleted');
  const { cells } = workbook.tabs[tab];
  const used = engine.extent(tab);
  const [r2, c2] = [Math.min(rect.r2, used.rows), Math.min(rect.c2, used.cols)];
  const { byRow = false } = chart;
  // `cats` go along one side, each series along the other.
  const place = (line: number, item: number): At => (byRow ? { row: line, col: item } : { row: item, col: line });
  const [firstRow, firstCol] = [rect.r1 + (chart.heads ? 1 : 0), rect.c1 + (chart.names ? 1 : 0)];
  const [firstLine, lastLine, firstItem] = byRow ? [firstRow, r2, firstCol] : [firstCol, c2, firstRow];
  const end = byRow ? c2 : r2;
  const hidden = whole ? undefined : engine.hidden(tab);
  const items: number[] = [];
  let more = false;
  for (let item = firstItem; item <= end; item += 1) {
    if (!byRow && hidden?.has(item)) continue;
    if (items.length === MAX_POINTS) { more = true; break; }
    items.push(item);
  }
  const hasCats = byRow ? chart.heads : chart.names;
  const hasNames = byRow ? chart.names : chart.heads;
  const catAt = (item: number) => place(byRow ? rect.r1 : rect.c1, item);
  const nameAt = (line: number) => place(line, byRow ? rect.c1 : rect.r1);
  const value = ({ row, col }: At) => engine.value(tab, row, col);
  const number = (at: At) => { const v = value(at); return typeof v === 'number' && Math.abs(v) < 1e100 ? v : undefined; };
  const text = ({ row, col }: At) => displayOf(engine.result(tab, row, col), cells[addr(row, col)]?.s).text;

  const lines: number[] = [];
  for (let line = firstLine; line <= Math.min(lastLine, firstLine + MAX_LINES - 1); line += 1) {
    if (byRow && hidden?.has(line)) continue;
    if (!items.some((item) => number(place(line, item)) !== undefined)) continue;
    if (lines.length === MAX_SERIES) { more = true; break; }
    lines.push(line);
  }
  if (!lines.length) return none();
  // What's still empty at the end, such as rows for later, doesn't count.
  const nothingAt = (item: number) => (!hasCats || value(catAt(item)) === null) && lines.every((line) => value(place(line, item)) === null);
  while (items.length > 1 && nothingAt(items[items.length - 1])) items.pop();

  // Numbers are written the way the first of them is.
  const writer = (at: At | undefined): (value: number) => string => {
    const style = at && cells[addr(at.row, at.col)]?.s;
    const hint = at && engine.result(tab, at.row, at.col).hint;
    const fmt = style?.fmt ?? hint?.fmt;
    if (fmt === 'percent') return (v) => `${short(v * 100)}%`;
    if (fmt === 'currency') return (v) => `${v < 0 ? '-' : ''}${style?.cur ?? hint?.cur ?? '$'}${short(Math.abs(v))}`;
    if (fmt === 'date' || fmt === 'datetime') return (v) => formatNumber(v, 'date', undefined, undefined, style?.date ?? (at && engine.result(tab, at.row, at.col).hint?.date));
    if (fmt === 'time') return (v) => formatNumber(v, 'time');
    return short;
  };
  const firstOf = (list: At[]) => list.find((at) => number(at) !== undefined);
  const series = lines.map((line, i) => ({
    name: ((hasNames && text(nameAt(line))) || `Series ${i + 1}`).slice(0, 200),
    values: items.map((item) => number(place(line, item))),
    ...(chart.colors?.[i] ? { color: chart.colors[i] } : {}),
  }));
  const xs = items.map((item, i) => (hasCats ? number(catAt(item)) : i + 1));
  return {
    kind, title,
    cats: items.map((item, i) => (hasCats ? text(catAt(item)) : String(i + 1)).slice(0, 200)),
    xs, series,
    key: !chart.noKey, labels: Boolean(chart.values), stacked: Boolean(chart.stacked), smooth: Boolean(chart.smooth),
    write: writer(firstOf(lines.flatMap((line) => items.map((item) => place(line, item))))),
    writeX: hasCats ? writer(firstOf(items.map(catAt))) : short,
    written: (s, i) => text(place(lines[s], items[i])),
    shown: { tab, ...(hasCats ? { cats: items.map(catAt) } : {}), series: lines.map((line) => ({ ...(hasNames ? { name: nameAt(line) } : {}), values: items.map((item) => place(line, item)) })) },
    more,
  };
}

// The block of filled cells around one, or all of the tab's if it's by itself.
export function blockAround(tab: Tab, row: number, col: number): Rect | undefined {
  const filled = (r: number, c: number) => Boolean(tab.cells[addr(r, c)]?.v);
  const rect = { r1: row, r2: row, c1: col, c2: col };
  const inRow = (r: number) => { for (let c = Math.max(0, rect.c1 - 1); c <= rect.c2 + 1; c += 1) if (filled(r, c)) return true; return false; };
  const inCol = (c: number) => { for (let r = Math.max(0, rect.r1 - 1); r <= rect.r2 + 1; r += 1) if (filled(r, c)) return true; return false; };
  for (let grew = true; grew;) {
    grew = false;
    while (inRow(rect.r2 + 1)) { rect.r2 += 1; grew = true; }
    while (rect.r1 > 0 && inRow(rect.r1 - 1)) { rect.r1 -= 1; grew = true; }
    while (inCol(rect.c2 + 1)) { rect.c2 += 1; grew = true; }
    while (rect.c1 > 0 && inCol(rect.c1 - 1)) { rect.c1 -= 1; grew = true; }
  }
  if (rect.r1 !== rect.r2 || rect.c1 !== rect.c2) return trimmed(tab, rect);
  const all = { r1: Infinity, r2: -1, c1: Infinity, c2: -1 };
  for (const key in tab.cells) {
    const at = tab.cells[key].v ? parseAddr(key) : undefined;
    if (at) { all.r1 = Math.min(all.r1, at.row); all.r2 = Math.max(all.r2, at.row); all.c1 = Math.min(all.c1, at.col); all.c2 = Math.max(all.c2, at.col); }
  }
  return all.r2 < 0 ? undefined : all;
}
// Without the empty edge it started from.
function trimmed(tab: Tab, rect: Rect): Rect {
  const filled = (r1: number, r2: number, c1: number, c2: number) => { for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) if (tab.cells[addr(r, c)]?.v) return true; return false; };
  const next = { ...rect };
  while (next.r1 < next.r2 && !filled(next.r1, next.r1, next.c1, next.c2)) next.r1 += 1;
  while (next.r2 > next.r1 && !filled(next.r2, next.r2, next.c1, next.c2)) next.r2 -= 1;
  while (next.c1 < next.c2 && !filled(next.r1, next.r2, next.c1, next.c1)) next.c1 += 1;
  while (next.c2 > next.c1 && !filled(next.r1, next.r2, next.c2, next.c2)) next.c2 -= 1;
  return next;
}

// Which parts of these cells are names, and which way they go: what someone
// would most likely want, to start with.
export function readingOf(tab: number, engine: Engine, rect: Rect): Pick<Chart, 'heads' | 'names' | 'byRow'> & { dates: boolean } {
  const used = engine.extent(tab);
  const [r1, c1] = [rect.r1, rect.c1];
  const [r2, c2] = [Math.max(r1, Math.min(rect.r2, used.rows)), Math.max(c1, Math.min(rect.c2, used.cols))];
  const isDate = (row: number, col: number) => /^(date|time)/.test(engine.result(tab, row, col).hint?.fmt ?? '');
  // Only the first few say what the rest are.
  const cells = (from: At, to: At) => { const list: At[] = []; for (let row = from.row; row <= Math.min(to.row, from.row + 50); row += 1) for (let col = from.col; col <= Math.min(to.col, from.col + 50); col += 1) if (engine.value(tab, row, col) !== null) list.push({ row, col }); return list; };
  const words = (list: At[]) => list.some(({ row, col }) => typeof engine.value(tab, row, col) !== 'number' || isDate(row, col));
  const years = (list: At[]) => list.length > 1 && list.every(({ row, col }) => { const v = engine.value(tab, row, col); return typeof v === 'number' && Number.isInteger(v) && v >= 1900 && v <= 2100; });
  const [tall, wide] = [r2 > r1, c2 > c1];
  const top = cells({ row: r1, col: wide ? c1 + 1 : c1 }, { row: r1, col: c2 });
  const side = cells({ row: tall ? r1 + 1 : r1, col: c1 }, { row: r2, col: c1 });
  const blank = engine.value(tab, r1, c1) === null;
  const names = wide && (words(side) || years(side) || (blank && tall));
  const heads = tall && (words(top) || ((names || blank) && years(top)));
  const [down, across] = [r2 - r1 + 1 - (heads ? 1 : 0), c2 - c1 + 1 - (names ? 1 : 0)];
  const byRow = across > down;
  return { ...(heads ? { heads } : {}), ...(names ? { names } : {}), ...(byRow ? { byRow } : {}), dates: !byRow && names && down > 6 && side.every(({ row, col }) => isDate(row, col)) };
}

// What it shows, for people who can't see it. The numbers are in the cells.
export function chartSummary(chart: Chart, data: ChartData): string {
  const kind = `${KIND_NAMES[chart.kind]} chart`;
  if (!data.series.length) return `${chart.title ? `${chart.title}. ` : ''}${kind}. ${data.empty ?? 'There are no numbers to show yet'}.`;
  const [first] = data.series;
  const known = first.values.flatMap((v, i) => (v === undefined ? [] : [i]));
  const most = (more: number) => data.written(0, known.reduce((a, i) => ((first.values[i]! - first.values[a]!) * more > 0 ? i : a)));
  const ends = known.length > 1 ? ` ${first.name}: lowest ${most(-1)}, highest ${most(1)}.` : '';
  const count = `${data.cats.length} ${data.cats.length === 1 ? 'value' : 'values'}${data.series.length > 1 ? ' each' : ''}`;
  return `${chart.title ? `${chart.title}. ` : ''}${kind} of ${new Intl.ListFormat('en').format(data.series.map((s) => s.name))}, ${count}, from ${chart.cells}.${ends}`;
}
