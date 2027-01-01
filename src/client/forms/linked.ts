import { anonymousStatus } from './guest.ts';
import { toast } from '../dialog.ts';
import { movedTo } from '../groups/refs.ts';
import { type DocsStore, createTid } from '../store.ts';
import { cdnAvatar } from '../../shared/cdn.ts';
import { SheetTooLarge, storedSheetRecord } from '../../shared/packedSheet.ts';
import { workbookFrom, type Workbook } from '../sheets/model.ts';
import { itemsFrom, settingsFrom, type FormResponse } from './model.ts';
import { checkedResponses } from './formLogClient.ts';
import { placeOf } from './place.ts';
import { sheetLinkFrom, syncResponses, type SheetLink } from './sheetLink.ts';

// Keeps a form's linked spreadsheet up to date. AT Drive has no server that
// watches for responses, so this runs whenever the owner opens the form's
// responses or the linked spreadsheet.

// `anonymous`: the account that answers sent without signing in are saved on.
export type Profile = { handle?: string; displayName?: string; avatar?: string; anonymous?: boolean };
export const ANONYMOUS_NAME = 'Anonymous';

// Profiles for many accounts at once, from the public Bluesky AppView.
const profileCache = new Map<string, Profile>();
// Someone whose name needn't be looked up.
export const knowProfile = (did: string, profile: Profile) => { profileCache.set(did, profile); };
export async function loadProfiles(dids: string[]): Promise<Map<string, Profile>> {
  const account = (await anonymousStatus())?.account;
  if (account) profileCache.set(account, { displayName: ANONYMOUS_NAME, anonymous: true });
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
  const profile = profiles.get(did);
  if (profile?.anonymous) return ANONYMOUS_NAME;
  return profile?.handle ? `@${profile.handle}` : did;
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
  // Shared with people since: opening it there adds them (responsesFor). First,
  // as a private copy can be left over, and what's added there is never seen.
  if (await movedTo(store, link.rkey)) return undefined;
  const sheet = await store.getSheet(link.rkey);
  if (!sheet) throw new LinkedSheetMissing('The linked spreadsheet was deleted.');
  const result = (await filler(form, link, responses))(workbookFrom(sheet.workbook));
  if (result.added || result.updated || result.link.tab !== link.tab || headerChanged(sheet.workbook, result.workbook)) {
    const next = { ...sheet, workbook: result.workbook, updatedAt: new Date().toISOString() };
    await store.putSheet(link.rkey, stored(next));
  }
  return result;
}

// Puts a form's responses into a workbook, once their names are known.
async function filler(form: Record<string, unknown>, link: SheetLink, responses: FormResponse[]) {
  const profiles = await loadProfiles(responses.map((r) => r.did));
  const hidden = new Set(Array.isArray(form.hiddenResponses) ? form.hiddenResponses.filter((k): k is string => typeof k === 'string') : []);
  return (workbook: Workbook) => syncResponses(workbook, link, itemsFrom(form.items), responses, whoLabel(profiles), hidden, undefined, settingsFrom(form.settings));
}

export class LinkedSheetMissing extends Error {}

// A spreadsheet is one record, which a PDS only takes so much of.
function stored(record: Record<string, unknown>) {
  try { return storedSheetRecord(record); } catch (error) {
    if (!(error instanceof SheetTooLarge)) throw error;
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
  const result = (await filler(linked, sheetLinkFrom(linked.sheet)!, responses))({ tabs: [] });
  const next = { ...record, workbook: result.workbook };
  await store.putSheet(rkey, stored(next));
  return result;
}

// For the spreadsheet editor: when the sheet being opened belongs to a form,
// bring it up to date first. Returns the sheet record to open.
export async function syncSheetForForm(store: DocsStore, sheetRkey: string, sheet: Record<string, unknown>): Promise<Record<string, unknown>> {
  const formRkey = typeof sheet.form === 'string' ? sheet.form : undefined;
  if (!formRkey) return sheet;
  const found = await responsesTo(store, sheetRkey, formRkey);
  if (!found) return sheet;
  const { form, responses, failed } = found;
  const result = await syncFormSheet(store, form, responses, failed);
  if (!result) return sheet;
  await store.patchForm(formRkey, { sheet: result.link });
  if (result.unmatched) toast(unmatchedNote(result.unmatched));
  return await store.getSheet(sheetRkey) || sheet;
}

// The responses to a form, if it fills in this spreadsheet.
async function responsesTo(store: DocsStore, sheetRkey: string, formRkey: string) {
  const own = await store.getOwnForm(formRkey);
  const link = sheetLinkFrom(own?.sheet);
  if (!own?.published || link?.rkey !== sheetRkey) return undefined;
  // One that's shared with people was answered as it's live, whatever they've
  // changed since, and so was one that's held (versions.ts). The link and what
  // was removed are only here.
  const form: Record<string, unknown> = placeOf(own) || own.held === true ? { ...await store.formSpaces().getQuestions(store.did, formRkey), published: true, sheet: own.sheet, hiddenResponses: own.hiddenResponses } : own;
  const { responses, failed, unchecked, unsafe } = await checkedResponses(store.formSpaces(), formRkey, form);
  // Never filled with answers that might have been changed.
  if (unsafe) { warnOnce(unchecked!); return undefined; }
  return { form, link, responses, failed };
}
let warned = '';
const warnOnce = (text: string) => { if (text !== warned) { warned = text; toast(text); } };

// The same for a spreadsheet shared with people, which others can be changing
// too. Only its owner can read the responses, so their page adds them as a
// change like any other. `fill` makes it; `done` remembers what was added, once
// that's saved.
export async function responsesFor(store: DocsStore, sheetRkey: string, formRkey: string) {
  const found = await responsesTo(store, sheetRkey, formRkey);
  if (!found || (!found.link.salt && found.link.rows.length && found.failed.length)) return undefined;
  const fill = await filler(found.form, found.link, found.responses);
  const said = (link: SheetLink) => JSON.stringify({ ...link, syncedAt: undefined });
  return {
    fill,
    done: async ({ link, unmatched }: ReturnType<typeof fill>) => {
      if (said(link) === said(found.link)) return;
      await store.patchForm(formRkey, { sheet: link });
      if (unmatched) toast(unmatchedNote(unmatched));
    },
  };
}
