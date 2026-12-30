import { inertText, parseCsv, tabFromRows } from './csv.ts';
import { dateOrder } from '../dateOrder.ts';
import type { Engine } from './engine.ts';
import { displayOf } from './format.ts';
import { addr, emptyTab, usedExtent, type Tab, type Workbook } from './model.ts';

// Reading spreadsheet files in and writing them out: shared by the editor,
// the home page and shared spreadsheets.

export const SHEET_IMPORT_ACCEPT = '.csv,.tsv,.txt,.xlsx';
export const isSheetImportable = (file: File) => /\.(csv|tsv|txt|xlsx)$/i.test(file.name);

export const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
export const safeFileName = (title: string, extension: string) => `${(title.trim() || 'Untitled spreadsheet').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.${extension}`;

// Reads a CSV or Excel file into new tabs (named after the file for CSV).
export async function tabsFromFile(file: File): Promise<{ tabs: Tab[]; truncated: boolean }> {
  if (/\.xlsx$/i.test(file.name)) {
    const { xlsxToTabs } = await import('./xlsx.ts');
    return xlsxToTabs(new Uint8Array(await file.arrayBuffer()));
  }
  const text = await file.text();
  const rows = parseCsv(text, /\.tsv$/i.test(file.name) ? '\t' : undefined);
  const name = file.name.replace(/\.[^.]+$/, '') || 'Imported';
  const { tab, truncated } = tabFromRows(rows, emptyTab(name.slice(0, 31)), dateOrder());
  return { tabs: [tab], truncated };
}

// The rows of displayed text in one tab, for CSV.
export function tabDisplayRows(workbook: Workbook, tabIndex: number, engine: Engine): string[][] {
  const tab = workbook.tabs[tabIndex];
  const { rows, cols } = usedExtent(tab);
  const out: string[][] = [];
  for (let r = 0; r <= rows; r += 1) {
    const row: string[] = [];
    for (let c = 0; c <= cols; c += 1) {
      const cell = tab.cells[addr(r, c)];
      if (!cell) { row.push(''); continue; }
      const result = engine.result(tabIndex, r, c);
      const { text } = displayOf(result, cell.s);
      // Only text can be mistaken for a formula: -$5.00 is a number.
      row.push(typeof result.value === 'string' ? inertText(text) : text);
    }
    out.push(row);
  }
  return out;
}
