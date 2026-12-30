// Version history in AT Forms: saving, looking at and restoring versions, and
// that restoring one leaves the live form and its answers alone.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form', V = 'cc.coffeencode.drive.formVersion', R = 'cc.coffeencode.drive.formResponse', Q = 'cc.coffeencode.drive.formQuestions', S = 'cc.coffeencode.docs.sheet', SET = 'cc.coffeencode.docs.settings';
const old = '2026-12-20T10:00:00.000Z', DRAFT = '3laaaaaaaaaaa', LIVE = '3lbbbbbbbbbbb', SECRET = 'My knee is bad';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'sheets', 'templates'], updatedAt: old });
const item = (id, title) => ({ id, type: 'short', title });
const settings = { accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Shut', confirmation: 'Ta' };
const put = (rkey, patch) => db.space.set(key(ALICE, D, rkey), { $type: D, createdAt: old, updatedAt: old, title: 'Club', items: [item('name', 'Your name')], settings, ...patch });
const version = (rkey, form, items, more = {}) => db.space.set(key(ALICE, V, rkey), { $type: V, form, createdAt: old, kind: 'manual', name: 'First idea', title: 'Club', content: { title: 'First club', description: '', items, settings: { confirmation: 'Bye' } }, ...more });
const stored = (rkey) => db.space.get(key(ALICE, D, rkey));
const versions = (rkey) => priv(ALICE, V).filter(({ value }) => value.form === rkey);
const sent = () => db.questions.get(LIVE);
put(DRAFT, {});
version('3lversionvera', DRAFT, [item('name', 'What are you called?')]);
version('3lversionverb', 'another', [item('x', 'Not this one')], { name: 'Someone else’s' });

const until = async (check, what) => {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (await check().catch(() => false)) { ok(true, what); return; } await new Promise((r) => { setTimeout(r, 50); }); }
  ok(false, what, 'timed out');
};
const p = await open(ALICE);
p.on('dialog', (d) => { void d.accept(); });
const go = async (page, rkey) => { await page.goto(`${origin}/app/forms/${rkey}`); await page.waitForSelector('.form-items > li'); await until(async () => /^Saved/.test(await page.textContent('[data-form-status]')), 'it opens'); };
const titles = () => p.locator('.form-items > li [data-field="title"]').evaluateAll((all) => all.map((field) => field.value));
const history = () => p.click('.doc-bar__actions [data-action="versionHistory"]');
const pick = (name) => p.locator('.doc-versions__item', { hasText: name }).first().click();
const field = (id) => p.locator(`.form-items [data-item="${id}"] [data-field="title"]`);

await step('naming a version', async () => {
  await go(p, DRAFT);
  await history();
  await p.waitForSelector('.doc-versions__item');
  ok(await p.locator('.doc-versions__item').count() === 1 && await p.getAttribute('[data-action="versionHistory"]', 'aria-pressed') === 'true', 'only this form\'s are listed');
  await field('name').fill('Your full name');
  await p.click('[data-version-save]');
  await p.fill('.app-dialog input', 'Before the meeting');
  await p.click('.app-dialog button[type="submit"]');
  await until(async () => versions(DRAFT).length === 2, 'it is saved');
  const made = versions(DRAFT).find(({ value }) => value.name === 'Before the meeting')?.value;
  ok(made?.kind === 'manual' && made.content.items[0].title === 'Your full name' && stored(DRAFT).items[0].title === 'Your full name', 'with what was just typed, and so is the form', made);
  ok(await p.locator('.doc-versions__item').first().innerText().then((text) => text.includes('Before the meeting')), 'and it is in the list');
});

await step('looking at one, and going back', async () => {
  await pick('First idea');
  await p.waitForSelector('[data-version-viewer]:not([hidden])');
  const seen = await p.innerText('[data-version-viewer-body]');
  ok(seen.includes('What are you called?') && seen.includes('First club') && seen.includes('Bye'), 'it shows the questions and the ending', seen);
  await shot(p, 'form-versions');
  await p.click('[data-version-viewer-close]');
  ok((await titles()).join() === 'Your full name' && stored(DRAFT).title === 'Club', 'looking changes nothing');
});

await step('restoring one that was never sent', async () => {
  await pick('First idea');
  await p.click('[data-version-restore]');
  await until(async () => (await titles()).join() === 'What are you called?', 'the questions are back');
  await until(async () => stored(DRAFT).title === 'First club' && stored(DRAFT).settings.confirmation === 'Bye', 'and saved');
  const before = versions(DRAFT).find(({ value }) => value.kind === 'restore')?.value;
  ok(before?.content.items[0].title === 'Your full name', 'what was there is a version of its own', before);
  ok(!stored(DRAFT).published && !('held' in stored(DRAFT)) && !db.questions.has(DRAFT), 'and it still is not sent');
  await pick('Before restoring');
  await p.click('[data-version-restore]');
  await until(async () => (await titles()).join() === 'Your full name', 'that can be undone from the list');
  await p.click('[data-version-close]');
  ok(!await p.locator('[data-form-versions]').isVisible() && await p.getAttribute('[data-action="versionHistory"]', 'aria-pressed') === 'false', 'the panel closes');
});

await step('nothing is restored that could not be got back', async () => {
  await go(p, DRAFT);
  await history();
  await p.waitForSelector('.doc-versions__item');
  await pick('First idea');
  db.fail.add(`com.atproto.space.putRecord ${V}`);
  await p.click('[data-version-restore]');
  await p.waitForTimeout(500);
  await p.click('[data-version-restore]');
  await until(async () => /Nothing was restored/.test(await p.textContent('[data-form-status]')), 'without permission to save versions it says so');
  ok((await titles()).join() === 'Your full name', 'and the form stays');
  db.fail.clear();
});

const items = [item('name', 'Your name'), item('notes', 'Anything we should know?')];
const answer = { $type: R, createdAt: old, updatedAt: old, answers: [{ question: 'name', value: 'Bob' }, { question: 'notes', value: SECRET }] };
await step('a live form', async () => {
  put(LIVE, { published: true, items, hiddenResponses: ['did:plc:someoneelse self'] });
  db.questions.set(LIVE, { $type: Q, updatedAt: old, title: 'Club', description: '', items, settings });
  db.space.set(key(BOB, R, 'self'), answer);
  version('3lversionverc', LIVE, [item('name', 'What are you called?')]);
  await go(p, LIVE);
  await history();
  await p.waitForSelector('.doc-versions__item');
  // Typed just before, so it goes out as always.
  await field('name').fill('Your full name');
  await pick('First idea');
  await p.click('[data-version-restore]');
  await until(async () => (await titles()).join() === 'What are you called?', 'the draft goes back');
  await until(async () => stored(LIVE).held === true && stored(LIVE).title === 'First club', 'and is saved, held back');
  ok(sent().title === 'Club' && sent().items.length === 2 && sent().items[0].title === 'Your full name', 'people answering have it as it was just before', sent());
  await until(async () => /Not live yet: .*1 question deleted/.test(await p.innerText('[data-form-update]')), 'it says what is not live');
  await p.click('[data-update-now]', { trial: true });
  ok(true, 'with a button the panel does not cover');
  await shot(p, 'form-versions-held');
  const before = versions(LIVE).find(({ value }) => value.kind === 'restore').value;
  ok(!JSON.stringify(versions(LIVE)).match(/someoneelse|knee|hiddenResponses|published/), 'no version has anything about who answered', before);
});

await step('later changes wait too, and its answers stay', async () => {
  await p.click('[data-version-close]');
  await field('name').fill('Called?');
  await until(async () => stored(LIVE).items[0].title === 'Called?', 'a change after it is saved');
  await go(p, LIVE);
  await until(async () => /Not live yet/.test(await p.innerText('[data-form-update]')), 'and after a reload it still waits');
  ok(sent().items[0].title === 'Your full name', 'none of it is live');
  await p.click('[data-form-tab="responses"]');
  await until(async () => (await p.innerText('[data-form-panel="responses"]')).includes(SECRET), 'answers to a question the draft lost are still in Responses');
  await p.click('[data-results-sheet] button');
  await until(async () => JSON.stringify(priv(ALICE, S)).includes(SECRET), 'and in a linked spreadsheet');
  ok(JSON.stringify(db.space.get(key(BOB, R, 'self'))) === JSON.stringify(answer) && stored(LIVE).hiddenResponses.length === 1, 'and nothing collected has changed');
});

await step('closing it does not wait', async () => {
  await p.click('.form-results__accepting');
  await until(async () => sent().settings.accepting === false && Boolean(sent().settings.closedAt), 'it is closed for people answering');
  ok(sent().items.length === 2 && sent().title === 'Club', 'with its questions as they were', sent());
  await until(async () => stored(LIVE).settings.accepting === false && stored(LIVE).held === true, 'and in the draft');
  await p.click('.form-results__accepting');
  await until(async () => sent().settings.accepting === true && stored(LIVE).settings.accepting === true, 'and open again');
});

await step('renaming it from the list changes only its title', async () => {
  await p.goto(`${origin}/app/forms`);
  await p.locator('[data-rename][aria-label="Rename First club"]').click();
  await p.fill('.app-dialog input', 'Beach club');
  await p.click('.app-dialog button[type="submit"]');
  await until(async () => sent().title === 'Beach club', 'people see the new title');
  ok(sent().items.length === 2 && sent().items[0].title === 'Your full name' && stored(LIVE).held === true, 'and the old questions', sent());
});

await step('putting it live', async () => {
  await go(p, LIVE);
  await p.click('[data-update-now]');
  await p.locator('.app-dialog button', { hasText: 'Update' }).click();
  await until(async () => sent().items.length === 1 && sent().items[0].title === 'Called?', 'people answering have it now');
  await until(async () => !('held' in stored(LIVE)) && !await p.locator('[data-form-update]').isVisible(), 'and nothing waits');
  await field('name').fill('Name');
  await until(async () => sent().items[0].title === 'Name', 'the next change goes out by itself again');
});

await step('one every minute', async () => {
  const other = await open(ALICE);
  await other.clock.install();
  await other.goto(`${origin}/app/forms/${DRAFT}`);
  await other.waitForSelector('.form-items > li');
  const autos = () => versions(DRAFT).filter(({ value }) => value.kind === 'auto');
  await other.clock.runFor(61000);
  await new Promise((r) => { setTimeout(r, 300); });
  ok(!autos().length, 'none while nothing changes');
  await other.locator('.form-items [data-field="title"]').first().fill('Changed by the minute');
  await other.clock.runFor(61000);
  await until(async () => autos().length === 1 && autos()[0].value.content.items[0].title === 'Changed by the minute', 'and one once something has');
  await other.clock.runFor(61000);
  await new Promise((r) => { setTimeout(r, 300); });
  ok(autos().length === 1, 'the same thing is not saved twice', autos().length);
  ok(!other.errors.length, 'no errors', other.errors);
  await other.context().close();
});

await step('on a phone, and in a template', async () => {
  const phone = await open(ALICE, { viewport: { width: 390, height: 800 } });
  await phone.goto(`${origin}/app/forms/${DRAFT}`);
  await phone.waitForSelector('.form-items > li');
  await phone.click('.doc-menubar__item >> nth=0');
  await phone.locator('.doc-menu__item', { hasText: 'Version history' }).click();
  await phone.locator('.doc-versions__item', { hasText: 'First idea' }).click();
  await phone.locator('[data-version-restore]').click({ trial: true });
  ok(!await phone.locator('[data-form-versions]').isVisible(), 'the version has the whole screen');
  await shot(phone, 'form-versions-phone');
  await phone.click('[data-version-viewer-close]');
  ok(await phone.locator('[data-form-versions]').isVisible(), 'and the list is there after it');
  await phone.context().close();
  db.space.set(key(ALICE, 'cc.coffeencode.drive.formTemplate', '3ltemplatetem'), { createdAt: old, updatedAt: old, title: 'T', form: { description: '', items, settings } });
  await p.goto(`${origin}/app/form-templates/3ltemplatetem/edit`);
  await p.waitForSelector('.form-items > li');
  ok(!await p.locator('[data-action="versionHistory"]').isVisible(), 'a template has none');
});

ok(!p.errors.length && !pub(ALICE, V).length, 'no errors, and nothing public', p.errors);
await finish();
