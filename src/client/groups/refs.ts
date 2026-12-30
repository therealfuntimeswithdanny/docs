import { type GroupRef, groupRefFrom, sharedDocumentPath } from '../../shared/groups.ts';
import type { DocsStore } from '../store.ts';
import { createTid } from '../tid.ts';

// Your list of groups and shared files. The entry for a document or spreadsheet
// you share is kept under its own record key, so its old address finds it.

export async function listRefs(store: DocsStore): Promise<GroupRef[]> {
  const refs = (await store.listGroupRefs()).map(groupRefFrom).filter((ref) => ref.owner && ref.key);
  known = refs;
  return refs;
}
// The list as this page last read it, to show while it's read again.
let known: GroupRef[] | undefined;
export const knownRefs = () => known;

type Place = Pick<GroupRef, 'owner' | 'key' | 'name' | 'icon' | 'document' | 'kind'>;

// Opening something puts it in your list, or brings its name and icon up to date. An
// entry's key is never taken over by something else: whoever makes a group
// picks its key, and could pick one you already have.
export async function remember(store: DocsStore, place: Place): Promise<GroupRef> {
  const refs = await listRefs(store);
  const held = refs.find((ref) => ref.owner === place.owner && ref.key === place.key);
  const same = JSON.stringify(held?.icon) === JSON.stringify(place.icon);
  if (held?.name === place.name && same && held.document === place.document && held.kind === place.kind) return held;
  const wanted = place.document && place.owner === store.did ? place.document : place.key;
  const { icon: _was, ...rest } = held ?? {};
  const ref: GroupRef = {
    ...rest, ...place,
    rkey: held?.rkey ?? (refs.some((other) => other.rkey === wanted) ? createTid() : wanted),
    tags: held?.tags ?? [], addedAt: held?.addedAt || new Date().toISOString(),
  };
  await putRef(store, ref);
  return ref;
}

export const putRef = (store: DocsStore, { rkey, tags, folder, ...ref }: GroupRef) =>
  store.putGroupRef(rkey, { ...ref, ...(folder ? { folder } : {}), ...(tags.length ? { tags } : {}) });

// The folder and tags you keep a shared file in. Only yours change.
export async function fileRef(store: DocsStore, rkey: string, { folder, tags }: { folder?: string; tags: string[] }): Promise<void> {
  const value = await store.getGroupRef(rkey);
  if (!value) throw new Error('That file isn\'t in your list any more.');
  await putRef(store, { ...groupRefFrom({ rkey, value }), folder, tags });
}

export async function forgetRef(store: DocsStore, owner: string, key: string): Promise<void> {
  for (const ref of await listRefs(store)) if (ref.owner === owner && ref.key === key) await store.deleteGroupRef(ref.rkey);
}

// Where one of your own files went when you shared it.
export async function movedTo(store: DocsStore, document: string): Promise<string | undefined> {
  const value = await store.getGroupRef(document);
  const ref = value && groupRefFrom({ rkey: document, value });
  return ref?.owner === store.did && ref.document === document && ref.key ? sharedDocumentPath(ref.owner, ref.key) : undefined;
}
