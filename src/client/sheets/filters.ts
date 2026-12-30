import { CellError, parseLiteral, type Result } from './engine.ts';
import { displayOf } from './format.ts';
import { type Cell, colIndex, type ColumnFilter, type FilterOp, parseRange, type Tab } from './model.ts';
import { sameNumber } from './textFormat.ts';

// Which rows a tab's filter leaves out. It has a row of headings, and hides
// those under it that don't fit what's asked of each column. Nothing is moved
// or changed: the rows are only not shown, counted by SUBTOTAL, charted or
// printed.

export const CONDITIONS: Array<[FilterOp, string]> = [
  ['has', 'Text contains'], ['hasnt', 'Text doesn\u2019t contain'], ['starts', 'Text starts with'], ['ends', 'Text ends with'],
  ['is', 'Is exactly'], ['isnt', 'Is not'], ['gt', 'Is more than, or after'], ['gte', 'Is at least, or from'], ['lt', 'Is less than, or before'], ['lte', 'Is at most, or until'], ['between', 'Is between'],
  ['empty', 'Is empty'], ['filled', 'Is not empty'],
];

// What a cell goes by in the list of values: what it shows.
export const shownText = (result: Result, cell: Cell | undefined) => displayOf(result, cell?.s).text;

export function testOf({ show, hide, op, a = '', b = '' }: ColumnFilter): (result: Result, cell: Cell | undefined) => boolean {
  const [shown, hidden] = [show && new Set(show), hide && new Set(hide)];
  const [first, second] = [a, b].map((text) => parseLiteral(text).value);
  const [low, high] = typeof first === 'number' && typeof second === 'number' && second < first ? [second, first] : [first, second];
  const wanted = a.toLowerCase();
  const meets = ({ value }: Result, text: string): boolean => {
    const less = (x: typeof first, y: typeof first) => typeof x === 'number' && typeof y === 'number' && x < y && !sameNumber(x, y);
    const same = typeof value === 'number' && typeof first === 'number' ? sameNumber(value, first) : text.toLowerCase() === wanted;
    const number = typeof value === 'number';
    switch (op) {
      case 'empty': return text === '';
      case 'filled': return text !== '';
      case 'has': return text.toLowerCase().includes(wanted);
      case 'hasnt': return !text.toLowerCase().includes(wanted);
      case 'starts': return text.toLowerCase().startsWith(wanted);
      case 'ends': return text.toLowerCase().endsWith(wanted);
      case 'is': return same;
      case 'isnt': return !same;
      case 'gt': return less(first, value);
      case 'gte': return number && typeof first === 'number' && !less(value, first);
      case 'lt': return less(value, first);
      case 'lte': return number && typeof first === 'number' && !less(first, value);
      case 'between': return number && typeof low === 'number' && typeof high === 'number' && !less(value, low) && !less(high, value);
      default: return true;
    }
  };
  return (result, cell) => {
    const text = shownText(result, cell);
    return !hidden?.has(text) && (!shown || shown.has(text)) && meets(result, text);
  };
}

const NONE: ReadonlySet<number> = new Set();
// `resultAt`: what a cell of this tab comes to. `without`: a column that isn't
// asked anything for now, to list what's in it.
export function rowsHidden(tab: Tab, resultAt: (row: number, col: number) => Result, cellAt: (row: number, col: number) => Cell | undefined, kept?: ReadonlySet<number>, without?: number): ReadonlySet<number> {
  const rect = tab.filter && parseRange(tab.filter.cells);
  const tests = Object.entries(tab.filter?.cols ?? {}).map(([name, column]) => [colIndex(name), testOf(column)] as const).filter(([col]) => col !== without);
  if (!rect || !tests.length) return NONE;
  const hidden = new Set<number>();
  for (let row = rect.r1 + 1; row <= rect.r2; row += 1) {
    if (!kept?.has(row) && !tests.every(([col, test]) => test(resultAt(row, col), cellAt(row, col)))) hidden.add(row);
  }
  return hidden;
}

export type Listed = { text: string; count: number };
// The different values in some cells, numbers first and in order.
export function valuesIn(cells: Array<{ result: Result; cell: Cell | undefined }>): Listed[] {
  const found = new Map<string, Listed & { value: Result['value'] }>();
  for (const { result, cell } of cells) {
    const text = shownText(result, cell);
    const one = found.get(text);
    if (one) one.count += 1; else found.set(text, { text, count: 1, value: result.value });
  }
  const rank = ({ text, value }: { text: string; value: Result['value'] }) => (text === '' ? 4 : typeof value === 'number' ? 0 : value instanceof CellError ? 3 : 1);
  return [...found.values()].sort((a, b) => rank(a) - rank(b) || (typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : a.text.localeCompare(b.text, undefined, { numeric: true, sensitivity: 'base' })))
    .map(({ text, count }) => ({ text, count }));
}
