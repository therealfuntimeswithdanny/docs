// A form with logic and a picture on an ending, as it goes to other people:
// answered along two paths, given a brand kit, copied, and made into a template
// someone else uses.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form',
  R = 'cc.coffeencode.drive.formResponse',
  T = 'cc.coffeencode.drive.formTemplate',
  K = 'cc.coffeencode.drive.brandKit',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa';
db.blobs = new Map();
for (const who of [ALICE, BOB]) db.space.set(key(who, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'formLogic', 'templates'], updatedAt: now });
const is = (option) => [{ question: 'role', op: 'any', options: [option] }];
db.space.set(key(ALICE, D, FORM), {
  $type: D, createdAt: now, updatedAt: now, title: 'Meetup',
  items: [
    { id: 'role', type: 'choice', title: 'Speak or listen?', required: true, options: ['Speak', 'Listen'], optionIds: ['sp', 'li'] },
    { id: 'talk', type: 'section', title: 'Your talk' },
    { id: 'topic', type: 'short', title: 'Topic', required: true },
    { id: 'lunch', type: 'section', title: 'Lunch' },
    { id: 'food', type: 'short', title: 'Anything you can’t eat?' },
  ],
  settings: {
    accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Shut', confirmation: 'See you there.',
    logic: { rules: [{ id: 'r1', match: 'all', when: is('li'), then: 'go', page: 'lunch' }, { id: 'r2', match: 'all', when: is('sp'), then: 'ending', ending: 'speaker' }], after: [{ from: 'talk', page: 'lunch' }] },
    endings: [{ id: 'speaker', heading: 'You’re on the bill' }],
  },
});
const stored = () => db.space.get(key(ALICE, D, FORM));
const p = await open(ALICE);
const picture = await (async () => {
  const data = await p.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 240;
    const paint = canvas.getContext('2d');
    paint.fillStyle = '#00796b';
    paint.fillRect(0, 0, 600, 240);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return { name: 'stage.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
})();
const loaded = (page, selector) => page.waitForFunction((s) => document.querySelector(s)?.naturalWidth > 10, selector);
const link = (blob) => blob?.ref?.$link;

await step('a picture on an ending', async () => {
  await p.goto(`${origin}/app/forms/${FORM}`);
  await p.waitForSelector('[data-ending="speaker"]');
  const chooser = p.waitForEvent('filechooser');
  await p.click('[data-ending="speaker"] [data-ending-pick]');
  await (await chooser).setFiles(picture);
  await loaded(p, '[data-ending="speaker"] [data-ending-image] img');
  await p.fill('[data-ending="speaker"] [data-ending-alt]', 'A stage');
  await p.waitForTimeout(2500);
  const ending = stored().settings.endings[0];
  ok(db.blobs.has(link(ending.image)) && ending.alt === 'A stage', 'is saved, and kept', JSON.stringify(ending));
  await p.locator('[data-ending="speaker"]').scrollIntoViewIfNeeded();
  await shot(p, 's1-ending');
});

await step('moving things past the page choices', async () => {
  const order = () => p.$$eval('.form-items > li', (all) => all.map((li) => li.dataset.item ?? `after ${li.dataset.pageEnd}`).join());
  ok((await order()) === 'role,after @start,talk,topic,after talk,lunch,food,after lunch', 'each page ends with where it leads', await order());
  await p.click('[data-item="topic"] [data-move="1"]');
  ok((await order()) === 'role,after @start,talk,after talk,lunch,topic,food,after lunch', 'a question moves to the next page', await order());
  await p.click('[data-item="topic"] [data-move="-1"]');
  ok((await order()) === 'role,after @start,talk,topic,after talk,lunch,food,after lunch', 'and back');
  await p.waitForTimeout(2500);
});

await step('two responses', async () => {
  await p.click('[data-form-send]');
  ok(await p.locator('[data-send-problems]').isHidden(), 'nothing to check before sending');
  await p.click('[data-send-publish]');
  await p.waitForSelector('[data-send-published]:not([hidden])');
  await p.waitForTimeout(300);
  const r = await open(ALICE);
  await r.goto(`${origin}/app/forms/${ALICE}/${FORM}`);
  await r.waitForSelector('.form-option');
  await r.check('.form-option:has-text("Speak") input');
  await r.click('[data-fill-next]');
  await r.fill('#q-topic', 'Bees');
  await r.click('[data-fill-next]');
  await r.click('[data-fill-next]');
  await loaded(r, '.form-card .form-image img');
  ok(/You’re on the bill/.test(await r.innerText('body')) && (await r.getAttribute('.form-card .form-image img', 'alt')) === 'A stage', 'the ending has its picture');
  await shot(r, 's2-speaker');
  ok(!r.errors.length, 'no errors', r.errors.join());
  const { outcome } = priv(ALICE, R)[0].value;
  ok(outcome.path.join() === '@start,talk,lunch' && outcome.ending === 'speaker', 'and their path is kept', JSON.stringify(outcome));
  // Reading a form as another account takes keys the pretend PDS doesn't have,
  // so the second response is put there as the app would.
  db.space.set(key(BOB, R, 'self'), { $type: R, createdAt: now, updatedAt: now, answers: [{ question: 'role', value: 'Listen' }], outcome: { ending: '@default', path: ['@start', 'lunch'], seen: ['role', 'food'] } });
  await p.keyboard.press('Escape');
  await p.click('[data-form-tab="responses"]');
  await p.waitForSelector('[data-results-endings]');
  const chart = await p.locator('[data-results-endings] .form-bars__row').evaluateAll((rows) => rows.map((row) => row.innerText.replace(/\s+/g, ' ').trim()));
  ok(chart.join('|') === 'Default ending 1|You’re on the bill 1', 'a chart of the endings', chart.join('|'));
  ok(/1 of 1 who saw it answered · not shown to 1 person/.test(await p.innerText('.form-summary:has-text("Topic")')), 'a question counts the people who saw it', await p.innerText('.form-summary:has-text("Topic")'));
  await shot(p, 's3-responses');
});

const same = (value, what) => {
  const { logic, endings } = stored().settings;
  ok(JSON.stringify(value.settings.logic) === JSON.stringify(logic) && value.settings.endings[0].heading === endings[0].heading && value.items.map((item) => item.id).join() === 'role,talk,topic,lunch,food' && value.items[0].optionIds.join() === 'sp,li', what, JSON.stringify(value.settings));
};
await step('a brand kit', async () => {
  const before = JSON.stringify([stored().settings.logic, stored().settings.endings]);
  db.space.set(key(ALICE, K, '3lkkkkkkkkkkk'), { $type: K, name: 'Acme', look: { accent: '#00796b' }, include: [], createdAt: now, updatedAt: now });
  db.space.set(key(ALICE, D, FORM), { ...stored(), brandKit: '3lkkkkkkkkkkk' });
  await p.goto(origin + '/app/settings');
  await p.click('.settings-kit [data-kit-forms]');
  await p.check('.kit-forms [data-all]');
  await p.click('.kit-forms [type="submit"]');
  await p.waitForSelector('.kit-forms', { state: 'detached' });
  const live = db.questions.get(FORM).settings;
  ok(stored().settings.look?.accent === '#00796b' && live.look?.accent === '#00796b', 'changes the look, live');
  ok(JSON.stringify([stored().settings.logic, stored().settings.endings]) === before && JSON.stringify([live.logic, live.endings]) === before, 'and leaves the logic alone');
});

await step('a copy', async () => {
  await p.goto(origin + '/app/forms');
  await p.click('[data-copy] >> nth=0');
  await p.waitForSelector('.is-new');
  const copy = priv(ALICE, D).find(({ rkey }) => rkey !== FORM);
  same(copy.value, 'keeps its rules, endings and what they name');
  await p.goto(`${origin}/app/forms/${copy.rkey}`);
  await p.waitForSelector('.form-item__rules li');
  ok(!(await p.locator('.logic-problem:visible, .form-item__rules .is-broken').count()), 'and they work');
});

await step('a template someone else uses', async () => {
  await p.goto(`${origin}/app/forms/${FORM}`);
  await p.waitForSelector('.form-item');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.click('text=Save template');
  await p.waitForSelector('.app-toast a');
  const [template] = priv(ALICE, T);
  await p.goto(origin + (await p.getAttribute('.app-toast a', 'href')));
  await p.waitForSelector('[data-template-article] .form-fill');
  await p.click('button:has-text("Publish as template")');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('text=Your template is public');
  const b = await open(BOB);
  await b.goto(`${origin}/app/form-templates/${ALICE}/${template.rkey}`);
  await b.waitForSelector('.form-option');
  await b.check('.form-option:has-text("Speak") input');
  await b.click('[data-fill-next]');
  await b.fill('#q-topic', 'Bees');
  await b.click('[data-fill-next]');
  await b.click('[data-fill-next]');
  await loaded(b, '[data-fill-ending] .form-image img');
  ok(/You’re on the bill/.test(await b.innerText('[data-fill-ending]')), 'trying it out reaches the ending and its picture');
  const uploads = db.uploads;
  await b.click('[data-template-use]');
  await b.waitForURL('**/app/forms/*');
  await b.waitForSelector('[data-ending="speaker"]');
  same(priv(BOB, D)[0].value, 'their form has the rules and endings');
  await loaded(b, '[data-ending="speaker"] [data-ending-image] img');
  ok(db.uploads > uploads, 'with their own copy of the picture');
  ok(!(await b.locator('.logic-problem:visible, .form-item__rules .is-broken').count()) && !b.errors.length, 'and nothing to fix', b.errors.join());
});
ok(!p.errors.length, 'no errors on the way', p.errors.join());
await finish();
