import config from '../../app.config.json' with { type: 'json' };
import {
  fetchSharedDocument, previewImagePath, sharedPath, shareDescription, type SharedDocument,
} from '../shared/share.ts';

// Shared documents, as the Worker serves them:
// - /app/document/{did}/{rkey} is the app shell with link preview tags (title,
//   first two lines, a screenshot) and the record itself inlined, so the page
//   and link unfurlers both get the document in one request.
// - /og/{did}/{rkey}.png is that screenshot: Browser Run renders the page in
//   its ?view=og layout, and R2 keeps one image per record version (CID),
//   under sessions/{the shared page's URL without https://}/{cid}.png.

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

export function previewTags(shared: SharedDocument, origin: string): string {
  const description = shareDescription(shared.document) || `A document shared with ${config.name}.`;
  const version = shared.cid ? `?v=${encodeURIComponent(shared.cid.slice(-12))}` : '';
  const image = `${origin}${previewImagePath(shared.did, shared.rkey)}${version}`;
  const url = `${origin}${sharedPath(shared.did, shared.rkey)}`;
  const tags: Array<[string, string, string]> = [
    ['property', 'og:type', 'article'],
    ['property', 'og:site_name', config.name],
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

export async function sharedPage(env: ShareEnv, request: Request, did: string, rkey: string): Promise<Response> {
  const url = new URL(request.url);
  const [shared, shell] = await Promise.all([
    fetchSharedDocument(did, rkey).catch(() => undefined),
    env.ASSETS.fetch(new Request(new URL('/app', url), request)),
  ]);
  const data = shared ? { ...shared } : null;
  let rewriter = new HTMLRewriter().on('head', {
    element(head) {
      head.append(`<script type="application/json" id="docs-shared">${inlineJson(data)}</script>`, { html: true });
      if (shared) head.append(previewTags(shared, url.origin), { html: true });
    },
  });
  if (shared) {
    const description = shareDescription(shared.document) || `A document shared with ${config.name}.`;
    rewriter = rewriter
      .on('title', { element(title) { title.setInnerContent(`${shared.title} - ${config.name}`); } })
      .on('meta[name="description"]', { element(meta) { meta.setAttribute('content', description); } });
  }
  const response = rewriter.transform(shell);
  const headers = new Headers(response.headers);
  // The owner can edit or unshare at any time: always ask again.
  headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: shared ? 200 : 404, headers });
}

// R2 folder for one shared document's images, e.g.
// sessions/docs.coffeencode.cc/app/document/did:plc:abc/3l/
export const previewImagePrefix = (url: URL, did: string, rkey: string) =>
  `sessions/${url.host}${sharedPath(did, rkey)}/`;

const fallback = (url: URL) => Response.redirect(new URL(FALLBACK_IMAGE, url).toString(), 302);

export async function previewImage(env: ShareEnv, request: Request, ctx: { waitUntil(promise: Promise<unknown>): void }, did: string, rkey: string): Promise<Response> {
  const url = new URL(request.url);
  const shared = await fetchSharedDocument(did, rkey).catch(() => undefined);
  if (!shared) {
    ctx.waitUntil(purgePreviewImages(env, request, did, rkey).catch(() => {}));
    return new Response('Not found', { status: 404 });
  }

  const prefix = previewImagePrefix(url, did, rkey);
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
      url: `${url.origin}${sharedPath(did, rkey)}?view=og`,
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
export async function purgePreviewImages(env: ShareEnv, request: Request, did: string, rkey: string): Promise<Response> {
  if (await fetchSharedDocument(did, rkey).catch(() => undefined)) return new Response('Still shared', { status: 409 });
  if (env.PREVIEWS) {
    const listed = await env.PREVIEWS.list({ prefix: previewImagePrefix(new URL(request.url), did, rkey) });
    const keys = listed.objects.map((object) => object.key);
    if (keys.length) await env.PREVIEWS.delete(keys);
  }
  return new Response(null, { status: 204 });
}
