import { randomId } from '../../shared/live.ts';

// An image's record (cc.coffeencode.drive.image), its encryption, and working
// out which folder each chosen file goes in. No page involved.
//
// Blobs are uploaded outside the private space, and some hosts give one to
// anyone who has its address. So each image is encrypted here first, with a key
// of its own that's only in its record. That keeps it from everyone but the
// account's host, which stores the record as well.

export type BlobRef = { ref: { $link: string } };
export type ImageRecord = { name: string; mimeType: string; size: number; key: string; parts: BlobRef[]; thumb?: BlobRef };

export const isBlob = (value: unknown): value is BlobRef => typeof (value as BlobRef | undefined)?.ref?.$link === 'string';
export const UNTITLED_IMAGE = 'Untitled image';

export function imageFrom(value: Record<string, unknown>): ImageRecord | undefined {
  const { name, mimeType, size, key, parts, thumb } = value;
  if (typeof key !== 'string' || !Array.isArray(parts) || !parts.length || !parts.every(isBlob)) return undefined;
  return {
    name: typeof name === 'string' && name.trim() ? name.trim() : UNTITLED_IMAGE,
    mimeType: typeof mimeType === 'string' && /^image\/[\w.+-]+$/.test(mimeType) ? mimeType : 'application/octet-stream',
    size: typeof size === 'number' ? size : 0,
    key, parts, ...(isBlob(thumb) ? { thumb } : {}),
  };
}

// --- Encryption ---
export const newImageKey = () => randomId(32);
const NONCE = 12, TAG = 16;
// Large hosts' limits aren't used up: a part is held in memory a few times over.
const MOST_IN_PART = 16 * 1024 * 1024;
export const MAX_PARTS = 100;
export const MAX_IMAGE_BYTES = 100 * 1024 * 1024;
// `added`: the bytes that encrypting adds to each.
export const partSize = (uploadLimit: number, added = NONCE + TAG) => Math.max(1, Math.min(uploadLimit, MOST_IN_PART) - added);

type What = 'image' | 'thumb';
const importKey = (key: string) => crypto.subtle.importKey('raw', Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt']);
// Bound to each part, so parts can't be swapped, dropped or passed off as the other kind.
const about = (what: What, index: number, count: number) => new TextEncoder().encode(`${what} ${index} ${count}`);

export async function sealPart(key: string, what: What, index: number, count: number, bytes: BufferSource): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(NONCE));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: about(what, index, count) }, await importKey(key), bytes);
  const all = new Uint8Array(NONCE + sealed.byteLength);
  all.set(iv);
  all.set(new Uint8Array(sealed), NONCE);
  return all;
}

export async function openPart(key: string, what: What, index: number, count: number, sealed: Uint8Array): Promise<ArrayBuffer> {
  const all = new Uint8Array(sealed);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, NONCE), additionalData: about(what, index, count) }, await importKey(key), all.subarray(NONCE));
}

// --- Choosing files ---
// `path`: the folders a file was in, outermost first.
export type Picked = { file: File; path: string[] };

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
};
// Some systems don't say what a file is (HEIC photos on Windows).
export const imageType = (file: { name: string; type: string }) =>
  (/^image\/[\w.+-]+$/.test(file.type) ? file.type : file.type ? undefined : TYPES[file.name.split('.').pop()!.toLowerCase()]);
// Files a computer keeps in folders for itself aren't worth mentioning.
const isHidden = ({ file, path }: Picked) => [...path, file.name].some((part) => part.startsWith('.')) || /^(thumbs\.db|desktop\.ini)$/i.test(file.name);

export function sortPicked(picked: Picked[]) {
  const seen = picked.filter((one) => !isHidden(one));
  const images = seen.filter(({ file }) => imageType(file));
  return { images, others: seen.length - images.length };
}

// If everything came from one folder, its name, and the files as they are inside it.
export function insideOne(picked: Picked[]): { name: string; picked: Picked[] } | undefined {
  const name = picked[0]?.path[0];
  if (!name || picked.some(({ path }) => path[0] !== name)) return undefined;
  return { name, picked: picked.map(({ file, path }) => ({ file, path: path.slice(1) })) };
}

// What a folder input gives: each file says where it was.
export const pickedFrom = (files: Iterable<File>): Picked[] => [...files].map((file) => ({ file, path: file.webkitRelativePath.split('/').slice(0, -1).filter(Boolean) }));

// What was dropped, looking inside folders. Call it in the drop event itself:
// the browser forgets what was dropped once that ends.
export async function pickedFromDrop(data: DataTransfer): Promise<Picked[]> {
  const entries = [...data.items].flatMap((item) => (item.kind === 'file' ? [item.webkitGetAsEntry() ?? item.getAsFile()] : []));
  const found: Picked[] = [];
  const read = async (entry: FileSystemEntry | File | null, path: string[]): Promise<void> => {
    if (!entry) return;
    if (entry instanceof File) { found.push({ file: entry, path }); return; }
    if (entry.isFile) {
      found.push({ file: await new Promise<File>((resolve, reject) => { (entry as FileSystemFileEntry).file(resolve, reject); }), path });
      return;
    }
    // A folder is read about 100 at a time, until there are none.
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((resolve, reject) => { reader.readEntries(resolve, reject); });
      if (!some.length) break;
      for (const inner of some) await read(inner, [...path, entry.name]);
    }
  };
  for (const entry of entries) await read(entry, []);
  return found;
}

export const formatBytes = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`);
