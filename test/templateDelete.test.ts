import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { copyVersions, versionsToCopy } from '../src/client/editor/copyVersions.ts';
import type { DocsStore } from '../src/client/store.ts';
import { createTid } from '../src/client/tid.ts';
import { addPendingDelete, finishDelete, pendingDeletes, undoDelete, type PendingDelete } from '../src/client/templates/pendingDelete.ts';

const ME = 'did:plc:me';
let saved: Map<string, string>;
let full = false;
beforeEach(() => {
  saved = new Map();
  full = false;
  globalThis.localStorage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { if (full) throw new Error('full'); saved.set(key, value); },
    removeItem: (key: string) => { saved.delete(key); },
  } as unknown as Storage;
});

const entry: PendingDelete = { kind: 'document', rkey: '3la', title: 'Letter', stamp: 'monday' };
const fake = (record: Record<string, unknown> | undefined, fail = false) => {
  const calls: string[] = [];
  const store = {
    did: ME,
    getTemplate: async () => record,
    deleteTemplate: async () => { if (fail) throw new Error('offline'); calls.push('delete'); },
    deleteShare: async () => { calls.push('unshare'); },
    putShare: async (_rkey: string, value: unknown) => { calls.push(`share ${JSON.stringify(value)}`); },
  } as unknown as DocsStore;
  return { store, calls };
};

test('a deleted template waits, then goes', async () => {
  const { store, calls } = fake({ updatedAt: 'monday' });
  assert.ok(addPendingDelete(ME, entry));
  assert.deepEqual(pendingDeletes(ME, 'document'), [entry]);
  assert.deepEqual(pendingDeletes(ME, 'sheet'), []);
  assert.deepEqual(calls, []);
  assert.equal(await finishDelete(store, entry, () => calls.push('forget')), 'deleted');
  assert.deepEqual(calls, ['delete', 'forget']);
  assert.deepEqual(pendingDeletes(ME, 'document'), []);
});

test('undone, finished in another tab or changed since: not deleted', async () => {
  const { store, calls } = fake({ updatedAt: 'tuesday' });
  assert.equal(await finishDelete(store, entry, () => {}), 'settled');
  addPendingDelete(ME, entry);
  assert.deepEqual(await undoDelete(store, entry), { restored: true });
  assert.equal(await finishDelete(store, entry, () => {}), 'settled');
  addPendingDelete(ME, entry);
  assert.equal(await finishDelete(store, entry, () => {}), 'changed');
  assert.deepEqual(calls, []);
  assert.deepEqual(pendingDeletes(ME, 'document'), []);
});

test('undo publishes the same public record again', async () => {
  const { store, calls } = fake({ updatedAt: 'monday' });
  const both = { ...entry, published: { title: 'As it was' } };
  addPendingDelete(ME, both);
  await undoDelete(store, both);
  assert.deepEqual(calls, ['share {"title":"As it was"}']);
});

test('it is too late to undo once deleting has begun, or another tab has done it', async () => {
  const both = { ...entry, published: { title: 'Public' } };
  const { store, calls } = fake({ updatedAt: 'monday' });
  assert.deepEqual(await undoDelete(store, both), { restored: false });
  let during: PendingDelete[] = [];
  store.deleteTemplate = async () => { during = pendingDeletes(ME, 'document'); assert.deepEqual(await undoDelete(store, both), { restored: false }); };
  addPendingDelete(ME, both);
  assert.equal(await finishDelete(store, both, () => {}), 'deleted');
  assert.equal(during[0].started, true);
  assert.deepEqual(calls, ['unshare'], 'the public copy never comes back');
});

test('a delete that was cut short is finished', async () => {
  const { store, calls } = fake({ updatedAt: 'monday' });
  addPendingDelete(ME, { ...entry, started: true });
  assert.equal(await finishDelete(store, pendingDeletes(ME, 'document')[0], () => {}), 'deleted');
  assert.deepEqual(calls, ['delete']);
});

test('a delete that fails is given up, and a full browser says so', async () => {
  const { store } = fake({ updatedAt: 'monday' }, true);
  addPendingDelete(ME, entry);
  await assert.rejects(finishDelete(store, entry, () => {}), /offline/);
  assert.deepEqual(pendingDeletes(ME, 'document'), []);
  full = true;
  assert.equal(addPendingDelete(ME, entry), false);
});

const version = (minute: number, document = 'doc', extra = {}) => ({
  rkey: `v${minute}`, value: { document, kind: 'auto', createdAt: new Date(minute * 60_000).toISOString(), title: 'T', content: { minute }, ...extra },
});

test('named versions and the latest others are copied, oldest first', () => {
  const all = [version(5), version(1, 'doc', { kind: 'manual', name: 'First draft' }), version(3), version(4, 'other'), version(2)];
  assert.deepEqual(versionsToCopy(all, 'doc', 2).map(({ rkey }) => rkey), ['v1', 'v3', 'v5']);
});

test('copies belong to the template and keep their dates and names', async () => {
  const puts: Array<[string, Record<string, unknown>]> = [];
  const store = { listAllVersions: async () => Array.from({ length: 40 }, (_, i) => version(i + 1)), putVersion: async (rkey: string, value: Record<string, unknown>) => { puts.push([rkey, value]); } };
  assert.deepEqual(await copyVersions(store, 'doc', 'tpl', () => {}), { copied: 40, total: 40 });
  assert.equal(new Set(puts.map(([rkey]) => rkey)).size, 40);
  const byKey = puts.sort(([a], [b]) => (a < b ? -1 : 1)).map(([, value]) => value.createdAt);
  assert.deepEqual(byKey, [...byKey].sort());
  assert.ok(puts.every(([, value]) => value.document === 'tpl' && value.kind === 'auto'));
});

test('a copy that stops part way says how far it got', async () => {
  let calls = 0;
  const store = { listAllVersions: async () => [version(1), version(2), version(3), version(4), version(5)], putVersion: async () => { calls += 1; if (calls === 3) throw new Error('offline'); } };
  const { copied, total } = await copyVersions(store, 'doc', 'tpl', () => {});
  assert.equal(total, 5);
  assert.ok(copied < 5);
});

test('keys made for different times are in order', () => {
  assert.ok(createTid(1_700_000_000_000) < createTid(1_700_000_000_001));
});
