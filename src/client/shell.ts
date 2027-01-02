import { isFileList, pageFor, type PageId } from '../shared/pages.ts';
import { confirmDialog } from './dialog.ts';
import { pageHtml } from './pageHtml.ts';
import { goWith, liveOn, PageLife, pageLife } from './pageLife.ts';

// Goes between the file lists, Groups, a group, Settings and the editors without
// a page load. Each has an #app of its own, from its own HTML file. The file
// lists' is kept while another is shown, so they're back at once (home.ts goes
// between those itself); the others are filled in afresh, from what's already
// known, and end when they're left (pageLife.ts).
//
// Every other page is loaded. So are these, when something here isn't as it
// should be: an editor that's still opening, or a newer version of the app.

const EDITORS: PageId[] = ['document', 'sheet', 'form', 'deck', 'group-document', 'group-sheet', 'group-form', 'group-deck'];
export const isEditor = (id: PageId | undefined) => id !== undefined && EDITORS.includes(id);
export const inShell = (id: PageId | undefined) => isFileList(id) || id === 'groups' || id === 'group' || id === 'settings' || isEditor(id);

type Shell = {
  // The page's #app, now in the document, to fill in.
  mount: (page: PageId, root: HTMLElement) => Promise<void>;
  // Whether it can be shown from here, or has to be loaded.
  may: (page: PageId, pathname: string) => boolean;
  // The file lists are shown again.
  back: () => void;
  // Someone may be about to open this.
  soon: (page: PageId) => void;
};

type View = { page: PageId; root: HTMLElement; title: string; icon?: string; top: number; body: string; life: PageLife };
const iconLink = () => document.querySelector('link[rel="icon"]');

let shown: PageId | undefined;
// The page that's on screen, whichever was loaded.
export const pageShown = () => shown;

let go = (path: string): void => { window.location.assign(path); };
// Shows a path of the app: here if it can, or by loading it.
export const goTo = (path: string) => go(path);

export async function startShell(first: PageId, shell: Shell) {
  const viewOf = (page: PageId): View => ({
    page, root: document.getElementById('app')!, title: document.title, icon: iconLink()?.getAttribute('href') ?? undefined, top: window.scrollY, body: document.body.className, life: pageLife(),
  });
  let now = viewOf(first);
  shown = first;
  let address = window.location.pathname;
  let lists: View | undefined;
  let run = 0;

  // What's open over the page belongs to the page.
  const closeAll = () => {
    document.querySelectorAll('dialog[open]').forEach((dialog) => (dialog as HTMLDialogElement).close());
    document.querySelectorAll('.org-pop').forEach((panel) => panel.remove());
  };
  const start = async (page: PageId, root: HTMLElement, life: PageLife) => {
    try { await shell.mount(page, root); } finally { life.settled = true; }
  };

  // `to`: where to, unless the address already says so (Back and Forward).
  // False when the person chose to stay.
  const show = async (page: PageId, to?: URL): Promise<void> => {
    run += 1;
    const mine = run;
    const path = window.location.pathname;
    const moved = () => mine !== run || window.location.pathname !== path;
    const html = isFileList(page) && lists ? undefined : await pageHtml(page);
    // Somewhere else was picked meanwhile.
    if (moved()) return;
    if (isEditor(now.page)) {
      const ready = await now.life.ready();
      if (moved()) return;
      if (!ready && !await confirmDialog('Your latest changes aren\'t saved. They\'re kept in this browser for now.', { title: 'Leave anyway?', confirmLabel: 'Leave', cancelLabel: 'Stay', danger: true })) {
        if (!to && !moved()) window.history.pushState(null, '', address);
        return;
      }
      if (moved()) return;
    }
    // A newer version is ready. An editor can wait: it may be handed a file.
    if (outdated && !isEditor(page)) { if (to) window.location.assign(to); else window.location.reload(); return; }
    closeAll();
    if (isFileList(now.page)) lists = { ...viewOf(now.page), root: now.root, life: now.life }; else now.life.end();
    if (to) window.history.pushState(null, '', to);
    address = window.location.pathname;

    let root: HTMLElement;
    if (html) {
      root = document.importNode(html.getElementById('app')!, true);
      for (const template of html.querySelectorAll('template[id]')) {
        if (!template.id.startsWith('feature-off') && !document.getElementById(template.id)) document.body.append(document.importNode(template, true));
      }
    } else root = lists!.root;
    const { title, body, icon } = html ? { title: html.title, body: html.body.className, icon: html.querySelector('link[rel="icon"]')?.getAttribute('href') } : lists!;
    document.title = title;
    document.body.className = body;
    if (icon) iconLink()?.setAttribute('href', icon);
    document.getElementById('app')!.replaceWith(root);
    const life = html ? new PageLife() : lists!.life;
    liveOn(life);
    now = { ...viewOf(page), root, life };
    shown = page;
    if (!html) shell.back();
    window.scrollTo(0, !to && !html ? lists!.top : 0);
    // As a page load would, reading starts at the top.
    const heading = root.querySelector<HTMLElement>('h1');
    if (heading && (document.activeElement === document.body || !document.activeElement)) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    document.dispatchEvent(new Event('docs:page'));
    // One that can't be opened this way says why once it's loaded.
    if (html) await start(page, root, life).catch((error: unknown) => { console.error(error); life.reload(); });
  };
  // Whether the page that's shown can be left, and that one shown, without a load.
  const can = (url: URL, page = pageFor(url.pathname)): page is PageId =>
    Boolean(page) && url.origin === window.location.origin && inShell(page) && shell.may(page!, url.pathname)
    && (!isEditor(now.page) || now.life.settled);

  go = (path) => {
    const url = new URL(path, window.location.href);
    const page = pageFor(url.pathname);
    // Opened again from the start, as when a file is shared from its editor.
    if (!can(url, page) || (isEditor(page) && url.pathname === address)) { window.location.assign(path); return; }
    if (url.href === window.location.href) return;
    show(page, url).catch(() => window.location.assign(path));
  };
  goWith(go);

  const linkOf = (event: Event) => {
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
    // Links in text that's being written are edited, not followed.
    return !link || link.target || link.hasAttribute('download') || link.isContentEditable || link.origin !== window.location.origin ? undefined : link;
  };
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = linkOf(event);
    // Within the page: the browser goes there.
    if (!link || (link.pathname === window.location.pathname && (link.hash || isEditor(now.page))) || !can(new URL(link.href))) return;
    event.preventDefault();
    go(link.href);
  });
  for (const type of ['pointerover', 'focusin', 'touchstart']) {
    document.addEventListener(type, (event) => {
      const link = linkOf(event);
      const page = link && pageFor(link.pathname);
      if (page && page !== now.page && inShell(page)) shell.soon(page);
    }, { passive: true });
  }
  window.addEventListener('popstate', () => {
    const url = new URL(window.location.href);
    const page = pageFor(url.pathname);
    if (!page) return;
    // home.ts does this itself, and only the hash changing isn't a page.
    if (isFileList(page) && isFileList(now.page)) { address = url.pathname; run += 1; return; }
    if (url.pathname === address) { run += 1; return; }
    if (can(url, page)) show(page).catch(() => window.location.reload()); else window.location.reload();
  });
  await start(first, now.root, now.life);
}

// A newer version of the app is ready (keep.ts), so the next page is loaded to
// move over to it.
let outdated = false;
export const loadNext = () => { outdated = true; };
