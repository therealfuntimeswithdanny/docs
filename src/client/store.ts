export { createTid } from './tid.ts';
import { Client } from '@atproto/lex';
import { plainRecord } from './plainRecord.ts';
import { SpaceClient, listSpaces, personalspace } from '@atproto/lex-space';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { type Dictionary, dictionaryFrom, type LoadedDictionary, type RepoCall, RepoDictionary } from './dictionary.ts';
import * as docsSpace from './lexicons/cc/coffeencode/docs/space.ts';
import { FormSpaces } from './forms/spaces.ts';
import { eraseAnonymous, eraseLog } from './forms/formLogClient.ts';
import { FormMoved, isPrivateField, placeOf } from './forms/place.ts';
import { fileAddress, plainSvg } from './svg.ts';
import { cdnBlobUrl, isPublicBlob } from '../shared/cdn.ts';
import { DECK_COLLECTION, DECK_SHARE_COLLECTION, DECK_VERSION_COLLECTION, deckPreviewImagePath } from '../shared/deckShare.ts';
import { GROUP_REF_COLLECTION } from '../shared/groups.ts';
import { type LiveKey, liveKeysFrom, newKey } from '../shared/live.ts';
import { storedSheetRecord } from '../shared/packedSheet.ts';
import { previewImagePath, SHARE_COLLECTION } from '../shared/share.ts';
import { POST_COLLECTION, PUBLICATION_COLLECTION } from '../shared/publishing.ts';
import { LIKE_COLLECTION, likeKey } from '../shared/market.ts';
import { tellMarket } from './market/api.ts';
import { SHEET_SHARE_COLLECTION, sheetPreviewImagePath } from '../shared/sheetShare.ts';
import { TEMPLATE_KIND_IDS, TEMPLATE_KINDS, type TemplateKind, templatePreviewImagePath, type TemplateShareKind } from '../shared/templates.ts';

// All of a person's documents live in one private space on their own PDS:
// at:space/{their did}/cc.coffeencode.docs.space/self, governed by a
// personalspace policy so only they can read it. This module is the only
// place that talks to it; the editor and the home page go through DocsStore.

export const DOCUMENT_COLLECTION = 'cc.coffeencode.docs.document';
export const VERSION_COLLECTION = 'cc.coffeencode.docs.version';
// Legacy: the app's own private dictionary. Read once for older accounts, never written.
export const DICTIONARY_COLLECTION = 'cc.coffeencode.docs.dictionary';
export const FOLDER_COLLECTION = 'cc.coffeencode.docs.folder';
export const TAG_COLLECTION = 'cc.coffeencode.docs.tag';
// Spreadsheets (AT Drive: Sheets) and their saved versions.
export const SHEET_COLLECTION = 'cc.coffeencode.docs.sheet';
export const SHEET_VERSION_COLLECTION = 'cc.coffeencode.docs.sheetVersion';
// Forms (AT Forms): the owner's working copy. Published forms also have two
// spaces of their own (see forms/spaces.ts).
export const FORM_COLLECTION = 'cc.coffeencode.drive.form';
export const FORM_VERSION_COLLECTION = 'cc.coffeencode.drive.formVersion';
// Presentations (AT Deck) and their saved versions.
export { DECK_COLLECTION, DECK_VERSION_COLLECTION };
// Brand kits: a saved name, logo, colors and fonts to use on forms (forms/kits.ts).
export const BRAND_KIT_COLLECTION = 'cc.coffeencode.drive.brandKit';
// Images, encrypted before they're uploaded (images/files.ts).
export const IMAGE_COLLECTION = 'cc.coffeencode.drive.image';
// Files of any kind, locked with a password (privateFiles/).
export const PRIVATE_FILE_COLLECTION = 'cc.coffeencode.drive.privateFile';
// The person's settings (theme, alpha and beta features): one record, rkey self.
export const SETTINGS_COLLECTION = 'cc.coffeencode.docs.settings';
export const SPACE_TYPE = docsSpace.$spaceType;

// The reference PDS rejects JSON request bodies over 150 KB; leave headroom
// for the request envelope.
export const RECORD_BYTE_BUDGET = 140 * 1024;
// How many are read at a time of what can be up to 1 MB each.
const SHEET_PAGE = 50, SHEET_VERSION_PAGE = 25;

export type StoredRecord = { rkey: string; value: Record<string, unknown> };
export type ListPage = { records: StoredRecord[]; cursor?: string };

type AnyRecord = Record<string, unknown> & { $type: string };

const errorText = (error: unknown) => {
  if (!error || typeof error !== 'object') return String(error);
  const e = error as { error?: unknown; message?: unknown };
  return [e.error, e.message].filter((part) => typeof part === 'string' && part).join(': ') || String(error);
};

// The account's host takes less than AT Drive counts on.
const isTooLarge = (text: string) => /PayloadTooLarge|entity too large|Record too large|\b413\b/i.test(text);
const TOO_LARGE = 'It\u2019s too large for your account\u2019s host to save. Remove some of it, or split it in two.';

const isNotFound = (error: unknown) => /RecordNotFound|not found|404/i.test(errorText(error));

export class PermissionError extends Error {}

const wrap = (error: unknown): Error => {
  const text = errorText(error);
  if (isTooLarge(text)) return new Error(TOO_LARGE);
  if (/AuthMissing|Forbidden|InsufficientScope|scope|401|403/i.test(text)) {
    return new PermissionError('AT Drive: Docs doesn\'t have permission to use your private space yet. Sign out, then sign in again and approve the permissions.');
  }
  return error instanceof Error ? error : new Error(text);
};

// Calls the signed-in person's own repo, outside the space.
export const repoCaller = (session: OAuthSession): RepoCall => async (method, nsid, params) => {
  const query = method === 'GET' ? `?${new URLSearchParams(params as Record<string, string>)}` : '';
  const response = await session.fetchHandler(`/xrpc/${nsid}${query}`, method === 'GET' ? { method } : {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (response.ok) return payload || {};
  const text = [payload?.error, payload?.message].filter((part) => typeof part === 'string').join(': ') || `${response.status}`;
  if (isNotFound(text) || payload?.error === 'RecordNotFound') return undefined;
  if (response.status === 413 || isTooLarge(text)) throw new Error(TOO_LARGE);
  if (response.status === 401 || response.status === 403 || /scope|Forbidden|AuthMissing/i.test(text)) {
    throw new PermissionError('AT Drive: Docs doesn\'t have permission to share yet. Sign out, then sign in again and approve the new permission.');
  }
  throw new Error(text);
};

export class DocsStore {
  readonly did: string;
  private readonly client: Client;
  private readonly repoCall: RepoCall;
  private readonly dictionary: RepoDictionary;
  // Records asked for before whoever wants them was ready to (readAhead).
  private ahead = new Map<string, Promise<Record<string, unknown> | undefined>>();
  // Goes up as each change to the space starts, and again when it ends: a list
  // read while this changed may be from before it.
  changes = 0;
  private spacePromise: Promise<SpaceClient<typeof docsSpace.main>> | undefined;
  protected blobUrls = new Map<string, Promise<string | undefined>>();
  private publicBlobs = new Map<string, Promise<boolean>>();

  // The sign-in session, for calls outside the space (comments).
  get oauthSession(): OAuthSession { return this.session; }

  constructor(protected readonly session: OAuthSession) {
    this.did = session.did;
    this.client = new Client(session);
    this.repoCall = repoCaller(session);
    this.dictionary = new RepoDictionary(session.did, this.repoCall);
  }

  // Open the person's AT Drive: Docs space, creating it the first time they sign in.
  space(): Promise<SpaceClient<typeof docsSpace.main>> {
    if (!this.spacePromise) {
      this.spacePromise = this.openOrCreateSpace().catch((error) => {
        this.spacePromise = undefined;
        throw wrap(error);
      });
    }
    return this.spacePromise;
  }

  // Once it's been seen in this browser, nothing waits to hear it's still there.
  private async openOrCreateSpace() {
    const key = `docs:space:${this.did}`;
    const remember = () => { try { localStorage.setItem(key, '1'); } catch { /* best effort */ } };
    const opened = () => SpaceClient.openSpace(docsSpace.main, { authority: this.did as `did:${string}:${string}` }, { agent: this.client.agent });
    let seen = false;
    try { seen = localStorage.getItem(key) === '1'; } catch { /* best effort */ }
    if (seen) {
      // Gone after all: made again, for whatever is asked of it next.
      void this.hasSpace().then((there) => {
        if (there) return;
        try { localStorage.removeItem(key); } catch { /* best effort */ }
        this.spacePromise = undefined;
        return this.space();
      }).catch(() => { /* what's asked of it says so */ });
      return opened();
    }
    const space = await this.hasSpace() ? opened() : await SpaceClient.createSpace(this.client.agent, docsSpace.main, {
      policy: personalspace.policy.$build({}),
    });
    remember();
    return space;
  }

  private async hasSpace() {
    const { spaces } = await this.client.call(listSpaces, { spaceDid: this.did as `did:${string}:${string}`, spaceType: SPACE_TYPE });
    return spaces.length > 0;
  }

  protected async list(collection: string, cursor?: string, limit = 100): Promise<ListPage> {
    const space = await this.space();
    try {
      const response = await space.listRecords({ collection, limit, ...(cursor ? { cursor } : {}) } as Parameters<typeof space.listRecords>[0]);
      // Space listings name each record by collection and rkey (there is no
      // at:// uri for space records).
      const body = response.body as { records?: Array<{ rkey?: string; uri?: string; value?: unknown }>; cursor?: string };
      const records = (body.records || []).flatMap((record) => {
        const rkey = typeof record.rkey === 'string' ? record.rkey
          : typeof record.uri === 'string' ? record.uri.split('/').pop() : undefined;
        if (!rkey || !record.value || typeof record.value !== 'object') return [];
        return [{ rkey, value: plainRecord(record.value) }];
      });
      return { records, cursor: body.cursor || undefined };
    } catch (error) { throw wrap(error); }
  }

  protected async listAll(collection: string, limit?: number): Promise<StoredRecord[]> {
    const all: StoredRecord[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await this.list(collection, cursor, limit);
      all.push(...page.records);
      if (!page.cursor || seen.has(page.cursor) || !page.records.length) break;
      seen.add(page.cursor);
      cursor = page.cursor;
    } while (cursor);
    return all;
  }

  // Asks for a record now, for the first to read it.
  readAhead(collection: string, rkey: string) {
    const asked = this.read(collection, rkey);
    asked.catch(() => { /* whoever reads it hears */ });
    this.ahead.set(`${collection} ${rkey}`, asked);
  }
  forgetAhead() { this.ahead.clear(); }

  protected get(collection: string, rkey: string): Promise<Record<string, unknown> | undefined> {
    const key = `${collection} ${rkey}`;
    const asked = this.ahead.get(key);
    this.ahead.delete(key);
    return asked ?? this.read(collection, rkey);
  }

  private async read(collection: string, rkey: string): Promise<Record<string, unknown> | undefined> {
    const space = await this.space();
    try {
      const response = await space.getRecord(collection as `${string}.${string}.${string}`, rkey);
      const value = (response.body as { value?: unknown }).value;
      return value && typeof value === 'object' ? plainRecord(value) : undefined;
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw wrap(error);
    }
  }

  protected async put(record: AnyRecord, rkey: string) {
    this.ahead.delete(`${record.$type} ${rkey}`);
    const space = await this.space();
    this.changes += 1;
    try {
      await space.putRecord(record as Parameters<typeof space.putRecord>[0], rkey);
    } catch (error) { throw wrap(error); } finally { this.changes += 1; }
  }

  protected async remove(collection: string, rkey: string) {
    const space = await this.space();
    this.changes += 1;
    try {
      await space.deleteRecord(collection as `${string}.${string}.${string}`, rkey);
    } catch (error) {
      if (isNotFound(error)) return;
      throw wrap(error);
    } finally { this.changes += 1; }
  }

  // --- Documents ---
  listDocuments() { return this.listAll(DOCUMENT_COLLECTION); }
  getDocument(rkey: string) { return this.get(DOCUMENT_COLLECTION, rkey); }
  putDocument(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: DOCUMENT_COLLECTION }, rkey);
  }
  async deleteDocument(rkey: string) {
    // Take down the public copy first, so a deleted document is never left shared.
    // Without the sharing permission nothing can have been shared.
    await this.deleteShare(rkey).catch((error) => { if (!(error instanceof PermissionError)) throw error; });
    await this.deletePost(rkey).catch((error) => { if (!(error instanceof PermissionError)) throw error; });
    await this.remove(DOCUMENT_COLLECTION, rkey);
    // Versions belong to the document: remove them too, best effort.
    await this.deleteVersions(rkey);
  }

  private async deleteVersions(document: string) {
    try {
      const own = (await this.listAllVersions()).filter((version) => version.value.document === document);
      await eachOf(own, (version) => this.remove(VERSION_COLLECTION, version.rkey));
    } catch { /* orphaned versions are harmless */ }
  }

  // Once a document has moved into a space of its own (groups/shareDocument.ts).
  // Unlike deleting it, its public copy stays.
  async removeMovedDocument(rkey: string) {
    await this.remove(DOCUMENT_COLLECTION, rkey);
    await this.deleteVersions(rkey);
  }

  // Change some fields of a saved document (its folder or tags) without
  // touching its contents, so its undo history stays valid.
  async patchDocument(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.getDocument(rkey);
    if (!latest) throw new Error('That document no longer exists.');
    const record = applyPatch(latest, patch);
    await this.putDocument(rkey, record);
    return record;
  }

  // --- Templates ---
  // The public copy of a published one is kept like a shared document's (see
  // Sharing, below), but only written when its owner publishes or updates it.
  listTemplates(kind: TemplateKind) { return this.listAll(TEMPLATE_KINDS[kind].collection); }
  getTemplate(kind: TemplateKind, rkey: string) { return this.get(TEMPLATE_KINDS[kind].collection, rkey); }
  putTemplate(kind: TemplateKind, rkey: string, record: Record<string, unknown>) {
    return this.put({ ...(kind === 'sheet' ? storedSheetRecord(record) : record), $type: TEMPLATE_KINDS[kind].collection }, rkey);
  }
  async deleteTemplate(kind: TemplateKind, rkey: string) {
    // A document template can have versions copied from the document. They go
    // first, so if this is cut short the template is still there to try again.
    if (kind === 'document') await this.deleteVersions(rkey);
    await this.remove(TEMPLATE_KINDS[kind].collection, rkey);
  }

  // --- Spreadsheets ---
  // A large one is compressed as it's stored (shared/packedSheet.ts), and read
  // with workbookFrom (sheets/model.ts).
  listSheets() { return this.listAll(SHEET_COLLECTION, SHEET_PAGE); }
  getSheet(rkey: string) { return this.get(SHEET_COLLECTION, rkey); }
  putSheet(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...storedSheetRecord(record), $type: SHEET_COLLECTION }, rkey);
  }
  async patchSheet(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.getSheet(rkey);
    if (!latest) throw new Error('That spreadsheet no longer exists.');
    const record = applyPatch(latest, patch);
    await this.putSheet(rkey, record);
    return record;
  }
  async deleteSheet(rkey: string) {
    await this.deleteShare(rkey, 'sheet').catch((error) => { if (!(error instanceof PermissionError)) throw error; });
    await this.removeMovedSheet(rkey);
  }
  // As removeMovedDocument, for a spreadsheet.
  async removeMovedSheet(rkey: string) {
    await this.remove(SHEET_COLLECTION, rkey);
    try {
      for (const version of await this.sheetVersionsOf(rkey)) await this.remove(SHEET_VERSION_COLLECTION, version.rkey);
    } catch { /* orphaned versions are harmless */ }
  }
  listSheetVersions(cursor?: string) { return this.list(SHEET_VERSION_COLLECTION, cursor, SHEET_VERSION_PAGE); }
  // One spreadsheet's, from what are everyone's, which can be more together than
  // fits in memory.
  async sheetVersionsOf(sheet: string): Promise<StoredRecord[]> {
    const own: StoredRecord[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await this.listSheetVersions(cursor);
      own.push(...page.records.filter(({ value }) => value.sheet === sheet));
      cursor = page.cursor && !seen.has(page.cursor) && page.records.length ? page.cursor : undefined;
      if (cursor) seen.add(cursor);
    } while (cursor);
    return own;
  }
  putSheetVersion(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...storedSheetRecord(record, 'content'), $type: SHEET_VERSION_COLLECTION }, rkey);
  }

  // --- Presentations ---
  // Their contents are read with deckFrom (decks/model.ts): large ones are compressed.
  listDecks() { return this.listAll(DECK_COLLECTION); }
  getDeck(rkey: string) { return this.get(DECK_COLLECTION, rkey); }
  putDeck(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: DECK_COLLECTION }, rkey);
  }
  async patchDeck(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.getDeck(rkey);
    if (!latest) throw new Error('That presentation no longer exists.');
    const record = applyPatch(latest, patch);
    await this.putDeck(rkey, record);
    return record;
  }
  async deleteDeck(rkey: string) {
    await this.deleteShare(rkey, 'deck').catch((error) => { if (!(error instanceof PermissionError)) throw error; });
    await this.removeMovedDeck(rkey);
  }
  // As removeMovedDocument, for a presentation.
  async removeMovedDeck(rkey: string) {
    await this.remove(DECK_COLLECTION, rkey);
    try {
      const own = (await this.listAllDeckVersions()).filter((version) => version.value.deck === rkey);
      await eachOf(own, (version) => this.remove(DECK_VERSION_COLLECTION, version.rkey));
    } catch { /* orphaned versions are harmless */ }
  }
  listAllDeckVersions() { return this.listAll(DECK_VERSION_COLLECTION); }
  listDeckVersions(cursor?: string) { return this.list(DECK_VERSION_COLLECTION, cursor); }
  putDeckVersion(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: DECK_VERSION_COLLECTION }, rkey);
  }

  // --- Forms ---
  // One that's shared with people is in their space, and only what's left of it
  // is here (forms/place.ts). `listForms` and `getForm` never give that out as
  // a form; the ones that say Own do.
  async listForms() { return (await this.listOwnForms()).filter(({ value }) => !placeOf(value)); }
  listOwnForms() { return this.listAll(FORM_COLLECTION); }
  async getForm(rkey: string) {
    const form = await this.getOwnForm(rkey);
    const place = placeOf(form);
    if (place) throw new FormMoved(place, rkey);
    return form;
  }
  getOwnForm(rkey: string) { return this.get(FORM_COLLECTION, rkey); }
  putForm(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: FORM_COLLECTION }, rkey);
  }
  async patchForm(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.getOwnForm(rkey);
    if (!latest) throw new Error('That form no longer exists.');
    const place = placeOf(latest);
    if (place && !Object.keys(patch).every(isPrivateField)) throw new FormMoved(place, rkey);
    const record = applyPatch(latest, patch);
    await this.putForm(rkey, record);
    return record;
  }
  // Deleting a published form deletes its spaces first, so its link stops
  // working. Responses stay in their authors' repos; a linked spreadsheet stays.
  async deleteForm(rkey: string) {
    await this.eraseForm(rkey, await this.getForm(rkey));
    await this.removeOwnForm(rkey);
  }
  async removeOwnForm(rkey: string) {
    await this.remove(FORM_COLLECTION, rkey);
    await this.removeFormVersions(rkey);
  }
  // With the form, or once it and they have moved (groups/shareDocument.ts).
  async removeFormVersions(rkey: string) {
    try {
      await eachOf(await this.formVersionsOf(rkey), (version) => this.remove(FORM_VERSION_COLLECTION, version.rkey));
    } catch { /* orphaned versions are harmless */ }
  }
  async formVersionsOf(form: string) { return (await this.listAll(FORM_VERSION_COLLECTION)).filter(({ value }) => value.form === form); }
  listFormVersions(cursor?: string) { return this.list(FORM_VERSION_COLLECTION, cursor); }
  putFormVersion(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: FORM_VERSION_COLLECTION }, rkey);
  }
  // Its link and its answers, and not yet the form.
  async eraseForm(rkey: string, record: Record<string, unknown> | undefined) {
    if (record?.published) {
      // Copies of its responses go too, and those from people who weren't
      // signed in. Only a form that has had them has to have that work before
      // it's deleted.
      const settings = record.settings as { hideScores?: unknown; hadLog?: unknown; requireSignIn?: unknown; hadAnonymous?: unknown } | undefined;
      const [log, anonymous] = await Promise.allSettled([eraseLog(this.session, rkey), eraseAnonymous(this.session, rkey)]);
      if (log.status === 'rejected' && (settings?.hideScores || settings?.hadLog)) throw log.reason;
      if (anonymous.status === 'rejected' && (settings?.requireSignIn === false || settings?.hadAnonymous)) throw anonymous.reason;
    }
    // One shared with people can have a space for its answers before it's sent.
    if (record?.published || placeOf(record)) await this.formSpaces().deleteSpaces(rkey);
  }
  private spaces: FormSpaces | undefined;
  formSpaces() {
    this.spaces ??= new FormSpaces(this.session);
    return this.spaces;
  }

  // --- Brand kits ---
  listBrandKits() { return this.listAll(BRAND_KIT_COLLECTION); }
  putBrandKit(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: BRAND_KIT_COLLECTION }, rkey);
  }
  deleteBrandKit(rkey: string) { return this.remove(BRAND_KIT_COLLECTION, rkey); }

  // --- Images ---
  // Deleting one is enough for its files: a host drops those no record names.
  listImages() { return this.listAll(IMAGE_COLLECTION); }
  putImage(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: IMAGE_COLLECTION }, rkey);
  }
  getImage(rkey: string) { return this.get(IMAGE_COLLECTION, rkey); }
  async patchImage(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.get(IMAGE_COLLECTION, rkey);
    if (!latest) throw new Error('That image no longer exists.');
    const record = applyPatch(latest, patch);
    await this.putImage(rkey, record);
    return record;
  }
  deleteImage(rkey: string) { return this.remove(IMAGE_COLLECTION, rkey); }

  // --- Private files ---
  listPrivateFiles() { return this.listAll(PRIVATE_FILE_COLLECTION); }
  putPrivateFile(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: PRIVATE_FILE_COLLECTION }, rkey);
  }
  getPrivateFile(rkey: string) { return this.get(PRIVATE_FILE_COLLECTION, rkey); }
  async patchPrivateFile(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.get(PRIVATE_FILE_COLLECTION, rkey);
    if (!latest) throw new Error('That file no longer exists.');
    const record = applyPatch(latest, patch);
    await this.putPrivateFile(rkey, record);
    return record;
  }
  deletePrivateFile(rkey: string) { return this.remove(PRIVATE_FILE_COLLECTION, rkey); }

  // --- Folders and tags ---
  listFolders() { return this.listAll(FOLDER_COLLECTION); }
  putFolder(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: FOLDER_COLLECTION }, rkey);
  }
  deleteFolder(rkey: string) { return this.remove(FOLDER_COLLECTION, rkey); }
  listTags() { return this.listAll(TAG_COLLECTION); }
  putTag(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: TAG_COLLECTION }, rkey);
  }
  deleteTag(rkey: string) { return this.remove(TAG_COLLECTION, rkey); }

  // --- Groups you belong to (shared/groups.ts) ---
  listGroupRefs() { return this.listAll(GROUP_REF_COLLECTION); }
  getGroupRef(rkey: string) { return this.get(GROUP_REF_COLLECTION, rkey); }
  putGroupRef(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: GROUP_REF_COLLECTION }, rkey);
  }
  deleteGroupRef(rkey: string) { return this.remove(GROUP_REF_COLLECTION, rkey); }

  // --- Settings ---
  getSettings() { return this.get(SETTINGS_COLLECTION, 'self'); }
  // The keys for live editing between your own devices stay, whoever saves this.
  async putSettings(record: Record<string, unknown>) {
    const { liveKeys } = await this.getSettings() ?? {};
    await this.put({ ...(liveKeys ? { liveKeys } : {}), ...record, $type: SETTINGS_COLLECTION }, 'self');
  }
  // Those keys, which only your own devices can read. The first two to need one
  // may each make it, so it's read back once they have.
  async ownLiveKeys(): Promise<LiveKey[]> {
    const read = async () => { const record = await this.getSettings(); return { record, keys: liveKeysFrom({ keys: record?.liveKeys }) }; };
    const { record, keys } = await read();
    if (keys.length) return keys;
    await this.put({ ...record, liveKeys: [newKey()], updatedAt: new Date().toISOString(), $type: SETTINGS_COLLECTION }, 'self');
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    return (await read()).keys;
  }

  // --- Versions ---
  // A version's `document` is the key of a document, or of a template.
  listVersions(cursor?: string) { return this.list(VERSION_COLLECTION, cursor); }
  listAllVersions() { return this.listAll(VERSION_COLLECTION); }
  putVersion(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: VERSION_COLLECTION }, rkey);
  }

  // One file's own, whichever kind it is.
  async versionsOf(kind: VersionedKind, rkey: string): Promise<StoredRecord[]> {
    if (kind === 'sheet') return this.sheetVersionsOf(rkey);
    return (await (kind === 'deck' ? this.listAllDeckVersions() : this.listAllVersions())).filter(({ value }) => value[kind] === rkey);
  }
  // Unlike when a file is deleted, one that can't be removed is an error.
  async removeVersions(kind: VersionedKind, rkeys: string[]) {
    await eachOf(rkeys, (rkey) => this.remove({ document: VERSION_COLLECTION, sheet: SHEET_VERSION_COLLECTION, deck: DECK_VERSION_COLLECTION }[kind], rkey));
  }

  // --- Spelling dictionary ---
  // The public record every app shares (dictionary.ts). Older AT Drive: Docs
  // accounts kept theirs in the private space: that is read, never written.
  async getDictionary(): Promise<LoadedDictionary> {
    return dictionaryFrom(await Promise.all([this.dictionary.record(), this.get(DICTIONARY_COLLECTION, 'self').catch(() => undefined)]));
  }
  updateDictionary(build: (current: Dictionary) => Promise<Dictionary>) { return this.dictionary.update(build); }

  // --- Sharing ---
  // A shared document is a public record outside the space, in the person's
  // ordinary repo, with the document's rkey. See src/shared/share.ts.
  // A document's public copy is a cc.coffeencode.docs.share record; a
  // spreadsheet's is a cc.coffeencode.docs.sheetShare record, a presentation's a
  // cc.coffeencode.drive.deckShare record, and a template's
  // is kept in TEMPLATE_KINDS (shared/templates.ts).
  async getShare(rkey: string, kind: ShareKind = 'document'): Promise<Record<string, unknown> | undefined> {
    const result = await this.repoCall('GET', 'com.atproto.repo.getRecord', { repo: this.did, collection: shareCollection(kind), rkey });
    const value = result?.value;
    return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
  }
  // Every public copy of one kind, by key.
  listShares(kind: ShareKind): Promise<Map<string, Record<string, unknown>>> {
    return this.listPublic(shareCollection(kind));
  }
  private async listPublic(collection: string): Promise<Map<string, Record<string, unknown>>> {
    const all = new Map<string, Record<string, unknown>>();
    let cursor = '';
    do {
      const page = await this.repoCall('GET', 'com.atproto.repo.listRecords', {
        repo: this.did, collection, limit: '100', ...(cursor ? { cursor } : {}),
      });
      const records = (page?.records ?? []) as Array<{ uri?: string; value?: unknown }>;
      for (const { uri, value } of records) {
        const rkey = uri?.split('/').pop();
        if (rkey && value && typeof value === 'object') all.set(rkey, value as Record<string, unknown>);
      }
      const next = typeof page?.cursor === 'string' ? page.cursor : '';
      cursor = records.length && next !== cursor ? next : '';
    } while (cursor);
    return all;
  }
  async putShare(rkey: string, record: Record<string, unknown>, kind: ShareKind = 'document') {
    await this.repoCall('POST', 'com.atproto.repo.putRecord', {
      repo: this.did, collection: shareCollection(kind), rkey, validate: false,
      record: { ...(kind === 'sheet' || kind === 'sheetTemplate' ? storedSheetRecord(record) : record), $type: shareCollection(kind) },
    });
    if (isTemplate(kind)) void tellMarket(`at://${this.did}/${shareCollection(kind)}/${rkey}`);
  }
  async deleteShare(rkey: string, kind: ShareKind = 'document') {
    await this.repoCall('POST', 'com.atproto.repo.deleteRecord', { repo: this.did, collection: shareCollection(kind), rkey });
    // Ask the AT Drive server to drop its link preview images too (best effort).
    void fetch(SHARES[kind].image(this.did, rkey), { method: 'DELETE' }).catch(() => {});
    if (isTemplate(kind)) void tellMarket(`at://${this.did}/${shareCollection(kind)}/${rkey}`);
  }

  // --- Publishing ---
  // A document's post is a public record with the document's rkey, in a
  // publication (shared/publishing.ts). It only changes when its owner updates it.
  listPublications() { return this.listPublic(PUBLICATION_COLLECTION); }
  putPublication(rkey: string, record: Record<string, unknown>) { return this.putPublic(PUBLICATION_COLLECTION, rkey, record); }
  deletePublication(rkey: string) { return this.deletePublic(PUBLICATION_COLLECTION, rkey); }
  listPosts() { return this.listPublic(POST_COLLECTION); }
  async getPost(rkey: string): Promise<Record<string, unknown> | undefined> {
    const value = (await this.repoCall('GET', 'com.atproto.repo.getRecord', { repo: this.did, collection: POST_COLLECTION, rkey }))?.value;
    return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
  }
  putPost(rkey: string, record: Record<string, unknown>) { return this.putPublic(POST_COLLECTION, rkey, record); }
  deletePost(rkey: string) { return this.deletePublic(POST_COLLECTION, rkey); }
  private async putPublic(collection: string, rkey: string, record: Record<string, unknown>) {
    await this.repoCall('POST', 'com.atproto.repo.putRecord', { repo: this.did, collection, rkey, validate: false, record: { ...record, $type: collection } });
  }
  private async deletePublic(collection: string, rkey: string) {
    await this.repoCall('POST', 'com.atproto.repo.deleteRecord', { repo: this.did, collection, rkey });
  }

  // --- Liking templates ---
  // A like is a public record, one for each template (see shared/market.ts).
  async like(uri: string, cid: string) {
    const rkey = await likeKey(uri);
    await this.repoCall('POST', 'com.atproto.repo.putRecord', {
      repo: this.did, collection: LIKE_COLLECTION, rkey, validate: false,
      record: { $type: LIKE_COLLECTION, subject: { uri, cid }, createdAt: new Date().toISOString() },
    });
    void tellMarket(`at://${this.did}/${LIKE_COLLECTION}/${rkey}`);
  }
  async unlike(uri: string) {
    const rkey = await likeKey(uri);
    await this.repoCall('POST', 'com.atproto.repo.deleteRecord', { repo: this.did, collection: LIKE_COLLECTION, rkey });
    void tellMarket(`at://${this.did}/${LIKE_COLLECTION}/${rkey}`);
  }
  async likes(uri: string): Promise<boolean> {
    return Boolean(await this.repoCall('GET', 'com.atproto.repo.getRecord', { repo: this.did, collection: LIKE_COLLECTION, rkey: await likeKey(uri) }));
  }
  // The keys of all of them.
  async allLikes(): Promise<Set<string>> {
    return new Set((await this.listPublic(LIKE_COLLECTION)).keys());
  }

  // --- Blobs ---
  // Images and videos upload to the person's PDS like any blob, and are only
  // referenced from records inside the space. They are read back through it.
  async uploadBlob(file: File): Promise<unknown> { return this.sendBlob(await plainSvg(file)); }
  // The very same bytes, for a file that a record already names by its address.
  async sendBlob(file: File): Promise<unknown> {
    const response = await this.session.fetchHandler('/xrpc/com.atproto.repo.uploadBlob', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
    if (response.ok) {
      const result = await response.json() as { blob?: unknown };
      if (!result.blob) throw new Error("Your account's host didn't return the uploaded file.");
      return result.blob;
    }
    if (response.status === 401 || response.status === 403) {
      throw new PermissionError('AT Drive: Docs doesn\'t have permission to upload this kind of file yet. Sign out, then sign in again and approve the permissions.');
    }
    const payload = await response.json().catch(() => null) as { error?: string; message?: string } | null;
    if (response.status === 413) throw new Error("That file is larger than your account's host accepts.");
    throw new Error([payload?.error, payload?.message].filter(Boolean).join(': ') || `Upload failed (${response.status}).`);
  }

  // A file's bytes, always through the private space.
  async readBlob(cid: string): Promise<Uint8Array> {
    const space = await this.space();
    try {
      return (await space.getBlob({ cid } as Parameters<typeof space.getBlob>[0])).body as unknown as Uint8Array;
    } catch (error) { throw wrap(error); }
  }

  // The most bytes your account's host takes in one file. One that doesn't say
  // is taken to have the usual limit.
  async uploadLimit(): Promise<number> {
    const said = await this.repoCall('GET', 'com.atproto.server.describeServer', {}).catch(() => undefined);
    const limit = said?.blobUploadLimit;
    return typeof limit === 'number' && limit > 0 ? limit : 5 * 1024 * 1024;
  }

  // While a file is edited together: what someone just added can take a moment
  // to be readable from here, so it's asked for again for about two minutes.
  awaitBlobs = false;
  blobUrl(cid: string): Promise<string | undefined> {
    let pending = this.blobUrls.get(cid);
    if (!pending) {
      const load = () => this.readBlobUrl(cid).catch(() => undefined);
      pending = (async () => {
        let url = await load();
        for (let i = 0; !url && this.awaitBlobs && i < 20; i += 1) {
          await new Promise((resolve) => { setTimeout(resolve, Math.min(500 * 1.3 ** i, 10_000)); });
          url = await load();
        }
        return url;
      })();
      this.blobUrls.set(cid, pending);
      // Whoever asks later has another go.
      void pending.then((url) => { if (!url) this.blobUrls.delete(cid); });
    }
    return pending;
  }
  protected async readBlobUrl(cid: string): Promise<string | undefined> {
    const space = await this.space();
    const response = await space.getBlob({ cid } as Parameters<typeof space.getBlob>[0]);
    const bytes = response.body as unknown as Uint8Array;
    const type = (response as unknown as { encoding?: string }).encoding || 'application/octet-stream';
    return fileAddress(bytes, type);
  }

  // Whether your PDS already gives this blob to anyone who asks
  // (com.atproto.sync.getBlob, no sign-in). Asked once per blob.
  isPublicBlob(cid: string): Promise<boolean> {
    let pending = this.publicBlobs.get(cid);
    if (!pending) {
      pending = this.session.getTokenInfo(false)
        .then(({ aud }) => isPublicBlob(aud, this.did, cid))
        .catch(() => false);
      this.publicBlobs.set(cid, pending);
    }
    return pending;
  }

  // An address for showing an image on screen. A blob that's public on your
  // repo loads through atCDN (cdn.coffeencode.cc); any other comes through
  // the private space as a local copy. Downloads need the bytes, which atCDN
  // won't hand to scripts (no CORS headers), so they use blobUrl().
  async imageUrl(cid: string): Promise<string | undefined> {
    return (await this.isPublicBlob(cid)) ? cdnBlobUrl(this.did, cid) : this.blobUrl(cid);
  }
}

// A few at a time, stopping at the first that fails.
export async function eachOf<T>(items: T[], work: (item: T) => Promise<unknown>, atOnce = 4): Promise<void> {
  let next = 0;
  let failed = false;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (next < items.length && !failed) {
      const item = items[next];
      next += 1;
      try { await work(item); } catch (error) { failed = true; throw error; }
    }
  }));
}

export type VersionedKind = 'document' | 'sheet' | 'deck';
export type ShareKind = 'document' | 'sheet' | 'deck' | TemplateShareKind;
type ShareInfo = { collection: string; image: (did: string, rkey: string) => string };
const SHARES: Record<ShareKind, ShareInfo> = {
  document: { collection: SHARE_COLLECTION, image: previewImagePath },
  sheet: { collection: SHEET_SHARE_COLLECTION, image: sheetPreviewImagePath },
  deck: { collection: DECK_SHARE_COLLECTION, image: deckPreviewImagePath },
  ...Object.fromEntries(TEMPLATE_KIND_IDS.map((kind) => [TEMPLATE_KINDS[kind].share, {
    collection: TEMPLATE_KINDS[kind].shareCollection,
    image: (did: string, rkey: string) => templatePreviewImagePath(kind, did, rkey),
  }])) as Record<TemplateShareKind, ShareInfo>,
};
const shareCollection = (kind: ShareKind) => SHARES[kind].collection;
const isTemplate = (kind: ShareKind) => TEMPLATE_KIND_IDS.some((id) => TEMPLATE_KINDS[id].share === kind);

function applyPatch(latest: Record<string, unknown>, patch: Record<string, unknown>) {
  const record: Record<string, unknown> = { ...latest };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete record[key];
    else record[key] = value;
  }
  return record;
}

export const isRecordKey = (value: string) => /^[a-zA-Z0-9._~:-]{1,512}$/.test(value) && value !== '.' && value !== '..';

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : errorText(error);
}
