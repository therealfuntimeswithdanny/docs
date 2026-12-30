import { ChartLayer } from './charts.ts';
import { Engine, isFormula } from './engine.ts';
import { Grid, type GridOptions, type Point } from './grid.ts';
import { addr, colName, type Tab, type Workbook } from './model.ts';
import { ensureFonts } from './webFonts.ts';

// A read-only view of a workbook: the grid and a row of sheet tabs. Used for
// saved versions and shared spreadsheets.

// The selected cells' address, and what's in the active one (a formula, not
// its result), for the bar above the grid.
export function showSelection(grid: Grid, tab: Tab | undefined, name: HTMLElement, value: HTMLElement) {
  const r = grid.range();
  const first = `${colName(r.c1)}${r.r1 + 1}`;
  name.textContent = r.r1 === r.r2 && r.c1 === r.c2 ? first : `${first}:${colName(r.c2)}${r.r2 + 1}`;
  const cell = tab?.cells[addr(grid.active.row, grid.active.col)];
  value.textContent = cell ? (isFormula(cell.v) ? cell.v : cell.v.replace(/^'/, '')) : '';
}

export function mountReadOnlyWorkbook(container: HTMLElement, workbook: Workbook, onSelect?: (grid: Grid) => void, onRender?: () => void, cellMark?: GridOptions['cellMark']) {
  container.classList.add('sheet-viewer');
  const gridBox = document.createElement('div');
  gridBox.className = 'sheet-viewer__grid';
  const tabsBar = document.createElement('div');
  tabsBar.className = 'sheet-tabs__list sheet-viewer__tabs';
  tabsBar.setAttribute('role', 'tablist');
  tabsBar.setAttribute('aria-label', 'Sheets');
  container.replaceChildren(gridBox, tabsBar);
  let book = workbook;
  const engine = new Engine(workbook);
  let active = 0;
  const grid = new Grid(gridBox, {
    tab: () => book.tabs[active],
    tabIndex: () => active,
    engine: () => engine,
  }, { readOnly: true, cellMark, onSelectionChange: () => onSelect?.(grid), onRender: () => { charts?.draw(); onRender?.(); } });
  const charts: ChartLayer | undefined = new ChartLayer(grid, { workbook: () => book, tabIndex: () => active, engine: () => engine });
  gridBox.setAttribute('aria-readonly', 'true');
  gridBox.addEventListener('keydown', (event) => { if (grid.handleNavKey(event)) event.preventDefault(); });
  const goTo = ({ tab, row, col }: Point & { tab: number }) => {
    if (tab !== active) {
      active = tab;
      grid.resetSize();
      grid.container.scrollTo(0, 0);
      renderTabs();
    }
    grid.select({ row, col });
  };
  const renderTabs = () => {
    tabsBar.replaceChildren(...book.tabs.map((tab, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sheet-tab';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(i === active));
      button.textContent = tab.name;
      button.addEventListener('click', () => goTo({ tab: i, row: 0, col: 0 }));
      return button;
    }));
    tabsBar.hidden = book.tabs.length < 2;
  };
  // The same spreadsheet, changed by someone: whoever is reading stays on the
  // tab they're on, where they are in it.
  const update = (next: Workbook) => {
    const { id } = book.tabs[active];
    const tabsBefore = book.tabs.map((tab) => tab.id + tab.name).join('\n');
    book = next;
    const at = next.tabs.findIndex((tab) => tab.id === id);
    active = at < 0 ? Math.min(active, next.tabs.length - 1) : at;
    engine.reset(next);
    if (at < 0) { grid.resetSize(); grid.container.scrollTo(0, 0); }
    if (at < 0 || tabsBefore !== next.tabs.map((tab) => tab.id + tab.name).join('\n')) renderTabs();
    grid.render();
    onSelect?.(grid);
    void ensureFonts(next);
  };
  renderTabs();
  grid.render();
  void ensureFonts(workbook);
  return { grid, engine, activeTab: () => active, tab: () => book.tabs[active].id, goTo, update };
}
