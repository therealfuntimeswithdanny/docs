// Search in the help pages (public/help-search.js), on the pages as they're built.
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { buildHelp } from '../../scripts/help.mjs';

const root = join(import.meta.dirname, '../..');
const out = join(import.meta.dirname, '.out');
const built = join(out, 'help');
await mkdir(out, { recursive: true });
await buildHelp(root, built);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
let down = false;
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const file = extname(pathname) ? pathname : `${pathname}.html`;
  for (const from of down && file.endsWith('.json') ? [] : [built, join(root, 'public')]) {
    try {
      const body = await readFile(join(from, file));
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
      return;
    } catch { /* the next */ }
  }
  res.writeHead(404).end();
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
let failed = 0;
const ok = (value, what, more = '') => { if (!value) failed += 1; console.log(`${value ? 'ok  ' : 'FAIL'} ${what}${value ? '' : ` ${more}`}`); };
const open = async (path, options = {}) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })).newPage();
  page.on('pageerror', (error) => ok(false, `an error on ${path}`, error.message));
  await page.goto(origin + path);
  return page;
};
const input = '.help__search input', results = '.help__result';
const picked = (page) => page.evaluate(() => document.getElementById(document.querySelector('.help__search input').getAttribute('aria-activedescendant'))?.getAttribute('href'));

try {
  const page = await open('/help');
  await page.keyboard.press('/');
  ok(await page.evaluate(() => document.activeElement.matches('.help__search input')), 'pressing / goes to the search box');
  await page.keyboard.type('share a file');
  await page.waitForSelector(results);
  ok((await picked(page))?.startsWith('/help/drive/sharing'), 'the best result is picked already', await picked(page));
  ok((await page.locator(`${results} mark`).first().textContent()).toLowerCase() === 'share', 'with the words marked');
  await page.screenshot({ path: join(out, 'help-search.png') });
  const first = await picked(page);
  await page.keyboard.press('ArrowDown');
  const second = await picked(page);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  ok(second !== first && await page.locator(results).last().getAttribute('aria-selected') === 'true', 'the arrows move, and go round');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + first);
  ok(true, 'Enter opens it');

  await page.click(input);
  await page.keyboard.type('xyzzy');
  await page.waitForFunction(() => document.querySelector('.help__search [role="status"]').textContent.includes('Nothing found for “xyzzy”'));
  ok(await page.locator('.help__results').isHidden() && await page.locator('.help__search [role="status"]').isVisible(), 'it says when there is nothing');
  await page.keyboard.press('Escape');
  ok(await page.inputValue(input) === '' && !(await page.textContent('.help__search [role="status"]')), 'Escape clears it');
  await page.keyboard.type('comment');
  await page.locator(results, { hasText: 'Let people comment' }).first().click();
  ok(page.url().endsWith('/help/drive/sharing#let-people-comment') && await page.locator('.help__results').isHidden(), 'a result on the same page goes there and closes', page.url());
  await page.click(input);
  await page.waitForSelector(results);
  await page.mouse.click(1240, 600);
  ok(await page.locator('.help__results').isHidden(), 'and so does pressing anywhere else');

  const phone = await open('/help/docs', { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
  down = true;
  await phone.fill(input, 'chart');
  await phone.waitForFunction(() => document.querySelector('.help__search [role="status"]').textContent.includes('try again'));
  down = false;
  await phone.fill(input, 'charts');
  await phone.waitForSelector(results);
  ok(true, 'it says when it could not load, and works once it can');
  ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the results fit on a phone');
  await phone.screenshot({ path: join(out, 'help-search-phone.png') });
} finally {
  await browser.close();
  server.close();
}
process.exitCode = failed ? 1 : 0;
