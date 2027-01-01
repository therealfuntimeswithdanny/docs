import type { OAuthSession } from '@atproto/oauth-client-browser';
import type { Dictionary, LoadedDictionary } from '../dictionary.ts';
import { responseFrom, type FormResponse } from '../forms/model.ts';
import { FormSpaces, type ResponseList } from '../forms/spaces.ts';
import { DocsStore, type ListPage, type StoredRecord } from '../store.ts';

// What a demo's editor saves to: the memory of this tab. Nothing here can reach
// an account. Whatever isn't answered below would go through the session, which
// refuses everything.

type AnyRecord = Record<string, unknown> & { $type: string };
// Not a DID anyone can have: those of did:plc are 24 characters long.
export const DEMO_DID = 'did:plc:demo';

const refuse = () => Promise.reject(new Error('This is a demo, so there\'s no account to do that with.'));
const noSession = { did: DEMO_DID, fetchHandler: refuse, getTokenInfo: refuse, signOut: refuse } as unknown as OAuthSession;

const copy = <T>(value: T): T => structuredClone(value);

export type DemoResponse = { did: string; record: Record<string, unknown> };

// A form's link and answers, which are usually in spaces of their own.
class DemoFormSpaces extends FormSpaces {
  private questionsNow: Record<string, unknown> | undefined;
  constructor(private readonly store: DemoStore, private readonly answers: DemoResponse[]) { super(noSession); }
  override async listResponses(): Promise<ResponseList> {
    return { responses: this.answers.map(({ did, record }, i): FormResponse => ({ ...responseFrom(did, `answer${i}`, record), record })), failed: [] };
  }
  override async getQuestions(): Promise<Record<string, unknown>> { return copy(this.questionsNow ?? {}); }
  override async putQuestions(_rkey: string, record: Record<string, unknown>): Promise<void> { this.questionsNow = copy(record); }
  override async putReview(): Promise<void> { /* nobody else reads the answers */ }
  override imageUrl(_authority: string, _rkey: string, blob: unknown) {
    return this.store.blobUrl(String((blob as { ref?: { $link?: unknown } } | undefined)?.ref?.$link ?? ''));
  }
}

export class DemoStore extends DocsStore {
  private readonly records = new Map<string, Map<string, Record<string, unknown>>>();
  private readonly files = new Map<string, File>();
  private words: Dictionary = { words: [], ignored: '' };
  private readonly forms: DemoFormSpaces;

  constructor(answers: DemoResponse[] = []) {
    super(noSession);
    this.forms = new DemoFormSpaces(this, answers);
  }

  // Puts something in before the editor opens.
  seed(collection: string, rkey: string, value: Record<string, unknown>) {
    const all = this.records.get(collection) ?? new Map<string, Record<string, unknown>>();
    this.records.set(collection, all.set(rkey, copy({ ...value, $type: collection })));
  }

  override space(): never { throw new Error('A demo has no space.'); }
  protected override async listAll(collection: string): Promise<StoredRecord[]> {
    return [...this.records.get(collection) ?? []].map(([rkey, value]) => ({ rkey, value: copy(value) })).sort((a, b) => (a.rkey < b.rkey ? 1 : -1));
  }
  protected override async list(collection: string): Promise<ListPage> { return { records: await this.listAll(collection) }; }
  protected override async get(collection: string, rkey: string) { return copy(this.records.get(collection)?.get(rkey)); }
  protected override async put(record: AnyRecord, rkey: string) { this.seed(record.$type, rkey, record); }
  protected override async remove(collection: string, rkey: string) { this.records.get(collection)?.delete(rkey); }

  override async getShare(): Promise<undefined> { return undefined; }
  override async listShares() { return new Map<string, Record<string, unknown>>(); }
  override putShare(): Promise<void> { return refuse(); }
  override async deleteShare() { /* nothing is shared */ }

  override async getDictionary(): Promise<LoadedDictionary> {
    return { words: [...this.words.words], ignored: this.words.ignored ? [this.words.ignored] : [] };
  }
  override async updateDictionary(build: (current: Dictionary) => Promise<Dictionary>) { this.words = await build(copy(this.words)); }

  // Pictures and videos are shown from the file that was picked.
  override async uploadBlob(file: File): Promise<unknown> {
    const cid = `demo${this.files.size + 1}`;
    this.files.set(cid, file);
    return { $type: 'blob', ref: { $link: cid }, mimeType: file.type || 'application/octet-stream', size: file.size };
  }
  override async readBlob(cid: string): Promise<Uint8Array> {
    const file = this.files.get(cid);
    if (!file) throw new Error('That file isn\'t in the demo any more.');
    return new Uint8Array(await file.arrayBuffer());
  }
  override async uploadLimit() { return 50 * 1024 * 1024; }
  override blobUrl(cid: string): Promise<string | undefined> {
    const file = this.files.get(cid);
    if (file && !this.blobUrls.has(cid)) this.blobUrls.set(cid, Promise.resolve(URL.createObjectURL(file)));
    return this.blobUrls.get(cid) ?? Promise.resolve(undefined);
  }
  override isPublicBlob(): Promise<boolean> { return Promise.resolve(false); }
  override imageUrl(cid: string) { return this.blobUrl(cid); }

  override formSpaces() { return this.forms; }
}
