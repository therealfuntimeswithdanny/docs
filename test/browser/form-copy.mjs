// The emailed copy of a response: the owner's switch, the box beside Submit,
// and what is sent.

// It ships switched off, so the pages are built with it on.
process.env.FEATURE_STAGES = JSON.stringify({ responseCopy: 'beta' });
const { ALICE, BOB, db, finish, key, ok, open, origin, shot, step } = await import('./harness.mjs');
const D = 'cc.coffeencode.drive.form', Q = 'cc.coffeencode.drive.formQuestions', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa';
db.mail = true;
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'responseCopy'], updatedAt: now });
const form = {
  $type: D, createdAt: now, updatedAt: now, title: 'Picnic', published: true,
  items: [{ id: 'food', type: 'short', title: 'What will you bring?', required: true }],
  settings: { accepting: true, limitOne: false, allowEdit: true, closedMessage: 'Shut', confirmation: 'See you there.' },
};
db.space.set(key(ALICE, D, FORM), form);
db.questions.set(FORM, { $type: Q, title: form.title, items: form.items, settings: form.settings });
const stored = () => db.space.get(key(ALICE, D, FORM));
const address = `${origin}/app/forms/${ALICE}/${FORM}`;
const answer = async (page, tick) => {
  await page.goto(address);
  await page.waitForSelector('[data-fill-form]');
  await page.fill('[data-item="food"] input', 'Plums');
  if (tick) await page.check('[data-fill-copy] input');
  await page.click('[data-fill-next]');
  await page.waitForSelector('text=See you there.');
};

const owner = await open(ALICE);
await step('opening the form switches it on', async () => {
  await owner.goto(`${origin}/app/forms/${FORM}`);
  await owner.waitForSelector('.form-item');
  await owner.click('[data-form-tab="settings"]');
  ok(await owner.locator('[data-setting="emailCopy"]').isChecked(), 'on by default');
  await owner.waitForTimeout(2500);
  ok(stored().settings.emailCopy === true && db.questions.get(FORM).settings.emailCopy === true, 'saved and published');
});

const student = await open(BOB);
await step('without the permission, it offers to sign in again', async () => {
  await student.goto(address);
  await student.waitForSelector('[data-fill-form]');
  ok(await student.locator('text=Sign in again to email yourself a copy').isVisible(), 'the button');
  ok(await student.locator('[data-fill-copy] input').count() === 0, 'no box');
});

db.email = 'bob@example.com';
await step('nothing is sent unless it is ticked', async () => {
  await student.goto(address);
  await student.waitForSelector('[data-fill-copy] input');
  ok(!await student.locator('[data-fill-copy] input').isChecked(), 'unticked');
  await shot(student, 'c1-box');
  await answer(student, false);
  ok(db.mails.length === 0, 'no email');
});

await step('ticked, the copy is sent', async () => {
  await answer(student, true);
  await student.waitForSelector('text=was emailed to bob@example.com');
  const [mail] = db.mails;
  ok(db.mails.length === 1 && mail.to === 'bob@example.com' && mail.title === 'Picnic' && mail.message === 'See you there.' && mail.answers[0].answer === 'Plums', 'with the answers', JSON.stringify(db.mails));
  await shot(student, 'c2-sent');
});

await step('a copy that fails leaves the response sent', async () => {
  db.fail.add('mail');
  await answer(student, true);
  await student.waitForSelector('text=no copy was emailed');
  db.fail.delete('mail');
});

await step('switched off, there is no box', async () => {
  await owner.uncheck('[data-setting="emailCopy"]');
  await owner.waitForTimeout(2500);
  ok(stored().settings.emailCopy === false, 'kept off');
  await student.goto(address);
  await student.waitForSelector('[data-fill-form]');
  ok(await student.locator('[data-fill-copy]').count() === 0, 'gone');
});
ok(!student.errors.length && !owner.errors.length, 'no page errors', [...student.errors, ...owner.errors].join(' '));
await finish();
