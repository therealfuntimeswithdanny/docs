import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blobsIn, groupFrom, lockHolder, mergeRecords, type RepoRecord, roleOf, soloEditor } from '../src/shared/groups.ts';
import { newKey } from '../src/shared/live.ts';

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
