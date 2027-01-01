// Going between the file lists, Groups, a group and Settings without a page
// load, and what's asked for ahead when a file is opened.
import { ALICE, db, finish, key, ok, open, origin, shot, step } from './harness.mjs';
const SET = 'cc.coffeencode.docs.settings', DOC = 'cc.coffeencode.docs.document', FORM = 'cc.coffeencode.drive.form', REF = 'cc.coffeencode.drive.groupRef';
const G = '3lgggggggggga', space = `at:space/${ALICE}/cc.coffeencode.drive.groupSpace/${G}`;
const at = (hour) => `2026-12-20T1${hour}:00:00.000Z`;
const settings = () => db.space.get(key(ALICE, SET, 'self'));
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'groups', 'templates'], updatedAt: at(0) });
db.space.set(key(ALICE, DOC, '3laaaaaaaaaaa'), { createdAt: at(0), updatedAt: at(0), title: 'Report', document: { title: 'Report', pages: [] } });
db.space.set(key(ALICE, FORM, '3lbbbbbbbbbbb'), { createdAt: at(0), updatedAt: at(1), title: 'Survey', items: [] });
db.space.set(key(ALICE, REF, G), { owner: ALICE, key: G, name: 'Club', addedAt: at(0) });
db.members.set(space, new Map());
db.group.set(`${space}|${ALICE}|cc.coffeencode.drive.group|self`, { name: 'Club', members: [], createdAt: at(0) });
const groupDoc = (rkey, title) => db.group.set(`${space}|${ALICE}|${DOC}|${rkey}`, { createdAt: at(0), updatedAt: at(1), title, document: { title, pages: [] } });
groupDoc('3lccccccccccc', 'Club notes');

const p = await open(ALICE);
const path = () => new URL(p.url()).pathname;
const titles = async () => (await p.locator('.doc-list__title').allInnerTexts()).map((title) => title.trim()).sort().join();
const mark = () => p.evaluate(() => { window.samePage = true; });
const same = () => p.evaluate(() => window.samePage === true);
const settle = async () => { let last; do { last = db.log.length; await p.waitForTimeout(250); } while (last !== db.log.length); };
const menu = async (item) => { await p.click('.home__account:not(.bell)'); await p.click(`.account-menu a[href="${item}"]`); };

await step('Groups', async () => {
  await p.goto(origin + '/app/forms');
  await p.waitForSelector('.doc-list__item');
  await settle();
  await mark();
  db.slow = { [`com.atproto.space.listRecords ${REF}`]: 1500 };
  await p.click('.home__tabs a[href="/app/groups"]');
  await p.waitForSelector('[data-groups] a:has-text("Club")', { timeout: 700 });
  ok(await same() && path() === '/app/groups', 'show what\'s known at once, without a page load');
  ok(await p.title() === 'Groups – AT Drive' && await p.locator('#app').count() === 1 && await p.getAttribute('.home__tab.is-current', 'href') === '/app/groups', 'as a page of their own, under the same tabs');
  db.slow = undefined;
  await p.click('[data-groups] a');
  await p.waitForSelector('[data-group-files] .doc-list__item:has-text("Club notes")');
  ok(await same() && await p.innerText('[data-group-name]') === 'Club', 'and so does one of them');
  await shot(p, 'shell-group');
});

await step('Back', async () => {
  await p.goBack();
  await p.waitForSelector('[data-groups] .folder-card');
  await p.goBack();
  await p.waitForSelector('[data-home-heading]:has-text("Your forms")');
  ok(await same() && await titles() === 'Survey' && await p.title() === 'AT Forms', 'goes through each to the list it was on', await titles());
  ok(await p.locator('[data-templates="form"]').count() === 1 && await p.getAttribute('link[rel="icon"]', 'href') === '/favicons/forms.svg', 'with its templates and icon');
  await p.goForward();
  await p.waitForSelector('[data-groups] .folder-card');
  await p.goForward();
  await p.waitForSelector('[data-group-files] .doc-list__item:has-text("Club notes")');
  ok(await same(), 'and Forward');
});

await step('changed meanwhile', async () => {
  await settle();
  await p.click('.home__crumbs a[href="/app/groups"]');
  await p.waitForSelector('[data-groups] .folder-card');
  groupDoc('3lddddddddddd', 'Club budget');
  await p.click('[data-groups] a');
  await p.waitForSelector('[data-group-files] .doc-list__item:has-text("Club budget")');
  ok(true, 'a file added to a group turns up');
  await p.click('.home__brand');
  await p.waitForSelector('.doc-list__item:has-text("Report")');
  await settle();
  db.space.set(key(ALICE, DOC, '3leeeeeeeeeee'), { createdAt: at(0), updatedAt: at(3), title: 'New one', document: { pages: [] } });
  await p.click('.home__tabs a[href="/app/groups"]');
  await p.waitForSelector('[data-groups] .folder-card');
  await p.click('.home__tabs a[href="/app"]');
  await p.waitForSelector('.doc-list__item:has-text("New one")');
  ok(await same() && path() === '/app', 'and so does one of yours');
});

await step('no longer in a group', async () => {
  const group = db.group.get(`${space}|${ALICE}|cc.coffeencode.drive.group|self`);
  db.group.delete(`${space}|${ALICE}|cc.coffeencode.drive.group|self`);
  await p.goto(origin + `/app/groups/${ALICE}/${G}`);
  await p.waitForSelector('button:has-text("Remove from my list")');
  ok((await p.innerText('[data-group-status]')).includes('no longer exists'), 'it says so');
  db.group.set(`${space}|${ALICE}|cc.coffeencode.drive.group|self`, group);
});

await step('Settings', async () => {
  await p.goto(origin + '/app');
  await p.waitForSelector('.doc-list__item');
  await settle();
  await mark();
  await menu('/app/settings');
  await p.waitForSelector('[data-settings-name]:has-text("Alice")');
  ok(await same() && path() === '/app/settings' && await p.locator('.menu-wrap__menu:visible').count() === 0, 'open without a page load');
  // Turned on by another device, which this page doesn't know of.
  await settle();
  db.space.set(key(ALICE, SET, 'self'), { ...settings(), features: [...settings().features, 'sheets'] });
  await p.locator('label:has(input[name="theme"][value="dark"])').click();
  await p.waitForSelector('[data-settings-status]:has-text("Theme set to")');
  ok(settings().theme === 'dark' && settings().features.includes('sheets'), 'saving one doesn\'t undo another device\'s', JSON.stringify(settings()));
  await p.click('.settings__back');
  await p.waitForSelector('[data-home-tab="sheets"]:visible');
  await p.waitForSelector('.doc-list__item');
  ok(!await same(), 'the lists start over with a feature that\'s now on');
});

await step('quick changes', async () => {
  await settle();
  await menu('/app/settings');
  await p.waitForSelector('button[data-feature="decks"], button[data-feature="images"]');
  await p.click('button[data-feature="images"]');
  await p.click('button[data-feature="templates"]');
  await settle();
  ok(settings().features.includes('images') && !settings().features.includes('templates'), 'both are saved', settings().features.join());
});

await step('a file opened', async () => {
  db.log.length = 0;
  await p.goto(origin + '/app/document/3laaaaaaaaaaa');
  await p.waitForSelector('.ProseMirror');
  await settle();
  const reads = db.log.filter((line) => line === `com.atproto.space.getRecord ${DOC} 3laaaaaaaaaaa`).length;
  ok(reads === 1 && (await p.title()).includes('Report'), 'is read once', String(reads));
});
ok(!p.errors.length, 'no errors on the page', p.errors.join());
await finish();
