// The Templates row: loading, each card's menu, and sign-ins that are too old.

import { ALICE, db, finish, key, ok, open, origin, pub, shot, step } from './harness.mjs';
const N = 'cc.coffeencode.docs.',
  SH = N + 'sheet',
  T = N + 'sheetTemplate',
  S = N + 'sheetTemplateShare',
  SET = N + 'settings',
  now = '2026-12-20T10:00:00.000Z';
const wb = (t) => ({ tabs: [{ id: 'a', name: 'S', cells: { A1: { v: t } } }] });
const tpl = (title, d, extra = {}) => ({
  createdAt: now,
  updatedAt: `2026-12-${d}T10:00:00.000Z`,
  title,
  description: 'About ' + title,
  workbook: wb(title),
  ...extra,
});
const set = (did, features, more = {}) => db.space.set(key(did, SET, 'self'), { $type: SET, theme: 'light', features, updatedAt: now, ...more });
const K = (i) =>
  '3l' +
  String(i)
    .padStart(11, 'a')
    .replace(/\d/g, (c) => 'bcdefghijk'[c]);
db.repo.set(key(ALICE, S, K(1)), { $type: S, ...tpl('Shared one', 10) });
const url = `${origin}/app/sheet-templates/${ALICE}/${K(1)}`,
  F = 'cc.coffeencode.drive.form';
db.repo.set(key(ALICE, 'cc.coffeencode.drive.formTemplateShare', K(1)), {
  createdAt: now,
  updatedAt: now,
  title: 'Shared form',
  form: { description: '', items: [{ id: 'q1', type: 'short', title: 'Q' }], settings: {} },
});
const furl = `${origin}/app/form-templates/${ALICE}/${K(1)}`;
const as = (did) => (did === ALICE ? 'A' : 'B');

const rows = async () => {
  set(ALICE, ['templates', 'sheets'], { hideSheetTemplates: true });
  for (let i = 2; i < 10; i++) db.space.set(key(ALICE, T, K(i)), { $type: T, ...tpl('Mine ' + i, 10 + i) });
  db.repo.set(key(ALICE, S, K(9)), { $type: S, ...tpl('Mine 9', 19) });
  db.repo.set(key(ALICE, S, K(8)), { $type: S, ...tpl('Mine 8 old', 12) });
  const p = await open(ALICE);
  db.log.length = 0;
  await p.goto(origin + '/app/sheets');
  await p.waitForSelector('[data-templates-toggle]');
  await p.waitForTimeout(700);
  ok(
    !db.log.some((l) => l.startsWith(`com.atproto.space.listRecords ${T} `) || l.startsWith('com.atproto.repo.listRecords')) &&
      !(await p.locator('.template-card').count()),
    'a closed row asks for nothing',
    db.log,
  );
  await p.click('[data-templates-toggle]');
  await p.waitForSelector('[data-template-key]');
  ok((await p.locator('[data-template-key]').count()) === 8, 'opening it loads it');
  await p.waitForSelector('.template-card__badge:visible');
  const n = db.log.filter((l) => l.startsWith('com.atproto.space.listRecords ' + T)).length;
  await p.click('[data-templates-toggle]');
  await p.click('[data-templates-toggle]');
  await p.waitForTimeout(300);
  ok(n === 1 && db.log.filter((l) => l.startsWith('com.atproto.space.listRecords ' + T)).length === 1, 'opening again does not load again');
  // slow account
  db.slow = { [`com.atproto.space.listRecords ${T}`]: 1500 };
  await p.reload();
  await p.waitForSelector('.template-card:has-text("Monthly budget")', { state: 'attached', timeout: 1200 });
  ok((await p.locator('.template-card--loading').count()) === 8, 'starters show at once, with places held');
  const x = () => p.locator('.template-card:has-text("Monthly budget")').evaluate((e) => e.offsetLeft);
  const x0 = await x();
  await shot(p, 'h3-loading');
  await p.waitForSelector('[data-template-key]');
  ok((await x()) === x0, 'starters did not move', [x0, await x()]);
  db.slow = {};
  await p.waitForSelector('.template-card__badge:visible');
  await p.waitForTimeout(300);
  await shot(p, 'h4-row');
  const drawn = () => p.locator('.template-card .template-thumb__grid').count();
  const d0 = await drawn();
  await p.locator('[data-templates-row]').evaluate((e) => {
    e.scrollLeft = e.scrollWidth;
  });
  await p.waitForTimeout(500);
  ok(d0 < 12 && (await drawn()) > d0, 'pictures draw as they come into view', [d0, await drawn()]);
  await p.locator('[data-templates-row]').evaluate((e) => {
    e.scrollLeft = 0;
  });
  await p.waitForTimeout(200);
  // badges and menus
  const card = (t) => p.locator(`[data-template-key]:has-text("${t}")`);
  const more = async (t) => {
    await card(t).locator('.template-card__more').click();
    await p.waitForSelector('[data-templates-menu]:not([hidden])');
    return p.locator('[data-templates-menu]').innerText();
  };
  ok(
    (await card('Mine 9').innerText()).includes('Public') &&
      (await card('Mine 8').innerText()).includes('Unpublished changes') &&
      !(await card('Mine 7').innerText()).includes('ublic'),
    'cards say which are public',
  );
  let m = await more('Mine 8');
  ok(/Update public/.test(m) && /Unpublish/.test(m) && !/Publish as/.test(m), 'menu for a changed one', m);
  await shot(p, 'h5-menu');
  await p.keyboard.press('ArrowDown');
  ok(await p.evaluate(() => document.activeElement.textContent.includes('Name and')), 'arrow keys move');
  await p.keyboard.press('Escape');
  ok(await p.evaluate(() => document.activeElement.className === 'template-card__more'), 'Escape returns to the button');
  await more('Mine 8');
  await p.click('[data-card-action=update]');
  await p.waitForSelector('text=The public template is up to date.');
  ok(
    pub(ALICE, S).find((r) => r.rkey === K(8)).value.title === 'Mine 8' &&
      (await card('Mine 8').locator('.template-card__badge').innerText()).trim() === 'Public',
    'updated from the card',
  );
  await more('Mine 7');
  await p.click('[data-card-action=details]');
  await p.fill('.app-dialog input', 'Renamed 7');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('[data-template-key]:has-text("Renamed 7")');
  ok(await p.evaluate(() => document.activeElement.className === 'template-card__more'), 'renamed from the card, focus kept');
  await more('Renamed 7');
  await p.click('[data-card-action=publish]');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('text=Your template is public');
  await p.click('.app-dialog >> text=Done');
  ok(pub(ALICE, S).some((r) => r.rkey === K(7)) && (await card('Renamed 7').innerText()).includes('Public'), 'published from the card');
  await more('Renamed 7');
  await p.click('[data-card-action=unpublish]');
  await p.click('.app-dialog__danger');
  await p.waitForSelector('text=Unpublished. The public');
  ok(!pub(ALICE, S).some((r) => r.rkey === K(7)), 'unpublished from the card');
  await more('Mine 9');
  await p.click('[data-card-action=delete]');
  await p.click('button:has-text("Delete both")');
  await p.waitForSelector('.app-toast__action');
  ok(
    (await p.locator('[data-template-key]').count()) === 7 &&
      !pub(ALICE, S).some((r) => r.rkey === K(9)) &&
      (await p.evaluate(() => document.activeElement.className === 'template-card__link')),
    'deleted from the card, focus on the next',
  );
  await more('Mine 6');
  await p.click('[data-card-action=edit]');
  await p.waitForURL('**/edit');
  await p.goto(origin + '/app/sheets');
  // public list fails: unknown, asks about the one
  db.fail.add(`com.atproto.repo.listRecords ${S}`);
  await p.reload();
  await p.waitForSelector('[data-template-key]');
  await p.waitForTimeout(300);
  await more('Mine 8');
  await p.waitForSelector('[data-card-show=link]:not([hidden])');
  ok(true, 'without the list, the menu checks that one');
  db.fail.clear();
  await p.keyboard.press('Escape');
  // own list fails
  db.fail.add(`com.atproto.space.listRecords ${T}`);
  await p.reload();
  await p.waitForSelector("text=Your templates couldn't load");
  ok((await p.locator('.template-card').count()) === 4, 'starters stay when yours fail');
  db.fail.clear();
  // outdated sign-in
  const share = 'cc.coffeencode.docs.share',
    old = `atproto repo:${share} include:cc.coffeencode.docs.authFull`;
  await p.evaluate((s) => localStorage.setItem('fake-scope', s), old);
  await p.reload();
  // Asked once about the permissions presentations need, whatever they use.
  await p.getByRole('button', { name: 'Not now' }).click();
  await p.waitForSelector('[data-templates-outdated]:not([hidden])');
  await p.reload();
  await p.waitForSelector('[data-templates-outdated]:not([hidden])');
  await p.waitForTimeout(300);
  ok(!(await p.getByRole('button', { name: 'Not now' }).count()), 'an old sign-in is asked about new permissions once');
  await shot(p, 'h6-outdated');
  db.space.set(key(ALICE, SH, K(5)), { $type: SH, createdAt: now, updatedAt: now, title: 'My sheet', workbook: wb('x') });
  await p.goto(origin + '/app/sheets/' + K(5));
  await p.waitForSelector('.sheet-grid td');
  await p.click('td[data-r="3"][data-c="0"]');
  await p.keyboard.type('unsaved work');
  await p.keyboard.press('Enter');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.waitForSelector('text=Sign in again to save templates');
  await shot(p, 'h7-save-outdated');
  await p.click('text=Not now');
  await p.waitForTimeout(200);
  ok(!(await p.locator('.app-dialog').count()), 'told before typing a name; can say no');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.click('.app-dialog .button--primary');
  await p.waitForTimeout(600);
  await p.waitForSelector('.sheet-grid td');
  ok(
    p.url().endsWith(K(5)) &&
      JSON.stringify(db.space.get(key(ALICE, SH, K(5)))).includes('unsaved work') &&
      (await p.evaluate(() => localStorage.getItem('signed-again'))) === ALICE,
    'saves, signs the same account in again and comes back',
  );
  await p.goto(origin + '/app/sheets');
  await p.waitForSelector('[data-template-key]');
  await p.waitForTimeout(400);
  ok(!(await p.locator('[data-templates-outdated]').isVisible()), 'the notice is gone afterwards');
  // refused although up to date
  db.fail.add(`com.atproto.repo.putRecord ${S}`);
  await more('Mine 6');
  await p.click('[data-card-action=publish]');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector("text=even though you've approved");
  ok(!(await card('Mine 6').innerText()).includes('Public'), 'a refusal after that says so');
  db.fail.clear();
  ok(!p.errors.length, 'no page errors (rows)', p.errors);
  // cancel and failure: back where they were, still signed in
  const deny = '?state=s&error=access_denied&error_description=Rejected',
    broke = '?state=s&error=server_error&error_description=Server+trouble';
  const c = await open(ALICE);
  await c.goto(origin + '/app/sheets');
  await c.evaluate(
    ([s, d]) => {
      localStorage.setItem('fake-scope', s);
      localStorage.setItem('fake-cancel', d);
      // Not asked about presentations on top of that (client/deckAccess.ts).
      localStorage.setItem(`docs:asked-decks:${localStorage.getItem('as')}`, '1');
    },
    [old, deny],
  );
  await c.reload();
  await c.click('[data-templates-signin]');
  await c.waitForTimeout(900);
  await c.waitForSelector('[data-templates-outdated]:not([hidden])');
  ok(
    c.url() === origin + '/app/sheets' && !(await c.evaluate(() => sessionStorage.getItem('docs:login-extra'))) && !(await c.locator('.app-toast').count()),
    'cancelling comes back to the page, signed in as before',
    c.url(),
  );
  await c.evaluate((d) => localStorage.setItem('fake-cancel', d), broke);
  await c.click('[data-templates-signin]');
  await c.waitForSelector('.app-toast:has-text("Server trouble")');
  ok(c.url() === origin + '/app/sheets', 'a failure comes back too, and says why');
  await c.reload();
  await c.waitForSelector('[data-templates-signin]');
  ok(!(await c.locator('.app-toast').count()), 'and says it once');
  ok(!c.errors.length, 'no page errors (cancel)', c.errors);
  // phone, dark
  const f = await open(ALICE, { viewport: { width: 390, height: 780 }, colorScheme: 'dark' });
  await f.goto(origin + '/app/sheets');
  await f.waitForSelector('[data-template-key]');
  const lastMore = f.locator('.template-card__more').last();
  await lastMore.scrollIntoViewIfNeeded();
  await f.waitForTimeout(500);
  await lastMore.click();
  const box = await f.locator('[data-templates-menu]').boundingBox();
  ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 780, 'menu fits a phone', box);
  await shot(f, 'h8-phone');
};
await step('row', rows);
await finish();
