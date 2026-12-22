import type { DocsStore } from '../store.ts';
import { TEMPLATE_KINDS, type TemplateKind } from '../../shared/templates.ts';

// Deleting a template can be undone for a few seconds. The record isn't
// deleted and then put back, because a PDS may already have dropped its images
// by then. It stays until the time is up, and this browser remembers that it's
// on its way out: the Templates row hides it, and the template page and the
// editors leave the rest to that row. If the page is closed first, the row
// finishes the job the next time it's shown.
//
// A public copy is different: it's deleted at once, so a link never works for
// longer than its owner wanted. Undo publishes that same record again.

type Rec = Record<string, unknown>;
export type PendingDelete = {
  kind: TemplateKind;
  rkey: string;
  title: string;
  // The template's updatedAt when it was deleted.
  stamp: string;
  // The public copy that was deleted with it.
  published?: Rec;
  // Its time was up, and it's being deleted: too late to undo.
  started?: boolean;
};

const storageKey = (did: string) => `docs:template-deletes:${did}`;
const read = (did: string): PendingDelete[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(storageKey(did)) || '[]');
    return Array.isArray(list) ? list.filter((one) => one && typeof one.rkey === 'string' && one.kind in TEMPLATE_KINDS) : [];
  } catch { return []; }
};
const write = (did: string, list: PendingDelete[]) => {
  if (list.length) localStorage.setItem(storageKey(did), JSON.stringify(list));
  else localStorage.removeItem(storageKey(did));
};
const isSame = (one: PendingDelete, other: Pick<PendingDelete, 'kind' | 'rkey'>) => one.kind === other.kind && one.rkey === other.rkey;

export const stampOf = (record: Rec | undefined) => String(record?.updatedAt ?? record?.createdAt ?? '');

export const pendingDeletes = (did: string, kind: TemplateKind) => read(did).filter((one) => one.kind === kind);

// False if this browser can't remember it, so it has to be deleted right away.
export function addPendingDelete(did: string, entry: PendingDelete): boolean {
  try {
    write(did, [...read(did).filter((one) => !isSame(one, entry)), entry]);
    return read(did).some((one) => isSame(one, entry));
  } catch { return false; }
}
export function dropPendingDelete(did: string, entry: Pick<PendingDelete, 'kind' | 'rkey'>) {
  try { write(did, read(did).filter((one) => !isSame(one, entry))); } catch { /* best effort */ }
}

// Deletes it for good, unless it was changed since, so someone is still using
// it. "settled" means another tab already undid or finished this.
export async function finishDelete(store: DocsStore, entry: PendingDelete, forget: () => void): Promise<'deleted' | 'changed' | 'settled'> {
  if (!read(store.did).some((one) => isSame(one, entry))) return 'settled';
  try {
    const record = await store.getTemplate(entry.kind, entry.rkey);
    if (record && stampOf(record) !== entry.stamp) return 'changed';
    // If this is cut short, the rest is done without offering to undo it: some
    // of its versions may be gone.
    addPendingDelete(store.did, { ...entry, started: true });
    // Already done, unless the page closed just as it was being deleted.
    if (entry.published) await store.deleteShare(entry.rkey, TEMPLATE_KINDS[entry.kind].share);
    await store.deleteTemplate(entry.kind, entry.rkey);
    forget();
    return 'deleted';
  } finally {
    dropPendingDelete(store.did, entry);
  }
}

// Brings it back, unless it's too late (another tab has begun to delete it).
// `problem` is why its public copy couldn't be brought back.
export async function undoDelete(store: DocsStore, entry: PendingDelete): Promise<{ restored: boolean; problem?: unknown }> {
  if (!read(store.did).some((one) => isSame(one, entry) && !one.started)) return { restored: false };
  dropPendingDelete(store.did, entry);
  if (!entry.published) return { restored: true };
  try {
    await store.putShare(entry.rkey, entry.published, TEMPLATE_KINDS[entry.kind].share);
    return { restored: true };
  } catch (problem) { return { restored: true, problem }; }
}
