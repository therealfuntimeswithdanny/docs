import { type PlainIcon, plainIcon } from './icons.ts';
import { type LiveKey, liveKeysFrom } from './live.ts';

// Groups: files a few people work on together. A group is a memberspace on its
// creator's account. Everyone writes to their own repo in it, so a file can
// have a copy in several repos: the newest one is the file. This module holds
// the rules for reading that, apart from any network.

export const GROUP_COLLECTION = 'cc.coffeencode.drive.group';
export const LOCK_COLLECTION = 'cc.coffeencode.drive.groupLock';
export const TOMBSTONE_COLLECTION = 'cc.coffeencode.drive.groupTombstone';
export const UPLOAD_COLLECTION = 'cc.coffeencode.drive.groupUpload';
export const GROUP_REF_COLLECTION = 'cc.coffeencode.drive.groupRef';
export const MAX_MEMBERS = 100;

export type Role = 'editor' | 'viewer';
export type Member = { did: string; role: Role };
// `live`: the keys for editing documents together, if its creator has that.
// `hideCursors`: viewers don't see where editors point.
// `atmosphere`: it's an Atmosphere Group (atmosphere.ts), which says itself who's
// in it, so `members` isn't in its record.
// `document`: this isn't a group people made, but one file shared with people,
// in a space of its own. Its record key; `kind` says when it isn't a document.
export type Group = { name: string; icon?: PlainIcon; members: Member[]; createdAt: string; live?: { keys: LiveKey[] }; hideCursors?: boolean; atmosphere?: true; document?: string; kind?: OtherKind };
type OtherKind = 'sheet' | 'form' | 'deck';
// What can be in a group, or shared with people one by one.
export type SharedFileKind = 'document' | OtherKind;
export type GroupFileKind = SharedFileKind;
const otherKind = (value: unknown): value is OtherKind => value === 'sheet' || value === 'form' || value === 'deck';
export const sharedKind = ({ kind }: { kind?: OtherKind }): SharedFileKind => kind ?? 'document';
export const KIND_NOUNS: Record<GroupFileKind, string> = { document: 'document', sheet: 'spreadsheet', form: 'form', deck: 'presentation' };

export const GROUPS_PATH = '/app/groups';
export const GROUPS_ROUTE = /^\/app\/groups\/?$/;
export const GROUP_ROUTE = /^\/app\/groups\/(did:[a-z]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~-]{1,512})\/?$/;
export const GROUP_FILE_ROUTE = /^\/app\/groups\/(did:[a-z]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~-]{1,512})\/(document|sheet|form|deck)\/([a-zA-Z0-9._~-]{1,512})\/?$/;
export const SHARED_DOCUMENT_ROUTE = /^\/app\/shared\/(did:[a-z]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~-]{1,512})\/?$/;
export const sharedDocumentPath = (owner: string, key: string) => `/app/shared/${owner}/${key}`;
export const groupPath = (owner: string, key: string) => `${GROUPS_PATH}/${owner}/${key}`;
export const groupFilePath = (owner: string, key: string, kind: GroupFileKind, rkey: string) => `${groupPath(owner, key)}/${kind}/${rkey}`;

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const isRecordKey = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9._~:-]{1,512}$/.test(value) && value !== '.' && value !== '..';
const list = (value: unknown) => (Array.isArray(value) ? value as Record<string, unknown>[] : []);
const time = (value: unknown) => Date.parse(text(value)) || 0;

export function groupFrom(value: unknown): Group {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const keys = liveKeysFrom(raw.live);
  const icon = plainIcon(raw.icon);
  return {
    ...(isRecordKey(raw.document) ? { document: raw.document, ...(otherKind(raw.kind) ? { kind: raw.kind } : {}) } : {}),
    ...(keys.length ? { live: { keys } } : {}),
    ...(raw.hideCursors === true ? { hideCursors: true } : {}),
    ...(raw.atmosphere === true ? { atmosphere: true as const } : {}),
    name: text(raw.name).trim() || 'Untitled group',
    ...(icon ? { icon } : {}),
    members: list(raw.members).flatMap((m) => (text(m?.did).startsWith('did:') ? [{ did: text(m.did), role: m.role === 'editor' ? 'editor' as const : 'viewer' as const }] : [])),
    createdAt: text(raw.createdAt),
  };
}

// An entry in someone's list of groups and shared files, in their private
// space. For a shared file it also says where they keep it.
export type GroupRef = { rkey: string; owner: string; key: string; name: string; icon?: PlainIcon; document?: string; kind?: OtherKind; folder?: string; tags: string[]; addedAt: string };
export function groupRefFrom({ rkey, value }: { rkey: string; value: Record<string, unknown> }): GroupRef {
  const icon = plainIcon(value.icon);
  return {
    rkey, owner: text(value.owner), key: text(value.key), name: text(value.name), addedAt: text(value.addedAt),
    ...(icon ? { icon } : {}),
    ...(isRecordKey(value.document) ? { document: value.document, ...(otherKind(value.kind) ? { kind: value.kind } : {}) } : {}),
    ...(isRecordKey(value.folder) ? { folder: value.folder } : {}),
    tags: Array.isArray(value.tags) ? value.tags.filter(isRecordKey) : [],
  };
}

export type MyRole = 'owner' | Role | undefined;
export function roleOf(group: Group, owner: string, did: string): MyRole {
  return did === owner ? 'owner' : group.members.find((m) => m.did === did)?.role;
}
export const canEdit = (role: MyRole) => role === 'owner' || role === 'editor';

export type RepoRecord = { repo: string; rkey: string; value: Record<string, unknown> };
// When a record was last written, as its author says.
export const writtenAt = (value: Record<string, unknown>) => time(value.updatedAt) || time(value.createdAt);

// Only what the creator and current editors wrote counts. Before someone stops
// being one, the creator takes over their copies (GroupStore.adopt).
const counts = (group: Group, owner: string, repo: string) => canEdit(roleOf(group, owner, repo));

// One record for each key: the newest copy by anyone who may write, unless it
// was deleted after that.
export function mergeRecords(group: Group, owner: string, records: RepoRecord[], tombstones: RepoRecord[], collection: string): RepoRecord[] {
  const newest = new Map<string, RepoRecord>();
  for (const record of records) {
    const at = writtenAt(record.value);
    if (!counts(group, owner, record.repo)) continue;
    const held = newest.get(record.rkey);
    if (!held || at > writtenAt(held.value) || (at === writtenAt(held.value) && record.repo > held.repo)) newest.set(record.rkey, record);
  }
  for (const { repo, rkey, value } of tombstones) {
    const at = time(value.deletedAt);
    const held = newest.get(rkey);
    if (held && value.collection === collection && counts(group, owner, repo) && at >= writtenAt(held.value)) newest.delete(rkey);
  }
  return [...newest.values()];
}

// A lock is renewed while its author has the file open, and lapses if they
// vanish without letting go.
export const LOCK_MS = 90_000;
export const LOCK_RENEW_MS = 25_000;

const heldLocks = (group: Group, owner: string, locks: RepoRecord[], now: number) =>
  locks.filter((lock) => canEdit(roleOf(group, owner, lock.repo)) && time(lock.value.until) > now);
// Who has a file to themselves, so it can't be edited together now. A lock held
// for a live session doesn't count.
export const soloEditor = (group: Group, owner: string, locks: RepoRecord[], me: string, now: number): string | undefined =>
  heldLocks(group, owner, locks, now).find((lock) => !text(lock.value.live) && lock.repo !== me)?.repo;

// Who is editing a file now: of the unexpired locks, the one taken first.
export function lockHolder(group: Group, owner: string, locks: RepoRecord[], now: number): RepoRecord | undefined {
  return heldLocks(group, owner, locks, now)
    .sort((a, b) => time(a.value.since) - time(b.value.since) || (a.repo < b.repo ? -1 : 1))[0];
}

// Every blob a record refers to, by CID.
export function blobsIn(value: unknown, found = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) value.forEach((item) => blobsIn(item, found));
  else if (value && typeof value === 'object') {
    const blob = value as { $type?: unknown; ref?: { $link?: unknown }; mimeType?: unknown };
    if (blob.$type === 'blob' && typeof blob.ref?.$link === 'string') found.set(blob.ref.$link, text(blob.mimeType));
    else Object.values(value).forEach((item) => blobsIn(item, found));
  }
  return found;
}
