import { isPacked, shortened, workbookText } from './packedSheet.ts';
import { hiddenCommentsOf, resolvePds } from './share.ts';

// Shared spreadsheets: a public cc.coffeencode.docs.sheetShare record in the
// owner's repo, read at /app/sheets/{did}/{rkey}. The Worker uses this for
// link previews; the browser uses it to show the spreadsheet.

export const SHEET_SHARE_COLLECTION = 'cc.coffeencode.docs.sheetShare';
export const SHARED_SHEET_ROUTE = /^\/app\/sheets\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~:-]{1,512})\/?$/;
export const sharedSheetPath = (did: string, rkey: string) => `/app/sheets/${did}/${encodeURIComponent(rkey)}`;
export const sheetShareUri = (did: string, rkey: string) => `at://${did}/${SHEET_SHARE_COLLECTION}/${rkey}`;
export const sheetPreviewImagePath = (did: string, rkey: string) => `/og/sheet/${did}/${encodeURIComponent(rkey)}.png`;

export type SharedSheet = {
  did: string;
  rkey: string;
  pds: string;
  cid?: string;
  title: string;
  updatedAt?: string;
  workbook: Record<string, unknown>;
  // As for a document (share.ts): whether people with the link may comment,
  // and the comments the owner removed.
  allowComments?: boolean;
  hiddenComments?: string[];
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');

export const sheetTitle = (record: Record<string, unknown>) => str(record.title).trim() || 'Untitled spreadsheet';

// The first of what's in it, for the link preview. One that's stored compressed
// has it written alongside: the Worker shouldn't have to read 3 MB for a line.
export function sheetShareDescription(stored: Record<string, unknown>, maxLength = 200): string {
  return isPacked(stored) ? shortened(str(stored.about), maxLength) : workbookText(stored, maxLength);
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
    allowComments: value.allowComments === true,
    hiddenComments: hiddenCommentsOf(value.hiddenComments),
  };
}
