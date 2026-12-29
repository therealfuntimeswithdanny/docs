// Answering a form without signing in: its owner allows it, someone answers,
// and the owner sees who did and who didn't sign in.

import { ALICE, BOB, db, external, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form', Q = 'cc.coffeencode.drive.formQuestions', R = 'cc.coffeencode.drive.formResponse', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa';
// The account the server saves such answers on.
const DESK = `did:plc:${'d'.repeat(24)}`;
db.guests = DESK;
db.mail = true;
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'responseCopy'], updatedAt: now });
const form = {
  $type: D, createdAt: now, updatedAt: now, title: 'Picnic', published: true,
  items: [
    { id: 'name', type: 'short', title: 'Your name?', required: true },
    { id: 'food', type: 'choice', title: 'Cake or pie?', options: ['Cake', 'Pie'], optionIds: ['c', 'p'] },
    { id: 'photo', type: 'file', title: 'A photo', files: { types: ['image'], max: 1 } },
  ],
  settings: { accepting: true, limitOne: true, allowEdit: true, emailCopy: true, closedMessage: '', confirmation: 'See you there.' },
};
db.space.set(key(ALICE, D, FORM), form);
db.questions.set(FORM, { $type: Q, title: form.title, items: form.items, settings: form.settings });
const live = () => db.questions.get(FORM);
const address = `${origin}/app/forms/${ALICE}/${FORM}`;
const text = async (page) => (await page.innerText('body')).replace(/\s+/g, ' ');
const until = async (what, page) => { for (let i = 0; i < 60 && !what(); i += 1) await page.waitForTimeout(100); return what(); };

const guest = await open('');
await step('a form asks people to sign in until its owner says otherwise', async () => {
  await guest.goto(address);
  await guest.waitForSelector('text=Sign in to answer this form');
  ok(!/Cake or pie/.test(await text(guest)), 'its questions aren\'t shown');
});

const owner = await open(ALICE);
const box = owner.locator('[data-require-sign-in]');
await step('the owner turns it off', async () => {
  await owner.goto(`${origin}/app/forms/${FORM}`);
  await owner.waitForSelector('.form-item');
  await owner.click('[data-form-tab="settings"]');
  await owner.waitForSelector('[data-sign-in-row]:not([hidden])');
  ok(await box.isChecked(), 'it starts on');
  await box.click();
  await owner.waitForSelector('.app-dialog');
  ok(/Delete “A photo” or change its type first/.test(await owner.innerText('.app-dialog')), 'a file question has to go first');
  await shot(owner, 'a1-file');
  await owner.click('.app-dialog button');
  await owner.waitForSelector('.app-dialog', { state: 'detached' });
  ok(await box.isChecked(), 'still on');

  await owner.click('[data-form-tab="questions"]');
  await owner.click('[data-item="photo"]');
  await owner.selectOption('[data-item="photo"] [data-field="type"]', 'paragraph');
  await owner.click('[data-form-tab="settings"]');
  await box.click();
  const dialog = await owner.innerText('.app-dialog');
  ok(/Limit to 1 response/.test(dialog) && /Allow response editing/.test(dialog) && /Offer an email copy/.test(dialog), 'says what goes with it', dialog);
  await shot(owner, 'a2-confirm');
  await owner.click('.app-dialog button:has-text("Cancel")');
  await owner.waitForSelector('.app-dialog', { state: 'detached' });
  ok(await box.isChecked() && await owner.isChecked('[data-setting="limitOne"]'), 'cancelling changes nothing');
  await box.click();
  await owner.click('.app-dialog button:has-text("Turn them off")');
  await owner.waitForSelector('.app-dialog', { state: 'detached' });
  ok(!await box.isChecked(), 'off');
  for (const name of ['limitOne', 'allowEdit', 'emailCopy']) ok(!await owner.isChecked(`[data-setting="${name}"]`), `${name} went with it`);
  ok(/Everyone else shows as Anonymous/.test(await owner.innerText('[data-block="about"]')), 'the page says who sees what');
  await shot(owner, 'a3-off');
  ok(await until(() => live().settings.requireSignIn === false && live().settings.limitOne === false, owner), 'published', JSON.stringify(live().settings));
});

await step('something that needs an account turns it on again', async () => {
  await owner.click('[data-setting="limitOne"]');
  ok(await box.isChecked(), 'on with one response each');
  ok(/is on again/.test(await text(owner)), 'and says so');
  await box.click();
  await owner.click('.app-dialog button:has-text("Turn it off")');
  await owner.click('[data-form-tab="questions"]');
  await owner.click('[data-item="photo"]');
  await owner.selectOption('[data-item="photo"] [data-field="type"]', 'file');
  await owner.click('[data-form-tab="settings"]');
  ok(await box.isChecked(), 'on with a file question');
  await owner.click('[data-form-tab="questions"]');
  await owner.click('[data-item="photo"]');
  await owner.selectOption('[data-item="photo"] [data-field="type"]', 'paragraph');
  await owner.click('[data-form-tab="settings"]');
  await box.click();
  ok(await until(() => live().settings.requireSignIn === false && live().items[2].type === 'paragraph', owner), 'and off without one');
  await owner.reload();
  await owner.waitForSelector('.form-item');
  ok(!await owner.isChecked('[data-setting="emailCopy"]'), 'opening the form doesn\'t offer copies by itself');
  ok(live().settings.requireSignIn === false, 'and leaves it off');
});

await step('anyone with the link can answer', async () => {
  external.length = 0;
  await guest.goto(address);
  await guest.waitForSelector('[data-guest-banner]');
  ok(/answering without signing in/.test(await text(guest)), 'says how they\'re answering');
  ok(!external.some((url) => url.includes('challenges.cloudflare')), 'nothing asked of Cloudflare just for looking');
  await shot(guest, 'a4-guest');
  await guest.click('[data-fill-next]');
  ok(db.posts.length === 0, 'a required question is still required');
  db.fail.add('turnstile');
  await guest.fill('[data-item="name"] input', 'Sam');
  await guest.check('.form-option:has-text("Pie") input');
  await guest.click('[data-fill-next]');
  await guest.waitForSelector('text=couldn\'t check that you\'re a person');
  ok(db.posts.length === 0, 'nothing sent without the check');
  db.fail.delete('turnstile');
  db.fail.add('guest-limit');
  await guest.click('[data-fill-next]');
  await guest.waitForSelector('text=Too many answers');
  db.fail.delete('guest-limit');
  // Saved, but the reply was lost.
  db.fail.add('guest-reply');
  await guest.click('[data-fill-next]');
  await guest.waitForSelector('text=couldn\'t be sent');
  await guest.click('[data-fill-next]');
  await guest.waitForSelector('text=See you there.');
  const saved = priv(DESK, R);
  ok(saved.length === 1, 'sending again doesn\'t save it twice', String(saved.length));
  ok(saved[0].value.answers.length === 2 && JSON.stringify(saved[0].value).includes('Sam'), 'with what they wrote');
  const done = await text(guest);
  ok(!/Edit your response|Delete my response/.test(done) && /can't be changed or deleted from here/.test(done), 'and says it can\'t be changed');
  await shot(guest, 'a5-sent');
  await guest.click('button:has-text("Submit another response")');
  ok(await guest.inputValue('[data-item="name"] input') === '', 'the next one starts empty');
  ok(await guest.evaluate(() => Object.keys(localStorage).every((name) => !name.includes('form-draft'))), 'nothing they typed stays in the browser');
});

await step('changed while they were answering', async () => {
  await guest.fill('[data-item="name"] input', 'Ash');
  const before = live();
  db.questions.set(FORM, { ...before, items: [...before.items, { id: 'extra', type: 'short', title: 'Anything else?' }] });
  await guest.click('[data-fill-next]');
  await guest.waitForSelector('text=The form changed while you were answering');
  ok(await guest.inputValue('[data-item="name"] input') === 'Ash', 'their answers are kept');
  db.questions.set(FORM, { ...before, settings: { ...before.settings, requireSignIn: undefined } });
  await guest.click('[data-fill-next]');
  await guest.waitForSelector('[data-signin-error]:has-text("now asks people to sign in")');
  ok(priv(DESK, R).length === 1, 'nothing sent');
  db.questions.set(FORM, before);
});

await step('signing in instead keeps what they typed', async () => {
  await guest.goto(address);
  await guest.waitForSelector('[data-guest-banner]');
  await guest.fill('[data-item="name"] input', 'Bo');
  await guest.click('[data-guest-sign-in]');
  await guest.waitForSelector('text=Sign in to save your answers');
  await shot(guest, 'a6-sign-in');
  await guest.click('[data-guest-back]');
  ok(await guest.inputValue('[data-item="name"] input') === 'Bo', 'back to the form as it was');
  await guest.click('[data-guest-sign-in]');
  await guest.fill('#signin-handle', 'bob.test');
  await guest.click('[data-signin] button[type="submit"]');
  await guest.waitForSelector('[data-switch]');
  ok(await guest.inputValue('[data-item="name"] input') === 'Bo', 'signed in with it still there');
  await guest.click('[data-fill-next]');
  await guest.waitForSelector('text=See you there.');
  ok(priv(BOB, R).length === 1 && priv(DESK, R).length === 1, 'saved to their own account');
});

await step('the owner sees who signed in', async () => {
  await owner.goto(`${origin}/app/forms/${FORM}?tab=responses`);
  await owner.click('[data-form-tab="responses"]');
  await owner.click('[data-view="individual"]');
  await owner.waitForSelector('.form-person');
  const seen = {};
  for (const next of [false, true]) {
    if (next) await owner.click('[data-next]');
    const name = await owner.innerText('.form-person strong');
    seen[name] = await owner.locator('[data-hide-account]').isVisible();
    if (name === 'Anonymous') {
      await shot(owner, 'a7-anonymous');
      await owner.click('[data-hide]');
      ok(/sent without signing in/.test(await owner.innerText('.app-dialog')), 'removing says where it is');
      await owner.click('.app-dialog button:has-text("Cancel")');
    }
  }
  ok(seen.Anonymous === false, 'Anonymous, and can\'t be removed as one account', JSON.stringify(seen));
  ok(Object.entries(seen).some(([name, all]) => name !== 'Anonymous' && all), 'the other by name', JSON.stringify(seen));
  ok(!(await text(owner)).includes(DESK), 'the server\'s account is never named');
});

await step('deleting the form deletes them', async () => {
  db.fail.add('guests');
  await owner.goto(`${origin}/app/forms`);
  await owner.waitForSelector('text=Picnic');
  const remove = async () => {
    await owner.locator('.doc-list__item:has-text("Picnic") [data-delete], [data-delete][aria-label*="Picnic"]').first().click();
    await owner.locator('.app-dialog button:has-text("Delete")').click();
  };
  await remove();
  await owner.waitForTimeout(800);
  ok(db.space.has(key(ALICE, D, FORM)), 'not while they can\'t be');
  db.fail.delete('guests');
  await owner.reload();
  await owner.waitForSelector('text=Picnic');
  await remove();
  ok(await until(() => !db.space.has(key(ALICE, D, FORM)), owner), 'then the form goes');
  ok(db.erased === FORM && priv(DESK, R).length === 0, 'and what was sent without signing in');
});

await finish();
