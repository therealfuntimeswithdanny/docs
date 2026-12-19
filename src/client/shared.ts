import type { OAuthSession } from '@atproto/oauth-client-browser';
import { loadProfile } from './auth.ts';
import { documentToHtml, hydratePreviewImages } from './editor/preview.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { documentPath, loginPath } from './routes.ts';
import { createTid, DocsStore, errorMessage } from './store.ts';
import { cdnBlobUrl } from '../shared/cdn.ts';
import { fetchSharedDocument, publicBlobUrl, sharedPath, type SharedDocument } from '../shared/share.ts';

// The page anyone with a share link sees, at /app/document/{did}/{rkey}: the
// document, read-only, with Download and Make a copy. No sign-in is needed
// to read it. With ?view=og it lays out as a 1200×630 link preview card,
// which the Worker screenshots with Browser Run.

export type SharedViewOptions = { root: HTMLElement; did: string; rkey: string; session?: OAuthSession; og?: boolean };

// The Worker inlines the record into the page; read it from there.
async function sharedDocument(did: string, rkey: string): Promise<SharedDocument | undefined> {
  const inline = document.getElementById('docs-shared');
  if (inline) {
    try {
      const data = JSON.parse(inline.textContent || 'null') as SharedDocument | null;
      if (data && data.did === did && data.rkey === rkey) return data;
      if (data === null) return undefined;
    } catch { /* fall back to the PDS */ }
  }
  return fetchSharedDocument(did, rkey).catch(() => undefined);
}

const formatDate = (iso?: string) => {
  const time = Date.parse(iso || '');
  return Number.isFinite(time) ? new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
};

function notFound(root: HTMLElement) {
  document.title = 'Document not available - AT Drive: Docs';
  root.innerHTML = `
    <section class="signin" aria-labelledby="shared-missing-title">
      <div class="signin__card">
        <i class="fa-solid fa-link-slash signin__logo" aria-hidden="true"></i>
        <h1 id="shared-missing-title">This document isn't shared</h1>
        <p class="signin__lede">The link may be wrong, or its owner turned off sharing or deleted the document.</p>
        <p><a class="button" href="/">Go to AT Drive: Docs</a></p>
      </div>
    </section>`;
  root.setAttribute('data-shared-ready', '');
}

// Walks a record and swaps every blob for whatever `replace` returns.
async function mapBlobs(value: unknown, replace: (blob: Record<string, unknown>) => Promise<unknown>): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map((item) => mapBlobs(item, replace)));
  if (!value || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  if (object.$type === 'blob') return replace(object);
  const entries = await Promise.all(Object.entries(object).map(async ([key, item]) => [key, await mapBlobs(item, replace)] as const));
  return Object.fromEntries(entries);
}

async function makeCopy(session: OAuthSession, shared: SharedDocument): Promise<string> {
  const store = new DocsStore(session);
  const ownDocument = session.did === shared.did;
  // Someone else's images live on their PDS: copy them into yours.
  const document = await mapBlobs(shared.document, async (blob) => {
    const cid = (blob.ref as { $link?: unknown } | undefined)?.$link;
    if (ownDocument || typeof cid !== 'string') return blob;
    try {
      const response = await fetch(publicBlobUrl(shared.pds, shared.did, cid));
      if (!response.ok) return blob;
      const type = typeof blob.mimeType === 'string' ? blob.mimeType : response.headers.get('Content-Type') || 'application/octet-stream';
      return await store.uploadBlob(new File([await response.blob()], 'image', { type }));
    } catch { return blob; }
  }) as Record<string, unknown>;
  const title = `Copy of ${shared.title}`;
  const now = new Date().toISOString();
  const rkey = createTid();
  await store.putDocument(rkey, {
    createdAt: now,
    updatedAt: now,
    title,
    document: { ...document, title, author: session.did },
  });
  return rkey;
}

export async function mountShared({ root, did, rkey, session, og = false }: SharedViewOptions) {
  document.body.classList.add('is-shared');
  if (og) document.body.classList.add('is-og');
  const shared = await sharedDocument(did, rkey);
  if (!shared) { notFound(root); return; }

  const profile = await loadProfile(did);
  const byline = profile.handle ? `@${profile.handle}` : did;
  const author = profile.displayName || byline;
  const updated = formatDate(shared.updatedAt);
  // Downloads read the bytes with fetch(), which atCDN doesn't allow from other
  // sites (no CORS headers), so they and videos come from the PDS; images
  // on the page load through atCDN.
  const blobUrl = (cid: string) => Promise.resolve(publicBlobUrl(shared.pds, did, cid));
  const displayUrl = (cid: string, element: Element) =>
    Promise.resolve(element.tagName === 'IMG' ? cdnBlobUrl(did, cid) : publicBlobUrl(shared.pds, did, cid));
  const body = documentToHtml({ ...shared.document, title: shared.title });
  const avatar = profile.avatar ? `<img src="${esc(profile.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>';

  if (og) {
    root.innerHTML = `
      <div class="shared-og">
        <article class="shared-og__page draft-preview">${body}</article>
        <div class="shared-og__footer">
          <span class="shared-og__author">${avatar}<span>${esc(author)}</span></span>
          <span class="shared-og__brand"><i class="fa-solid fa-file-lines" aria-hidden="true"></i> AT Drive: Docs</span>
        </div>
      </div>`;
    hydratePreviewImages(root, displayUrl);
    await whenReady(root);
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const isOwner = session?.did === did;
  const here = sharedPath(did, rkey);
  root.innerHTML = `
    <div class="shared-view">
      <header class="shared-bar">
        <a class="shared-bar__brand" href="/" title="AT Drive: Docs" aria-label="AT Drive: Docs home"><i class="fa-solid fa-file-lines" aria-hidden="true"></i></a>
        <div class="shared-bar__doc">
          <p class="shared-bar__title">${esc(shared.title)}</p>
          <p class="shared-bar__meta">
            <span class="shared-bar__author">${avatar}${esc(author)}</span>
            ${updated ? `<span>Updated ${esc(updated)}</span>` : ''}
            ${shared.allowComments
              ? '<span title="Anyone with the link can read and comment on this document."><i class="fa-regular fa-comment" aria-hidden="true"></i> Can comment</span>'
              : '<span title="Anyone with the link can view this document."><i class="fa-solid fa-earth-americas" aria-hidden="true"></i> View only</span>'}
          </p>
        </div>
        <div class="shared-bar__actions">
          <button type="button" class="button" data-shared-download aria-haspopup="menu" aria-expanded="false"><i class="fa-solid fa-download" aria-hidden="true"></i> Download <i class="fa-solid fa-caret-down" aria-hidden="true"></i></button>
          ${isOwner
            ? `<a class="button button--primary" href="${esc(documentPath(rkey))}"><i class="fa-solid fa-pen" aria-hidden="true"></i> Open in editor</a>`
            : session
              ? '<button type="button" class="button button--primary" data-shared-copy><i class="fa-regular fa-copy" aria-hidden="true"></i> Make a copy</button>'
              : `<a class="button button--primary" href="${esc(loginPath(here))}" title="Sign in to copy this document into your own private AT Drive: Docs"><i class="fa-regular fa-copy" aria-hidden="true"></i> Sign in to make a copy</a>`}
        </div>
      </header>
      <p class="shared-status" data-shared-status role="status" aria-live="polite" hidden></p>
      <main class="shared-canvas${shared.allowComments ? ' has-comments' : ''}">
        <article class="doc-page draft-preview shared-page" data-shared-article aria-label="${esc(shared.title)}">${body}</article>
        ${shared.allowComments ? '<aside class="comments" data-comments aria-label="Comments"></aside>' : ''}
      </main>
      <footer class="shared-footer">
        Shared by ${esc(byline)} with <a href="/">AT Drive: Docs</a>, a word processor for the AT Protocol.
        It's a public record on their PDS. <a href="/app">Write your own</a>
      </footer>
    </div>`;
  hydratePreviewImages(root, displayUrl);

  const commentsColumn = root.querySelector<HTMLElement>('[data-comments]');
  if (commentsColumn) {
    const { mountSharedComments } = await import('./sharedComments.ts');
    mountSharedComments({ shared, article: root.querySelector<HTMLElement>('[data-shared-article]')!, column: commentsColumn, session, isOwner });
  }

  const statusEl = root.querySelector<HTMLElement>('[data-shared-status]')!;
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };

  const download = async (kind: 'pdf' | 'docx' | 'md') => {
    if (kind === 'pdf') { window.print(); return; }
    setStatus('Preparing your download…');
    try {
      const exportsModule = await import('./editor/export.ts');
      const document = { ...shared.document, title: shared.title };
      if (kind === 'docx') {
        exportsModule.download(await exportsModule.documentToDocx(document, blobUrl), exportsModule.fileName(shared.title, 'docx'));
      } else {
        exportsModule.download(new Blob([exportsModule.documentToMarkdown(document)], { type: 'text/markdown;charset=utf-8' }), exportsModule.fileName(shared.title, 'md'));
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
    const items: Array<[kind: 'pdf' | 'docx' | 'md', label: string, icon: string]> = [
      ['pdf', 'PDF document (.pdf)', 'fa-solid fa-file-pdf'],
      ['docx', 'Microsoft Word (.docx)', 'fa-solid fa-file-word'],
      ['md', 'Markdown (.md)', 'fa-brands fa-markdown'],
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
      makeCopy(session, shared).then(
        (newRkey) => window.location.assign(documentPath(newRkey)),
        (error) => { copyButton.disabled = false; setStatus(`Could not make a copy: ${errorMessage(error)}`); },
      );
    });
  }
  root.setAttribute('data-shared-ready', '');
}

// Fonts and images loaded (or a few seconds passed), so the screenshot is complete.
async function whenReady(root: HTMLElement) {
  const images = [...root.querySelectorAll('img')].map((img) => new Promise<void>((resolve) => {
    if (img.complete && img.naturalWidth) { resolve(); return; }
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  }));
  await Promise.race([
    Promise.all([document.fonts.ready, ...images]),
    new Promise((resolve) => window.setTimeout(resolve, 6000)),
  ]);
}
