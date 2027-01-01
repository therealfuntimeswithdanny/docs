import { confirmDialog, confirmSignOut, promptDialog, toast } from './dialog.ts';
import { wireAccountMenu } from './accountMenu.ts';
import { mountBell } from './notices/bell.ts';
import { APP_NAME } from './config.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { IMPORT_ACCEPT, isImportable } from './editor/importer.ts';
import {
  createFolder, createTag, docFolder, docTags, folderAncestors, folderChildren, folderDescendants, folderFrom,
  effectiveParent, nextTagColor, openTagManager, saveFolder, saveTag, showFolderPicker, showTagPicker, sortByName,
  tagChip, tagFrom, type Folder, type Tag,
} from './organize.ts';
import {
  APP_PATH, DOCS_ROUTE, documentPath, folderPath, FOLDERS_ROUTE, formPath, FORMS_PATH, FORMS_ROUTE, rememberNewDocumentFolder, sheetPath,
  SHEETS_PATH, SHEETS_ROUTE, deckPath, DECKS_PATH, DECKS_ROUTE,
} from './routes.ts';
import { deckSearchText } from './decks/model.ts';
import { DECK_IMPORT_ACCEPT, isDeckImportable } from './decks/files.ts';
import { UNTITLED_DECK } from '../shared/deckShare.ts';
import { copyOfForm, formSearchText } from './forms/model.ts';
import { isSheetImportable, SHEET_IMPORT_ACCEPT } from './sheets/files.ts';
import { copyOfRecord } from './copy.ts';
import { createFileThumbs } from './fileThumbs.ts';
import { imageFrom, pickedFromDrop, type Picked, sortPicked, UNTITLED_IMAGE } from './images/files.ts';
import { createImageThumbs } from './images/transfer.ts';
import { fileName, type Holds, holdsOf, HOLDS, privateFileFrom } from './privateFiles/files.ts';
import { featureOn, stageTag } from './features.ts';
import type { FeatureId } from '../shared/features.ts';
import { type GroupRef, KIND_NOUNS, sharedDocumentPath, sharedKind } from '../shared/groups.ts';
import { unpackedWorkbook } from '../shared/packedSheet.ts';
import { type Place, placeOf, placePath } from './forms/place.ts';
import type { ListedPlace } from './groups/listed.ts';
import { fileRef, listRefs } from './groups/refs.ts';
import { mountTemplateRow } from './templates/row.ts';
import { isFileList, pageFor, type PageId } from '../shared/pages.ts';
import { pageHtml } from './pageHtml.ts';
import { goTo } from './shell.ts';
import { documentText, highlightHtml, parseQuery, searchDocument, type SearchQuery } from './search.ts';
import { createTid, eachOf, errorMessage, PermissionError, type DocsStore, type StoredRecord } from './store.ts';

// The home page, in tabs. Documents: every document in the person's
// private space, newest first (or by title, or by date created), with search
// over titles and text, a tag filter, new, import, move, tag, rename, make a
// copy and delete. Sheets (/app/sheets), Forms (/app/forms) and Decks
// (/app/decks): the same for spreadsheets, forms and presentations. Folders (/app/folders/…): one folder at a time, its
// subfolders and files; the top level also lists those that aren't in any folder.
// Images (images/) are listed in All files and Folders only, and open in a viewer.
// So are private files (privateFiles/), which ask for their password and download.

type FileKind = 'document' | 'sheet' | 'form' | 'deck';
type Kind = FileKind | 'image' | 'private';
const NOUNS: Record<Kind, string> = { ...KIND_NOUNS, image: 'image', private: 'private file' };
type Row = {
  kind: Kind; rkey: string; title: string; updatedAt: string; record: Record<string, unknown>;
  folder: string | undefined; tags: string[]; saving?: Promise<unknown>;
  // A document shared with people one by one: it isn't in your own space, only
  // this entry for it is. `imageUrl` finds its pictures.
  ref?: GroupRef; label?: string; imageUrl?: (cid: string) => Promise<string | undefined>;
  // A form of yours that's in a group: here is only what's left of it.
  place?: Place;
};
// Where to read one that isn't in your own space.
const listedPlace = ({ ref, place, rkey }: Row): ListedPlace | undefined => ref ?? (place && { owner: place.owner, key: place.key, document: rkey, kind: 'form', inGroup: true });

const sheetRowFrom = ({ rkey, value }: StoredRecord): Row => {
  const updatedAt = typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))
    ? value.updatedAt
    : typeof value.createdAt === 'string' ? value.createdAt : '';
  const title = typeof value.title === 'string' && value.title.trim() ? value.title.trim() : 'Untitled spreadsheet';
  return { kind: 'sheet', rkey, title, updatedAt, record: value, folder: docFolder(value), tags: docTags(value) };
};

const formRowFrom = ({ rkey, value }: StoredRecord): Row => {
  const updatedAt = typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))
    ? value.updatedAt
    : typeof value.createdAt === 'string' ? value.createdAt : '';
  const title = typeof value.title === 'string' && value.title.trim() ? value.title.trim() : 'Untitled form';
  const place = placeOf(value);
  return { kind: 'form', rkey, title, updatedAt, record: value, folder: docFolder(value), tags: docTags(value), ...(place ? { place, label: 'In a group' } : {}) };
};

const deckRowFrom = ({ rkey, value }: StoredRecord): Row => {
  const updatedAt = typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))
    ? value.updatedAt
    : typeof value.createdAt === 'string' ? value.createdAt : '';
  const title = typeof value.title === 'string' && value.title.trim() ? value.title.trim() : UNTITLED_DECK;
  return { kind: 'deck', rkey, title, updatedAt, record: value, folder: docFolder(value), tags: docTags(value) };
};

const imageRowFrom = ({ rkey, value }: StoredRecord): Row => ({
  kind: 'image', rkey, title: typeof value.name === 'string' && value.name.trim() ? value.name.trim() : UNTITLED_IMAGE,
  updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '', record: value, folder: docFolder(value), tags: docTags(value),
});

const privateRowFrom = ({ rkey, value }: StoredRecord): Row => ({
  kind: 'private', rkey, title: fileName(value), ...(holdsOf(value) ? { label: `Encrypted ${HOLDS[holdsOf(value)!]}` } : {}),
  updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '', record: value, folder: docFolder(value), tags: docTags(value),
});

// The text of a spreadsheet's cells, for search. Formulas are left out.
const sheetText = (stored: unknown) => {
  let workbook: unknown;
  try { workbook = unpackedWorkbook(stored); } catch { return ''; }
  const tabs = workbook && typeof workbook === 'object' && Array.isArray((workbook as { tabs?: unknown }).tabs) ? (workbook as { tabs: unknown[] }).tabs : [];
  const parts: string[] = [];
  for (const tab of tabs) {
    if (!tab || typeof tab !== 'object') continue;
    const { name, cells } = tab as { name?: unknown; cells?: unknown };
    if (typeof name === 'string') parts.push(name);
    if (!cells || typeof cells !== 'object') continue;
    for (const cell of Object.values(cells as Record<string, { v?: unknown }>)) {
      const v = cell?.v;
      if (typeof v === 'string' && v && !v.startsWith('=')) parts.push(v.replace(/^'/, ''));
    }
  }
  return parts.join(' ');
};

const PATHS: Record<FileKind, (rkey: string) => string> = { document: documentPath, sheet: sheetPath, form: formPath, deck: deckPath };
const pathOf = (kind: FileKind, rkey: string) => PATHS[kind](rkey);
const linkOf = (row: Row) => (row.ref ? sharedDocumentPath(row.ref.owner, row.ref.key) : row.place ? placePath(row.place, row.rkey) : row.kind === 'image' || row.kind === 'private' ? '#' : pathOf(row.kind, row.rkey));
const backupKeyOf = (did: string, row: Row) => `docs:${row.kind === 'document' ? '' : `${row.kind}-`}backup:${did}:${row.rkey}`;

const rowFrom = ({ rkey, value }: StoredRecord): Row => {
  const content = value.document as Record<string, unknown> | undefined;
  const title = (typeof value.title === 'string' && value.title.trim() && value.title !== 'Untitled' ? value.title.trim() : '')
    || (typeof content?.title === 'string' && content.title.trim() && content.title !== 'Untitled' ? content.title.trim() : '')
    || 'Untitled document';
  const updatedAt = typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))
    ? value.updatedAt
    : typeof value.createdAt === 'string' ? value.createdAt : '';
  return { kind: 'document', rkey, title, updatedAt, record: value, folder: docFolder(value), tags: docTags(value) };
};

const ROW_FROM: Record<Kind, (record: StoredRecord) => Row> = { document: rowFrom, sheet: sheetRowFrom, form: formRowFrom, deck: deckRowFrom, image: imageRowFrom, private: privateRowFrom };

// What's known before it's read.
const sharedRowFrom = (ref: GroupRef): Row => ({ kind: sharedKind(ref), rkey: ref.rkey, title: ref.name || `Untitled ${KIND_NOUNS[sharedKind(ref)]}`, updatedAt: ref.addedAt, record: {}, folder: ref.folder, tags: ref.tags, ref, label: 'Shared' });

const formatUpdated = (iso: string) => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

// "2 documents", "1 form": the kinds there are any of.
const kindCounts = (rows: Row[]) => (Object.keys(NOUNS) as Kind[])
  .map((kind) => ({ kind, count: rows.filter((row) => row.kind === kind).length }))
  .filter(({ count }) => count).map(({ kind, count }) => plural(count, NOUNS[kind]));

// How the document lists are ordered; the choice is remembered in this browser.
const SORTS = {
  updated: 'Last modified',
  title: 'Title',
  created: 'Date created',
} as const;
type SortKey = keyof typeof SORTS;
const SORT_PREF_KEY = 'docs:home-sort';
const savedSort = (): SortKey => {
  try {
    const value = localStorage.getItem(SORT_PREF_KEY);
    return value && value in SORTS ? value as SortKey : 'updated';
  } catch { return 'updated'; }
};
// A list of names, or a grid of cards with a picture of each file; remembered
// in this browser like the order.
type Layout = 'list' | 'grid';
const LAYOUT_PREF_KEY = 'docs:home-layout';
const savedLayout = (): Layout => {
  try { return localStorage.getItem(LAYOUT_PREF_KEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; }
};
const KIND_ICONS: Record<Kind, string> = { document: 'fa-file-lines', sheet: 'fa-table', form: 'fa-clipboard-list', deck: 'fa-person-chalkboard', image: 'fa-image', private: 'fa-file-shield' };
const time = (iso: unknown) => (typeof iso === 'string' ? Date.parse(iso) || 0 : 0);
const titleOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const sortRows = (rows: Row[], sort: SortKey) => [...rows].sort(
  sort === 'title' ? (a, b) => titleOrder.compare(a.title, b.title) || time(b.updatedAt) - time(a.updatedAt)
    : sort === 'created' ? (a, b) => (time(b.record.createdAt) || time(b.updatedAt)) - (time(a.record.createdAt) || time(a.updatedAt))
      : (a, b) => time(b.updatedAt) - time(a.updatedAt),
);

// A document's or spreadsheet's text for search, worked out once per saved version of it.
const textCache = new WeakMap<Record<string, unknown>, string>();
const textOf = (row: Row) => {
  let text = textCache.get(row.record);
  if (text === undefined) {
    text = row.kind === 'sheet' ? sheetText(row.record.workbook) : row.kind === 'form' ? formSearchText(row.record) : row.kind === 'deck' ? deckSearchText(row.record.deck) : row.kind === 'image' || row.kind === 'private' ? '' : documentText(row.record.document);
    textCache.set(row.record, text);
  }
  return text;
};

export type HomeOptions = {
  root: HTMLElement;
  store: DocsStore;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
  // Opens a new document with this Markdown or Word file imported, inside
  // this folder if one is given.
  onImport: (file: File, folder?: string) => void;
  // The same for a CSV or Excel file, as a new spreadsheet.
  onImportSheet: (file: File, folder?: string) => void;
  // And for a PowerPoint file, as a new presentation.
  onImportDeck: (file: File, folder?: string) => void;
  // Is given what to call when the lists are back on the page (shell.ts).
  onMount: (again: () => void) => void;
};

type View = { tab: 'all' } | { tab: 'documents' } | { tab: 'sheets' } | { tab: 'forms' } | { tab: 'decks' } | { tab: 'folders'; folder?: string };

// The apps those are for.
const TAB_APPS: Record<FileKind, { name: string; home: string }> = {
  document: { name: APP_NAME, home: APP_PATH }, sheet: { name: 'AT Drive: Sheets', home: SHEETS_PATH },
  form: { name: 'AT Forms', home: FORMS_PATH }, deck: { name: 'AT Deck', home: DECKS_PATH },
};
// The tabs that list one kind of file.
const TAB_KINDS = { documents: 'document', sheets: 'sheet', forms: 'form', decks: 'deck' } as const;

const viewFromLocation = (): View => {
  if (SHEETS_ROUTE.test(window.location.pathname)) return { tab: 'sheets' };
  if (FORMS_ROUTE.test(window.location.pathname)) return { tab: 'forms' };
  if (DECKS_ROUTE.test(window.location.pathname)) return { tab: 'decks' };
  const match = window.location.pathname.match(FOLDERS_ROUTE);
  if (DOCS_ROUTE.test(window.location.pathname)) return { tab: 'documents' };
  if (!match) return { tab: 'all' };
  return { tab: 'folders', folder: match[1] ? decodeURIComponent(match[1]) : undefined };
};

export async function mountHome({ root, store, avatarUrl, accountLabel, onSignOut, onImport, onImportSheet, onImportDeck, onMount }: HomeOptions) {
  document.title = APP_NAME;
  // AT Sheets is a beta feature and AT Deck an alpha one, and AT Forms has a flag too: switched off, everything of
  // theirs is hidden here (their files are left alone).
  const sheetsOn = featureOn('sheets');
  const formsOn = featureOn('forms');
  const decksOn = featureOn('decks');
  const imagesOn = featureOn('images');
  const privateOn = featureOn('privateFiles');
  const kindOn: Record<Kind, boolean> = { document: true, sheet: sheetsOn, form: formsOn, deck: decksOn, image: imagesOn, private: privateOn };
  // What can be started here: images and private files are only uploaded.
  const nouns = (Object.keys(KIND_NOUNS) as FileKind[]).filter((kind) => kindOn[kind]).map((kind) => KIND_NOUNS[kind]);
  const listOf = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`);
  const plurals = listOf(nouns.map((noun) => `${noun}s`)).replace(/ or ([^ ]+)$/, ' and $1');
  // The page's markup is its own HTML file (public/app.html, public/app/docs.html, …);
  // this fills in what depends on who is signed in and which features are on.
  const showFeatures = (within: ParentNode) => {
    within.querySelectorAll<HTMLElement>('[data-feature]').forEach((element) => { element.hidden = !featureOn(element.dataset.feature as FeatureId); });
    within.querySelectorAll<HTMLElement>('[data-stage]').forEach((element) => { element.innerHTML = stageTag(element.dataset.stage as FeatureId); });
  };
  showFeatures(root);
  if (avatarUrl) {
    const avatar = document.createElement('img');
    avatar.src = avatarUrl;
    avatar.alt = '';
    root.querySelector('[data-home-account]')!.replaceChildren(avatar);
  }

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const status = $('[data-home-status]');
  const list = $('[data-home-list]');
  const search = $<HTMLInputElement>('[data-home-search]');
  const heading = $('[data-home-heading]');
  const crumbs = $('[data-home-crumbs]');
  const tagBar = $('[data-home-tags]');
  const folderGrid = $('[data-home-folders]');
  const newFolderButton = $<HTMLButtonElement>('[data-home-new-folder]');
  const sortSelect = $<HTMLSelectElement>('[data-home-sort]');
  const newDocButton = $<HTMLButtonElement>('[data-home-new]');
  const importButton = $<HTMLButtonElement>('[data-home-import]');
  const uploadButton = $<HTMLButtonElement>('[data-home-upload]');
  const uploadPrivateButton = $<HTMLButtonElement>('[data-home-upload-private]');
  const allActions = $('[data-home-all-actions]');
  const brand = $<HTMLAnchorElement>('[data-home-brand]');

  let sort = savedSort();
  sortSelect.value = sort;
  sortSelect.addEventListener('change', () => {
    sort = sortSelect.value in SORTS ? sortSelect.value as SortKey : 'updated';
    try { localStorage.setItem(SORT_PREF_KEY, sort); } catch { /* best effort */ }
    render();
  });

  let layout = savedLayout();
  const thumbs = createFileThumbs(store);
  const imageThumbs = createImageThumbs(store);
  const layoutButtons = root.querySelectorAll<HTMLButtonElement>('[data-home-layout]');
  const showLayout = () => {
    layoutButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.homeLayout === layout)));
    list.classList.toggle('doc-list--grid', layout === 'grid');
  };
  showLayout();
  layoutButtons.forEach((button) => button.addEventListener('click', () => {
    layout = button.dataset.homeLayout === 'grid' ? 'grid' : 'list';
    try { localStorage.setItem(LAYOUT_PREF_KEY, layout); } catch { /* best effort */ }
    showLayout();
    render();
  }));

  let view = viewFromLocation();
  let rows: Row[] = [];
  const folders = new Map<string, Folder>();
  const tags = new Map<string, Tag>();
  const tagFilter = new Set<string>();
  let loaded = false;
  // What's listed now, for stepping through its images.
  let shownRows: Row[] = [];
  // An error to show in place of an empty-list message.
  let notice = '';

  const showError = (error: unknown) => { notice = errorMessage(error); status.textContent = notice; };
  const currentFolder = () => (view.tab === 'folders' && view.folder && folders.has(view.folder) ? view.folder : undefined);

  // --- Navigation between the file lists, without a page load ---
  // Everything is already here to list, so another tab shows at once, and what
  // may have changed since is read again behind it.
  let page = pageFor(window.location.pathname);
  const show = () => {
    view = viewFromLocation();
    notice = '';
    const next = pageFor(window.location.pathname);
    const moved = next !== page;
    page = next;
    if (moved) tagFilter.clear();
    render();
    if (!moved) return;
    void showParts();
    if (loaded) void load();
  };
  const go = (path: string) => {
    // Groups, and a tab whose feature is off, are pages of their own.
    const next = pageFor(path);
    const kind = TAB_KINDS[next === 'docs' ? 'documents' : next as keyof typeof TAB_KINDS];
    if (!isFileList(next) || (kind && !kindOn[kind])) { goTo(path); return; }
    if (path !== window.location.pathname) window.history.pushState(null, '', path);
    search.value = '';
    show();
    window.scrollTo(0, 0);
  };
  window.addEventListener('popstate', () => { if (root.isConnected && isFileList(pageFor(window.location.pathname))) show(); });
  root.addEventListener('click', (event) => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-nav]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    go(link.pathname);
  });
  root.querySelectorAll<HTMLAnchorElement>('[data-home-tab], [data-home-brand]').forEach((tab) => { tab.dataset.nav = ''; });

  // What render() can't fill in is in each page's own HTML file: its icon, and
  // its Templates row. Each is fetched once and kept.
  type Parts = { icon?: string; templates?: HTMLElement; again?: () => void };
  const partsIn = (from: Document): Parts => ({
    icon: from.querySelector('link[rel="icon"]')?.getAttribute('href') ?? undefined,
    templates: from.querySelector<HTMLElement>('[data-templates]') ?? undefined,
  });
  const parts = new Map<PageId, Promise<Parts>>([[page!, Promise.resolve(partsIn(document))]]);
  const partsOf = (id: PageId) => {
    let found = parts.get(id);
    if (!found) {
      found = pageHtml(id).then((html) => {
        const got = partsIn(html);
        if (got.templates) {
          got.templates = document.importNode(got.templates, true);
          got.templates.hidden = !featureOn('templates');
          showFeatures(got.templates);
        }
        return got;
      });
      parts.set(id, found);
      // Asked for again next time.
      found.catch(() => parts.delete(id));
    }
    return found;
  };
  const showParts = async () => {
    const shown = page!;
    root.querySelector('[data-templates]')?.remove();
    const found = await partsOf(shown).catch(() => undefined);
    if (!found || page !== shown) return;
    if (found.icon) document.querySelector('link[rel="icon"]')?.setAttribute('href', found.icon);
    if (!found.templates) return;
    crumbs.before(found.templates);
    if (!featureOn('templates')) return;
    if (found.again) found.again(); else found.again = mountTemplateRow(found.templates, store);
  };

  // --- New / import / account ---
  const newFile = (kind: FileKind) => {
    const rkey = createTid();
    const folder = currentFolder();
    if (folder) rememberNewDocumentFolder(rkey, folder);
    window.location.assign(pathOf(kind, rkey));
  };
  newDocButton.addEventListener('click', () => newFile(TAB_KINDS[view.tab as keyof typeof TAB_KINDS] ?? 'document'));
  const importInput = $<HTMLInputElement>('[data-home-import-file]');
  importButton.addEventListener('click', () => importInput.click());
  const IMPORTS: Array<{ kind: FileKind; app: string; files: string; accept: string; takes: (file: File) => boolean; open: (file: File, folder?: string) => void }> = [
    { kind: 'document', app: 'AT Drive: Docs', files: 'Markdown (.md) and Word (.docx)', accept: IMPORT_ACCEPT, takes: isImportable, open: onImport },
    { kind: 'sheet', app: 'AT Drive: Sheets', files: 'CSV (.csv, .tsv) and Excel (.xlsx)', accept: SHEET_IMPORT_ACCEPT, takes: isSheetImportable, open: onImportSheet },
    { kind: 'deck', app: 'AT Deck', files: 'PowerPoint (.pptx)', accept: DECK_IMPORT_ACCEPT, takes: isDeckImportable, open: onImportDeck },
  ];
  // The All files menus pick the kind of file themselves.
  let forcedImport: FileKind | undefined;
  const closeMenus = () => {
    allActions.querySelectorAll<HTMLElement>('.menu-wrap__menu').forEach((menu) => { menu.hidden = true; });
    allActions.querySelectorAll('[data-menu-button]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
  };
  allActions.querySelectorAll<HTMLButtonElement>('[data-menu-button]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const menu = button.nextElementSibling as HTMLElement;
      const open = menu.hidden;
      closeMenus();
      menu.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      if (open) menu.querySelector<HTMLButtonElement>('button')?.focus();
    });
  });
  document.addEventListener('click', closeMenus);
  allActions.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { closeMenus(); allActions.querySelector<HTMLElement>('[data-menu-button]:focus, [data-menu-button]')?.focus(); }
  });
  allActions.querySelectorAll<HTMLButtonElement>('[data-new-kind]').forEach((item) => {
    item.addEventListener('click', () => newFile(item.dataset.newKind as FileKind));
  });
  allActions.querySelectorAll<HTMLButtonElement>('[data-import-kind]').forEach((item) => {
    item.addEventListener('click', () => {
      forcedImport = item.dataset.importKind as FileKind;
      importInput.accept = forcedImport === 'sheet' ? SHEET_IMPORT_ACCEPT : forcedImport === 'deck' ? DECK_IMPORT_ACCEPT : IMPORT_ACCEPT;
      closeMenus();
      importInput.click();
    });
  });
  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    const forced = forcedImport;
    forcedImport = undefined;
    if (!file) return;
    // The All files menu says which kind, and each tab imports its own; a
    // folder takes any of them.
    const only = forced ?? TAB_KINDS[view.tab as keyof typeof TAB_KINDS];
    const found = IMPORTS.find(({ kind, takes }) => kindOn[kind] && (!only || kind === only) && takes(file));
    if (found) { found.open(file, currentFolder()); return; }
    const offered = IMPORTS.filter(({ kind }) => kindOn[kind] && (!only || only === 'form' || kind === only));
    const parts = offered.map(({ kind, files }) => `${files} files as ${KIND_NOUNS[kind]}s`);
    status.textContent = offered.length === 1 ? `${offered[0].app} can import ${offered[0].files} files.`
      : `AT Drive can import ${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}.`;
  });
  // --- Images and private files ---
  const upload = async (locked: boolean, picked?: Picked[]) => {
    const { openUpload } = await import('./images/upload.ts');
    openUpload({
      store, locked, folders, current: currentFolder(), picked,
      has: (folder, name, size) => rows.some((row) => row.kind === 'image' && row.folder === folder && row.title === name.trim() && row.record.size === size),
      onFolder: (folder) => { folders.set(folder.rkey, folder); },
      onSent: (record) => { rows.unshift((locked ? privateRowFrom : imageRowFrom)(record)); },
      onDone: (folder) => { notice = ''; go(folderPath(folder)); },
    });
  };
  uploadButton.addEventListener('click', () => void upload(false).catch(showError));
  uploadPrivateButton.addEventListener('click', () => void upload(true).catch(showError));
  // Files and folders can be dropped anywhere on the pages that list them.
  const takesDrop = (event: DragEvent) => (imagesOn || privateOn) && loaded && root.isConnected && !document.querySelector('dialog[open]')
    && (view.tab === 'all' || view.tab === 'folders') && event.dataTransfer?.types.includes('Files');
  document.addEventListener('dragover', (event) => { if (takesDrop(event)) event.preventDefault(); });
  document.addEventListener('drop', (event) => {
    if (!takesDrop(event)) return;
    event.preventDefault();
    pickedFromDrop(event.dataTransfer!).then((picked) => { if (picked.length) return upload(!imagesOn || (privateOn && !sortPicked(picked).images.length), picked); }).catch(showError);
  });
  const openImage = async (row: Row) => {
    const { viewImages } = await import('./images/viewer.ts');
    const shown = sortRows(shownRows.filter(({ kind }) => kind === 'image'), sort);
    viewImages(store, shown.map(({ title, record }) => ({ title, image: imageFrom(record) })), shown.indexOf(row));
  };

  const openPrivate = async (row: Row) => {
    const file = privateFileFrom(row.record);
    if (!file) throw new Error('This file is damaged, or was locked in a way this page doesn\'t know.');
    (await import('./privateFiles/unlock.ts')).openPrivateFile(store, file, row, ({ kind, record }) => {
      rows = [ROW_FROM[kind](record), ...rows.filter((other) => other !== row)];
      notice = '';
      render();
      toast(`“${row.title}” is an ordinary ${NOUNS[kind]} again.`);
    });
  };
  // Encrypting what's already here: one file, or everything in a folder. A form
  // has to be read by whoever answers it, and a shared file by others.
  const canLock = (row: Row) => privateOn && !row.ref && !row.place && row.kind !== 'form' && row.kind !== 'private';
  const lockRows = async (title: string, among: Row[], folder = false) => {
    const { openLock } = await import('./privateFiles/lockDialog.ts');
    const items = among.filter(canLock);
    const left = kindCounts(among.filter((row) => !canLock(row) && row.kind !== 'private'));
    openLock({
      store, title, folder, items: items.map((row) => ({ kind: row.kind as Holds, rkey: row.rkey, title: row.title })), counts: kindCounts(items), left,
      before: (index) => items[index].saving,
      onLocked: (index, record, deleted) => {
        if (deleted) {
          rows = rows.filter((row) => row !== items[index]);
          const key = backupKeyOf(store.did, items[index]);
          try { for (const kept of [key, `${key}:conflict`, `${key}:tried`]) localStorage.removeItem(kept); } catch { /* best effort */ }
        }
        rows.unshift(privateRowFrom(record));
        notice = '';
        render();
      },
    });
  };

  mountBell($('[data-home-account]'), store.oauthSession);
  wireAccountMenu($('[data-home-account]'), {
    accountLabel,
    onSignOut: () => { void confirmSignOut(accountLabel).then((ok) => { if (ok) onSignOut(); }); },
  });
  newFolderButton.addEventListener('click', async () => {
    const name = (await promptDialog('Give the folder a name.', '', { title: 'New folder', confirmLabel: 'Create folder' }))?.trim();
    if (!name) return;
    createFolder(store, name, currentFolder()).then((folder) => { folders.set(folder.rkey, folder); render(); }, showError);
  });

  // --- Saving a document's folder and tags ---
  // Changes to one document are written one after another, each with the
  // row's latest folder and tags, so quick clicks never undo each other.
  const saveRow = (row: Row) => {
    store.changes += 1;
    row.saving = (row.saving || Promise.resolve()).catch(() => {}).then(async () => {
      if (row.ref) { await fileRef(store, row.rkey, row); return; }
      const patch = { folder: row.folder, tags: row.tags.length ? row.tags : undefined };
      row.record = row.kind === 'sheet' ? await store.patchSheet(row.rkey, patch)
        : row.kind === 'image' ? await store.patchImage(row.rkey, patch)
          : row.kind === 'private' ? await store.patchPrivateFile(row.rkey, patch)
          : row.kind === 'form' ? await store.patchForm(row.rkey, patch)
          : row.kind === 'deck' ? await store.patchDeck(row.rkey, patch) : await store.patchDocument(row.rkey, patch);
    });
    row.saving.catch(showError).finally(() => { store.changes += 1; });
    return row.saving;
  };

  const pickFolderFor = (anchor: HTMLElement, current: string | undefined, onPick: (folder: string | undefined) => void, exclude?: Set<string>, title?: string) => {
    showFolderPicker(anchor, {
      title,
      folders,
      current,
      exclude,
      onPick,
      onCreate: async (name) => { const folder = await createFolder(store, name); folders.set(folder.rkey, folder); return folder; },
      onError: showError,
    });
  };

  const newTag = async (name: string) => {
    const tag = await createTag(store, name, nextTagColor([...tags.values()]));
    tags.set(tag.rkey, tag);
    return tag;
  };

  const manageTags = () => {
    openTagManager({
      tags: () => [...tags.values()],
      onSave: async (tag) => { await saveTag(store, tag); render(); },
      onCreate: async (name) => { const tag = await newTag(name); render(); return tag; },
      onDelete: async (tag) => {
        // Take the tag off its documents first, so none is left pointing at it.
        const carrying = rows.filter((row) => row.tags.includes(tag.rkey));
        for (const row of carrying) row.tags = row.tags.filter((key) => key !== tag.rkey);
        await Promise.all(carrying.map(saveRow));
        await store.deleteTag(tag.rkey);
        tags.delete(tag.rkey);
        tagFilter.delete(tag.rkey);
        render();
      },
      onError: showError,
    });
  };

  // --- Rendering ---
  // Someone else's document can only leave your list.
  const gives = (row: Row) => (row.ref && row.ref.owner !== store.did ? 'Remove from your list' : 'Delete');
  const docItem = (row: Row, query: SearchQuery, snippet = '') => {
    const item = document.createElement('li');
    item.className = 'doc-list__item';
    item.dataset.rkey = row.rkey;
    item.dataset.kind = row.kind;
    const folder = row.folder ? folders.get(row.folder) : undefined;
    const date = sort === 'created' ? String(row.record.createdAt || row.updatedAt) : row.updatedAt;
    item.innerHTML = `
      <a class="doc-list__link" href="${linkOf(row)}" target="_blank" rel="noopener">
        <span class="doc-list__text">
          <span class="doc-list__title">${highlightHtml(row.title, query)}</span>
          ${snippet ? `<span class="doc-list__snippet">${highlightHtml(snippet, query)}</span>` : ''}
          <span class="doc-list__labels" data-labels></span>
        </span>
        <span class="doc-list__meta" title="${sort === 'created' ? 'Created' : 'Last modified'}">${esc(formatUpdated(date))}</span>
      </a>
      <span class="doc-list__actions">
        <button type="button" class="doc-list__action" data-move title="Move to folder" aria-label="Move ${esc(row.title)} to a folder" aria-haspopup="dialog"><i class="fa-solid fa-folder-tree" aria-hidden="true"></i></button>
        <button type="button" class="doc-list__action" data-tags title="Tags" aria-label="Tags for ${esc(row.title)}" aria-haspopup="dialog"><i class="fa-solid fa-tag" aria-hidden="true"></i></button>
        ${row.ref || row.place ? '' : `<button type="button" class="doc-list__action" data-rename title="Rename" aria-label="Rename ${esc(row.title)}"><i class="fa-solid fa-i-cursor" aria-hidden="true"></i></button>`}
        ${row.kind === 'image' || row.kind === 'private' ? `<button type="button" class="doc-list__action" data-download title="${row.kind === 'private' ? 'Unlock' : 'Download'}" aria-label="${row.kind === 'private' ? 'Unlock' : 'Download'} ${esc(row.title)}"><i class="fa-solid ${row.kind === 'private' ? 'fa-lock-open' : 'fa-download'}" aria-hidden="true"></i></button>` : row.ref && !kindOn[row.kind] ? '' : `<button type="button" class="doc-list__action" data-copy title="Make a copy" aria-label="Make a copy of ${esc(row.title)}"><i class="fa-solid fa-copy" aria-hidden="true"></i></button>`}
        ${canLock(row) ? `<button type="button" class="doc-list__action" data-lock title="Encrypt with a password" aria-label="Encrypt ${esc(row.title)} with a password" aria-haspopup="dialog"><i class="fa-solid fa-lock" aria-hidden="true"></i></button>` : ''}
        ${row.place ? '' : `<button type="button" class="doc-list__action doc-list__action--danger" data-delete title="${gives(row)}" aria-label="${gives(row)}: ${esc(row.title)}"><i class="fa-solid ${row.ref && row.ref.owner !== store.did ? 'fa-xmark' : 'fa-trash'}" aria-hidden="true"></i></button>`}
      </span>`;
    const labels = item.querySelector<HTMLElement>('[data-labels]')!;
    if (row.label) {
      const shared = document.createElement('span');
      shared.className = 'doc-list__shared';
      shared.textContent = row.label;
      labels.append(shared);
    }
    // The Documents and Sheets tabs say where each file is; inside a folder that's obvious.
    if (folder && view.tab !== 'folders') {
      const where = document.createElement('span');
      where.className = 'doc-list__folder';
      where.title = `In ${folderAncestors(folders, folder.rkey).map((f) => f.name).join(' › ')}`;
      where.textContent = folder.name;
      labels.append(where);
    }
    for (const key of row.tags) {
      const tag = tags.get(key);
      if (tag) labels.append(tagChip(tag));
    }
    if (!labels.childElementCount) labels.remove();
    if (layout === 'grid') {
      // Cards of every kind sit together, so each name says which it is.
      item.querySelector('.doc-list__title')!.insertAdjacentHTML('afterbegin', `<i class="fa-solid ${KIND_ICONS[row.kind]} doc-list__kind" aria-hidden="true"></i> `);
      item.querySelector<HTMLElement>('.doc-list__title')!.title = row.title;
      if (row.kind !== 'image' && row.kind !== 'private') item.querySelector('.doc-list__link')!.prepend(thumbs.for({ ...row, kind: row.kind }));
    }
    if (row.kind === 'private') {
      const link = item.querySelector<HTMLAnchorElement>('.doc-list__link')!;
      link.insertAdjacentHTML('afterbegin', '<span class="image-thumb" aria-hidden="true"><i class="fa-solid fa-lock"></i></span>');
      link.removeAttribute('target');
      link.setAttribute('role', 'button');
      for (const press of [link, item.querySelector('[data-download]')!]) press.addEventListener('click', (event) => { event.preventDefault(); void openPrivate(row).catch(showError); });
    }
    if (row.kind === 'image') {
      const link = item.querySelector<HTMLAnchorElement>('.doc-list__link')!;
      link.prepend(imageThumbs.for(row.rkey, imageFrom(row.record)));
      // It has no page of its own: it opens over this one.
      link.removeAttribute('target');
      link.setAttribute('role', 'button');
      link.addEventListener('click', (event) => { event.preventDefault(); void openImage(row).catch(showError); });
      item.querySelector<HTMLButtonElement>('[data-download]')!.addEventListener('click', (event) => {
        const button = event.currentTarget as HTMLButtonElement;
        const image = imageFrom(row.record);
        if (!image) { showError(new Error('This image is damaged and can\'t be opened.')); return; }
        button.disabled = true;
        void import('./images/transfer.ts').then(({ saveImage }) => saveImage(store, image)).catch(showError).finally(() => { button.disabled = false; });
      });
    }
    item.querySelector<HTMLElement>('[data-move]')!.addEventListener('click', (event) => {
      pickFolderFor(event.currentTarget as HTMLElement, row.folder, (folder) => {
        row.folder = folder;
        render();
        void saveRow(row);
      });
    });
    item.querySelector<HTMLElement>('[data-tags]')!.addEventListener('click', (event) => {
      showTagPicker(event.currentTarget as HTMLElement, {
        tags: () => [...tags.values()],
        selected: () => new Set(row.tags),
        onToggle: (key, on) => {
          row.tags = on ? [...row.tags.filter((t) => t !== key), key] : row.tags.filter((t) => t !== key);
          render();
          void saveRow(row);
        },
        onCreate: newTag,
        onError: showError,
      });
    });
    item.querySelector('[data-lock]')?.addEventListener('click', () => void lockRows(row.title, [row]).catch(showError));
    item.querySelector('[data-rename]')?.addEventListener('click', () => void rename(row));
    // Not there when its feature is off: the copy wouldn't be listed.
    item.querySelector('[data-copy]')?.addEventListener('click', (event) => void makeCopy(row, event.currentTarget as HTMLButtonElement));
    item.querySelector('[data-delete]')?.addEventListener('click', () => void remove(row, item));
    return item;
  };

  const folderItem = (folder: Folder) => {
    const item = document.createElement('li');
    item.className = 'folder-card';
    const inside = folderDescendants(folders, folder.rkey);
    const contained = rows.filter((row) => row.folder && inside.has(row.folder));
    const subCount = folderChildren(folders, folder.rkey).length;
    const detail = [subCount ? plural(subCount, 'folder') : '', ...(contained.length ? kindCounts(contained) : [plural(0, 'document')])].filter(Boolean).join(' · ');
    item.innerHTML = `
      <a class="folder-card__link" href="${folderPath(folder.rkey)}" data-nav>
        <span class="folder-card__text"><span class="folder-card__name">${esc(folder.name)}</span><span class="folder-card__meta">${esc(detail)}</span></span>
      </a>
      <span class="folder-card__actions">
        <button type="button" class="doc-list__action" data-move title="Move folder" aria-label="Move folder ${esc(folder.name)}" aria-haspopup="dialog"><i class="fa-solid fa-folder-tree" aria-hidden="true"></i></button>
        <button type="button" class="doc-list__action" data-rename title="Rename folder" aria-label="Rename folder ${esc(folder.name)}"><i class="fa-solid fa-i-cursor" aria-hidden="true"></i></button>
        ${contained.some(canLock) ? `<button type="button" class="doc-list__action" data-lock title="Encrypt what's in it" aria-label="Encrypt what's in ${esc(folder.name)} with a password" aria-haspopup="dialog"><i class="fa-solid fa-lock" aria-hidden="true"></i></button>` : ''}
        <button type="button" class="doc-list__action doc-list__action--danger" data-delete title="Delete folder" aria-label="Delete folder ${esc(folder.name)}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
      </span>`;
    item.querySelector<HTMLElement>('[data-move]')!.addEventListener('click', (event) => {
      pickFolderFor(event.currentTarget as HTMLElement, effectiveParent(folders, folder.rkey), (parent) => {
        const previous = folder.parent;
        folder.parent = parent;
        render();
        saveFolder(store, folder).catch((error) => { folder.parent = previous; render(); showError(error); });
      }, folderDescendants(folders, folder.rkey), 'Move folder to');
    });
    item.querySelector('[data-lock]')?.addEventListener('click', () => void lockRows(folder.name, contained, true).catch(showError));
    item.querySelector('[data-rename]')!.addEventListener('click', async () => {
      const name = (await promptDialog('Enter a new name.', folder.name, { title: 'Rename folder', confirmLabel: 'Rename' }))?.trim();
      if (!name || name === folder.name) return;
      const previous = folder.name;
      folder.name = name;
      render();
      saveFolder(store, folder).catch((error) => { folder.name = previous; render(); showError(error); });
    });
    item.querySelector('[data-delete]')!.addEventListener('click', () => void removeFolder(folder));
    return item;
  };

  const renderTagBar = () => {
    tagBar.replaceChildren();
    const all = sortByName([...tags.values()]);
    for (const key of [...tagFilter]) if (!tags.has(key)) tagFilter.delete(key);
    if (all.length) {
      const label = document.createElement('span');
      label.className = 'home__tags-label';
      label.textContent = 'Filter by tag:';
      tagBar.append(label);
    }
    for (const tag of all) {
      const on = tagFilter.has(tag.rkey);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tag-filter';
      button.setAttribute('aria-pressed', String(on));
      button.append(tagChip(tag));
      button.addEventListener('click', () => {
        if (on) tagFilter.delete(tag.rkey); else tagFilter.add(tag.rkey);
        render();
      });
      tagBar.append(button);
    }
    if (tagFilter.size) {
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'home__tags-link';
      clear.textContent = 'Clear';
      clear.addEventListener('click', () => { tagFilter.clear(); render(); });
      tagBar.append(clear);
    }
    const manage = document.createElement('button');
    manage.type = 'button';
    manage.className = 'home__tags-link home__tags-link--manage';
    manage.innerHTML = `<i class="fa-solid fa-${all.length ? 'pen' : 'tag'}" aria-hidden="true"></i> ${all.length ? 'Edit tags' : `Make tags to sort your ${KIND_NOUNS[TAB_KINDS[view.tab as keyof typeof TAB_KINDS] ?? 'document']}s`}`;
    manage.addEventListener('click', manageTags);
    tagBar.append(manage);
  };

  const renderCrumbs = (folder: string | undefined) => {
    crumbs.replaceChildren();
    const path = folderAncestors(folders, folder);
    const link = (label: string, href: string) => {
      const a = document.createElement('a');
      a.href = href;
      a.dataset.nav = '';
      a.textContent = label;
      return a;
    };
    crumbs.append(link('Folders', folderPath()));
    for (const step of path.slice(0, -1)) {
      crumbs.append(Object.assign(document.createElement('span'), { className: 'home__crumb-sep', textContent: '›' }));
      crumbs.append(link(step.name, folderPath(step.rkey)));
    }
  };

  const render = () => {
    root.querySelectorAll<HTMLElement>('[data-home-tab]').forEach((tab) => {
      const current = tab.dataset.homeTab === view.tab;
      tab.classList.toggle('is-current', current);
      if (current) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
      // On narrow screens the tab row scrolls; keep the current tab in sight.
      const nav = tab.parentElement;
      if (current && nav && nav.scrollWidth > nav.clientWidth) {
        const left = tab.offsetLeft - nav.offsetLeft;
        if (left < nav.scrollLeft || left + tab.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = left - 8;
      }
    });
    const query = parseQuery(search.value);
    const searching = query.terms.length > 0;
    // Folders match by name; documents by title or text, with a snippet.
    const matches = (name: string) => searchDocument(name, '', query) !== undefined;
    const snippets = new Map<Row, string>();
    const docMatches = (row: Row) => {
      const hit = searchDocument(row.title, searching ? textOf(row) : '', query);
      if (hit?.snippet) snippets.set(row, hit.snippet);
      return hit !== undefined;
    };
    let docs: Row[];
    let shownFolders: Folder[] = [];
    let empty: string;

    const forms = view.tab === 'forms';
    const all = view.tab === 'all';
    const tabKind: FileKind | undefined = TAB_KINDS[view.tab as keyof typeof TAB_KINDS];
    const appName = all ? 'AT Drive' : tabKind ? TAB_APPS[tabKind].name : APP_NAME;
    brand.href = tabKind && tabKind !== 'document' ? TAB_APPS[tabKind].home : APP_PATH;
    brand.querySelector('i')!.className = `fa-solid ${all ? 'fa-hard-drive' : KIND_ICONS[tabKind ?? 'document']}`;
    brand.querySelector('span')!.textContent = appName;
    search.placeholder = all ? 'Search your files' : tabKind ? `Search your ${KIND_NOUNS[tabKind]}s` : 'Search this folder';
    newDocButton.innerHTML = `<i class="fa-solid fa-plus" aria-hidden="true"></i> New ${KIND_NOUNS[tabKind ?? 'document']}`;
    // All files and Folders have dropdown menus in place of the single New and Import buttons.
    const menus = !tabKind;
    allActions.hidden = !menus;
    newDocButton.hidden = menus;
    uploadButton.hidden = !menus || !imagesOn;
    uploadPrivateButton.hidden = !menus || !privateOn;
    // Forms have nothing to import.
    importButton.hidden = menus || forms;
    if (!menus) closeMenus();
    importInput.accept = IMPORTS.filter(({ kind }) => (tabKind ? kind === tabKind : kindOn[kind])).map(({ accept }) => accept).join(',');
    importButton.title = view.tab === 'sheets' ? 'Import a CSV or Excel (.xlsx) file as a new spreadsheet'
      : view.tab === 'decks' ? 'Import a PowerPoint (.pptx) file as a new presentation'
        : 'Import a Markdown (.md) or Word (.docx) file as a new document';

    if (view.tab === 'all') {
      document.title = appName;
      heading.textContent = 'All files';
      crumbs.hidden = true;
      newFolderButton.hidden = false;
      tagBar.hidden = !loaded;
      renderTagBar();
      shownFolders = folderChildren(folders, undefined).filter((f) => matches(f.name));
      // Images in a folder would bury everything else, so they're listed here
      // only when they're looked for.
      const looking = searching || tagFilter.size > 0;
      docs = rows.filter((row) => (looking || row.kind !== 'image' || !row.folder || !folders.has(row.folder))
        && [...tagFilter].every((key) => row.tags.includes(key)) && docMatches(row));
      empty = !rows.length && !folders.size ? `You have nothing here yet. Start a new ${listOf(nouns)}.`
        : searching ? `Nothing matches “${search.value.trim()}”${tagFilter.size ? ' with those tags' : ''}.`
          : tagFilter.size ? 'No files have all of those tags.' : '';
    } else if (view.tab !== 'folders') {
      const kind = tabKind!;
      const noun = `${KIND_NOUNS[kind]}s`;
      document.title = appName;
      heading.textContent = `Your ${noun}`;
      crumbs.hidden = true;
      newFolderButton.hidden = true;
      tagBar.hidden = !loaded;
      renderTagBar();
      const ofKind = rows.filter((row) => row.kind === kind);
      docs = ofKind.filter((row) => [...tagFilter].every((key) => row.tags.includes(key)) && docMatches(row));
      empty = !ofKind.length ? `You have no ${noun} yet. Start a new one.`
        : searching ? `No ${noun} match “${search.value.trim()}”${tagFilter.size ? ' with those tags' : ''}.`
          : `No ${noun} have all of those tags.`;
    } else {
      const folder = currentFolder();
      const missing = view.folder && loaded && !folder;
      heading.textContent = folder ? folders.get(folder)!.name : 'Folders';
      document.title = folder ? `${folders.get(folder)!.name} – ${APP_NAME}` : `Folders – ${APP_NAME}`;
      crumbs.hidden = !folder;
      if (folder) renderCrumbs(folder);
      newFolderButton.hidden = false;
      tagBar.hidden = true;
      shownFolders = folderChildren(folders, folder).filter((f) => matches(f.name));
      // The top level lists the documents that aren't in any (existing) folder.
      docs = rows.filter((row) => (folder ? row.folder === folder : !row.folder || !folders.has(row.folder))
        && docMatches(row));
      empty = missing ? 'That folder no longer exists.'
        : searching ? `Nothing here matches “${search.value.trim()}”.`
          : folder ? `This folder is empty. Move ${plurals} here with the folder button on one, or start a new one.`
            : !folders.size ? `You have no folders yet. Make one to sort your ${plurals}.` : '';
    }

    thumbs.reset();
    imageThumbs.reset();
    shownRows = docs;
    folderGrid.replaceChildren(...shownFolders.map(folderItem));
    folderGrid.hidden = !shownFolders.length;
    list.replaceChildren(...sortRows(docs, sort).map((row) => docItem(row, query, snippets.get(row))));
    list.hidden = !docs.length;
    if (!loaded) return;
    status.textContent = notice || (docs.length || shownFolders.length ? '' : empty);
  };
  search.addEventListener('input', () => { notice = ''; render(); });

  // --- Document actions ---
  const rename = async (row: Row) => {
    if (row.kind === 'sheet') { await renameSheet(row); return; }
    if (row.kind === 'form') { await renameForm(row); return; }
    if (row.kind === 'deck') { await renameDeck(row); return; }
    if (row.kind === 'image' || row.kind === 'private') { await renameUpload(row, row.kind); return; }
    const name = await promptDialog('Enter a new name.', row.title === 'Untitled document' ? '' : row.title, { title: 'Rename document', confirmLabel: 'Rename' });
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
      // A shared document's public copy carries the title too.
      const sharedError = await renameShared(row.rkey, title || 'Untitled', record.updatedAt);
      if (sharedError) notice = `Renamed, but the shared copy still has the old title: ${sharedError}`;
      render();
    } catch (error) {
      showError(error);
    }
  };

  const renameSheet = async (row: Row) => {
    const name = await promptDialog('Enter a new name.', row.title === 'Untitled spreadsheet' ? '' : row.title, { title: 'Rename spreadsheet', confirmLabel: 'Rename' });
    if (name === null) return;
    const title = name.trim();
    try {
      const updatedAt = new Date().toISOString();
      const record = await store.patchSheet(row.rkey, { title, updatedAt });
      try { localStorage.removeItem(backupKeyOf(store.did, row)); } catch { /* best effort */ }
      row.title = title || 'Untitled spreadsheet';
      row.record = record;
      row.updatedAt = updatedAt;
      let sharedError = '';
      try {
        const existing = await store.getShare(row.rkey, 'sheet');
        if (existing) await store.putShare(row.rkey, { ...existing, title, updatedAt }, 'sheet');
      } catch (error) {
        sharedError = error instanceof PermissionError ? '' : errorMessage(error);
      }
      if (sharedError) notice = `Renamed, but the shared copy still has the old title: ${sharedError}`;
      render();
    } catch (error) {
      showError(error);
    }
  };

  const renameDeck = async (row: Row) => {
    const name = await promptDialog('Enter a new name.', row.title === UNTITLED_DECK ? '' : row.title, { title: 'Rename presentation', confirmLabel: 'Rename' });
    if (name === null) return;
    const title = name.trim();
    try {
      const updatedAt = new Date().toISOString();
      const record = await store.patchDeck(row.rkey, { title, updatedAt });
      try { localStorage.removeItem(backupKeyOf(store.did, row)); } catch { /* best effort */ }
      row.title = title || UNTITLED_DECK;
      row.record = record;
      row.updatedAt = updatedAt;
      try {
        const existing = await store.getShare(row.rkey, 'deck');
        if (existing) await store.putShare(row.rkey, { ...existing, title, updatedAt }, 'deck');
      } catch (error) {
        if (!(error instanceof PermissionError)) notice = `Renamed, but the shared copy still has the old title: ${errorMessage(error)}`;
      }
      render();
    } catch (error) {
      showError(error);
    }
  };

  const renameUpload = async (row: Row, kind: 'image' | 'private') => {
    const name = (await promptDialog('Enter a new name.', row.title, { title: `Rename ${NOUNS[kind]}`, confirmLabel: 'Rename' }))?.trim();
    if (!name || name === row.title) return;
    try {
      const patch = { name: name.slice(0, 255), updatedAt: new Date().toISOString() };
      const record = await (kind === 'image' ? store.patchImage(row.rkey, patch) : store.patchPrivateFile(row.rkey, patch));
      Object.assign(row, ROW_FROM[kind]({ rkey: row.rkey, value: record }));
      render();
    } catch (error) {
      showError(error);
    }
  };

  const renameForm = async (row: Row) => {
    const name = await promptDialog('Enter a new name.', row.title === 'Untitled form' ? '' : row.title, { title: 'Rename form', confirmLabel: 'Rename' });
    if (name === null) return;
    const title = name.trim();
    try {
      const updatedAt = new Date().toISOString();
      const record = await store.patchForm(row.rkey, { title, updatedAt });
      try { localStorage.removeItem(backupKeyOf(store.did, row)); } catch { /* best effort */ }
      row.title = title || 'Untitled form';
      row.record = record;
      row.updatedAt = updatedAt;
      // A published form's questions carry the title too.
      if (record.published) {
        try {
          // One that's held (forms/versions.ts) keeps everything else it has.
          const live = record.held === true ? await store.formSpaces().getQuestions(store.did, row.rkey) : record;
          await store.formSpaces().putQuestions(row.rkey, {
            updatedAt, title, description: live.description ?? '', items: live.items ?? [], settings: live.settings ?? {},
          });
        } catch (error) {
          notice = `Renamed, but people answering the form still see the old title: ${errorMessage(error)}`;
        }
      }
      render();
    } catch (error) {
      showError(error);
    }
  };

  // Retitles the public copy, if the document is shared. Returns why it
  // couldn't, if it couldn't. Without the sharing permission nothing can be
  // shared, so there's nothing to update.
  const renameShared = async (rkey: string, title: string, now: string) => {
    try {
      const existing = await store.getShare(rkey);
      if (!existing) return '';
      const document = existing.document && typeof existing.document === 'object' ? existing.document as Record<string, unknown> : {};
      await store.putShare(rkey, { ...existing, title, document: { ...document, title }, updatedAt: now });
      return '';
    } catch (error) {
      return error instanceof PermissionError ? '' : errorMessage(error);
    }
  };

  const makeCopy = async (row: Row, button: HTMLButtonElement) => {
    button.disabled = true;
    try {
      const rkey = createTid();
      const now = new Date().toISOString();
      if (row.kind === 'sheet') {
        const { folder, tags } = row;
        const { form: _form, ...latest } = (row.ref ? await (await import('./groups/listed.ts')).takeCopy(store, row.ref) : await store.getSheet(row.rkey)) || row.record;
        const record = { ...latest, ...(row.ref ? { folder, ...(tags.length ? { tags } : {}) } : {}), createdAt: now, updatedAt: now, title: `Copy of ${row.title}` };
        await store.putSheet(rkey, record);
        rows.unshift(sheetRowFrom({ rkey, value: record }));
      } else if (row.kind === 'form') {
        // Only the questions and settings: never the link or the responses.
        const place = listedPlace(row);
        const latest = (place ? await (await import('./groups/listed.ts')).takeCopy(store, place) : await store.getForm(row.rkey)) || row.record;
        const { folder, tags } = row;
        const record = copyOfForm(place ? { ...latest, ...(folder ? { folder } : {}), ...(tags.length ? { tags } : {}) } : latest, now, `Copy of ${row.title}`);
        await store.putForm(rkey, record);
        rows.unshift(formRowFrom({ rkey, value: record }));
      } else if (row.kind === 'deck') {
        const { folder, tags } = row;
        const latest = (row.ref ? await (await import('./groups/listed.ts')).takeCopy(store, row.ref) : await store.getDeck(row.rkey)) || row.record;
        const record = { ...latest, ...(row.ref ? { ...(folder ? { folder } : {}), ...(tags.length ? { tags } : {}) } : {}), createdAt: now, updatedAt: now, title: `Copy of ${row.title}` };
        await store.putDeck(rkey, record);
        rows.unshift(deckRowFrom({ rkey, value: record }));
      } else {
        const latest = (row.ref ? await (await import('./groups/listed.ts')).takeCopy(store, row.ref) : await store.getDocument(row.rkey)) || row.record;
        const { folder, tags } = row;
        const record = copyOfRecord(row.ref ? { ...latest, folder, ...(tags.length ? { tags } : {}) } : latest, now);
        await store.putDocument(rkey, record);
        rows.unshift(rowFrom({ rkey, value: record }));
      }
      notice = '';
      render();
      const item = list.querySelector<HTMLElement>(`[data-kind="${row.kind}"][data-rkey="${CSS.escape(rkey)}"]`);
      item?.classList.add('is-new');
      item?.scrollIntoView({ block: 'nearest' });
      item?.querySelector<HTMLElement>('.doc-list__link')?.focus({ preventScroll: true });
    } catch (error) {
      showError(error);
    } finally {
      button.disabled = false;
    }
  };

  const remove = async (row: Row, item: HTMLElement) => {
    if (row.ref && row.ref.owner !== store.did) {
      if (!await confirmDialog('It stays as it is for everyone else. You can open it again with its link.', { title: `Remove “${row.title}” from your list?`, confirmLabel: 'Remove' })) return;
      await store.deleteGroupRef(row.rkey).then(() => { rows = rows.filter((other) => other !== row); render(); }, showError);
      return;
    }
    const question = row.ref ? `This deletes it, ${row.kind === 'form' ? 'its link, its responses and its version history' : 'with its version history'}, for everyone it's shared with. This cannot be undone.` : row.kind === 'form'
      ? `${row.record.published ? 'Its link stops working and its responses can no longer be read here. A linked spreadsheet is kept. ' : ''}This also deletes its version history. This cannot be undone.`
      : row.kind === 'image' || row.kind === 'private' ? 'This cannot be undone.' : 'This also deletes its version history. This cannot be undone.';
    if (!await confirmDialog(question, { title: `Delete “${row.title}”?`, confirmLabel: 'Delete', danger: true })) return;
    item.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    try {
      if (row.ref) await (await import('./groups/shareDocument.ts')).deleteSharedDocument(store, row.ref);
      else if (row.kind === 'sheet') await store.deleteSheet(row.rkey);
      else if (row.kind === 'form') await store.deleteForm(row.rkey);
      else if (row.kind === 'deck') await store.deleteDeck(row.rkey);
      else if (row.kind === 'image') await store.deleteImage(row.rkey);
      else if (row.kind === 'private') await store.deletePrivateFile(row.rkey);
      else await store.deleteDocument(row.rkey);
      try { localStorage.removeItem(backupKeyOf(store.did, row)); } catch { /* best effort */ }
      rows = rows.filter((other) => other !== row);
      render();
    } catch (error) {
      showError(error);
      item.querySelectorAll('button').forEach((button) => { button.disabled = false; });
    }
  };

  // Deleting a folder keeps what's in it: its documents and folders move up
  // to the folder it was in.
  const removeFolder = async (folder: Folder) => {
    const parent = effectiveParent(folders, folder.rkey);
    const where = parent ? `“${folders.get(parent)!.name}”` : 'the top level';
    const docs = rows.filter((row) => row.folder === folder.rkey);
    const subfolders = folderChildren(folders, folder.rkey);
    const parts = [subfolders.length ? plural(subfolders.length, 'folder') : '', ...kindCounts(docs)].filter(Boolean);
    const contents = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('');
    if (!await confirmDialog(contents ? `Its ${contents} will move to ${where}.` : 'The folder is empty.', { title: `Delete the folder “${folder.name}”?`, confirmLabel: 'Delete folder', danger: true })) return;
    try {
      for (const child of subfolders) child.parent = parent;
      await Promise.all(subfolders.map((child) => saveFolder(store, child)));
      for (const row of docs) row.folder = parent;
      await Promise.all(docs.map(saveRow));
      await store.deleteFolder(folder.rkey);
      folders.delete(folder.rkey);
      if (view.tab === 'folders' && view.folder === folder.rkey) go(folderPath(parent));
      else render();
    } catch (error) {
      showError(error);
      render();
    }
  };

  // --- Load ---
  // Each shared file is in a space of its own, so they come after the rest.
  const readShared = async (shared: Row[]) => {
    const before = listed();
    const { readListed } = await import('./groups/listed.ts');
    await eachOf(shared, async (row) => {
      try {
        const { record, label, imageUrl } = await readListed(store, listedPlace(row)!);
        Object.assign(row, { label: row.place ? 'In a group' : label, imageUrl });
        if (record) { const { title, updatedAt } = ROW_FROM[row.kind]({ rkey: row.rkey, value: record }); Object.assign(row, { record, title, updatedAt }); }
      } catch { /* its name is still there to open it by */ }
    });
    if (listed() !== before) render();
  };
  // Everything the lists show, to tell whether reading them again changed any.
  const listed = () => JSON.stringify([
    rows.map(({ kind, rkey, title, updatedAt, folder, tags: its, label, record }) => [kind, rkey, title, updatedAt, folder, its, label, record.published]),
    [...folders.values()], [...tags.values()],
  ]);
  // Those already listed stay the same objects, as something may be happening
  // to one (it's being renamed, say) while the lists are read again.
  const keepEach = <T extends { rkey: string }>(kept: Map<string, T>, found: T[]) => {
    const old = new Map(kept);
    kept.clear();
    for (const one of found) kept.set(one.rkey, Object.assign(old.get(one.rkey) ?? one, one));
  };
  const keepRows = (found: Row[]) => {
    const keyOf = (row: Row) => `${row.kind} ${row.rkey} ${row.ref ? 'shared' : row.place ? 'group' : ''}`;
    const old = new Map(rows.map((row) => [keyOf(row), row]));
    return found.map((row) => {
      const kept = old.get(keyOf(row));
      if (!kept) return row;
      // What's known of one that's elsewhere stays until it has been read.
      const { folder, tags: its, ref, place } = row;
      return Object.assign(kept, listedPlace(row) ? { folder, tags: its, ref, place } : row);
    });
  };
  let loads = 0;
  const load = async (): Promise<void> => {
    loads += 1;
    const run = loads, changes = store.changes, before = loaded ? listed() : '';
    // What can't be read again stays as it was.
    const failed = new Set<Kind | 'shared'>();
    const couldnt = (what: Kind | 'shared', words: string, error: unknown) => { failed.add(what); notice = `${words} couldn't load: ${errorMessage(error)}`; return []; };
    try {
      // Spreadsheets, folders and tags are extras: if they can't load, the documents still do.
      const [docs, sheetRecords, formRecords, deckRecords, imageRecords, privateRecords, folderRecords, tagRecords, refs] = await Promise.all([
        store.listDocuments(),
        !sheetsOn ? [] : store.listSheets().catch((error) => couldnt('sheet', 'Spreadsheets', error)),
        !formsOn ? [] : store.listOwnForms().catch((error) => {
          // Everyone has Forms, whether or not their sign-in is from before it.
          // That's only worth saying to someone who came for them.
          if (!(error instanceof PermissionError) || view.tab === 'forms') notice = `Forms couldn't load: ${errorMessage(error)}`;
          failed.add('form');
          return [];
        }),
        !decksOn ? [] : store.listDecks().catch((error) => couldnt('deck', 'Presentations', error)),
        !imagesOn ? [] : store.listImages().catch((error) => couldnt('image', 'Images', error)),
        !privateOn ? [] : store.listPrivateFiles().catch((error) => couldnt('private', 'Private files', error)),
        store.listFolders().catch((error) => { notice = `Folders couldn't load: ${errorMessage(error)}`; return undefined; }),
        store.listTags().catch((error) => { notice = `Tags couldn't load: ${errorMessage(error)}`; return undefined; }),
        listRefs(store).catch((error) => couldnt('shared', 'Files shared with people', error)),
      ]);
      if (run !== loads) return;
      // Something was changed here meanwhile, and this may be from before it.
      if (loaded && changes !== store.changes) { await load(); return; }
      if (folderRecords) keepEach(folders, folderRecords.map(folderFrom));
      if (tagRecords) keepEach(tags, tagRecords.map(tagFrom));
      const refRows = refs.filter((ref) => ref.document).map(sharedRowFrom);
      // One shared with people one by one has an entry of its own.
      const formRows = formRecords.map(formRowFrom).filter(({ place }) => !place?.shared);
      const shared = [...refRows, ...formRows.filter(({ place }) => place)];
      rows = keepRows([...docs.map(rowFrom), ...sheetRecords.map(sheetRowFrom), ...deckRecords.map(deckRowFrom), ...imageRecords.map(imageRowFrom), ...privateRecords.map(privateRowFrom), ...formRows, ...refRows]).concat(rows.filter((row) => failed.has(row.ref ? 'shared' : row.kind))).sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
      if (!loaded || notice || listed() !== before) { loaded = true; render(); }
      if (shared.length) void readShared(rows.filter(listedPlace));
    } catch (error) {
      if (run !== loads) return;
      loaded = true;
      render();
      showError(error);
    }
  };
  onMount(() => {
    const was = page;
    search.value = '';
    show();
    // From another list, show() has done this.
    if (was === page && loaded) { void showParts(); void load(); }
  });
  render();
  // The Templates row is in the HTML of the Documents, Sheets, Forms and Decks pages,
  // which says what kind it shows. It loads by itself, so the files never wait
  // for it.
  void showParts();
  await load();
  // What the other tabs need, so they open whole.
  for (const id of ['all', 'docs', 'folders', 'sheets', 'forms', 'decks'] as const) {
    if (id === 'all' || id === 'folders' || kindOn[TAB_KINDS[id === 'docs' ? 'documents' : id]]) void partsOf(id).catch(() => { /* asked for again when it's opened */ });
  }
  // Back from a document can show this page just as it was left, from the
  // browser's memory: list again, since titles and dates may have changed.
  window.addEventListener('pageshow', (event) => { if (event.persisted) void load(); });
}
