import { resolvePds } from './share.ts';

// Shared spreadsheets: a public cc.coffeencode.docs.sheetShare record in the
// owner's repo, read at /app/sheets/{did}/{rkey}. The Worker uses this for
// link previews; the browser uses it to show the spreadsheet.

export const SHEET_SHARE_COLLECTION = 'cc.coffeencode.docs.sheetShare';
export const SHARED_SHEET_ROUTE = /^\/app\/sheets\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~:-]{1,512})\/?$/;
export const sharedSheetPath = (did: string, rkey: string) => `/app/sheets/${did}/${encodeURIComponent(rkey)}`;
export const sheetPreviewImagePath = (did: string, rkey: string) => `/og/sheet/${did}/${encodeURIComponent(rkey)}.png`;

export type SharedSheet = {
  did: string;
  rkey: string;
  pds: string;
  cid?: string;
  title: string;
  updatedAt?: string;
  workbook: Record<string, unknown>;
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');

export const sheetTitle = (record: Record<string, unknown>) => str(record.title).trim() || 'Untitled spreadsheet';

// The first few filled cells of the first tab, row by row, for the link
// preview. Formulas are skipped: their results aren't stored.
export function sheetShareDescription(workbook: Record<string, unknown>, maxLength = 200): string {
  const tabs = Array.isArray(workbook.tabs) ? workbook.tabs as Array<{ name?: unknown; cells?: unknown }> : [];
  const first = tabs[0];
  const cells = first?.cells && typeof first.cells === 'object' ? first.cells as Record<string, { v?: unknown }> : {};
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
  return result.length > maxLength ? `${result.slice(0, maxLength - 1).trimEnd()}…` : result;
}

export async function fetchSharedSheet(did: string, rkey: string, fetcher: typeof fetch = fetch): Promise<SharedSheet | undefined> {
  const pds = await resolvePds(did, fetcher);
  if (!pds) return undefined;
  const query = new URLSearchParams({ repo: did, collection: SHEET_SHARE_COLLECTION, rkey });
  const response = await fetcher(`${pds}/xrpc/com.atproto.repo.getRecord?${query}`);
  if (!response.ok) return undefined;
  const body = await response.json() as { cid?: string; value?: Record<string, unknown> };
  const value = body.value;
  if (!value || typeof value.workbook !== 'object' || !value.workbook) return undefined;
  return {
    did, rkey, pds,
    cid: body.cid,
    title: sheetTitle(value),
    updatedAt: str(value.updatedAt) || undefined,
    workbook: value.workbook as Record<string, unknown>,
  };
}
