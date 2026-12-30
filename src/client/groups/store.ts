import type { OAuthSession } from '@atproto/oauth-client-browser';
import { forEveryone } from '../forms/place.ts';
import { BRAND_KIT_COLLECTION, DECK_COLLECTION, DECK_VERSION_COLLECTION, DOCUMENT_COLLECTION, DocsStore, DICTIONARY_COLLECTION, FORM_COLLECTION, FORM_VERSION_COLLECTION, SHEET_COLLECTION, SHEET_VERSION_COLLECTION, VERSION_COLLECTION, type ListPage, SETTINGS_COLLECTION, type ShareKind, type StoredRecord } from '../store.ts';
import { blobsIn, TOMBSTONE_COLLECTION, writtenAt } from '../../shared/groups.ts';
import { TEMPLATE_KINDS } from '../../shared/templates.ts';
import type { GroupSpace } from './spaces.ts';

// A group's files through the same store the editors use for your own: records
// come from and go to the group's space instead of your private one. Your
// settings and spelling dictionary stay yours. Nothing in a group has a public
// link, folders or tags.

type AnyRecord = Record<string, unknown> & { $type: string };
const PERSONAL = new Set([SETTINGS_COLLECTION, DICTIONARY_COLLECTION]);
const FILES = new Set([DOCUMENT_COLLECTION, SHEET_COLLECTION, FORM_COLLECTION, DECK_COLLECTION]);
// What a group holds one newest copy of, so when it was written matters.
const SHELVED = new Set([BRAND_KIT_COLLECTION, ...Object.values(TEMPLATE_KINDS).map((kind) => kind.collection)]);
const CONTENT = [...FILES, ...SHELVED, VERSION_COLLECTION, SHEET_VERSION_COLLECTION, DECK_VERSION_COLLECTION, FORM_VERSION_COLLECTION];
// Someone else's copy would be lost by saving.
export class ChangedError extends Error {}
const CHANGED = 'Someone else changed this while you were away, so your latest changes weren\'t saved. Copy them, then reload.';

export class GroupStore extends DocsStore {
  // Blobs known to be in your own account.
  private mine = new Set<string>();
  // The file open in an editor here, and `check`, which throws once it's no
  // longer yours to save.
  // `before` runs just before it's written, with the time it will have, and can
  // stop it; `after` once it's stored.
  editing: { collection: string; rkey: string; check: () => Promise<void>; before?: (at: number) => Promise<void>; after?: (at: number) => void } | undefined;
  // Called after each save of the file being edited.
  saved: (() => void) | undefined;
  // The copy the editor's changes are made on: null for a new file.
  private opened: { at: number; stamp: string } | null | undefined;
  // The times of other copies whose changes are in the editor too: saved by
  // someone editing with you (live/session.ts fills it).
  shared: ReadonlySet<number> = new Set();

  constructor(session: OAuthSession, readonly group: GroupSpace) { super(session); }

  private isEditing(collection: string, rkey: string) { return this.editing?.collection === collection && this.editing.rkey === rkey; }
  private remember(value: Record<string, unknown>) {
    this.opened = { at: writtenAt(value), stamp: String(value.updatedAt ?? '') };
  }
  // When the copy being edited was saved, for the editor's unsaved backup.
  base() { return this.opened?.stamp; }

  protected override async list(collection: string, cursor?: string, limit?: number): Promise<ListPage> {
    if (PERSONAL.has(collection)) return super.list(collection, cursor, limit);
    return { records: await this.listAll(collection) };
  }
  protected override async listAll(collection: string): Promise<StoredRecord[]> {
    if (PERSONAL.has(collection)) return super.listAll(collection);
    return (await this.group.records(collection)).map(({ rkey, value }) => ({ rkey, value })).sort((a, b) => (a.rkey < b.rkey ? 1 : -1));
  }
  protected override async get(collection: string, rkey: string) {
    if (PERSONAL.has(collection)) return super.get(collection, rkey);
    const { current } = await this.group.record(collection, rkey);
    if (this.isEditing(collection, rkey) && this.opened === undefined) {
      if (current) this.remember(current.value);
      else this.opened = null;
    }
    return current && collection === FORM_COLLECTION ? forEveryone(current.value) : current?.value;
  }
  protected override async put(record: AnyRecord, rkey: string) {
    const collection = record.$type;
    if (PERSONAL.has(collection)) return super.put(record, rkey);
    await this.editing?.check();
    // Whatever a page hands over, what's only its maker's never gets here.
    let written: Record<string, unknown> = collection === FORM_COLLECTION ? forEveryone(record) : record;
    if (FILES.has(collection) || SHELVED.has(collection)) {
      const { current, deletedAt } = await this.group.record(collection, rkey);
      // Someone else's copy, other than the one being edited, would be lost.
      if (this.isEditing(collection, rkey)) {
        // By when it was saved, not whose copy it is: when someone leaves, the
        // creator's account takes over their copies as they are.
        const seen = this.opened;
        const latest = Math.max(seen?.at ?? 0, ...this.shared);
        // Edited with others, only copies whose changes everyone has count: this
        // account's own could be from editing alone, after the session began.
        const together = Boolean(this.editing!.before);
        const changed = current
          ? (together || (current.repo !== this.did && seen?.at !== writtenAt(current.value))) && !this.shared.has(writtenAt(current.value))
          : latest > 0 && deletedAt >= latest;
        if (changed) throw new ChangedError(CHANGED);
      }
      // The newest copy wins, by clocks that may not agree: never go backwards.
      const asked = FILES.has(collection) ? Date.parse(String(record.updatedAt)) || Date.now() : Date.now();
      const at = Math.max(asked, current ? writtenAt(current.value) + 1 : 0, deletedAt + 1, ...(this.isEditing(collection, rkey) ? [...this.shared].map((t) => t + 1) : []));
      written = { ...written, updatedAt: new Date(at).toISOString() };
    }
    await this.keepFiles(written);
    if (this.isEditing(collection, rkey)) await this.editing!.before?.(writtenAt(written));
    await this.group.put(collection, rkey, written);
    if (this.isEditing(collection, rkey)) { this.remember(written); this.editing!.after?.(writtenAt(written)); this.saved?.(); }
  }
  protected override async remove(collection: string, rkey: string) {
    if (PERSONAL.has(collection)) return super.remove(collection, rkey);
    await this.group.delete(collection, rkey);
  }

  // Before someone stops being an editor, the creator keeps a copy of whatever
  // is newest on their account, as it would stop counting.
  async adopt(did: string) {
    for (const collection of CONTENT) {
      for (const { repo, rkey, value } of await this.group.records(collection)) {
        if (repo !== did) continue;
        await this.keepFiles(value);
        // The creator may have saved a newer one meanwhile, in another page.
        const own = await this.group.getFrom(this.did, collection, rkey);
        if (!own || writtenAt(own) < writtenAt(value)) await this.group.put(collection, rkey, value);
      }
    }
    // Their deletions too, or older copies would come back.
    const tombstones = await this.group.readAll(TOMBSTONE_COLLECTION);
    for (const { repo, rkey, value } of tombstones) {
      const mine = tombstones.find((t) => t.repo === this.did && t.rkey === rkey);
      if (repo === did && !(mine && String(mine.value.deletedAt) >= String(value.deletedAt))) await this.group.put(TOMBSTONE_COLLECTION, rkey, value);
    }
  }

  // A record can only be saved with files your account holds, so ones someone
  // else added are copied across first. The same bytes keep the same address.
  async keepFiles(record: Record<string, unknown>) {
    for (const [cid, mimeType] of blobsIn(record)) {
      if (this.mine.has(cid)) continue;
      const found = await this.group.blob(cid);
      if (found && found.repo !== this.did) await this.uploadBlob(new File([found.bytes as BlobPart], 'file', { type: mimeType || found.type }));
      if (found) this.mine.add(cid);
    }
  }
  // Files this account is known to have, for a record that came from its own space.
  own(record: Record<string, unknown>) { for (const cid of blobsIn(record).keys()) this.mine.add(cid); }
  override async uploadBlob(file: File): Promise<unknown> {
    const blob = await super.uploadBlob(file);
    for (const cid of blobsIn(blob).keys()) this.mine.add(cid);
    return blob;
  }

  override blobUrl(cid: string): Promise<string | undefined> {
    let pending = this.blobUrls.get(cid);
    if (!pending) {
      pending = this.group.blob(cid)
        .then((found) => found && URL.createObjectURL(new Blob([found.bytes as BlobPart], { type: found.type })))
        .catch(() => undefined);
      this.blobUrls.set(cid, pending);
      // Not there yet, perhaps: someone may be adding it right now.
      void pending.then((url) => { if (!url) this.blobUrls.delete(cid); });
    }
    return pending;
  }
  override isPublicBlob(): Promise<boolean> { return Promise.resolve(false); }
  override imageUrl(cid: string) { return this.blobUrl(cid); }

  // The link and the answers of a form are its maker's, on their own account
  // (forms/shared.ts): nothing that has the group's store may reach for them.
  override formSpaces(): never { throw new Error('A form\'s answers aren\'t in the group.'); }
  override deleteForm(rkey: string) { return this.removeOwnForm(rkey); }

  override getShare(): Promise<Record<string, unknown> | undefined> { return Promise.resolve(undefined); }
  override listShares(_kind: ShareKind) { return Promise.resolve(new Map<string, Record<string, unknown>>()); }
  override putShare(): Promise<void> { return Promise.reject(new Error('Group files can\'t be shared with a public link.')); }
  override deleteShare() { return Promise.resolve(); }
}
