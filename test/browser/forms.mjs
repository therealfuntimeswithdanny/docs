// Form templates, start to finish.

import { ALICE, BOB, IMG, IMG2, db, external, finish, key, ok, open, origin, priv, pub, shot } from './harness.mjs';
const D = 'cc.coffeencode.drive.form',
  T = 'cc.coffeencode.drive.formTemplate',
  S = 'cc.coffeencode.drive.formTemplateShare',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['templates', 'forms'], updatedAt: now });
const formRec = {
  $type: D,
  createdAt: now,
  updatedAt: now,
  title: 'Club signup',
  description: 'Read by respondents',
  folder: 'SECRET',
  tags: ['SECRET'],
  hiddenResponses: ['SECRET r'],
  sheet: { rkey: 'SECRET' },
  items: [
    { id: 'q1', type: 'short', title: 'Your name', required: true },
    { id: 'q2', type: 'choice', title: 'Pick one', options: ['Red', 'Blue'] },
    { id: 'im', type: 'image', title: 'Map', image: { $type: 'blob', ref: { $link: IMG }, mimeType: 'image/png', size: 70 }, alt: 'A map' },
  ],
  settings: { accepting: false, limitOne: false, allowEdit: false, closedMessage: 'Shut', confirmation: 'Ta' },
};
db.space.set(key(ALICE, D, '3laaaaaaaaaaa'), formRec);
const p = await open(ALICE);
p.on('dialog', (d) => d.accept());
const vis = (s) => p.locator(s).isVisible();
await p.goto(origin + '/app/forms');
await p.waitForSelector('.template-card');
ok((await p.locator('.template-card').count()) === 5, 'five form starters, with the quiz and the quote');
await p.waitForTimeout(500);
await shot(p, 'f1-row');
await p.click('[data-templates-toggle]');
await p.waitForTimeout(300);
ok(db.space.get(key(ALICE, SET, 'self')).hideFormTemplates === true, 'caret saved for forms');
await p.click('[data-templates-toggle]');
await p.waitForTimeout(300);
const save = async (name) => {
  await p.goto(origin + '/app/forms/3laaaaaaaaaaa');
  await p.waitForSelector('.form-item');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.fill('.app-dialog input[type=text]', name);
  await p.fill('.app-dialog textarea', 'For clubs');
};
db.fail.add(`com.atproto.space.putRecord ${T}`);
await save('X');
await p.click('text=Save template');
await p.waitForSelector("text=Your template wasn't saved");
ok(!priv(ALICE, T).length, 'a refused save says so in a dialog');
db.fail.clear();
await save('Signup');
await shot(p, 'f2-dialog');
await p.click('text=Save template');
await p.waitForSelector('.app-toast a');
let [tpl] = priv(ALICE, T);
ok(
  tpl.value.title === 'Signup' && tpl.value.description === 'For clubs' && tpl.value.form.description === 'Read by respondents',
  'both descriptions kept apart',
  JSON.stringify(tpl.value),
);
ok(
  !JSON.stringify(tpl.value).includes('SECRET') &&
    tpl.value.form.settings.accepting === true &&
    tpl.value.form.settings.limitOne === false &&
    tpl.value.form.settings.confirmation === 'Ta',
  'settings kept, open, nothing private',
);
ok(JSON.stringify(tpl.value).includes(`"$link":"${IMG}"`), 'image reference intact');
ok(JSON.stringify(priv(ALICE, D)[0].value) === JSON.stringify(formRec), 'form untouched');
await p.goto(origin + (await p.getAttribute('.app-toast a', 'href')));
await p.waitForSelector('[data-template-article] .form-fill');
await p.waitForSelector('[data-template-state="private"]:not([hidden])');
await p.waitForTimeout(400);
await shot(p, 'f3-template');
await p.fill('#q-q1', 'Trying');
await p.check('.form-option input >> nth=0');
const writes = db.log.length;
await p.click('.form-fill button[type=submit]');
await p.waitForSelector('text=This is a template, so nothing was sent.');
ok(!db.log.slice(writes).some((l) => /put|create/i.test(l)), 'trying it sends nothing');
await p.click('button:has-text("Publish as template")');
await p.click('.app-dialog .button--primary');
await p.waitForSelector('text=Your template is public');
await p.click('.app-dialog >> text=Done');
ok((await p.inputValue('#q-q1')) === 'Trying', 'publishing leaves what was typed');
let [s] = pub(ALICE, S);
ok(
  JSON.stringify(Object.keys(s.value).sort()) === JSON.stringify(['$type', 'createdAt', 'description', 'form', 'title', 'updatedAt']) &&
    !JSON.stringify(s.value).includes('SECRET'),
  'public record has only public fields',
);
// edit
await p.click('[data-template-edit]');
await p.waitForSelector('.form-item');
await p.waitForTimeout(300);
await shot(p, 'f4-edit');
ok(
  !(await vis('[data-form-send]')) &&
    !(await vis('[data-form-tab="responses"]')) &&
    !(await vis('[data-form-folder]')) &&
    !(await vis('[data-form-tag-button]')),
  'no Send, Responses, folder or tags',
);
await p.click('.doc-menubar__item >> nth=0');
const menu = await p.locator('.doc-menu:visible').innerText();
ok(!/Send|Responses|folder|Tags|Save as template/i.test(menu), 'File menu trimmed', menu);
await p.keyboard.press('Escape');
await p.click('[data-form-tab="settings"]');
ok(!(await vis('[data-setting="accepting"]')) && (await vis('[data-setting="limitOne"]')), 'no open/closed switch');
await p.click('[data-form-tab="questions"]');
await p.fill('.form-item__title >> nth=0', 'EDITED');
await p.click('[data-form-template-done]');
await p.waitForSelector('[data-template-outdated]:not([hidden])');
[tpl] = priv(ALICE, T);
ok(
  tpl.value.description === 'For clubs' &&
    tpl.value.form.description === 'Read by respondents' &&
    tpl.value.form.items[0].title === 'EDITED' &&
    !JSON.stringify(pub(ALICE, S)).includes('EDITED'),
  'edit keeps both descriptions; public unchanged',
);
ok(priv(ALICE, D).length === 1, 'no stray form');
// too large: Done must not leave
await p.click('[data-template-edit]');
await p.waitForSelector('.form-item');
await p.fill('[data-form-description]', 'x'.repeat(150000));
await p.click('[data-form-template-done]');
await p.waitForTimeout(700);
ok(p.url().endsWith('/edit') && (await p.locator('[data-form-status]').innerText()).includes('too large'), 'Done stays when it is too large to save');
await p.fill('[data-form-description]', 'Short');
await p.click('[data-form-template-done]');
await p.waitForSelector('[data-template-outdated]:not([hidden])');
await p.click('button:has-text("Update public template")');
await p.waitForSelector('text=The public template is up to date.');
await p.click('button:has-text("Create a form using template")');
await p.waitForURL('**/app/forms/*');
await p.waitForSelector('.form-item');
const made = priv(ALICE, D).find((x) => x.rkey !== '3laaaaaaaaaaa').value;
ok(
  made.title === 'Signup' && made.description === 'Short' && made.settings.accepting && !made.published && !made.sheet,
  'new form is an open, unsent draft',
  JSON.stringify(made),
);
await p.waitForTimeout(300);
ok(!(await vis('[data-form-send-dialog]')) && (await vis('text=Private')), 'opens private, no Send dialog');
await p.goto(origin + '/app/form-templates/3lzzzzzzzzzzz');
await p.waitForSelector('text=Template not found');
await p.goto(origin + '/app/form-templates/3lzzzzzzzzzzz/edit');
await p.waitForSelector('text=Could not open this template');
await p.waitForTimeout(1000);
ok(priv(ALICE, T).length === 1, 'editing a missing one creates nothing');
await shot(p, 'f5-missing');
external.length = 0;
await p.goto(origin + '/app/forms');
await p.waitForSelector('.template-card');
await p.waitForTimeout(500);
await shot(p, 'f6-row-own');
for (const id of ['feedback-survey', 'event-rsvp', 'contact-form']) {
  await p.goto(origin + '/app/form-templates/' + id);
  await p.waitForSelector('.form-fill');
  await p.waitForTimeout(200);
  await shot(p, `f7-${id}`);
}
const url = `${origin}/app/form-templates/${ALICE}/${tpl.rkey}`;
const v = await open('');
await v.goto(url);
await v.waitForSelector('.form-fill');
await v.waitForTimeout(300);
await shot(v, 'f8-visitor');
ok(await v.locator('text=Sign in to use this template').isVisible(), 'visitor sees it');
await v.goto(url + '?view=og');
await v.setViewportSize({ width: 1200, height: 630 });
await v.waitForSelector('[data-shared-ready]');
await v.waitForTimeout(300);
await shot(v, 'f9-og');
const b = await open(BOB);
await b.goto(url);
await b.waitForSelector('[data-template-use]:not([hidden])');
ok(!(await b.locator('[data-template-needs-app]').isVisible()) && !(await b.locator('[data-template-app-note]:visible').count()), 'nothing to turn on first');
db.space.set(key(BOB, SET, 'self'), { $type: SET, features: ['templates'], updatedAt: now });
await b.goto(url);
db.blobGone = true;
await b.click('[data-template-use]');
await b.waitForSelector("text=couldn't be copied");
ok(!priv(BOB, D).length, 'a failed image copy makes nothing');
db.blobGone = false;
await b.click('[data-template-use]');
await b.waitForURL('**/app/forms/*');
ok(JSON.stringify(priv(BOB, D)[0].value).includes(IMG2) && !JSON.stringify(priv(BOB, D)[0].value).includes(IMG), "Bob's form has his own image copy");
await b.goto(url);
await b.click('[data-template-save]');
await b.waitForSelector('[data-template-source-wrap]:not([hidden])');
ok(priv(BOB, T)[0].value.source.includes(ALICE), 'saved with credit');
await p.goto(`${origin}/app/form-templates/${tpl.rkey}/edit`);
await p.waitForSelector('.form-item');
await p.click('.doc-menubar__item >> nth=0');
await p.click('text=Delete template…');
await p.click('button:has-text("Delete both")');
await p.waitForURL('**/app/forms');
await p.waitForSelector('.app-toast__action');
await p.click('.app-toast__close');
await p.waitForTimeout(500);
await p.waitForTimeout(1200);
ok(!priv(ALICE, T).length && !pub(ALICE, S).length, 'deleted both, and nothing saved it back');
for (const [n, x] of Object.entries({ p, v, b })) ok(!x.errors.length, `no page errors (${n})`, x.errors);
await finish();
