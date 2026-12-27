import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blobsIn, groupFrom, groupRefFrom, lockHolder, mergeRecords, type RepoRecord, roleOf, soloEditor } from '../src/shared/groups.ts';
import { newKey } from '../src/shared/live.ts';
import { fileRef, listRefs, movedTo, remember } from '../src/client/groups/refs.ts';
import type { DocsStore } from '../src/client/store.ts';

const OWNER = 'did:plc:owner', ED = 'did:plc:ed', VIEW = 'did:plc:view';
const DOC = 'cc.coffeencode.docs.document';
const at = (day: number) => `2026-01-0${day}T00:00:00.000Z`;
const group = groupFrom({
  name: ' Crew ',
  members: [{ did: ED, role: 'editor' }, { did: VIEW, role: 'viewer' }, { did: 'nonsense', role: 'editor' }, { did: 'did:plc:odd', role: 'admin' }],
});
const copy = (repo: string, day: number, rkey = 'a'): RepoRecord => ({ repo, rkey, value: { updatedAt: at(day) } });
const gone = (repo: string, day: number, collection = DOC): RepoRecord => ({ repo, rkey: 'a', value: { collection, deletedAt: at(day) } });
const merged = (records: RepoRecord[], tombstones: RepoRecord[] = []) => mergeRecords(group, OWNER, records, tombstones, DOC).map((r) => r.repo);

test('a group record is read leniently, and unknown roles only view', () => {
  assert.equal(group.name, 'Crew');
  assert.equal(group.members.length, 3);
  assert.equal(roleOf(group, OWNER, OWNER), 'owner');
  assert.equal(roleOf(group, OWNER, 'did:plc:odd'), 'viewer');
  assert.equal(roleOf(group, OWNER, 'did:plc:stranger'), undefined);
});

test('the newest copy by someone who may write is the file', () => {
  assert.deepEqual(merged([copy(OWNER, 1), copy(ED, 2)]), [ED]);
  assert.deepEqual(merged([copy(OWNER, 1), copy(VIEW, 5), copy('did:plc:stranger', 6)]), [OWNER]);
});

test('deleting hides older copies, unless written again, and only by writers', () => {
  assert.deepEqual(merged([copy(OWNER, 1), copy(ED, 2)], [gone(ED, 3)]), []);
  assert.deepEqual(merged([copy(OWNER, 4)], [gone(ED, 3)]), [OWNER]);
  assert.deepEqual(merged([copy(OWNER, 1)], [gone(VIEW, 3)]), [OWNER]);
  assert.deepEqual(merged([copy(OWNER, 1)], [gone(ED, 3, 'cc.coffeencode.docs.sheet')]), [OWNER]);
});

test('the lock belongs to whoever took it first and hasn\'t let it lapse', () => {
  const lock = (repo: string, since: number, until: number): RepoRecord => ({ repo, rkey: 'a', value: { since: at(since), until: at(until) } });
  const now = Date.parse(at(5));
  assert.equal(lockHolder(group, OWNER, [lock(ED, 2, 9), lock(OWNER, 3, 9)], now)?.repo, ED);
  assert.equal(lockHolder(group, OWNER, [lock(ED, 2, 4), lock(OWNER, 3, 9)], now)?.repo, OWNER);
  assert.equal(lockHolder(group, OWNER, [lock(VIEW, 1, 9)], now), undefined);
});

test('finds every file a record uses', () => {
  const blob = (cid: string) => ({ $type: 'blob', ref: { $link: cid }, mimeType: 'image/png' });
  assert.deepEqual([...blobsIn({ a: [blob('one')], b: { c: blob('two') }, d: blob('one') }).keys()], ['one', 'two']);
});

test('a group keeps its live editing keys when its people change', () => {
  const keys = [newKey(), newKey()];
  const read = groupFrom({ name: 'Crew', members: [], live: { keys } });
  // As GroupSpace.putMember writes it back.
  assert.deepEqual(groupFrom({ ...read, members: [{ did: ED, role: 'editor' }] }).live, { keys });
  assert.equal('live' in group, false);
});

test('a lock held for people editing together doesn\'t make the file one person\'s', () => {
  const lock = (repo: string, live?: string): RepoRecord => ({ repo, rkey: 'a', value: { since: at(1), until: at(9), live } });
  const now = Date.parse(at(5));
  assert.equal(soloEditor(group, OWNER, [lock(ED, 'session')], OWNER, now), undefined);
  assert.equal(soloEditor(group, OWNER, [lock(ED)], OWNER, now), ED);
  assert.equal(soloEditor(group, OWNER, [lock(ED)], ED, now), undefined);
  assert.equal(soloEditor(group, OWNER, [lock(ED)], OWNER, Date.parse(at(9)) + 1), undefined);
  // But someone editing alone still sees that the file is taken.
  assert.equal(lockHolder(group, OWNER, [lock(ED, 'session')], now)?.repo, ED);
});

test('a space for one shared document stays that when its people change', () => {
  const read = groupFrom({ name: 'Plan', members: [], document: '3ldoc' });
  assert.equal(read.document, '3ldoc');
  assert.equal(groupFrom({ ...read, members: [{ did: ED, role: 'editor' }] }).document, '3ldoc');
  assert.equal('document' in group, false);
  assert.equal('document' in groupFrom({ name: 'Odd', members: [], document: '../x' }), false);
});

// Someone's list of groups and shared documents, in memory.
const listOf = (did: string, held: Record<string, Record<string, unknown>> = {}) => {
  const refs = new Map(Object.entries(held));
  const store = {
    did,
    listGroupRefs: async () => [...refs].map(([rkey, value]) => ({ rkey, value })),
    getGroupRef: async (rkey: string) => refs.get(rkey),
    putGroupRef: async (rkey: string, value: Record<string, unknown>) => { refs.set(rkey, value); },
  } as unknown as DocsStore;
  return { refs, store };
};

test('opening something again keeps the folder and tags it is in', async () => {
  const { refs, store } = listOf(ED);
  const place = { owner: OWNER, key: '3lspace', name: 'Plan', document: '3ldoc' };
  const ref = await remember(store, place);
  assert.equal(ref.rkey, '3lspace');
  await fileRef(store, ref.rkey, { folder: '3lfolder', tags: ['3ltag'] });
  const renamed = await remember(store, { ...place, name: 'New plan' });
  assert.deepEqual([refs.size, renamed.name, renamed.folder, renamed.tags, renamed.addedAt], [1, 'New plan', '3lfolder', ['3ltag'], ref.addedAt]);
  assert.deepEqual(groupRefFrom({ rkey: ref.rkey, value: refs.get(ref.rkey)! }), renamed);
});

test('an entry is never taken over by something with the same key', async () => {
  // Yours is under the document's own key, which its public link shows.
  const mine = { owner: ED, key: '3lspace', name: 'Mine', document: '3ldoc', addedAt: at(1) };
  const { refs, store } = listOf(ED, { '3ldoc': mine });
  const theirs = await remember(store, { owner: 'did:plc:other', key: '3ldoc', name: 'Theirs', document: '3ldoc' });
  assert.notEqual(theirs.rkey, '3ldoc');
  assert.deepEqual(refs.get('3ldoc'), mine);
  assert.equal((await listRefs(store)).length, 2);
  assert.equal(await movedTo(store, '3ldoc'), `/app/shared/${ED}/3lspace`);
});

test('only your own entry says where one of your documents went', async () => {
  const { store } = listOf(ED, { '3ldoc': { owner: OWNER, key: '3lspace', name: 'Theirs', document: '3ldoc' }, '3lgroup': { owner: ED, key: '3lgroup', name: 'Crew' } });
  assert.equal(await movedTo(store, '3ldoc'), undefined);
  assert.equal(await movedTo(store, '3lgroup'), undefined);
  assert.equal(await movedTo(store, '3lnone'), undefined);
});
