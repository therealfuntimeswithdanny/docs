import { datesInRows, type DateOrder } from './dates.ts';
import { addr, MAX_COLS, MAX_ROWS, type Tab } from './model.ts';

// CSV (and TSV) in and out. Imported values are kept as typed text, so
// numbers and dates are still understood; anything starting with "=" stays
// text rather than becoming a formula someone else wrote.

export function parseCsv(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const sep = delimiter || guessDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      field += ch; i += 1; continue;
    }
    if (ch === '"' && field === '') { quoted = true; i += 1; continue; }
    if (ch === sep) { row.push(field); field = ''; i += 1; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch; i += 1;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function guessDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const counts = [',', '\t', ';'].map((sep) => [sep, firstLine.split(sep).length] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 1 ? counts[0][0] : ',';
}

export function tabFromRows(rows: string[][], tab: Tab, order: DateOrder = 'mdy'): { tab: Tab; truncated: boolean } {
  const dated = datesInRows(rows, order);
  let truncated = rows.length > MAX_ROWS;
  rows.slice(0, MAX_ROWS).forEach((cells, r) => {
    if (cells.length > MAX_COLS) truncated = true;
    cells.slice(0, MAX_COLS).forEach((value, c) => {
      if (value === '') return;
      const text = !wasInert(value) && (value.startsWith('=') || value.startsWith("'"));
      tab.cells[addr(r, c)] = text ? { v: `'${value}` } : dated(r, c);
    });
  });
  return { tab, truncated };
}

// Spreadsheet apps run a cell of a CSV file that starts like a formula. A
// leading apostrophe makes it text; numbers are left alone.
const RUNS = /^[=+\-@\t\r]/;
export const inertText = (value: string) => (RUNS.test(value) && !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%?$/i.test(value) ? `'${value}` : value);
// What inertText wrote, read back.
const wasInert = (value: string) => value.startsWith("'") && RUNS.test(value.slice(1));

const quote = (value: string, sep: string) => (value.includes(sep) || /["\r\n]/.test(value) || /^\s|\s$/.test(value)
  ? `"${value.replace(/"/g, '""')}"` : value);

// Rows of displayed text in, CSV text out.
export function toCsv(rows: string[][], sep = ','): string {
  return rows.map((row) => row.map((value) => quote(value, sep)).join(sep)).join('\r\n');
}
