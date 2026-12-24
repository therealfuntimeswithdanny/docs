// What AT Forms has to get right before it is relied on: a second person
// answering, a form that closes or changes under them, answers kept until sent,
// saving that doesn't lose or overwrite work, and removed responses.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form', R = 'cc.coffeencode.drive.formResponse', Q = 'cc.coffeencode.drive.formQuestions', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa';
const items = [
  { id: 'name', type: 'short', title: 'Your name', required: true },
  { id: 'color', type: 'choice', title: 'Colour', options: ['Red', 'Blue'] },
];
const settings = { accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Shut', confirmation: 'Ta' };
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms'], updatedAt: now });
const form = (patch = {}) => ({ $type: D, createdAt: now, updatedAt: now, title: 'Club', published: true, items, settings, ...patch });
const questions = (patch = {}) => db.questions.set(FORM, { $type: Q, updatedAt: now, title: 'Club', items, settings, ...patch });
const reset = (patch = {}) => {
  for (const k of [...db.space.keys()]) if (k.includes(R)) db.space.delete(k);
  db.space.set(key(ALICE, D, FORM), form(patch));
  questions({ items: patch.items ?? items, settings: patch.settings ?? settings });
};
const mine = () => priv(BOB, R);
const answerPage = `${origin}/app/forms/${ALICE}/${FORM}`;
reset();

const bob = await open(BOB);
const send = () => bob.click('[data-fill-next]');
const visit = async () => { await bob.goto(answerPage); await bob.waitForSelector('[data-respond-main] .form-fill'); };
const says = (text) => bob.waitForSelector(`text=${text}`);

await step('someone else answers', async () => {
  await visit();
  await bob.fill('#q-name', 'Bob');
  await send();
  await says('Ta');
  ok(mine()[0]?.value.answers[0].value === 'Bob', 'their answer is saved to their own repo', JSON.stringify(mine()));
  const report = await bob.getAttribute('[data-report]', 'href');
  ok(report.includes('3n5gm65hedsee') && decodeURIComponent(report).endsWith(`form=${ALICE}/${FORM}`), 'Report says which form', report);
});

await step('unsent answers come back', async () => {
  reset();
  await visit();
  await bob.fill('#q-name', 'Half typed');
  await bob.check('.form-option input >> nth=1');
  await bob.waitForTimeout(600);
  bob.once('dialog', (d) => d.accept());
  await visit();
  ok(await bob.inputValue('#q-name') === 'Half typed' && await bob.isChecked('.form-option input >> nth=1'), 'after a reload');
  await bob.click('text=Discard them');
  ok(await bob.inputValue('#q-name') === '', 'and can be discarded');
  await bob.fill('#q-name', 'Again');
  await send();
  await says('Ta');
  ok(!await bob.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('docs:form-draft'))), 'sending forgets them');
});

await step('the form closes while it is open', async () => {
  reset();
  await visit();
  await bob.fill('#q-name', 'Too late');
  questions({ settings: { ...settings, accepting: false } });
  await send();
  await says('It closed before your answers were sent.');
  ok(!mine().length, 'nothing is sent');
  reset({ settings: { ...settings, closesAt: '2020-01-01T00:00:00.000Z' } });
  await bob.goto(answerPage);
  await says('Shut');
  ok(await bob.locator('[data-fill-next]').count() === 0, 'a form past its closing time takes no answers');
});

await step('the form changes while it is open', async () => {
  reset();
  await visit();
  await bob.fill('#q-name', 'Bob');
  questions({ items: [...items, { id: 'why', type: 'short', title: 'Why?', required: true }] });
  await send();
  await says('The form changed while you were answering.');
  ok(await bob.inputValue('#q-name') === 'Bob' && !mine().length, 'the new question is shown, with what was typed');
});

await step('editing after an option was removed', async () => {
  reset();
  await visit();
  await bob.fill('#q-name', 'Bob');
  await bob.check('.form-option input >> nth=0');
  await send();
  await says('Ta');
  questions({ items: [items[0], { ...items[1], options: ['Blue'] }] });
  await visit().catch(() => {});
  await bob.click('text=Edit your response');
  await send();
  await says('Ta');
  ok(!mine()[0].value.answers.some((a) => a.question === 'color'), 'is not stuck on the answer that no longer exists');
});

await step('answering more than once', async () => {
  reset({ settings: { ...settings, limitOne: false } });
  for (const name of ['First', 'Second']) {
    await visit();
    await bob.fill('#q-name', name);
    await send();
    await says('Ta');
  }
  await visit();
  await bob.click('text=See your earlier answers');
  ok(await bob.locator('.form-earlier li').count() === 2, 'earlier answers are listed');
  await bob.locator('.form-earlier li').first().locator('text=Delete').click();
  await bob.click('.app-dialog button:has-text("Delete")');
  await bob.waitForTimeout(500);
  ok(mine().length === 1, 'and can be deleted');
});

const alice = await open(ALICE);
const status = () => alice.textContent('[data-form-status]');
const stored = () => db.space.get(key(ALICE, D, FORM));
const edit = async () => { await alice.goto(`${origin}/app/forms/${FORM}`); await alice.waitForSelector('.form-item'); };

await step('saving is retried', async () => {
  reset();
  await edit();
  db.fail.add(`com.atproto.space.putRecord ${D}`);
  await alice.fill('[data-form-title]', 'Renamed');
  await alice.waitForTimeout(1500);
  ok((await status()).startsWith('Not saved'), 'a failed save says so', await status());
  db.fail.clear();
  await alice.waitForTimeout(6000);
  ok(stored().title === 'Renamed' && db.questions.get(FORM).title === 'Renamed', 'and saves once it can', await status());
});

await step('changes that never reached the PDS', async () => {
  reset();
  await edit();
  db.fail.add(`com.atproto.space.putRecord ${D}`);
  await alice.fill('[data-form-title]', 'Kept');
  await alice.waitForTimeout(1500);
  db.fail.clear();
  alice.once('dialog', (d) => d.accept());
  await edit();
  await alice.waitForTimeout(1000);
  ok(stored().title === 'Kept' && db.questions.get(FORM).title === 'Kept', 'are saved when the form is opened again', await status());
});

await step('changed somewhere else', async () => {
  reset();
  await edit();
  db.space.set(key(ALICE, D, FORM), form({ title: 'Theirs', updatedAt: '2026-12-21T10:00:00.000Z' }));
  await alice.fill('[data-form-title]', 'Mine');
  await alice.waitForSelector('[data-form-conflict]:not([hidden])');
  ok(stored().title === 'Theirs', 'is not written over');
  await alice.click('[data-conflict-keep]');
  await alice.waitForTimeout(800);
  ok(stored().title === 'Mine', 'unless asked to');
  db.space.set(key(ALICE, D, FORM), { ...stored(), sheet: { rkey: '3lsheet', tab: 't', columns: [], rows: [] } });
  await alice.fill('[data-form-title]', 'Mine too');
  await alice.waitForTimeout(1500);
  ok(stored().title === 'Mine too' && stored().sheet?.rkey === '3lsheet', 'a sheet linked elsewhere is kept, with no warning', JSON.stringify(stored()));
});

await step('reloading instead of choosing', async () => {
  reset();
  await edit();
  db.space.set(key(ALICE, D, FORM), form({ title: 'Theirs', updatedAt: '2026-12-21T10:00:00.000Z' }));
  await alice.fill('[data-form-title]', 'Mine');
  await alice.waitForSelector('[data-form-conflict]:not([hidden])');
  alice.once('dialog', (d) => d.accept());
  await edit();
  await alice.fill('[data-form-heading]', 'Mine, still');
  await alice.waitForTimeout(1500);
  alice.once('dialog', (d) => d.accept());
  await edit();
  await alice.waitForSelector('[data-form-conflict]:not([hidden])');
  ok(stored().title === 'Theirs' && await alice.inputValue('[data-form-title]') === 'Mine, still', 'still asks, and keeps both', stored().title);
  await alice.click('[data-conflict-load]');
  await alice.waitForFunction(() => document.querySelector('[data-form-title]')?.value === 'Theirs');
  ok(stored().title === 'Theirs', 'and can load the other version');
});

await step('a limit turned on while the page was open', async () => {
  reset({ settings: { ...settings, limitOne: false } });
  await visit();
  await bob.fill('#q-name', 'One');
  await send();
  await says('Ta');
  await visit();
  await bob.fill('#q-name', 'Two');
  questions({ settings });
  await send();
  await says('responded');
  ok(mine().length === 1, 'is applied when they send', JSON.stringify(mine()));
});

await step('a closing time, and restoring a response', async () => {
  reset();
  db.space.set(key(BOB, R, 'self'), { $type: R, createdAt: now, updatedAt: now, answers: [{ question: 'name', value: 'Bob' }] });
  await edit();
  await alice.click('[data-form-tab="settings"]');
  await alice.fill('[data-closes-at]', '2030-01-02T03:04');
  await alice.locator('[data-closes-at]').dispatchEvent('change');
  await alice.waitForTimeout(1500);
  ok(Boolean(db.questions.get(FORM).settings.closesAt?.startsWith('2030-01-0')), 'the closing time reaches the people answering');
  await alice.click('[data-form-tab="responses"]');
  await alice.click('[data-view="individual"]');
  await alice.click('[data-hide]');
  await alice.click('.app-dialog button:has-text("Remove")');
  await alice.click('.form-removed summary');
  await alice.click('.form-removed button:has-text("Restore")');
  await alice.waitForTimeout(1500);
  ok((await alice.textContent('[data-results-count]')).startsWith('1 ') && !stored().hiddenResponses, 'the response is back');
});

ok(!bob.errors.length && !alice.errors.length, 'no errors on either page', [...bob.errors, ...alice.errors].join('\n'));
await finish();
