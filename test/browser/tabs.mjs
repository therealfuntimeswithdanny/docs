// Going between the file lists: without a page load, with what each page has of
// its own, and with changes made elsewhere turning up.
import { ALICE, db, finish, key, ok, open, origin, step } from './harness.mjs';
const SET = 'cc.coffeencode.docs.settings', DOC = 'cc.coffeencode.docs.document', FORM = 'cc.coffeencode.drive.form', FOLDER = 'cc.coffeencode.docs.folder', TPL = 'cc.coffeencode.drive.formTemplate';
const at = (hour) => `2026-12-20T1${hour}:00:00.000Z`;
const settings = (features) => db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features, updatedAt: at(0) });
const form = (rkey, title, more = {}) => db.space.set(key(ALICE, FORM, rkey), { createdAt: at(0), updatedAt: at(1), title, items: [], ...more });
settings(['images', 'forms', 'templates']);
db.space.set(key(ALICE, DOC, '3laaaaaaaaaaa'), { createdAt: at(0), updatedAt: at(0), title: 'Report', document: { pages: [] } });
db.space.set(key(ALICE, FOLDER, '3lfffffffffff'), { name: 'Trip', createdAt: at(0) });
form('3lbbbbbbbbbbb', 'Sign-up');
form('3lccccccccccc', 'Survey');

const p = await open(ALICE);
const titles = async () => (await p.locator('.doc-list__title').allInnerTexts()).map((title) => title.trim()).sort().join();
const tab = (name) => p.click(`[data-home-tab="${name}"]`);
const icon = () => p.getAttribute('link[rel="icon"]', 'href');
const lists = () => db.log.filter((line) => line.includes('listRecords')).length;
const settle = async () => { let last; do { last = db.log.length; await p.waitForTimeout(250); } while (last !== db.log.length); };
const same = () => p.evaluate(() => window.samePage === true);

await step('another tab', async () => {
  await p.goto(origin + '/app');
  await p.waitForSelector('.doc-list__item');
  await settle();
  await p.evaluate(() => { window.samePage = true; });
  await p.click('[data-menu-button="upload"]');
  ok(await p.isVisible('[data-home-upload]'), 'All files can upload images');
  await p.keyboard.press('Escape');
  // Nothing the lists ask for is answered: they show anyway.
  db.slow = { [`com.atproto.space.listRecords ${DOC}`]: 1500 };
  await tab('forms');
  await p.waitForFunction(() => document.querySelector('[data-home-heading]').textContent === 'Your forms', null, { timeout: 700 });
  ok(await titles() === 'Sign-up,Survey', 'the forms show before anything is read again', await titles());
  ok(await same() && new URL(p.url()).pathname === '/app/forms', 'without a page load, at its own address');
  await p.waitForSelector('[data-templates="form"] .template-card');
  ok(await icon() === '/favicons/forms.svg' && await p.title() === 'AT Forms', 'with its icon, title and templates');
  ok(!await p.isVisible('[data-menu-button="upload"]') && await p.isVisible('[data-home-new]:has-text("New form")'), 'and its own buttons');
  await settle();
  db.slow = undefined;
});

await step('Back and others', async () => {
  await tab('documents');
  await p.waitForSelector('[data-templates="document"] .template-card');
  ok(await p.locator('[data-templates]').count() === 1 && await titles() === 'Report', 'one Templates row at a time');
  await p.goBack();
  await p.waitForSelector('[data-templates="form"] .template-card');
  ok(await titles() === 'Sign-up,Survey' && await icon() === '/favicons/forms.svg', 'Back goes to the tab before');
  await p.click('[data-home-brand]');
  await tab('all');
  ok(await p.locator('[data-templates]').count() === 0 && await titles() === 'Report,Sign-up,Survey' && await same(), 'All files has no templates');
});

await step('changed elsewhere', async () => {
  await settle();
  form('3lccccccccccc', 'Survey 2', { updatedAt: at(3) });
  form('3lddddddddddd', 'Quiz');
  db.space.delete(key(ALICE, FORM, '3lbbbbbbbbbbb'));
  db.space.set(key(ALICE, TPL, '3leeeeeeeeeee'), { $type: TPL, createdAt: at(0), updatedAt: at(0), title: 'My form template', description: '', form: { description: '', items: [], settings: {} } });
  await tab('forms');
  await p.waitForSelector('.doc-list__item:has-text("Quiz")');
  ok(await titles() === 'Quiz,Survey 2', 'new, renamed and deleted ones are caught up with', await titles());
  await p.waitForSelector('[data-templates] .template-card:has-text("My form template")');
  ok(true, 'and so are templates');
});

await step('while something changes here', async () => {
  await settle();
  await tab('all');
  // The lists are read before the move is saved, and arrive after it.
  db.slow = { [`com.atproto.space.listRecords ${FOLDER}`]: 700 };
  await tab('forms');
  const item = p.locator('.doc-list__item', { hasText: 'Quiz' });
  await item.hover();
  await item.locator('[data-move]').click();
  await p.locator('.org-pop').getByText('Trip', { exact: true }).last().click();
  await p.waitForSelector('.doc-list__item:has-text("Quiz") .doc-list__folder');
  let lost = false;
  for (let i = 0; i < 20; i++) { lost ||= !await item.locator('.doc-list__folder').count(); await p.waitForTimeout(100); }
  ok(!lost && db.space.get(key(ALICE, FORM, '3lddddddddddd')).folder === '3lfffffffffff', 'an older list doesn\'t undo it');
  db.slow = undefined;
});

await step('can\'t be read again', async () => {
  await settle();
  db.fail.add(`com.atproto.space.listRecords ${FORM}`);
  await tab('all');
  await tab('forms');
  await p.waitForSelector('[data-home-status]:has-text("Forms couldn\'t load")');
  ok(await titles() === 'Quiz,Survey 2', 'what was listed stays, and it says so', await titles());
  db.fail.clear();
});

await step('features from another device', async () => {
  settings(['images', 'templates', 'sheets']);
  await p.goto(origin + '/app');
  await p.waitForSelector('[data-home-tab="sheets"]:visible');
  await p.waitForSelector('.doc-list__item');
  const before = lists();
  await p.waitForTimeout(600);
  ok(lists() - before < 12, 'one turned on elsewhere appears, and the page settles');
  await p.goto(origin + '/app/sheets');
  await p.waitForSelector('[data-home-heading]:has-text("Your spreadsheets")');
  ok(true, 'and its page opens');
});
ok(!p.errors.length, 'no errors on the page', p.errors.join());
await finish();
