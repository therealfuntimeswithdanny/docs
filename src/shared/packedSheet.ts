import { deflateSync, Inflate } from 'fflate';

// How a large spreadsheet is stored. An account takes records of up to about
// 1 MB, and a spreadsheet can be 3 MB, so one that's too large to store as it
// is gets compressed into the same field: { packed: "…", about: "…" }, where
// `about` is the first of what's in it, for link previews. Small ones stay as
// they are, so other apps can read them.
//
// Before that, its cells are laid out by column, without their addresses and
// with each kind of formatting written once. What's in a column is alike, so
// it comes out at a half to a quarter of what compressing the cells gives.

type Rec = Record<string, unknown>;
type StoredCell = { v?: unknown; s?: unknown };
// A column: the text of its cells from the top, where a number skips that many
// rows, then their formatting as pairs of an index into `styles` (0: none) and
// how many cells in a row have it.
type Column = [string, Array<string | number>, number[]?];
type Layout = { v: 1; styles: unknown[]; tabs: Array<Rec & { columns: Column[] }> };

// The most a spreadsheet's contents may come to, as JSON.
export const MAX_SHEET_BYTES = 3 * 1024 * 1024;
// The most it's stored as it is, and the most when packed: accounts take
// requests of 1,000,000 bytes for a record, which has more in it than this.
export const PLAIN_SHEET_BYTES = 136 * 1024;
export const PACKED_SHEET_BYTES = 975_000;

export class SheetTooLarge extends Error {
  // How large it is, and may be.
  readonly sizes: string;
  constructor(sizes: string) {
    super(`This spreadsheet is too large to save (${sizes}). Remove some cells or formatting, or split it into two spreadsheets.`);
    this.sizes = sizes;
  }
}

export const bytesIn = (text: string) => new TextEncoder().encode(text).length;
export const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(Math.ceil(bytes / 1024 / 1024 * 10) / 10).toFixed(1).replace(/\.0$/, '')} MB`);

const isRec = (value: unknown): value is Rec => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const isPacked = (value: unknown): value is { packed: string; about?: unknown } => isRec(value) && typeof value.packed === 'string';

const str = (value: unknown) => (typeof value === 'string' ? value : '');
export const shortened = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

// The first few filled cells of the first tab, row by row, for the link
// preview. Formulas are skipped: their results aren't stored.
export function workbookText(workbook: Rec, maxLength = 200): string {
  const tabs = Array.isArray(workbook.tabs) ? workbook.tabs as Array<{ name?: unknown; cells?: unknown }> : [];
  const first = tabs[0];
  const cells = first?.cells && typeof first.cells === 'object' ? first.cells as Record<string, StoredCell> : {};
  const entries = Object.entries(cells)
    .map(([key, cell]) => {
      const m = /^([A-Z]{1,3})(\d+)$/.exec(key);
      const col = m ? [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) : 0;
      return { row: m ? Number(m[2]) : 0, col, text: str(cell?.v) };
    })
    .filter((entry) => entry.row && entry.text && !entry.text.startsWith('='))
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .slice(0, 40);
  const lines: string[] = [];
  let row = -1;
  for (const entry of entries) {
    const text = entry.text.replace(/^'/, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (entry.row !== row) { lines.push(text); row = entry.row; } else lines[lines.length - 1] += ` · ${text}`;
    if (lines.length >= 3) break;
  }
  const text = lines.join(' — ');
  const tabNote = tabs.length > 1 ? ` (${tabs.length} sheets)` : '';
  const result = text ? text + tabNote : '';
  return shortened(result, maxLength);
}

const colNumber = (name: string) => { let n = 0; for (let i = 0; i < name.length; i += 1) n = n * 26 + name.charCodeAt(i) - 64; return n; };

function layoutOf(workbook: Rec): Layout {
  const styles: unknown[] = [];
  const known = new Map<string, number>();
  const styleOf = (style: unknown) => {
    if (style === undefined) return 0;
    const text = JSON.stringify(style);
    let index = known.get(text);
    if (index === undefined) { styles.push(style); index = styles.length; known.set(text, index); }
    return index;
  };
  const tabs = (Array.isArray(workbook.tabs) ? workbook.tabs as Rec[] : []).map(({ cells, ...tab }) => {
    const byColumn = new Map<string, Array<[number, StoredCell]>>();
    for (const [key, cell] of Object.entries((cells ?? {}) as Record<string, StoredCell>)) {
      const at = /^([A-Z]{1,3})([1-9]\d*)$/.exec(key);
      if (!at || !cell) continue;
      let column = byColumn.get(at[1]);
      if (!column) { column = []; byColumn.set(at[1], column); }
      column.push([Number(at[2]), cell]);
    }
    const columns = [...byColumn].sort(([a], [b]) => colNumber(a) - colNumber(b)).map(([name, found]): Column => {
      const texts: Array<string | number> = [];
      const runs: number[] = [];
      let next = 1;
      for (const [row, cell] of found.sort((a, b) => a[0] - b[0])) {
        if (row > next) texts.push(row - next);
        next = row + 1;
        texts.push(typeof cell.v === 'string' ? cell.v : '');
        const style = styleOf(cell.s);
        if (runs.length && runs[runs.length - 2] === style) runs[runs.length - 1] += 1; else runs.push(style, 1);
      }
      return runs.length === 2 && !runs[0] ? [name, texts] : [name, texts, runs];
    });
    return { ...tab, columns };
  });
  return { v: 1, styles, tabs };
}

// Something else, or someone else's record, could otherwise fill the memory of
// whoever opens it: a small record can unpack to nearly anything.
const MAX_UNPACKED = 16 * 1024 * 1024;
const MAX_CELLS = 400_000;
const damaged = () => new Error('This spreadsheet is damaged, or was saved by a newer version of the app. Reload the page to try again.');

function fromLayout(value: unknown): Rec {
  if (!isRec(value) || value.v !== 1 || !Array.isArray(value.tabs) || !Array.isArray(value.styles)) throw damaged();
  const { styles } = value;
  let count = 0;
  const tabs = value.tabs.map((entry) => {
    if (!isRec(entry) || !Array.isArray(entry.columns)) throw damaged();
    const { columns, ...tab } = entry;
    const cells: Record<string, StoredCell> = {};
    for (const column of columns as unknown[]) {
      if (!Array.isArray(column) || typeof column[0] !== 'string' || !Array.isArray(column[1])) throw damaged();
      const [name, texts] = column as Column;
      const runs = Array.isArray(column[2]) ? column[2] as number[] : [];
      let row = 1;
      let run = 0;
      let left = runs[1] ?? 0;
      for (const text of texts) {
        if (typeof text === 'number') { row += text; continue; }
        count += 1;
        if (count > MAX_CELLS) throw new Error('This spreadsheet is too large to open.');
        while (!left && run + 3 < runs.length) { run += 2; left = runs[run + 1]; }
        const style = left ? styles[runs[run] - 1] : undefined;
        if (left) left -= 1;
        cells[`${name}${row}`] = style === undefined ? { v: text } : { v: text, s: style };
        row += 1;
      }
    }
    return { ...tab, cells };
  });
  return { tabs };
}

function pack(workbook: Rec): string {
  const bytes = deflateSync(new TextEncoder().encode(JSON.stringify(layoutOf(workbook))), { level: 6 });
  let binary = '';
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(binary);
}

function unpack(text: string): Rec {
  const parts: Uint8Array[] = [];
  let size = 0;
  let layout: unknown;
  let large = false;
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const inflate = new Inflate((part) => {
      size += part.length;
      if (size > MAX_UNPACKED) { large = true; throw new Error(); }
      parts.push(part);
    });
    for (let at = 0; at < bytes.length; at += 16_384) inflate.push(bytes.subarray(at, at + 16_384), at + 16_384 >= bytes.length);
    const all = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { all.set(part, at); at += part.length; }
    layout = JSON.parse(new TextDecoder().decode(all));
  } catch { throw large ? new Error('This spreadsheet is too large to open.') : damaged(); }
  return fromLayout(layout);
}

// A stored workbook as it is inside, however it's stored. Throws when it can't
// be read: an empty one in its place could be saved over it.
export const unpackedWorkbook = (value: unknown): unknown => (isPacked(value) ? unpack(value.packed) : value);

// A workbook as it's stored, whatever its size, for keeping it somewhere else
// than in a record.
export function packedWorkbook(workbook: Rec, json = JSON.stringify(workbook)): Rec {
  if (isPacked(workbook) || bytesIn(json) <= PLAIN_SHEET_BYTES) return workbook;
  return { packed: pack(workbook), about: workbookText(workbook) };
}

// The same for a record, which has to fit in someone's account.
export function storedWorkbook(workbook: Rec): Rec {
  if (!isPacked(workbook)) {
    const json = JSON.stringify(workbook);
    const size = bytesIn(json);
    if (size > MAX_SHEET_BYTES) throw new SheetTooLarge(`${sizeText(size)}; the most is ${sizeText(MAX_SHEET_BYTES)}`);
    return storedWorkbookOf(packedWorkbook(workbook, json));
  }
  return storedWorkbookOf(workbook);
}
function storedWorkbookOf(stored: Rec): Rec {
  if (isPacked(stored) && stored.packed.length > PACKED_SHEET_BYTES) {
    throw new SheetTooLarge(`${sizeText(stored.packed.length)} once compressed; your account takes about ${sizeText(PACKED_SHEET_BYTES)}`);
  }
  return stored;
}

// A record with its workbook as it's stored. `field` is what holds it.
export function storedSheetRecord(record: Rec, field: 'workbook' | 'content' = 'workbook'): Rec {
  const workbook = record[field];
  return isRec(workbook) ? { ...record, [field]: storedWorkbook(workbook) } : record;
}
