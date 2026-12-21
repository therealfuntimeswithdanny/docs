import type { OAuthSession } from '@atproto/oauth-client-browser';
import { loadProfile } from '../auth.ts';
import { fillAvatars, pageText, showPart } from '../pageText.ts';
import { loginPath, sheetPath } from '../routes.ts';
import { createTid, DocsStore, errorMessage } from '../store.ts';
import { fetchSharedSheet, sharedSheetPath, type SharedSheet } from '../../shared/sheetShare.ts';
import { toCsv } from './csv.ts';
import { downloadBlob, safeFileName, tabDisplayRows } from './files.ts';
import { isFormula } from './engine.ts';
import type { Grid } from './grid.ts';
import { addr, colName, workbookFrom } from './model.ts';
import { mountReadOnlyWorkbook } from './viewer.ts';
import { ensureFonts } from './webFonts.ts';

// The page anyone with a share link sees, at /app/sheets/{did}/{rkey}: the
// spreadsheet, read-only, with Download and Make a copy. No sign-in is
// needed. With ?view=og it lays out as a 1200×630 link preview card, which
// the Worker screenshots with Browser Run.

export type SharedSheetOptions = { root: HTMLElement; did: string; rkey: string; session?: OAuthSession; og?: boolean };

// The Worker inlines the record into the page; read it from there.
async function sharedSheet(did: string, rkey: string): Promise<SharedSheet | undefined> {
  const inline = document.getElementById('docs-shared');
  if (inline) {
    try {
      const data = JSON.parse(inline.textContent || 'null') as SharedSheet | null;
      if (data && data.did === did && data.rkey === rkey && data.workbook) return data;
      if (data === null) return undefined;
    } catch { /* fall back to the PDS */ }
  }
  return fetchSharedSheet(did, rkey).catch(() => undefined);
}

const formatDate = (iso?: string) => {
  const time = Date.parse(iso || '');
  return Number.isFinite(time) ? new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
};

// The page's own HTML (public/app/shared-sheet.html) holds every state and
// all of its text; these show the right one and fill in the spreadsheet.
function notFound(root: HTMLElement) {
  showPart(root, 'missing');
  document.title = root.querySelector<HTMLElement>('[data-part="missing"]')!.dataset.title ?? document.title;
  root.setAttribute('data-shared-ready', '');
}

export async function mountSharedSheet({ root, did, rkey, session, og = false }: SharedSheetOptions) {
  document.body.classList.add('is-shared', 'is-shared-sheet');
  if (og) document.body.classList.add('is-og');
  const shared = await sharedSheet(did, rkey);
  if (!shared) { notFound(root); return; }
  const workbook = workbookFrom(shared.workbook);
  document.title = pageText('page-title', { title: shared.title });

  const profile = await loadProfile(did);
  const byline = profile.handle ? `@${profile.handle}` : did;
  const author = profile.displayName || byline;
  const updated = formatDate(shared.updatedAt);
  const isOwner = session?.did === did;
  const here = sharedSheetPath(did, rkey);

  showPart(root, 'viewer');
  root.querySelector('.shared-sheet')!.classList.toggle('is-og', og);
  fillAvatars(root, profile.avatar);
  root.querySelector('[data-shared-author]')!.textContent = author;
  root.querySelector('[data-shared-title]')!.textContent = shared.title;
  if (updated) {
    root.querySelector('[data-shared-updated]')!.textContent = updated;
    root.querySelector<HTMLElement>('[data-shared-updated-wrap]')!.hidden = false;
  }
  const action = isOwner ? 'owner' : session ? 'copy' : 'signin';
  root.querySelectorAll<HTMLElement>('[data-shared-action]').forEach((element) => { element.hidden = element.dataset.sharedAction !== action; });
  root.querySelector<HTMLAnchorElement>('[data-shared-action="owner"]')!.href = sheetPath(rkey);
  root.querySelector<HTMLAnchorElement>('[data-shared-action="signin"]')!.href = loginPath(here);

  const nameEl = root.querySelector<HTMLElement>('[data-shared-cell-name]')!;
  const valueEl = root.querySelector<HTMLElement>('[data-shared-cell-value]')!;
  // The selected cell's address and what's in it (a formula, not its result).
  const showCell = (grid: Grid, tab: number) => {
    const r = grid.range();
    const one = r.r1 === r.r2 && r.c1 === r.c2;
    nameEl.textContent = one ? `${colName(r.c1)}${r.r1 + 1}` : `${colName(r.c1)}${r.r1 + 1}:${colName(r.c2)}${r.r2 + 1}`;
    const cell = workbook.tabs[tab]?.cells[addr(grid.active.row, grid.active.col)];
    valueEl.textContent = cell ? (isFormula(cell.v) ? cell.v : cell.v.replace(/^'/, '')) : '';
  };
  const view = mountReadOnlyWorkbook(root.querySelector<HTMLElement>('[data-shared-view]')!, workbook, (grid) => showCell(grid, view.activeTab()));
  showCell(view.grid, 0);

  if (og) {
    // fonts.ready alone can settle before a web font's stylesheet arrives.
    await Promise.race([ensureFonts(workbook).then(() => document.fonts.ready), new Promise((resolve) => window.setTimeout(resolve, 6000))]);
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const statusEl = root.querySelector<HTMLElement>('[data-shared-status]')!;
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };

  const download = async (kind: 'xlsx' | 'csv') => {
    try {
      if (kind === 'xlsx') {
        setStatus(pageText('preparing'));
        const { workbookToXlsx } = await import('./xlsx.ts');
        const bytes = workbookToXlsx(workbook, shared.title);
        downloadBlob(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), safeFileName(shared.title, 'xlsx'));
      } else {
        const index = view.activeTab();
        const csv = toCsv(tabDisplayRows(workbook, index, view.engine));
        const name = workbook.tabs.length > 1 ? `${shared.title} - ${workbook.tabs[index].name}` : shared.title;
        downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), safeFileName(name, 'csv'));
      }
      setStatus('');
    } catch (error) {
      setStatus(pageText('download-failed', { error: errorMessage(error) }));
    }
  };

  const downloadButton = root.querySelector<HTMLButtonElement>('[data-shared-download]')!;
  const menu = document.querySelector<HTMLElement>('[data-shared-menu]')!;
  const closeMenu = () => { menu.hidden = true; downloadButton.setAttribute('aria-expanded', 'false'); };
  downloadButton.addEventListener('click', () => {
    if (!menu.hidden) { closeMenu(); return; }
    menu.hidden = false;
    const rect = downloadButton.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - 260))}px`;
    menu.style.top = `${rect.bottom + 4}px`;
    downloadButton.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLElement>('button')?.focus();
  });
  menu.querySelectorAll<HTMLElement>('[data-download]').forEach((item) => {
    item.addEventListener('click', () => { closeMenu(); void download(item.dataset.download as 'xlsx' | 'csv'); });
  });
  document.addEventListener('mousedown', (event) => {
    if (!menu.hidden && !menu.contains(event.target as Node) && !downloadButton.contains(event.target as Node)) closeMenu();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });

  const copyButton = root.querySelector<HTMLButtonElement>('[data-shared-copy]');
  if (copyButton && session) {
    copyButton.addEventListener('click', () => {
      copyButton.disabled = true;
      setStatus(pageText('copying'));
      const store = new DocsStore(session);
      const newRkey = createTid();
      const now = new Date().toISOString();
      store.putSheet(newRkey, { createdAt: now, updatedAt: now, title: pageText('copy-title', { title: shared.title }), workbook: workbook as unknown as Record<string, unknown> }).then(
        () => window.location.assign(sheetPath(newRkey)),
        (error) => { copyButton.disabled = false; setStatus(pageText('copy-failed', { error: errorMessage(error) })); },
      );
    });
  }
  root.setAttribute('data-shared-ready', '');
}
