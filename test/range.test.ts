import assert from 'node:assert/strict';
import { test } from 'node:test';
import app from '../src/worker/index.ts';
import { rangeOf } from '../src/worker/range.ts';

// Ten bytes, 0 to 9, from a stand-in for the static assets, which ignores Range
// as the real ones do.
const ASSETS = {
  fetch: async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('missing.mp4')) return new Response('no', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : Uint8Array.from({ length: 10 }, (_, i) => i), { headers: { 'Content-Type': 'video/mp4', ETag: '"a"' } });
  },
};
const get = (path: string, headers: Record<string, string> = {}, method = 'GET') => app.fetch(new Request(`https://docs.example${path}`, { headers, method }), { ASSETS } as never);
const bytes = async (response: Response) => [...new Uint8Array(await response.arrayBuffer())];

test('the part of a file a range asks for', () => {
  assert.deepEqual(rangeOf('bytes=0-1', 10), { first: 0, last: 1 });
  assert.deepEqual(rangeOf('bytes=4-', 10), { first: 4, last: 9 });
  assert.deepEqual(rangeOf('bytes=4-99', 10), { first: 4, last: 9 });
  assert.deepEqual(rangeOf('bytes=-3', 10), { first: 7, last: 9 });
  assert.deepEqual(rangeOf('bytes=-99', 10), { first: 0, last: 9 });
  for (const none of ['bytes=10-', 'bytes=10-12', 'bytes=-0']) assert.equal(rangeOf(none, 10), null, none);
  for (const whole of [null, '', 'bytes=-', 'bytes=5-2', 'bytes=0-1,4-5', 'lines=1-2', 'bytes=a-b']) assert.equal(rangeOf(whole, 10), undefined, String(whole));
});

test('a video comes whole, or in part when asked', async () => {
  const whole = await get('/videos/forms-logic-light.mp4');
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('Accept-Ranges'), 'bytes');
  assert.equal((await bytes(whole)).length, 10);
  // How Safari starts.
  const part = await get('/videos/forms-logic-light.mp4?v=1', { Range: 'bytes=0-1' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('Content-Range'), 'bytes 0-1/10');
  assert.equal(part.headers.get('Content-Length'), '2');
  assert.equal(part.headers.get('Content-Type'), 'video/mp4');
  assert.equal(part.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(part.headers.get('Cache-Control')!, /immutable/);
  assert.deepEqual(await bytes(part), [0, 1]);
  assert.deepEqual(await bytes(await get('/videos/a.mp4', { Range: 'bytes=8-' })), [8, 9]);
});

test('ranges that can\'t be met, or shouldn\'t be', async () => {
  const past = await get('/videos/a.mp4', { Range: 'bytes=50-' });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('Content-Range'), 'bytes */10');
  assert.equal((await get('/videos/a.mp4', { Range: 'bytes=0-1', 'If-Range': '"old"' })).status, 200);
  assert.equal((await get('/videos/a.mp4', { Range: 'bytes=0-1', 'If-Range': '"a"' })).status, 206);
  assert.equal((await get('/videos/a.mp4', { Range: 'bytes=0-1' }, 'HEAD')).status, 200);
  const missing = await get('/videos/missing.mp4', { Range: 'bytes=0-1' });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('Cache-Control'), null);
  // Everything else is served as it was.
  assert.equal((await get('/site.css', { Range: 'bytes=0-1' })).status, 200);
});

test('only code named after its contents is kept for good', async () => {
  const cache = async (path: string) => (await get(path)).headers.get('Cache-Control');
  assert.equal(await cache('/assets/chunks/home-SIXDOAEW.js'), 'public, max-age=31536000, immutable');
  for (const path of ['/assets/pages/forms.js', '/assets/app.css', '/assets/chunks/home.js']) assert.equal(await cache(path), 'public, max-age=300, must-revalidate', path);
  assert.equal(await cache('/sw.js'), 'no-cache');
});
