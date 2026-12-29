import type { ChartItem, Series } from './model.ts';
import { MAX_POINTS } from './model.ts';
import { CellError, Engine } from '../sheets/engine.ts';
import { displayOf } from '../sheets/format.ts';
import { addr, parseAddr, type Tab, usedExtent, type Workbook, workbookFrom } from '../sheets/model.ts';

// Fills a chart from the cells of an AT Sheet: the first row names the series,
// the first column names what each value is for.

export type Range = { r1: number; c1: number; r2: number; c2: number };
export function rangeFrom(text: string): Range | undefined {
  const [a, b = a] = text.toUpperCase().replace(/\$/g, '').split(':').map((part) => parseAddr(part.trim()));
  if (!a || !b) return undefined;
  return { r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) };
}
export const rangeText = ({ r1, c1, r2, c2 }: Range) => `${addr(r1, c1)}:${addr(r2, c2)}`;
// The cells in use, for a sheet nothing has been picked in yet.
export function usedRange(tab: Tab): Range {
  const { rows, cols } = usedExtent(tab);
  let [r1, c1] = [Infinity, Infinity];
  for (const [key, cell] of Object.entries(tab.cells)) { const at = parseAddr(key); if (at && cell.v !== '') { r1 = Math.min(r1, at.row); c1 = Math.min(c1, at.col); } }
  return Number.isFinite(r1) ? { r1, c1, r2: Math.min(rows, r1 + MAX_POINTS), c2: Math.min(cols, c1 + 12) } : { r1: 0, c1: 0, r2: 4, c2: 1 };
}

export function chartFromCells(workbook: Workbook, tabId: string, range: Range): Pick<ChartItem, 'cats' | 'series'> | undefined {
  const at = Math.max(0, workbook.tabs.findIndex((tab) => tab.id === tabId));
  const tab = workbook.tabs[at];
  if (!tab) return undefined;
  const engine = new Engine(workbook);
  const value = (r: number, c: number) => engine.value(at, r, c);
  const text = (r: number, c: number) => displayOf(engine.result(at, r, c), tab.cells[addr(r, c)]?.s).text;
  const isNumber = (r: number, c: number) => typeof value(r, c) === 'number';
  const number = (r: number, c: number) => { const v = value(r, c); return typeof v === 'number' ? String(Number(v.toPrecision(12))) : v instanceof CellError || v === null ? '' : String(v).slice(0, 40); };
  const { r1, c1, c2 } = range;
  const r2 = Math.min(range.r2, r1 + MAX_POINTS);
  // Names are where there are no numbers, except for years and such, which
  // the corner being empty or a word gives away.
  const words = (cells: Array<[number, number]>) => cells.some(([r, c]) => value(r, c) !== null && !isNumber(r, c));
  const rows = Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i);
  const cols = Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i);
  const corner = !isNumber(r1, c1);
  const head = rows.length > 1 && (words(cols.slice(cols.length > 1 ? 1 : 0).map((c) => [r1, c])) || (corner && cols.length > 1));
  const names = cols.length > 1 && (words(rows.slice(head ? 1 : 0).map((r) => [r, c1])) || corner);
  const bodyRows = head ? rows.slice(1) : rows;
  const bodyCols = (names ? cols.slice(1) : cols).slice(0, 12);
  if (!bodyRows.length || !bodyCols.length) return undefined;
  return {
    cats: bodyRows.map((r, i) => (names ? text(r, c1) : String(i + 1)).slice(0, 200)),
    series: bodyCols.map((c, i): Series => ({ name: (head ? text(r1, c) : `Series ${i + 1}`).slice(0, 200), values: bodyRows.map((r) => number(r, c)) })),
  };
}

// The chart with its cells' latest values, keeping the colors its series have.
export function refreshedChart(item: ChartItem, record: Record<string, unknown>, now = new Date().toISOString()): ChartItem | undefined {
  const range = item.sheet && rangeFrom(item.sheet.range);
  if (!item.sheet || !range) return undefined;
  const workbook = workbookFrom(record.workbook);
  if (!workbook.tabs.some((tab) => tab.id === item.sheet!.tab)) return undefined;
  const data = chartFromCells(workbook, item.sheet.tab, range);
  if (!data) return undefined;
  const title = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : item.sheet.title;
  return { ...item, cats: data.cats, series: data.series.map((series, i) => ({ ...series, ...(item.series[i]?.color ? { color: item.series[i].color } : {}) })), sheet: { ...item.sheet, title, at: now } };
}
