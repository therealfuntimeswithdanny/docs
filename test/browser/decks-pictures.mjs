// Pictures in a presentation shared by link come through the image proxy, or
// from their author's PDS when it can't send them. A download has the originals.
import { ALICE, db, finish, IMG, key, ok, open, origin, step } from './harness.mjs';
import { newDeck } from '../../src/client/decks/themes.ts';

const DECK = 'cc.coffeencode.drive.deck', SET = 'cc.coffeencode.docs.settings';
const ID = '3laaaaaaaaaaa', now = '2026-12-20T10:00:00.000Z';
const PROXY = 'https://imrs.coffeencode.cc/';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
db.space.set(key(ALICE, SET, 'self'), { $type: SET, features: ['decks'], updatedAt: now });
const blob = { $type: 'blob', ref: { $link: IMG }, mimeType: 'image/png', size: PNG.length };
const deck = { ...newDeck(), slides: [{ id: 'one', layout: 'blank', items: [
  { id: 'pic', type: 'image', blob, alt: 'A cove', x: 100, y: 100, w: 400, h: 400 },
  { id: 'filled', type: 'shape', geom: 'rect', x: 700, y: 100, w: 400, h: 400, fill: { type: 'image', blob } },
] }] };
db.space.set(key(ALICE, DECK, ID), { $type: DECK, createdAt: now, updatedAt: now, title: 'Coves', deck: JSON.parse(JSON.stringify(deck)) });

// The shared page, with a proxy that works or doesn't, and what it asked for.
const view = async (works) => {
  const page = await open('');
  const asked = { proxy: [], pds: 0 };
  page.on('request', (request) => { if (/^https:\/\/pds\.example\/.*getBlob/.test(request.url())) asked.pds += 1; });
  await page.context().route(`${PROXY}**`, (route) => {
    asked.proxy.push(new URL(route.request().url()).searchParams.get('url'));
    return route.fulfill(works ? { headers: { 'content-type': 'image/png' }, body: PNG } : { status: 500, json: { error: 'Fetch failed: 400' } });
  });
  await page.goto(`${origin}/app/decks/${ALICE}/${ID}`);
  await page.waitForSelector('[data-shared-ready]');
  const picture = page.locator('.shared-deck img[alt="A cove"]').first();
  await page.waitForFunction(() => { const img = document.querySelector('.shared-deck img[alt="A cove"]'); return img?.src && img.complete && img.naturalWidth; }, null, { timeout: 8000 }).catch(() => {});
  const src = await picture.getAttribute('src');
  const drawn = await picture.evaluate((img) => img.naturalWidth > 0);
  const fill = await page.locator('.shared-deck svg image').first().getAttribute('href').catch(() => null);
  return { page, asked, src, drawn, fill };
};

await step('sharing it', async () => {
  const a = await open(ALICE);
  await a.goto(`${origin}/app/decks/${ID}`);
  await a.waitForSelector('[data-doc-workspace]:not([hidden])');
  await a.click('.doc-bar [data-action="share"]');
  await a.selectOption('[data-share-access]', 'link');
  await a.click('[data-share-confirm-button]');
  await a.locator('[data-share-role]').waitFor();
  ok(!await a.locator(`img[src^="${PROXY}"]`).count(), 'its own editor doesn’t send private pictures to the proxy');
});

await step('looking at it', async () => {
  const { page, asked, src, drawn, fill } = await view(true);
  ok(src?.startsWith(PROXY) && drawn, 'its picture comes through the proxy', src);
  ok(fill?.startsWith(PROXY), 'and so does one filling a shape', fill);
  ok(asked.proxy.length > 0 && asked.proxy.every((url) => url.startsWith('https://pds.example/') && url.includes(IMG)), 'which is told where it is', asked.proxy);
  ok(asked.pds === 0, 'and the browser doesn’t ask the PDS', asked.pds);
  await page.click('[data-shared-download]');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('[data-shared-menu] [data-download="pptx"]')]);
  ok(Boolean(await file.path()) && asked.pds > 0, 'a download has the original');
  ok(!page.errors.length, 'no page errors', page.errors);
});

await step('when the proxy can’t', async () => {
  const { page, src, drawn, fill } = await view(false);
  ok(src?.startsWith('https://pds.example/') && drawn, 'the picture comes from the PDS', src);
  ok(fill?.startsWith('https://pds.example/'), 'and so does the one filling a shape', fill);
  ok(!page.errors.length, 'no page errors', page.errors);
});
await finish();
