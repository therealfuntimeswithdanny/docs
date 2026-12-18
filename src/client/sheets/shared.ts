import type { OAuthSession } from '@atproto/oauth-client-browser';
import { loadProfile } from '../auth.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { loginPath, sheetPath } from '../routes.ts';
import { createTid, DocsStore, errorMessage } from '../store.ts';
import { fetchSharedSheet, sharedSheetPath, type SharedSheet } from '../../shared/sheetShare.ts';
import { toCsv } from './csv.ts';
import { downloadBlob, safeFileName, tabDisplayRows } from './files.ts';
import { isFormula } from './engine.ts';
import type { Grid } from './grid.ts';
import { addr, colName, workbookFrom } from './model.ts';
import { mountReadOnlyWorkbook } from './viewer.ts';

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

function notFound(root: HTMLElement) {
  document.title = 'Spreadsheet not available - AT Drive: Sheets';
  root.innerHTML = `
    <section class="signin" aria-labelledby="shared-missing-title">
      <div class="signin__card">
        <i class="fa-solid fa-link-slash signin__logo" aria-hidden="true"></i>
        <h1 id="shared-missing-title">This spreadsheet isn't shared</h1>
        <p class="signin__lede">The link may be wrong, or its owner turned off sharing or deleted the spreadsheet.</p>
        <p><a class="button" href="/">Go to AT Drive</a></p>
      </div>
    </section>`;
  root.setAttribute('data-shared-ready', '');
}

export async function mountSharedSheet({ root, did, rkey, session, og = false }: SharedSheetOptions) {
  document.body.classList.add('is-shared', 'is-shared-sheet');
  if (og) document.body.classList.add('is-og');
  const shared = await sharedSheet(did, rkey);
  if (!shared) { notFound(root); return; }
  const workbook = workbookFrom(shared.workbook);
  document.title = `${shared.title} - AT Drive: Sheets`;

  const profile = await loadProfile(did);
  const byline = profile.handle ? `@${profile.handle}` : did;
  const author = profile.displayName || byline;
  const updated = formatDate(shared.updatedAt);
  const avatar = profile.avatar ? `<img src="${esc(profile.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>';
  const isOwner = session?.did === did;
  const here = sharedSheetPath(did, rkey);

  root.innerHTML = `
    <div class="shared-sheet${og ? ' is-og' : ''}">
      <header class="shared-bar">
        <a class="shared-bar__brand" href="/" title="AT Drive: Sheets" aria-label="AT Drive home"><i class="fa-solid fa-table" aria-hidden="true"></i></a>
        <div class="shared-bar__doc">
          <p class="shared-bar__title">${esc(shared.title)}</p>
          <p class="shared-bar__meta">
            <span class="shared-bar__author">${avatar}${esc(author)}</span>
            ${updated ? `<span>Updated ${esc(updated)}</span>` : ''}
            <span title="Anyone with the link can view this spreadsheet."><i class="fa-solid fa-earth-americas" aria-hidden="true"></i> View only</span>
          </p>
        </div>
        <div class="shared-bar__actions">
          <button type="button" class="button" data-shared-download aria-haspopup="menu" aria-expanded="false"><i class="fa-solid fa-download" aria-hidden="true"></i> Download <i class="fa-solid fa-caret-down" aria-hidden="true"></i></button>
          ${isOwner
            ? `<a class="button button--primary" href="${esc(sheetPath(rkey))}"><i class="fa-solid fa-pen" aria-hidden="true"></i> Open in editor</a>`
            : session
              ? '<button type="button" class="button button--primary" data-shared-copy><i class="fa-regular fa-copy" aria-hidden="true"></i> Make a copy</button>'
              : `<a class="button button--primary" href="${esc(loginPath(here))}" title="Sign in to copy this spreadsheet into your own private AT Drive"><i class="fa-regular fa-copy" aria-hidden="true"></i> Sign in to make a copy</a>`}
        </div>
      </header>
      <p class="shared-status" data-shared-status role="status" aria-live="polite" hidden></p>
      <div class="shared-sheet__cell" aria-live="polite"><span data-shared-cell-name>A1</span><span data-shared-cell-value></span></div>
      <div class="shared-sheet__view" data-shared-view></div>
    </div>`;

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
    await Promise.race([document.fonts.ready, new Promise((resolve) => window.setTimeout(resolve, 6000))]);
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const statusEl = root.querySelector<HTMLElement>('[data-shared-status]')!;
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };

  const download = async (kind: 'xlsx' | 'csv') => {
    try {
      if (kind === 'xlsx') {
        setStatus('Preparing your download…');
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
      setStatus(`Could not create the download: ${errorMessage(error)}`);
    }
  };

  const downloadButton = root.querySelector<HTMLButtonElement>('[data-shared-download]')!;
  let menu: HTMLElement | undefined;
  const closeMenu = () => { menu?.remove(); menu = undefined; downloadButton.setAttribute('aria-expanded', 'false'); };
  downloadButton.addEventListener('click', () => {
    if (menu) { closeMenu(); return; }
    menu = document.createElement('div');
    menu.className = 'doc-menu';
    menu.setAttribute('role', 'menu');
    const items: Array<[kind: 'xlsx' | 'csv', label: string, icon: string]> = [
      ['xlsx', 'Microsoft Excel (.xlsx)', 'fa-solid fa-file-excel'],
      ['csv', 'This sheet as CSV (.csv)', 'fa-solid fa-file-csv'],
    ];
    for (const [kind, label, icon] of items) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'doc-menu__item';
      item.setAttribute('role', 'menuitem');
      item.innerHTML = `<i class="${icon}" aria-hidden="true"></i><span class="doc-menu__label">${esc(label)}</span>`;
      item.addEventListener('click', () => { closeMenu(); void download(kind); });
      menu.append(item);
    }
    const rect = downloadButton.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - 260))}px`;
    menu.style.top = `${rect.bottom + 4}px`;
    document.body.append(menu);
    downloadButton.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLElement>('button')?.focus();
  });
  document.addEventListener('mousedown', (event) => {
    if (menu && !menu.contains(event.target as Node) && !downloadButton.contains(event.target as Node)) closeMenu();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });

  const copyButton = root.querySelector<HTMLButtonElement>('[data-shared-copy]');
  if (copyButton && session) {
    copyButton.addEventListener('click', () => {
      copyButton.disabled = true;
      setStatus('Copying into your private space…');
      const store = new DocsStore(session);
      const newRkey = createTid();
      const now = new Date().toISOString();
      store.putSheet(newRkey, { createdAt: now, updatedAt: now, title: `Copy of ${shared.title}`, workbook: workbook as unknown as Record<string, unknown> }).then(
        () => window.location.assign(sheetPath(newRkey)),
        (error) => { copyButton.disabled = false; setStatus(`Could not make a copy: ${errorMessage(error)}`); },
      );
    });
  }
  root.setAttribute('data-shared-ready', '');
}
