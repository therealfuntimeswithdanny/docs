// The spreadsheet linked to a form ("Link to Sheets"). Responses are written
// to one tab of an AT Drive spreadsheet: a Timestamp and Respondent column,
// then one column per question, and for a form with logic the ending each person
// reached and the pages they went through. New responses are added as new rows, edited
// ones update their row, and everything else on the sheet is left alone, so
// people can add their own columns, formulas and tabs.

import { addr, cleanTabName, colName, MAX_COLS, MAX_ROWS, newTabId, type Workbook } from '../sheets/model.ts';
import { setCell, uniqueTabName } from '../sheets/ops.ts';
import { DEFAULT_SETTINGS, isQuestion, type FormItem, type FormResponse, type FormSettings } from './model.ts';
import { answerOrNotShown, outcomesIn } from './outcomes.ts';

export type SheetLink = {
  rkey: string;
  tab: string;
  // Question ids, in column order after Timestamp and Respondent. Ending and
  // Path are among them, as '@ending' and '@path'.
  columns: string[];
  // Response keys ('{did} {rkey}'), in row order after the header row.
  rows: string[];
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

export type SyncResult = { workbook: Workbook; link: SheetLink; added: number; updated: number };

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
  let tab = workbook.tabs.find((t) => t.id === link.tab);
  if (!tab) {
    // The tab is new, or was deleted: start it again.
    tab = { id: newTabId(), name: uniqueTabName(workbook, cleanTabName(RESPONSES_TAB)), cells: {} };
    workbook.tabs.push(tab);
    link.tab = tab.id;
    link.rows = [];
    link.syncedAt = undefined;
  }
  const questions = items.filter(isQuestion);
  for (const question of questions) if (!link.columns.includes(question.id)) link.columns.push(question.id);
  const outcomes = outcomesIn(items, settings);
  const extras = new Map([['@ending', { title: 'Ending', text: outcomes.ending }], ['@path', { title: 'Path', text: outcomes.path }]]);
  if (responses.some((response) => response.outcome && !hidden.has(response.key))) for (const id of extras.keys()) if (!link.columns.includes(id)) link.columns.push(id);
  link.columns = link.columns.slice(0, MAX_COLS - FIXED_COLUMNS);
  const byId = new Map(questions.map((q) => [q.id, q]));

  // The header row, bold and frozen.
  const bold = { b: true };
  setCell(tab, 0, 0, { v: 'Timestamp', s: bold });
  setCell(tab, 0, 1, { v: 'Respondent', s: bold });
  link.columns.forEach((id, index) => {
    const question = byId.get(id);
    const title = extras.get(id)?.title ?? (question && (question.title || 'Untitled question'));
    // A deleted question keeps its column and heading.
    if (title) setCell(tab!, 0, index + FIXED_COLUMNS, { v: cellText(title), s: bold });
  });
  tab.frozenRows = 1;
  tab.cols = { [colName(0)]: 160, [colName(1)]: 180, ...(tab.cols || {}) };

  const writeRow = (row: number, response: FormResponse) => {
    const keep = (col: number) => tab!.cells[addr(row, col)]?.s;
    setCell(tab!, row, 0, { v: timestampText(response.createdAt), s: keep(0) });
    setCell(tab!, row, 1, { v: cellText(who(response.did)), s: keep(1) });
    link.columns.forEach((id, index) => {
      const question = byId.get(id);
      const text = extras.get(id)?.text(response) ?? (question && answerOrNotShown(question, response));
      if (text === undefined) return;
      const col = index + FIXED_COLUMNS;
      setCell(tab!, row, col, { v: cellText(text), s: keep(col) });
    });
  };

  let added = 0;
  let updated = 0;
  const since = link.syncedAt ? Date.parse(link.syncedAt) : NaN;
  const ordered = [...responses].sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
  for (const response of ordered) {
    if (hidden.has(response.key)) continue;
    const index = link.rows.indexOf(response.key);
    if (index === -1) {
      if (link.rows.length + 1 >= MAX_ROWS) continue;
      link.rows.push(response.key);
      writeRow(link.rows.length, response);
      added += 1;
    } else if (!Number.isFinite(since) || (Date.parse(response.updatedAt) || 0) > since) {
      writeRow(index + 1, response);
      updated += 1;
    }
  }
  link.syncedAt = now;
  return { workbook, link, added, updated };
}
