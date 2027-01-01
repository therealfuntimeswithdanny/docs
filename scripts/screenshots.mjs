import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { pageAsset, pageFor } from '../src/shared/pages.ts';
import { helpShots } from './screenshots/help.mjs';

// Takes the landing page screenshots, in light and dark, from the real editor
// running against demo documents (scripts/screenshots/demo.ts).
//
//   npm run screenshots
//   npm run screenshots -- --post https://bsky.app/profile/<handle>/post/<id>
//   npm run help-screenshots
//
// The last takes the help section's (scripts/screenshots/help.mjs) instead,
// into help/images/.
// The --post link fills the Bluesky demo with a real post and mentions its
// author. Output goes to public/screenshots/<name>-<light|dark>.png.

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const postLink = args.includes('--post') ? args[args.indexOf('--post') + 1] || '' : '';

execFileSync('node', ['scripts/build.mjs'], { cwd: root, stdio: 'inherit' });
const demoDir = await mkdtemp(join(tmpdir(), 'docs-demo-'));
await build({
  entryPoints: { demo: join(root, 'scripts/screenshots/demo.ts') },
  outdir: join(demoDir, 'assets'),
  bundle: true, splitting: true, format: 'esm', platform: 'browser', target: 'es2022',
  chunkNames: 'chunks/[name]-[hash]', logLevel: 'warning', external: ['fs'],
  define: { 'process.env.NODE_ENV': '"production"' },
});
// The app's pages with the demo in place of their own script: demo.html is
// the All files page, demo-docs.html, demo-sheets.html, demo-decks.html and demo-forms.html the
// tabs with a Templates row, and demo-form.html and demo-settings.html a form
// and Settings.
for (const [file, id, shellName] of [['app/all.html', 'all', 'demo.html'], ['app/docs.html', 'docs', 'demo-docs.html'], ['app/sheets.html', 'sheets', 'demo-sheets.html'], ['app/decks.html', 'decks', 'demo-decks.html'], ['app/forms.html', 'forms', 'demo-forms.html'],
  ['app/form.html', 'form', 'demo-form.html'], ['app/deck.html', 'deck', 'demo-deck.html'], ['app/settings.html', 'settings', 'demo-settings.html']]) {
  const appHtml = await readFile(join(root, 'dist', file), 'utf8');
  const shell = appHtml.replace(`/assets/pages/${id}.js`, '/assets/demo.js');
  if (shell === appHtml) throw new Error(`dist/${file} does not load /assets/pages/${id}.js; the demo shell would run the real app.`);
  await writeFile(join(demoDir, shellName), shell);
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = createServer(async (request, response) => {
  const asked = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  // The site's own demos, which need no stand-in, and the marketplace, which gets
  // one from its shot.
  const path = asked.startsWith('/demo/') || asked === '/app/marketplace' ? `${pageAsset(pageFor(asked))}.html` : asked;
  for (const base of [demoDir, join(root, 'dist')]) {
    try {
      const body = await readFile(join(base, path));
      response.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' });
      response.end(body);
      return;
    } catch { /* try the next folder */ }
  }
  response.writeHead(404).end();
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

// Resolve the Bluesky post link to the uri, cid and author the demo needs.
let bsky = '';
if (postLink) {
  const match = postLink.match(/bsky\.app\/profile\/([^/]+)\/post\/([^/?#]+)/);
  if (!match) throw new Error(`Not a bsky.app post link: ${postLink}`);
  const api = 'https://public.api.bsky.app/xrpc';
  const profile = await (await fetch(`${api}/app.bsky.actor.getProfile?actor=${encodeURIComponent(match[1])}`)).json();
  const uri = `at://${profile.did}/app.bsky.feed.post/${match[2]}`;
  const { posts } = await (await fetch(`${api}/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`)).json();
  if (!posts?.[0]?.cid) throw new Error('That post could not be found.');
  bsky = new URLSearchParams({ post: uri, cid: posts[0].cid, handle: profile.handle, did: profile.did }).toString();
}

// --only name,name takes just those shots.
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : undefined;
const allShots = [
  { name: 'editor', doc: 'field-notes', size: [1280, 800] },
  { name: 'history', doc: 'proposal', size: [1100, 720], act: async (page) => {
    await page.click('.doc-bar__actions [data-action="versionHistory"]');
    await page.waitForSelector('[data-version-list] button, [data-version-list] li');
    await page.locator('[data-version-list] button, [data-version-list] li').nth(1).click().catch(() => {});
  } },
  { name: 'export', doc: 'field-notes', size: [960, 640], act: async (page) => {
    await page.click('.doc-menubar__item >> nth=0');
    await page.hover('text=Download as Word (.docx)');
  } },
  { name: 'organize', home: '/app/docs', size: [1100, 720] },
  { name: 'templates', shell: 'demo-docs', home: '/app/docs', size: [1100, 720], query: 'features=docSharing,sheets,forms,templates' },
  { name: 'sheets-templates', shell: 'demo-sheets', home: '/app/sheets', size: [1100, 720], query: 'features=docSharing,sheets,forms,templates' },
  { name: 'forms-templates', shell: 'demo-forms', home: '/app/forms', size: [1100, 720], query: 'features=docSharing,sheets,forms,templates' },
  { name: 'forms-editor', shell: 'demo-form', form: 'potluck', size: [1280, 800] },
  { name: 'forms-design', shell: 'demo-form', form: 'potluck', size: [1100, 720], act: async (page) => {
    await page.click('[data-form-design]');
    await page.waitForSelector('#form-design [data-kit]');
    await page.click('#form-design [data-theme="sunset"]');
    await page.mouse.move(5, 300);
    await page.waitForTimeout(1200);
  } },
  { name: 'forms-brand', shell: 'demo-settings', settings: true, size: [1100, 720], act: async (page) => {
    await page.click('.settings-kit [data-kit-edit]');
    await page.waitForSelector('.kit-editor .form-brand__name', { timeout: 8000 });
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(1200);
  } },
  { name: 'sheets-editor', sheet: 'garden-budget', size: [1280, 800] },
  { name: 'sheets-history', sheet: 'garden-budget', size: [1100, 720], act: async (page) => {
    await page.click('.doc-bar__actions [data-action="versionHistory"]');
    await page.waitForSelector('[data-version-list] button, [data-version-list] li');
    await page.locator('[data-version-list] button, [data-version-list] li').nth(1).click().catch(() => {});
  } },
  { name: 'decks-editor', shell: 'demo-deck', deck: 'cleanup', size: [1280, 800], act: (page) => slide(page, 1) },
  { name: 'decks-themes', shell: 'demo-deck', deck: 'cleanup', size: [1100, 720], act: (page) => panel(page, 0, 'design') },
  { name: 'decks-drawing', shell: 'demo-deck', deck: 'cleanup', size: [1100, 720], act: async (page) => {
    await slide(page, 2);
    await page.click('.doc-toolbar [data-action="draw"]');
  } },
  { name: 'decks-charts', shell: 'demo-deck', deck: 'cleanup', size: [1100, 720], act: async (page) => {
    await slide(page, 1);
    const box = await page.locator('.deck-canvas__overlay').boundingBox();
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.6);
    await panel(page, 1, 'format');
  } },
  { name: 'decks-animations', shell: 'demo-deck', deck: 'cleanup', size: [1100, 720], act: (page) => panel(page, 1, 'animate') },
  { name: 'decks-presenter', shell: 'demo-deck', deck: 'cleanup', size: [1100, 720], act: async (page) => {
    await slide(page, 1);
    await page.click('[data-deck-present] [data-action="presentHere"]');
    await page.waitForTimeout(900);
    for (let i = 0; i < 2; i += 1) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(900); }
    const [popup] = await Promise.all([page.context().waitForEvent('page'), page.keyboard.press('s')]);
    await popup.setViewportSize({ width: 1100, height: 720 });
    await popup.evaluate(() => document.fonts.ready);
    await popup.waitForTimeout(1500);
    return popup;
  } },
  { name: 'decks-download', shell: 'demo-deck', deck: 'cleanup', size: [1100, 720], act: async (page) => {
    await page.click('.doc-menubar__item >> nth=0');
    await page.click('.doc-menu [role^=menuitem]:has-text("Download")');
  } },
  { name: 'decks-templates', shell: 'demo-decks', home: '/app/decks', size: [1100, 720], query: 'features=docSharing,sheets,forms,decks,templates' },
  { name: 'decks-folders', shell: 'demo-decks', home: '/app/decks', size: [1100, 720], query: 'features=docSharing,sheets,forms,decks' },
  { name: 'decks-history', shell: 'demo-deck', deck: 'cleanup', size: [1100, 720], act: async (page) => {
    await page.click('.doc-bar__actions [data-action="versionHistory"]');
    await page.waitForSelector('[data-version-list] button, [data-version-list] li');
    await page.locator('[data-version-list] button, [data-version-list] li').nth(1).click();
    await page.waitForTimeout(800);
  } },
  { name: 'decks-sharing', shell: 'demo-deck', deck: 'cleanup', features: 'docSharing,decks', size: [1100, 720], act: async (page) => {
    await page.click('.doc-bar [data-action="share"]');
    await page.waitForTimeout(800);
  } },
  { name: 'sheets-files', home: '/app', size: [1100, 720] },
  { name: 'dictionary', doc: 'spelling', size: [1100, 720], spell: true, act: async (page) => {
    const word = page.locator('.doc-lint--spelling', { hasText: 'Eurosky' }).first();
    await word.waitFor({ timeout: 20000 });
    await word.click();
    await page.waitForSelector('.draft-spell-pop:not([hidden])');
  } },
  ...(bsky ? [{ name: 'atmosphere', doc: 'meetup', size: [1100, 720], query: bsky, act: async (page) => {
    await page.click('.doc-bar__actions [data-action="preview"]');
    await page.waitForSelector('iframe[data-bluesky-id]');
    await page.waitForTimeout(3000);
  } }] : []),
];

// Presentations: go to a slide, and open a side panel.
async function slide(page, index) {
  await page.click(`.deck-film__card >> nth=${index}`);
  await page.waitForTimeout(500);
}
async function panel(page, index, name) {
  if (!await page.locator('.deck-film__card').nth(index).evaluate((card) => card.classList.contains('is-current'))) await slide(page, index);
  await page.click(`.doc-toolbar [data-action="panel:${name}"]`);
}

const forHelp = args.includes('--help-pages');
const set = forHelp ? helpShots({ slide, panel }) : allShots;
const shots = only ? set.filter((shot) => only.has(shot.name)) : set;

const browser = await chromium.launch();
try {
  await Promise.all(['light', 'dark'].map(async (scheme) => {
    for (const shot of shots) {
      const context = await browser.newContext({ viewport: { width: shot.size[0], height: shot.size[1] }, deviceScaleFactor: 1.5, colorScheme: scheme });
      // Spelling marks on demo text are noise in a screenshot.
      if (!shot.spell) await context.addInitScript(() => localStorage.setItem('docs:spellcheck', 'off'));
      const page = await context.newPage();
      await shot.before?.(page);
      await page.goto(shot.at ? `${origin}${shot.at}` : shot.demo ? `${origin}/demo/${shot.demo}` : `${origin}/${shot.shell || 'demo'}.html?${shot.home ? `home=${encodeURIComponent(shot.home)}` : shot.deck ? `deck=${shot.deck}&features=${shot.features || 'decks'}` : shot.sheet ? `sheet=${shot.sheet}` : shot.form ? `form=${shot.form}` : shot.settings ? 'settings' : `doc=${shot.doc}`}${shot.query ? `&${shot.query}` : ''}`);
      if (shot.demo) {
        await page.waitForSelector('.doc-bar__demo');
        await page.click('.app-toast__close');
      } else if (!shot.at) await page.waitForSelector('body[data-ready="true"]');
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.click(5, shot.size[1] - 10);
      const opened = shot.act && await shot.act(page);
      const shown = opened?.screenshot ? opened : page; // a window of its own, as the presenter view has
      await page.waitForTimeout(600);
      const file = join(root, `${forHelp ? 'help/images' : 'public/screenshots'}/${shot.name}-${scheme}.png`);
      await shown.screenshot({ path: file });
      console.log(`wrote ${file}`);
      await context.close();
    }
  }));
} finally {
  await browser.close();
  server.close();
  await rm(demoDir, { recursive: true, force: true });
}
