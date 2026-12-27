import { type GroupRef, type Role, sharedDocumentPath } from '../../shared/groups.ts';
import { featureOn } from '../features.ts';
import { forgetLive, prepareLive } from '../live/manage.ts';
import { notifyPerson, takeBackNotice } from '../notices/send.ts';
import { type DocsStore, eachOf, PermissionError } from '../store.ts';
import { createTid } from '../tid.ts';
import { movedTo } from './refs.ts';
import { GroupError, GroupSpace } from './spaces.ts';
import { GroupStore } from './store.ts';

// Sharing one of your documents with people. Your private space is only yours,
// so adding the first person moves the document into a space of its own. After
// that it's a group with one file.

// Whether you can add people to a document: it's turned on in Settings. Those
// you add don't need that. Out of hours, one person edits it at a time.
export const maySharePeople = () => featureOn('liveEditing');

const titleOf = (record: Record<string, unknown>) => (typeof record.title === 'string' && record.title.trim() ? record.title.trim() : 'Untitled document');

// The document has to be saved, with nothing else writing to it. Its private
// copy goes last, so stopping anywhere before that changes nothing.
export async function shareDocument(store: DocsStore, rkey: string, member: { did: string; role: Role }, say: (text: string) => void): Promise<string> {
  if (await movedTo(store, rkey)) throw new GroupError('This document is already shared with people. Reload to open it.');
  const saved = await store.getDocument(rkey);
  if (!saved) throw new GroupError('This document hasn\'t been saved yet. Try again in a moment.');
  // The folder and tags are yours, not theirs. The undo history has text you took out.
  const { folder, tags, editorHistory: _history, ...record } = saved;
  const name = titleOf(record);
  const key = createTid();
  try {
    const space = await GroupSpace.create(store.oauthSession, key, name.slice(0, 80), rkey);
    const shared = new GroupStore(store.oauthSession, space);
    shared.own(record);
    await shared.putDocument(rkey, record);
    // One a minute while writing, so a long document has hundreds.
    const versions = (await store.listAllVersions()).filter((version) => version.value.document === rkey);
    let done = 0;
    await eachOf(versions, async (version) => {
      shared.own(version.value);
      await shared.putVersion(version.rkey, version.value);
      done += 1;
      say(`Moving its version history: ${done} of ${versions.length}…`);
    });
    say('Adding…');
    await space.putMember(member.did, member.role);
    // Without it they still share the document, one editing at a time.
    await prepareLive(space).catch(() => { /* tried again when it's opened */ });
    await store.putGroupRef(rkey, { owner: store.did, key, name, document: rkey, addedAt: String(saved.updatedAt), ...(folder ? { folder } : {}), ...(tags ? { tags } : {}) });
  } catch (error) {
    const space = new GroupSpace(store.oauthSession, store.did, key, 'document');
    await space.group().then((group) => forgetLive(space, group)).catch(() => { /* never made */ });
    await space.deleteGroup().catch(() => { /* never made */ });
    await store.deleteGroupRef(rkey).catch(() => { /* never made */ });
    throw error;
  }
  // From here it's moved. A private copy that couldn't be removed is dealt with
  // when the document is opened (clearLeftover).
  say('Finishing…');
  await store.removeMovedDocument(rkey).catch(() => { /* later */ });
  await notifyPerson(store.oauthSession, 'document', key, member.did);
  return sharedDocumentPath(store.did, key);
}

// A private copy still there after the move. Another device that had the
// document open could have written to it since, and that's kept as a document
// of its own. Says whether it was. (The entry's `addedAt` is when the copy that
// moved was saved, so clocks that don't agree make no difference.)
export async function clearLeftover(store: DocsStore, ref: GroupRef): Promise<boolean> {
  const left = await store.getDocument(ref.document!);
  if (!left) return false;
  const newer = String(left.updatedAt) !== ref.addedAt;
  if (newer) await store.putDocument(createTid(), { ...left, editorHistory: undefined });
  await store.removeMovedDocument(ref.document!);
  return newer;
}

// For everyone. Its public copy goes first, so it's never left behind.
export async function deleteSharedDocument(store: DocsStore, ref: Pick<GroupRef, 'rkey' | 'key' | 'document'>): Promise<void> {
  const space = new GroupSpace(store.oauthSession, store.did, ref.key, 'document');
  const unshare = () => store.deleteShare(ref.document!).catch((error) => { if (!(error instanceof PermissionError)) throw error; });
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
