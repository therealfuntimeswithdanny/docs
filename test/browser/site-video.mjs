// The videos on the homepage and each app's page, served by the Worker's own code
// from public/: when they load, play and stop, and that they're sent in parts.

import { readFile, stat } from 'node:fs/promises';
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
let visits = 0;
const server = createServer(async (request, response) => {
  // One the last page asked for may only be answered once the next is open.
  const during = visits;
  const answer = await app.fetch(new Request(`http://site${request.url}`, { headers: request.headers }), { ASSETS });
  if (during === visits && request.url.startsWith('/videos/')) sent.push({ url: request.url, status: answer.status, range: request.headers.range });
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const site = `http://127.0.0.1:${server.address().port}`;

const visit = async (path, options = {}) => {
  visits += 1;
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
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(error.message));
  page.on('console', (message) => { if (/Content Security Policy/.test(message.text())) page.problems.push(message.text()); });
  await page.goto(site + path);
  return page;
};
const video = (page, at = 0) => page.evaluate((index) => {
  const { paused, currentTime, currentSrc, duration, loop } = document.querySelectorAll('[data-video] video')[index];
  return { paused, currentTime, currentSrc, duration, loop };
}, at);
const moves = async (page, at = 0) => {
  await page.waitForFunction((index) => document.querySelectorAll('[data-video] video')[index].currentTime > 0.2, at);
  const before = (await video(page, at)).currentTime;
  await page.waitForTimeout(400);
  return (await video(page, at)).currentTime > before;
};
const see = (page, at = 0) => page.locator('[data-video]').nth(at).evaluate((box) => box.scrollIntoView({ block: 'center', behavior: 'instant' }));

for (const [path, at, name, least = 10, most = 15] of [['/forms', 0, 'forms-tour'], ['/', 0, 'suite-tour', 60, 80], ['/', 1, 'docs-tour'], ['/', 2, 'sheets-tour'], ['/', 3, 'forms-tour'], ['/', 4, 'decks-tour']]) {
  await step(`${name} on ${path}`, async () => {
    const page = await visit(path);
    const parts = () => sent.filter(({ url }) => url.startsWith(`/videos/${name}-`));
    await page.waitForTimeout(400);
    // The first one on a page may be on screen from the start.
    const waiting = await page.locator('[data-video]').nth(at).evaluate((box) => box.getBoundingClientRect().top >= innerHeight);
    ok(waiting ? !parts().length && (await video(page, at)).paused : at === 0, 'nothing loads until it is on screen', JSON.stringify(sent));
    await see(page, at);
    ok(await moves(page, at), 'then it plays by itself');
    const { currentSrc, duration, loop } = await video(page, at);
    ok(new RegExp(`/${name}-light\\.mp4\\?v=\\w{10}$`).test(currentSrc) && duration >= least - 0.1 && duration <= most + 0.1 && loop, `the light one, ${least} to ${most} seconds, over and over`, JSON.stringify([currentSrc, duration, loop]));
    ok(parts().some(({ status, range }) => range && status === 206) && sent.every(({ status }) => status === 206 || status === 200), 'sent in parts', JSON.stringify(sent));
    const picture = `${path === '/' ? 'home' : 'forms'}-${name}`;
    await shot(page, `v1-site-${picture}`);
    ok(await page.locator('.landing__video-button').nth(at).isHidden(), 'with no button over it');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction((index) => document.querySelectorAll('[data-video] video')[index].paused, at);
    await see(page, at);
    ok(await moves(page, at), 'it stops off screen, and goes on when it is back');
    await page.evaluate((index) => { const v = document.querySelectorAll('[data-video] video')[index]; v.currentTime = v.duration - 0.3; }, at);
    await page.waitForFunction((index) => document.querySelectorAll('[data-video] video')[index].currentTime < 5, at);
    ok(!(await video(page, at)).paused, 'it starts over at the end');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(([index, one]) => document.querySelectorAll('[data-video] video')[index].currentSrc.includes(`/${one}-dark`), [at, name]);
    ok(await moves(page, at), 'in dark, it is the dark one');
    await shot(page, `v2-site-${picture}-dark`);
    ok(!page.problems.length, 'no errors', page.problems.join());
    await page.context().close();
  });
}

await step('less motion', async () => {
  const page = await visit('/forms', { reducedMotion: 'reduce' });
  await see(page);
  await page.waitForTimeout(500);
  ok(!sent.length && await page.getAttribute('.landing__video-button', 'aria-label') === 'Play video' && await page.locator('[data-video] img').first().evaluate((image) => image.naturalWidth > 1000), 'a still picture, with nothing loaded');
  const [box, button] = await Promise.all(['[data-video]', '.landing__video-button'].map((selector) => page.locator(selector).first().boundingBox()));
  ok(Math.abs(box.x + box.width / 2 - button.x - button.width / 2) < 2 && button.width >= 60, 'and a big play button in the middle');
  await shot(page, 'v3-still');
  await page.focus('.landing__video-button');
  await page.keyboard.press('Enter');
  ok(await moves(page), 'which plays it, from the keyboard too');
  ok(await page.locator('.landing__video-button').first().isHidden(), 'and then goes away');
});

await step('on a phone', async () => {
  const page = await visit('/forms', { viewport: { width: 375, height: 760 } });
  await see(page);
  ok(await moves(page), 'it plays');
  await page.evaluate(() => { document.querySelector('[data-video] video').currentTime = 8; });
  await page.waitForTimeout(500);
  await shot(page, 'v4-phone');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
  const box = await page.locator('[data-video]').first().boundingBox();
  ok(Math.abs(box.width / box.height - 1.6) < 0.02 && await page.locator('.landing__video-button').first().isHidden(), 'the whole video shows, with nothing over it', JSON.stringify(box));
});

await step('without scripts', async () => {
  const page = await visit('/forms', { javaScriptEnabled: false });
  ok(await page.locator('[data-video] img').first().isVisible() && !(await page.locator('.landing__video-button').count()), 'there is the picture');
});

// Each app's page has one for each feature, in groups with a menu. The hard ones
// may take longer.
const PAGES = [
  { path: '/docs', count: 13, last: 'docs-finding', groups: [['Write', 'write'], ['Share', 'share'], ['Stay organized', 'organize']] },
  { path: '/forms', count: 19, last: 'forms-history', groups: [['Build', 'build'], ['Brand', 'brand'], ['Collect', 'collect']] },
  { path: '/sheets', count: 21, last: 'sheets-folders', groups: [['Calculate', 'calculate'], ['Format', 'format'], ['Share', 'share']] },
  { path: '/decks', count: 16, last: 'decks-folders', groups: [['Make', 'make'], ['Present', 'present'], ['Share', 'share']] },
];
const LONGER = ['forms-logic', 'forms-scores', 'sheets-functions', 'sheets-rules'];
// And the ones about a team are longer still.
const LONGEST = ['docs-live', 'sheets-live', 'forms-live', 'decks-live'];
const boxes = (page) => page.locator('[data-video]').evaluateAll((all) => all.map((box) => {
  const video = box.querySelector('video');
  return { light: box.dataset.light, dark: box.dataset.dark, loaded: Boolean(video?.currentSrc), playing: Boolean(video && !video.paused), duration: video?.duration, still: box.querySelector('img').getAttribute('src') };
}));
const center = (page, index) => page.locator('[data-video]').nth(index).evaluate((box) => box.scrollIntoView({ block: 'center', behavior: 'instant' }));
const plays = (page, index) => page.waitForFunction((at) => document.querySelectorAll('[data-video] video')[at].currentTime > 0.2, index).then(() => true, () => false);

for (const { path, count, last, groups } of PAGES) await step(`every video on ${path}`, async () => {
  const page = await visit(path);
  const all = await boxes(page);
  ok(all.length === count && new Set(all.map(({ light }) => light)).size === count, `there are ${count}`, String(all.length));
  const wrong = [];
  for (const { light, dark, still } of all) {
    for (const file of [light, dark]) {
      const { size } = await stat(join(PUBLIC, file.split('?')[0])).catch(() => ({ size: 0 }));
      if (!size || size > 5 * 1024 * 1024 || !/\?v=\w{10}$/.test(file)) wrong.push(`${file} ${size}`);
    }
    for (const file of [still, still.replace('-light', '-dark')]) if (!(await stat(join(PUBLIC, file)).catch(() => undefined))) wrong.push(file);
  }
  ok(!wrong.length, 'each has a light and a dark file under 5 MB, by version, and stills', wrong.join());
  await page.waitForTimeout(400);
  ok((await boxes(page)).slice(2).every(({ loaded }) => !loaded), 'only what is on screen loads');
  for (let index = 0; index < all.length; index += 1) {
    await center(page, index);
    const played = await plays(page, index);
    const now = await boxes(page);
    const { duration } = now[index];
    const name = all[index].light.split(/[?/]/)[2];
    const [least, most] = LONGEST.some((one) => name.startsWith(one)) ? [30, 50] : [10, LONGER.some((one) => name.startsWith(one)) ? 20 : 15];
    ok(played && duration >= least - 0.1 && duration <= most + 0.1, `${name} plays, ${least} to ${most} seconds`, String(duration));
    ok(now.filter(({ playing }) => playing).length <= 2 && now.slice(index + 2).every(({ loaded }) => !loaded), 'with the ones off screen stopped', JSON.stringify(now.map(({ playing, loaded }) => [playing, loaded])));
  }
  ok(sent.every(({ status }) => status === 206 || status === 200), 'all of them are there', JSON.stringify(sent.filter(({ status }) => status >= 400)));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction((one) => [...document.querySelectorAll('[data-video] video')].at(-1).currentSrc.includes(`/${one}-dark`), last);
  ok(await plays(page, all.length - 1), 'and in dark, the dark ones');
  for (const [name, id] of groups) {
    await page.locator('.landing__jump a', { hasText: name }).click();
    const top = await page.locator(`#${id}-title`).evaluate((heading) => heading.getBoundingClientRect().top);
    ok(top >= 0 && top < 200, `the menu jumps to ${name}`, String(top));
  }
  ok(!page.problems.length, 'no errors', page.problems.join());
  await page.context().close();
});

for (const { path, count } of PAGES) await step(`${path} with less motion`, async () => {
  const page = await visit(path, { reducedMotion: 'reduce' });
  for (const index of [0, 5, count - 1]) await center(page, index);
  await page.waitForTimeout(400);
  ok(!sent.length && await page.locator('.landing__video-button[aria-label="Play video"]').count() === count, 'stills with play buttons, and nothing loaded', JSON.stringify(sent));
  ok(await page.locator('[data-video] img').last().evaluate((image) => image.complete && image.naturalWidth >= 1600), 'the stills are there');
});

for (const { path } of PAGES) await step(`${path} on a phone`, async () => {
  const page = await visit(path, { viewport: { width: 375, height: 760 } });
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
  await center(page, 3);
  ok(await plays(page, 3), 'it plays');
  const box = await page.locator('[data-video]').nth(3).boundingBox();
  ok(Math.abs(box.width / box.height - 1.6) < 0.02 && await page.locator('.landing__video-button').nth(3).isHidden(), 'with nothing over it', JSON.stringify(box));
  await shot(page, `v5-${path.slice(1)}-phone`);
});
server.close();
await finish();
