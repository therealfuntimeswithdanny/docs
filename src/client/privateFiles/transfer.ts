import { MAX_IMAGE_BYTES, MAX_PARTS, partSize } from '../images/files.ts';
import { nextTid } from '../images/transfer.ts';
import type { DocsStore } from '../store.ts';
import { addedBy, nameFor, type PrivateFile } from './files.ts';
import { type Lock, newFileKey, openPart, sealPart } from './seal.ts';

// Sending private files to the account and reading them back.

export async function sendPrivateFile(store: DocsStore, file: File, folder: string | undefined, limit: number, lock: Lock, more: Record<string, unknown> = {}): Promise<{ rkey: string; value: Record<string, unknown> }> {
  if (!file.size) throw new Error('It\'s empty.');
  const step = partSize(limit, addedBy(lock.method));
  const count = Math.ceil(file.size / step);
  if (file.size > MAX_IMAGE_BYTES || count > MAX_PARTS) throw new Error('It\'s larger than 100 MB, or than your account\'s host takes.');
  const { own, fields } = await newFileKey(lock);
  const parts: unknown[] = [];
  for (let i = 0; i < count; i += 1) {
    const sealed = await sealPart(lock.method, own, i, count, new Uint8Array(await file.slice(i * step, (i + 1) * step).arrayBuffer()));
    parts.push(await store.uploadBlob(new File([sealed], 'file', { type: 'application/octet-stream' })));
  }
  const now = new Date().toISOString();
  const rkey = nextTid();
  const value = { createdAt: now, updatedAt: now, name: nameFor(file.name), size: file.size, ...fields, parts, ...(folder ? { folder } : {}), ...more };
  await store.putPrivateFile(rkey, value);
  return { rkey, value };
}

// Never given its real type: a web page opened from here would run as this site.
export async function readPrivateFile(store: DocsStore, file: PrivateFile, own: Uint8Array<ArrayBuffer>): Promise<Blob> {
  const parts: Array<Uint8Array<ArrayBuffer>> = [];
  for (const [index, { ref }] of file.parts.entries()) {
    const sealed = new Uint8Array(await store.readBlob(ref.$link));
    parts.push(await openPart(file.method, own, index, file.parts.length, sealed).catch(() => { throw new Error('The file is damaged.'); }));
  }
  return new Blob(parts, { type: 'application/octet-stream' });
}
