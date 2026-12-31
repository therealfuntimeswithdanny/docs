// Forms as everyone gets them, with nothing turned on in Settings, and what can
// go wrong while someone answers: a choice reworded, copies switched off, a
// lost connection, answers that are too long, an older sign-in.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form', Q = 'cc.coffeencode.drive.formQuestions', R = 'cc.coffeencode.drive.formResponse', DOC = 'cc.coffeencode.docs.document';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa';
const items = [
  { id: 'planet', type: 'choice', title: 'Nearest planet?', required: true, options: ['Venus', 'Mercry'], optionIds: ['v', 'm'] },
  { id: 'why', type: 'paragraph', title: 'Why?' },
];
const settings = {
  accepting: true, limitOne: false, allowEdit: true, closedMessage: 'Shut', confirmation: 'Handed in.', hideScores: true, emailCopy: true,
  scores: [{ id: 'pts', name: 'Points', outOf: true, parts: [{ question: 'planet', points: { m: '1' } }] }],
  endings: [{ id: '@default', scores: ['pts'] }, { id: 'full', heading: 'Full marks!', scores: ['pts'] }],
  logic: { after: [], rules: [{ id: 'full', match: 'all', when: [{ score: 'pts', op: 'eq', value: '1' }], then: 'ending', ending: 'full' }] },
};
const questions = (more = {}, list = items) => db.questions.set(FORM, { $type: Q, updatedAt: new Date().toISOString(), title: 'Quiz', items: list, settings: { ...settings, ...more } });
const reset = (more) => {
  for (const k of [...db.space.keys()]) if (k.includes(R)) db.space.delete(k);
  db.space.set(key(ALICE, D, FORM), { $type: D, createdAt: now, updatedAt: now, title: 'Quiz', published: true, items, settings: { ...settings, ...more } });
  questions(more);
  db.mails.length = db.sent.length = 0;
};
db.mail = true;
db.email = 'bob@example.com';
const mine = () => priv(BOB, R);
const text = async (page) => (await page.innerText('body')).replace(/\s+/g, ' ');
const alice = await open(ALICE), bob = await open(BOB);
const visit = async () => { await bob.goto(`${origin}/app/forms/${ALICE}/${FORM}`); await bob.waitForSelector('[data-fill-form]'); };
const send = () => bob.click('[data-fill-next]');

await step('someone who has never opened Settings', async () => {
  await alice.goto(`${origin}/app/forms`);
  // The button is in the page before the script that listens to it.
  await alice.waitForLoadState('networkidle');
  await alice.click('[data-home-new]');
  await alice.waitForURL((u) => /\/app\/forms\/[^/]+$/.test(u.pathname));
  await alice.waitForSelector('[data-form-logic]');
  ok(!/\b(beta|alpha)\b/i.test(await alice.innerText('.doc-bar')), 'gets a form with logic, and nothing says beta', await alice.innerText('.doc-bar'));
  await alice.click('[data-form-tab="settings"]');
  ok(await alice.locator('[data-email-copy]').isVisible() && !await alice.isChecked('[data-setting="emailCopy"]'), 'email copies can be offered, and aren’t until asked for');
  ok(await alice.locator('[data-hide-scores]').isHidden(), 'there are no scores to hide yet');
  await alice.goto(`${origin}/app/settings`);
  await alice.waitForSelector('[data-settings-stage="alpha"]:not([hidden])');
  ok(await alice.locator('[data-feature="forms"], [data-feature="formLogic"], [data-feature="hiddenScores"], [data-feature="responseCopy"]').count() === 0, 'nor is there anything to turn on');
  const beta = alice.locator('[data-settings-stage="beta"]');
  ok(await beta.isHidden() || await beta.locator('[data-feature]').count() > 0, 'and no empty Beta section');
});

await step('a sign-in from before Forms', async () => {
  db.space.set(key(ALICE, DOC, '3ldoc'), { $type: DOC, createdAt: now, updatedAt: now, title: 'My letter', document: { title: 'My letter', pages: [{ blocks: [] }] } });
  db.fail.add(`com.atproto.space.listRecords ${D}`);
  await alice.goto(`${origin}/app`);
  await alice.waitForSelector('.doc-list__item');
  ok(!/couldn.t load/.test(await text(alice)), 'their other files list as ever, with no error', await text(alice));
  await alice.goto(`${origin}/app/forms`);
  await alice.getByText('Forms couldn\'t load').first().waitFor();
  ok(/sign in again/i.test(await text(alice)), 'and the Forms tab says what to do');
  db.fail.clear();
});

await step('hidden scores, a copy and logic together', async () => {
  reset();
  await visit();
  await bob.check('.form-option:has-text("Mercry") input');
  await bob.fill('#q-why', 'It is closest');
  await bob.check('[data-fill-copy] input');
  await send();
  await bob.getByText('was emailed to bob@example.com').waitFor();
  ok(!/Full marks|out of 1|Points/.test(await text(bob)), 'they see no score');
  const [mail] = db.mails;
  ok(mail.heading === 'Thanks!' && !mail.scores.length && !/Full marks|Points/.test(JSON.stringify(mail)), 'nor does the email say it', mail);
  ok(mine()[0].value.answers[0].optionIds?.join() === 'm' && db.sent.length === 1, 'the choice’s id is kept, and logged');
  const fixed = [{ ...items[0], options: ['Venus', 'Mercury'] }, items[1]];
  db.space.set(key(ALICE, D, FORM), { ...db.space.get(key(ALICE, D, FORM)), items: fixed });
  questions({}, fixed);
  // Someone's own app: a choice that isn't one, and a score to go with it.
  db.space.set(key(BOB, R, '3lforged'), { $type: R, createdAt: now, updatedAt: now, answers: [{ question: 'planet', value: 'All of them' }], outcome: { ending: 'full', path: [], seen: ['planet'], scores: [{ id: 'pts', value: '99' }] } });
  await alice.goto(`${origin}/app/forms/${FORM}?tab=responses`);
  await alice.waitForSelector('[data-results-score]');
  const summary = await alice.innerText('[data-results-score]');
  ok(/Highest\s*1\b/.test(summary) && !/99/.test(summary), 'a corrected choice still scores, and a made-up score doesn’t', summary);
  ok(/1 response has an answer that isn’t one of the choices/.test(summary), 'which it says', summary);
  await shot(alice, 'edges-summary');
});

await step('a choice corrected while someone answers', async () => {
  reset();
  await visit();
  await bob.check('.form-option:has-text("Mercry") input');
  await bob.fill('#q-why', 'Long thoughts');
  questions({}, [{ ...items[0], options: ['Venus', 'Mercury'] }, items[1]]);
  await send();
  await bob.getByText('The form changed while you were answering').waitFor();
  ok(await bob.locator('.form-option:has-text("Mercury") input').isChecked() && await bob.inputValue('#q-why') === 'Long thoughts', 'keeps what they picked, and typed');
  await send();
  await bob.getByText('Handed in.').waitFor();
  ok(mine().length === 1 && mine()[0].value.answers[0].value === 'Mercury', 'and it’s sent as it reads now');
});

await step('copies switched off while someone answers', async () => {
  reset();
  await visit();
  await bob.check('.form-option:has-text("Venus") input');
  await bob.check('[data-fill-copy] input');
  questions({ emailCopy: false });
  await send();
  await bob.getByText('Handed in.').waitFor();
  ok(mine().length === 1 && !db.mails.length, 'the response is sent, and no email');
});

await step('a lost connection, with more than one response allowed', async () => {
  reset({ hideScores: false });
  await visit();
  await bob.check('.form-option:has-text("Venus") input');
  db.fail.add(`after com.atproto.space.putRecord ${R}`);
  await send();
  await bob.waitForSelector('[data-fill-status].is-error');
  ok(mine().length === 1, 'it was saved, though they were told otherwise');
  await send();
  await bob.getByText('Handed in.').waitFor();
  ok(mine().length === 1, 'sending it again doesn’t save another', mine().length);
  await bob.click('text=Submit another response');
  await bob.check('.form-option:has-text("Venus") input');
  await send();
  await bob.getByText('Handed in.').waitFor();
  ok(mine().length === 2, 'and another one is another', mine().length);
});

await step('answers longer than the host takes', async () => {
  reset();
  await visit();
  await bob.check('.form-option:has-text("Venus") input');
  await bob.fill('#q-why', 'x'.repeat(9000));
  db.most = 5000;
  await send();
  await bob.getByText('Your answers are too long').waitFor();
  db.most = undefined;
  ok(!mine().length && (await bob.inputValue('#q-why')).length === 9000, 'it says so, and nothing is lost');
  await bob.fill('#q-why', 'short');
  await send();
  await bob.getByText('Handed in.').waitFor();
  ok(mine().length === 1, 'shortened, it’s sent');
});

await step('on a phone', async () => {
  const phone = await open(ALICE, { viewport: { width: 360, height: 740 } });
  for (const path of ['/app', '/app/forms', `/app/forms/${FORM}`, '/new']) {
    await phone.goto(origin + path);
    await phone.waitForTimeout(1200);
    const over = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(over <= 0, `${path} fits`, over);
  }
  await phone.goto(`${origin}/app`);
  await phone.waitForSelector('.doc-list__item');
  await shot(phone, 'edges-phone');
  ok(!phone.errors.length, 'no errors on the phone', phone.errors);
});
for (const page of [alice, bob]) ok(!page.errors.length, 'no errors on the page', page.errors);
await finish();
