// Publishing a document as a post, with the Standard.site lexicons
// (https://standard.site): a public site.standard.publication record for the
// publication and a site.standard.document for each post, both in the author's
// own repo, so any app that reads them can list the post. The text is in
// Leaflet's format (pub.leaflet.content), which is what documents are kept in.
//
// A publication is either AT Drive's, with its pages at /p/{did}/{key}, or one
// the author made in another app, which shows the post at its own address. The
// Worker and the browser both use this.

import config from '../../app.config.json' with { type: 'json' };
import { blockText, resolvePds, shareDescription } from './share.ts';

export const PUBLICATION_COLLECTION = 'site.standard.publication';
export const POST_COLLECTION = 'site.standard.document';
export const CONTENT_TYPE = 'pub.leaflet.content';

// The lexicons' limits are higher; these are what the forms here take.
export const MAX_PUBLICATION_NAME = 128;
export const MAX_DESCRIPTION = 300;
export const MAX_POST_TAGS = 20;
const MAX_TAG = 50;

const DID = '(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)';
const KEY = '([a-zA-Z0-9._~:-]{1,512})';
export const PUBLICATION_ROUTE = new RegExp(`^/p/${DID}/${KEY}/?$`);
export const POST_ROUTE = new RegExp(`^/p/${DID}/${KEY}/${KEY}/?$`);
// Where an app checks that a publication's address and its record belong together.
export const WELL_KNOWN = '/.well-known/site.standard.publication';

export const publicationPath = (did: string, rkey: string) => `/p/${did}/${encodeURIComponent(rkey)}`;
export const postPath = (did: string, publication: string, rkey: string) => `${publicationPath(did, publication)}/${encodeURIComponent(rkey)}`;
export const publicationUri = (did: string, rkey: string) => `at://${did}/${PUBLICATION_COLLECTION}/${rkey}`;
export const postUri = (did: string, rkey: string) => `at://${did}/${POST_COLLECTION}/${rkey}`;
export const publicationAddress = (did: string, rkey: string) => `${config.origin}${publicationPath(did, rkey)}`;

type Json = Record<string, unknown>;
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const objectOf = (value: unknown): Json => (value && typeof value === 'object' ? value as Json : {});

// drive: its pages are AT Drive's. leaflet: Leaflet's, which shows posts in this
// format. other: a site that may or may not pick the post up.
export type PublicationHost = 'drive' | 'leaflet' | 'other';
export type Publication = { rkey: string; name: string; description: string; url: string; host: PublicationHost };

const webUrl = (value: unknown): URL | undefined => {
  const text = str(value);
  if (!URL.canParse(text)) return undefined;
  const url = new URL(text);
  return url.protocol === 'https:' ? url : undefined;
};

// Undefined for a record that can't be published to.
export function publicationFrom(did: string, rkey: string, value: unknown): Publication | undefined {
  const record = objectOf(value);
  const url = webUrl(record.url);
  if (!url) return undefined;
  const address = str(record.url).replace(/\/+$/, '');
  const leaflet = /(^|\.)leaflet\.pub$/.test(url.hostname)
    || [record.theme, record.preferences].some((part) => str(objectOf(part).$type).startsWith('pub.leaflet.'));
  return {
    rkey,
    name: str(record.name).trim() || url.host,
    description: str(record.description).trim(),
    url: address,
    host: address === publicationAddress(did, rkey) ? 'drive' : leaflet ? 'leaflet' : 'other',
  };
}

export type Post = {
  rkey: string; site: string; path: string; title: string; description: string; tags: string[];
  publishedAt: string; updatedAt: string;
  // The text, when it's in a format this app can show.
  pages?: unknown[];
};

export function postFrom(rkey: string, value: unknown): Post {
  const record = objectOf(value);
  const content = objectOf(record.content);
  return {
    rkey,
    site: str(record.site),
    path: str(record.path),
    title: str(record.title).trim() || 'Untitled',
    description: str(record.description).trim(),
    tags: Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === 'string' && Boolean(tag.trim())) : [],
    publishedAt: str(record.publishedAt),
    updatedAt: str(record.updatedAt),
    ...(content.$type === CONTENT_TYPE && Array.isArray(content.pages) ? { pages: content.pages } : {}),
  };
}

// Whether a post has a page at AT Drive, under a publication of AT Drive's.
export const shownHere = (post: Post, did: string, publication: string) =>
  post.site === publicationUri(did, publication) && post.path === `/${post.rkey}` && Boolean(post.pages);

// Where people read it.
export const postAddress = (publication: Publication, path: string) => `${publication.url}${path.startsWith('/') ? '' : '/'}${path}`;

export function cleanPostTags(typed: string): string[] {
  const seen = new Set<string>();
  for (const part of typed.split(',')) {
    const tag = [...part.replace(/\s+/g, ' ').trim().replace(/^#+/, '').trim()].slice(0, MAX_TAG).join('');
    if (tag && ![...seen].some((other) => other.toLowerCase() === tag.toLowerCase())) seen.add(tag);
  }
  return [...seen].slice(0, MAX_POST_TAGS);
}

export type PostDetails = { site: string; description: string; tags: string[] };

// The record of a post. What another app added to it (a Bluesky post, a cover)
// stays. `document` is the saved document; nothing else about it is public.
export function postRecord(rkey: string, document: Json, { site, description, tags }: PostDetails, now: string, before: Json = {}): Json {
  const { description: _description, tags: _tags, updatedAt: _updatedAt, textContent: _textContent, ...kept } = before;
  const summary = description.trim() || shareDescription(document, MAX_DESCRIPTION);
  return {
    ...kept,
    $type: POST_COLLECTION,
    site,
    path: str(before.path) || `/${rkey}`,
    title: [...(str(document.title).trim() || 'Untitled')].slice(0, 500).join(''),
    ...(summary ? { description: summary } : {}),
    ...(tags.length ? { tags } : {}),
    publishedAt: str(before.publishedAt) || now,
    ...(str(before.publishedAt) ? { updatedAt: now } : {}),
    textContent: blockText(document),
    content: { ...(objectOf(before.content).$type === CONTENT_TYPE ? objectOf(before.content) : {}), $type: CONTENT_TYPE, pages: document.pages ?? [] },
  };
}

// A record comes back from a host with its keys in another order.
const inOrder = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(inOrder);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, inOrder(item)]));
};
// Whether the document still says what its post does.
export const sameAsPost = (record: Json, document: Json) =>
  (str(document.title).trim() || 'Untitled') === str(record.title)
  && JSON.stringify(inOrder(objectOf(record.content).pages)) === JSON.stringify(inOrder(JSON.parse(JSON.stringify(document.pages ?? []))));

// The address of the first picture in a post, for its link preview.
export function firstImage(pages: unknown[] = []): string | undefined {
  for (const { block } of (objectOf(pages[0]).blocks ?? []) as Array<{ block?: Json }>) {
    const cid = str(objectOf(objectOf(block?.image).ref).$link);
    if (block?.$type === 'pub.leaflet.blocks.image' && cid) return cid;
  }
  return undefined;
}

// --- Reading them from an account's host, which needs no sign-in ---

export type PublicationPage = { did: string; pds: string; publication: Publication; posts: Array<Omit<Post, 'pages'>> };
export type PostPage = { did: string; pds: string; publication: Publication; post: Post };

async function publicRecord(pds: string, did: string, collection: string, rkey: string, fetcher: typeof fetch): Promise<Json | undefined> {
  const response = await fetcher(`${pds}/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo: did, collection, rkey })}`);
  if (!response.ok) return undefined;
  const { value } = await response.json() as { value?: unknown };
  return value && typeof value === 'object' ? value as Json : undefined;
}

// One of AT Drive's own: another app's has its pages there.
export async function fetchPublication(did: string, rkey: string, fetcher: typeof fetch = fetch): Promise<{ pds: string; publication: Publication } | undefined> {
  const pds = await resolvePds(did, fetcher);
  if (!pds) return undefined;
  const publication = publicationFrom(did, rkey, await publicRecord(pds, did, PUBLICATION_COLLECTION, rkey, fetcher));
  return publication?.host === 'drive' ? { pds, publication } : undefined;
}

export async function fetchPost(did: string, rkey: string, key: string, fetcher: typeof fetch = fetch): Promise<PostPage | undefined> {
  const found = await fetchPublication(did, rkey, fetcher);
  if (!found) return undefined;
  const value = await publicRecord(found.pds, did, POST_COLLECTION, key, fetcher);
  if (!value) return undefined;
  const post = postFrom(key, value);
  return shownHere(post, did, rkey) ? { did, ...found, post } : undefined;
}

// Its posts, newest first, from the account's latest 500.
const PAGE = 50, PAGES = 10;
export async function fetchPublicationPage(did: string, rkey: string, fetcher: typeof fetch = fetch): Promise<PublicationPage | undefined> {
  const found = await fetchPublication(did, rkey, fetcher);
  if (!found) return undefined;
  const posts: PublicationPage['posts'] = [];
  let cursor = '';
  for (let i = 0; i < PAGES; i += 1) {
    const response = await fetcher(`${found.pds}/xrpc/com.atproto.repo.listRecords?${new URLSearchParams({ repo: did, collection: POST_COLLECTION, limit: String(PAGE), ...(cursor ? { cursor } : {}) })}`);
    if (!response.ok) throw new Error(`The posts couldn't be read (${response.status}).`);
    const page = await response.json() as { records?: Array<{ uri?: string; value?: unknown }>; cursor?: string };
    for (const { uri, value } of page.records ?? []) {
      const post = postFrom(uri?.split('/').pop() ?? '', value);
      if (!shownHere(post, did, rkey)) continue;
      const { pages: _pages, ...listed } = post;
      posts.push(listed);
    }
    if (!page.cursor || page.cursor === cursor || !page.records?.length) break;
    cursor = page.cursor;
  }
  return { did, ...found, posts: posts.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0)) };
}
