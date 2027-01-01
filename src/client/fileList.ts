import { deckSearchText } from './decks/model.ts';
import { formSearchText } from './forms/model.ts';
import { documentText } from './search.ts';
import { unpackedWorkbook } from '../shared/packedSheet.ts';

// What the file lists share: your own (home.ts) and a group's (groups/pages.ts).
// The order and the view someone picks are the same in both.

type Kind = 'document' | 'sheet' | 'form' | 'deck' | 'image' | 'private';
type Listed = { kind: Kind; title: string; updatedAt: string; record: Record<string, unknown> };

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

export const formatUpdated = (iso: string) => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

// How the document lists are ordered; the choice is remembered in this browser.
const SORTS = {
  updated: 'Last modified',
  title: 'Title',
  created: 'Date created',
} as const;
export type SortKey = keyof typeof SORTS;
const SORT_PREF_KEY = 'docs:home-sort';
const savedSort = (): SortKey => {
  try {
    const value = localStorage.getItem(SORT_PREF_KEY);
    return value && value in SORTS ? value as SortKey : 'updated';
  } catch { return 'updated'; }
};
// A list of names, or a grid of cards with a picture of each file; remembered
// in this browser like the order.
export type Layout = 'list' | 'grid';
const LAYOUT_PREF_KEY = 'docs:home-layout';
const savedLayout = (): Layout => {
  try { return localStorage.getItem(LAYOUT_PREF_KEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; }
};
export const KIND_ICONS: Record<Kind, string> = { document: 'fa-file-lines', sheet: 'fa-table', form: 'fa-clipboard-list', deck: 'fa-person-chalkboard', image: 'fa-image', private: 'fa-file-shield' };
const time = (iso: unknown) => (typeof iso === 'string' ? Date.parse(iso) || 0 : 0);
const titleOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const sortRows = <T extends Listed>(rows: T[], sort: SortKey): T[] => [...rows].sort(
  sort === 'title' ? (a, b) => titleOrder.compare(a.title, b.title) || time(b.updatedAt) - time(a.updatedAt)
    : sort === 'created' ? (a, b) => (time(b.record.createdAt) || time(b.updatedAt)) - (time(a.record.createdAt) || time(a.updatedAt))
      : (a, b) => time(b.updatedAt) - time(a.updatedAt),
);

// A document's or spreadsheet's text for search, worked out once per saved version of it.
const textCache = new WeakMap<Record<string, unknown>, string>();
export const textOf = (row: Listed) => {
  let text = textCache.get(row.record);
  if (text === undefined) {
    text = row.kind === 'sheet' ? sheetText(row.record.workbook) : row.kind === 'form' ? formSearchText(row.record) : row.kind === 'deck' ? deckSearchText(row.record.deck) : row.kind === 'image' || row.kind === 'private' ? '' : documentText(row.record.document);
    textCache.set(row.record, text);
  }
  return text;
};

// The List or Grid and order controls above a list. `changed` draws it again.
export function wireOrder(root: HTMLElement, list: HTMLElement, changed: () => void) {
  const order = {
    sort: savedSort(), layout: savedLayout(),
    // What's picked now, which may have been on another page.
    again() { order.sort = savedSort(); order.layout = savedLayout(); show(); },
  };
  const sortSelect = root.querySelector<HTMLSelectElement>('[data-home-sort]')!;
  sortSelect.addEventListener('change', () => {
    order.sort = sortSelect.value in SORTS ? sortSelect.value as SortKey : 'updated';
    try { localStorage.setItem(SORT_PREF_KEY, order.sort); } catch { /* best effort */ }
    changed();
  });
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-home-layout]');
  const show = () => {
    sortSelect.value = order.sort;
    buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.homeLayout === order.layout)));
    list.classList.toggle('doc-list--grid', order.layout === 'grid');
  };
  show();
  buttons.forEach((button) => button.addEventListener('click', () => {
    order.layout = button.dataset.homeLayout === 'grid' ? 'grid' : 'list';
    try { localStorage.setItem(LAYOUT_PREF_KEY, order.layout); } catch { /* best effort */ }
    show();
    changed();
  }));
  return order;
}

const closeIn = (within: ParentNode) => {
  within.querySelectorAll<HTMLElement>('[data-menu-button]').forEach((button) => {
    (button.nextElementSibling as HTMLElement).hidden = true;
    button.setAttribute('aria-expanded', 'false');
  });
};
// A click elsewhere closes them. Said once: a group's page is made afresh each
// time it's opened (shell.ts).
let listening = false;

// The New and Import (or Move in) menus. Gives back what closes them.
export function wireMenus(actions: HTMLElement) {
  const closeMenus = () => closeIn(actions);
  actions.querySelectorAll<HTMLButtonElement>('[data-menu-button]').forEach((button) => {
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
  if (!listening) document.addEventListener('click', () => closeIn(document));
  listening = true;
  actions.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { closeMenus(); actions.querySelector<HTMLElement>('[data-menu-button]:focus, [data-menu-button]')?.focus(); }
  });
  return closeMenus;
}

// On narrow screens the tab row scrolls; keep the current tab in sight.
export function showTab(tab: HTMLElement) {
  const nav = tab.parentElement;
  if (!nav || nav.scrollWidth <= nav.clientWidth) return;
  const left = tab.offsetLeft - nav.offsetLeft;
  if (left < nav.scrollLeft || left + tab.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = left - 8;
}
