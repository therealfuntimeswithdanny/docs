import { isFormula, parseLiteral } from './engine.ts';
import { addr, type CellStyle, cloneWorkbook, parseAddr, parseRect, type Tab, type Workbook } from './model.ts';

// What a spreadsheet leaves out when it becomes a template.

// A tab that AT Forms writes responses to starts with these two columns (see
// forms/sheetLink.ts). They stay when the tab is duplicated, the spreadsheet
// is copied, or the form is unlinked or deleted, so they find answers that
// the link no longer points to.
const isResponsesTab = (tab: Tab) => tab.cells[addr(0, 0)]?.v === 'Timestamp' && tab.cells[addr(0, 1)]?.v === 'Respondent';

export const hasResponses = (workbook: Workbook) => workbook.tabs.some(isResponsesTab);

// The workbook without anyone's answers: each responses tab keeps only its
// row of column headings. `linkedTab` is the id of the one the form fills in,
// which may have been given other headings.
export function withoutResponses(workbook: Workbook, linkedTab?: string): Workbook {
  const copy = cloneWorkbook(workbook);
  for (const tab of copy.tabs) {
    if (tab.id !== linkedTab && !isResponsesTab(tab)) continue;
    tab.cells = Object.fromEntries(Object.entries(tab.cells).filter(([key]) => parseAddr(key)?.row === 0));
    delete tab.rowKeys;
    delete tab.colKeys;
    // Its values are answers.
    delete tab.filter;
    const merges = tab.merges?.filter((range) => parseRect(range)?.r2 === 0);
    if (merges?.length) tab.merges = merges; else delete tab.merges;
  }
  return copy;
}

// The workbook without the numbers and dates people typed. Labels, formulas
// and formatting stay, including a format that came from how a number was
// typed ($1,200 or 15%), so what's typed there next looks the same.
export function withoutNumbers(workbook: Workbook): Workbook {
  const copy = cloneWorkbook(workbook);
  for (const tab of copy.tabs) {
    // What it asks for can be those numbers.
    if (tab.filter) tab.filter = { cells: tab.filter.cells };
    for (const [key, cell] of Object.entries(tab.cells)) {
      if (isFormula(cell.v)) continue;
      const { value, hint } = parseLiteral(cell.v, cell.s?.fmt);
      if (typeof value !== 'number') continue;
      const style: CellStyle = { ...(hint && !cell.s?.fmt ? { fmt: hint.fmt, ...(hint.dp !== undefined ? { dp: hint.dp } : {}), ...(hint.cur ? { cur: hint.cur } : {}) } : {}), ...cell.s };
      if (Object.keys(style).length) tab.cells[key] = { v: '', s: style };
      else delete tab.cells[key];
    }
  }
  return copy;
}
