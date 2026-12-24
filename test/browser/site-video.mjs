// The video on the homepage and /forms, served by the Worker's own code from
// public/: when it loads, plays and stops, and that it can be sent in parts.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import app from '../../src/worker/index.ts';
import { asset, browser, finish, ok, shot, step } from './harness.mjs';

const PUBLIC = join(import.meta.dirname, '../../public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.mp4': 'video/mp4', '.svg': 'image/svg+xml' };
const ASSETS = {
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    for (const file of [pathname, `landing${pathname}.html`, `landing${pathname}index.html`]) {
      if (!TYPES[extname(file)]) continue;
      const body = await readFile(join(PUBLIC, file)).catch(() => undefined);
      if (body) return new Response(body, { headers: { 'Content-Type': TYPES[extname(file)] } });
    }
    return new Response('', { status: 404 });
  },
};
const sent = [];
const server = createServer(async (request, response) => {
  const answer = await app.fetch(new Request(`http://site${request.url}`, { headers: request.headers }), { ASSETS });
  if (request.url.startsWith('/videos/')) sent.push({ url: request.url, status: answer.status, range: request.headers.range });
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const site = `http://127.0.0.1:${server.address().port}`;

const visit = async (path, options = {}) => {
  sent.length = 0;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', ...options });
  // The smaller copies of pictures are made from the live site, so these are
  // the pictures themselves.
  await context.route((url) => !url.href.startsWith(site), async (route) => {
    const url = new URL(route.request().url());
    if (/fonts\.g|cdnjs/.test(url.host)) {
      const kept = await asset(url.href);
      return kept ? route.fulfill(kept) : route.abort();
    }
    const picture = url.host.startsWith('imrs.') && new URL(url.searchParams.get('url')).pathname;
    return picture ? route.fulfill({ contentType: 'image/png', body: await readFile(join(PUBLIC, picture)) }) : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(error.message));
  page.on('console', (message) => { if (/Content Security Policy/.test(message.text())) page.problems.push(message.text()); });
  await page.goto(site + path);
  return page;
};
const video = (page) => page.evaluate(() => {
  const { paused, currentTime, currentSrc, duration, loop } = document.querySelector('[data-video] video');
  return { paused, currentTime, currentSrc, duration, loop };
});
const moves = async (page) => {
  await page.waitForFunction(() => document.querySelector('[data-video] video').currentTime > 0.2);
  const before = (await video(page)).currentTime;
  await page.waitForTimeout(400);
  return (await video(page)).currentTime > before;
};
const see = (page) => page.locator('[data-video]').evaluate((box) => box.scrollIntoView({ block: 'center', behavior: 'instant' }));
const label = (page) => page.getAttribute('.landing__video-button', 'aria-label');

for (const path of ['/forms', '/']) {
  await step(`on ${path}`, async () => {
    const page = await visit(path);
    await page.waitForTimeout(400);
    ok(!sent.length && (await video(page)).paused, 'nothing loads until it is on screen', JSON.stringify(sent));
    await see(page);
    ok(await moves(page), 'then it plays by itself');
    const { currentSrc, duration, loop } = await video(page);
    ok(/logic-light\.mp4\?v=\w{10}$/.test(currentSrc) && duration > 15 && duration < 25 && loop, 'the light one, about 20 seconds, over and over', JSON.stringify([currentSrc, duration, loop]));
    ok(sent.some(({ status, range }) => range && status === 206) && sent.every(({ status }) => status === 206 || status === 200), 'sent in parts', JSON.stringify(sent));
    await shot(page, `v1-site${path === '/' ? '-home' : '-forms'}`);
    ok((await label(page)) === 'Pause video', 'with a pause button');
    await page.focus('.landing__video-button');
    await page.keyboard.press('Enter');
    ok((await video(page)).paused && (await label(page)) === 'Play video', 'which works from the keyboard');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await see(page);
    await page.waitForTimeout(400);
    ok((await video(page)).paused, 'once paused it stays paused');
    await page.click('.landing__video-button');
    ok(await moves(page), 'until it is played again');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => document.querySelector('[data-video] video').paused);
    await see(page);
    ok(await moves(page), 'it stops off screen, and goes on when it is back');
    await page.evaluate(() => { const v = document.querySelector('[data-video] video'); v.currentTime = v.duration - 0.3; });
    await page.waitForFunction(() => document.querySelector('[data-video] video').currentTime < 5);
    ok(!(await video(page)).paused, 'it starts over at the end');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => /logic-dark/.test(document.querySelector('[data-video] video').currentSrc));
    ok(await moves(page), 'in dark, it is the dark one');
    await shot(page, `v2-site${path === '/' ? '-home' : '-forms'}-dark`);
    ok(!page.problems.length, 'no errors', page.problems.join());
  });
}

await step('less motion', async () => {
  const page = await visit('/forms', { reducedMotion: 'reduce' });
  await see(page);
  await page.waitForTimeout(500);
  ok(!sent.length && (await label(page)) === 'Play video' && await page.locator('[data-video] img').evaluate((image) => image.naturalWidth > 1000), 'a still picture, with nothing loaded');
  const [box, button] = await Promise.all(['[data-video]', '.landing__video-button'].map((selector) => page.locator(selector).boundingBox()));
  ok(Math.abs(box.x + box.width / 2 - button.x - button.width / 2) < 2 && button.width >= 60, 'and a big play button in the middle');
  await shot(page, 'v3-still');
  await page.click('.landing__video-button');
  ok(await moves(page), 'which plays it');
  ok((await page.locator('.landing__video-button').boundingBox()).width < 60, 'and gets out of the way');
});

await step('on a phone', async () => {
  const page = await visit('/forms', { viewport: { width: 375, height: 760 } });
  await see(page);
  ok(await moves(page), 'it plays');
  await page.evaluate(() => { document.querySelector('[data-video] video').currentTime = 14; });
  await page.waitForTimeout(500);
  await shot(page, 'v4-phone');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
  const [box, button] = await Promise.all(['[data-video]', '.landing__video-button'].map((selector) => page.locator(selector).boundingBox()));
  // The longest caption ends 1040 of 1280 across.
  ok(Math.abs(box.width / box.height - 1.6) < 0.02 && button.x > box.x + box.width * (1040 / 1280), 'the whole video shows, with its button clear of the captions', JSON.stringify([box, button]));
});

await step('without scripts', async () => {
  const page = await visit('/forms', { javaScriptEnabled: false });
  ok(await page.locator('[data-video] img').isVisible() && !(await page.locator('.landing__video-button').count()), 'there is the picture');
});
server.close();
await finish();
