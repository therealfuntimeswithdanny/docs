// Document templates, start to finish: save, publish, edit, use, share, delete.

import { ALICE, BOB, IMG, IMG2, db, external, finish, key, ok, open, origin, priv, pub, shot } from './harness.mjs';
const D = 'cc.coffeencode.docs.document',
  T = 'cc.coffeencode.docs.template',
  S = 'cc.coffeencode.docs.templateShare',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z',
  t = (s) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: s } });
for (const did of [ALICE]) db.space.set(key(did, SET, 'self'), { $type: SET, theme: 'light', features: ['templates'], updatedAt: now });
db.space.set(key(ALICE, D, '3laaaaaaaaaaa'), {
  $type: D,
  createdAt: now,
  updatedAt: now,
  title: 'Weekly sync',
  folder: 'work',
  tags: ['t1'],
  editorHistory: { secret: 1 },
  document: {
    $type: 'pub.leaflet.document',
    author: ALICE,
    title: 'Weekly sync',
    pages: [
      {
        $type: 'pub.leaflet.pages.linearDocument',
        blocks: [
          t('Agenda for Monday'),
          {
            block: {
              $type: 'pub.leaflet.blocks.image',
              image: { $type: 'blob', ref: { $link: IMG }, mimeType: 'image/png', size: 70 },
              aspectRatio: { width: 1, height: 1 },
            },
          },
          { block: { $type: 'pub.leaflet.blocks.iframe', url: 'https://tracker.example/embed', title: 'x' } },
          t('Closing'),
        ],
      },
    ],
  },
});
const p = await open(ALICE);
p.on('dialog', (d) => d.accept());
const vis = (s) => p.locator(s).isVisible();
// 1. row with starters
await p.goto(origin + '/app/docs');
await p.waitForSelector('.template-card');
ok((await p.locator('.template-card').count()) === 4, 'four starters show');
ok(await vis('[data-templates-hint]'), 'hint shows with none saved');
ok((await p.locator('.templates__head').innerText()).match(/Templates\s*Alpha/i), 'labelled Alpha');
await p.waitForSelector('.doc-list__item');
await p.waitForTimeout(500);
await shot(p, '1-row');
// caret
await p.click('[data-templates-toggle]');
await p.waitForTimeout(300);
ok(!(await vis('[data-templates-row]')), 'caret hides the row');
ok(db.space.get(key(ALICE, SET, 'self')).hideTemplates === true, 'saved to private settings');
await p.reload();
await p.waitForSelector('.doc-list__item');
ok(!(await vis('[data-templates-row]')), 'still hidden after reload');
await p.click('[data-templates-toggle]');
await p.waitForTimeout(300);
ok(!db.space.get(key(ALICE, SET, 'self')).hideTemplates && (await vis('[data-templates-row]')), 'shown again');
// 2. save as template
await p.goto(origin + '/app/document/3laaaaaaaaaaa');
await p.waitForSelector('.doc-page__editor');
await p.click('.doc-menubar__item >> nth=0');
await shot(p, '2-menu');
await p.click('text=Save as template…');
ok((await p.inputValue('.app-dialog input')) === 'Weekly sync', 'name filled in from the title');
await p.fill('.app-dialog input', 'Sync template');
await p.fill('.app-dialog textarea', 'For Mondays');
await shot(p, '3-dialog');
await p.click('text=Save template');
await p.waitForSelector('.app-toast a');
await shot(p, '4-toast');
let [tpl] = priv(ALICE, T);
ok(tpl?.value.title === 'Sync template' && tpl.value.description === 'For Mondays' && tpl.value.document.title === 'Sync template', 'private template saved');
ok(!/secret|"folder"|"tags"/.test(JSON.stringify(tpl.value)), 'no history, folder or tags in it');
ok(JSON.stringify(tpl.value).includes(`"$link":"${IMG}"`), 'image reference intact');
ok(p.url().includes('/app/document/'), 'stays in the document');
ok(priv(ALICE, D)[0].value.title === 'Weekly sync', 'document untouched');
const href = await p.getAttribute('.app-toast a', 'href');
// 3. page
await p.goto(origin + href);
await p.waitForSelector('[data-template-article] p');
await p.waitForSelector('[data-template-state="private"]:not([hidden])');
await p.waitForTimeout(400);
await shot(p, '5-template');
ok((await vis('text=Create a document using template')) && (await vis('text=Publish as template')), 'Create and Publish buttons');
// 4. publish
await p.click('button:has-text("Publish as template")');
await p.waitForSelector('.app-dialog');
await shot(p, '6-publish');
await p.click('.app-dialog .button--primary');
await p.waitForSelector('text=Your template is public');
await shot(p, '7-link');
await p.click('text=Copy link');
await p.waitForSelector('text=Link copied.');
const link = await p.evaluate(() => navigator.clipboard.readText());
await p.click('.app-dialog >> text=Done');
ok(link === `${origin}/app/document/template/${ALICE}/${tpl.rkey}`, 'public link', link);
let [s] = pub(ALICE, S);
ok(
  s.rkey === tpl.rkey &&
    JSON.stringify(Object.keys(s.value).sort()) === JSON.stringify(['$type', 'createdAt', 'description', 'document', 'title', 'updatedAt']),
  'public record has only the public fields',
  Object.keys(s.value),
);
ok((await vis('button[data-template-show="link"]')) && !(await vis('button:has-text("Publish as template")')), 'now shows Public link');
// 5. edit: autosave keeps description, public stays the same
await p.click('[data-template-edit]');
await p.waitForSelector('.doc-page__editor');
await p.waitForTimeout(300);
await shot(p, '8-edit');
await p.click('.doc-page__editor p >> nth=0');
await p.keyboard.press('End');
await p.keyboard.type(' EDITED');
await p.click('[data-doc-template-done]');
await p.waitForSelector('[data-template-outdated]:not([hidden])');
[tpl] = priv(ALICE, T);
[s] = pub(ALICE, S);
ok(tpl.value.description === 'For Mondays' && JSON.stringify(tpl.value.document).includes('EDITED'), 'edit saved, description kept');
ok(!JSON.stringify(s.value).includes('EDITED'), 'public copy unchanged');
ok(priv(ALICE, D).length === 1, 'editing made no stray document');
await shot(p, '9-outdated');
await p.click('button:has-text("Update public template")');
await p.waitForSelector('text=The public template is up to date.');
[s] = pub(ALICE, S);
ok(JSON.stringify(s.value).includes('EDITED') && !JSON.stringify(s.value).includes('editorHistory'), 'updated on request, without history');
// rename
await p.click('[data-template-more]');
await shot(p, '10-more');
await p.click('text=Name and description…');
await p.fill('.app-dialog input', 'Monday sync');
await p.click('.app-dialog .button--primary');
await p.waitForSelector('[data-template-title]:has-text("Monday sync")');
ok(await vis('button:has-text("Update public template")'), 'renaming marks it changed');
// 6. create from template
await p.click('button:has-text("Create a document using template")');
await p.waitForURL('**/app/document/*');
await p.waitForSelector('.doc-page__editor');
let docs = priv(ALICE, D);
ok(
  docs.length === 2 && docs[1].value.title === 'Monday sync' && !docs[1].value.folder && !docs[1].value.tags,
  'document created with the name, no folder or tags',
);
await p.goBack();
await p.waitForSelector('[data-template-article] p');
ok(await p.locator('button:has-text("Create a document using template")').isEnabled(), 'Back leaves the button usable');
// row again + quick use + no third-party requests
// The template's own page does load its embed, so leave that page before
// listening, or a slow request of its own counts against the cards.
await p.goto(origin + '/app/settings');
external.length = 0;
await p.goto(origin + '/app/docs');
await p.waitForSelector('.template-card');
await p.waitForTimeout(600);
await shot(p, '11-row-own');
ok((await p.locator('.template-card').count()) === 5 && (await p.locator('.template-card__name').first().innerText()) === 'Monday sync', 'own template first');
ok(!external.some((u) => u.includes('tracker.example')), 'cards never load embeds', external);
ok(!(await vis('[data-templates-hint]')), 'hint gone');
await p.locator('.template-card__use').nth(1).click();
await p.waitForURL('**/app/document/*');
await p.waitForSelector('.doc-page__editor');
ok(
  priv(ALICE, D).some((d) => d.value.title === 'Meeting notes'),
  'one-click starter document',
);
await shot(p, '12-starter-doc');
await p.goto(origin + '/app/document/template/resume');
await p.waitForSelector('[data-template-article] p');
await p.waitForTimeout(300);
ok(!(await vis('[data-template-edit]')) && !(await vis('button:has-text("Publish as template")')), 'starters can only be used');
await shot(p, '13-starter');
// missing
await p.goto(origin + '/app/document/template/3lzzzzzzzzzzz');
await p.waitForSelector('text=Template not found');
await p.goto(origin + '/app/document/template/3lzzzzzzzzzzz/edit');
await p.waitForSelector("text=This template couldn't be opened");
ok(!priv(ALICE, T).some((x) => x.rkey === '3lzzzzzzzzzzz'), 'editing a missing one creates nothing');
// 7. visitor
const pubUrl = `${origin}/app/document/template/${ALICE}/${tpl.rkey}`;
const v = await open('');
await v.goto(pubUrl);
await v.waitForSelector('[data-template-article] p');
await v.waitForTimeout(400);
await shot(v, '14-public-visitor');
ok(
  (await v.locator('text=Sign in to use this template').isVisible()) &&
    decodeURIComponent(await v.getAttribute('[data-shared-signin]', 'href')).includes(`/app/document/template/${ALICE}/`),
  'visitor sees it, with sign-in that returns',
);
const f = await open('forms:' + BOB);
await f.goto(pubUrl);
await f.click('[data-shared-signin]');
await f.waitForSelector('[data-login-notice="forms-only"]:not([hidden])', { timeout: 5000 }).then(
  () => ok(true, 'forms-only account gets the sign-in form, no loop'),
  () => ok(false, 'forms-only account loops', f.url()),
);
// Bob
const b = await open(BOB);
await b.goto(pubUrl);
await b.waitForSelector('[data-template-turn-on]:not([hidden])');
ok(
  !(await b.locator('[data-template-save]').isVisible()) && /Turn on Templates \(alpha\) and save/.test(await b.locator('[data-template-turn-on]').innerText()),
  'with Templates off, offers to turn them on',
);
db.blobGone = true;
await b.click('[data-template-use]');
await b.waitForSelector("text=couldn't be copied");
ok(priv(BOB, D).length === 0, 'a failed image copy makes no broken document');
db.blobGone = false;
await b.click('[data-template-use]');
await b.waitForURL('**/app/document/*');
ok(JSON.stringify(priv(BOB, D)[0].value).includes(IMG2) && !JSON.stringify(priv(BOB, D)[0].value).includes(IMG), "Bob's document uses his own image copy");
ok(priv(BOB, D)[0].value.document.author === BOB, 'and is authored by him');
db.space.set(key(BOB, SET, 'self'), { $type: SET, features: ['templates'], updatedAt: now });
await b.goto(pubUrl);
await b.click('[data-template-save]');
await b.waitForSelector('[data-template-source-wrap]:not([hidden])');
await b.waitForSelector('text=@alice.test');
await b.waitForTimeout(300);
await shot(b, '15-bob-copy');
await b.click('[data-template-edit]');
await b.waitForSelector('.doc-page__editor');
await b.click('.doc-page__editor p >> nth=0');
await b.keyboard.type('mine ');
await b.click('[data-doc-template-done]');
await b.waitForSelector('[data-template-source-wrap]:not([hidden])');
ok(priv(BOB, T)[0].value.source?.includes(ALICE), 'credit survives editing');
// 8. delete private only, then unpublish from the public page
await p.goto(origin + '/app/document/template/' + tpl.rkey);
await p.waitForSelector('[data-template-state="public"]:not([hidden])');
await p.click('[data-template-more]');
await p.click('text=Delete…');
await p.waitForSelector('text=Delete private only');
await shot(p, '16-delete');
await p.click('button:has-text("Delete private only")');
await p.waitForURL('**/app/docs');
await p.waitForSelector('.app-toast__action');
await p.click('.app-toast__close');
await p.waitForTimeout(500);
ok(priv(ALICE, T).length === 0 && pub(ALICE, S).length === 1, 'private deleted, public kept');
await p.goto(pubUrl);
await p.waitForSelector('[data-template-unpublish]:not([hidden])');
ok(!(await vis('[data-template-open]')), 'no link to the deleted private one');
await shot(p, '17-owner-public');
await p.click('[data-template-unpublish]');
await p.click('.app-dialog__danger');
await p.waitForSelector('text=Template unpublished');
ok(pub(ALICE, S).length === 0, 'unpublished from the public page');
for (const [n, x] of Object.entries({ p, v, b, f })) ok(!x.errors.length, `no page errors (${n})`, x.errors);
await finish();
