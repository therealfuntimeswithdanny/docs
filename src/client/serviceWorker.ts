// Keeps the app itself on the device, so its pages open without waiting for the
// network: their HTML, code and styles, which are the same for everyone. Nobody's
// files are kept here. They're still read from their account each time.
//
// The build writes this to /sw.js with a VERSION and the FILES it keeps
// (scripts/service-worker.mjs). Each version has a cache of its own, filled whole
// before it's used, so a page never gets half of one and half of another.

import { KEPT_PAGES, pageAsset, pagePath } from '../shared/pages.ts';
import { routeFor } from '../worker/routes.ts';

declare const VERSION: string;
declare const FILES: string[];

// What TypeScript has for pages doesn't include these.
type Waiting = Event & { waitUntil(work: Promise<unknown>): void };
type Asked = Waiting & { request: Request; respondWith(answer: Promise<Response>): void };
type Scope = {
  location: Location; skipWaiting(): Promise<void>; clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', run: (event: Waiting) => void): void;
  addEventListener(type: 'fetch', run: (event: Asked) => void): void;
};
const scope = globalThis as unknown as Scope;

const PREFIX = 'app-';
const CACHE = `${PREFIX}${VERSION}`;
const files = new Set(FILES);
// Named after what's in them, so one is right whichever version asks.
const CHUNK = /^\/assets\/chunks\/.*-[A-Z0-9]{8}\.js$/;
const pages = new Map(KEPT_PAGES.map((id) => [pageAsset(id), pagePath(id)]));

scope.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all([...FILES, ...pages.values()].map(async (path) => {
      const response = await fetch(path, { cache: CHUNK.test(path) ? 'default' : 'reload' });
      if (!response.ok || response.redirected) throw new Error(`${path}: ${response.status}`);
      await cache.put(path, response);
    }));
    await scope.skipWaiting();
  })());
});

scope.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // The version before is kept for tabs that are still on it.
    const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
    await Promise.all(old.slice(0, -1).map((name) => caches.delete(name)));
    await scope.clients.claim();
  })());
});

const keptOr = async (path: string, request: Request) => await (await caches.open(CACHE)).match(path) ?? fetch(request);

async function chunk(path: string, request: Request) {
  const found = await caches.match(path);
  if (found) return found;
  const response = await fetch(request);
  if (response.ok) { const copy = response.clone(); void caches.open(CACHE).then((cache) => cache.put(path, copy)).catch(() => { /* no room */ }); }
  return response;
}

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== scope.location.origin) return;
  if (CHUNK.test(pathname)) { event.respondWith(chunk(pathname, request)); return; }
  if (files.has(pathname)) { event.respondWith(keptOr(pathname, request)); return; }
  const route = routeFor(pathname);
  const page = route && 'asset' in route ? pages.get(route.asset) : undefined;
  if (page) event.respondWith(keptOr(page, request));
});
