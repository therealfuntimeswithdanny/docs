// A quiz that hides its scores until it closes: what the person answering sees,
// and what its owner sees when a response is changed afterwards.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form', Q = 'cc.coffeencode.drive.formQuestions', R = 'cc.coffeencode.drive.formResponse', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'formLogic', 'hiddenScores'], updatedAt: now });
const form = {
  $type: D, createdAt: now, updatedAt: now, title: 'Quiz', published: true,
  items: [
    { id: 'planet', type: 'choice', title: 'Nearest planet?', required: true, options: ['Venus', 'Mercury'], optionIds: ['v', 'm'] },
    { id: 'so-far', type: 'score', title: 'So far', score: 'pts' },
    { id: 'work', type: 'file', title: 'Your working', files: { types: ['image'], max: 1 } },
  ],
  settings: {
    accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Shut', confirmation: 'Handed in.',
    scores: [{ id: 'pts', name: 'Points', outOf: true, parts: [{ question: 'planet', points: { m: '1' } }] }],
    endings: [{ id: '@default', scores: ['pts'] }, { id: 'full', heading: 'Full marks!', scores: ['pts'] }],
    logic: { after: [], rules: [{ id: 'full', match: 'all', when: [{ score: 'pts', op: 'eq', value: '1' }], then: 'ending', ending: 'full' }] },
  },
};
db.space.set(key(ALICE, D, FORM), form);
db.questions.set(FORM, { $type: Q, title: form.title, items: form.items, settings: form.settings });
const stored = () => db.space.get(key(ALICE, D, FORM));
const address = `${origin}/app/forms/${ALICE}/${FORM}`;
const text = async (page) => (await page.innerText('body')).replace(/\s+/g, ' ');

const owner = await open(ALICE);
await step('turning it on', async () => {
  await owner.goto(`${origin}/app/forms/${FORM}`);
  await owner.waitForSelector('.form-item');
  await owner.click('[data-form-tab="settings"]');
  await owner.check('[data-setting="hideScores"]');
  ok(await owner.locator('[data-log-privacy]').isVisible(), 'says a copy is kept');
  await shot(owner, 'h1-settings');
  await owner.waitForTimeout(2500);
  ok(stored().settings.hideScores === true && db.questions.get(FORM).settings.hideScores === true, 'saved and published');
});

const student = await open(BOB);
await step('answering shows nothing about the score', async () => {
  await student.goto(address);
  await student.waitForSelector('[data-fill-form]');
  ok(/keeps a copy/.test(await text(student)), 'told about the copy first');
  await student.check('.form-option:has-text("Mercury") input');
  await student.setInputFiles('[data-item="work"] input[type="file"]', { name: 'sum.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') });
  ok(await student.locator('.form-card--score').isHidden(), 'no running score');
  await student.click('[data-fill-next]');
  await student.waitForSelector('text=Handed in.');
  ok(!/Full marks|1 out of 1|Points/.test(await text(student)), 'no score and no ending about one', await text(student));
  await shot(student, 'h2-sent');
  ok(db.sent.length === 1 && db.sent[0].respondent === BOB, 'logged');
  await student.reload();
  await student.waitForSelector('text=already responded');
  ok(!/Full marks|1 out of 1/.test(await text(student)), 'nor on coming back');
});

const responses = async () => {
  await owner.goto(`${origin}/app/forms/${FORM}?tab=responses`);
  await owner.waitForSelector('[data-results-score]');
  await owner.click('button:has-text("Individual")');
  await owner.waitForSelector('[data-results-check]');
  return text(owner);
};
await step('the owner sees the score', async () => {
  const shown = await responses();
  ok(/Matches what was sent/.test(shown) && /sum\.png/.test(shown) && /1 out of 1/.test(shown), 'checked and scored, with its file', shown);
});

await step('closing releases it', async () => {
  await owner.click('[data-form-tab="settings"]');
  await owner.uncheck('[data-setting="accepting"]');
  await owner.waitForTimeout(2500);
  ok(Boolean(stored().settings.closedAt), 'the time it closed is kept');
  await student.reload();
  await student.waitForSelector('text=Full marks!');
  ok(/1 out of 1/.test(await text(student)), 'the student sees it now', await text(student));
  await shot(student, 'h3-closed');
});

await step('changing a response afterwards shows', async () => {
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const [{ rkey, value }] = priv(BOB, R);
  db.space.set(key(BOB, R, rkey), { ...value, answers: [{ question: 'planet', value: 'Venus' }] });
  const shown = await responses();
  ok(/match the last copy received before closing/.test(shown) && /Mercury/.test(shown) && !/Venus/.test(shown), 'what was sent is shown', shown);
  await shot(owner, 'h4-changed');
  db.space.delete(key(BOB, R, rkey));
  ok(/Deleted by the respondent/.test(await responses()), 'and a deleted one stays');
});

await step('turned on while someone is answering', async () => {
  db.sent.length = 0;
  db.space.delete(key(BOB, R, 'self'));
  const off = { ...stored().settings, accepting: true, closedAt: undefined, hideScores: false };
  db.questions.set(FORM, { ...db.questions.get(FORM), settings: off });
  await student.goto(address);
  await student.waitForSelector('[data-fill-form]');
  await student.check('.form-option:has-text("Venus") input');
  db.questions.set(FORM, { ...db.questions.get(FORM), settings: { ...off, hideScores: true } });
  await student.click('[data-fill-next]');
  await student.waitForSelector('text=The form changed');
  ok(!priv(BOB, R).length && !db.sent.length && /keeps a copy/.test(await text(student)), 'they are told before anything is sent or copied');
  await student.click('[data-fill-next]');
  await student.waitForSelector('text=Handed in.');
  ok(db.sent.length === 1, 'then it is sent and copied');
  db.sent.length = 0;
  await student.reload();
  await student.waitForSelector('text=already responded');
  ok(!db.sent.length, 'and a visit alone copies nothing');
  db.space.delete(key(BOB, R, 'self'));
});

await step('a log that fails doesn’t lose the response', async () => {
  db.sent.length = 0;
  db.questions.set(FORM, { ...db.questions.get(FORM), settings: { ...stored().settings, accepting: true, closedAt: undefined } });
  db.fail.add('log');
  await student.goto(address);
  await student.waitForSelector('[data-fill-form]');
  await student.check('.form-option:has-text("Venus") input');
  await student.click('[data-fill-next]');
  await student.waitForSelector('text=copy couldn’t be saved, text=couldn\'t be saved').catch(() => {});
  ok(priv(BOB, R).length === 1 && /couldn't be saved/.test(await text(student)), 'sent, and says the copy is missing', await text(student));
  db.fail.delete('log');
  await student.reload();
  await student.waitForSelector('text=already responded');
  ok(db.sent.length === 1, 'logged on the next visit');
});

ok(!owner.errors.length && !student.errors.length, 'no errors', [...owner.errors, ...student.errors].join());
await finish();
