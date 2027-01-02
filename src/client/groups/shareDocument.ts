import { type GroupRef, type SharedFileKind, sharedDocumentPath, sharedKind } from '../../shared/groups.ts';
import { featureOn } from '../features.ts';
import { copyOfForm } from '../forms/model.ts';
import { leftOf, type Place, placeOf } from '../forms/place.ts';
import { SharedForm } from '../forms/shared.ts';
import { forgetLive, prepareLive } from '../live/manage.ts';
import { notifyPerson, takeBackNotice } from '../notices/send.ts';
import { type DocsStore, eachOf, PermissionError, type StoredRecord } from '../store.ts';
import { createTid } from '../tid.ts';
import type { Access } from './peopleList.ts';
import { movedTo } from './refs.ts';
import { GroupError, GroupSpace } from './spaces.ts';
import { GroupStore } from './store.ts';

// Sharing one of your documents, spreadsheets, presentations or forms with people. Your
// private space is only yours, so adding the first person moves the file into a
// space of its own. After that it's a group with one file. A form's link and
// answers stay where they are (forms/shared.ts).

// Whether you can add people to a file. Out of hours, one person edits it at a
// time.
export const maySharePeople = () => featureOn('liveEditing');

// Said before adding someone to a spreadsheet a form fills in.
export const FORM_WARNING = 'This spreadsheet collects responses to a form. Anyone you add can see every response, and who sent it.';

// What moving a file takes, for each kind. `left` makes the copy one of your
// own, when it was written to after the move.
type Stored = Record<string, unknown>;
type Kind = {
  noun: string; versionOf: string;
  get: (store: DocsStore, rkey: string) => Promise<Stored | undefined>;
  put: (store: DocsStore, rkey: string, record: Stored) => Promise<unknown>;
  versions: (store: DocsStore, rkey: string) => Promise<StoredRecord[]>;
  putVersion: (store: DocsStore, rkey: string, record: Stored) => Promise<unknown>;
  removeMoved: (store: DocsStore, rkey: string, saved: Stored, place: Place) => Promise<unknown>;
  left: (record: Stored) => Stored;
};
const KINDS: Record<SharedFileKind, Kind> = {
  document: {
    noun: 'document', versionOf: 'document',
    get: (store, rkey) => store.getDocument(rkey),
    put: (store, rkey, record) => store.putDocument(rkey, record),
    versions: (store) => store.listAllVersions(),
    putVersion: (store, rkey, record) => store.putVersion(rkey, record),
    removeMoved: (store, rkey) => store.removeMovedDocument(rkey),
    left: (record) => ({ ...record, editorHistory: undefined }),
  },
  sheet: {
    noun: 'spreadsheet', versionOf: 'sheet',
    get: (store, rkey) => store.getSheet(rkey),
    put: (store, rkey, record) => store.putSheet(rkey, record),
    versions: (store, rkey) => store.sheetVersionsOf(rkey),
    putVersion: (store, rkey, record) => store.putSheetVersion(rkey, record),
    removeMoved: (store, rkey) => store.removeMovedSheet(rkey),
    // A form fills in the one that was shared, not this.
    left: (record) => ({ ...record, form: undefined }),
  },
  deck: {
    noun: 'presentation', versionOf: 'deck',
    get: (store, rkey) => store.getDeck(rkey),
    put: (store, rkey, record) => store.putDeck(rkey, record),
    versions: (store) => store.listAllDeckVersions(),
    putVersion: (store, rkey, record) => store.putDeckVersion(rkey, record),
    removeMoved: (store, rkey) => store.removeMovedDeck(rkey),
    left: (record) => record,
  },
  form: {
    noun: 'form', versionOf: 'form',
    get: async (store, rkey) => { const form = await store.getOwnForm(rkey); return placeOf(form) ? undefined : form; },
    put: (store, rkey, record) => store.putForm(rkey, record),
    versions: (store, rkey) => store.formVersionsOf(rkey),
    putVersion: (store, rkey, record) => store.putFormVersion(rkey, record),
    removeMoved: async (store, rkey, saved, place) => {
      await store.putForm(rkey, leftOf(saved, place));
      await store.removeFormVersions(rkey);
    },
    left: (record) => copyOfForm(record, new Date().toISOString(), String(record.title ?? '')),
  },
};

// The file has to be saved, with nothing else writing to it. Its private copy
// goes last, so stopping anywhere before that changes nothing.
export async function shareDocument(store: DocsStore, rkey: string, member: { did: string; role: Access }, say: (text: string) => void, kind: SharedFileKind = 'document'): Promise<string> {
  const { noun, versionOf, ...files } = KINDS[kind];
  if (await movedTo(store, rkey)) throw new GroupError(`This ${noun} is already shared with people. Reload to open it.`);
  const saved = await files.get(store, rkey);
  if (!saved) throw new GroupError(`This ${noun} hasn't been saved yet. Try again in a moment.`);
  // The folder and tags are yours, not theirs. The undo history has text you took out.
  const { folder, tags, editorHistory: _history, ...record } = saved;
  const name = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : `Untitled ${noun}`;
  const key = createTid();
  const file = { document: rkey, ...(kind === 'document' ? {} : { kind }) };
  const place: Place = { owner: store.did, key, shared: true };
  try {
    const space = await GroupSpace.create(store.oauthSession, key, name.slice(0, 80), file);
    const shared = new GroupStore(store.oauthSession, space);
    shared.own(record);
    await files.put(shared, rkey, kind === 'form' ? { ...record, owner: store.did } : record);
  // One a minute while writing, so a long document has hundreds.
    const versions = (await files.versions(store, rkey)).filter((version) => version.value[versionOf] === rkey);
    let done = 0;
    await eachOf(versions, async (version) => {
      shared.own(version.value);
      await files.putVersion(shared, version.rkey, version.value);
      done += 1;
      say(`Moving its version history: ${done} of ${versions.length}…`);
    });
    say('Adding…');
    await space.putMember(member.did, member.role === 'viewer' ? 'viewer' : 'editor');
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
  await files.removeMoved(store, rkey, saved, place).catch(() => { /* later */ });
  let query = '?added=1';
  if (member.role === 'reviewer') {
    // They're an editor by now, and the page that opens next says what's missing.
    try {
      const form = await SharedForm.open(store, rkey, place, undefined);
      await form.addReviewer(member.did);
      if (!form.reviewers.includes(member.did)) query += '&review=failed';
    } catch { query += '&review=failed'; }
  }
  await notifyPerson(store.oauthSession, 'document', key, member.did);
  return `${sharedDocumentPath(store.did, key)}${query}`;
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
  if (newer) await files.put(store, createTid(), files.left(left));
  await files.removeMoved(store, ref.document!, left, { owner: ref.owner, key: ref.key, shared: true });
  return newer;
}

// For everyone. Its public copy goes first, so it's never left behind.
export async function deleteSharedDocument(store: DocsStore, ref: Pick<GroupRef, 'rkey' | 'key' | 'document' | 'kind'>): Promise<void> {
  const space = new GroupSpace(store.oauthSession, store.did, ref.key, 'document');
  const kind = sharedKind(ref);
  // A form has a link and answers instead.
  const unshare = () => (kind === 'form' ? undefined : store.deleteShare(ref.document!, kind).catch((error) => { if (!(error instanceof PermissionError)) throw error; }));
  if (kind === 'form') await store.eraseForm(ref.document!, await store.getOwnForm(ref.document!) ?? { published: true });
  await unshare();
  if (kind === 'document') await store.deletePost(ref.document!).catch((error) => { if (!(error instanceof PermissionError)) throw error; });
  try {
    await forgetLive(space, await space.group());
    await space.deleteGroup();
  } catch (error) {
    // Deleted before, from another device or cut short: only the entry is left.
    if (!(error instanceof GroupError && error.gone)) throw error;
  }
  // Another tab could have been writing the public copy until the space went.
  await unshare();
  if (kind === 'form') await store.removeOwnForm(ref.document!);
  await store.deleteGroupRef(ref.rkey);
  // Last: whoever leaves the page now has nothing left over in their list.
  await takeBackNotice(store.oauthSession, ref.key);
}
