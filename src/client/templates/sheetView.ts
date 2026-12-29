import { draftEscapeHtml as esc } from '../html.ts';
import { hydrateIcons, iconHtml } from '../icons/kit.ts';
import { Engine } from '../sheets/engine.ts';
import { displayOf } from '../sheets/format.ts';
import { styleCss } from '../sheets/grid.ts';
import { addr, cellIcon, colName, colWidth, mergeRects, rowLayout, styleIn, type Workbook } from '../sheets/model.ts';
import { mountReadOnlyWorkbook, showSelection } from '../sheets/viewer.ts';
import { ensureFonts } from '../sheets/webFonts.ts';
import { SHEET_STARTERS } from './sheetStarters.ts';
import { emptyThumb, type TemplateView } from './view.ts';

// How a spreadsheet template looks: a read-only grid, and the top left cells
// of its first tab on a card.

// The size of the card's picture before it's scaled down (see
// .template-thumb__grid in app.css).
const THUMB_WIDTH = 440;
const THUMB_HEIGHT = 530;

export const sheetView: TemplateView = {
  starters: SHEET_STARTERS,

  // Fonts from Google Fonts aren't loaded for it: it falls back to the page's.
  thumb: ({ body }) => {
    const thumb = emptyThumb('sheet');
    // Bodies always come through workbookFrom (see templateFrom).
    const workbook = body as unknown as Workbook;
    const tab = workbook.tabs[0];
    const engine = new Engine(workbook);
    const layout = rowLayout(tab);
    const cols: number[] = [];
    for (let width = 0; width < THUMB_WIDTH; width += colWidth(tab, cols.length - 1)) cols.push(cols.length);
    let rows = 0;
    while (layout.top(rows) < THUMB_HEIGHT) rows += 1;
    const merges = mergeRects(tab);

    const table = document.createElement('table');
    table.className = 'template-thumb__grid';
    table.style.width = `${cols.reduce((sum, col) => sum + colWidth(tab, col), 0)}px`;
    const group = document.createElement('colgroup');
    for (const col of cols) {
      const element = document.createElement('col');
      element.style.width = `${colWidth(tab, col)}px`;
      group.append(element);
    }
    const tbody = document.createElement('tbody');
    for (let row = 0; row < rows; row += 1) {
      const tr = document.createElement('tr');
      tr.style.height = `${layout.height(row)}px`;
      for (const col of cols) {
        const merge = merges.find((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2);
        if (merge && (merge.r1 !== row || merge.c1 !== col)) continue;
        const td = document.createElement('td');
        if (merge) {
          td.colSpan = Math.min(merge.c2, cols.length - 1) - col + 1;
          td.rowSpan = Math.min(merge.r2, rows - 1) - row + 1;
        }
        const style = styleIn(tab, tab.cells[addr(row, col)]?.s);
        const { text, align } = displayOf(engine.result(0, row, col), style);
        const icon = cellIcon(style);
        td.innerHTML = `${icon ? iconHtml(icon) : ''}${esc(text)}`;
        td.style.cssText = styleCss(style, align, layout.height(row));
        tr.append(td);
      }
      tbody.append(tr);
    }
    table.append(group, tbody);
    thumb.append(table);
    void hydrateIcons(thumb);
    return thumb;
  },

  show: async (container, { body }) => {
    const workbook = body as unknown as Workbook;
    container.innerHTML = `
      <div class="shared-sheet__cell" aria-live="polite"><span data-shared-cell-name>${colName(0)}1</span><span data-shared-cell-value></span></div>
      <div class="shared-sheet__view" data-shared-view></div>`;
    const name = container.querySelector<HTMLElement>('[data-shared-cell-name]')!;
    const value = container.querySelector<HTMLElement>('[data-shared-cell-value]')!;
    const view = mountReadOnlyWorkbook(container.querySelector<HTMLElement>('[data-shared-view]')!, workbook,
      (grid) => showSelection(grid, workbook.tabs[view.activeTab()], name, value));
    showSelection(view.grid, workbook.tabs[0], name, value);
    // fonts.ready alone can settle before a web font's stylesheet arrives.
    await Promise.race([ensureFonts(workbook).then(() => document.fonts.ready), new Promise((resolve) => window.setTimeout(resolve, 6000))]);
  },
};
