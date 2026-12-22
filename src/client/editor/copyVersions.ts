import type { DocsStore, StoredRecord } from '../store.ts';
import { createTid } from '../tid.ts';

// Copies a document's saved versions to a template made from it, for "Copy
// version history too". They're ordinary cc.coffeencode.docs.version records
// that belong to the template, so they stay in the private space and are never
// part of a published one.

export const COPIED_AUTOSAVES = 50;

// Every version the person named, and the latest of the others, oldest first.
// There's one a minute, so a long document can have hundreds.
export function versionsToCopy(versions: StoredRecord[], document: string, limit = COPIED_AUTOSAVES): StoredRecord[] {
  const own = versions
    .filter(({ value }) => value.document === document && value.content && typeof value.content === 'object')
    .sort((a, b) => String(a.value.createdAt).localeCompare(String(b.value.createdAt)));
  const recent = new Set(own.filter(({ value }) => value.kind !== 'manual').slice(-limit));
  return own.filter((version) => version.value.kind === 'manual' || recent.has(version));
}

export async function copyVersions(store: Pick<DocsStore, 'listAllVersions' | 'putVersion'>, document: string, template: string, progress: (done: number, total: number) => void): Promise<{ copied: number; total: number }> {
  const versions = versionsToCopy(await store.listAllVersions(), document);
  // Keys a millisecond apart, in order: the history lists them by key.
  const start = Date.now() - versions.length;
  let copied = 0;
  let next = 0;
  let failed = false;
  const work = async () => {
    while (next < versions.length && !failed) {
      const index = next;
      next += 1;
      try {
        await store.putVersion(createTid(start + index), { ...versions[index].value, document: template });
        copied += 1;
        progress(copied, versions.length);
      } catch { failed = true; }
    }
  };
  // A few at a time. Each holds a whole document, so they aren't sent together.
  progress(0, versions.length);
  await Promise.all([work(), work(), work()]);
  return { copied, total: versions.length };
}
