import { fileAddress } from '../svg.ts';
import { Client } from '@atproto/lex';
import { memberspace, MemberspacePolicyManager, SpaceClient, SpaceManager } from '@atproto/lex-space';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import * as formSpace from '../lexicons/cc/coffeencode/drive/formSpace.ts';
import * as responseSpace from '../lexicons/cc/coffeencode/drive/formResponseSpace.ts';
import { blobCid, blobMime } from './blobRef.ts';
import { responseFrom, type FormResponse } from './model.ts';
import { plainRecord } from '../plainRecord.ts';

// The two spaces of a published form, both with the form owner as their
// authority and the form's rkey as their key:
//
// - at:space/{owner}/cc.coffeencode.drive.formSpace/{rkey} holds the questions
//   (one cc.coffeencode.drive.formQuestions record, "self"). Its memberspace
//   policy has publicRead, so anyone signed in with the link can read it, and
//   only the owner writes to it.
// - at:space/{owner}/cc.coffeencode.drive.formResponseSpace/{rkey} holds the
//   answers. Its policy has publicWrite and not publicRead: any account can
//   add a cc.coffeencode.drive.formResponse to its own repo in the space, and
//   only the owner can read them, with the reviewers they add as its members.
//   Each person writes only to their own repo, so nobody can change anyone
//   else's response. People who aren't signed in are the exception: the server
//   reads and writes for them, with an account of its own (guest.ts).
//
// Space records never reach the public firehose, so neither the questions
// nor the answers can be listed by anyone else.

export const QUESTIONS_COLLECTION = 'cc.coffeencode.drive.formQuestions';
export const RESPONSE_COLLECTION = 'cc.coffeencode.drive.formResponse';
export const REVIEW_COLLECTION = 'cc.coffeencode.drive.formReview';

type Did = `did:${string}:${string}`;
type Nsid = `${string}.${string}.${string}`;

const errorText = (error: unknown) => {
  if (!error || typeof error !== 'object') return String(error);
  const e = error as { error?: unknown; message?: unknown };
  return [e.error, e.message].filter((part) => typeof part === 'string' && part).join(': ') || String(error);
};
const isNotFound = (error: unknown) => /RecordNotFound|not found|404/i.test(errorText(error));

export class FormPermissionError extends Error {}
export class FormNotFoundError extends Error {}
// A first response was about to be written over one that's already there.
export class ResponseExistsError extends Error {}

// Every response that could be read, and the accounts whose responses couldn't.
export type ResponseList = { responses: FormResponse[]; failed: string[] };

// Errors that asking again won't change.
const LASTING = /RepoTakendown|RepoSuspended|RepoDeactivated|Forbidden|InsufficientScope|NotAuthorized/i;
const TRIES = 3;

const wrap = (error: unknown, what = 'this form'): Error => {
  const text = errorText(error);
  if (/SpaceNotFound|SpaceDeleted/i.test(text)) return new FormNotFoundError(`${what[0].toUpperCase()}${what.slice(1)} doesn't exist, or its owner deleted it.`);
  if (/AuthMissing|Forbidden|InsufficientScope|NotAuthorized|scope|401|403/i.test(text)) {
    return new FormPermissionError('AT Forms doesn\'t have permission for this yet. Sign out, then sign in again and approve the permissions.');
  }
  return error instanceof Error ? error : new Error(text);
};

// More than an account's host takes in one record.
const tooLong = (error: unknown) => (/PayloadTooLarge|entity too large|Record too large|\b413\b/i.test(errorText(error))
  ? new Error('Your answers are too long for your account’s host to save. Shorten the longest ones, then send again.') : undefined);

// Uploads a file to the signed-in person's PDS, as any blob.
export async function uploadBlob(session: OAuthSession, file: File): Promise<unknown> {
  const response = await session.fetchHandler('/xrpc/com.atproto.repo.uploadBlob', {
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
    throw new FormPermissionError('AT Forms doesn\'t have permission to upload this kind of file. Sign out, then sign in again and approve the permissions.');
  }
  if (response.status === 413) throw new Error(`“${file.name}” is larger than your account's host accepts.`);
  const payload = await response.json().catch(() => null) as { error?: string; message?: string } | null;
  throw new Error([payload?.error, payload?.message].filter(Boolean).join(': ') || `Upload failed (${response.status}).`);
}

export { blobCid, blobMime, blobSize } from './blobRef.ts';

export class FormSpaces {
  readonly did: string;
  private readonly client: Client;
  private questionSpaces = new Map<string, SpaceClient<typeof formSpace.main>>();
  private responseSpaces = new Map<string, SpaceClient<typeof responseSpace.main>>();
  private blobUrls = new Map<string, Promise<string | undefined>>();

  constructor(readonly session: OAuthSession) {
    this.did = session.did;
    this.client = new Client(session);
  }

  private questions(authority: string, rkey: string) {
    const key = `${authority} ${rkey}`;
    let space = this.questionSpaces.get(key);
    if (!space) {
      space = SpaceClient.openSpace(formSpace.main, { authority: authority as Did, skey: rkey }, { agent: this.client.agent });
      this.questionSpaces.set(key, space);
    }
    return space;
  }

  private responses(authority: string, rkey: string) {
    const key = `${authority} ${rkey}`;
    let space = this.responseSpaces.get(key);
    if (!space) {
      space = SpaceClient.openSpace(responseSpace.main, { authority: authority as Did, skey: rkey }, { agent: this.client.agent });
      this.responseSpaces.set(key, space);
    }
    return space;
  }

  // --- The owner ---

  // Creates the form's two spaces (each only if missing) and writes its
  // questions. Safe to call again.
  async publish(rkey: string, questions: Record<string, unknown>) {
    try {
      await this.createSpace(formSpace.main, rkey, memberspace.policy.$build({ publicRead: true, publicWrite: false }));
    } catch (error) { throw wrap(error); }
    await this.openResponses(rkey);
    await this.putQuestions(rkey, questions);
  }
  // The space for its answers, which reviewers can be added to before it's sent.
  async openResponses(rkey: string) {
    try {
      await this.createSpace(responseSpace.main, rkey, memberspace.policy.$build({ publicRead: false, publicWrite: true }));
    } catch (error) { throw wrap(error); }
  }

  // --- Reviewers: who else can read the answers ---
  private manager(type: string, rkey: string) {
    const uri = `at:space/${this.did}/${type}/${rkey}`;
    return new SpaceManager(this.client.agent as ConstructorParameters<typeof SpaceManager>[0], uri as ConstructorParameters<typeof SpaceManager>[1]);
  }
  private readers(rkey: string) { return this.manager(responseSpace.$spaceType, rkey).managePolicy({ policies: [MemberspacePolicyManager] }); }
  // Everyone who isn't a member can write here, so that they can answer. A
  // member has to be given that, or a reviewer couldn't.
  async addReader(rkey: string, did: string) {
    try { await (await this.readers(rkey)).putMembers([{ did: did as Did, read: true, write: true }]); } catch (error) { throw wrap(error); }
  }
  async removeReader(rkey: string, did: string) {
    try {
      await (await this.readers(rkey)).removeMembers([did as Did]);
    } catch (error) { if (!/SpaceNotFound|SpaceDeleted/i.test(errorText(error))) throw wrap(error); }
  }
  // What they need besides the answers. Being able to read it is also how
  // someone's page finds out that they're a reviewer.
  async putReview(rkey: string, hidden: string[]) {
    const space = this.responses(this.did, rkey);
    try {
      await space.putRecord({ $type: REVIEW_COLLECTION, updatedAt: new Date().toISOString(), hidden } as unknown as Parameters<typeof space.putRecord>[0], 'self');
    } catch (error) { throw wrap(error); }
  }
  // Nothing if they may not read it. A sign-in from before that needed a
  // permission of its own can't either, and looks the same from here.
  async getReview(authority: string, rkey: string): Promise<{ hidden: string[] } | undefined> {
    const space = this.responses(authority, rkey);
    try {
      const response = await space.getRecord(REVIEW_COLLECTION as Nsid, 'self', { repo: authority as Did } as Parameters<typeof space.getRecord>[2]);
      const { hidden } = ((response.body as { value?: unknown }).value ?? {}) as { hidden?: unknown };
      return { hidden: Array.isArray(hidden) ? hidden.filter((key): key is string => typeof key === 'string') : [] };
    } catch (error) {
      const wrapped = wrap(error);
      if (isNotFound(error) || wrapped instanceof FormPermissionError || wrapped instanceof FormNotFoundError) return undefined;
      throw wrapped;
    }
  }

  private async createSpace(ns: typeof formSpace.main | typeof responseSpace.main, rkey: string, policy: ReturnType<typeof memberspace.policy.$build>) {
    try {
      const space = await SpaceClient.createSpace(this.client.agent, ns as typeof formSpace.main, { skey: rkey, policy });
      if (ns === formSpace.main) this.questionSpaces.set(`${this.did} ${rkey}`, space);
      else this.responseSpaces.set(`${this.did} ${rkey}`, space as unknown as SpaceClient<typeof responseSpace.main>);
    } catch (error) {
      if (/SpaceAlreadyExists|already exists/i.test(errorText(error))) return;
      throw error;
    }
  }

  async putQuestions(rkey: string, record: Record<string, unknown>) {
    const space = this.questions(this.did, rkey);
    try {
      await space.putRecord({ ...record, $type: QUESTIONS_COLLECTION } as Parameters<typeof space.putRecord>[0], 'self');
    } catch (error) { throw wrap(error); }
  }

  // Deletes both spaces. Responses stay in their authors' repos, in a space
  // that no longer exists.
  async deleteSpaces(rkey: string) {
    for (const type of [formSpace.$spaceType, responseSpace.$spaceType]) {
      try {
        await this.manager(type, rkey).deleteSpace();
      } catch (error) {
        if (!/SpaceNotFound|SpaceDeleted|not found/i.test(errorText(error))) throw wrap(error);
      }
    }
    this.questionSpaces.delete(`${this.did} ${rkey}`);
    this.responseSpaces.delete(`${this.did} ${rkey}`);
  }

  // Every response in the form's response space: each account in its writer
  // set, and the responses in its repo there. A reviewer says whose form it is.
  async listResponses(rkey: string, authority = this.did): Promise<ResponseList> {
    const space = this.responses(authority, rkey);
    const repos: string[] = [];
    try {
      for await (const writer of space.writers()) {
        if (writer.$type === 'com.atproto.space.defs#repoWrite' && !repos.includes(writer.repo)) repos.push(writer.repo);
      }
    } catch (error) { throw wrap(error); }
    const all: FormResponse[] = [];
    const failed: string[] = [];
    const listRepo = async (repo: string) => {
      const found: FormResponse[] = [];
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        const response = await space.listRecords({ repo: repo as Did, collection: RESPONSE_COLLECTION as Nsid, limit: 100, ...(cursor ? { cursor } : {}) } as Parameters<typeof space.listRecords>[0]);
        const body = response.body as { records?: Array<{ rkey?: string; uri?: string; value?: unknown }>; cursor?: string };
        for (const record of body.records || []) {
          const key = typeof record.rkey === 'string' ? record.rkey : typeof record.uri === 'string' ? record.uri.split('/').pop() : undefined;
          if (key && record.value && typeof record.value === 'object') found.push({ ...responseFrom(repo, key, record.value as Record<string, unknown>), record: record.value });
        }
        cursor = body.cursor && !seen.has(body.cursor) && body.records?.length ? body.cursor : undefined;
        if (cursor) seen.add(cursor);
      } while (cursor);
      return found;
    };
    // One account that can't be read doesn't stop the rest, but the owner is
    // told, so a count that's short never looks complete.
    const readRepo = async (repo: string) => {
      for (let attempt = 1; ; attempt += 1) {
        try {
          all.push(...await listRepo(repo));
          return;
        } catch (error) {
          const text = errorText(error);
          // Nothing of theirs is left here.
          if (/RepoNotFound/i.test(text)) return;
          if (attempt >= TRIES || LASTING.test(text)) { failed.push(repo); return; }
          await new Promise((resolve) => { setTimeout(resolve, 500 * attempt); });
        }
      }
    };
    // A few repos at a time.
    for (let i = 0; i < repos.length; i += 6) await Promise.all(repos.slice(i, i + 6).map(readRepo));
    return { responses: all.sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)), failed };
  }

  // A file someone attached to their response, for the owner and reviewers.
  responseFileUrl(rkey: string, repo: string, blob: unknown, authority = this.did) {
    const cid = blobCid(blob);
    if (!cid) return Promise.resolve(undefined);
    return this.cachedBlob(`r ${rkey} ${repo} ${cid}`, () => this.responses(authority, rkey).getBlob({ repo: repo as Did, cid } as Parameters<SpaceClient['getBlob']>[0]), blobMime(blob));
  }

  // --- Everyone with the link ---

  async getQuestions(authority: string, rkey: string): Promise<Record<string, unknown>> {
    const space = this.questions(authority, rkey);
    try {
      const response = await space.getRecord(QUESTIONS_COLLECTION as Nsid, 'self', { repo: authority as Did } as Parameters<typeof space.getRecord>[2]);
      const value = (response.body as { value?: unknown }).value;
      if (!value || typeof value !== 'object') throw new FormNotFoundError('This form has no questions yet.');
      return plainRecord(value);
    } catch (error) {
      if (error instanceof FormNotFoundError) throw error;
      if (isNotFound(error)) throw new FormNotFoundError('This form doesn\'t exist, or its owner deleted it.');
      throw wrap(error);
    }
  }

  // An image in the form, from the owner's repo in the questions space.
  imageUrl(authority: string, rkey: string, blob: unknown) {
    const cid = blobCid(blob);
    if (!cid) return Promise.resolve(undefined);
    return this.cachedBlob(`q ${authority} ${rkey} ${cid}`, () => this.questions(authority, rkey).getBlob({ repo: authority as Did, cid } as Parameters<SpaceClient['getBlob']>[0]), blobMime(blob));
  }

  // The signed-in person's own responses to a form, from their own repo.
  async ownResponses(authority: string, rkey: string): Promise<FormResponse[]> {
    const space = this.responses(authority, rkey);
    const found: FormResponse[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    try {
      do {
        const response = await space.listRecords({ collection: RESPONSE_COLLECTION as Nsid, limit: 100, ...(cursor ? { cursor } : {}) } as Parameters<typeof space.listRecords>[0]);
        const body = response.body as { records?: Array<{ rkey?: string; uri?: string; value?: unknown }>; cursor?: string };
        for (const record of body.records || []) {
          const key = typeof record.rkey === 'string' ? record.rkey : typeof record.uri === 'string' ? record.uri.split('/').pop() : undefined;
          if (key && record.value && typeof record.value === 'object') found.push({ ...responseFrom(this.did, key, record.value as Record<string, unknown>), record: record.value });
        }
        cursor = body.cursor && !seen.has(body.cursor) && body.records?.length ? body.cursor : undefined;
        if (cursor) seen.add(cursor);
      } while (cursor);
      return found;
    } catch (error) {
      // Nothing written yet.
      if (isNotFound(error) || /RepoNotFound|SpaceNotFound/i.test(errorText(error))) return [];
      throw wrap(error);
    }
  }

  async putResponse(authority: string, rkey: string, responseRkey: string, record: Record<string, unknown>) {
    const space = this.responses(authority, rkey);
    try {
      await space.putRecord({ ...record, $type: RESPONSE_COLLECTION } as Parameters<typeof space.putRecord>[0], responseRkey);
    } catch (error) { throw tooLong(error) ?? wrap(error); }
  }

  // Writes a response only if there's none under that key yet: the answer page
  // uses it for the one response of a form, so it can never replace an earlier
  // one that it didn't know about (from another tab or device, say).
  async createResponse(authority: string, rkey: string, responseRkey: string, record: Record<string, unknown>) {
    const space = this.responses(authority, rkey);
    try {
      await space.createRecord({ ...record, $type: RESPONSE_COLLECTION } as Parameters<typeof space.createRecord>[0], responseRkey);
    } catch (error) {
      if (/RecordAlreadyExists|already exists/i.test(errorText(error))) throw new ResponseExistsError('You\'ve already answered this form.');
      throw tooLong(error) ?? wrap(error);
    }
  }

  async deleteResponse(authority: string, rkey: string, responseRkey: string) {
    const space = this.responses(authority, rkey);
    try {
      await space.deleteRecord(RESPONSE_COLLECTION as Nsid, responseRkey);
    } catch (error) {
      if (!isNotFound(error)) throw wrap(error);
    }
  }

  private cachedBlob(key: string, fetchBlob: () => Promise<unknown>, mime: string): Promise<string | undefined> {
    let pending = this.blobUrls.get(key);
    if (!pending) {
      pending = (async () => {
        try {
          const response = await fetchBlob() as { body: Uint8Array; encoding?: string };
          return await fileAddress(response.body, mime || response.encoding || 'application/octet-stream');
        } catch {
          this.blobUrls.delete(key);
          return undefined;
        }
      })();
      this.blobUrls.set(key, pending);
    }
    return pending;
  }
}
