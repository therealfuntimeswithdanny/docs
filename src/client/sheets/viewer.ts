import { Engine } from './engine.ts';
import { Grid } from './grid.ts';
import type { Workbook } from './model.ts';
import { ensureFonts } from './webFonts.ts';

// A read-only view of a workbook: the grid and a row of sheet tabs. Used for
// saved versions and shared spreadsheets.

export function mountReadOnlyWorkbook(container: HTMLElement, workbook: Workbook, onSelect?: (grid: Grid) => void) {
  container.classList.add('sheet-viewer');
  const gridBox = document.createElement('div');
  gridBox.className = 'sheet-viewer__grid';
  const tabsBar = document.createElement('div');
  tabsBar.className = 'sheet-tabs__list sheet-viewer__tabs';
  tabsBar.setAttribute('role', 'tablist');
  tabsBar.setAttribute('aria-label', 'Sheets');
  container.replaceChildren(gridBox, tabsBar);
  const engine = new Engine(workbook);
  let active = 0;
  const grid = new Grid(gridBox, {
    tab: () => workbook.tabs[active],
    tabIndex: () => active,
    engine: () => engine,
  }, { readOnly: true, onSelectionChange: () => onSelect?.(grid) });
  gridBox.setAttribute('aria-readonly', 'true');
  gridBox.addEventListener('keydown', (event) => { if (grid.handleNavKey(event)) event.preventDefault(); });
  const renderTabs = () => {
    tabsBar.replaceChildren(...workbook.tabs.map((tab, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sheet-tab';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(i === active));
      button.textContent = tab.name;
      button.addEventListener('click', () => {
        active = i;
        grid.resetSize();
        grid.container.scrollTo(0, 0);
        grid.select({ row: 0, col: 0 });
        renderTabs();
      });
      return button;
    }));
    tabsBar.hidden = workbook.tabs.length < 2;
  };
  renderTabs();
  grid.render();
  void ensureFonts(workbook);
  return { grid, engine, activeTab: () => active };
}
