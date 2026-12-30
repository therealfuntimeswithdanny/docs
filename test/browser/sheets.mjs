// Spreadsheet templates, start to finish.

import { ALICE, BOB, db, external, finish, key, ok, open, origin, priv, pub, shot } from './harness.mjs';
const D = 'cc.coffeencode.docs.sheet',
  F = 'cc.coffeencode.drive.form',
  T = 'cc.coffeencode.docs.sheetTemplate',
  S = 'cc.coffeencode.docs.sheetTemplateShare',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['templates', 'sheets'], updatedAt: now });
db.space.set(key(ALICE, D, '3laaaaaaaaaaa'), {
  $type: D,
  createdAt: now,
  updatedAt: now,
  title: 'Trip costs',
  folder: 'work',
  tags: ['t1'],
  form: '3lfffffffffff',
  workbook: {
    tabs: [
      {
        id: 'one',
        name: 'Costs',
        cells: {
          A1: { v: 'Item', s: { b: true, fill: '#188038', color: '#ffffff' } },
          B1: { v: 'Cost', s: { b: true } },
          A2: { v: 'Train' },
          B2: { v: '$1,200' },
          B3: { v: '=SUM(B2:B2)' },
        },
      },
      {
        id: 'resp',
        name: 'Form responses 1',
        frozenRows: 1,
        cells: {
          A1: { v: 'When' },
          B1: { v: 'Respondent' },
          C1: { v: 'Your name' },
          A2: { v: '2026-01-02 10:00:00' },
          B2: { v: '@priya.secret' },
          C2: { v: 'Priya Secret' },
        },
      },
    ],
  },
});
db.space.set(key(ALICE, F, '3lfffffffffff'), {
  $type: F,
  createdAt: now,
  updatedAt: now,
  title: 'F',
  items: [],
  sheet: { rkey: '3laaaaaaaaaaa', tab: 'resp', columns: ['q'], rows: ['x y'] },
});
const p = await open(ALICE);
p.on('dialog', (d) => d.accept());
const vis = (s) => p.locator(s).isVisible();
await p.goto(origin + '/app/sheets');
await p.waitForSelector('.template-card');
ok((await p.locator('.template-card').count()) === 4, 'four sheet starters');
await p.waitForTimeout(500);
await shot(p, 'e1-row');
await p.click('[data-templates-toggle]');
await p.waitForTimeout(300);
let set = db.space.get(key(ALICE, SET, 'self'));
ok(set.hideSheetTemplates === true && !set.hideTemplates && !set.hideFormTemplates, 'closed only on this tab', set);
await p.goto(origin + '/app/docs');
await p.waitForSelector('.template-card');
ok(await vis('[data-templates-row]'), 'documents row still open');
await p.goto(origin + '/app/sheets');
await p.waitForTimeout(500);
ok(!(await vis('[data-templates-row]')), 'sheets row still closed');
// Leaving the page before this is saved would keep the row closed further down.
await Promise.all([p.waitForResponse((r) => r.url().endsWith('com.atproto.space.putRecord')), p.click('[data-templates-toggle]')]);
set = db.space.get(key(ALICE, SET, 'self'));
ok(!set.hideSheetTemplates && (await vis('[data-templates-row]')), 'opened again, and saved', set);
const save = async (choice, name) => {
  await p.goto(origin + '/app/sheets/3laaaaaaaaaaa');
  await p.waitForSelector('.sheet-grid td');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.waitForSelector('.app-dialog');
  await p.fill('.app-dialog input[type=text]', name);
  await p.fill('.app-dialog textarea', 'For trips');
  await p.check(`.app-dialog input[value=${choice}]`);
};
// form unreadable: nothing saved
db.fail.add(`com.atproto.space.getRecord ${F}`);
await save('all', 'X');
await p.click('text=Save template');
await p.waitForSelector("text=Your template wasn't saved");
ok(!priv(ALICE, T).length, 'form unreadable: refuses rather than risk copying answers');
db.fail.clear();
// refused save
db.fail.add(`com.atproto.space.putRecord ${T}`);
await save('all', 'X');
await p.click('text=Save template');
await p.waitForSelector("text=Your template wasn't saved");
await shot(p, 'e2-refused');
ok(true, 'a refused save says so in a dialog');
db.fail.clear();
await save('all', 'Trip');
await shot(p, 'e3-dialog');
ok((await p.locator('.app-dialog').innerText()).includes('answers from your form are left out'), 'says answers are left out');
await p.click('text=Save template');
await p.waitForSelector('.app-toast a');
let [tpl] = priv(ALICE, T);
ok(tpl.value.title === 'Trip' && tpl.value.workbook.tabs[0].cells.B2.v === '$1,200', 'keeps everything');
ok(
  !/priya|"form"|folder|tags/i.test(JSON.stringify(tpl.value)) && tpl.value.workbook.tabs[1].cells.C1.v === 'Your name',
  'no answers, only their headings',
  JSON.stringify(tpl.value),
);
const href = await p.getAttribute('.app-toast a', 'href');
// a cell still being typed goes in
await p.goto(origin + '/app/sheets/3laaaaaaaaaaa');
await p.waitForSelector('.sheet-grid td');
await p.click('td[data-r="4"][data-c="0"]');
await p.keyboard.type('Typed last');
await p.click('.doc-menubar__item >> nth=0');
await p.click('text=Save as template…');
await p.fill('.app-dialog input[type=text]', 'Cleared');
await p.check('.app-dialog input[value=labels]');
await p.click('text=Save template');
await p.waitForSelector('.app-toast a');
const cleared = priv(ALICE, T).find((x) => x.value.title === 'Cleared').value.workbook.tabs[0].cells;
ok(
  cleared.B2.v === '' && cleared.B2.s.fmt === 'currency' && cleared.B3.v.startsWith('=') && cleared.A5?.v === 'Typed last',
  'numbers cleared, format, formula and the cell being typed kept',
  JSON.stringify(cleared),
);
ok(
  JSON.stringify(priv(ALICE, D)[0].value).includes('Priya') && priv(ALICE, D)[0].value.workbook.tabs[0].cells.B2.v === '$1,200' && priv(ALICE, D)[0].value.form,
  'spreadsheet itself untouched',
);
// page
await p.goto(origin + href);
await p.waitForSelector('.sheet-grid td');
await p.waitForSelector('[data-template-state="private"]:not([hidden])');
await p.waitForTimeout(300);
await shot(p, 'e4-template');
await p.click('button:has-text("Publish as template")');
await p.waitForSelector('.app-dialog');
await shot(p, 'e5-publish');
await p.click('.app-dialog .button--primary');
await p.waitForSelector('text=Your template is public');
await p.click('.app-dialog >> text=Done');
let [s] = pub(ALICE, S);
ok(
  JSON.stringify(Object.keys(s.value).sort()) === JSON.stringify(['$type', 'createdAt', 'description', 'title', 'updatedAt', 'workbook']) &&
    !/priya/i.test(JSON.stringify(s.value)),
  'public record has only public fields',
);
// edit
await p.click('[data-template-edit]');
await p.waitForSelector('.sheet-grid td');
await p.waitForTimeout(300);
await shot(p, 'e6-edit');
await p.click('.doc-menubar__item >> nth=0');
const menu = await p.locator('.doc-menu:visible').innerText();
ok(!/Share|folder|Tags|version|Make a copy|Save as template/i.test(menu) && /Delete template/.test(menu), 'edit menu is trimmed', menu);
await p.keyboard.press('Escape');
await p.click('td[data-r="2"][data-c="0"]');
await p.keyboard.type('EDITED');
await p.click('[data-sheet-template-done]');
await p.waitForSelector('[data-template-outdated]:not([hidden])');
tpl = priv(ALICE, T).find((x) => x.rkey === tpl.rkey);
[s] = pub(ALICE, S);
ok(
  tpl.value.description === 'For trips' && JSON.stringify(tpl.value).includes('EDITED') && !JSON.stringify(s.value).includes('EDITED'),
  'edit kept description, public unchanged',
);
ok(priv(ALICE, D).length === 1 && !priv(ALICE, 'cc.coffeencode.docs.sheetVersion').some((x) => x.value.sheet === tpl.rkey), 'no stray sheet or versions');
await p.click('button:has-text("Update public template")');
await p.waitForSelector('text=The public template is up to date.');
ok(JSON.stringify(pub(ALICE, S)[0].value).includes('EDITED'), 'updated on request');
await p.click('button:has-text("Create a spreadsheet using template")');
await p.waitForURL('**/app/sheets/*');
await p.waitForSelector('.sheet-grid td');
ok(
  priv(ALICE, D).length === 2 && priv(ALICE, D)[1].value.title === 'Trip' && !priv(ALICE, D)[1].value.form && !priv(ALICE, D)[1].value.folder,
  'spreadsheet created',
);
await p.goto(origin + '/app/sheet-templates/3lzzzzzzzzzzz');
await p.waitForSelector('text=Template not found');
await p.goto(origin + '/app/sheet-templates/3lzzzzzzzzzzz/edit');
await p.waitForSelector("text=This template couldn't be opened");
ok(priv(ALICE, T).length === 2, 'editing a missing one creates nothing');
external.length = 0;
await p.goto(origin + '/app/sheets');
await p.waitForSelector('.template-card');
await p.waitForTimeout(500);
await shot(p, 'e7-row-own');
ok(!external.length, 'cards contact nobody', external);
for (const id of ['monthly-budget', 'expense-tracker', 'schedule-to-do', 'simple-invoice']) {
  await p.goto(origin + '/app/sheet-templates/' + id);
  await p.waitForSelector('.sheet-grid td');
  await p.waitForTimeout(250);
  await shot(p, `e8-${id}`);
}
// visitor and Bob, with sheets off
const url = `${origin}/app/sheet-templates/${ALICE}/${tpl.rkey}`;
const v = await open('');
await v.goto(url);
await v.waitForSelector('.sheet-grid td');
await v.waitForTimeout(300);
await shot(v, 'e9-visitor');
ok(await v.locator('text=Sign in to use this template').isVisible(), 'visitor sees it');
await v.goto(url + '?view=og');
await v.setViewportSize({ width: 1200, height: 630 });
await v.waitForSelector('[data-shared-ready]');
await v.waitForTimeout(300);
await shot(v, 'e10-og');
const b = await open(BOB);
await b.goto(url);
await b.waitForSelector('[data-template-needs-app]:not([hidden])');
ok(!(await b.locator('[data-template-use]').isVisible()) && !(await b.locator('[data-template-save]').isVisible()), 'Sheets off: offers to turn it on');
await shot(b, 'e11-off');
db.space.set(key(BOB, SET, 'self'), { $type: SET, features: ['templates', 'sheets'], updatedAt: now });
await b.goto(url);
await b.click('[data-template-save]');
await b.waitForSelector('[data-template-source-wrap]:not([hidden])');
await b.click('[data-template-edit]');
await b.waitForSelector('.sheet-grid td');
await b.click('td[data-r="6"][data-c="0"]');
await b.keyboard.type('mine');
await b.click('[data-sheet-template-done]');
await b.waitForSelector('[data-template-source-wrap]:not([hidden])');
ok(priv(BOB, T)[0].value.source.includes(ALICE), 'credit survives editing');
await b.goto(url);
await b.click('[data-template-use]');
await b.waitForURL('**/app/sheets/*');
ok(priv(BOB, D).length === 1, 'Bob made a spreadsheet');
db.space.set(key(BOB, SET, 'self'), { $type: SET, features: ['templates'], updatedAt: now });
await b.goto(origin + '/app/sheet-templates/monthly-budget');
await b.waitForSelector('text=AT Sheets is off');
ok(true, 'own pages need Sheets on');
// delete from the editor
await p.goto(`${origin}/app/sheet-templates/${tpl.rkey}/edit`);
await p.waitForSelector('.sheet-grid td');
await p.click('.doc-menubar__item >> nth=0');
await p.click('text=Delete template…');
await p.click('button:has-text("Delete both")');
await p.waitForURL('**/app/sheets');
await p.waitForSelector('.app-toast__action');
await p.click('.app-toast__close');
await p.waitForTimeout(500);
ok(priv(ALICE, T).length === 1 && !pub(ALICE, S).length, 'deleted both');
// a font from the Google Fonts search
await p.goto(origin + '/app/sheets/3laaaaaaaaaaa');
await p.waitForSelector('.sheet-grid td');
await p.locator('.sheet-grid td').first().click();
await p.click('[data-action="googleFonts"]');
await p.fill('[data-fonts-search]', 'Kalam');
await p.locator('[data-fonts-list] button', { hasText: /^Kalam$/ }).click();
await p.waitForFunction(() => /Kalam/.test(document.querySelector('.sheet-font-button').textContent));
ok(/Kalam/.test(await p.locator('.sheet-grid td').first().evaluate((el) => getComputedStyle(el).fontFamily)), 'a searched font goes on the cell');
for (const [n, x] of Object.entries({ p, v, b })) ok(!x.errors.length, `no page errors (${n})`, x.errors);
await finish();
