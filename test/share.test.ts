import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePds, SHARED_ROUTE, shareDescription, sharedPath, shareTitle } from '../src/shared/share.ts';
import { inlineJson, previewImagePrefix, previewTags } from '../src/worker/share.ts';

const text = (plaintext: string) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext } });
const doc = (blocks: unknown[]) => ({ $type: 'pub.leaflet.document', title: 'Trip', pages: [{ blocks }] });

test('the description is the first two non-empty lines of the body', () => {
  const document = doc([
    { block: { $type: 'pub.leaflet.blocks.image' } },
    text(''),
    { block: { $type: 'pub.leaflet.blocks.header', level: 1, plaintext: 'Packing   list' } },
    text('Bring boots\nand a hat'),
  ]);
  assert.equal(shareDescription(document), 'Packing list Bring boots');
});

test('list items count as lines', () => {
  const list = { block: { $type: 'pub.leaflet.blocks.unorderedList', children: [
    { content: { plaintext: 'One' }, children: [{ content: { plaintext: 'Nested' } }] },
  ] } };
  assert.equal(shareDescription(doc([list])), 'One Nested');
});

test('long descriptions are cut with an ellipsis', () => {
  const result = shareDescription(doc([text('x'.repeat(500))]), 50);
  assert.equal(result.length, 50);
  assert.ok(result.endsWith('…'));
});

test('an empty document has an empty description and a fallback title', () => {
  assert.equal(shareDescription({}), '');
  assert.equal(shareTitle({ document: {} }), 'Untitled document');
  assert.equal(shareTitle({ title: ' Notes ' }), 'Notes');
});

test('shared links have a DID and an rkey; private links do not match', () => {
  const path = sharedPath('did:plc:abc123', '3lxyz');
  assert.equal(path, '/app/document/did:plc:abc123/3lxyz');
  assert.deepEqual([...path.match(SHARED_ROUTE)!].slice(1), ['did:plc:abc123', '3lxyz']);
  assert.equal('/app/document/3lxyz'.match(SHARED_ROUTE), null);
  assert.equal('/app/document/not-a-did/3lxyz'.match(SHARED_ROUTE), null);
  assert.ok('/app/document/did:web:example.com/3lxyz/'.match(SHARED_ROUTE));
});

test('inlined JSON cannot close its script element', () => {
  const json = inlineJson({ title: '</script><script>alert(1)</script>', amp: '&' });
  assert.ok(!json.includes('<'));
  assert.ok(!json.includes('&'));
  assert.deepEqual(JSON.parse(json), { title: '</script><script>alert(1)</script>', amp: '&' });
});

test('preview tags carry the title, description and image, escaped', () => {
  const html = previewTags({
    did: 'did:plc:abc', rkey: '3l', pds: 'https://pds.example', cid: 'bafyreiabcdefghijklmnop',
    title: 'Tom & "Jerry" <3', document: doc([text('First line'), text('Second line'), text('Third')]),
  }, 'https://docs.example');
  assert.match(html, /<meta property="og:title" content="Tom &amp; &quot;Jerry&quot; &lt;3">/);
  assert.match(html, /<meta property="og:description" content="First line Second line">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/docs\.example\/og\/did:plc:abc\/3l\.png\?v=efghijklmnop">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
});

test('the PDS comes from the DID document', async () => {
  const fake = (async (url: string) => {
    assert.equal(url, 'https://plc.directory/did:plc:abc');
    return new Response(JSON.stringify({ service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example/' }] }));
  }) as typeof fetch;
  assert.equal(await resolvePds('did:plc:abc', fake), 'https://pds.example');
  assert.equal(await resolvePds('did:key:abc', fake), undefined);
});

test('preview images are stored under sessions/ and the page URL without https://', () => {
  assert.equal(
    previewImagePrefix(new URL('https://docs.coffeencode.cc/og/did:plc:abc/3l.png?v=1'), 'did:plc:abc', '3l'),
    'sessions/docs.coffeencode.cc/app/document/did:plc:abc/3l/',
  );
});

test('a comment anchor finds its own occurrence of a repeated phrase', async () => {
  const { anchorAt, findAnchor } = await import('../src/shared/anchors.ts');
  const text = 'The cat sat. Later, the cat ran off. Finally the cat slept.';
  const start = text.indexOf('the cat ran');
  const anchor = anchorAt(text, start, start + 'the cat'.length)!;
  assert.equal(anchor.quote, 'the cat');
  const edited = `A new opening line. ${text}`;
  assert.equal(findAnchor(edited, anchor), edited.indexOf('the cat ran'));
  assert.equal(findAnchor('Nothing about felines here.', anchor), -1);
  assert.equal(anchorAt(text, 3, 4), undefined); // whitespace only
});
