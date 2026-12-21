import type { OAuthSession } from '@atproto/oauth-client-browser';
import { loadProfile } from './auth.ts';
import { documentToHtml, hydratePreviewImages } from './editor/preview.ts';
import { hydrateEmbeds } from './editor/socialEmbed.ts';
import { fillAvatars, pageText, showPart } from './pageText.ts';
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

// The page's own HTML (public/app/shared-document.html) holds every state and
// all of its text; these show the right one and fill in the document.
function notFound(root: HTMLElement) {
  showPart(root, 'missing');
  document.title = root.querySelector<HTMLElement>('[data-part="missing"]')!.dataset.title ?? document.title;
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
  const title = pageText('copy-title', { title: shared.title });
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
  fillAvatars(root, profile.avatar);
  root.querySelectorAll('[data-shared-author]').forEach((element) => { element.textContent = author; });

  if (og) {
    showPart(root, 'og');
    root.querySelector('[data-shared-og-body]')!.innerHTML = body;
    hydratePreviewImages(root, displayUrl);
    await whenReady(root);
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const isOwner = session?.did === did;
  const here = sharedPath(did, rkey);
  showPart(root, 'viewer');
  root.querySelector('[data-shared-title]')!.textContent = shared.title;
  root.querySelector('[data-shared-byline]')!.textContent = byline;
  if (updated) {
    root.querySelector('[data-shared-updated]')!.textContent = updated;
    root.querySelector<HTMLElement>('[data-shared-updated-wrap]')!.hidden = false;
  }
  root.querySelector<HTMLElement>('[data-shared-access="comment"]')!.hidden = !shared.allowComments;
  root.querySelector<HTMLElement>('[data-shared-access="view"]')!.hidden = !!shared.allowComments;
  const action = isOwner ? 'owner' : session ? 'copy' : 'signin';
  root.querySelectorAll<HTMLElement>('[data-shared-action]').forEach((element) => { element.hidden = element.dataset.sharedAction !== action; });
  root.querySelector<HTMLAnchorElement>('[data-shared-action="owner"]')!.href = documentPath(rkey);
  root.querySelector<HTMLAnchorElement>('[data-shared-action="signin"]')!.href = loginPath(here);
  root.querySelector<HTMLElement>('[data-shared-canvas]')!.classList.toggle('has-comments', !!shared.allowComments);
  const article = root.querySelector<HTMLElement>('[data-shared-article]')!;
  article.setAttribute('aria-label', shared.title);
  article.innerHTML = body;
  hydrateEmbeds(article);
  const commentsColumn = root.querySelector<HTMLElement>('[data-comments]')!;
  commentsColumn.hidden = !shared.allowComments;
  hydratePreviewImages(root, displayUrl);

  if (shared.allowComments) {
    const { mountSharedComments } = await import('./sharedComments.ts');
    mountSharedComments({ shared, article, column: commentsColumn, session, isOwner });
  }

  const statusEl = root.querySelector<HTMLElement>('[data-shared-status]')!;
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };

  const download = async (kind: 'pdf' | 'docx' | 'md') => {
    if (kind === 'pdf') { window.print(); return; }
    setStatus(pageText('preparing'));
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
    item.addEventListener('click', () => { closeMenu(); void download(item.dataset.download as 'pdf' | 'docx' | 'md'); });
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
      makeCopy(session, shared).then(
        (newRkey) => window.location.assign(documentPath(newRkey)),
        (error) => { copyButton.disabled = false; setStatus(pageText('copy-failed', { error: errorMessage(error) })); },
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
