import { errorMessage, type DocsStore } from '../store.ts';
import { blobCid } from './blobRef.ts';

// The pictures of looks and brand kits, for their owner. One picked in this
// visit is shown from the file: the PDS doesn't give it back until something
// saved uses it, and the store remembers an address it couldn't get.
export type Pictures = {
  url: (blob: unknown) => Promise<string | undefined>;
  // The blob ref, or undefined after saying why not.
  upload: (file: File, say: (text: string) => void) => Promise<unknown>;
};

// Shared by everything that uses one store, so a picture uploaded in one place
// shows in the others.
const all = new WeakMap<DocsStore, Pictures>();

export function picturesOf(store: DocsStore): Pictures {
  const known = all.get(store);
  if (known) return known;
  const local = new Map<string, string>();
  const pictures: Pictures = {
    url: async (blob) => {
      const cid = blobCid(blob);
      return cid ? local.get(cid) ?? store.blobUrl(cid) : undefined;
    },
    upload: async (file, say) => {
      if (!file.type.startsWith('image/')) { say('Choose an image file.'); return undefined; }
      say('Uploading image…');
      try {
        const blob = await store.uploadBlob(file);
        const cid = blobCid(blob);
        if (cid) local.set(cid, URL.createObjectURL(file));
        return blob;
      } catch (error) {
        say(`Image not uploaded: ${errorMessage(error)}`);
        return undefined;
      }
    },
  };
  all.set(store, pictures);
  return pictures;
}
