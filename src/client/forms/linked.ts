import { toast } from '../dialog.ts';
import { type DocsStore, createTid, RECORD_BYTE_BUDGET } from '../store.ts';
import { cdnAvatar } from '../../shared/cdn.ts';
import { workbookFrom, type Workbook } from '../sheets/model.ts';
import { itemsFrom, settingsFrom, type FormResponse } from './model.ts';
import { checkedResponses } from './formLogClient.ts';
import { sheetLinkFrom, syncResponses, type SheetLink } from './sheetLink.ts';

// Keeps a form's linked spreadsheet up to date. AT Drive has no server that
// watches for responses, so this runs whenever the owner opens the form's
// responses or the linked spreadsheet.

export type Profile = { handle?: string; displayName?: string; avatar?: string };

// Profiles for many accounts at once, from the public Bluesky AppView.
const profileCache = new Map<string, Profile>();
export async function loadProfiles(dids: string[]): Promise<Map<string, Profile>> {
  const missing = [...new Set(dids)].filter((did) => !profileCache.has(did));
  for (let i = 0; i < missing.length; i += 25) {
    const batch = missing.slice(i, i + 25);
    try {
      const query = batch.map((did) => `actors=${encodeURIComponent(did)}`).join('&');
      const response = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?${query}`);
      const body = response.ok ? await response.json() as { profiles?: Array<Record<string, unknown>> } : {};
      for (const p of body.profiles || []) {
        if (typeof p.did !== 'string') continue;
        profileCache.set(p.did, {
          handle: typeof p.handle === 'string' && p.handle !== 'handle.invalid' ? p.handle : undefined,
          displayName: typeof p.displayName === 'string' && p.displayName.trim() ? p.displayName.trim() : undefined,
          avatar: cdnAvatar(p.avatar),
        });
      }
    } catch { /* names are a nicety */ }
    for (const did of batch) if (!profileCache.has(did)) profileCache.set(did, {});
  }
  return new Map(dids.map((did) => [did, profileCache.get(did) || {}]));
}

export const whoLabel = (profiles: Map<string, Profile>) => (did: string) => {
  const handle = profiles.get(did)?.handle;
  return handle ? `@${handle}` : did;
};

export type SheetSync = { link: SheetLink; added: number; updated: number; unmatched: number };

export const unmatchedNote = (count: number) => `${count === 1 ? 'One earlier row' : `${count} earlier rows`} in the linked spreadsheet couldn't be matched to a response, so later changes won't reach ${count === 1 ? 'it' : 'them'}.`;

// Brings the linked spreadsheet up to date with `responses`, and returns the
// link as it now stands, for the caller to save in the form record.
export async function syncFormSheet(store: DocsStore, form: Record<string, unknown>, responses: FormResponse[], failed: string[] = []): Promise<SheetSync | undefined> {
  const link = sheetLinkFrom(form.sheet);
  if (!link) return undefined;
  // An old link's rows are matched to responses once, so only with all of them.
  if (!link.salt && link.rows.length && failed.length) return undefined;
  const sheet = await store.getSheet(link.rkey);
  if (!sheet) throw new LinkedSheetMissing('The linked spreadsheet was deleted.');
  const profiles = await loadProfiles(responses.map((r) => r.did));
  const hidden = new Set(Array.isArray(form.hiddenResponses) ? form.hiddenResponses.filter((k): k is string => typeof k === 'string') : []);
  const result = syncResponses(workbookFrom(sheet.workbook), link, itemsFrom(form.items), responses, whoLabel(profiles), hidden, undefined, settingsFrom(form.settings));
  if (result.added || result.updated || result.link.tab !== link.tab || headerChanged(sheet.workbook, result.workbook)) {
    const next = { ...sheet, workbook: result.workbook, updatedAt: new Date().toISOString() };
    checkSize(next);
    await store.putSheet(link.rkey, next);
  }
  return result;
}

export class LinkedSheetMissing extends Error {}

// A spreadsheet is one record, which a PDS only takes so much of.
function checkSize(record: Record<string, unknown>) {
  if (new TextEncoder().encode(JSON.stringify(record)).length > RECORD_BYTE_BUDGET) {
    throw new Error('There are too many responses for one spreadsheet. Nothing is lost: use Download CSV under the form\'s Responses to get them all.');
  }
}

const headerChanged = (before: unknown, after: Workbook) => JSON.stringify(workbookFrom(before)) !== JSON.stringify(after);

// Makes a new spreadsheet for a form's responses, in the form's folder.
export async function createFormSheet(store: DocsStore, formRkey: string, form: Record<string, unknown>, responses: FormResponse[]): Promise<SheetSync> {
  const rkey = createTid();
  const now = new Date().toISOString();
  const title = `${typeof form.title === 'string' && form.title.trim() ? form.title.trim() : 'Untitled form'} (Responses)`;
  const record: Record<string, unknown> = { createdAt: now, updatedAt: now, title, workbook: { tabs: [] }, form: formRkey };
  if (typeof form.folder === 'string') record.folder = form.folder;
  const linked = { ...form, sheet: { rkey, tab: '', columns: [], rows: [] } };
  const profiles = await loadProfiles(responses.map((r) => r.did));
  const hidden = new Set(Array.isArray(form.hiddenResponses) ? form.hiddenResponses.filter((k): k is string => typeof k === 'string') : []);
  const result = syncResponses({ tabs: [] }, sheetLinkFrom(linked.sheet)!, itemsFrom(form.items), responses, whoLabel(profiles), hidden, undefined, settingsFrom(form.settings));
  const next = { ...record, workbook: result.workbook };
  checkSize(next);
  await store.putSheet(rkey, next);
  return result;
}

// For the spreadsheet editor: when the sheet being opened belongs to a form,
// bring it up to date first. Returns the sheet record to open.
export async function syncSheetForForm(store: DocsStore, sheetRkey: string, sheet: Record<string, unknown>): Promise<Record<string, unknown>> {
  const formRkey = typeof sheet.form === 'string' ? sheet.form : undefined;
  if (!formRkey) return sheet;
  const form = await store.getForm(formRkey);
  const link = sheetLinkFrom(form?.sheet);
  if (!form || !form.published || link?.rkey !== sheetRkey) return sheet;
  const { responses, failed, unchecked, unsafe } = await checkedResponses(store.formSpaces(), formRkey, form);
  // Never filled with answers that might have been changed.
  if (unsafe) { toast(unchecked!); return sheet; }
  const result = await syncFormSheet(store, form, responses, failed);
  if (!result) return sheet;
  await store.patchForm(formRkey, { sheet: result.link });
  if (result.unmatched) toast(unmatchedNote(result.unmatched));
  return await store.getSheet(sheetRkey) || sheet;
}
