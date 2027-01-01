import config from '../../app.config.json' with { type: 'json' };
import { deckDescription, deckPreviewImagePath, fetchSharedDeck, sharedDeckPath } from '../shared/deckShare.ts';
import type { DomainPage } from '../shared/domains.ts';
import { pageAsset, type PageId, TEMPLATE_PAGES } from '../shared/pages.ts';
import {
  fetchSharedDocument, previewImagePath, sharedPath, shareDescription,
} from '../shared/share.ts';
import {
  fetchSharedSheet, sharedSheetPath, sheetPreviewImagePath, sheetShareDescription,
} from '../shared/sheetShare.ts';
import {
  fetchSharedTemplate, sharedTemplatePath, type SharedTemplate, type TemplateKind, templatePreviewImagePath, TEMPLATE_KINDS, type TemplateShareKind, templateShareDescription,
} from '../shared/templates.ts';

// Shared documents, as the Worker serves them:
// - /app/document/{did}/{rkey} is that page's HTML with link preview tags (title,
//   first two lines, a screenshot) and the record itself inlined, so the page
//   and link unfurlers both get the document in one request.
// - /og/{did}/{rkey}.png is that screenshot: Browser Run renders the page in
//   its ?view=og layout, and R2 keeps one image per record version (CID),
//   under sessions/{the shared page's URL without https://}/{cid}.png.
// Shared spreadsheets work the same way, at /app/sheets/{did}/{rkey} and
// /og/sheet/{did}/{rkey}.png, presentations at /app/decks/{did}/{rkey} and
// /og/deck/{did}/{rkey}.png, and published templates at
// /app/document/template/{did}/{rkey} and /og/template/{did}/{rkey}.png (and the same
// for sheet, form and deck).

export type ShareEnv = { ASSETS: Fetcher; BROWSER?: BrowserRun; PREVIEWS?: R2Bucket };

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const FALLBACK_IMAGE = '/screenshots/editor-light.png';

const escapeAttr = (value: string) => value
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// JSON that is safe inside a <script> element.
export const inlineJson = (value: unknown) => JSON.stringify(value)
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export type ShareKind = 'document' | 'sheet' | 'deck' | TemplateShareKind;

// What the Worker needs to know about one shared record, of either kind.
type Shared = { did: string; rkey: string; cid?: string; title: string } & Record<string, unknown>;

type KindInfo = {
  siteName: string;
  page: PageId;
  fetch: (did: string, rkey: string) => Promise<Shared | undefined>;
  describe: (shared: Shared) => string;
  path: (did: string, rkey: string) => string;
  imagePath: (did: string, rkey: string) => string;
  // Where its preview images are kept, if that isn't under `path`.
  imagesUnder?: string;
};

const SHEETS_NAME = 'AT Drive: Sheets';
const FORMS_NAME = 'AT Forms';
const DECKS_NAME = 'AT Deck';

const templateInfo = (kind: TemplateKind, siteName: string): KindInfo => ({
  siteName,
  page: TEMPLATE_PAGES[kind].shared,
  fetch: (did, rkey) => fetchSharedTemplate(kind, did, rkey, fetch, false),
  describe: (shared) => templateShareDescription(kind, shared as unknown as SharedTemplate) || `A ${TEMPLATE_KINDS[kind].noun} template made with ${siteName}.`,
  path: (did, rkey) => sharedTemplatePath(kind, did, rkey),
  imagePath: (did, rkey) => templatePreviewImagePath(kind, did, rkey),
  imagesUnder: TEMPLATE_KINDS[kind].oldPath,
});

const KINDS: Record<ShareKind, KindInfo> = {
  document: {
    siteName: config.name,
    page: 'shared-document',
    fetch: fetchSharedDocument,
    describe: (shared) => shareDescription(shared.document as Record<string, unknown>) || `A document shared with ${config.name}.`,
    path: sharedPath,
    imagePath: previewImagePath,
  },
  sheet: {
    siteName: SHEETS_NAME,
    page: 'shared-sheet',
    fetch: fetchSharedSheet,
    describe: (shared) => sheetShareDescription(shared.workbook as Record<string, unknown>) || `A spreadsheet shared with ${SHEETS_NAME}.`,
    path: sharedSheetPath,
    imagePath: sheetPreviewImagePath,
  },
  deck: {
    siteName: DECKS_NAME,
    page: 'shared-deck',
    fetch: fetchSharedDeck,
    describe: (shared) => deckDescription(shared.deck) || `A presentation shared with ${DECKS_NAME}.`,
    path: sharedDeckPath,
    imagePath: deckPreviewImagePath,
  },
  template: templateInfo('document', config.name),
  sheetTemplate: templateInfo('sheet', SHEETS_NAME),
  formTemplate: templateInfo('form', FORMS_NAME),
  deckTemplate: templateInfo('deck', DECKS_NAME),
};

// `canonical` is the file's address on its owner's domain, if it has one.
export function previewTags(shared: Shared, origin: string, kind: ShareKind = 'document', canonical?: string): string {
  const info = KINDS[kind];
  const description = info.describe(shared);
  const version = shared.cid ? `?v=${encodeURIComponent(shared.cid.slice(-12))}` : '';
  const image = `${origin}${info.imagePath(shared.did, shared.rkey)}${version}`;
  const url = canonical ?? `${origin}${info.path(shared.did, shared.rkey)}`;
  const tags: Array<[string, string, string]> = [
    ['property', 'og:type', 'article'],
    ['property', 'og:site_name', info.siteName],
    ['property', 'og:title', shared.title],
    ['property', 'og:description', description],
    ['property', 'og:url', url],
    ['property', 'og:image', image],
    ['property', 'og:image:width', String(OG_WIDTH)],
    ['property', 'og:image:height', String(OG_HEIGHT)],
    ['property', 'og:image:alt', `Preview of “${shared.title}”`],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', shared.title],
    ['name', 'twitter:description', description],
    ['name', 'twitter:image', image],
  ];
  return [
    ...tags.map(([kind, key, content]) => `<meta ${kind}="${key}" content="${escapeAttr(content)}">`),
    `<link rel="canonical" href="${escapeAttr(url)}">`,
  ].join('\n  ');
}

export type SharedPageOptions = {
  canonical?: string;
  // Served on a custom domain: the preview image stays the app's (one copy to
  // delete when sharing stops), and the page is told whose file it is.
  domain?: DomainPage;
};

export async function sharedPage(env: ShareEnv, request: Request, did: string, rkey: string, kind: ShareKind = 'document', { canonical, domain }: SharedPageOptions = {}): Promise<Response> {
  const url = new URL(request.url);
  const info = KINDS[kind];
  const [shared, shell] = await Promise.all([
    info.fetch(did, rkey).catch(() => undefined),
    env.ASSETS.fetch(new Request(new URL(pageAsset(info.page), url), request)),
  ]);
  const data = shared ? { ...shared } : null;
  let rewriter = new HTMLRewriter().on('head', {
    element(head) {
      head.append(`<script type="application/json" id="docs-shared">${inlineJson(data)}</script>`, { html: true });
      if (domain) head.append(`<script type="application/json" id="docs-domain">${inlineJson(domain)}</script>`, { html: true });
      if (shared) head.append(previewTags(shared, domain?.app ?? url.origin, kind, canonical), { html: true });
    },
  });
  if (shared) {
    rewriter = rewriter
      .on('title', { element(title) { title.setInnerContent(`${shared.title} - ${info.siteName}`); } })
      .on('meta[name="description"]', { element(meta) { meta.setAttribute('content', info.describe(shared)); } });
  }
  const response = rewriter.transform(shell);
  const headers = new Headers(response.headers);
  // The owner can edit or unshare at any time: always ask again.
  headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: shared ? 200 : 404, headers });
}

// R2 folder for one shared document's images, e.g.
// sessions/docs.coffeencode.cc/app/document/did:plc:abc/3l/ (or
// …/app/sheets/did:plc:abc/3l/ for a spreadsheet).
export const previewImagePrefix = (url: URL, did: string, rkey: string, kind: ShareKind = 'document') =>
  `sessions/${url.host}${KINDS[kind].imagesUnder ? `${KINDS[kind].imagesUnder}/${did}/${encodeURIComponent(rkey)}` : KINDS[kind].path(did, rkey)}/`;

const fallback = (url: URL) => Response.redirect(new URL(FALLBACK_IMAGE, url).toString(), 302);

export async function previewImage(
  env: ShareEnv, request: Request, ctx: { waitUntil(promise: Promise<unknown>): void }, did: string, rkey: string, kind: ShareKind = 'document',
): Promise<Response> {
  const url = new URL(request.url);
  const info = KINDS[kind];
  const shared = await info.fetch(did, rkey).catch(() => undefined);
  if (!shared) {
    ctx.waitUntil(purgePreviewImages(env, request, did, rkey, kind).catch(() => {}));
    return new Response('Not found', { status: 404 });
  }

  const prefix = previewImagePrefix(url, did, rkey, kind);
  const key = `${prefix}${shared.cid || 'latest'}.png`;
  const headers = new Headers({
    'Content-Type': 'image/png',
    'Cache-Control': url.searchParams.has('v') ? 'public, max-age=86400' : 'public, max-age=300',
  });

  const cached = await env.PREVIEWS?.get(key);
  if (cached) return new Response(cached.body, { headers });
  if (!env.BROWSER) return fallback(url);

  try {
    const shot = await env.BROWSER.quickAction('screenshot', {
      url: `${url.origin}${info.path(did, rkey)}?view=og`,
      viewport: { width: OG_WIDTH, height: OG_HEIGHT },
      gotoOptions: { waitUntil: 'networkidle0', timeout: 20000 },
      waitForSelector: { selector: '[data-shared-ready]', timeout: 15000 },
      screenshotOptions: { type: 'png' },
    });
    if (!shot.ok || !shot.headers.get('Content-Type')?.startsWith('image/')) return fallback(url);
    const bytes = await shot.arrayBuffer();
    if (env.PREVIEWS) {
      const bucket = env.PREVIEWS;
      ctx.waitUntil((async () => {
        await bucket.put(key, bytes, { httpMetadata: { contentType: 'image/png' } });
        // Older versions of this document's image are no longer linked.
        const listed = await bucket.list({ prefix });
        const stale = listed.objects.map((object) => object.key).filter((name) => name !== key);
        if (stale.length) await bucket.delete(stale);
      })().catch(() => {}));
    }
    return new Response(bytes, { headers });
  } catch {
    return fallback(url);
  }
}

// Deletes a document's preview images once it is no longer shared. Anyone
// may ask, since it only acts when the public record is gone.
export async function purgePreviewImages(env: ShareEnv, request: Request, did: string, rkey: string, kind: ShareKind = 'document'): Promise<Response> {
  if (await KINDS[kind].fetch(did, rkey).catch(() => undefined)) return new Response('Still shared', { status: 409 });
  if (env.PREVIEWS) {
    const listed = await env.PREVIEWS.list({ prefix: previewImagePrefix(new URL(request.url), did, rkey, kind) });
    const keys = listed.objects.map((object) => object.key);
    if (keys.length) await env.PREVIEWS.delete(keys);
  }
  return new Response(null, { status: 204 });
}
