import { createTid, type DocsStore } from '../store.ts';
import { type ImageRecord, imageType, MAX_IMAGE_BYTES, MAX_PARTS, newImageKey, openPart, partSize, sealPart } from './files.ts';

// Sending images to the account and reading them back.

// An image up to this size is its own small picture.
const SMALL = 200 * 1024;
const THUMB_SIDE = 480;

// A small JPEG, or undefined if this browser can't draw the image (HEIC photos
// outside Safari, say).
async function smallPicture(file: Blob): Promise<Blob | undefined> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, THUMB_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    if (!Number.isFinite(scale)) return undefined;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d')!;
    // A JPEG has no see-through parts, which would come out black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => { canvas.toBlob((blob) => resolve(blob ?? undefined), 'image/jpeg', 0.82); });
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

let lastTime = 0;
// Several are sent at once, and each needs a key of its own.
export const nextTid = () => { lastTime = Math.max(Date.now(), lastTime + 1); return createTid(lastTime); };

export async function sendImage(store: DocsStore, file: File, folder: string | undefined, limit: number): Promise<{ rkey: string; value: Record<string, unknown> }> {
  if (!file.size) throw new Error('It\'s empty.');
  const step = partSize(limit);
  const count = Math.ceil(file.size / step);
  if (file.size > MAX_IMAGE_BYTES || count > MAX_PARTS) throw new Error('It\'s larger than 100 MB, or than your account\'s host takes.');
  const mimeType = imageType(file) ?? 'application/octet-stream';
  const key = newImageKey();
  // Not image/*: what's sent is no longer a picture of any kind.
  const send = (sealed: Uint8Array<ArrayBuffer>) => store.uploadBlob(new File([sealed], 'file', { type: 'application/octet-stream' }));
  const small = file.size > SMALL ? await smallPicture(new Blob([file], { type: mimeType })) : undefined;
  const parts: unknown[] = [];
  for (let i = 0; i < count; i += 1) {
    parts.push(await send(await sealPart(key, 'image', i, count, await file.slice(i * step, (i + 1) * step).arrayBuffer())));
  }
  const thumb = small && await send(await sealPart(key, 'thumb', 0, 1, await small.arrayBuffer()));
  const now = new Date().toISOString();
  const rkey = nextTid();
  const value = {
    createdAt: now, updatedAt: now, name: file.name.slice(0, 255), mimeType, size: file.size, key, parts,
    ...(thumb ? { thumb } : {}), ...(folder ? { folder } : {}),
  };
  await store.putImage(rkey, value);
  return { rkey, value };
}

export async function readImage(store: DocsStore, image: ImageRecord): Promise<Blob> {
  const parts: ArrayBuffer[] = [];
  for (const [index, { ref }] of image.parts.entries()) parts.push(await openPart(image.key, 'image', index, image.parts.length, await store.readBlob(ref.$link)));
  return new Blob(parts, { type: image.mimeType });
}

// The small picture for lists, or undefined if there's none.
export async function readThumb(store: DocsStore, image: ImageRecord): Promise<Blob | undefined> {
  if (image.thumb) return new Blob([await openPart(image.key, 'thumb', 0, 1, await store.readBlob(image.thumb.ref.$link))], { type: 'image/jpeg' });
  return image.size <= SMALL ? readImage(store, image) : undefined;
}

// An address to show an image by. An SVG can hold a script, which would run as
// this site if its blob: address were opened in a tab of its own; browsers don't
// open data: addresses that way.
export async function showAddress(blob: Blob): Promise<string> {
  if (blob.type !== 'image/svg+xml') return URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function saveImage(store: DocsStore, image: ImageRecord) {
  const blob = await readImage(store, image);
  saveBlob(blob.type === 'image/svg+xml' ? new Blob([blob], { type: 'application/octet-stream' }) : blob, image.name);
}

export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

// The small pictures in the lists: each read when it comes near the screen, a
// few at a time, and kept while the page is open.
export function createImageThumbs(store: DocsStore) {
  const kept = new Map<string, Promise<string | undefined>>();
  const waiting = new Map<Element, () => void>();
  const queue: Array<() => Promise<void>> = [];
  let running = 0;
  const run = () => {
    while (running < 4 && queue.length) {
      running += 1;
      void queue.shift()!().finally(() => { running -= 1; run(); });
    }
  };
  const load = (rkey: string, image: ImageRecord) => {
    let address = kept.get(rkey);
    if (!address) {
      address = new Promise((resolve) => {
        queue.push(async () => {
          try {
            const blob = await readThumb(store, image);
            resolve(blob && await showAddress(blob));
          } catch { kept.delete(rkey); resolve(undefined); }
        });
      });
      kept.set(rkey, address);
      run();
    }
    return address;
  };
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      waiting.get(target)?.();
      waiting.delete(target);
    }
  }, { rootMargin: '300px' });
  return {
    reset() { watcher.disconnect(); waiting.clear(); },
    for(rkey: string, image: ImageRecord | undefined): HTMLElement {
      const place = document.createElement('span');
      place.className = 'image-thumb';
      place.setAttribute('aria-hidden', 'true');
      place.innerHTML = '<i class="fa-solid fa-image"></i>';
      if (!image) return place;
      waiting.set(place, () => void load(rkey, image).then((address) => {
        if (!address) return;
        const picture = new Image();
        picture.alt = '';
        picture.onload = () => place.replaceChildren(picture);
        picture.src = address;
      }));
      watcher.observe(place);
      return place;
    },
  };
}
