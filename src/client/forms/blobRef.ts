// Blob refs, as stored in records.

// The CID of a blob ref, as stored in a record.
export function blobCid(blob: unknown): string | undefined {
  if (!blob || typeof blob !== 'object') return undefined;
  const ref = (blob as { ref?: unknown }).ref;
  if (typeof ref === 'string') return ref;
  if (ref && typeof ref === 'object') {
    const link = (ref as { $link?: unknown }).$link;
    if (typeof link === 'string') return link;
    const text = String(ref);
    if (text && text !== '[object Object]') return text;
  }
  return undefined;
}
// Every blob ref in a value, by its CID.
export function blobsOf(value: unknown, found = new Map<string, unknown>()): Map<string, unknown> {
  if (!value || typeof value !== 'object') return found;
  const cid = (value as { $type?: unknown }).$type === 'blob' ? blobCid(value) : undefined;
  if (cid) found.set(cid, value); else for (const part of Object.values(value)) blobsOf(part, found);
  return found;
}
export const blobMime = (blob: unknown) => (blob && typeof blob === 'object' && typeof (blob as { mimeType?: unknown }).mimeType === 'string' ? (blob as { mimeType: string }).mimeType : '');
export const blobSize = (blob: unknown) => (blob && typeof blob === 'object' && typeof (blob as { size?: unknown }).size === 'number' ? (blob as { size: number }).size : 0);
