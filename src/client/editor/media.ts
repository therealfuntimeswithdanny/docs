// Media uploads for the editor. Images and videos upload to the person's PDS as blobs
// and are referenced from records in their private space. Pasted web images
// are fetched straight from their site, which works when it allows it (CORS);
// otherwise the image is left out with a notice.

export type VideoStoryboard = {
  sprite: string;
  /** milliseconds between frames — integer, since ATProto has no float type */
  interval: number;
  width: number;
  height: number;
  displayWidth?: number;
  displayHeight?: number;
  cols: number;
  rows: number;
  frames: number;
};

export type BlobUploader = (file: File) => Promise<unknown>;

export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
// Bluesky's PDS takes blobs up to 100 MB; other PDSes may allow less.
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024;

export const videoDimensions = (url: string) => new Promise<{ width: number; height: number }>((resolve) => {
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.onloadedmetadata = () => resolve({ width: video.videoWidth || 16, height: video.videoHeight || 9 });
  video.onerror = () => resolve({ width: 16, height: 9 });
  video.src = url;
});

export const imageDimensions = (url: string) => new Promise<{ width: number; height: number }>((resolve) => {
  const img = new Image();
  img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
  img.onerror = () => resolve({ width: 1, height: 1 });
  img.src = url;
});

// Copy an image from another site. Browsers can only read cross-origin
// images that the site serves with CORS headers; anything else fails with a
// notice rather than going through a server of ours.
export async function fetchRemoteImage(src: string): Promise<File> {
  let response: Response;
  try {
    response = await fetch(src, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new Error('Could not copy the image: its site does not allow it. Download it and drop it in instead.');
  }
  if (!response.ok) throw new Error(`Could not copy the image (${response.status}).`);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('Could not copy the image: that link is not an image.');
  if (blob.size > IMAGE_MAX_BYTES) throw new Error('That image is larger than 20 MB.');
  return new File([blob], 'pasted-image', { type: blob.type });
}

export type UploadKind = 'image' | 'video';
export type UploadResult = { kind: UploadKind; blob: unknown; width: number; height: number };
type UploadEntry = {
  id: string;
  kind: UploadKind;
  objectUrl?: string;
  status: 'uploading' | 'done' | 'error';
  result?: UploadResult;
  error?: string;
  retry: () => void;
};

// Tracks in-flight uploads by id. Editor nodes carry only the id while a file
// uploads; when it lands the editor swaps the result into the node outside the
// undo history, so undo/redo never strands a half-uploaded block.
export class UploadRegistry {
  private entries = new Map<string, UploadEntry>();
  private listeners = new Set<(entry: UploadEntry) => void>();
  // Local object URLs for blobs uploaded this session, keyed by CID, so the
  // editor never has to download an image it just sent.
  readonly blobUrls = new Map<string, string>();

  constructor(private readonly uploadBlob: BlobUploader) {}

  get(id: string) { return this.entries.get(id); }
  onChange(listener: (entry: UploadEntry) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private emit(entry: UploadEntry) { this.listeners.forEach((listener) => listener(entry)); }

  start(kind: UploadKind, source: File | (() => Promise<File>)): string {
    const id = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const entry: UploadEntry = { id, kind, status: 'uploading', retry: () => {} };
    const run = async () => {
      entry.status = 'uploading';
      entry.error = undefined;
      this.emit(entry);
      try {
        const file = typeof source === 'function' ? await source() : source;
        if (!entry.objectUrl) entry.objectUrl = URL.createObjectURL(file);
        if (kind === 'image') {
          if (!file.type.startsWith('image/')) throw new Error('That file is not an image.');
          if (file.size > IMAGE_MAX_BYTES) throw new Error('Images must be 20 MB or smaller.');
        } else {
          if (!file.type.startsWith('video/')) throw new Error('That file is not a video.');
          if (file.size > VIDEO_MAX_BYTES) throw new Error('Videos must be 100 MB or smaller.');
        }
        const measure = kind === 'image' ? imageDimensions : videoDimensions;
        const [blob, dims] = await Promise.all([this.uploadBlob(file), measure(entry.objectUrl)]);
        const cid = (blob as { ref?: { $link?: unknown } })?.ref?.$link;
        if (typeof cid === 'string') this.blobUrls.set(cid, entry.objectUrl);
        entry.result = { kind, blob, ...dims };
        entry.status = 'done';
      } catch (error) {
        entry.status = 'error';
        entry.error = error instanceof Error ? error.message : String(error);
      }
      this.emit(entry);
    };
    entry.retry = () => { void run(); };
    this.entries.set(id, entry);
    if (source instanceof File) entry.objectUrl = URL.createObjectURL(source);
    void run();
    return id;
  }
}
