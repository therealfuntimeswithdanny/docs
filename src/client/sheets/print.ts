import { drawChart, readableOn } from '../charts/draw.ts';
import type { IconAttrs } from '../../shared/icons.ts';
import { iconArt, iconHtml } from '../icons/kit.ts';
import { chartData } from './chartData.ts';
import { LOOK } from './charts.ts';
import { isBordered, hasBorder, lineCss, linesAround, stylesOf } from './borders.ts';
import type { Engine } from './engine.ts';
import { displayOf } from './format.ts';
import { styleCss } from './grid.ts';
import { rulesFor } from './rules.ts';
import { addr, cellIcon, chartsOf, colName, colWidth, mergeRects, styleIn, type Tab, usedExtent, type Workbook } from './model.ts';
import { onPage } from '../pageLife.ts';

// A sheet on paper, or as a PDF: made when the browser is about to print, from
// its menu or by the keyboard, and gone after. On screen only the cells in view
// are drawn, so what's printed is a table of its own. Frozen rows are at the top
// of each page, and frozen columns at the side of each part of a wide sheet.

export type Printed = { title: string; workbook: Workbook; tab: number; engine: Engine };

// In pixels, inside the margins of a page of A4 or Letter, whichever is less.
const TALL = 680, WIDE = 930;
// Smaller than this is hard to read, so a wider sheet goes on more pages.
const LEAST = 0.55;
// More would keep the browser busy for minutes.
const MOST_CELLS = 150_000;
const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function printHtml({ title, workbook, tab: index, engine }: Printed): { html: string; wide: boolean; cut: number | undefined } {
  const tab = workbook.tabs[index];
  const used = usedExtent(tab);
  const hidden = engine.hidden(index);
  const seen = (from: number, to: number) => { const list: number[] = []; for (let r = from; r <= to; r += 1) if (!hidden.has(r)) list.push(r); return list; };
  const merges = mergeRects(tab);
  // What's only formatted counts if it has a fill.
  let [lastRow, lastCol] = [-1, -1];
  const styleAt = stylesOf(tab);
  const rules = rulesFor(workbook, index, engine);
  for (let r = used.rows; r >= 0 && lastRow < 0; r -= 1) for (let c = 0; c <= used.cols; c += 1) { const cell = tab.cells[addr(r, c)]; if (cell && (cell.v || cell.s?.fill || cell.s?.icon || hasBorder(cell.s))) { lastRow = r; break; } }
  for (let c = used.cols; c >= 0 && lastCol < 0; c -= 1) for (let r = 0; r <= lastRow; r += 1) { const cell = tab.cells[addr(r, c)]; if (cell && (cell.v || cell.s?.fill || cell.s?.icon || hasBorder(cell.s))) { lastCol = c; break; } }
  for (const m of merges) if (m.r1 <= lastRow && m.c1 <= lastCol) { lastRow = Math.max(lastRow, m.r2); lastCol = Math.max(lastCol, m.c2); }
  const rows = Math.min(lastRow, Math.floor(MOST_CELLS / (lastCol + 1)) - 1);

  const widths = Array.from({ length: lastCol + 1 }, (_, c) => colWidth(tab, c));
  const total = widths.reduce((sum, w) => sum + w, 0);
  const wide = total > TALL;
  const room = wide ? WIDE : TALL;
  const most = room / LEAST;
  const fr = Math.min(tab.frozenRows ?? 0, rows + 1);
  const side = widths.slice(0, tab.frozenCols ?? 0).reduce((sum, w) => sum + w, 0);
  // Frozen columns that leave little room for others are only there once.
  const fc = side < most / 2 ? Math.min(tab.frozenCols ?? 0, lastCol + 1) : 0;
  const parts: number[][] = [];
  if (total <= most) parts.push(widths.map((_, c) => c)); else {
    const beside = Array.from({ length: fc }, (_, c) => c);
    let part = [...beside];
    let size = fc ? side : 0;
    for (let c = fc; c <= lastCol; c += 1) {
      if (part.length > beside.length && size + widths[c] > most) { parts.push(part); part = [...beside]; size = fc ? side : 0; }
      part.push(c);
      size += widths[c];
    }
    parts.push(part);
  }

  // With lines of its own, the grid's faint ones would only be in the way.
  const ruled = isBordered(tab);
  const table = (cols: number[], first: boolean) => {
    const size = cols.reduce((sum, c) => sum + widths[c], 0);
    const cell = (r: number, c: number, to: number) => {
      const merge = merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
      let span = '';
      let [top, left] = [r, c];
      if (merge) {
        const at = cols.indexOf(c);
        // Drawn once in each part of the table it's in: the rows at the top of
        // each page are one, and each set of columns another.
        const [from] = seen(Math.max(merge.r1, r < fr ? 0 : fr), merge.r2);
        if (r !== from || (at > 0 && cols[at - 1] >= merge.c1)) return '';
        const [down, across] = [seen(r, Math.min(merge.r2, to)).length, cols.filter((other) => other >= merge.c1 && other <= merge.c2).length];
        span = `${down > 1 ? ` rowspan="${down}"` : ''}${across > 1 ? ` colspan="${across}"` : ''}`;
        [top, left] = [merge.r1, merge.c1];
      }
      const stored = tab.cells[addr(top, left)];
      const next = (row: number, by: number) => { let at = row + by; while (hidden.has(at)) at += by; return at; };
      const lines = linesAround(styleAt, { r1: top, c1: left, r2: merge?.r2 ?? r, c2: merge?.c2 ?? c }, next(top, -1), next(merge?.r2 ?? r, 1));
      const borders = ([['bt', 'top'], ['br', 'right'], ['bb', 'bottom'], ['bl', 'left']] as const).flatMap(([side, name]) => (lines[side] ? [`border-${name}:${lineCss(lines[side]!)}`] : [])).join(';');
      const look = rules.any ? rules.look(top, left) : undefined;
      const own = look ? { ...stored?.s, ...look } : stored?.s;
      if (!stored) { const css = [look ? styleCss(look, 'left') : '', borders].filter(Boolean).join(';'); return `<td${span}${css ? ` style="${esc(css)}"` : ''}></td>`; }
      const shown = displayOf(engine.result(index, top, left), stored.s);
      const icon = cellIcon(stored.s);
      const css = styleCss(styleIn(tab, own), shown.align).replace(/line-height:[^;]+;?/, '') + (own?.fill && !own.color ? `;color:${readableOn(own.fill)}` : '') + (stored.s?.va ? `;vertical-align:${stored.s.va}` : '') + (borders ? `;${borders}` : '');
      return `<td${span}${css ? ` style="${esc(css)}"` : ''}>${icon ? iconHtml(icon) : ''}${esc(shown.text)}</td>`;
    };
    const lines = (from: number, to: number) => { let html = ''; for (const r of seen(from, to)) html += `<tr>${cols.map((c) => cell(r, c, to)).join('')}</tr>`; return html; };
    const label = parts.length > 1 ? `<p class="sheet-print__part">Columns ${colName(cols[fc] ?? cols[0])} to ${colName(cols[cols.length - 1])}</p>` : '';
    return `<section${first ? '' : ' class="is-next"'}>${label}<table style="width:${size}px;zoom:${Math.min(1, room / size).toFixed(3)}"${ruled ? ' class="is-ruled"' : ''}><colgroup>${cols.map((c) => `<col style="width:${widths[c]}px">`).join('')}</colgroup>${fr ? `<thead>${lines(0, fr - 1)}</thead>` : ''}<tbody>${lines(fr, rows)}</tbody></table></section>`;
  };
  const charts = chartsOf(tab).map(([, chart]) => `<figure><svg viewBox="0 0 ${chart.w} ${chart.h}" style="width:${Math.min(chart.w, room)}px">${drawChart(chartData(workbook, engine, chart), chart.w, chart.h, LOOK)}</svg></figure>`).join('');
  const cut = rows < lastRow ? rows + 1 : undefined;
  return {
    wide, cut,
    html: `<h1>${esc(title)}${workbook.tabs.length > 1 ? ` <small>${esc(tab.name)}</small>` : ''}</h1>${lastRow < 0 ? '' : parts.map((cols, i) => table(cols, !i)).join('')}${cut ? `<p>Only the first ${cut.toLocaleString()} rows are here.</p>` : ''}${charts}`,
  };
}
// Gets the icons of a sheet before it's printed: the grid only asked for those in
// view. Doesn't hold printing up for long; one that isn't here prints as its name.
export async function iconsForPrinting(tab: Tab): Promise<void> {
  const icons = new Map<string, IconAttrs>();
  for (const cell of Object.values(tab.cells)) { const icon = cellIcon(cell.s); if (icon) icons.set(`${icon.did ?? ''}/${icon.name}`, icon); }
  if (icons.size) await Promise.race([Promise.allSettled([...icons.values()].map(iconArt)), new Promise((done) => { window.setTimeout(done, 4000); })]);
}
// Prints what `current` gives, or lets the browser print the page if it gives
// nothing. Say something with `note` when not all of it fits.
export function mountPrinting(current: () => Printed | undefined, note?: (text: string) => void) {
  let made: HTMLElement[] = [];
  const clear = () => { for (const element of made) element.remove(); made = []; document.body.classList.remove('is-printing-sheet'); };
  onPage(window, 'beforeprint', () => {
    clear();
    const what = current();
    if (!what) return;
    const { html, wide, cut } = printHtml(what);
    const page = document.createElement('style');
    page.textContent = `@page { margin: 12mm; size: ${wide ? 'landscape' : 'portrait'}; }`;
    const box = document.createElement('div');
    box.className = box.id = 'sheet-print';
    box.innerHTML = html;
    made = [page, box];
    document.body.append(page, box);
    document.body.classList.add('is-printing-sheet');
    if (cut) note?.(`Only the first ${cut.toLocaleString()} rows are printed.`);
  });
  onPage(window, 'afterprint', clear);
}
