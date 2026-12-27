import { type GroupFileKind, type GroupRef, type Role, sharedDocumentPath, sharedKind } from '../../shared/groups.ts';
import { featureOn } from '../features.ts';
import { forgetLive, prepareLive } from '../live/manage.ts';
import { notifyPerson, takeBackNotice } from '../notices/send.ts';
import { type DocsStore, eachOf, PermissionError } from '../store.ts';
import { createTid } from '../tid.ts';
import { movedTo } from './refs.ts';
import { GroupError, GroupSpace } from './spaces.ts';
import { GroupStore } from './store.ts';

// Sharing one of your documents or spreadsheets with people. Your private space
// is only yours, so adding the first person moves the file into a space of its
// own. After that it's a group with one file.

// Whether you can add people to a file: it's turned on in Settings. Those you
// add don't need that. Out of hours, one person edits it at a time.
export const maySharePeople = () => featureOn('liveEditing');

// Said before adding someone to a spreadsheet a form fills in.
export const FORM_WARNING = 'This spreadsheet collects responses to a form. Anyone you add can see every response, and who sent it.';

// What moving a file takes, for each kind.
const KINDS = {
  document: {
    noun: 'document', versionOf: 'document',
    get: (store: DocsStore, rkey: string) => store.getDocument(rkey),
    put: (store: DocsStore, rkey: string, record: Record<string, unknown>) => store.putDocument(rkey, record),
    versions: (store: DocsStore) => store.listAllVersions(),
    putVersion: (store: DocsStore, rkey: string, record: Record<string, unknown>) => store.putVersion(rkey, record),
    removeMoved: (store: DocsStore, rkey: string) => store.removeMovedDocument(rkey),
  },
  sheet: {
    noun: 'spreadsheet', versionOf: 'sheet',
    get: (store: DocsStore, rkey: string) => store.getSheet(rkey),
    put: (store: DocsStore, rkey: string, record: Record<string, unknown>) => store.putSheet(rkey, record),
    versions: (store: DocsStore) => store.listAllSheetVersions(),
    putVersion: (store: DocsStore, rkey: string, record: Record<string, unknown>) => store.putSheetVersion(rkey, record),
    removeMoved: (store: DocsStore, rkey: string) => store.removeMovedSheet(rkey),
  },
};

// The file has to be saved, with nothing else writing to it. Its private copy
// goes last, so stopping anywhere before that changes nothing.
export async function shareDocument(store: DocsStore, rkey: string, member: { did: string; role: Role }, say: (text: string) => void, kind: GroupFileKind = 'document'): Promise<string> {
  const { noun, versionOf, ...files } = KINDS[kind];
  if (await movedTo(store, rkey)) throw new GroupError(`This ${noun} is already shared with people. Reload to open it.`);
  const saved = await files.get(store, rkey);
  if (!saved) throw new GroupError(`This ${noun} hasn't been saved yet. Try again in a moment.`);
  // The folder and tags are yours, not theirs. The undo history has text you took out.
  const { folder, tags, editorHistory: _history, ...record } = saved;
  const name = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : `Untitled ${noun}`;
  const key = createTid();
  const file = { document: rkey, ...(kind === 'sheet' ? { kind } : {}) };
  try {
    const space = await GroupSpace.create(store.oauthSession, key, name.slice(0, 80), file);
    const shared = new GroupStore(store.oauthSession, space);
    shared.own(record);
    await files.put(shared, rkey, record);
  // One a minute while writing, so a long document has hundreds.
    const versions = (await files.versions(store)).filter((version) => version.value[versionOf] === rkey);
    let done = 0;
    await eachOf(versions, async (version) => {
      shared.own(version.value);
      await files.putVersion(shared, version.rkey, version.value);
      done += 1;
      say(`Moving its version history: ${done} of ${versions.length}…`);
    });
    say('Adding…');
    await space.putMember(member.did, member.role);
    // Without it they still share the file, one editing at a time.
    await prepareLive(space).catch(() => { /* tried again when it's opened */ });
    await store.putGroupRef(rkey, { owner: store.did, key, name, ...file, addedAt: String(saved.updatedAt), ...(folder ? { folder } : {}), ...(tags ? { tags } : {}) });
  } catch (error) {
    const space = new GroupSpace(store.oauthSession, store.did, key, 'document');
    await space.group().then((group) => forgetLive(space, group)).catch(() => { /* never made */ });
    await space.deleteGroup().catch(() => { /* never made */ });
    await store.deleteGroupRef(rkey).catch(() => { /* never made */ });
    throw error;
  }
  // From here it's moved. A private copy that couldn't be removed is dealt with
  // when it's opened (clearLeftover).
  say('Finishing…');
  await files.removeMoved(store, rkey).catch(() => { /* later */ });
  await notifyPerson(store.oauthSession, 'document', key, member.did);
  return sharedDocumentPath(store.did, key);
}

// A private copy still there after the move. Another device that had it open
// could have written to it since, and that's kept as a file of its own. Says
// whether it was. (The entry's `addedAt` is when the copy that moved was saved,
// so clocks that don't agree make no difference.)
export async function clearLeftover(store: DocsStore, ref: GroupRef): Promise<boolean> {
  const files = KINDS[sharedKind(ref)];
  const left = await files.get(store, ref.document!);
  if (!left) return false;
  const newer = String(left.updatedAt) !== ref.addedAt;
  // A form fills in the one that was shared, not this.
  if (newer) await files.put(store, createTid(), { ...left, editorHistory: undefined, form: undefined });
  await files.removeMoved(store, ref.document!);
  return newer;
}

// For everyone. Its public copy goes first, so it's never left behind.
export async function deleteSharedDocument(store: DocsStore, ref: Pick<GroupRef, 'rkey' | 'key' | 'document' | 'kind'>): Promise<void> {
  const space = new GroupSpace(store.oauthSession, store.did, ref.key, 'document');
  const unshare = () => store.deleteShare(ref.document!, sharedKind(ref)).catch((error) => { if (!(error instanceof PermissionError)) throw error; });
  await unshare();
  try {
    await forgetLive(space, await space.group());
    await space.deleteGroup();
  } catch (error) {
    // Deleted before, from another device or cut short: only the entry is left.
    if (!(error instanceof GroupError && error.gone)) throw error;
  }
  // Another tab could have been writing the public copy until the space went.
  await unshare();
  await store.deleteGroupRef(ref.rkey);
  // Last: whoever leaves the page now has nothing left over in their list.
  await takeBackNotice(store.oauthSession, ref.key);
}
