import { isFileList, pageFor, type PageId } from '../shared/pages.ts';
import { pageHtml } from './pageHtml.ts';

// Goes between the file lists, Groups, a group and Settings without a page
// load. Each has an #app of its own, from its own HTML file. The file lists'
// is kept while another is shown, so they're back at once (home.ts goes between
// those itself); the others are filled in afresh, from what's already known.
//
// Every other page is loaded, as the editors can't be taken down again.

export const inShell = (id: PageId | undefined) => isFileList(id) || id === 'groups' || id === 'group' || id === 'settings';

type Shell = {
  // The page's #app, now in the document, to fill in.
  mount: (page: PageId, root: HTMLElement) => Promise<void>;
  // Whether it can be shown from here, or has to be loaded.
  may: (page: PageId) => boolean;
  // The file lists are shown again.
  back: () => void;
};

let shell: Shell | undefined;
// Something that can't be taken down has been put on this page.
export const leaveShell = () => { shell = undefined; };

type View = { page: PageId; root: HTMLElement; title: string; icon?: string; top: number };
const iconLink = () => document.querySelector('link[rel="icon"]');

// Shows a path of the app: here if it can, or by loading it.
let go = (path: string): void => { window.location.assign(path); };
export const goTo = (path: string) => go(path);

export function startShell(first: PageId, options: Shell) {
  shell = options;
  const viewOf = (page: PageId): View => ({ page, root: document.getElementById('app')!, title: document.title, icon: iconLink()?.getAttribute('href') ?? undefined, top: window.scrollY });
  let shown = viewOf(first);
  let address = window.location.pathname;
  let lists: View | undefined;
  let run = 0;

  // What's open over the page belongs to the page.
  const closeAll = () => {
    document.querySelectorAll('dialog[open]').forEach((dialog) => (dialog as HTMLDialogElement).close());
    document.querySelectorAll('.org-pop').forEach((panel) => panel.remove());
  };

  const show = async (page: PageId, again: boolean) => {
    run += 1;
    const now = run;
    address = window.location.pathname;
    const html = isFileList(page) && lists ? undefined : await pageHtml(page);
    // Somewhere else was picked meanwhile.
    if (now !== run || !shell || window.location.pathname !== address) return;
    if (isFileList(shown.page)) lists = { ...viewOf(shown.page), root: shown.root };
    closeAll();
    let root: HTMLElement;
    if (html) {
      root = document.importNode(html.getElementById('app')!, true);
      for (const template of html.querySelectorAll('template[id]')) {
        if (template.id !== 'feature-off' && !document.getElementById(template.id)) document.body.append(document.importNode(template, true));
      }
      document.title = html.title;
    } else {
      root = lists!.root;
      document.title = lists!.title;
    }
    const icon = html ? html.querySelector('link[rel="icon"]')?.getAttribute('href') : lists!.icon;
    if (icon) iconLink()?.setAttribute('href', icon);
    document.getElementById('app')!.replaceWith(root);
    shown = { ...viewOf(page), root };
    if (!html) shell.back();
    window.scrollTo(0, again && !html ? lists!.top : 0);
    // As a page load would, reading starts at the top.
    const heading = root.querySelector<HTMLElement>('h1');
    if (heading && (document.activeElement === document.body || !document.activeElement)) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    document.dispatchEvent(new Event('docs:page'));
    if (html) await shell.mount(page, root);
  };
  const open = (page: PageId, again: boolean) => { show(page, again).catch(() => window.location.reload()); };

  go = (path) => {
    const url = new URL(path, window.location.href);
    const page = pageFor(url.pathname);
    if (!shell || !page || !inShell(page) || !shell.may(page) || url.origin !== window.location.origin) { window.location.assign(path); return; }
    if (url.href === window.location.href) return;
    window.history.pushState(null, '', url);
    open(page, false);
  };

  document.addEventListener('click', (event) => {
    if (!shell || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!link || link.target || link.hasAttribute('download') || link.origin !== window.location.origin) return;
    const page = pageFor(link.pathname);
    if (!page || !inShell(page) || !shell.may(page)) return;
    // Within the page: the browser goes there.
    if (link.pathname === window.location.pathname && link.hash) return;
    event.preventDefault();
    go(link.href);
  });
  window.addEventListener('popstate', () => {
    const { pathname } = window.location;
    const page = pageFor(pathname);
    if (!shell || !page) return;
    // home.ts does this itself, and only the hash changing isn't a page.
    if (isFileList(page) && isFileList(shown.page) && document.contains(shown.root)) { address = pathname; run += 1; return; }
    if (pathname === address) return;
    if (inShell(page) && shell.may(page)) open(page, true); else window.location.reload();
  });
}
