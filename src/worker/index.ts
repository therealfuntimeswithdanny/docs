import { Hono } from 'hono';
import config from '../../app.config.json' with { type: 'json' };
import { clientMetadata, signInOrigin } from '../shared/metadata.ts';
import { anonymousForm, type AnonymousFormEnv } from './anonymousForm.ts';
import { auth } from './auth/index.ts';
import { formCopy, type FormCopyEnv } from './formCopy.ts';
import { canonicalFor, cleanUpDomains, customTarget, domains, type DomainsEnv, hostRole } from './domains.ts';
import { formLog, type FormLogEnv } from './formLog.ts';
import { live, type LiveEnv } from './live.ts';
import { market, type MarketEnv } from './market.ts';
import { syncMarket } from './marketIndex.ts';
import { notices } from './notices.ts';
import type { AuthEnv } from './auth/util.ts';
import { publishedPage, publishing } from './publishing.ts';
import { withRanges } from './range.ts';
import { pageAsset } from '../shared/pages.ts';
import { routeFor } from './routes.ts';
import { previewImage, purgePreviewImages, sharedPage, type ShareEnv } from './share.ts';
import { SHARED_DECK_ROUTE } from '../shared/deckShare.ts';
import { SHARED_ROUTE } from '../shared/share.ts';
import { SHARED_SHEET_ROUTE } from '../shared/sheetShare.ts';
import { TEMPLATE_KIND_IDS, TEMPLATE_KINDS, templateRoute } from '../shared/templates.ts';

// The Worker only serves the app: static assets (with security headers), the
// OAuth client metadata document, and each page's HTML file (see routes.ts). Documents
// live in each person's own PDS; what is kept here from them is a copy of
// responses to forms that hide their scores (see formLog.ts), encrypted and for
// a while, changes to group documents being edited together (see live.ts), and
// who shared something with whom, to notify them (see notices.ts). It also
// creates accounts and remembers Google and GitHub links (see auth/).
// It emails people copies of their form responses when they ask (formCopy.ts),
// and saves the answers of people who don't sign in (anonymousForm.ts).
// Shared documents and published templates are public records it reads to write link previews, and
// their preview images are kept in R2 (see share.ts). People can serve their
// shared files from their own domains too (see domains.ts), and publish
// documents as posts with pages here (see publishing.ts). The template
// marketplace lists published templates from an index kept here (see market.ts).

type Env = ShareEnv & AuthEnv & FormLogEnv & FormCopyEnv & LiveEnv & DomainsEnv & AnonymousFormEnv & MarketEnv;

const DAILY = '17 4 * * *';

const app = new Hono<{ Bindings: Env }>();

// `respond`: the page people answer a form on, which can load Turnstile for
// someone who isn't signed in.
const securityHeaders = (headers: Headers, respond = false) => {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (headers.get('Content-Type')?.includes('text/html')) {
    headers.set('Content-Security-Policy', [
      "default-src 'self'",
      // The Font Awesome kit, for icons in documents: its loader, and the
      // files it then runs inline, each allowed only by its fingerprint.
      // Cloudflare Web Analytics, whose script Cloudflare adds to each page.
      `script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com https://kit.fontawesome.com ${config.fontAwesome.scriptHashes.map((hash) => `'${hash}'`).join(' ')}${respond ? ' https://challenges.cloudflare.com' : ''}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
      "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
      "img-src 'self' blob: data: https:",
      "media-src 'self' blob: https:",
      // Sign-in and storage talk to whichever PDS the person uses.
      // The site's own WebSocket (live editing) by name: not every browser
      // counts it as 'self'.
      `connect-src 'self' https: wss://${new URL(config.origin).host} blob: data:`,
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

// What a custom domain loads besides the files on it.
const CUSTOM_ASSETS = /^\/(assets\/|favicons\/|theme\.js$|robots\.txt$)/;

// Before everything else: a custom domain reaches none of the app's own routes.
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  const env = c.env ?? {};
  // Without the database (previews) there are no custom domains to serve.
  const role = env.DOMAINS ? hostRole(url.hostname, env) : 'app';
  if (role === 'app') return next();
  // The catch-all route custom domains need also matches our other services.
  // Their routes should keep them away from here; if one doesn't, pass it on.
  if (role === 'neighbor') return fetch(c.req.raw);
  const elsewhere = (to: string) => new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store' } });
  const origin = env.APP_ORIGIN || config.origin;
  if (role === 'target') return elsewhere(origin);
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return c.text('Method not allowed', 405);
  // Cloudflare proves a domain for its certificate on these paths.
  if (/^\/\.well-known\/(acme-challenge|pki-validation|cf-custom-hostname-challenge)\//.test(url.pathname)) return fetch(c.req.raw);
  if (url.pathname.startsWith('/.well-known/')) return c.text('Not found', 404);
  if (CUSTOM_ASSETS.test(url.pathname)) return asset(env, c.req.raw, c.req.raw);
  const target = await customTarget(env, url);
  if ('redirect' in target) return elsewhere(target.redirect);
  const { kind, did, rkey, canonical } = target;
  const response = await sharedPage(env, c.req.raw, did, rkey, kind, { canonical, domain: { kind, did, rkey, app: origin } });
  // Not shared (or no longer): nothing to show here.
  if (response.status === 404) return elsewhere(origin);
  return new Response(response.body, { status: response.status, headers: securityHeaders(new Headers(response.headers)) });
});

app.get('/oauth-client-metadata.json', (c) => c.json(clientMetadata({ ...config, origin: signInOrigin(config.origin, new URL(c.req.url)) }), 200, {
  'Cache-Control': 'public, max-age=300',
  'Access-Control-Allow-Origin': '*',
}));

app.get('/healthz', (c) => c.text('ok'));

app.route('/', auth);
app.route('/', formLog);
app.route('/', formCopy);
app.route('/', anonymousForm);
app.route('/', live);
app.route('/', notices);
app.route('/', domains);
app.route('/', market);
app.route('/', publishing);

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

app.on(['GET', 'DELETE'], '/og/deck/:did/:file', (c) => {
  const did = c.req.param('did');
  const rkey = c.req.param('file').replace(/\.png$/, '');
  if (!SHARED_DECK_ROUTE.test(`/app/decks/${did}/${rkey}`)) return c.notFound();
  return c.req.method === 'DELETE'
    ? purgePreviewImages(c.env, c.req.raw, did, rkey, 'deck')
    : previewImage(c.env, c.req.raw, c.executionCtx, did, rkey, 'deck');
});

for (const kind of TEMPLATE_KIND_IDS) {
  const { image, path, share } = TEMPLATE_KINDS[kind];
  app.on(['GET', 'DELETE'], `/og/${image}/:did/:file`, (c) => {
    const did = c.req.param('did');
    const rkey = c.req.param('file').replace(/\.png$/, '');
    if (templateRoute(`${path}/${did}/${rkey}`)?.view !== 'shared') return c.notFound();
    return c.req.method === 'DELETE'
      ? purgePreviewImages(c.env, c.req.raw, did, rkey, share)
      : previewImage(c.env, c.req.raw, c.executionCtx, did, rkey, share);
  });
}

app.all('*', async (c) => {
  const url = new URL(c.req.url);
  const reading = c.req.method === 'GET' || c.req.method === 'HEAD';
  const sharedDoc = reading ? url.pathname.match(SHARED_ROUTE) : null;
  const sharedSheet = reading && !sharedDoc ? url.pathname.match(SHARED_SHEET_ROUTE) : null;
  const sharedDeck = reading ? url.pathname.match(SHARED_DECK_ROUTE) : null;
  const template = reading ? templateRoute(url.pathname) : undefined;
  const shared = sharedDoc ? { kind: 'document' as const, did: sharedDoc[1], rkey: decodeURIComponent(sharedDoc[2]) }
    : sharedSheet ? { kind: 'sheet' as const, did: sharedSheet[1], rkey: decodeURIComponent(sharedSheet[2]) }
      : sharedDeck ? { kind: 'deck' as const, did: sharedDeck[1], rkey: decodeURIComponent(sharedDeck[2]) }
        : template?.view === 'shared' ? { kind: TEMPLATE_KINDS[template.kind].share, did: template.did, rkey: template.rkey } : undefined;
  if (shared) {
    const canonical = shared.kind === 'document' || shared.kind === 'sheet' || shared.kind === 'deck' ? await canonicalFor(c.env ?? {}, shared.did, shared.kind, shared.rkey) : undefined;
    const response = await sharedPage(c.env, c.req.raw, shared.did, shared.rkey, shared.kind, { canonical });
    return new Response(response.body, { status: response.status, headers: securityHeaders(new Headers(response.headers)) });
  }
  const published = reading ? await publishedPage(c.env, c.req.raw) : undefined;
  if (published) return new Response(published.body, { status: published.status, headers: securityHeaders(new Headers(published.headers)) });
  const route = routeFor(url.pathname);
  if (route && 'redirect' in route) return c.redirect(`${route.redirect}${url.search}`, 301);
  const request = route ? new Request(new URL(route.asset, url), c.req.raw) : c.req.raw;
  return asset(c.env, c.req.raw, request, route?.asset === pageAsset('respond'));
});

// A static file, with its security and cache headers.
async function asset(env: Env, asked: Request, request: Request, respond = false): Promise<Response> {
  const url = new URL(asked.url);
  const path = url.pathname;
  const video = path.startsWith('/videos/');
  const found = await env.ASSETS.fetch(request);
  const response = video ? await withRanges(asked, found) : found;
  const headers = securityHeaders(new Headers(response.headers), respond);
  // The site's pages ask for a video by its version, so that copy never changes.
  if (video && response.ok && url.searchParams.has('v')) headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  // Most of the app's code is in files named after what's in them.
  if (path.startsWith('/assets/') && response.ok) headers.set('Cache-Control', /^\/assets\/chunks\/.*-[A-Z0-9]{8}\.js$/.test(path) ? 'public, max-age=31536000, immutable' : 'public, max-age=300, must-revalidate');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default Object.assign(app, {
  // See wrangler.toml. Once a day: domains that never started working. Every few
  // minutes: templates and likes that are new in the marketplace.
  scheduled: (event: { cron: string }, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }) => {
    if (event.cron === DAILY) ctx.waitUntil(cleanUpDomains(env));
    else if (env.MARKET) ctx.waitUntil(syncMarket(env.MARKET));
  },
});
