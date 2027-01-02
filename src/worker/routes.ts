import { MARKET_PATH } from '../shared/market.ts';
import { movedTemplatePath, TEMPLATE_KIND_IDS, TEMPLATE_KINDS } from '../shared/templates.ts';
import { pageAsset, pageFor } from '../shared/pages.ts';

// Maps a request path to the static asset that answers it. Every page of the
// app is its own HTML file (see shared/pages.ts):
// /                     the landing page (landing/index.html); /docs, /sheets,
//                       /forms, /decks and /pricing are its neighbors there
// /help, /help/docs, …   the help pages, made from help/*.md by scripts/help.mjs
// /app                  all files (app/all.html)
// /app/docs, /app/settings, /app/document/{rkey}, …  that page's file
// /demo/docs, /demo/sheets, /demo/decks, /demo/forms  an editor to try without signing in
// /marketplace          people's published templates; it was /app/marketplace for a while
// /app/deck/template/{did}/{rkey}, …  template pages, which were at /app/deck-templates/…
// /p/{did}/{rkey}, /p/{did}/{rkey}/{post}  a publication and a post in it (see publishing.ts)
// anything else in /app goes back to /app
// /d/{rkey}             old document links, moved to /app/document/{rkey}
export type Route = { asset: string } | { redirect: string } | undefined;

export function routeFor(pathname: string): Route {
  const legacy = pathname.match(/^\/d\/([^/]+)\/?$/);
  if (legacy) return { redirect: `/app/document/${legacy[1]}` };
  if (/^\/app\/marketplace\/?$/.test(pathname)) return { redirect: MARKET_PATH };
  const moved = movedTemplatePath(pathname);
  if (moved) return { redirect: moved };
  // Not a document called “template”.
  if (TEMPLATE_KIND_IDS.some((kind) => pathname.replace(/\/$/, '') === TEMPLATE_KINDS[kind].path)) return { redirect: '/app' };
  const page = pageFor(pathname);
  if (page) return { asset: pageAsset(page) };
  if (pathname.startsWith('/app/')) return { redirect: '/app' };
  return undefined;
}
