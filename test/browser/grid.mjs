// Grid view on the home page: switching, what the cards draw, and that the
// things a list row does still work from a card.
import { createHash } from 'node:crypto';
import { ALICE, db, finish, key, ok, open, origin, priv, shot } from './harness.mjs';
const D = 'cc.coffeencode.docs.document',
  S = 'cc.coffeencode.docs.sheet',
  F = 'cc.coffeencode.drive.form',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
// A real picture and the address its bytes give it: what is read from a
// private space is checked against that.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const bytes = Buffer.concat([Buffer.from([1, 0x55, 0x12, 0x20]), createHash('sha256').update(PNG).digest()]);
const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('');
const IMG = `b${bits.match(/.{1,5}/g).map((five) => 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(five.padEnd(5, '0'), 2)]).join('')}`;
const t = (s) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: s } });
const doc = (title, ...blocks) => ({
  createdAt: now, updatedAt: now, title,
  document: { $type: 'pub.leaflet.document', title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks }] },
});
// Templates stay off: grid view doesn't depend on them.
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['sheets', 'forms'], updatedAt: now });
db.space.set(key(ALICE, D, '3laaaaaaaaaaa'), doc('Weekly sync', t('Agenda for Monday'), {
  block: { $type: 'pub.leaflet.blocks.image', image: { $type: 'blob', ref: { $link: IMG }, mimeType: 'image/png', size: 70 }, aspectRatio: { width: 2, height: 1 } },
}));
db.space.set(key(ALICE, D, '3laaaaaaaaaab'), doc('A document with a very long name that cannot possibly fit on one card', t('Short')));
db.space.set(key(ALICE, D, '3laaaaaaaaaac'), { title: 'Broken', createdAt: now, updatedAt: now, document: { pages: 'nonsense' } });
db.space.set(key(ALICE, S, '3lbbbbbbbbbbb'), {
  createdAt: now, updatedAt: now, title: 'Budget',
  workbook: { tabs: [{ id: 't1', name: 'Sheet1', cells: { A1: { v: 'Rent' }, B1: { v: '900' } } }] },
});
db.space.set(key(ALICE, F, '3lccccccccccc'), {
  createdAt: now, updatedAt: now, title: 'Lunch order', description: 'Friday', settings: {},
  items: [{ id: 'q1', type: 'short', title: 'Your name' }, { id: 'q2', type: 'choice', title: 'Pick one', options: ['Soup', 'Salad'] }],
});

// Long folder and tag names, which have to stay inside their card.
db.space.set(key(ALICE, 'cc.coffeencode.docs.folder', 'work'), { name: 'Quarterly planning and retrospectives', createdAt: now });
db.space.set(key(ALICE, 'cc.coffeencode.docs.tag', 't1'), { name: 'Needs-a-very-thorough-review-first', color: 'blue', createdAt: now });
Object.assign(db.space.get(key(ALICE, D, '3laaaaaaaaaaa')), { folder: 'work', tags: ['t1'] });
// Pictures that aren't public are read from the private space.
db.blobGone = true;

const p = await open(ALICE);
const card = (title) => p.locator('.doc-list__item', { hasText: title });
const overflows = () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

await p.goto(origin + '/app');
await p.waitForSelector('.doc-list__item');
ok((await p.locator('.doc-list--grid').count()) === 0 && (await p.locator('.doc-list .template-thumb').count()) === 0, 'list view to begin with');

await p.click('[data-home-layout="grid"]');
await p.waitForSelector('.template-thumb__page');
await p.waitForSelector('.template-thumb__grid');
await p.waitForSelector('.template-thumb__form');
ok((await card('Weekly sync').locator('.template-thumb').innerText()).includes('Agenda for Monday'), 'a document card shows its text');
ok((await card('Budget').locator('.template-thumb').innerText()).includes('Rent'), 'a spreadsheet card shows its cells');
ok((await card('Lunch order').locator('.template-thumb').innerText()).includes('Soup'), 'a form card shows its questions');
await p.waitForFunction(() => document.querySelector('.doc-list .template-thumb img')?.naturalWidth > 0);
ok(true, 'a document card shows its private picture');
ok((await card('Broken').count()) === 1 && (await p.locator('.doc-list__item').count()) === 5, 'a damaged file still has a card');
ok(!(await overflows()), 'no sideways scrolling on a desktop');
await shot(p, 'grid-1-desktop');

const thumbOf = (title) => card(title).locator('.template-thumb').elementHandle();
const before = await thumbOf('Budget');
await p.fill('[data-home-search]', 'Budget');
ok((await p.locator('.doc-list__item').count()) === 1, 'search narrows the cards');
await p.fill('[data-home-search]', '');
ok(await p.evaluate(([a, b]) => a === b, [before, await thumbOf('Budget')]), 'searching keeps the picture already drawn');

await card('Budget').locator('[data-rename]').click();
await p.fill('.app-dialog input', 'Budget 2027');
await p.click('.app-dialog button.button--primary, .app-dialog button:has-text("Rename")');
await p.waitForSelector('.doc-list__title:has-text("Budget 2027")');
await card('Budget 2027').locator('.template-thumb__grid').waitFor();
ok(priv(ALICE, S)[0].value.title === 'Budget 2027', 'renaming works from a card');
await card('Weekly sync').locator('[data-tags]').click();
ok(await p.locator('[role="dialog"]').first().isVisible(), 'the tag picker opens from a card');
await p.keyboard.press('Escape');

await p.reload();
await p.waitForSelector('.doc-list--grid .template-thumb__page');
ok((await p.getAttribute('[data-home-layout="grid"]', 'aria-pressed')) === 'true', 'grid is remembered after a reload');
for (const [path, drawn] of [['/app/docs', 'page'], ['/app/sheets', 'grid'], ['/app/forms', 'form'], ['/app/folders', 'page']]) {
  await p.goto(origin + path);
  await p.waitForSelector(`.doc-list--grid .template-thumb__${drawn}`);
  ok(true, `grid on ${path}`);
}

await p.click('[data-home-layout="list"]');
ok((await p.locator('.doc-list--grid').count()) === 0 && (await p.locator('.doc-list .template-thumb').count()) === 0, 'back to the list');
ok(!p.errors.length, 'no page errors', p.errors.join(' | '));

for (const [name, width, scheme, touch] of [['grid-2-phone', 375, 'light', true], ['grid-3-narrow', 360, 'light', true], ['grid-4-dark', 1280, 'dark', false]]) {
  if (scheme === 'dark') db.space.get(key(ALICE, SET, 'self')).theme = 'dark';
  const q = await open(ALICE, { viewport: { width, height: 800 }, colorScheme: scheme, hasTouch: touch, isMobile: touch });
  await q.addInitScript(() => localStorage.setItem('docs:home-layout', 'grid'));
  await q.goto(origin + '/app');
  // Pictures are drawn as their cards come near the screen.
  await q.waitForSelector('.doc-list__item');
  await q.locator('.doc-list__item', { hasText: 'Lunch order' }).scrollIntoViewIfNeeded();
  await q.waitForSelector('.template-thumb__form');
  await q.evaluate(() => window.scrollTo(0, 0));
  await q.waitForTimeout(600);
  const fit = await q.evaluate(() => ({
    wide: document.documentElement.scrollWidth > window.innerWidth,
    spill: [...document.querySelectorAll('.doc-list__actions')].some((row) => row.scrollWidth > row.clientWidth),
    labels: [...document.querySelectorAll('.doc-list__labels > *')].filter((label) => label.getBoundingClientRect().right > label.closest('.doc-list__item').getBoundingClientRect().right).length,
    shown: document.querySelectorAll('.doc-list__labels > *').length,
    columns: getComputedStyle(document.querySelector('.doc-list')).gridTemplateColumns.split(' ').length,
  }));
  ok(!fit.wide && !fit.spill && !fit.labels && fit.shown === 2, `nothing spills over at ${width}px (${scheme})`, JSON.stringify(fit));
  if (width < 400) ok(fit.columns === 2, `two cards across at ${width}px`, JSON.stringify(fit));
  await shot(q, name);
}
await finish();
