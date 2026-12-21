import { Hono } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { clientMetadata } from '../shared/metadata.ts';
import { routeFor } from './routes.ts';
import { previewImage, purgePreviewImages, sharedPage, type ShareEnv } from './share.ts';
import { SHARED_ROUTE } from '../shared/share.ts';
import { SHARED_SHEET_ROUTE } from '../shared/sheetShare.ts';
import { SHARED_TEMPLATE_ROUTE } from '../shared/templates.ts';

// The Worker only serves the app: static assets (with security headers), the
// OAuth client metadata document, and each page's HTML file (see routes.ts). It stores
// nothing about anyone's documents; those live in each person's own PDS.
// Shared documents and published templates are public records it reads to write link previews, and
// their preview images are kept in R2 (see share.ts).

type Env = ShareEnv;

const app = new Hono<{ Bindings: Env }>();

const securityHeaders = (headers: Headers) => {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (headers.get('Content-Type')?.includes('text/html')) {
    headers.set('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
      "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
      "img-src 'self' blob: data: https:",
      "media-src 'self' blob: https:",
      // Sign-in and storage talk to whichever PDS the person uses.
      "connect-src 'self' https: blob: data:",
      "frame-src https:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '));
  }
  return headers;
};

app.get('/oauth-client-metadata.json', (c) => c.json(clientMetadata(config), 200, {
  'Cache-Control': 'public, max-age=300',
  'Access-Control-Allow-Origin': '*',
}));

app.get('/healthz', (c) => c.text('ok'));

app.get('/og/:did/:file', (c) => {
  const did = c.req.param('did');
  const rkey = c.req.param('file').replace(/\.png$/, '');
  if (!SHARED_ROUTE.test(`/app/document/${did}/${rkey}`)) return c.notFound();
  return previewImage(c.env, c.req.raw, c.executionCtx, did, rkey);
});

app.delete('/og/:did/:file', (c) => {
  const did = c.req.param('did');
  const rkey = c.req.param('file').replace(/\.png$/, '');
  if (!SHARED_ROUTE.test(`/app/document/${did}/${rkey}`)) return c.notFound();
  return purgePreviewImages(c.env, c.req.raw, did, rkey);
});

app.get('/og/sheet/:did/:file', (c) => {
  const did = c.req.param('did');
  const rkey = c.req.param('file').replace(/\.png$/, '');
  if (!SHARED_SHEET_ROUTE.test(`/app/sheets/${did}/${rkey}`)) return c.notFound();
  return previewImage(c.env, c.req.raw, c.executionCtx, did, rkey, 'sheet');
});

app.delete('/og/sheet/:did/:file', (c) => {
  const did = c.req.param('did');
  const rkey = c.req.param('file').replace(/\.png$/, '');
  if (!SHARED_SHEET_ROUTE.test(`/app/sheets/${did}/${rkey}`)) return c.notFound();
  return purgePreviewImages(c.env, c.req.raw, did, rkey, 'sheet');
});

app.get('/og/template/:did/:file', (c) => {
  const did = c.req.param('did');
  const rkey = c.req.param('file').replace(/\.png$/, '');
  if (!SHARED_TEMPLATE_ROUTE.test(`/app/templates/${did}/${rkey}`)) return c.notFound();
  return previewImage(c.env, c.req.raw, c.executionCtx, did, rkey, 'template');
});

app.delete('/og/template/:did/:file', (c) => {
  const did = c.req.param('did');
  const rkey = c.req.param('file').replace(/\.png$/, '');
  if (!SHARED_TEMPLATE_ROUTE.test(`/app/templates/${did}/${rkey}`)) return c.notFound();
  return purgePreviewImages(c.env, c.req.raw, did, rkey, 'template');
});

app.all('*', async (c) => {
  const url = new URL(c.req.url);
  const reading = c.req.method === 'GET' || c.req.method === 'HEAD';
  const sharedDoc = reading ? url.pathname.match(SHARED_ROUTE) : null;
  const sharedSheet = reading && !sharedDoc ? url.pathname.match(SHARED_SHEET_ROUTE) : null;
  const sharedTemplate = reading && !sharedDoc && !sharedSheet ? url.pathname.match(SHARED_TEMPLATE_ROUTE) : null;
  const shared = sharedDoc || sharedSheet || sharedTemplate;
  if (shared) {
    const response = await sharedPage(c.env, c.req.raw, shared[1], decodeURIComponent(shared[2]), sharedSheet ? 'sheet' : sharedTemplate ? 'template' : 'document');
    return new Response(response.body, { status: response.status, headers: securityHeaders(new Headers(response.headers)) });
  }
  const route = routeFor(url.pathname);
  if (route && 'redirect' in route) return c.redirect(`${route.redirect}${url.search}`, 301);
  const request = route ? new Request(new URL(route.asset, url), c.req.raw) : c.req.raw;
  const response = await c.env.ASSETS.fetch(request);
  const headers = securityHeaders(new Headers(response.headers));
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/assets/') && response.ok) headers.set('Cache-Control', 'public, max-age=300, must-revalidate');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
});

export default app;
