import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { Response as WorkerResponse } from 'miniflare';
import {
  cleanPostTags, firstImage, postAddress, postFrom, postPath, postRecord, postUri, publicationAddress, publicationFrom, publicationPath, publicationUri, sameAsPost, WELL_KNOWN,
} from '../src/shared/publishing.ts';
import { publishingAccessOutdated } from '../src/shared/access.ts';
import { oauthScope } from '../src/shared/metadata.ts';
import config from '../app.config.json' with { type: 'json' };
import { sampleDocument } from './document-sample.ts';
// @ts-ignore: plain JavaScript, shared with the browser tests.
import { startWorker } from './liveWorker.mjs';

const ANN = `did:plc:${'ann'.repeat(8)}`;
const PUB = '3lpub', KEY = '3lpost';
const now = '2027-01-02T10:00:00.000Z', later = '2027-01-03T10:00:00.000Z';
const site = publicationUri(ANN, PUB);
const details = { site, description: '', tags: ['one'] };

test('a publication is AT Drive\'s only at its own address', () => {
  const host = (value: unknown) => publicationFrom(ANN, PUB, value)?.host;
  assert.equal(host({ name: 'Blog', url: publicationAddress(ANN, PUB) }), 'drive');
  assert.equal(host({ name: 'Blog', url: `${publicationAddress(ANN, PUB)}/` }), 'drive');
  assert.equal(host({ name: 'Blog', url: publicationAddress(ANN, 'other') }), 'other');
  assert.equal(host({ name: 'Blog', url: 'https://ann.leaflet.pub' }), 'leaflet');
  assert.equal(host({ name: 'Blog', url: 'https://ann.example', theme: { $type: 'pub.leaflet.publication#theme' } }), 'leaflet');
  assert.equal(host({ name: 'Blog', url: 'https://notleaflet.pub' }), 'other');
  for (const url of ['javascript:alert(1)', 'http://ann.example', '', 4]) assert.equal(host({ name: 'Blog', url }), undefined, String(url));
  assert.equal(postAddress(publicationFrom(ANN, PUB, { name: 'B', url: 'https://ann.example/blog/' })!, '/3l'), 'https://ann.example/blog/3l');
});

test('a post has the document\'s text and only that', () => {
  const record = postRecord(KEY, { ...sampleDocument, secret: 1 }, details, now);
  assert.deepEqual(Object.keys(record).sort(), ['$type', 'content', 'description', 'path', 'publishedAt', 'site', 'tags', 'textContent', 'title']);
  assert.deepEqual(record.content, { $type: 'pub.leaflet.content', pages: sampleDocument.pages });
  assert.equal(record.path, `/${KEY}`);
  assert.equal(record.description, 'Hello Who');
  const text = String(record.textContent);
  assert.ok(text.startsWith('Hello\n\nWho\n\n'));
  assert.ok(text.includes('one\ntwo') && text.includes('a\tb'), text);
  assert.ok(!text.includes('undefined'));
  assert.equal(firstImage(postFrom(KEY, record).pages), 'bafkrei');
});

test('updating a post keeps when it was published and what other apps added', () => {
  const bskyPostRef = { uri: 'at://x', cid: 'y' };
  const before = { ...postRecord(KEY, sampleDocument, details, now), bskyPostRef };
  assert.equal(sameAsPost(before, sampleDocument), true);
  // As a host gives it back.
  const shuffled = JSON.parse(JSON.stringify(before), (_, value) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).reverse()) : value));
  assert.equal(sameAsPost(shuffled, sampleDocument), true);
  const changed = { ...sampleDocument, title: 'New' };
  assert.equal(sameAsPost(before, changed), false);
  const next = postRecord(KEY, changed, { site, description: 'Mine', tags: [] }, later, before);
  assert.deepEqual([next.title, next.description, next.tags, next.publishedAt, next.updatedAt, next.bskyPostRef], ['New', 'Mine', undefined, now, later, bskyPostRef]);
});

test('tags are tidied', () => {
  assert.deepEqual(cleanPostTags(' #Travel, travel,,  two   words ,# '), ['Travel', 'two words']);
});

test('a sign-in from before publishing is spotted', () => {
  const scope = oauthScope(config.scope);
  assert.equal(publishingAccessOutdated(scope), false);
  assert.equal(publishingAccessOutdated(scope.replace(' repo:site.standard.document', '')), true);
  assert.equal(publishingAccessOutdated('atproto transition:generic'), false);
});

// --- The pages, from the real Worker ---

const records = new Map<string, Record<string, unknown>>();
let down = false;
const worker = await startWorker({
  admin: ANN, dids: [ANN], pds: 'https://pds.example',
  assets: (request: Request) => {
    const file = new URL(request.url).pathname;
    return new WorkerResponse(readFileSync(new URL(`../public${file}.html`, import.meta.url)), { headers: { 'Content-Type': 'text/html' } });
  },
  outside: (request: Request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'pds.example') return undefined;
    if (down) return new WorkerResponse('{}', { status: 500 });
    const { repo, collection, rkey } = Object.fromEntries(url.searchParams);
    if (url.pathname.endsWith('listRecords')) return WorkerResponse.json({ records: [...records].filter(([uri]) => uri.startsWith(`at://${repo}/${collection}/`)).map(([uri, value]) => ({ uri, value })) });
    const value = records.get(`at://${repo}/${collection}/${rkey}`);
    return value ? WorkerResponse.json({ value }) : WorkerResponse.json({ error: 'RecordNotFound' }, { status: 400 });
  },
});
after(() => worker.stop());
records.set(site, { name: 'Ann & "co" </script>', url: publicationAddress(ANN, PUB) });
records.set(postUri(ANN, KEY), postRecord(KEY, { ...sampleDocument, title: '</script><b>' }, details, now));
records.set(postUri(ANN, '3lnewer'), postRecord('3lnewer', { ...sampleDocument, title: 'Newer' }, details, later));
records.set(postUri(ANN, '3lelse'), postRecord('3lelse', { ...sampleDocument, title: 'Elsewhere' }, { ...details, site: publicationUri(ANN, 'other') }, now));
records.set(publicationUri(ANN, 'leaflet'), { name: 'Theirs', url: 'https://ann.leaflet.pub' });
const get = async (path: string) => { const response = await fetch(new URL(path, worker.url)); return { status: response.status, headers: response.headers, text: await response.text() }; };
const inlinedIn = (html: string) => JSON.parse(html.match(/id="docs-shared">(.*?)<\/script>/s)![1]);

test('a publication\'s address is proved on .well-known, but only one of AT Drive\'s', async () => {
  const found = await get(`${WELL_KNOWN}${publicationPath(ANN, PUB)}`);
  assert.deepEqual([found.status, found.text], [200, site]);
  for (const path of ['', '/', '/app', publicationPath(ANN, 'nope'), publicationPath(ANN, 'leaflet'), postPath(ANN, PUB, KEY)]) assert.equal((await get(`${WELL_KNOWN}${path}`)).status, 404, path);
});

test('a post\'s page names its record and can\'t be broken out of', async () => {
  const page = await get(postPath(ANN, PUB, KEY));
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(`<link rel="site.standard.document" href="${postUri(ANN, KEY)}">`));
  assert.ok(page.text.includes(`<link rel="canonical" href="${config.origin}${postPath(ANN, PUB, KEY)}">`));
  assert.ok(!page.text.includes('<b>'));
  assert.ok(page.headers.get('Content-Security-Policy'));
  assert.equal(inlinedIn(page.text).post.title, '</script><b>');
});

test('a publication lists its own posts, newest first, without their text', async () => {
  const page = await get(publicationPath(ANN, PUB));
  assert.equal(page.status, 200);
  const { posts } = inlinedIn(page.text);
  assert.deepEqual(posts.map(({ title }: { title: string }) => title), ['Newer', '</script><b>']);
  assert.equal(posts[0].pages, undefined);
});

test('what isn\'t there is a 404, and a host that\'s down isn\'t', async () => {
  for (const path of [postPath(ANN, PUB, 'nope'), postPath(ANN, PUB, '3lelse'), publicationPath(ANN, 'leaflet')]) {
    const page = await get(path);
    assert.equal(page.status, 404, path);
    assert.ok(page.text.includes('content="noindex"'));
  }
  down = true;
  assert.ok((await get(publicationPath(ANN, PUB))).status >= 400);
  down = false;
});
