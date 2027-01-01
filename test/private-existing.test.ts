import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { lockFrom } from '../src/client/privateFiles/seal.ts';
import type { DocsStore } from '../src/client/store.ts';

// It uses store.ts, which Node can't read as it is.
const { outputFiles: [built] } = await build({ entryPoints: [fileURLToPath(new URL('../src/client/privateFiles/existing.ts', import.meta.url))], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error' });
const { LeftBehind, lockExisting } = await import(`data:text/javascript;base64,${Buffer.from(built.contents).toString('base64')}`) as typeof import('../src/client/privateFiles/existing.ts');

// Only as much of an account as encrypting a document asks for.
const account = () => {
  const kept: { document?: Record<string, unknown>; copies: Map<string, Record<string, unknown>> } = { document: { title: 'Diary', updatedAt: '1' }, copies: new Map() };
  const blobs = new Map<string, Uint8Array>();
  let reads = 0;
  const store = {
    getDocument: async () => { reads += 1; return kept.document && structuredClone(kept.document); },
    getShare: async () => undefined,
    versionsOf: async () => [],
    removeVersions: async () => {},
    deleteDocument: async () => { delete kept.document; },
    uploadBlob: async (file: File) => { const $link = `b${blobs.size}`; blobs.set($link, new Uint8Array(await file.arrayBuffer())); return { $type: 'blob', ref: { $link } }; },
    readBlob: async (cid: string) => blobs.get(cid)!,
    putPrivateFile: async (rkey: string, value: Record<string, unknown>) => { kept.copies.set(rkey, value); },
    getPrivateFile: async (rkey: string) => kept.copies.get(rkey),
    deletePrivateFile: async (rkey: string) => { kept.copies.delete(rkey); },
  };
  return { kept, store, reads: () => reads };
};
const item = { kind: 'document', rkey: 'a', title: 'Diary' } as const;
const lock = await lockFrom('password', 'aes-256-gcm', 15);
const run = (store: object) => lockExisting(store as DocsStore, item, lock, 1000);

test('the original goes once its encrypted copy is good', async () => {
  const { kept, store } = account();
  await run(store);
  assert.ok(!kept.document && kept.copies.size === 1);
});

test('the original stays if the copy comes back damaged', async () => {
  const { kept, store } = account();
  const read = store.readBlob;
  store.readBlob = async (cid) => { const bytes = (await read(cid)).slice(); bytes[20] ^= 1; return bytes; };
  await assert.rejects(run(store));
  assert.ok(kept.document && !kept.copies.size);
});

test('the original stays if it was changed meanwhile', async () => {
  const { kept, store, reads } = account();
  const get = store.getDocument;
  store.getDocument = async () => { if (reads() === 1) kept.document = { title: 'Diary', updatedAt: '2' }; return get(); };
  await assert.rejects(run(store), /changed while/);
  assert.ok(kept.document && !kept.copies.size);
});

test('the copy stays if the original can\'t be deleted', async () => {
  const { kept, store } = account();
  store.deleteDocument = async () => { throw new Error('offline'); };
  await assert.rejects(run(store), LeftBehind);
  assert.ok(kept.document && kept.copies.size === 1);
});
