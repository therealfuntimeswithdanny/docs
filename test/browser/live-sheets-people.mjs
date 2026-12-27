// One spreadsheet shared with people: moving it, the lists and the bell, one a
// form fills in, its public link, and deleting it.
import { alice, bob, carol, dialog, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, origin, priv, pub, shot, step } from './harness.mjs';
import { add, REF, SETTINGS, status } from './live-documents-setup.mjs';
import { copies, menu, pick, ready, SHEETS, shows, type } from './live-sheets-setup.mjs';

const VERSION = 'cc.coffeencode.docs.sheetVersion', SHARE = 'cc.coffeencode.docs.sheetShare', FORM = 'cc.coffeencode.drive.form', RESPONSE = 'cc.coffeencode.drive.formResponse';
// Bob has nothing turned on, like most people who are sent one.
const old = '2026-12-20T10:00:00.000Z', SHEET = '3lbudgetbudge', F = '3laaaaaaaaaaa';
for (const [did, features] of [[ALICE, ['liveEditing', 'sheets', 'forms']], [BOB, []], [CAROL, ['sheets']]]) db.space.set(key(did, SETTINGS, 'self'), { features, updatedAt: old });
const budget = { tabs: [{ id: 'one', name: 'Costs', cells: { A1: { v: 'Gloves' }, B1: { v: '12' }, B3: { v: '=SUM(B1:B2)' } } }] };
db.space.set(key(ALICE, SHEETS, SHEET), { createdAt: old, updatedAt: old, title: 'Cleanup budget', folder: '3lfolderfolde', workbook: budget });
for (const n of ['a', 'b', 'c']) db.space.set(key(ALICE, VERSION, `3lversionver${n}`), { sheet: SHEET, createdAt: old, kind: 'auto', title: 'Cleanup budget', content: budget });
const own = `${origin}/app/sheets/${SHEET}`;
let shared = '';
const spaces = () => [...db.group].filter(([k]) => k.includes('|cc.coffeencode.drive.group|')).map(([, v]) => v);
const share = async (page) => { await page.click('.doc-bar [data-action=share]'); await page.waitForSelector('[data-share-dialog][open]'); };
const shareIt = async (handle, role) => {
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await add(alice, handle, role);
};

await step('adding the first person moves it', async () => {
  await alice.goto(own);
  await ready(alice);
  await type(alice, 'A2', 'Bags');
  await shareIt('bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  shared = alice.url().split('?')[0];
  await ready(alice);
  await until(async () => await alice.locator('[data-share-dialog][open] .share-people .share-person').count() === 1, 'and the dialog goes on from there');
  await shot(alice, 'live-sheets-share');
  const [moved] = copies(SHEET);
  ok(moved.workbook.tabs[0].cells.A2?.v === 'Bags' && !moved.folder && !priv(ALICE, SHEETS).length, 'what was just typed came along, and the private copy is gone', moved);
  ok([...db.group.keys()].filter((k) => k.includes(`|${VERSION}|3lversionver`)).length === 3, 'with its versions');
  const [{ value: ref }] = priv(ALICE, REF);
  ok(ref.folder === '3lfolderfolde' && ref.kind === 'sheet' && spaces()[0].kind === 'sheet', 'her list has it in its folder, as a spreadsheet', ref);
  await alice.keyboard.press('Escape');
});

await step('they hear about it, and both write at once', async () => {
  await bob.goto(`${origin}/app`);
  await bob.locator('[data-bell]').click();
  const row = bob.locator('.bell__item', { hasText: '@alice.test shared “Cleanup budget” with you.' });
  await row.waitFor();
  await row.locator('a').click();
  await bob.waitForURL(shared);
  await ready(bob);
  await share(alice);
  await add(alice, 'carol.test', 'viewer');
  await until(async () => /can read it now/.test(await status(alice)), 'a viewer is added without leaving the page');
  await alice.keyboard.press('Escape');
  await carol.goto(shared);
  await ready(carol);
  await Promise.all([type(alice, 'C1', 'From Alice'), type(bob, 'C2', 'From Bob')]);
  for (const page of [alice, bob, carol]) await until(async () => await shows(page, 'C1') === 'From Alice' && await shows(page, 'C2') === 'From Bob', 'everyone has both');
  ok(!await bob.locator('.doc-bar [data-action=share]').isVisible(), 'only its owner can share it');
  await until(() => copies(SHEET)[0].workbook.tabs[0].cells.C2?.v === 'From Bob', 'it is saved');
});

await step('it is in everyone\'s files', async () => {
  await until(() => priv(BOB, REF).length === 1 && priv(CAROL, REF).length === 1 && priv(BOB, REF)[0].value.kind === 'sheet', 'opening it put it in their lists');
  const all = await bob.context().newPage();
  await all.goto(`${origin}/app`);
  const his = all.locator('.doc-list__item', { hasText: 'Cleanup budget' });
  await until(async () => /Shared by @alice\.test/.test(await his.innerText().catch(() => '')), 'with AT Sheets off, it is still among all files');
  ok(await his.locator('[data-copy]').count() === 0 && await his.locator('[data-move]').count() === 1, 'without a copy button, as that copy would not be listed');
  await all.click('[data-home-layout="grid"]');
  await until(async () => (await his.innerText().catch(() => '')).includes('Cleanup budget'), 'as a card too');
  await shot(all, 'live-sheets-card');
  await all.close();
  const list = await carol.context().newPage();
  await list.goto(`${origin}/app/sheets`);
  await until(async () => (await list.locator('.doc-list__item').allInnerTexts()).some((t) => t.includes('Cleanup budget') && t.includes('Shared by @alice.test')), 'under Sheets, with who shared it');
  const item = list.locator('.doc-list__item', { hasText: 'Cleanup budget' });
  await item.locator('[data-copy]').click();
  await until(() => priv(CAROL, SHEETS).some((s) => s.value.title === 'Copy of Cleanup budget' && s.value.workbook.tabs[0].cells.C1?.v === 'From Alice'), 'and they can make a copy of their own');
  await list.goto(`${origin}/app/docs`);
  await list.waitForTimeout(600);
  ok(!(await list.locator('.doc-list__item').allInnerTexts()).some((t) => t.includes('Cleanup budget')), 'not under Documents');
  await list.close();
  const hers = await alice.context().newPage();
  await hers.goto(own);
  await hers.waitForURL(shared, { timeout: 15000 });
  await ready(hers);
  ok(await shows(hers, 'C2') === 'From Bob', 'its old address still opens it');
  await hers.close();
});

await step('its public link keeps up with what others write', async () => {
  await share(alice);
  await alice.locator('[data-share-access]').selectOption('link');
  await alice.click('[data-share-confirm-button]');
  await until(() => pub(ALICE, SHARE).length === 1, 'it can have one');
  await alice.keyboard.press('Escape');
  await type(bob, 'D1', 'Later');
  await until(() => JSON.stringify(pub(ALICE, SHARE)[0].value).includes('Later'), 'whoever writes and saves');
});

await step('a copy, and version history', async () => {
  await menu(bob, 'File', 'Make a copy');
  await bob.waitForURL(/\/app\/sheets\/3/);
  await bob.getByText('AT Sheets is off').waitFor();
  ok(await bob.getByRole('link', { name: 'Open Settings' }).isVisible() && priv(BOB, SHEETS).length === 1, 'with AT Sheets off, the copy says where to turn it on');
  db.space.set(key(BOB, SETTINGS, 'self'), { features: ['sheets'], updatedAt: old });
  await bob.reload();
  await ready(bob);
  ok(await shows(bob, 'C1') === 'From Alice', 'a copy from inside is their own');
  await bob.goto(shared);
  await ready(bob);
  await menu(alice, 'File', 'Version history');
  await alice.locator('.doc-versions__item').last().click();
  await alice.getByRole('button', { name: /Restore/ }).click();
  await until(async () => await shows(bob, 'C1') === '' && await shows(bob, 'A1') === 'Gloves', 'an older version put back is for everyone');
  await bob.locator('.sheet-grid').click({ position: { x: 300, y: 200 } });
  await alice.locator('[data-version-close]').first().click().catch(() => {});
  await pick(alice, 'E9');
  await alice.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(bob, 'C1') === 'From Alice', 'and undo brings back what there was');
});

await step('deleting it is for everyone', async () => {
  await menu(alice, 'File', 'Delete spreadsheet');
  await dialog(alice).getByText('for everyone it\'s shared with').waitFor();
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await alice.waitForURL(/\/app(\/sheets)?\/?$/);
  await bob.getByText('This spreadsheet was deleted.').waitFor();
  await until(() => !spaces().length && !priv(ALICE, REF).length && !pub(ALICE, SHARE).length, 'nothing is left of it');
});

// --- One a form fills in ---
const items = [{ id: 'q1', type: 'short', title: 'Name' }], settings = { accepting: true, limitOne: true };
db.space.set(key(ALICE, FORM, F), { $type: FORM, createdAt: old, updatedAt: old, title: 'RSVP', items, settings, published: true });
db.questions.set(F, { updatedAt: old, title: 'RSVP', items, settings });
const answer = (value, now = old) => ({ $type: RESPONSE, createdAt: now, updatedAt: now, answers: [{ question: 'q1', value }] });
const link = () => db.space.get(key(ALICE, FORM, F)).sheet;

await step('sharing one with responses says so first', async () => {
  db.space.set(key(ALICE, RESPONSE, 'self'), answer('Alice here'));
  await alice.goto(`${origin}/app/forms/${F}?tab=responses`);
  await alice.waitForSelector('text=1 response');
  await alice.click('text=Link to Sheets');
  await alice.waitForSelector('text=View in Sheets');
  await until(() => link()?.rows.length === 1, 'linked');
  await alice.goto(`${origin}/app/sheets/${link().rkey}`);
  await ready(alice);
  await shareIt('bob.test', 'editor');
  await dialog(alice).getByText('Anyone you add can see every response').waitFor();
  await shot(alice, 'live-sheets-form-warning');
  await dialog(alice).getByRole('button', { name: 'Cancel' }).click();
  ok(!spaces().length, 'saying no shares nothing');
  await alice.locator('[data-share-add] button').click();
  await dialog(alice).getByRole('button', { name: 'Add them' }).click();
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  shared = alice.url().split('?')[0];
  await ready(alice);
  await alice.keyboard.press('Escape');
  await bob.goto(shared);
  await ready(bob);
  ok(await shows(bob, 'C2') === 'Alice here', 'the responses are there', await shows(bob, 'C2'));
});

await step('new responses come in while it is open', async () => {
  const { rkey } = link();
  await type(alice, 'E2', 'a note');
  db.space.set(key(BOB, RESPONSE, 'self'), answer('Bob too', '2026-12-21T10:00:00.000Z'));
  // As when coming back to the tab, a while later.
  await alice.evaluate(() => { const now = Date.now; Date.now = () => now() + 60_000; document.dispatchEvent(new Event('visibilitychange')); });
  await until(async () => await shows(bob, 'C3') === 'Bob too' && await shows(alice, 'C3') === 'Bob too', 'for everyone in it');
  await until(() => link().rows.length === 2, 'and the form knows');
  ok(copies(rkey)[0].workbook.tabs[0].cells.C3?.v === 'Bob too', 'only once they are saved');
  await pick(alice, 'E4');
  await alice.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(bob, 'E2') === '', 'undo takes back the note');
  ok(await shows(bob, 'C3') === 'Bob too', 'not the responses');
  // As if deleting the private copy had failed when it was shared.
  db.space.set(key(ALICE, SHEETS, rkey), { ...copies(rkey)[0], title: 'Left over' });
  db.space.set(key(CAROL, RESPONSE, 'self'), answer('Carol as well', '2026-12-22T10:00:00.000Z'));
  await alice.goto(`${origin}/app/forms/${F}?tab=responses`);
  await alice.waitForSelector('text=3 responses');
  await alice.waitForTimeout(800);
  ok(link()?.rkey === rkey && await alice.getByText('was deleted').count() === 0, 'the form is still linked to it');
  ok(link().rows.length === 2 && !JSON.stringify(db.space.get(key(ALICE, SHEETS, rkey))).includes('Carol as well'), 'nothing is added to a private copy left over');
  await alice.getByRole('link', { name: 'View in Sheets' }).click();
  await alice.waitForURL(shared, { timeout: 15000 });
  await ready(alice);
  await until(async () => await shows(alice, 'C4') === 'Carol as well' && link().rows.length === 3, 'its link leads there, where the newest is added');
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
