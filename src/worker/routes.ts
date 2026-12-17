// Maps a request path to the static asset that answers it.
// /            the landing page (index.html)
// /app, /app/… the app shell (app.html); the client routes from there
// /d/{rkey}    old document links, moved to /app/document/{rkey}
export type Route = { asset: string } | { redirect: string } | undefined;

export function routeFor(pathname: string): Route {
  const legacy = pathname.match(/^\/d\/([^/]+)\/?$/);
  if (legacy) return { redirect: `/app/document/${legacy[1]}` };
  if (pathname === '/app' || pathname.startsWith('/app/')) return { asset: '/app' };
  return undefined;
}
