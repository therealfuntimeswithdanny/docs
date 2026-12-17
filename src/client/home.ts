import { APP_NAME } from './config.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { IMPORT_ACCEPT, isImportable } from './editor/importer.ts';
import { APP_PATH, documentPath } from './routes.ts';
import { createTid, errorMessage, type DocsStore, type StoredRecord } from './store.ts';

// The home page: every document in the person's private space, newest first,
// with search, new, import, rename and delete.

type Row = { rkey: string; title: string; updatedAt: string; record: Record<string, unknown> };

const rowFrom = ({ rkey, value }: StoredRecord): Row => {
  const content = value.document as Record<string, unknown> | undefined;
  const title = (typeof value.title === 'string' && value.title.trim() && value.title !== 'Untitled' ? value.title.trim() : '')
    || (typeof content?.title === 'string' && content.title.trim() && content.title !== 'Untitled' ? content.title.trim() : '')
    || 'Untitled document';
  const updatedAt = typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))
    ? value.updatedAt
    : typeof value.createdAt === 'string' ? value.createdAt : '';
  return { rkey, title, updatedAt, record: value };
};

const formatUpdated = (iso: string) => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

export type HomeOptions = {
  root: HTMLElement;
  store: DocsStore;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
  // Opens a new document with this Markdown or Word file imported.
  onImport: (file: File) => void;
};

export async function mountHome({ root, store, avatarUrl, accountLabel, onSignOut, onImport }: HomeOptions) {
  document.title = APP_NAME;
  root.innerHTML = `
    <div class="home">
      <header class="home__bar">
        <a class="home__brand" href="${APP_PATH}"><i class="fa-solid fa-file-lines" aria-hidden="true"></i> ${esc(APP_NAME)}</a>
        <label class="home__search"><span class="visually-hidden">Search documents</span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-home-search placeholder="Search your documents" autocomplete="off"></label>
        <button type="button" class="home__account" data-home-account title="${esc(accountLabel ? `Signed in as ${accountLabel} — click to sign out` : 'Sign out')}" aria-label="Account">${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>'}</button>
      </header>
      <main>
        <div class="home__head">
          <h1>Your documents</h1>
          <span class="home__actions">
            <button type="button" class="button" data-home-import title="Import a Markdown (.md) or Word (.docx) file as a new document"><i class="fa-solid fa-file-import" aria-hidden="true"></i> Import</button>
            <button type="button" class="button button--primary" data-home-new><i class="fa-solid fa-plus" aria-hidden="true"></i> New document</button>
          </span>
          <input type="file" data-home-import-file accept="${IMPORT_ACCEPT}" hidden>
        </div>
        <p class="home__private"><i class="fa-solid fa-lock" aria-hidden="true"></i> Only you can read these. They're stored in a private space on your own PDS.</p>
        <p class="home__status" data-home-status role="status" aria-live="polite">Opening your private space…</p>
        <ul class="doc-list" data-home-list></ul>
      </main>
    </div>`;

  const status = root.querySelector<HTMLElement>('[data-home-status]')!;
  const list = root.querySelector<HTMLElement>('[data-home-list]')!;
  const search = root.querySelector<HTMLInputElement>('[data-home-search]')!;
  root.querySelector('[data-home-new]')!.addEventListener('click', () => window.location.assign(documentPath(createTid())));
  const importInput = root.querySelector<HTMLInputElement>('[data-home-import-file]')!;
  root.querySelector('[data-home-import]')!.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (!file) return;
    if (!isImportable(file)) { status.textContent = 'Docs can import Markdown (.md) and Word (.docx) files.'; return; }
    onImport(file);
  });
  root.querySelector('[data-home-account]')!.addEventListener('click', () => {
    if (window.confirm(`Sign out${accountLabel ? ` of ${accountLabel}` : ''}?`)) onSignOut();
  });

  let rows: Row[] = [];
  const render = () => {
    const query = search.value.trim().toLowerCase();
    const visible = query ? rows.filter((row) => row.title.toLowerCase().includes(query)) : rows;
    list.replaceChildren();
    for (const row of visible) {
      const item = document.createElement('li');
      item.className = 'doc-list__item';
      item.innerHTML = `
        <a class="doc-list__link" href="${documentPath(row.rkey)}">
          <i class="fa-solid fa-file-lines doc-list__icon" aria-hidden="true"></i>
          <span class="doc-list__title">${esc(row.title)}</span>
          <span class="doc-list__meta">${esc(formatUpdated(row.updatedAt))}</span>
        </a>
        <span class="doc-list__actions">
          <button type="button" class="doc-list__action" data-rename title="Rename" aria-label="Rename ${esc(row.title)}"><i class="fa-solid fa-i-cursor" aria-hidden="true"></i></button>
          <button type="button" class="doc-list__action doc-list__action--danger" data-delete title="Delete" aria-label="Delete ${esc(row.title)}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
        </span>`;
      item.querySelector('[data-rename]')!.addEventListener('click', () => void rename(row));
      item.querySelector('[data-delete]')!.addEventListener('click', () => void remove(row, item));
      list.append(item);
    }
    status.textContent = rows.length
      ? (visible.length ? '' : `No documents match “${search.value.trim()}”.`)
      : 'You have no documents yet. Start a new one.';
  };
  search.addEventListener('input', render);

  const rename = async (row: Row) => {
    const name = window.prompt('Rename document:', row.title === 'Untitled document' ? '' : row.title);
    if (name === null) return;
    const title = name.trim();
    try {
      // The title lives in the document body too; keep both in step. The
      // saved undo history is dropped, since it no longer matches.
      const latest = await store.getDocument(row.rkey) || row.record;
      const content = { ...(latest.document as Record<string, unknown> || {}), title: title || 'Untitled' };
      const { editorHistory: _history, ...rest } = latest;
      const record = { ...rest, title: title || 'Untitled', document: content, updatedAt: new Date().toISOString() };
      await store.putDocument(row.rkey, record);
      try { localStorage.removeItem(`docs:backup:${store.did}:${row.rkey}`); } catch { /* best effort */ }
      row.title = title || 'Untitled document';
      row.record = record;
      row.updatedAt = record.updatedAt;
      rows.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
      render();
    } catch (error) {
      status.textContent = errorMessage(error);
    }
  };

  const remove = async (row: Row, item: HTMLElement) => {
    if (!window.confirm(`Delete “${row.title}” and its version history? This cannot be undone.`)) return;
    item.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    try {
      await store.deleteDocument(row.rkey);
      try { localStorage.removeItem(`docs:backup:${store.did}:${row.rkey}`); } catch { /* best effort */ }
      rows = rows.filter((other) => other.rkey !== row.rkey);
      render();
    } catch (error) {
      status.textContent = errorMessage(error);
      item.querySelectorAll('button').forEach((button) => { button.disabled = false; });
    }
  };

  try {
    rows = (await store.listDocuments()).map(rowFrom)
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
    render();
  } catch (error) {
    status.textContent = errorMessage(error);
  }
}
