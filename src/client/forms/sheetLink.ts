// The spreadsheet linked to a form ("Link to Sheets"). Responses are written
// to one tab of an AT Drive spreadsheet: a Timestamp and Respondent column,
// then one column per question, and for a form with logic the ending each person
// reached, the pages they went through, their scores and what their link carried.
// New responses are added as new rows and edited ones update their row.
//
// The owner can sort it, insert and delete rows and columns, and add their own.
// So nothing is found by its position: the tab keeps a key for each row and
// column written here (rowKeys and colKeys), which move with them. Only those
// cells are ever written again, and one the owner deleted stays deleted.
// A row's key is a salted hash, since the spreadsheet may be shared and
// shouldn't say which account answered beyond what its cells do.

import { addr, cleanTabName, colName, MAX_COLS, MAX_ROWS, newTabId, parseAddr, type Tab, type Workbook } from '../sheets/model.ts';
import { setCell, uniqueTabName } from '../sheets/ops.ts';
import { DEFAULT_SETTINGS, isHidden, isQuestion, type FormItem, type FormResponse, type FormSettings } from './model.ts';
import { answerOrNotShown, extraColumns } from './outcomes.ts';

export type SheetLink = {
  rkey: string;
  tab: string;
  // Question ids in the order their columns were added. What logic adds is
  // among them, starting with an @ (see extraColumns).
  columns: string[];
  // Response keys ('{did} {rkey}') that have been written.
  rows: string[];
  // When each of those was last changed, as written, in the same order.
  updated?: string[];
  // Mixed into the rows' keys. Links made before rows had keys have none.
  salt?: string;
  syncedAt?: string;
};

export const RESPONSES_TAB = 'Form responses 1';
const FIXED_COLUMNS = 2;

export function sheetLinkFrom(value: unknown): SheetLink | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.rkey !== 'string' || !raw.rkey) return undefined;
  const strings = (list: unknown) => (Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : []);
  return {
    rkey: raw.rkey,
    tab: typeof raw.tab === 'string' ? raw.tab : '',
    columns: strings(raw.columns),
    rows: strings(raw.rows),
    updated: Array.isArray(raw.updated) ? strings(raw.updated) : undefined,
    salt: typeof raw.salt === 'string' ? raw.salt : undefined,
    syncedAt: typeof raw.syncedAt === 'string' ? raw.syncedAt : undefined,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');
// Local time in a form the spreadsheet reads as a date and time.
export function timestampText(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// What people typed always stays text: a leading apostrophe stops "=…" from
// running as a formula (and keeps a typed apostrophe).
export const cellText = (text: string) => (/^['=]/.test(text) ? `'${text}` : text);

// `unmatched` counts earlier rows of an old link that couldn't be told apart.
export type SyncResult = { workbook: Workbook; link: SheetLink; added: number; updated: number; unmatched: number };

function hashed(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(text.length - 1 - i), 0x85ebca6b);
  }
  return [a, b].map((n) => (n >>> 0).toString(36)).join('-');
}

const inverted = (keys: Record<string, string> | undefined) => new Map(Object.entries(keys || {}).map(([at, key]) => [key, Number(at)]));
const textAt = (tab: Tab, row: number, col: number) => tab.cells[addr(row, col)]?.v ?? '';

// A link from before rows and columns had keys: finds what it wrote by what's
// in the cells. Anything that can't be told apart for sure is left alone.
function adopt(tab: Tab, link: SheetLink, responses: FormResponse[], who: (did: string) => string, titleOf: (id: string) => string | undefined, rowKey: (key: string) => string) {
  const cells = Object.keys(tab.cells).map((name) => parseAddr(name)!);
  const lastRow = cells.reduce((last, { row }) => Math.max(last, row), 0);
  const lastCol = cells.reduce((last, { col }) => Math.max(last, col), 0);
  const byKey = new Map(responses.map((response) => [response.key, response]));
  const rows: Record<string, string> = {};
  const allRows = Array.from({ length: lastRow }, (_, i) => i + 1);
  const timeOf = (response: FormResponse) => cellText(timestampText(response.createdAt));
  // By time and name, then by a time only one row and one response have: the
  // name may be written differently now.
  let unmatched = 0;
  const later: FormResponse[] = [];
  link.rows.forEach((key, index) => {
    const response = byKey.get(key);
    if (!response) return;
    const name = cellText(who(response.did));
    const fits = (row: number) => !rows[row] && textAt(tab, row, 0) === timeOf(response) && textAt(tab, row, 1) === name;
    const found = fits(index + 1) ? [index + 1] : allRows.filter(fits);
    if (found.length === 1) rows[found[0]] = rowKey(key); else later.push(response);
  });
  for (const response of later) {
    const time = timeOf(response);
    const found = allRows.filter((row) => !rows[row] && textAt(tab, row, 0) === time);
    if (found.length === 1 && responses.filter((other) => timeOf(other) === time).length === 1) rows[found[0]] = rowKey(response.key);
    else unmatched += 1;
  }
  const cols: Record<string, string> = {};
  const titles = link.columns.map((id) => cellText(titleOf(id) ?? ''));
  const header = Array.from({ length: lastCol + 1 }, (_, col) => textAt(tab, 0, col));
  link.columns.forEach((id, index) => {
    const at = index + FIXED_COLUMNS;
    const found = header.flatMap((value, col) => (col >= FIXED_COLUMNS && titles[index] && value === titles[index] ? [col] : []));
    if (found.includes(at) && !cols[at]) cols[at] = id;
    else if (found.length === 1 && !cols[found[0]]) cols[found[0]] = id;
    // Renamed or deleted since: still in its place, under no other question's title.
    else if (!found.length && header[at] && !titles.includes(header[at]) && !cols[at]) cols[at] = id;
  });
  tab.rowKeys = rows;
  tab.colKeys = cols;
  return unmatched;
}

export function syncResponses(
  source: Workbook,
  sourceLink: SheetLink,
  items: FormItem[],
  responses: FormResponse[],
  who: (did: string) => string,
  hidden: Set<string>,
  now = new Date().toISOString(),
  settings: FormSettings = DEFAULT_SETTINGS,
): SyncResult {
  const workbook = JSON.parse(JSON.stringify(source)) as Workbook;
  const link: SheetLink = { ...sourceLink, columns: [...sourceLink.columns], rows: [...sourceLink.rows] };
  const legacy = !link.salt;
  link.salt ||= newTabId() + newTabId();
  const rowKey = (key: string) => hashed(`${link.salt} ${key}`);
  link.updated = link.rows.map((_, index) => sourceLink.updated?.[index] ?? '');
  let tab = workbook.tabs.find((t) => t.id === link.tab);
  const fresh = !tab;
  if (!tab) {
    // The tab is new, or was deleted: start it again.
    tab = { id: newTabId(), name: uniqueTabName(workbook, cleanTabName(RESPONSES_TAB)), cells: {} };
    workbook.tabs.push(tab);
    link.tab = tab.id;
    link.rows = [];
    link.columns = [];
    link.updated = [];
    link.syncedAt = undefined;
  }
  const sheet = tab;
  const questions = items.filter(isQuestion);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const extras = new Map(extraColumns(items, settings, responses.filter((response) => !isHidden(hidden, response))).map((column) => [column.id, column]));
  const titleOf = (id: string) => {
    const question = byId.get(id);
    return extras.get(id)?.title ?? (question && (question.title || 'Untitled question'));
  };
  let unmatched = 0;
  if (legacy && !fresh) {
    unmatched = adopt(sheet, link, responses, who, titleOf, rowKey);
    // What was written before the last sync is taken to be up to date.
    const since = Date.parse(link.syncedAt ?? '');
    const byKey = new Map(responses.map((response) => [response.key, response]));
    link.updated = link.rows.map((key) => {
      const response = byKey.get(key);
      return response && Date.parse(response.updatedAt) <= since ? response.updatedAt : '';
    });
  }

  // The header row, bold and frozen until someone wants it otherwise.
  const heading = (at: number, v: string) => {
    const now = sheet.cells[addr(0, at)];
    setCell(sheet, 0, at, { v, s: now?.v ? now.s : { b: true } });
  };
  heading(0, 'Timestamp');
  heading(1, 'Respondent');
  if (fresh) sheet.frozenRows = 1;
  sheet.cols = { [colName(0)]: 160, [colName(1)]: 180, ...(sheet.cols || {}) };

  const colKeys = sheet.colKeys ??= {};
  // Cut and pasted, or emptied: a key stays where it was, so follow the
  // heading, or forget a column with nothing left in it.
  const used = () => new Set(Object.keys(sheet.cells).map((name) => parseAddr(name)!.col));
  const filled = used();
  for (const [at, id] of Object.entries(colKeys)) {
    const title = titleOf(id);
    const wanted = title ? cellText(title) : '';
    if (textAt(sheet, 0, Number(at)) === wanted) continue;
    // With anything still in it, it's the same column under another heading.
    if (filled.has(Number(at))) continue;
    const moved = wanted ? [...filled].find((col) => col >= FIXED_COLUMNS && !colKeys[col] && textAt(sheet, 0, col) === wanted) : undefined;
    if (moved !== undefined) colKeys[moved] = id;
    delete colKeys[at];
  }

  // A column for each question that has never had one, past the last one and
  // clear of the owner's own.
  const taken = used();
  let col = Math.max(FIXED_COLUMNS - 1, ...Object.keys(colKeys).map(Number)) + 1;
  for (const id of [...questions.map((q) => q.id), ...extras.keys()]) {
    if (link.columns.includes(id)) continue;
    while (taken.has(col) || colKeys[col]) col += 1;
    if (col >= MAX_COLS) break;
    colKeys[col] = id;
    link.columns.push(id);
    col += 1;
  }
  for (const [at, id] of Object.entries(colKeys)) {
    // A deleted question keeps its column and heading.
    const title = titleOf(id);
    if (title) heading(Number(at), cellText(title));
  }

  const writeRow = (row: number, response: FormResponse) => {
    const keep = (at: number) => sheet.cells[addr(row, at)]?.s;
    setCell(sheet, row, 0, { v: timestampText(response.createdAt), s: keep(0) });
    setCell(sheet, row, 1, { v: cellText(who(response.did)), s: keep(1) });
    for (const [at, id] of Object.entries(colKeys)) {
      const question = byId.get(id);
      const text = extras.get(id)?.text(response) ?? (question && answerOrNotShown(question, response));
      if (text !== undefined) setCell(sheet, row, Number(at), { v: cellText(text), s: keep(Number(at)) });
    }
  };

  const rowKeys = sheet.rowKeys ??= {};
  const placed = inverted(rowKeys);
  // A row for a new response: after the last one, clear in every column that
  // gets written, so a total under the responses isn't written over.
  const managed = [0, 1, ...Object.keys(colKeys).map(Number)];
  let next = Object.keys(rowKeys).reduce((last, row) => Math.max(last, Number(row)), 0) + 1;
  const freeRow = () => {
    while (next < MAX_ROWS && (rowKeys[next] || managed.some((at) => textAt(sheet, next, at)))) next += 1;
    return next < MAX_ROWS ? next : undefined;
  };

  // Where a row's key is, unless its cells were cut and pasted elsewhere, or
  // emptied. Undefined when there's no row that's safe to write to.
  const times = new Set(responses.map((response) => cellText(timestampText(response.createdAt))));
  const rowOf = (response: FormResponse, at: number, key: string): number | undefined => {
    const time = cellText(timestampText(response.createdAt));
    if (textAt(sheet, at, 0) === time) return at;
    const name = cellText(who(response.did));
    const moved = Object.keys(sheet.cells).map((cell) => parseAddr(cell)!)
      .filter(({ row, col }) => col === 0 && row > 0 && !rowKeys[row] && textAt(sheet, row, 0) === time && textAt(sheet, row, 1) === name);
    if (moved.length === 1) {
      delete rowKeys[at];
      rowKeys[moved[0].row] = key;
      return moved[0].row;
    }
    // Emptied, or now holding someone else's answers. Anything else is the
    // owner's time zone or their own wording, on the same response.
    const there = textAt(sheet, at, 0);
    return there && !times.has(there) ? at : undefined;
  };

  let added = 0;
  let updated = 0;
  const known = new Map(link.rows.map((key, index) => [key, index]));
  const ordered = [...responses].sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
  for (const response of ordered) {
    if (isHidden(hidden, response)) continue;
    const key = rowKey(response.key);
    const row = placed.get(key);
    const index = known.get(response.key);
    if (row === undefined) {
      // Written before and gone now: the owner deleted it.
      if (index !== undefined) continue;
      const free = freeRow();
      if (free === undefined) continue;
      rowKeys[free] = key;
      writeRow(free, response);
      link.rows.push(response.key);
      link.updated.push(response.updatedAt);
      added += 1;
      continue;
    }
    if (index !== undefined && link.updated[index] === response.updatedAt) continue;
    const target = rowOf(response, row, key);
    if (target !== undefined) { writeRow(target, response); updated += 1; }
    if (index === undefined) {
      // In the sheet already, though the link was saved without saying so.
      link.rows.push(response.key);
      link.updated.push(response.updatedAt);
    } else if (target !== undefined) link.updated[index] = response.updatedAt;
  }
  if (!Object.keys(rowKeys).length) delete sheet.rowKeys;
  if (!Object.keys(colKeys).length) delete sheet.colKeys;
  link.syncedAt = now;
  return { workbook, link, added, updated, unmatched };
}
