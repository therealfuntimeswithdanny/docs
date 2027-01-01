import { confirmDialog, toast } from '../dialog.ts';
import { loadSettings, THEME_KEY } from '../features.ts';
import { FORM_COLLECTION, createTid, DECK_COLLECTION, DECK_VERSION_COLLECTION, DOCUMENT_COLLECTION, SETTINGS_COLLECTION, SHEET_COLLECTION, SHEET_VERSION_COLLECTION, VERSION_COLLECTION } from '../store.ts';
import { DECKS_PATH, DOCS_PATH, FORMS_PATH, SHEETS_PATH } from '../routes.ts';
import { themeFrom } from '../../shared/features.ts';
import type { DemoPageId } from '../../shared/pages.ts';
import { startDemo } from './state.ts';
import { DEMO_DID, DemoStore } from './store.ts';

// The demos at /demo/docs, /demo/sheets, /demo/decks and /demo/forms, linked
// from the site's pages: each app's real editor with a sample file in it, for
// anyone, signed in or not. What's changed stays in the tab's memory (store.ts)
// and is gone with it. Anything that needs an account asks to get started.

type Demo = { app: string; noun: string; site: string; start: string };
const DEMOS: Record<DemoPageId, Demo> = {
  'demo-document': { app: 'AT Docs', noun: 'document', site: '/docs', start: DOCS_PATH },
  'demo-sheet': { app: 'AT Sheets', noun: 'spreadsheet', site: '/sheets', start: SHEETS_PATH },
  'demo-deck': { app: 'AT Deck', noun: 'presentation', site: '/decks', start: DECKS_PATH },
  'demo-form': { app: 'AT Forms', noun: 'form', site: '/forms', start: FORMS_PATH },
};

// Editors keep what isn't saved yet in this browser, which a demo has no use for.
function forgetBackups() {
  try {
    for (const key of Object.keys(localStorage)) if (key.includes(DEMO_DID)) localStorage.removeItem(key);
  } catch { /* nothing is kept */ }
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export async function mountDemo(page: DemoPageId, root: HTMLElement) {
  const { app, noun, site, start } = DEMOS[page];
  startDemo();
  document.body.classList.add('is-demo');
  forgetBackups();
  // Before the editor's own: there's nothing to warn about, or to keep.
  window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation());
  window.addEventListener('pagehide', (event) => { event.stopImmediatePropagation(); forgetBackups(); });

  const ask = async (what: string) => {
    if (await confirmDialog(`${what} needs an account, and this is a demo. ${app} is free, and you can sign in with a Bluesky account or any other Atmosphere account.`, {
      title: `Get started with ${app}?`, confirmLabel: 'Get started', cancelLabel: 'Keep trying the demo',
    })) window.location.assign(start);
  };
  document.addEventListener('click', (event) => {
    const target = event.target as Element;
    const button = target.closest('[data-action="share"], [data-form-send], [data-form-people], [data-results-send]');
    // Links into the app lead to files there aren't any of.
    const link = target.closest<HTMLAnchorElement>('a[href^="/app"]');
    if (!button && (!link || link.closest('[data-demo]'))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void ask(button ? (button.matches('[data-action="share"], [data-form-people]') ? 'Sharing' : 'Sending a form') : 'That');
  }, true);

  const form = page === 'demo-form' ? await import('./form.ts') : undefined;
  const store = new DemoStore(form?.responses());
  // The theme is whatever this browser has: loading settings sets it.
  let theme: string | null = null;
  try { theme = localStorage.getItem(THEME_KEY); } catch { /* the system's */ }
  store.seed(SETTINGS_COLLECTION, 'self', { theme: themeFrom(theme), features: ['sheets', 'decks'] });
  await loadSettings(store);

  const rkey = createTid();
  const file = { createdAt: minutesAgo(90), updatedAt: minutesAgo(5) };
  const version = { createdAt: minutesAgo(45), kind: 'manual', name: 'First draft' };
  const common = { root, store, rkey, onSignOut: () => window.location.assign(site) };
  let opened: Promise<void>;
  if (form) {
    const [{ mountFormEditor }, { knowProfile }] = await Promise.all([import('../forms/editor.ts'), import('../forms/linked.ts')]);
    for (const { did, name } of form.people) knowProfile(did, { displayName: name, handle: `${name.toLowerCase()}.example` });
    store.seed(FORM_COLLECTION, rkey, { ...file, title: form.title, ...form.contents() });
    opened = mountFormEditor(common);
  } else if (page === 'demo-document') {
    const [{ mountEditor }, { title, contents, earlier }] = await Promise.all([import('../editor/index.ts'), import('./document.ts')]);
    store.seed(DOCUMENT_COLLECTION, rkey, { ...file, title, document: contents() });
    store.seed(VERSION_COLLECTION, createTid(), { ...version, document: rkey, title, content: earlier() });
    opened = mountEditor(common);
  } else {
    const sheet = await import('./sheet.ts');
    if (page === 'demo-sheet') {
      const { mountSheetEditor } = await import('../sheets/editor.ts');
      store.seed(SHEET_COLLECTION, rkey, { ...file, title: sheet.title, workbook: sheet.contents() });
      store.seed(SHEET_VERSION_COLLECTION, createTid(), { ...version, sheet: rkey, title: sheet.title, content: sheet.earlier() });
      opened = mountSheetEditor(common);
    } else {
      const [{ mountDeckEditor }, { demoDeck }] = await Promise.all([import('../decks/editor.ts'), import('./deck.ts')]);
      const title = 'Coast cleanup day';
      // To make a chart from.
      store.seed(SHEET_COLLECTION, createTid(), { ...file, title: sheet.title, workbook: sheet.contents() });
      store.seed(DECK_COLLECTION, rkey, { ...file, title, deck: demoDeck });
      store.seed(DECK_VERSION_COLLECTION, createTid(), { ...version, deck: rkey, title, content: { ...demoDeck, slides: (demoDeck.slides as unknown[]).slice(0, 3) } });
      opened = mountDeckEditor(common);
    }
  }

  // The bar is there as soon as the editor starts.
  const home = root.querySelector<HTMLAnchorElement>('.doc-bar__home')!;
  home.href = site;
  home.title = `About ${app}`;
  home.setAttribute('aria-label', home.title);
  const pill = document.createElement('span');
  pill.className = 'doc-bar__demo';
  pill.dataset.demo = '';
  pill.title = `Try anything: this ${noun} is only in this tab, and is gone when you close or reload it.`;
  pill.innerHTML = '<i class="fa-solid fa-flask" aria-hidden="true"></i> Demo<span class="doc-bar__demo-more">: changes aren\'t saved</span>';
  root.querySelector('.doc-bar__private')!.after(pill);
  const begin = document.createElement('a');
  begin.className = 'doc-bar__primary doc-bar__start';
  begin.dataset.demo = '';
  begin.href = start;
  begin.textContent = 'Get started';
  root.querySelector('.doc-bar__actions')!.append(begin);

  await opened;
  toast(`This is a demo ${noun}. Try anything: it's only in this tab, and nothing is saved.`);
}
