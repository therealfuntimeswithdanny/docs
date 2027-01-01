import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { imageFrom } from '../images/files.ts';
import { nextTid, readImage, sendImage } from '../images/transfer.ts';
import { type DocsStore, errorMessage, PermissionError, type StoredRecord, type VersionedKind } from '../store.ts';
import { fileName, type Holds, nameFor, privateFileFrom } from './files.ts';
import { type Lock, reopen } from './seal.ts';
import { readPrivateFile, sendPrivateFile } from './transfer.ts';

// Locking what's already in AT Drive, and putting it back. A document,
// spreadsheet or presentation goes into a private file whole: its record, its
// saved versions, and the pictures and videos they use. The original is only
// deleted once the encrypted copy has been read back and is the same.

type Rec = Record<string, unknown>;
type Bytes = Uint8Array<ArrayBuffer>;
export type Existing = { kind: Holds; rkey: string; title: string };

// The field of a version that says whose it is.
const VERSION_OF: Record<VersionedKind, string> = { document: 'document', sheet: 'sheet', deck: 'deck' };
const READ: Record<Holds, (store: DocsStore, rkey: string) => Promise<Rec | undefined>> = {
  document: (store, rkey) => store.getDocument(rkey), sheet: (store, rkey) => store.getSheet(rkey),
  deck: (store, rkey) => store.getDeck(rkey), image: (store, rkey) => store.getImage(rkey),
};
const DELETE: Record<Holds, (store: DocsStore, rkey: string) => Promise<unknown>> = {
  document: (store, rkey) => store.deleteDocument(rkey), sheet: (store, rkey) => store.deleteSheet(rkey),
  deck: (store, rkey) => store.deleteDeck(rkey), image: (store, rkey) => store.deleteImage(rkey),
};
const PUT: Record<VersionedKind, (store: DocsStore, rkey: string, record: Rec) => Promise<unknown>> = {
  document: (store, rkey, record) => store.putDocument(rkey, record), sheet: (store, rkey, record) => store.putSheet(rkey, record),
  deck: (store, rkey, record) => store.putDeck(rkey, record),
};
const PUT_VERSION: Record<VersionedKind, (store: DocsStore, rkey: string, record: Rec) => Promise<unknown>> = {
  document: (store, rkey, record) => store.putVersion(rkey, record), sheet: (store, rkey, record) => store.putSheetVersion(rkey, record),
  deck: (store, rkey, record) => store.putDeckVersion(rkey, record),
};

// Every file that records use, with its type.
export function blobsIn(value: unknown, found = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) for (const one of value) blobsIn(one, found);
  else if (value && typeof value === 'object') {
    const { $type, ref, mimeType } = value as { $type?: unknown; ref?: { $link?: unknown }; mimeType?: unknown };
    if ($type === 'blob' && typeof ref?.$link === 'string') found.set(ref.$link, typeof mimeType === 'string' ? mimeType : 'application/octet-stream');
    else for (const one of Object.values(value)) blobsIn(one, found);
  }
  return found;
}

const json = (value: unknown) => strToU8(JSON.stringify(value));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

// --- Locking ---
// Why one can't be, if it can't: someone else, or a form, still needs it.
async function inUse(store: DocsStore, { kind, rkey }: Existing, record: Rec): Promise<string> {
  if (kind === 'image') return '';
  const shared = await store.getShare(rkey, kind).catch((error) => { if (error instanceof PermissionError) return undefined; throw error; });
  if (shared) return 'It has a public link. Stop sharing it first.';
  if (kind === 'sheet' && typeof record.form === 'string') {
    const form = await store.getOwnForm(record.form);
    if ((form?.sheet as { rkey?: unknown } | undefined)?.rkey === rkey) return 'A form puts its responses in it.';
  }
  return '';
}

async function packed(store: DocsStore, { kind, rkey, title }: Existing, record: Rec, versions: StoredRecord[]): Promise<Bytes> {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { 'record.json': json({ kind, rkey, title, record }) };
  if (kind === 'image') {
    const image = imageFrom(record);
    if (!image) throw new Error('It\'s damaged.');
    files.image = [new Uint8Array(await (await readImage(store, image)).arrayBuffer()), { level: 0 }];
  } else {
    files['versions.json'] = json(versions);
    for (const cid of blobsIn([record, versions]).keys()) {
      const bytes = await store.readBlob(cid).catch((error) => { throw new Error(`A picture or video in it couldn't be read: ${errorMessage(error)}`); });
      files[`blobs/${cid}`] = [new Uint8Array(bytes), { level: 0 }];
    }
  }
  return zipSync(files) as Bytes;
}

// Puts one in a private file, and deletes the original. Gives the private file.
export async function lockExisting(store: DocsStore, item: Existing, lock: Lock, limit: number): Promise<StoredRecord> {
  const { kind, rkey } = item;
  const record = await READ[kind](store, rkey);
  if (!record) throw new Error('It no longer exists.');
  const reason = await inUse(store, item, record);
  if (reason) throw new Error(reason);
  const versionsOf = async () => (kind === 'image' ? [] : store.versionsOf(kind, rkey));
  const versions = await versionsOf();
  const bytes = await packed(store, item, record, versions);
  const { folder, tags, createdAt } = record;
  const sent = await sendPrivateFile(store, new File([bytes], item.title), typeof folder === 'string' ? folder : undefined, limit, lock, {
    holds: kind, ...(Array.isArray(tags) ? { tags } : {}), ...(typeof createdAt === 'string' ? { createdAt } : {}),
  });

  try {
    // As it's stored now, not as it was sent.
    const stored = privateFileFrom(await store.getPrivateFile(sent.rkey) ?? {});
    const own = stored && await reopen(stored, lock);
    const back = own && new Uint8Array(await (await readPrivateFile(store, stored, own)).arrayBuffer());
    if (!back || !same(back, bytes)) throw new Error('The encrypted copy didn\'t come back the same, so nothing was changed.');
    // Typed in another tab since, or saved as a version.
    const [now, then] = [await READ[kind](store, rkey), await versionsOf()];
    if (JSON.stringify([now, then]) !== JSON.stringify([record, versions])) throw new Error('It was changed while it was being encrypted. Close it anywhere else it\'s open, then try again.');
  } catch (error) {
    await store.deletePrivateFile(sent.rkey).catch(() => { /* a spare copy, still locked */ });
    throw error;
  }
  try {
    // Left behind, a version could still be read.
    if (kind !== 'image') await store.removeVersions(kind, versions.map((version) => version.rkey));
    await DELETE[kind](store, rkey);
  } catch (error) {
    throw new LeftBehind(sent, `An encrypted copy was made, but the original couldn't be deleted, so delete it yourself: ${errorMessage(error)}`);
  }
  return sent;
}
export class LeftBehind extends Error {
  readonly sent: StoredRecord;
  constructor(sent: StoredRecord, message: string) { super(message); this.sent = sent; }
}

// --- Putting back ---
const unpack = async (blob: Blob) => {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer())) as Record<string, Bytes>;
  const about = JSON.parse(strFromU8(files['record.json'])) as { kind: Holds; rkey: string; title: string; record: Rec };
  return { files, ...about };
};
// The image itself, from a private file that holds one.
export async function imageIn(blob: Blob): Promise<Blob> {
  return new Blob([(await unpack(blob)).files.image], { type: 'application/octet-stream' });
}

// Makes what a private file holds an ordinary file again, with the name, folder
// and tags the private file has now, and deletes the private one.
export async function putBack(store: DocsStore, { rkey: from, value }: StoredRecord, blob: Blob): Promise<{ kind: Holds; record: StoredRecord }> {
  const { files, kind, rkey, title, record } = await unpack(blob);
  const name = fileName(value);
  const { folder: _folder, tags: _tags, ...rest } = record;
  const place = { ...(value.folder ? { folder: value.folder } : {}), ...(value.tags ? { tags: value.tags } : {}) };
  let back: StoredRecord;
  if (kind === 'image') {
    const sent = await sendImage(store, new File([files.image], name, { type: String(record.mimeType) }), undefined, await store.uploadLimit());
    back = { rkey: sent.rkey, value: await store.patchImage(sent.rkey, { ...place, createdAt: record.createdAt }) };
  } else {
    const versions = JSON.parse(strFromU8(files['versions.json'])) as StoredRecord[];
    for (const [cid, type] of blobsIn([record, versions])) {
      const again = await store.uploadBlob(new File([files[`blobs/${cid}`]], 'file', { type })) as { ref?: { $link?: string } };
      if (again.ref?.$link !== cid) throw new Error('Your account\'s host changed one of its pictures or videos.');
    }
    // Its own key again, unless something has that now.
    const taken = Boolean(await READ[kind](store, rkey));
    const key = taken ? nextTid() : rkey;
    const content: Rec = { ...rest, ...place };
    if (name !== nameFor(title)) {
      content.title = name;
      // A document's title is in its contents too, and its undo history wouldn't match.
      if (kind === 'document') { content.document = { ...(record.document as Rec | undefined), title: name }; delete content.editorHistory; }
    }
    // Last, so that one that's listed is whole.
    for (const version of versions) await PUT_VERSION[kind](store, taken ? nextTid() : version.rkey, { ...version.value, [VERSION_OF[kind]]: key });
    await PUT[kind](store, key, content);
    back = { rkey: key, value: content };
  }
  await store.deletePrivateFile(from);
  return { kind, record: back };
}
