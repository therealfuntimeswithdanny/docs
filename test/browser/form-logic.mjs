// Logic in forms, start to finish: rules and endings made in the editor, tried
// out, answered along different paths, and read back by the form's owner.

import { ALICE, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form',
  R = 'cc.coffeencode.drive.formResponse',
  T = 'cc.coffeencode.drive.formTemplate',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa',
  PLAIN = '3lbbbbbbbbbbb';
const features = (...list) => db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: list, updatedAt: now });
const form = (title, items) => ({
  $type: D, createdAt: now, updatedAt: now, title, items,
  settings: { accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Shut', confirmation: 'See you there.' },
});
features('forms');
db.space.set(key(ALICE, D, FORM), form('Meetup', [
  { id: 'role', type: 'choice', title: 'Speak or listen?', required: true, options: ['Speak', 'Listen', 'Neither'] },
  { id: 'talk', type: 'section', title: 'Your talk' },
  { id: 'topic', type: 'short', title: 'Topic', required: true },
  { id: 'slides', type: 'file', title: 'Slides', files: { types: ['image', 'video', 'document'], max: 1 } },
  { id: 'lunch', type: 'section', title: 'Lunch' },
  { id: 'food', type: 'short', title: 'Anything you can’t eat?' },
  { id: 'nuts', type: 'short', title: 'Which nuts?' },
]));
db.space.set(key(ALICE, D, PLAIN), form('Plain', [{ id: 'q', type: 'short', title: 'Name' }, { id: 's', type: 'section', title: 'More' }, { id: 'q2', type: 'short', title: 'Town' }]));
const stored = (id = FORM) => db.space.get(key(ALICE, D, id));

const p = await open(ALICE);
const edit = async (id = FORM) => {
  await p.goto(`${origin}/app/forms/${id}`);
  await p.waitForSelector('.form-item');
  // What logic shows on the questions is drawn just after them.
  await p.waitForTimeout(150);
};
const saved = async () => {
  await p.waitForTimeout(100);
  await p.waitForFunction(() => /Saved/i.test(document.querySelector('[data-doc-status], .doc-bar__status, [data-form-status]')?.textContent ?? 'Saved'));
  await p.waitForTimeout(2500);
};
const seen = (page, selector) => page.locator(selector).isVisible();
const inPreview = (selector) => p.locator(`.form-preview ${selector}`);

await step('switched off', async () => {
  await edit(PLAIN);
  ok(!(await seen(p, '[data-form-logic]')) && !(await seen(p, '[data-item-logic] >> nth=0')) && !(await seen(p, '[data-ending-add]')) && !(await p.locator('.form-page-end').count()), 'no logic controls');
  ok((await p.innerText('.form-item__section-label')) === 'Page 2', 'sections are pages, counted from 1');
  ok((await p.inputValue('[data-setting-text="confirmation"]')) === 'See you there.' && (await p.innerText('[data-ending-label]')) === 'Ending', 'the message at the end is with the questions');
  const before = JSON.stringify(stored(PLAIN).settings);
  await p.fill('[data-item="q"] [data-field="title"]', 'Full name');
  await saved();
  ok(stored(PLAIN).items[0].title === 'Full name' && !('logic' in stored(PLAIN).settings) && !('endings' in stored(PLAIN).settings) && !('optionIds' in stored(PLAIN).items[0]), 'a form without logic is stored as before', before);
});

features('forms', 'formLogic', 'templates');
await step('making rules', async () => {
  await edit();
  ok(await seen(p, '[data-form-logic]'), 'the Logic button shows');
  await p.click('[data-item="role"] [data-item-logic]');
  await p.waitForSelector('.logic-rule.is-open');
  ok((await p.locator('.logic-rule.is-open [data-logic-question]').inputValue()) === 'q:role', 'a rule starts from its question');
  await p.click('[data-logic-close]');
  await p.waitForTimeout(200);
  ok(!(await p.locator('[data-item="role"] [data-item-rules] li').count()), 'one that was never touched is forgotten');

  await p.click('[data-item="role"] [data-item-logic]');
  await p.check('.logic-options label:has-text("Listen") input');
  ok(/isn|choose|where/i.test(await p.innerText('.logic-rule.is-open [data-rule-problem]')), 'an unfinished rule says so', await p.innerText('.logic-rule.is-open'));
  await p.selectOption('[data-logic-target]', 'p:lunch');
  ok(await p.locator('.logic-rule.is-open [data-rule-problem]').isHidden(), 'and stops when it is finished');
  await shot(p, 'l1-rule');
  await p.click('[data-logic-done]');
  ok(/Listen/.test(await p.innerText('[data-item="role"] [data-item-rules]')) && /Page 3/.test(await p.innerText('[data-item="role"] [data-item-rules]')), 'the question shows its rule', await p.innerText('[data-item="role"] [data-item-rules]'));

  // Neither: turned away, by an ending made from the rule.
  await p.click('[data-logic-add]');
  await p.selectOption('.logic-rule.is-open [data-logic-question]', 'q:role');
  await p.check('.logic-rule.is-open .logic-options label:has-text("Neither") input');
  await p.selectOption('.logic-rule.is-open [data-logic-target]', '+ending');
  const made = await p.locator('[data-endings-list] [data-ending]').getAttribute('data-ending');
  ok((await p.inputValue('.logic-rule.is-open [data-logic-target]')) === `e:${made}`, 'an ending made from a rule is chosen in it');
  const card = p.locator(`[data-ending="${made}"]`);
  await card.locator('[data-ending-heading]').fill('Maybe next time');
  await card.locator('[data-ending-message]').fill('This one is for people who come.');
  await card.locator('[data-ending-unsaved]').check();
  await card.locator('[data-ending-url]').fill('example.com/events');
  await card.locator('[data-ending-button]').fill('Other events');
  ok(/example\.com/.test(await card.locator('[data-ending-url-note]').innerText()), 'a link says where it goes');
  ok((await p.innerText(`[data-ending="${made}"] [data-ending-label]`)) === 'Ending: Maybe next time' && (await p.innerText('[data-ending="@default"] [data-ending-label]')) === 'Default ending', 'endings are named');

  // What someone types shows a question.
  await p.click('[data-item="food"] [data-item-logic]');
  await p.selectOption('.logic-rule.is-open [data-logic-then]', 'show');
  await p.selectOption('.logic-rule.is-open [data-logic-op]', 'contains');
  await p.fill('[data-logic-phrase]', 'nuts');
  await p.keyboard.press('Enter');
  await p.fill('[data-logic-phrase]', 'peanut allergy');
  await p.check('.logic-items label:has-text("Which nuts?") input');
  await p.waitForTimeout(300);
  ok((await p.locator('.logic-phrase').count()) === 2, 'a phrase left in the field is kept');
  await shot(p, 'l2-panel');

  // Speakers finish after their page.
  await p.selectOption('[data-page-end="talk"] select', 'e:@default');
  await p.fill('[data-setting-text="thanksHeading"]', 'You’re in');
  await p.check('[data-ending="@default"] [data-ending-copy]');
  await saved();
  const { settings, items } = stored();
  ok(settings.logic.rules.length === 3 && settings.logic.after[0].from === 'talk' && settings.logic.after[0].ending === '@default', 'rules are saved', JSON.stringify(settings));
  ok(items[0].optionIds?.length === 3 && settings.logic.rules[0].when[0].options[0] === items[0].optionIds[1], 'by option, not by its words');
  ok(settings.logic.rules[2].when[0].text.join() === 'nuts,peanut allergy' && settings.logic.rules[2].items.join() === 'nuts', 'with what they look for and change');
  const ending = settings.endings.find((entry) => entry.id === made);
  ok(ending.unsaved && ending.button.url === 'https://example.com/events' && settings.endings.some((entry) => entry.id === '@default' && entry.copy), 'endings are saved');
});

await step('changing the questions', async () => {
  await edit();
  ok((await p.locator('[data-item="role"] [data-item-rules] li').count()) === 2 && (await p.locator('.logic-problem:visible').count()) === 0, 'all there after opening it again');
  await p.fill('[data-item="role"] .form-item__body input[type=text] >> nth=1', 'Just listen');
  await p.waitForTimeout(100);
  ok(/Just listen/.test(await p.innerText('[data-item="role"] [data-item-rules]')), 'renaming an option renames it in its rules');
  await p.fill('[data-item="role"] .form-item__body input[type=text] >> nth=1', 'Listen');
  await p.click('[data-item="lunch"] [data-remove]');
  await p.waitForTimeout(200);
  ok((await p.locator('[data-item="role"] [data-item-rules] .is-broken').count()) === 1, 'deleting a page marks the rule that led there');
  await p.click('[data-form-send]');
  ok(/One thing/.test(await p.innerText('[data-send-problems]')) && (await p.locator('[data-send-publish]').isEnabled()), 'Send points it out, and still sends');
  await shot(p, 'l3-send');
  await p.keyboard.press('Escape');
});

// Back to the whole form, once the editor has saved it without the page, so
// that save can't land on top of this.
for (let i = 0; i < 80 && stored().items.some((item) => item.id === 'lunch'); i += 1) await p.waitForTimeout(100);
const whole = stored();
if (!whole.items.some((item) => item.id === 'lunch')) whole.items.splice(whole.items.findIndex((item) => item.id === 'food'), 0, { id: 'lunch', type: 'section', title: 'Lunch' });
await p.goto(origin + '/app/forms');
await p.waitForTimeout(500);
db.space.set(key(ALICE, D, FORM), whole);

await step('trying it out', async () => {
  await edit();
  await p.click('[data-form-preview]');
  await p.waitForSelector('.form-preview [data-fill-why]');
  const why = () => inPreview('[data-fill-why]').innerText();
  await inPreview('.form-option:has-text("Listen") input').check();
  ok(/Next: Page 3: Lunch/.test(await why()) && /Listen/.test(await why()), 'it says what is next, and why', await why());
  ok(!(await inPreview('.form-fill__progress').count()), 'no count of pages, which differs by path');
  await inPreview('[data-fill-next]').click();
  ok(await inPreview('#q-food').isVisible() && !(await inPreview('#q-nuts').isVisible()) && /Which nuts/.test(await why()), 'a question a rule hides is left out');
  await inPreview('#q-food').pressSequentially('Núts, and eggs');
  ok(await inPreview('#q-nuts').isVisible() && (await inPreview('#q-food').evaluate((input) => input === document.activeElement)), 'typing the words shows it, without losing the field');
  await inPreview('#q-food').fill('walnuts');
  ok(!(await inPreview('#q-nuts').isVisible()), 'only whole words count');
  await shot(p, 'l4-preview');
  await inPreview('[data-fill-next]').click();
  ok(/You’re in/.test(await inPreview('[data-fill-ending]').innerText()) && /nothing was sent/.test(await inPreview('[data-fill-ending]').innerText()) && /walnuts/.test(await inPreview('.form-copy').innerText()), 'the ending shows, and nothing is sent');
  await inPreview('[data-fill-return]').click();
  ok((await inPreview('#q-food').inputValue()) === 'walnuts', 'and the questions are as they were');
  await inPreview('[data-fill-back]').click();
  await inPreview('.form-option:has-text("Neither") input').check();
  ok((await inPreview('[data-fill-next]').innerText()) === 'Next', 'a button that sends nothing doesn’t say Submit');
  await inPreview('[data-fill-next]').click();
  ok(/Maybe next time/.test(await inPreview('[data-fill-ending]').innerText()) && /example\.com/.test(await inPreview('.form-ending__link').innerText()), 'turned away, with a link that says where it goes');
  await shot(p, 'l5-ending');
  await p.click('[data-preview-close]');
});

const answer = async () => {
  const r = await open(ALICE);
  await r.goto(`${origin}/app/forms/${ALICE}/${FORM}`);
  return r;
};
await step('answering', async () => {
  await p.click('[data-form-send]');
  await p.click('[data-send-publish]');
  await p.waitForSelector('[data-send-published]:not([hidden])');
  await p.waitForTimeout(300);
  const r = await answer();
  await r.waitForSelector('.form-fill__question');
  await r.click('[data-fill-next]');
  ok(/required|answer|choose/i.test(await r.innerText('.form-fill__question.has-error, .has-error')), 'a required question still stops them');
  await r.check('.form-option:has-text("Neither") input');
  await r.click('[data-fill-next]');
  await r.waitForSelector('text=Maybe next time');
  ok(!priv(ALICE, R).length && /weren’t sent/.test(await r.innerText('[data-fill-ending]')), 'turned away, and nothing is saved');
  await r.click('[data-fill-return]');

  // Down one path, then another: the first one's answers and files stay out.
  await r.check('.form-option:has-text("Speak") input');
  await r.click('[data-fill-next]');
  await r.fill('#q-topic', 'Bees');
  await r.setInputFiles('input[type=file]', { name: 'slides.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await r.click('[data-fill-back]');
  await r.check('.form-option:has-text("Listen") input');
  await r.click('[data-fill-next]');
  await r.fill('#q-food', 'No nuts please');
  await r.fill('#q-nuts', 'All of them');
  const uploads = db.uploads;
  await r.click('[data-fill-next]');
  await r.waitForSelector('text=You’re in');
  await shot(r, 'l6-done');
  const [{ value }] = priv(ALICE, R);
  ok(value.answers.map((entry) => entry.question).join() === 'role,food,nuts' && db.uploads === uploads, 'only answers on their path are sent, and no file is uploaded', JSON.stringify(value));
  ok(value.outcome.ending === '@default' && value.outcome.path.join() === '@start,lunch' && value.outcome.seen.join() === 'role,food,nuts', 'with where they went', JSON.stringify(value.outcome));
  ok(/All of them/.test(await r.innerText('.form-copy')) && !/Topic/.test(await r.innerText('.form-copy')), 'their copy has what they saw');
  ok(!r.errors.length, 'no errors', r.errors.join());

  const again = await answer();
  await again.waitForSelector('.form-ending-again');
  ok(/You’re in/.test(await again.innerText('.form-ending-again')), 'coming back shows the ending again');
  await shot(again, 'l7-again');
  await again.click('button:has-text("Edit")');
  await again.waitForSelector('.form-fill__question');
  await again.check('.form-option:has-text("Neither") input');
  await again.click('[data-fill-next]');
  await again.waitForSelector('text=Maybe next time');
  ok(/hasn.t changed/.test(await again.innerText('[data-fill-ending]')) && priv(ALICE, R)[0].value.outcome.ending === '@default', 'being turned away while editing leaves the response alone, and says so');
});

await step('responses', async () => {
  await edit();
  await p.click('[data-form-tab="responses"]');
  await p.waitForSelector('.form-summary');
  const topic = await p.innerText('.form-summary:has-text("Topic")');
  ok(/not shown to 1/i.test(topic), 'questions say who saw them', topic);
  await shot(p, 'l8-summary');
  await p.click('[data-view="individual"]');
  ok(/Page 1 → Page 3 · Default ending/.test(await p.innerText('[data-results-path]')), 'the path taken', await p.innerText('.form-person'));
  ok(/Not shown/.test(await p.innerText('.form-summary:has-text("Topic")')), 'and what they weren’t shown');
});

await step('a template of it', async () => {
  await edit();
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.fill('.app-dialog input[type=text]', 'Meetup');
  await p.click('text=Save template');
  await p.waitForSelector('.app-toast a');
  const [template] = priv(ALICE, T);
  const kept = template.value.form.settings;
  ok(JSON.stringify(kept.logic) === JSON.stringify(stored().settings.logic) && JSON.stringify(kept.endings) === JSON.stringify(stored().settings.endings), 'keeps its rules and endings');
  await p.goto(origin + (await p.getAttribute('.app-toast a', 'href')));
  await p.waitForSelector('[data-template-article] .form-fill');
  await p.check('.form-option:has-text("Listen") input');
  await p.click('[data-fill-next]');
  ok(await seen(p, '#q-food'), 'which work when trying it out');
});

await step('switched off again', async () => {
  features('forms');
  await edit();
  ok(await seen(p, '[data-form-logic]'), 'a form with logic keeps its controls');
  await edit(PLAIN);
  ok(!(await seen(p, '[data-form-logic]')), 'and others lose them');
});

await step('on a phone', async () => {
  const phone = await open(ALICE, { viewport: { width: 390, height: 800 } });
  await phone.goto(`${origin}/app/forms/${FORM}`);
  await phone.waitForSelector('.form-item');
  await phone.click('[data-item="role"] [data-item-rules] button >> nth=0');
  await phone.waitForSelector('.logic-rule.is-open');
  await phone.waitForTimeout(300);
  await shot(phone, 'l9-phone');
  ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing is wider than the screen');
});
ok(!p.errors.length, 'no errors on the way', p.errors.join());
await finish();
