import { publicBlobUrl } from '../shared/share.ts';
import type { DocsStore } from './store.ts';

// Walks a record and swaps every blob for whatever `replace` returns.
export async function mapBlobs(value: unknown, replace: (blob: Record<string, unknown>) => Promise<unknown>): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map((item) => mapBlobs(item, replace)));
  if (!value || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  if (object.$type === 'blob') return replace(object);
  const entries = await Promise.all(Object.entries(object).map(async ([key, item]) => [key, await mapBlobs(item, replace)] as const));
  return Object.fromEntries(entries);
}

// A public document body with its images and videos copied from the author's
// PDS to yours, so it keeps working if theirs goes away. A file that can't be
// copied is an error, rather than a picture that breaks later.
export async function copyBlobsFrom(document: Record<string, unknown>, from: { pds: string; did: string }, store: DocsStore): Promise<Record<string, unknown>> {
  if (from.did === store.did) return document;
  const copies = new Map<string, Promise<unknown>>();
  const copy = async (cid: string, mimeType: unknown) => {
    const response = await fetch(publicBlobUrl(from.pds, from.did, cid)).catch(() => undefined);
    if (!response?.ok) throw new Error('One of its images or videos couldn\'t be copied from its author\'s account. Try again in a moment.');
    const type = typeof mimeType === 'string' ? mimeType : response.headers.get('Content-Type') || 'application/octet-stream';
    return store.uploadBlob(new File([await response.blob()], 'file', { type }));
  };
  return await mapBlobs(document, async (blob) => {
    const cid = (blob.ref as { $link?: unknown } | undefined)?.$link;
    if (typeof cid !== 'string') return blob;
    const pending = copies.get(cid) ?? copy(cid, blob.mimeType);
    copies.set(cid, pending);
    return pending;
  }) as Record<string, unknown>;
}
