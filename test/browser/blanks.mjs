// Filling in the blanks of a file made from a template.

import { ALICE, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const C = 'cc.coffeencode.docs.',
  D = C + 'document',
  T = C + 'template',
  SET = C + 'settings',
  SH = C + 'sheet',
  ST = C + 'sheetTemplate',
  FT = 'cc.coffeencode.drive.formTemplate',
  now = '2026-12-20T10:00:00.000Z';
const blk = (t) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: t } });
const rec = (title, ...lines) => ({
  createdAt: now,
  updatedAt: now,
  title,
  document: { $type: 'pub.leaflet.document', author: ALICE, title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: lines.map(blk) }] },
});
db.space.set(key(ALICE, SET, 'self'), { $type: SET, features: ['templates', 'sheets', 'forms'], updatedAt: now });
const p = await open(ALICE);
const card = (t) => p.locator('[data-template-key]').filter({ has: p.locator('.template-card__name', { hasText: new RegExp('^' + t + '$') }) });
const del = async (t, both) => {
  await card(t).locator('.template-card__more').click();
  await p.click('[data-card-action=delete]');
  await p.click(both ? 'button:has-text("Delete both")' : '.app-dialog__danger');
  await p.waitForSelector('.app-toast__action');
};
const tpl = (k, title, ...l) => db.space.set(key(ALICE, T, k), { $type: T, ...rec(title, ...l) });
const has = (k) => db.space.has(key(ALICE, T, k));
const sel = () => p.evaluate(() => String(getSelection()));

await step('document', async () => {
  tpl('3l5', 'Letter', 'Dear [Name],', 'On [Date] at [Place].', '- plain');
  await p.goto(origin + '/app/document/template/3l5');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/document/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  ok((await sel()) === '[Name]' && /3 blanks left/.test(await p.locator('.fill-bar').innerText()), 'starts at the first blank', await sel());
  ok(await p.locator('.draft-select-menu').isHidden(), 'no format bubble');
  await shot(p, 'i2-fill');
  await p.keyboard.type('Ana');
  await p.keyboard.press('Tab');
  ok((await sel()) === '[Date]', 'Tab goes on', await sel());
  await p.keyboard.press('Tab');
  ok((await sel()) === '[Place]', 'an empty one can be skipped');
  await p.keyboard.press('Shift+Tab');
  ok((await sel()) === '[Date]', 'Shift+Tab goes back');
  await p.keyboard.type('Friday');
  await p.keyboard.press('Tab');
  await p.keyboard.type('noon');
  ok(await p.locator('.fill-bar').isHidden(), 'the bar goes when none are left');
  await p.keyboard.press('Tab');
  await p.keyboard.type('!');
  ok(
    (await p.locator('.doc-page__editor').innerText()).includes('On Friday at noon!.'),
    'the last Tab stays in the text',
    await p.locator('.doc-page__editor').innerText(),
  );
  await p.keyboard.press('Meta+s');
  await p.keyboard.press('Control+s');
  await p.waitForTimeout(500);
  const d = JSON.stringify(priv(ALICE, D)[0].value);
  ok(!/blank|fill/.test(d.replace(/"title".*?,/g, '')), 'nothing extra is saved with the document');
});
await step('esc and menu', async () => {
  await p.goto(origin + '/app/document/template/letter');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/document/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  const n = await p.locator('.fill-bar').innerText();
  await p.reload();
  await p.waitForSelector('.fill-bar:not([hidden])');
  ok((await p.locator('.fill-bar').innerText()) === n, 'a reload carries on');
  await p.keyboard.press('Escape');
  ok((await p.locator('.fill-bar').isHidden()) && (await p.locator('.doc-blank').count()) === 0, 'Esc stops');
  await p.reload();
  await p.waitForSelector('.doc-page__editor');
  await p.waitForTimeout(400);
  ok(await p.locator('.fill-bar').isHidden(), 'and it stays stopped');
  await p.click('.doc-menubar__item >> nth=1');
  await p.click('text=Next [blank]');
  ok(/^\[/.test(await sel()) && (await p.locator('.fill-bar').isVisible()), 'Edit menu starts it again', await sel());
  await p.click('[data-fill-next]');
  ok(/^\[/.test(await sel()), 'so does the button');
});
await step('ordinary document', async () => {
  db.space.set(key(ALICE, D, '3l9'), { $type: D, ...rec('Notes', 'see [Smith] here') });
  await p.goto(origin + '/app/document/3l9');
  await p.waitForSelector('.doc-page__editor');
  await p.waitForTimeout(300);
  ok((await p.locator('.fill-bar').isHidden()) && !(await p.locator('.doc-blank').count()), 'brackets in other documents are left alone');
  await p.click('.doc-page__editor p >> nth=0');
  await p.keyboard.press('Control+End');
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.type('- one');
  await p.keyboard.press('Enter');
  await p.keyboard.type('two');
  await p.keyboard.press('Tab');
  ok((await p.locator('.doc-page__editor li li').count()) === 1, 'Tab still indents a list');
});
await step('list while filling', async () => {
  await p.goto(origin + '/app/document/template/meeting-notes').catch(() => {});
  await p.goto(origin + '/app/document/3l9');
  await p.evaluate(() => sessionStorage.setItem('docs:fill-blanks', '3l9'));
  await p.reload();
  await p.waitForSelector('.fill-bar:not([hidden])');
  await p.click('.doc-page__editor li >> nth=0');
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.type('x');
  const html = () => p.locator('.doc-page__editor').innerHTML();
  const h1 = await html();
  const n = await p.locator('.doc-page__editor li li li').count();
  await p.keyboard.press('Tab');
  ok((await p.locator('.doc-page__editor li li li').count()) === n + 1, 'away from a blank, Tab indents as usual', h1 + '\n=>\n' + (await html()));
});
await step('bullet, Enter, Tab', async () => {
  db.space.set(key(ALICE, T, '3l6'), {
    $type: T,
    createdAt: now,
    updatedAt: now,
    title: 'List',
    document: {
      $type: 'pub.leaflet.document',
      title: 'List',
      pages: [
        {
          $type: 'pub.leaflet.pages.linearDocument',
          blocks: [
            {
              block: {
                $type: 'pub.leaflet.blocks.unorderedList',
                children: ['[Key point]', '[Other]'].map((plaintext) => ({ content: { $type: 'pub.leaflet.blocks.text', plaintext } })),
              },
            },
          ],
        },
      ],
    },
  });
  await p.goto(origin + '/app/document/template/3l6');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/document/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  await p.keyboard.type('Point');
  await p.keyboard.press('Enter');
  await p.keyboard.type('detail');
  await p.keyboard.press('Tab');
  ok(
    (await p.locator('.doc-page__editor li li').innerText()) === 'detail' && (await p.locator('.fill-bar').isVisible()),
    'after a new line, Tab indents',
    await p.locator('.doc-page__editor').innerHTML(),
  );
});
await step('typed later', async () => {
  tpl('3l8', 'Short', 'Hi [Name]', 'end');
  await p.goto(origin + '/app/document/template/3l8');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/document/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  await p.keyboard.type('Ana');
  await p.click('.doc-page__editor p >> nth=1');
  await p.keyboard.press('End');
  await p.keyboard.type(' [Smith]');
  await p.keyboard.press('Control+s');
  await p.keyboard.press('Meta+s');
  await p.waitForTimeout(500);
  await p.reload();
  await p.waitForSelector('.doc-page__editor');
  await p.waitForTimeout(400);
  ok((await p.locator('.fill-bar').isHidden()) && (await sel()) === '', 'brackets typed later are not taken for a blank', await sel());
  tpl('3l8', 'Plain', 'nothing to fill');
  await p.goto(origin + '/app/document/template/3l8');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/document/*');
  await p.waitForSelector('.doc-page__editor');
  await p.waitForTimeout(400);
  ok(
    (await p.evaluate(() => sessionStorage.getItem('docs:fill-blanks'))) === null && (await p.locator('.fill-bar').isHidden()),
    'no blanks, nothing remembered',
  );
});
await step('sheet', async () => {
  db.space.set(key(ALICE, ST, '3s1'), {
    $type: ST,
    createdAt: now,
    updatedAt: now,
    title: 'Inv',
    workbook: {
      tabs: [
        { id: 'a', name: 'One', cells: { A1: { v: '[Business]' }, A2: { v: 'For [Customer]' }, B4: { v: '=A1' }, C5: { v: '5' } } },
        { id: 'b', name: 'Two', cells: { B2: { v: '[Bank]' } } },
      ],
    },
  });
  await p.goto(origin + '/app/sheet/template/3s1');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/sheets/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  const box = () => p.locator('[data-sheet-name], .sheet-formula input >> nth=0').first().inputValue();
  ok((await box()) === 'A1' && /3 blanks/.test(await p.locator('.fill-bar').innerText()), 'sheet starts at A1', await box());
  await p.keyboard.type('Coffee');
  await p.keyboard.press('Tab');
  ok(
    await p.evaluate(() => {
      const e = document.querySelector('.sheet-cell-editor');
      return !e.hidden && e.value.slice(e.selectionStart, e.selectionEnd) === '[Customer]';
    }),
    'only the blank part of a cell is selected',
  );
  await shot(p, 'i3-sheet');
  await p.keyboard.type('Ana');
  await p.keyboard.press('Tab');
  await p.waitForTimeout(100);
  ok(
    (await box()) === 'B2' &&
      (await p
        .locator('.sheet-tabs [aria-selected=true], .sheet-tabs .is-active')
        .first()
        .innerText()
        .then((t) => /Two/.test(t))),
    'goes on to the next sheet',
    await box(),
  );
  await p.keyboard.type('IBAN');
  await p.keyboard.press('Tab');
  ok(await p.locator('.fill-bar').isHidden(), 'done');
  await p.keyboard.press('Tab');
  ok((await box()) === 'C2', 'then Tab moves right again', await box());
  await p.waitForTimeout(200);
  await p.keyboard.press('Control+s');
  await p.keyboard.press('Meta+s');
  await p.waitForTimeout(600);
  const w = priv(ALICE, SH)[0].value.workbook;
  ok(
    w.tabs[0].cells.A1.v === 'Coffee' && w.tabs[0].cells.A2.v === 'For Ana' && w.tabs[1].cells.B2.v === 'IBAN' && w.tabs[0].cells.B4.v === '=A1',
    'cells hold what was typed',
    JSON.stringify(w.tabs.map((t) => t.cells)),
  );
});
await step('form', async () => {
  await p.goto(origin + '/app/forms');
  await p.waitForSelector('.template-card');
  const cards = p.locator('.template-card');
  for (let i = 0; i < (await cards.count()); i++) {
    if (/vent|vite|RSVP/i.test(await cards.nth(i).innerText())) {
      await cards.nth(i).locator('.template-card__use').click();
      break;
    }
  }
  await p.waitForURL('**/app/forms/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  const a = () =>
    p.evaluate(() => {
      const e = document.activeElement;
      return e.value?.slice(e.selectionStart, e.selectionEnd);
    });
  const one = await a();
  ok(/^\[.*\]$/.test(one), 'form starts at its first blank', one);
  await p.keyboard.type('Party');
  await p.click('[data-fill-next]');
  const two = await a();
  ok(/^\[.*\]$/.test(two) && two !== one, 'Next goes on in the same box', two);
  await shot(p, 'i4-form');
  await p.click('[data-fill-stop]');
  ok(await p.locator('.fill-bar').isHidden(), 'stopped');
});
await step('Tab in a form', async () => {
  db.space.set(key(ALICE, FT, '3f1'), {
    $type: FT,
    createdAt: now,
    updatedAt: now,
    title: 'Supper',
    form: {
      description: '[Event]\n[Place]',
      items: [
        { id: 'q1', type: 'short', title: 'Your name' },
        { id: 'q2', type: 'choice', title: 'Which dish?', options: ['[A dish]', 'Bread'] },
        { id: 'q3', type: 'short', title: 'Anything else?' },
      ],
      settings: {},
    },
  });
  await p.goto(origin + '/app/form/template/3f1');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/forms/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  const chosen = () => p.evaluate(() => { const e = document.activeElement; return e.value?.slice(e.selectionStart, e.selectionEnd); });
  const titles = () => p.locator('[data-item] [data-field="title"]').evaluateAll((all) => all.map((one) => one.value).join('|'));
  ok((await chosen()) === '[Event]', 'starts at the first blank', await chosen());
  await p.keyboard.type('Supper after the cleanup');
  await p.keyboard.press('Tab');
  ok((await chosen()) === '[Place]', 'Tab goes on in the same box', await chosen());
  await p.keyboard.type('The boathouse');
  await p.keyboard.press('Tab');
  ok((await chosen()) === '[A dish]', 'and past the titles, to an option', await chosen());
  await p.keyboard.press('Shift+Tab');
  ok((await chosen()) === '[A dish]', 'Shift+Tab goes round to the only one left', await chosen());
  await p.keyboard.type('Soup');
  ok(await p.locator('.fill-bar').isHidden(), 'the bar goes when none are left');
  await p.keyboard.press('Tab');
  await p.keyboard.type('!');
  const first = p.locator('[data-item="q2"] .form-edit-option input').first();
  ok((await first.inputValue()) === 'Soup!', 'the last Tab stays in the box', await first.inputValue());
  ok((await titles()) === 'Your name|Which dish?|Anything else?', 'no title was typed over', await titles());
  await p.keyboard.press('Tab');
  ok(!(await first.evaluate((e) => e === document.activeElement)), 'then Tab moves to the next field again');
});
await step('Esc and other fields in a form', async () => {
  await p.goto(origin + '/app/form/template/3f1');
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/forms/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  await p.click('[data-item="q1"] [data-field="title"]');
  await p.keyboard.press('Tab');
  const at = () => p.evaluate(() => { const e = document.activeElement; return `${e.closest('[data-item]')?.dataset.item} ${e.value?.slice(e.selectionStart, e.selectionEnd)}`; });
  ok(!/\[/.test(await at()), 'away from a blank, Tab goes to the next field', await at());
  await p.click('[data-fill-next]');
  ok(/\[/.test(await at()), 'the button goes on from there', await at());
  await p.keyboard.press('Escape');
  ok(await p.locator('.fill-bar').isHidden(), 'Esc stops');
});
await step('phone', async () => {
  const m = await open(ALICE, { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await m.goto(origin + '/app/document/template/letter');
  await m.click('[data-template-action=use]');
  await m.waitForURL('**/app/document/*');
  await m.waitForSelector('.fill-bar:not([hidden])');
  const b = await m.locator('.fill-bar').boundingBox();
  ok(b.x >= 0 && b.x + b.width <= 390, 'bar fits a phone', JSON.stringify(b));
  await shot(m, 'i5-phone');
  ok(!m.errors.length, 'no errors on a phone', m.errors);
});

ok(!p.errors.length, 'no page errors', p.errors);
await finish();
