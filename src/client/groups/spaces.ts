import { Client } from '@atproto/lex';
import { memberspace, MemberspacePolicyManager, SpaceClient, SpaceManager } from '@atproto/lex-space';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import * as groupSpace from '../lexicons/cc/coffeencode/drive/groupSpace.ts';
import { plainRecord } from '../plainRecord.ts';
import { readMembers } from '../../shared/roster.ts';
import { needsApproval, NeedsApproval, openRoster } from './atmosphere.ts';
import type { PlainIcon } from '../../shared/icons.ts';
import { canEdit, GROUP_COLLECTION, type Group, groupFrom, LOCK_COLLECTION, LOCK_MS, lockHolder, mergeRecords, type RepoRecord, roleOf, soloEditor, writtenAt, TOMBSTONE_COLLECTION } from '../../shared/groups.ts';

// One group's space, at:space/{creator}/cc.coffeencode.drive.groupSpace/{key},
// as the signed-in person sees it. Records are read from every repo in the
// space and written only to their own. See shared/groups.ts for the rules.

type Did = `did:${string}:${string}`;
type Nsid = `${string}.${string}.${string}`;
type Space = SpaceClient<typeof groupSpace.main>;

export class GroupError extends Error {
  // The space itself isn't there any more.
  gone = false;
  // It says you may not do that: you aren't in it, or can only view it.
  refused = false;
}
const goneError = (what: SpaceOf) => Object.assign(new GroupError(SAID[what].gone), { gone: true });

const errorText = (error: unknown) => {
  if (!error || typeof error !== 'object') return String(error);
  const e = error as { error?: unknown; message?: unknown };
  return [e.error, e.message].filter((part) => typeof part === 'string' && part).join(': ') || String(error);
};
const isMissing = (error: unknown) => /RecordNotFound|RepoNotFound/i.test(errorText(error));

// A space holds a group's files, or one document or spreadsheet shared with
// people.
export type SpaceOf = 'group' | 'document';
const SAID: Record<SpaceOf, { gone: string; scope: string; refused: string }> = {
  group: {
    // A host may say this to someone who was removed, too.
    gone: 'This group no longer exists, or you aren\'t in it.',
    scope: 'AT Drive doesn\'t have permission for groups yet. Sign out, then sign in again and approve the permissions.',
    refused: 'You aren\'t in this group, or you can only view it.',
  },
  document: {
    gone: 'This file was deleted, or it isn\'t shared any more.',
    scope: 'AT Drive doesn\'t have permission for shared files yet. Sign out, then sign in again and approve the permissions.',
    refused: 'This file isn\'t shared with you, or you can only view it. Ask whoever sent you the link to add you.',
  },
};

export const wrapGroup = (error: unknown, what: SpaceOf = 'group'): Error => {
  if (error instanceof GroupError || error instanceof NeedsApproval) return error;
  const text = errorText(error);
  if (/SpaceNotFound|SpaceDeleted/i.test(text)) return goneError(what);
  if (/InsufficientScope|scope/i.test(text)) return new GroupError(SAID[what].scope);
  if (/NotAuthorized|Forbidden|NotMember|401|403/i.test(text)) return Object.assign(new GroupError(SAID[what].refused), { refused: true });
  return error instanceof Error ? error : new Error(text);
};

export class GroupSpace {
  private readonly client: Client;
  private space: Space;
  readonly me: string;

  constructor(readonly session: OAuthSession, readonly owner: string, readonly key: string, readonly what: SpaceOf = 'group') {
    this.me = session.did;
    this.client = new Client(session);
    this.space = SpaceClient.openSpace(groupSpace.main, { authority: owner as Did, skey: key }, { agent: this.client.agent });
  }

  // Several things ask the same at once, and one answer does for all of them.
  // Nothing asked before a change here is used after it.
  private asking = new Map<string, Promise<unknown>>();
  private once<T>(what: string, ask: () => Promise<T>): Promise<T> {
    const already = this.asking.get(what) as Promise<T> | undefined;
    if (already) return already;
    const asked = ask().finally(() => { if (this.asking.get(what) === asked) this.asking.delete(what); });
    this.asking.set(what, asked);
    return asked;
  }

  private get uri() { return `at:space/${this.owner}/${groupSpace.$spaceType}/${this.key}`; }
  private manager() {
    return new SpaceManager(this.client.agent as ConstructorParameters<typeof SpaceManager>[0], this.uri as ConstructorParameters<typeof SpaceManager>[1]);
  }

  // `file`: it's for sharing that one document or spreadsheet.
  static async create(session: OAuthSession, key: string, name: string, file?: Pick<Group, 'document' | 'kind'>): Promise<GroupSpace> {
    const what = file ? 'document' : 'group';
    const group = new GroupSpace(session, session.did, key, what);
    try {
      group.space = await SpaceClient.createSpace(group.client.agent, groupSpace.main, {
        skey: key, policy: memberspace.policy.$build({ publicRead: false, publicWrite: false }),
      });
      const now = new Date().toISOString();
      await group.writeGroup({ name, members: [], createdAt: now, ...file });
    } catch (error) { throw wrapGroup(error, what); }
    return group;
  }

  // --- The group ---
  group(): Promise<Group> { return this.once('group', () => this.readGroup()); }
  private async readGroup(): Promise<Group> {
    try {
      const record = await this.getFrom(this.owner, GROUP_COLLECTION, 'self');
      if (!record) throw goneError(this.what);
      const group = groupFrom(record);
      return group.atmosphere ? { ...group, members: await this.roster() } : group;
    } catch (error) { throw wrapGroup(error, this.what); }
  }

  // Who's in an Atmosphere Group, which keeps that itself.
  private async roster() {
    try {
      return await readMembers(openRoster(this.session, this.owner), this.space, this.owner);
    } catch (error) { throw needsApproval(error) ?? error; }
  }

  // Creator only, as are the member changes below.
  async writeGroup(group: Group) {
    await this.put(GROUP_COLLECTION, 'self', { ...group, updatedAt: new Date().toISOString() });
  }

  async setIcon(icon: PlainIcon | undefined): Promise<Group> {
    const { icon: _was, ...group } = await this.group();
    const next = { ...group, ...(icon ? { icon } : {}) };
    await this.writeGroup(next);
    return next;
  }

  private members() { return this.manager().managePolicy({ policies: [MemberspacePolicyManager] }); }

  async putMember(did: string, role: 'editor' | 'viewer') {
    try {
      await (await this.members()).putMembers([{ did: did as Did, read: true, write: role === 'editor' }]);
      const group = await this.group();
      await this.writeGroup({ ...group, members: [...group.members.filter((m) => m.did !== did), { did, role }] });
    } catch (error) { throw wrapGroup(error, this.what); }
  }

  async removeMember(did: string) {
    try {
      await (await this.members()).removeMembers([did as Did]);
      const group = await this.group();
      await this.writeGroup({ ...group, members: group.members.filter((m) => m.did !== did) });
    } catch (error) { throw wrapGroup(error, this.what); }
  }

  async deleteGroup() {
    try { await this.manager().deleteSpace(); } catch (error) { throw wrapGroup(error, this.what); }
  }

  // --- Records ---
  async put(collection: string, rkey: string, record: Record<string, unknown>) {
    this.asking.clear();
    try {
      await this.space.putRecord({ ...record, $type: collection } as Parameters<Space['putRecord']>[0], rkey);
    } catch (error) { throw wrapGroup(error, this.what); } finally { this.asking.clear(); }
  }

  async removeMine(collection: string, rkey: string) {
    this.asking.clear();
    try {
      await this.space.deleteRecord(collection as Nsid, rkey);
    } catch (error) { if (!isMissing(error)) throw wrapGroup(error, this.what); } finally { this.asking.clear(); }
  }

  async getFrom(repo: string, collection: string, rkey: string): Promise<Record<string, unknown> | undefined> {
    try {
      const response = await this.space.getRecord(collection as Nsid, rkey, { repo: repo as Did } as Parameters<Space['getRecord']>[2]);
      const value = (response.body as { value?: unknown }).value;
      return value && typeof value === 'object' ? plainRecord(value) : undefined;
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  // The accounts that have written anything here, and always the creator and
  // this one.
  repos(): Promise<string[]> { return this.once('repos', () => this.readRepos()); }
  private async readRepos(): Promise<string[]> {
    const repos = new Set([this.owner, this.me]);
    for await (const writer of this.space.writers()) {
      if (writer.$type === 'com.atproto.space.defs#repoWrite') repos.add(writer.repo);
    }
    return [...repos];
  }

  // A collection as every repo has it. A current editor's repo that can't be
  // read fails the whole read: showing an older copy as the newest would get it
  // saved over. Anyone else's (someone removed) is left out.
  readAll(collection: string): Promise<RepoRecord[]> {
    return collection === TOMBSTONE_COLLECTION ? this.once(collection, () => this.readEvery(collection)) : this.readEvery(collection);
  }
  private async readEvery(collection: string): Promise<RepoRecord[]> {
    try {
      const [repos, group] = await Promise.all([this.repos(), this.group()]);
      const all = await Promise.all(repos.map(async (repo) => {
        const found: RepoRecord[] = [];
        let cursor: string | undefined;
        const seen = new Set<string>();
        try {
          do {
            const response = await this.space.listRecords({ repo: repo as Did, collection: collection as Nsid, limit: 100, ...(cursor ? { cursor } : {}) } as Parameters<Space['listRecords']>[0]);
            const body = response.body as { records?: Array<{ rkey?: string; uri?: string; value?: unknown }>; cursor?: string };
            for (const record of body.records || []) {
              const rkey = typeof record.rkey === 'string' ? record.rkey : record.uri?.split('/').pop();
              if (rkey && record.value && typeof record.value === 'object') found.push({ repo, rkey, value: plainRecord(record.value) });
            }
            cursor = body.cursor && !seen.has(body.cursor) && body.records?.length ? body.cursor : undefined;
            if (cursor) seen.add(cursor);
          } while (cursor);
        } catch (error) { if (!isMissing(error) && canEdit(roleOf(group, this.owner, repo))) throw error; }
        return found;
      }));
      return all.flat();
    } catch (error) { throw wrapGroup(error, this.what); }
  }

  async records(collection: string, group?: Group): Promise<RepoRecord[]> {
    const [held, records, tombstones] = await Promise.all([group ?? this.group(), this.readAll(collection), this.readAll(TOMBSTONE_COLLECTION)]);
    return mergeRecords(held, this.owner, records, tombstones, collection);
  }

  // One record, without reading everything else: the newest copy of it.
  async record(collection: string, rkey: string): Promise<{ current?: RepoRecord; deletedAt: number }> {
    try {
      const [group, repos] = await Promise.all([this.group(), this.repos()]);
      const read = async (from: string) => (await Promise.all(repos.map(async (repo): Promise<RepoRecord[]> => {
        try {
          const value = await this.getFrom(repo, from, rkey);
          return value ? [{ repo, rkey, value }] : [];
        } catch (error) {
          if (canEdit(roleOf(group, this.owner, repo))) throw error;
          return [];
        }
      }))).flat();
      const [copies, tombstones] = await Promise.all([read(collection), read(TOMBSTONE_COLLECTION)]);
      const deletedAt = Math.max(0, ...tombstones.filter((t) => t.value.collection === collection && canEdit(roleOf(group, this.owner, t.repo))).map((t) => Date.parse(String(t.value.deletedAt)) || 0));
      return { current: mergeRecords(group, this.owner, copies, tombstones, collection)[0], deletedAt };
    } catch (error) { throw wrapGroup(error, this.what); }
  }

  // Deleting can't reach into other people's repos, so it leaves a note that
  // hides their copies.
  async delete(collection: string, rkey: string) {
    const { current } = await this.record(collection, rkey);
    const at = Math.max(Date.now(), current ? writtenAt(current.value) + 1 : 0);
    await this.put(TOMBSTONE_COLLECTION, rkey, { collection, deletedAt: new Date(at).toISOString() });
    await this.removeMine(collection, rkey);
  }

  // --- Editing locks ---
  async holder(rkey: string): Promise<string | undefined> {
    const [group, locks] = await Promise.all([this.group(), this.readAll(LOCK_COLLECTION)]);
    return lockHolder(group, this.owner, locks.filter((lock) => lock.rkey === rkey), Date.now())?.repo;
  }

  // Whoever is editing it alone, other than you.
  async soloEditor(rkey: string): Promise<string | undefined> {
    const [group, locks] = await Promise.all([this.group(), this.readAll(LOCK_COLLECTION)]);
    return soloEditor(group, this.owner, locks.filter((lock) => lock.rkey === rkey), this.me, Date.now());
  }

  // `live` is the session, when it's for people editing together.
  async writeLock(rkey: string, since: string, live?: string) {
    await this.put(LOCK_COLLECTION, rkey, { since, until: new Date(Date.now() + LOCK_MS).toISOString(), ...(live ? { live } : {}) });
  }

  // Sent so that it still goes when the page is closing.
  async releaseLock(rkey: string) {
    await this.session.fetchHandler('/xrpc/com.atproto.space.deleteRecord', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ space: this.uri, repo: this.me, collection: LOCK_COLLECTION, rkey }),
    });
  }

  // --- Blobs ---
  // A file in a record lives in the repo of whoever saved that record.
  async blob(cid: string): Promise<{ repo: string; bytes: Uint8Array; type: string } | undefined> {
    const repos = await this.repos();
    for (const repo of [this.me, ...repos.filter((r) => r !== this.me)]) {
      try {
        const response = await this.space.getBlob({ repo: repo as Did, cid } as Parameters<Space['getBlob']>[0]);
        return { repo, bytes: response.body as unknown as Uint8Array, type: (response as unknown as { encoding?: string }).encoding || 'application/octet-stream' };
      } catch { /* not this repo's */ }
    }
    return undefined;
  }
}
