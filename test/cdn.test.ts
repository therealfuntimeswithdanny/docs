import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cdnAvatar, cdnBlobUrl, isPublicBlob, proxied } from '../src/shared/cdn.ts';

const did = 'did:plc:l37td5yhxl2irrzrgvei4qay';
const cid = 'bafkreia6woar4xdzztr7npinlwu7suybwzvq2g7zv4clmpzkqfhzewotg4';

test('Bluesky avatar URLs move to atCDN with the same path', () => {
  assert.equal(
    cdnAvatar(`https://cdn.bsky.app/img/avatar/plain/${did}/${cid}@jpeg`),
    `https://cdn.coffeencode.cc/img/avatar/plain/${did}/${cid}@jpeg`,
  );
});

test('other https avatars go through the proxy, and anything else is dropped', () => {
  assert.equal(cdnAvatar('https://example.com/me.png'), 'https://imrs.coffeencode.cc/?url=https%3A%2F%2Fexample.com%2Fme.png');
  assert.equal(cdnAvatar('https://'), undefined);
  assert.equal(cdnAvatar('http://cdn.bsky.app/img/avatar/plain/x/y'), undefined);
  assert.equal(cdnAvatar('javascript:alert(1)'), undefined);
  assert.equal(cdnAvatar(undefined), undefined);
  assert.equal(cdnAvatar(42), undefined);
});

test('public blobs load from atCDN by DID and CID', () => {
  assert.equal(cdnBlobUrl(did, cid), `https://cdn.coffeencode.cc/blob/${encodeURIComponent(did)}/${cid}`);
});

test('a blob is public when the PDS serves it without sign-in', async () => {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(`${init?.method} ${url.origin}${url.pathname} ${url.searchParams.get('did')} ${url.searchParams.get('cid')}`);
    return new Response(null, { status: url.searchParams.get('cid') === cid ? 200 : 400 });
  }) as typeof fetch;
  assert.equal(await isPublicBlob('https://pds.example/', did, cid, fetcher), true);
  assert.equal(await isPublicBlob('https://pds.example', did, 'bafyprivate', fetcher), false);
  assert.deepEqual(calls, [
    `HEAD https://pds.example/xrpc/com.atproto.sync.getBlob ${did} ${cid}`,
    `HEAD https://pds.example/xrpc/com.atproto.sync.getBlob ${did} bafyprivate`,
  ]);
});

test('a failed check counts as not public', async () => {
  const offline = (async () => { throw new TypeError('offline'); }) as typeof fetch;
  assert.equal(await isPublicBlob('https://pds.example', did, cid, offline), false);
  assert.equal(await isPublicBlob('not a url', did, cid), false);
});

test('pictures on other sites go through the proxy, and ours don\'t', () => {
  const blob = `https://pds.example/xrpc/com.atproto.sync.getBlob?did=${did}&cid=${cid}`;
  assert.equal(new URL(proxied(blob)).origin, 'https://imrs.coffeencode.cc');
  assert.equal(new URL(proxied(blob)).searchParams.get('url'), blob);
  for (const ours of ['https://cdn.coffeencode.cc/blob/x/y', 'https://docs.coffeencode.cc/social/home.png', 'https://coffeencode.cc/a.png']) assert.equal(proxied(ours), ours);
  assert.notEqual(proxied('https://notcoffeencode.cc/a.png'), 'https://notcoffeencode.cc/a.png');
});
