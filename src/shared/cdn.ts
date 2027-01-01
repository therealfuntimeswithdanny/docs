import config from '../../app.config.json' with { type: 'json' };

// Images that are already public load through atCDN (cdn.coffeencode.cc),
// which caches them at the edge and finds each account's PDS itself.
// Only public images go this way: a document image loads through it only when
// its blob is public on the repo (isPublicBlob); any other still comes from
// the person's own PDS through their private space, with their sign-in.
export const CDN_ORIGIN = 'https://cdn.coffeencode.cc';

// A public picture on another site, through our image proxy, which keeps a copy
// and makes it smaller. What coffeencode.cc serves already needs no proxy. What
// comes back is a new picture, so a download or a copy asks for the original.
export function proxied(url: string): string {
  if (/(^|\.)coffeencode\.cc$/.test(new URL(url).hostname)) return url;
  const through = new URL(config.imageProxy);
  through.searchParams.set('url', url);
  return through.href;
}

// A profile picture URL from the Bluesky AppView (cdn.bsky.app/img/…). atCDN
// takes the same /img/{type}/plain/{did}/{cid}@{ext} paths, so only the host
// changes. Any other https URL goes through the proxy; anything else is dropped.
export function cdnAvatar(url: unknown): string | undefined {
  if (typeof url !== 'string' || !url.startsWith('https://') || !URL.canParse(url)) return undefined;
  return url.startsWith('https://cdn.bsky.app/img/') ? `${CDN_ORIGIN}${url.slice('https://cdn.bsky.app'.length)}` : proxied(url);
}

// Whether a PDS gives a blob to anyone who asks (com.atproto.sync.getBlob
// with no sign-in): only then may it go through atCDN. A HEAD request, so no
// bytes are downloaded; any failure counts as not public.
export async function isPublicBlob(pds: string, did: string, cid: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const url = new URL('/xrpc/com.atproto.sync.getBlob', pds);
    url.search = new URLSearchParams({ did, cid }).toString();
    const response = await fetcher(url, { method: 'HEAD' });
    return response.ok;
  } catch {
    return false;
  }
}

// A public blob (an image in a shared document), served as the original file.
export const cdnBlobUrl = (did: string, cid: string) =>
  `${CDN_ORIGIN}/blob/${encodeURIComponent(did)}/${encodeURIComponent(cid)}`;
