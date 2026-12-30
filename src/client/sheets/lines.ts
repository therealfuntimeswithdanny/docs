import { fontStack } from '../../shared/fonts.ts';
import { addr, type Cell, type CellStyle, colWidth, mergeRects, parseAddr, parseRange, ROW_HEIGHT, styleIn, type Tab } from './model.ts';

// Text over several lines: wrapped to its column, or with new lines typed in it.
// Its row is as tall as it needs, which only the browser can tell, so it's laid
// out once out of sight and remembered.

export const isWrapped = (cell: Cell | undefined) => Boolean(cell && (cell.s?.wrap || cell.v.includes('\n')));
export const lineHeight = (size: number | undefined) => Math.round((size ? size * 4 / 3 : 13) * 1.35);
// Around the text: a little above and below, and the line under the cell.
const AROUND = 5;
// Taller than this and nothing else would be on screen.
export const MOST_HEIGHT = 480;
// More are guessed at, as laying them out would keep the page waiting.
const MOST_MEASURED = 8000;

export const linesCss = (style: CellStyle | undefined) => `line-height:${lineHeight(style?.size)}px;white-space:${style?.wrap ? 'pre-wrap' : 'pre'}`;

const known = new Map<string, number>();
export const forgetHeights = () => known.clear();

type Item = { key: string; id: string; text: string; style: CellStyle; width: number };
const guess = ({ text, style, width }: Item) => {
  const wide = (style.size ? style.size * 4 / 3 : 13) * 0.55;
  return text.split('\n').reduce((sum, line) => sum + (style.wrap ? Math.max(1, Math.ceil(line.length * wide / width)) : 1), 0) * lineHeight(style.size);
};
function measure(items: Item[]) {
  if (typeof document === 'undefined') { for (const item of items) known.set(item.id, guess(item)); return; }
  for (const item of items.slice(MOST_MEASURED)) known.set(item.id, guess(item));
  const box = document.createElement('div');
  box.className = 'sheet-grid sheet-measure';
  const made = items.slice(0, MOST_MEASURED).map((item) => {
    const { style, width, text } = item;
    const line = document.createElement('div');
    line.style.cssText = `${linesCss(style)};width:${width}px;${style.font ? `font-family:${fontStack(style.font)};` : ''}${style.size ? `font-size:${style.size}pt;` : ''}${style.b ? 'font-weight:700;' : ''}${style.i ? 'font-style:italic;' : ''}`;
    // A new line at the end has nothing on it, and still counts.
    line.textContent = text.endsWith('\n') ? `${text}\u200b` : text;
    if (style.icon) { const icon = document.createElement('span'); icon.style.cssText = 'display:inline-block;width:1.6em'; line.prepend(icon); }
    box.append(line);
    return { item, line };
  });
  document.body.append(box);
  for (const { item, line } of made) known.set(item.id, line.offsetHeight);
  box.remove();
}

// How tall those cells need their rows to be, by address. `textAt`: what's shown
// in one, or nothing for what doesn't wrap, such as a number.
export function heightsNeeded(tab: Tab, textAt: (row: number, col: number) => string | undefined): Map<string, number> {
  const merges = mergeRects(tab);
  const filter = tab.filter && parseRange(tab.filter.cells);
  const items: Item[] = [];
  for (const key in tab.cells) {
    if (!isWrapped(tab.cells[key])) continue;
    const at = parseAddr(key);
    const text = at && textAt(at.row, at.col);
    if (!at || !text) continue;
    const merge = merges.find((m) => m.r1 === at.row && m.c1 === at.col);
    let width = -11;
    for (let c = at.col; c <= (merge?.c2 ?? at.col); c += 1) width += colWidth(tab, c);
    if (filter && at.row === filter.r1 && at.col >= filter.c1 && at.col <= filter.c2) width -= 19;
    const style = styleIn(tab, tab.cells[key].s);
    items.push({ key: addr(at.row, at.col), id: [Math.max(8, width), style.wrap ? 1 : 0, style.font ?? '', style.size ?? '', style.b ? 1 : 0, style.i ? 1 : 0, style.icon ? 1 : 0, text].join('|'), text, style, width: Math.max(8, width) });
  }
  if (known.size > 40_000) known.clear();
  const fresh = new Map(items.filter(({ id }) => !known.has(id)).map((item) => [item.id, item]));
  if (fresh.size) measure([...fresh.values()]);
  return new Map(items.map(({ key, id }) => [key, Math.max(ROW_HEIGHT, Math.min(MOST_HEIGHT, known.get(id)! + AROUND))]));
}
