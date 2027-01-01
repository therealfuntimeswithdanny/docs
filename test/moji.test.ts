import assert from 'node:assert/strict';
import { test } from 'node:test';
import { richTextSegments } from '../src/client/editor/export.ts';
import { docFromLeaflet, leafletBlocksFromDoc } from '../src/client/editor/leaflet.ts';
import { mojiFrom, mojiUrl } from '../src/client/icons/moji.ts';
import { cleanStyle } from '../src/client/sheets/model.ts';
import { iconFacets, namedIn, placedIcons } from '../src/shared/commentIcons.ts';
import { groupFrom } from '../src/shared/groups.ts';
import { cellIconFrom, ICON_FEATURE, iconFrom, MOJI_FEATURE, mojiName } from '../src/shared/icons.ts';
import { shareDescription } from '../src/shared/share.ts';

const DID = `did:plc:${'a'.repeat(24)}`;
const PNG = 'bafkreipng234567', GIF = 'bafkreigif234567';
const blob = (cid: string) => ({ $type: 'blob', ref: { $link: cid }, mimeType: 'image/png', size: 10 });
const item = (extra: Record<string, unknown> = {}) => ({ did: DID, name: ':blob-cat:', alt: 'A cat', formats: { $type: 'blue.moji.collection.item#formats_v1', png_128: blob(PNG), gif_128: blob(GIF) }, ...extra });
const facetOf = (byteStart: number, byteEnd: number, extra: Record<string, unknown> = {}, more: unknown[] = []) => ({
  index: { byteStart, byteEnd },
  features: [{ $type: MOJI_FEATURE, did: DID, name: ':blob-cat:', alt: 'A cat', formats: { $type: `${MOJI_FEATURE}#formats_v1`, gif_128: GIF, png_128: PNG }, ...extra }, ...more],
});
const documentWith = (plaintext: string, facets: unknown[]) => ({
  title: 'T', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ block: { $type: 'pub.leaflet.blocks.text', plaintext, facets } }] }],
});

test('an emoji in a document is saved as Blue Emoji’s own facet, and ours only for its size', () => {
  const text = 'é :blob-cat: :blob-cat: fin';
  const facets = [facetOf(3, 13), facetOf(14, 24, {}, [{ $type: ICON_FEATURE, name: 'blob-cat', style: 'bluemoji', size: 200, rotate: 90 }])];
  const doc = docFromLeaflet(documentWith(text, facets));
  const [saved] = leafletBlocksFromDoc(doc);
  assert.equal(saved.block.plaintext, text);
  assert.deepEqual(saved.block.facets, facets);
  assert.equal(richTextSegments(text, facets).filter((segment) => segment.icon?.did === DID).length, 2);
  assert.equal(shareDescription(documentWith(text, facets)).replace(/\s+/g, ' '), 'é fin');
});

test('a facet from elsewhere is read with care', () => {
  for (const bad of [{ did: 'did:plc:x' }, { did: undefined }, { name: ':a b:' }, { name: ':"><img>:' }, { name: 5 }]) {
    assert.equal(docFromLeaflet(documentWith(':blob-cat:', [facetOf(0, 10, bad)])).child(1).textContent, ':blob-cat:');
  }
  // An emoji's style without the emoji isn't one, nor is a formats that's nonsense a problem.
  assert.deepEqual(placedIcons(':blob-cat:', [{ index: { byteStart: 0, byteEnd: 10 }, features: [{ $type: ICON_FEATURE, name: 'blob-cat', style: 'bluemoji' }] }]), []);
  assert.equal(iconFrom({ style: 'bluemoji', name: 'blob-cat', did: DID, formats: 'png_128:../../x nope:abcdefghijkl' })?.formats, undefined);
  assert.equal(iconFrom({ style: 'bluemoji', name: 'blob-cat', did: DID, color: '#ff0000' })?.color, '');
});

test('an emoji in a comment stands for its own name only', () => {
  const text = 'hi :blob_cat: and :star:';
  const [first] = namedIn(text);
  const icons = [{ start: first.start, end: first.end, icon: { name: 'blob_cat', style: 'bluemoji' as const, did: DID, formats: `png_128:${PNG}` } }];
  const facets = iconFacets(text, icons);
  assert.deepEqual(facets[0].features, [{ $type: MOJI_FEATURE, did: DID, name: ':blob_cat:', formats: { $type: `${MOJI_FEATURE}#formats_v1`, png_128: PNG } }]);
  assert.deepEqual(placedIcons(text, facets), [{ start: 3, end: 13, icon: { name: 'blob_cat', style: 'bluemoji', did: DID } }]);
  assert.deepEqual(placedIcons('rude words here', [facetOf(0, 10)]), []);
});

test('cells, forms and groups keep whose emoji it is', () => {
  const icon = `bluemoji/${DID}/blob-cat`;
  assert.deepEqual(cleanStyle({ icon }), { icon });
  assert.equal(cleanStyle({ icon: 'bluemoji/blob-cat' }), undefined);
  assert.equal(cellIconFrom(`${icon}/x`), undefined);
  assert.equal(cellIconFrom('solid/star')?.name, 'star');
  const plain = { name: 'blob-cat', style: 'bluemoji' as const, did: DID };
  assert.deepEqual(groupFrom({ name: 'Crew', icon: { ...plain, alt: 'x' } }).icon, plain);
});

test('only emoji that can be shown to anyone are offered', () => {
  assert.deepEqual(mojiFrom(item()), { name: 'blob-cat', did: DID, alt: 'A cat', formats: `gif_128:${GIF} png_128:${PNG}` });
  assert.equal(mojiFrom(item({ did: undefined, uri: `at://${DID}/blue.moji.collection.item/blob-cat` }))?.did, DID);
  assert.equal(mojiFrom(item({ adultOnly: true })), undefined);
  assert.equal(mojiFrom(item({ labels: { values: [{ val: 'porn' }] } })), undefined);
  assert.equal(mojiFrom(item({ formats: { lottie: blob(PNG) } })), undefined);
  // An old record's animation is bytes, which have no address.
  assert.equal(mojiFrom(item({ formats: { apng_128: { $bytes: 'AAAA' } } })), undefined);
  // Asking for it by name would find nothing.
  assert.equal(mojiFrom(item({ uri: `at://${DID}/blue.moji.collection.item/other_1f2e` })), undefined);
  assert.equal(mojiFrom(item({ name: '猫', uri: `at://${DID}/blue.moji.collection.item/xn--z7x` }))?.name, '猫');
  assert.equal(mojiFrom(undefined), undefined);
});

test('names', () => {
  assert.equal(mojiName(':猫_1:'), '猫_1');
  for (const bad of ['', ':', 'Cat', 'a/b', 'a b', '-a', 'a:b', 'a'.repeat(65)]) assert.equal(mojiName(bad), undefined, bad);
});

test('an emoji is looked up at moji.blue alone, and again after it was down', async (t) => {
  const asked: string[] = [];
  let answer = () => new Response('', { status: 503 });
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(init.credentials, 'omit');
    asked.push(`${url.origin}${url.pathname}`);
    return answer();
  });
  const found = (extra = {}) => () => Response.json({ item: item({ uri: `at://${DID}/blue.moji.collection.item/blob-cat`, ...extra }) });
  const cat = { name: 'blob-cat', did: DID };
  await assert.rejects(mojiUrl(cat));
  answer = () => { throw new TypeError('offline'); };
  await assert.rejects(mojiUrl(cat));
  answer = found();
  assert.equal(new URL((await mojiUrl(cat))!).searchParams.get('url'), `https://moji.blue/img/${encodeURIComponent(DID)}/${GIF}`);
  assert.deepEqual(new Set(asked), new Set(['https://moji.blue/xrpc/blue.moji.collection.getItem']));
  // For adults, another emoji than the one asked for, taken down, and a name none can have.
  answer = found({ name: ':rude-cat:', uri: `at://${DID}/blue.moji.collection.item/rude-cat`, adultOnly: true });
  assert.equal(await mojiUrl({ name: 'rude-cat', did: DID }), undefined);
  answer = found();
  assert.equal(await mojiUrl({ name: 'other-cat', did: DID }), undefined);
  answer = () => Response.json({ error: 'NotFound' }, { status: 404 });
  assert.equal(await mojiUrl({ name: 'gone-cat', did: DID }), undefined);
  assert.equal(await mojiUrl({ name: 'ab--cat', did: DID }), undefined);
});
