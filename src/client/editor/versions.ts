import { draftEscapeHtml as esc } from '../html.ts';
import { createTid, type DocsStore, type ListPage } from '../store.ts';
import { documentToHtml, hydratePreviewImages } from './preview.ts';
import { hydrateEmbeds } from './socialEmbed.ts';

// Version history: snapshots of a document stored as
// cc.coffeencode.docs.version records in the person's private space. One is
// saved each minute while the document changes, when the person names a
// version, and before a restore.

export const VERSION_INTERVAL_MS = 60_000;

export type VersionKind = 'auto' | 'manual' | 'restore';
export type DraftVersion = {
  rkey: string;
  createdAt: string;
  kind: VersionKind;
  name?: string;
  title: string;
  document: Record<string, unknown>;
};

const KIND_LABELS: Record<VersionKind, string> = {
  auto: 'Autosaved',
  manual: 'Saved version',
  restore: 'Before a restore',
};

export type VersionDeps = {
  store: DocsStore;
  documentRkey: string;
  currentDocument: () => Record<string, unknown>;
  restore: (document: Record<string, unknown>) => void | Promise<void>;
  // Without undo, the version saved first is the only way back: nothing is
  // restored unless it was, and `restore` says itself what it did.
  noUndo?: boolean;
  blobUrl: (cid: string, element?: Element) => Promise<string | undefined>;
  setStatus: (text: string) => void;
  panel: HTMLElement;
  viewer: HTMLElement;
  onViewerToggle: (open: boolean) => void;
  // Said when there are none.
  empty?: string;
  // Spreadsheets keep their versions in their own collection and show them
  // their own way; documents use the defaults.
  versions?: {
    put: (rkey: string, record: Record<string, unknown>) => Promise<void>;
    list: (cursor?: string) => Promise<ListPage>;
    // The field naming what the version belongs to.
    owner: string;
    title: () => string;
    render: (body: HTMLElement, content: Record<string, unknown>) => void;
    // The most pages looked through at a time.
    pages?: number;
  };
};

export function createVersionHistory(deps: VersionDeps) {
  const { store, documentRkey, panel, viewer } = deps;
  const put = deps.versions?.put ?? ((rkey: string, record: Record<string, unknown>) => store.putVersion(rkey, record));
  const listPage = deps.versions?.list ?? ((cursor?: string) => store.listVersions(cursor));
  const owner = deps.versions?.owner ?? 'document';
  let lastSavedJson = '';
  let saving = false;
  let unavailable = false;
  let listCursor: string | undefined;
  let listDone = false;
  let versions: DraftVersion[] = [];
  let selected: DraftVersion | undefined;

  const save = async (kind: VersionKind, name?: string): Promise<DraftVersion | undefined> => {
    if (unavailable) return undefined;
    const document = deps.currentDocument();
    const json = JSON.stringify(document);
    if (kind === 'auto' && json === lastSavedJson) return undefined;
    saving = true;
    try {
      const rkey = createTid();
      const createdAt = new Date().toISOString();
      const title = deps.versions ? deps.versions.title() : typeof document.title === 'string' ? document.title : 'Untitled';
      await put(rkey, {
        [owner]: documentRkey,
        createdAt,
        kind,
        title,
        content: document,
        ...(name ? { name: name.slice(0, 200) } : {}),
      });
      lastSavedJson = json;
      const version: DraftVersion = { rkey, createdAt, kind, name, title, document };
      versions = [version, ...versions];
      if (!panel.hidden) renderList();
      return version;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Sessions from before the version permission can't write versions;
      // stop retrying every minute and explain once.
      if (/403|401|scope|permission|Forbidden/i.test(message)) {
        unavailable = true;
        deps.setStatus('Version history needs permission — sign out and back in to turn it on.');
      }
      if (kind !== 'auto') throw error;
      return undefined;
    } finally {
      saving = false;
    }
  };

  const loadMore = async () => {
    if (listDone) return;
    // Versions of every document share the collection, so keep paging until
    // this document has a screenful.
    let found = 0;
    for (let page = 0; page < (deps.versions?.pages ?? 5) && !listDone && found < 30; page += 1) {
      const page = await listPage(listCursor);
      for (const record of page.records) {
        const value = record.value;
        if (value[owner] !== documentRkey || !value.content || typeof value.content !== 'object') continue;
        if (versions.some((version) => version.rkey === record.rkey)) continue;
        versions.push({
          rkey: record.rkey,
          createdAt: typeof value.createdAt === 'string' ? value.createdAt : '',
          kind: (['auto', 'manual', 'restore'] as const).includes(value.kind as VersionKind) ? value.kind as VersionKind : 'auto',
          name: typeof value.name === 'string' ? value.name : undefined,
          title: typeof value.title === 'string' ? value.title : 'Untitled',
          document: value.content as Record<string, unknown>,
        });
        found += 1;
      }
      listCursor = page.cursor;
      if (!page.cursor || !page.records.length) listDone = true;
    }
    versions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };

  const formatTime = (iso: string) => {
    const date = new Date(iso);
    return Number.isFinite(date.getTime()) ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
  };
  const formatDay = (iso: string) => {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return 'Earlier';
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  };

  const list = panel.querySelector<HTMLElement>('[data-version-list]')!;
  const listStatus = panel.querySelector<HTMLElement>('[data-version-status]')!;
  const renderList = () => {
    list.replaceChildren();
    let day = '';
    for (const version of versions) {
      const label = formatDay(version.createdAt);
      if (label !== day) {
        day = label;
        const heading = document.createElement('h3');
        heading.className = 'doc-versions__day';
        heading.textContent = label;
        list.append(heading);
      }
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'doc-versions__item';
      item.setAttribute('aria-pressed', String(selected?.rkey === version.rkey));
      item.innerHTML = `<span class="doc-versions__time">${esc(formatTime(version.createdAt))}</span>`
        + `${version.name ? `<span class="doc-versions__name">${esc(version.name)}</span>` : ''}`
        + `<span class="doc-versions__kind">${esc(KIND_LABELS[version.kind])}</span>`;
      item.addEventListener('click', () => openVersion(version));
      list.append(item);
    }
    if (!listDone) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'auth-signout doc-versions__more';
      more.textContent = 'Load older versions';
      more.addEventListener('click', async () => {
        more.disabled = true;
        try { await loadMore(); } catch { /* keep what we have */ }
        renderList();
      });
      list.append(more);
    }
    listStatus.textContent = versions.length ? '' : listDone ? (deps.empty ?? 'No versions yet. One is saved every minute while you write.') : '';
  };

  const viewerBody = viewer.querySelector<HTMLElement>('[data-version-viewer-body]')!;
  const viewerTitle = viewer.querySelector<HTMLElement>('[data-version-viewer-title]')!;
  const restoreButton = viewer.querySelector<HTMLButtonElement>('[data-version-restore]')!;
  const closeViewer = () => {
    selected = undefined;
    viewer.hidden = true;
    deps.onViewerToggle(false);
    renderList();
  };
  const openVersion = (version: DraftVersion) => {
    selected = version;
    viewerTitle.textContent = `${version.name || KIND_LABELS[version.kind]} · ${formatDay(version.createdAt)} ${formatTime(version.createdAt)}`;
    if (deps.versions) deps.versions.render(viewerBody, version.document);
    else {
      viewerBody.innerHTML = documentToHtml(version.document);
      hydratePreviewImages(viewerBody, deps.blobUrl);
      hydrateEmbeds(viewerBody);
    }
    viewer.hidden = false;
    deps.onViewerToggle(true);
    renderList();
  };
  restoreButton.addEventListener('click', async () => {
    if (!selected) return;
    const target = selected;
    restoreButton.disabled = true;
    try {
      // Keep what's on screen now as its own version so the restore can be
      // rolled back from history too, not just with undo.
      const kept = await save('restore', `Before restoring ${formatTime(target.createdAt)} version`);
      if (!kept && deps.noUndo) throw new Error('Nothing was restored, because a version of what you have now couldn\'t be saved first. Sign out and in again, then try once more.');
      await deps.restore(target.document);
      lastSavedJson = '';
      closeViewer();
      if (!deps.noUndo) deps.setStatus(`Restored the ${formatDay(target.createdAt).toLowerCase()} ${formatTime(target.createdAt)} version. Undo brings back what you had.`);
    } catch (error) {
      deps.setStatus(error instanceof Error ? error.message : 'Could not restore that version.');
    } finally {
      restoreButton.disabled = false;
    }
  });
  viewer.querySelector('[data-version-viewer-close]')?.addEventListener('click', closeViewer);

  const openPanel = async () => {
    panel.hidden = false;
    renderList();
    if (!versions.length || !listCursor) {
      listStatus.textContent = 'Loading versions…';
      try {
        if (!listCursor && !listDone) await loadMore();
      } catch (error) {
        listStatus.textContent = error instanceof Error ? error.message : 'Could not load versions.';
        return;
      }
      renderList();
    }
  };
  const closePanel = () => { panel.hidden = true; closeViewer(); };
  panel.querySelector('[data-version-close]')?.addEventListener('click', closePanel);

  return {
    save,
    togglePanel: () => (panel.hidden ? void openPanel() : closePanel()),
    openPanel: () => void openPanel(),
    closePanel,
    get saving() { return saving; },
    markSaved: (document: Record<string, unknown>) => { lastSavedJson = JSON.stringify(document); },
  };
}
