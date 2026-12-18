import { Client } from '@atproto/lex';
import { SpaceClient, listSpaces, personalspace } from '@atproto/lex-space';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import * as docsSpace from './lexicons/cc/coffeencode/docs/space.ts';
import { previewImagePath, SHARE_COLLECTION } from '../shared/share.ts';

// All of a person's documents live in one private space on their own PDS:
// at:space/{their did}/cc.coffeencode.docs.space/self, governed by a
// personalspace policy so only they can read it. This module is the only
// place that talks to it; the editor and the home page go through DocsStore.

export const DOCUMENT_COLLECTION = 'cc.coffeencode.docs.document';
export const VERSION_COLLECTION = 'cc.coffeencode.docs.version';
export const DICTIONARY_COLLECTION = 'cc.coffeencode.docs.dictionary';
export const FOLDER_COLLECTION = 'cc.coffeencode.docs.folder';
export const TAG_COLLECTION = 'cc.coffeencode.docs.tag';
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
    return new PermissionError('Docs doesn\'t have permission to use your private space yet. Sign out, then sign in again and approve the permissions.');
  }
  return error instanceof Error ? error : new Error(text);
};

export class DocsStore {
  readonly did: string;
  private readonly client: Client;
  private spacePromise: Promise<SpaceClient<typeof docsSpace.main>> | undefined;
  private blobUrls = new Map<string, Promise<string | undefined>>();

  // The sign-in session, for calls outside the space (comments).
  get oauthSession(): OAuthSession { return this.session; }

  constructor(private readonly session: OAuthSession) {
    this.did = session.did;
    this.client = new Client(session);
  }

  // Open the person's Docs space, creating it the first time they sign in.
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
        return [{ rkey, value: record.value as Record<string, unknown> }];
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
      return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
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
    try {
      const versions = await this.listAll(VERSION_COLLECTION);
      for (const version of versions) {
        if (version.value.document === rkey) await this.remove(VERSION_COLLECTION, version.rkey);
      }
    } catch { /* orphaned versions are harmless */ }
  }

  // Change some fields of a saved document (its folder or tags) without
  // touching its contents, so its undo history stays valid.
  async patchDocument(rkey: string, patch: Record<string, unknown>) {
    const latest = await this.getDocument(rkey);
    if (!latest) throw new Error('That document no longer exists.');
    const record: Record<string, unknown> = { ...latest };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete record[key];
      else record[key] = value;
    }
    await this.putDocument(rkey, record);
    return record;
  }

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

  // --- Versions ---
  listVersions(cursor?: string) { return this.list(VERSION_COLLECTION, cursor); }
  putVersion(rkey: string, record: Record<string, unknown>) {
    return this.put({ ...record, $type: VERSION_COLLECTION }, rkey);
  }

  // --- Spelling dictionary ---
  async getDictionary(): Promise<{ words: string[]; ignored: string }> {
    const value = await this.get(DICTIONARY_COLLECTION, 'self').catch(() => undefined);
    return {
      words: Array.isArray(value?.words) ? value.words.filter((word): word is string => typeof word === 'string') : [],
      ignored: typeof value?.ignored === 'string' ? value.ignored : '',
    };
  }
  putDictionary(words: string[], ignored: string) {
    return this.put({ $type: DICTIONARY_COLLECTION, words, ignored, updatedAt: new Date().toISOString() }, 'self');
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
      throw new PermissionError('Docs doesn\'t have permission to share documents yet. Sign out, then sign in again and approve the new permission.');
    }
    throw new Error(text);
  }

  async getShare(rkey: string): Promise<Record<string, unknown> | undefined> {
    const result = await this.repoCall('GET', 'com.atproto.repo.getRecord', { repo: this.did, collection: SHARE_COLLECTION, rkey });
    const value = result?.value;
    return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
  }
  async putShare(rkey: string, record: Record<string, unknown>) {
    await this.repoCall('POST', 'com.atproto.repo.putRecord', {
      repo: this.did, collection: SHARE_COLLECTION, rkey, validate: false,
      record: { ...record, $type: SHARE_COLLECTION },
    });
  }
  async deleteShare(rkey: string) {
    await this.repoCall('POST', 'com.atproto.repo.deleteRecord', { repo: this.did, collection: SHARE_COLLECTION, rkey });
    // Ask the Docs server to drop its link preview images too (best effort).
    void fetch(previewImagePath(this.did, rkey), { method: 'DELETE' }).catch(() => {});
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
      throw new PermissionError('Docs doesn\'t have permission to upload this kind of file yet. Sign out, then sign in again and approve the permissions.');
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
}

export function createTid() {
  const alphabet = '234567abcdefghijklmnopqrstuvwxyz';
  const timestampMicros = BigInt(Date.now()) * 1000n;
  const clockId = BigInt(crypto.getRandomValues(new Uint16Array(1))[0] & 0x03ff);
  let value = (timestampMicros << 10n) | clockId;
  let tid = '';
  for (let index = 0; index < 13; index += 1) {
    tid = alphabet[Number(value & 31n)] + tid;
    value >>= 5n;
  }
  return tid;
}

export const isRecordKey = (value: string) => /^[a-zA-Z0-9._~:-]{1,512}$/.test(value) && value !== '.' && value !== '..';

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : errorText(error);
}
