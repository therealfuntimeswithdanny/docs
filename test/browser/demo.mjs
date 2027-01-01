// The demos linked from the site: each editor with a sample in it, which never
// reaches an account, even for someone who's signed in.
import { ALICE, db, external, finish, ok, open, origin, shot, step } from './harness.mjs';

const TEMPORARY = 'docs:backup:someone';
const visit = async (name, options = {}) => {
  const p = await open(ALICE, options);
  await p.addInitScript((key) => { localStorage.setItem('docs:theme', 'dark'); localStorage.setItem(key, 'theirs'); }, TEMPORARY);
  await p.goto(`${origin}/demo/${name}`);
  await p.waitForSelector('.doc-bar__demo');
  await p.waitForSelector('.app-toast');
  await p.click('.app-toast__close');
  return p;
};
const menuItems = async (p) => { await p.click('.doc-menubar__item >> nth=0'); const items = await p.locator('.doc-menu__label').allInnerTexts(); await p.keyboard.press('Escape'); return items.join(); };
// What's the same in all of them.
const common = async (p, site, start, shareButton) => {
  const items = await menuItems(p);
  ok(!/Share|Send|folder|Tags|New |Open all|Make a copy|template|Delete/.test(items) && /Version history/.test(items), 'the File menu has only what works', items);
  ok(await p.getAttribute('.doc-bar__home', 'href') === site && await p.getAttribute('.doc-bar__start', 'href') === start, 'leads back to the site and on to the app');
  ok(!await p.locator('.doc-bar__avatar, .doc-bar__private').filter({ visible: true }).count(), 'no account or privacy shown');
  await p.click(shareButton);
  await p.click('dialog[open] >> text=Keep trying the demo');
  ok(new URL(p.url()).pathname.startsWith('/demo/'), 'sharing offers to get started, and can be turned down');
  // Saving says nothing untrue.
  await p.keyboard.press('Control+s');
  await p.waitForTimeout(300);
  ok(!/saved/i.test(await p.textContent('.doc-bar__status')), 'never says it saved', await p.textContent('.doc-bar__status'));
  ok(await p.evaluate((key) => localStorage.getItem('docs:theme') === 'dark' && localStorage.getItem(key) === 'theirs', TEMPORARY), 'what this browser keeps for the app stays');
  ok(!p.errors.length, 'no errors', p.errors);
};

await step('a document', async () => {
  const p = await visit('docs');
  await shot(p, 'demo-docs');
  await p.click('.ProseMirror p >> nth=0');
  await p.keyboard.type('Hello from a visitor. ');
  ok((await p.textContent('.ProseMirror')).includes('Hello from a visitor.') && await p.locator('.ProseMirror table').count() === 1, 'can be written in');
  await common(p, '/docs', '/app/docs', '[data-action="share"]');
  await p.click('.doc-bar [data-action="versionHistory"]');
  await p.click('[data-version-list] >> text=First draft');
  await p.click('[data-version-restore]');
  const sure = p.locator('dialog[open] button', { hasText: 'Restore' });
  if (await sure.count()) await sure.first().click();
  await p.waitForFunction(() => !document.querySelector('.ProseMirror').textContent.includes('How much did we move?'));
  ok(true, 'and an earlier version restored');
  // Another visit starts over, without asking about what was changed.
  await p.reload();
  await p.waitForSelector('.app-toast');
  ok(!(await p.textContent('.ProseMirror')).includes('Hello from a visitor') && !await p.locator('dialog[open]').count(), 'starts over when it’s loaded again');
});
await step('a spreadsheet', async () => {
  const p = await visit('sheets');
  await shot(p, 'demo-sheets');
  const total = () => p.locator('td[data-r="8"][data-c="4"]').first().innerText();
  const before = await total();
  await p.fill('[data-sheet-name-box]', 'C2'); await p.press('[data-sheet-name-box]', 'Enter');
  await p.keyboard.type('30'); await p.keyboard.press('Enter');
  ok(before === '$526.50' && await total() === '$591.50', 'adds up again when a number changes', [before, await total()]);
  await common(p, '/sheets', '/app/sheets', '[data-action="share"]');
});
await step('a presentation', async () => {
  const p = await visit('decks');
  await shot(p, 'demo-decks');
  ok(await p.locator('.deck-film__card').count() === 6, 'has its slides');
  await common(p, '/decks', '/app/decks', '[data-action="share"]');
  await p.click('.deck-film__card >> nth=1');
  await p.click('[data-deck-present] [data-action="presentHere"]');
  await p.waitForSelector('body.is-presenting');
  ok(true, 'can be presented');
});
await step('a form', async () => {
  const p = await visit('forms');
  await shot(p, 'demo-forms');
  await common(p, '/forms', '/app/forms', '[data-form-send]');
  await p.click('[data-form-tab="responses"]');
  await p.waitForSelector('.form-bars');
  ok((await p.textContent('[data-results-count]')) === '6 responses' && (await p.textContent('[data-form-panel="responses"]')).includes('Theo'), 'has answers to look at');
  await shot(p, 'demo-forms-responses');
  await p.click('[data-view="individual"]');
  { const shown = await p.textContent('[data-results-body]'); ok(/Maya|Jo/.test(shown) && !shown.includes('did:plc'), 'each with a name', shown); }
  await p.click('[data-form-tab="questions"]');
  await p.click('[data-form-preview]');
  await p.waitForSelector('[data-form-preview-layer]:not([hidden]) >> text=Which shift can you do?');
  ok(!p.errors.length, 'and can be previewed', p.errors);
});
await step('on a phone', async () => {
  for (const name of ['docs', 'sheets', 'decks', 'forms']) {
    const p = await visit(name, { viewport: { width: 390, height: 780 } });
    await shot(p, `demo-${name}-phone`);
    const wide = await p.evaluate(() => { const r = document.querySelector('.doc-bar__start').getBoundingClientRect(); return [r.right <= innerWidth, r.width > 0, document.documentElement.scrollWidth <= innerWidth].join(); });
    ok(wide === 'true,true,true', `${name} fits`, wide);
  }
});
ok(!db.log.length && !db.uploads, 'nothing was asked of any account', db.log);
ok(!external.some((url) => url.includes('getProfile')), 'and nobody was looked up', external);
await finish();
