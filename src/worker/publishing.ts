import { Hono } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { cdnBlobUrl } from '../shared/cdn.ts';
import { type PageId, pageAsset } from '../shared/pages.ts';
import {
  fetchPost, fetchPublication, fetchPublicationPage, firstImage, POST_ROUTE, type PostPage, postPath, postUri, PUBLICATION_ROUTE, type PublicationPage, publicationPath, publicationUri, WELL_KNOWN,
} from '../shared/publishing.ts';
import { inlineJson, type ShareEnv } from './share.ts';

// Publications and their posts (shared/publishing.ts), as the Worker serves them:
// each page's HTML with its records inlined, link preview tags, and the <link>
// that names its record. With the address below, that's how Standard.site has
// other apps check that a page and a record belong together.

export const publishing = new Hono<{ Bindings: ShareEnv }>();

publishing.get(`${WELL_KNOWN}/*`, async (c) => {
  const match = new URL(c.req.url).pathname.slice(WELL_KNOWN.length).match(PUBLICATION_ROUTE);
  if (!match) return c.text('Not found', 404);
  const [did, rkey] = [match[1], decodeURIComponent(match[2])];
  let found: Awaited<ReturnType<typeof fetchPublication>>;
  try { found = await fetchPublication(did, rkey); } catch { return c.text('The account\'s host can\'t be reached', 502); }
  return found
    ? c.text(publicationUri(did, rkey), 200, { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' })
    : c.text('Not found', 404);
});

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function headTags(page: PublicationPage | PostPage): string {
  const { did, publication } = page;
  const post = 'post' in page ? page.post : undefined;
  const title = post?.title ?? publication.name;
  const description = (post ?? publication).description || (post ? `A post in ${publication.name}.` : `Posts from ${publication.name}.`);
  const url = `${config.origin}${post ? postPath(did, publication.rkey, post.rkey) : publicationPath(did, publication.rkey)}`;
  const picture = firstImage(post?.pages);
  const image = picture ? cdnBlobUrl(did, picture) : `${config.origin}/social/docs.png`;
  const meta: Array<[string, string, string]> = [
    ['name', 'description', description],
    ['property', 'og:type', post ? 'article' : 'website'],
    ['property', 'og:site_name', publication.name],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', url],
    ['property', 'og:image', image],
    ['name', 'twitter:card', 'summary_large_image'],
    ...(post?.publishedAt ? [['property', 'article:published_time', post.publishedAt] as [string, string, string]] : []),
  ];
  return [
    ...meta.map(([kind, key, content]) => `<meta ${kind}="${key}" content="${escape(content)}">`),
    `<link rel="canonical" href="${escape(url)}">`,
    `<link rel="site.standard.publication" href="${escape(publicationUri(did, publication.rkey))}">`,
    ...(post ? [`<link rel="site.standard.document" href="${escape(postUri(did, post.rkey))}">`] : []),
  ].join('\n  ');
}

// Undefined for any other path.
export async function publishedPage(env: ShareEnv, request: Request): Promise<Response | undefined> {
  const url = new URL(request.url);
  const post = url.pathname.match(POST_ROUTE);
  const publication = post ? null : url.pathname.match(PUBLICATION_ROUTE);
  const match = post ?? publication;
  if (!match) return undefined;
  const [did, rkey] = [match[1], decodeURIComponent(match[2])];
  const id: PageId = post ? 'post' : 'publication';
  let unreachable = false;
  const [page, shell] = await Promise.all([
    (post ? fetchPost(did, rkey, decodeURIComponent(post[3])) : fetchPublicationPage(did, rkey)).catch(() => { unreachable = true; return undefined; }),
    env.ASSETS.fetch(new Request(new URL(pageAsset(id), url), request)),
  ]);
  const response = new HTMLRewriter()
    .on('head', {
      element(head) {
        // Left out when the host couldn't be reached: the browser tries for itself.
        if (!unreachable) head.append(`<script type="application/json" id="docs-shared">${inlineJson(page ?? null)}</script>`, { html: true });
        head.append(page ? headTags(page) : '<meta name="robots" content="noindex">', { html: true });
      },
    })
    .on('title', { element(title) { if (page) title.setInnerContent('post' in page ? `${page.post.title} – ${page.publication.name}` : page.publication.name); } })
    .transform(shell);
  const headers = new Headers(response.headers);
  // It can be changed or taken down at any time.
  headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: page ? 200 : unreachable ? 502 : 404, headers });
}
