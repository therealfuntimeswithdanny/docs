export { createTid } from './tid.ts';
import { Client } from '@atproto/lex';
import { plainRecord } from './plainRecord.ts';
import { SpaceClient, listSpaces, personalspace } from '@atproto/lex-space';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import * as docsSpace from './lexicons/cc/coffeencode/docs/space.ts';
import { FormSpaces } from './forms/spaces.ts';
import { cdnBlobUrl, isPublicBlob } from '../shared/cdn.ts';
import { previewImagePath, SHARE_COLLECTION } from '../shared/share.ts';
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
// The shared personal dictionary (public, in the ordinary repo), owned by
// Coffee & Code: https://github.com/therealfuntimeswithdanny/coffee-and-code/blob/main/lexicons/cc/coffeencode/dictionary.json
export const SHARED_DICTIONARY_COLLECTION = 'cc.coffeencode.dictionary';
const LEGACY_SHARED_DICTIONARY_COLLECTION = 'cc.coffeencode.author.dictionary';
const DICTIONARY_WORDS_MAX = 10_000;
const DICTIONARY_WORD_MAX = 200;
const DICTIONARY_IGNORED_MAX = 200_000;
const dictionaryWords = (words: unknown): string[] =>
  Array.isArray(words) ? words.filter((word): word is string => typeof word === 'string') : [];
export const FOLDER_COLLECTION = 'cc.coffeencode.docs.folder';
export const TAG_COLLECTION = 'cc.coffeencode.docs.tag';
// Spreadsheets (AT Drive: Sheets) and their saved versions.
export const SHEET_COLLECTION = 'cc.coffeencode.docs.sheet';
export const SHEET_VERSION_COLLECTION = 'cc.coffeencode.docs.sheetVersion';
// Forms (AT Forms): the owner's working copy. Published forms also have two
// spaces of their own (see forms/spaces.ts).
export const FORM_COLLECTION = 'cc.coffeencode.drive.form';
// Brand kits: a saved name, logo, colors and fonts to use on forms (forms/kits.ts).
export const BRAND_KIT_COLLECTION = 'cc.coffeencode.drive.brandKit';
// The person's settings (theme, alpha and beta features): one record, rkey self.
export const SETTINGS_COLLECTION = 'cc.coffeencode.docs.settings';
export const SPACE_TYPE = docsSpace.$spaceType;

// The reference PDS rejects JSON request bodies over 150 KB; leave headroom
// for the request envelope.
export const RECORD_BYTE_BUDGET = 140 * 1024;

export type StoredRecord = { rkey: string; value: Record<string, unknown> };
export type ListPage = { records: StoredRecord[]; cursor?: string };

type AnyRecord = Record<string, unknown> & { $type: string };

const errorText = (error: unknown) => {
  if (!error || typeof error !== 'object') return String(error);
  const e = error as { error?: unknown; message?: unknown };
  return [e.error, e.message].filter((part) => typeof part === 'string' && part).join(': ') || String(error);
};

const isNotFound = (error: unknown) => /RecordNotFound|not found|404/i.test(errorText(error));

export class PermissionError extends Error {}

const wrap = (error: unknown): Error => {
  const text = errorText(error);
  if (/AuthMissing|Forbidden|InsufficientScope|scope|401|403/i.test(text)) {
    return new PermissionError('AT Drive: Docs doesn\'t have permission to use your private space yet. Sign out, then sign in again and approve the permissions.');
  }
  return error instanceof Error ? error : new Error(text);
};

export class DocsStore {
  readonly did: string;
  private readonly client: Client;
  private spacePromise: Promise<SpaceClient<typeof docsSpace.main>> | undefined;
  private blobUrls = new Map<string, Promise<string | undefined>>();
  private publicBlobs = new Map<string, Promise<boolean>>();

  // The sign-in session, for calls outside the space (comments).
  get oauthSession(): OAuthSession { return this.session; }

  constructor(private readonly session: OAuthSession) {
    this.did = session.did;
    this.client = new Client(session);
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

  private async openOrCreateSpace() {
    const { spaces } = await this.client.call(listSpaces, { spaceDid: this.did as `did:${string}:${string}`, spaceType: SPACE_TYPE });
    if (spaces.length) {
      return SpaceClient.openSpace(docsSpace.main, { authority: this.did as `did:${string}:${string}` }, { agent: this.client.agent });
    }
    return SpaceClient.createSpace(this.client.agent, docsSpace.main, {
      policy: personalspace.policy.$build({}),
    });
  }

  private async list(collection: string, cursor?: string, limit = 100): Promise<ListPage> {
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

  private async listAll(collection: string): Promise<StoredRecord[]> {
    const all: StoredRecord[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await this.list(collection, cursor);
      all.push(...page.records);
      if (!page.cursor || seen.has(page.cursor) || !page.records.length) break;
      seen.add(page.cursor);
      cursor = page.cursor;
    } while (cursor);
    return all;
  }

  private async get(collection: string, rkey: string): Promise<Record<string, unknown> | undefined> {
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

  private async put(record: AnyRecord, rkey: string) {
    const space = await this.space();
    try {
      await space.putRecord(record as Parameters<typeof space.putRecord>[0], rkey);
    } catch (error) { throw wrap(error); }
  }

  private async remove(collection: string, rkey: string) {
    const space = await this.space();
    try {
      await space.deleteRecord(collection as `${string}.${string}.${string}`, rkey);
    } catch (error) {
      if (isNotFound(error)) return;
      throw wrap(error);
    }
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
    await this.remove(DOCUMENT_COLLECTION, rkey);
    // Versions belong to the document: remove them too, best effort.
    await this.deleteVersions(rkey);
  }

  private async deleteVersions(document: string) {
    try {
      for (const version of await this.listAllVersions()) {
        if (version.value.document === document) await this.remove(VERSION_COLLECTION, version.rkey);
      }
    } catch { /* orphaned versions are harmless */ }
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
    return this.put({ ...record, $type: TEMPLATE_KINDS[kind].collection }, rkey);
  }
  async deleteTemplate(kind: TemplateKind, rkey: string) {
    // A document template can have versions copied from the document. They go
    // first, so if this is cut short the template is still there to try again.
    if (kind === 'document') await this.deleteVersions(rkey);
    await this.remove(TEMPLATE_KINDS[kind].collection, rkey);
  }

  // --- Spreadsheets ---
  listSheets() { return this.listAll(SHEET_COLLECTION); }
  getSheet(rkey: string) { return this.get(SHEET_COLLECTION, rkey); }
  putSheet(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: SHEET_COLLECTION }, rkey);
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
    await this.remove(SHEET_COLLECTION, rkey);
    try {
      const versions = await this.listAll(SHEET_VERSION_COLLECTION);
      for (const version of versions) {
        if (version.value.sheet === rkey) await this.remove(SHEET_VERSION_COLLECTION, version.rkey);
      }
    } catch { /* orphaned versions are harmless */ }
  }
  listSheetVersions(cursor?: string) { return this.list(SHEET_VERSION_COLLECTION, cursor); }
  putSheetVersion(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: SHEET_VERSION_COLLECTION }, rkey);
  }

  // --- Forms ---
  listForms() { return this.listAll(FORM_COLLECTION); }
  getForm(rkey: string) { return this.get(FORM_COLLECTION, rkey); }
  putForm(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: FORM_COLLECTION }, rkey);
  }
  async patchForm(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.getForm(rkey);
    if (!latest) throw new Error('That form no longer exists.');
    const record = applyPatch(latest, patch);
    await this.putForm(rkey, record);
    return record;
  }
  // Deleting a published form deletes its spaces first, so its link stops
  // working. Responses stay in their authors' repos; a linked spreadsheet stays.
  async deleteForm(rkey: string) {
    const record = await this.getForm(rkey);
    if (record?.published) await this.formSpaces().deleteSpaces(rkey);
    await this.remove(FORM_COLLECTION, rkey);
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

  // --- Settings ---
  getSettings() { return this.get(SETTINGS_COLLECTION, 'self'); }
  putSettings(record: Record<string, unknown>) {
    return this.put({ ...record, $type: SETTINGS_COLLECTION }, 'self');
  }

  // --- Versions ---
  // A version's `document` is the key of a document, or of a template.
  listVersions(cursor?: string) { return this.list(VERSION_COLLECTION, cursor); }
  listAllVersions() { return this.listAll(VERSION_COLLECTION); }
  putVersion(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: VERSION_COLLECTION }, rkey);
  }

  // --- Spelling dictionary ---
  // The dictionary is the public cc.coffeencode.dictionary/self record in the
  // person's repo, shared with Coffee & Code and any other app. Several apps
  // write it, so writes always read, merge and swap (see updateDictionary).
  // Older AT Drive: Docs accounts kept it in the private space, and older Coffee & Code
  // accounts in cc.coffeencode.author.dictionary: both are read, never written.
  private async getRepoDictionary(collection: string): Promise<{ value?: Record<string, unknown>; cid?: string }> {
    const result = await this.repoCall('GET', 'com.atproto.repo.getRecord', { repo: this.did, collection, rkey: 'self' });
    const value = result?.value;
    return {
      value: value && typeof value === 'object' ? value as Record<string, unknown> : undefined,
      cid: typeof result?.cid === 'string' ? result.cid : undefined,
    };
  }

  async getDictionary(): Promise<{ words: string[]; ignored: string[] }> {
    const [shared, legacyShared, legacyPrivate] = await Promise.all([
      this.getRepoDictionary(SHARED_DICTIONARY_COLLECTION).then((r) => r.value).catch(() => undefined),
      this.getRepoDictionary(LEGACY_SHARED_DICTIONARY_COLLECTION).then((r) => r.value).catch(() => undefined),
      this.get(DICTIONARY_COLLECTION, 'self').catch(() => undefined),
    ]);
    const sources = [shared ?? legacyShared, legacyPrivate];
    return {
      words: [...new Set(sources.flatMap((value) => dictionaryWords(value?.words)))],
      ignored: sources.map((value) => value?.ignored).filter((text): text is string => typeof text === 'string' && text.length > 0),
    };
  }

  // Read the shared record, let `build` merge it with what AT Drive: Docs knows, then
  // write the result back with swapRecord so a concurrent write by another app
  // isn't lost (on a conflict, read again and retry).
  async updateDictionary(build: (current: { words: string[]; ignored: string }) => Promise<{ words: string[]; ignored: string }>) {
    for (let attempt = 0; ; attempt++) {
      const { value, cid } = await this.getRepoDictionary(SHARED_DICTIONARY_COLLECTION);
      const currentWords = dictionaryWords(value?.words);
      const currentIgnored = typeof value?.ignored === 'string' ? value.ignored : undefined;
      const next = await build({ words: currentWords, ignored: currentIgnored ?? '' });
      const words = [...new Set([...currentWords, ...next.words])]
        .filter((word) => word.length > 0 && word.length <= DICTIONARY_WORD_MAX)
        .slice(0, DICTIONARY_WORDS_MAX);
      // AT Drive: Docs uses Harper too, so its export already includes what it read.
      // If it would break the limit, keep the stored value as it was.
      const ignored = next.ignored && next.ignored.length <= DICTIONARY_IGNORED_MAX ? next.ignored : currentIgnored;
      try {
        await this.repoCall('POST', 'com.atproto.repo.putRecord', {
          repo: this.did,
          collection: SHARED_DICTIONARY_COLLECTION,
          rkey: 'self',
          swapRecord: cid ?? null,
          record: {
            $type: SHARED_DICTIONARY_COLLECTION,
            words,
            ...(ignored !== undefined ? { ignored } : {}),
            updatedAt: new Date().toISOString(),
          },
        });
        return;
      } catch (error) {
        if (attempt >= 2 || !/InvalidSwap|swap/i.test(errorText(error))) throw error;
      }
    }
  }

  // --- Sharing ---
  // A shared document is a public record outside the space, in the person's
  // ordinary repo, with the document's rkey. See src/shared/share.ts.
  private async repoCall(method: 'GET' | 'POST', nsid: string, params: Record<string, unknown>) {
    const query = method === 'GET' ? `?${new URLSearchParams(params as Record<string, string>)}` : '';
    const response = await this.session.fetchHandler(`/xrpc/${nsid}${query}`, method === 'GET' ? { method } : {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (response.ok) return payload || {};
    const text = [payload?.error, payload?.message].filter((part) => typeof part === 'string').join(': ') || `${response.status}`;
    if (isNotFound(text) || payload?.error === 'RecordNotFound') return undefined;
    if (response.status === 401 || response.status === 403 || /scope|Forbidden|AuthMissing/i.test(text)) {
      throw new PermissionError('AT Drive: Docs doesn\'t have permission to share yet. Sign out, then sign in again and approve the new permission.');
    }
    throw new Error(text);
  }

  // A document's public copy is a cc.coffeencode.docs.share record; a
  // spreadsheet's is a cc.coffeencode.docs.sheetShare record, and a template's
  // is kept in TEMPLATE_KINDS (shared/templates.ts).
  async getShare(rkey: string, kind: ShareKind = 'document'): Promise<Record<string, unknown> | undefined> {
    const result = await this.repoCall('GET', 'com.atproto.repo.getRecord', { repo: this.did, collection: shareCollection(kind), rkey });
    const value = result?.value;
    return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
  }
  // Every public copy of one kind, by key.
  async listShares(kind: ShareKind): Promise<Map<string, Record<string, unknown>>> {
    const all = new Map<string, Record<string, unknown>>();
    let cursor = '';
    do {
      const page = await this.repoCall('GET', 'com.atproto.repo.listRecords', {
        repo: this.did, collection: shareCollection(kind), limit: '100', ...(cursor ? { cursor } : {}),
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
      record: { ...record, $type: shareCollection(kind) },
    });
  }
  async deleteShare(rkey: string, kind: ShareKind = 'document') {
    await this.repoCall('POST', 'com.atproto.repo.deleteRecord', { repo: this.did, collection: shareCollection(kind), rkey });
    // Ask the AT Drive server to drop its link preview images too (best effort).
    void fetch(SHARES[kind].image(this.did, rkey), { method: 'DELETE' }).catch(() => {});
  }

  // --- Blobs ---
  // Images and videos upload to the person's PDS like any blob, and are only
  // referenced from records inside the space. They are read back through it.
  async uploadBlob(file: File): Promise<unknown> {
    const response = await this.session.fetchHandler('/xrpc/com.atproto.repo.uploadBlob', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
    if (response.ok) {
      const result = await response.json() as { blob?: unknown };
      if (!result.blob) throw new Error('Your PDS did not return the uploaded file.');
      return result.blob;
    }
    if (response.status === 401 || response.status === 403) {
      throw new PermissionError('AT Drive: Docs doesn\'t have permission to upload this kind of file yet. Sign out, then sign in again and approve the permissions.');
    }
    const payload = await response.json().catch(() => null) as { error?: string; message?: string } | null;
    if (response.status === 413) throw new Error('That file is larger than your PDS accepts.');
    throw new Error([payload?.error, payload?.message].filter(Boolean).join(': ') || `Upload failed (${response.status}).`);
  }

  blobUrl(cid: string): Promise<string | undefined> {
    let pending = this.blobUrls.get(cid);
    if (!pending) {
      pending = (async () => {
        try {
          const space = await this.space();
          const response = await space.getBlob({ cid } as Parameters<typeof space.getBlob>[0]);
          const bytes = response.body as unknown as Uint8Array;
          const type = (response as unknown as { encoding?: string }).encoding || 'application/octet-stream';
          return URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
        } catch {
          return undefined;
        }
      })();
      this.blobUrls.set(cid, pending);
    }
    return pending;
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

export type ShareKind = 'document' | 'sheet' | TemplateShareKind;
type ShareInfo = { collection: string; image: (did: string, rkey: string) => string };
const SHARES: Record<ShareKind, ShareInfo> = {
  document: { collection: SHARE_COLLECTION, image: previewImagePath },
  sheet: { collection: SHEET_SHARE_COLLECTION, image: sheetPreviewImagePath },
  ...Object.fromEntries(TEMPLATE_KIND_IDS.map((kind) => [TEMPLATE_KINDS[kind].share, {
    collection: TEMPLATE_KINDS[kind].shareCollection,
    image: (did: string, rkey: string) => templatePreviewImagePath(kind, did, rkey),
  }])) as Record<TemplateShareKind, ShareInfo>,
};
const shareCollection = (kind: ShareKind) => SHARES[kind].collection;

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
