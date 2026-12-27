import { blobsIn, type GroupRef, sharedKind } from '../../shared/groups.ts';
import { loadProfile } from '../auth.ts';
import { DOCUMENT_COLLECTION, type DocsStore, SHEET_COLLECTION } from '../store.ts';
import { GroupError, GroupSpace } from './spaces.ts';
import { GroupStore } from './store.ts';

// A file shared with people one by one, for the file list (home.ts), which
// has only its entry: its name, folder and tags.

export type Listed = {
  record?: Record<string, unknown>;
  // Who shared it, or that you did.
  label: string;
  imageUrl: (cid: string) => Promise<string | undefined>;
};

const collectionOf = (ref: GroupRef) => (sharedKind(ref) === 'sheet' ? SHEET_COLLECTION : DOCUMENT_COLLECTION);
const spaceOf = (store: DocsStore, ref: GroupRef) => new GroupSpace(store.oauthSession, ref.owner, ref.key, 'document');

export async function readListed(store: DocsStore, ref: GroupRef): Promise<Listed> {
  const space = spaceOf(store, ref);
  const shared = new GroupStore(store.oauthSession, space);
  const imageUrl = (cid: string) => shared.blobUrl(cid);
  const mine = ref.owner === store.did;
  const [found, { handle }] = await Promise.all([
    space.record(collectionOf(ref), ref.document!).catch((error) => { if (error instanceof GroupError) return { current: undefined }; throw error; }),
    mine ? { handle: undefined } : loadProfile(ref.owner),
  ]);
  if (!found.current) return { label: 'Can\'t be opened any more', imageUrl };
  return { record: found.current.value, label: mine ? 'Shared by you' : handle ? `Shared by @${handle}` : 'Shared with you', imageUrl };
}

// The latest copy, with the files others put in it now on your account too, so
// it can be saved as one of your own.
export async function takeCopy(store: DocsStore, ref: GroupRef): Promise<Record<string, unknown> | undefined> {
  const space = spaceOf(store, ref);
  const { current } = await space.record(collectionOf(ref), ref.document!);
  if (!current) return undefined;
  const { value } = current;
  await bringFiles(store, space, value);
  if (sharedKind(ref) !== 'sheet') return value;
  const { withoutLocks, workbookFrom } = await import('../sheets/model.ts');
  return { ...value, workbook: withoutLocks(workbookFrom(value.workbook)) };
}

// Files a record uses that someone else added are copied into your account.
export async function bringFiles(store: DocsStore, space: GroupSpace, record: Record<string, unknown>): Promise<void> {
  for (const [cid, mimeType] of blobsIn(record)) {
    const found = await space.blob(cid);
    if (found && found.repo !== store.did) await store.uploadBlob(new File([found.bytes as BlobPart], 'file', { type: mimeType || found.type }));
  }
}
