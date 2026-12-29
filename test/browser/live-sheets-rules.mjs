// Protected cells, a spreadsheet too large to save, the hours running out, and
// editing one at a time.
import { addPerson, alice, at, bob, limit, makeGroup, until, used } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, shot, step } from './harness.mjs';
import { cell, confirm, context, copies, line, menu, pick, ready, shows, tabs, type } from './live-sheets-setup.mjs';

for (const did of [ALICE, BOB, CAROL]) db.space.set(key(did, 'cc.coffeencode.docs.settings', 'self'), { features: ['groups', 'sheets', ...(did === ALICE ? ['liveEditing'] : [])], updatedAt: '2026-12-20T10:00:00.000Z' });
const rkey = () => at.file.split('/').pop();
const says = (page, words) => until(async () => words.test(await line(page)), `it says “${words.source}”`);
const editorOpen = (page) => page.locator('.sheet-cell-editor').isVisible();

await step('protecting cells', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await alice.goto(at.group);
  await alice.getByRole('button', { name: 'New spreadsheet' }).click();
  await ready(alice);
  at.file = alice.url().split('?')[0];
  for (const [name, value] of [['A1', 'Item'], ['B1', 'Cost'], ['A2', 'Gloves'], ['B2', '12'], ['A3', 'Bags'], ['B3', '8']]) await type(alice, name, value);
  await until(() => copies(rkey()).length, 'saved');
  await bob.goto(at.file);
  await ready(bob);
  await pick(alice, 'A1');
  await alice.keyboard.press('Shift+ArrowRight');
  await context(alice, cell(alice, 'B1'), 'Protect these cells');
  await says(alice, /Protected A1:B1\. Only you can change those cells\./);
  await until(async () => await bob.locator('.sheet-grid td.is-locked').count() === 2, 'they are marked for everyone');
  ok((await cell(bob, 'A1').getAttribute('title')).includes('Only @alice.test can change these cells'), 'with who can change them', await cell(bob, 'A1').getAttribute('title'));
  await pick(bob, 'A1');
  await bob.keyboard.type('x');
  await says(bob, /Those cells are protected\. Only @alice\.test can change them\./);
  ok(!await editorOpen(bob) && await shows(bob, 'A1') === 'Item', 'typing there does nothing');
  await pick(bob, 'A1');
  await bob.keyboard.press('Shift+ArrowDown');
  await bob.keyboard.press('Delete');
  await bob.waitForTimeout(400);
  ok(await shows(bob, 'A2') === 'Gloves' && await shows(alice, 'A2') === 'Gloves', 'nor clearing them along with others');
  await context(bob, cell(bob, 'B2'), 'Sort A → Z');
  await type(bob, 'C1', 'mine');
  await until(async () => await shows(alice, 'C1') === 'mine', 'next to them is fine');
  ok(await shows(alice, 'A1') === 'Item', 'and sorting didn\'t move them');
  await bob.locator('.doc-menubar').getByText('Data', { exact: true }).click();
  ok(await bob.locator('.doc-menu__item', { hasText: 'Protect' }).count() === 0, 'others don\'t have the menu for it');
  await bob.keyboard.press('Escape');
  await context(bob, cell(bob, 'A1'), 'Insert row above');
  await until(async () => await shows(alice, 'A2') === 'Item' && /is-locked/.test(await cell(alice, 'A2').getAttribute('class')), 'a row above moves them along, still protected');
  await type(alice, 'A2', 'What');
  await until(async () => await shows(bob, 'A2') === 'What', 'whoever protected them can change them');
  await shot(bob, 'live-sheets-protected');
});

await step('protected while someone is typing there', async () => {
  await pick(bob, 'D5');
  await bob.keyboard.type('too late');
  await pick(alice, 'D5');
  await menu(alice, 'Data', 'Protect these cells');
  await until(async () => /is-locked/.test(await cell(bob, 'D5').getAttribute('class')), 'it is protected');
  await bob.keyboard.press('Enter');
  await says(bob, /are protected/);
  ok(await shows(bob, 'D5') === '' && await shows(alice, 'D5') === '', 'it isn\'t kept');
  await pick(alice, 'D5');
  await menu(alice, 'Data', 'Protect these cells');
  await until(async () => !/is-locked/.test(await cell(bob, 'D5').getAttribute('class') ?? ''), 'the same item takes it off again');
  await type(bob, 'D5', 'in time');
  await until(async () => await shows(alice, 'D5') === 'in time', 'and then it can be written in');
});

await step('protecting a whole sheet', async () => {
  await context(alice, alice.locator('.sheet-tab').first(), 'Protect sheet');
  await until(() => bob.locator('.sheet-tab .sheet-tab__lock').isVisible(), 'its tab has a lock');
  await pick(bob, 'E8');
  await bob.keyboard.type('x');
  await says(bob, /This sheet is protected\. Only @alice\.test can change it\./);
  await bob.locator('.sheet-tab').first().dblclick();
  await bob.locator('dialog[open] input').fill('Mine now');
  await confirm(bob, 'Rename');
  await bob.waitForTimeout(400);
  ok((await tabs(alice))[0] === (await tabs(bob))[0] && (await tabs(bob))[0] !== 'Mine now', 'nor can its name be changed');
  await bob.click('[data-action="addTab"]');
  await until(async () => (await tabs(alice)).length === 2, 'others can still add their own');
  await context(alice, alice.locator('.sheet-tab').first(), 'Protect sheet');
  await until(async () => !await bob.locator('.sheet-tab .sheet-tab__lock').count(), 'and it comes off');
  await bob.locator('.sheet-tab').first().click();
});

await step('more than can be saved', async () => {
  await pick(bob, 'F1');
  await bob.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', Array.from({ length: 16_000 }, (_, i) => `row ${i} ${'x'.repeat(180)}`).join('\n'));
    document.querySelector('[data-sheet-grid]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await says(bob, /too large to save/);
  ok(await shows(bob, 'F1') === '' && await shows(alice, 'F1') === '', 'is refused before the others get it');
  await type(bob, 'F1', 'small');
  await until(async () => await shows(alice, 'F1') === 'small', 'and the rest goes on');
});

await step('the hours run out while it is open', async () => {
  await type(bob, 'F2', 'last words');
  await pick(bob, 'F1');
  // Keys pressed the moment it starts to stop, while the last save is being made.
  await bob.evaluate(() => {
    const watch = new MutationObserver(() => {
      if (!document.querySelector('.is-ended') || window.duringStop) return;
      watch.disconnect();
      const press = (key) => document.querySelector('[data-sheet-grid]').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      press('Delete');
      press('x');
      window.duringStop = { status: document.querySelector('[data-doc-status]').textContent, over: Boolean(document.querySelector('.live-ended')), open: Boolean(document.querySelector('.sheet-cell-editor')?.checkVisibility()), cell: document.querySelector('.sheet-grid td[data-r="0"][data-c="5"]').textContent };
    });
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await used(ALICE, 6);
  await limit(ALICE, 6);
  await until(async () => await alice.locator('.live-ended').count() === 1 && await bob.locator('.live-ended').count() === 1, 'both are told', 40000);
  ok(/one person edits at a time/.test(await alice.locator('.live-ended').textContent()), 'what happens now', await alice.locator('.live-ended').textContent());
  await until(() => copies(rkey())[0].workbook.tabs[0].cells.F2?.v === 'last words', 'everything was saved');
  const during = await bob.evaluate(() => window.duringStop);
  ok(during && !during.over && !during.open && during.cell === 'small' && copies(rkey())[0].workbook.tabs[0].cells.F1?.v === 'small', 'nothing can be changed while it is being saved', during);
  await pick(bob, 'F3');
  await bob.keyboard.type('x');
  ok(!await editorOpen(bob), 'and nothing can be typed that would be lost');
});

await step('one at a time, protected cells stay protected', async () => {
  await alice.goto(at.group);
  await bob.goto(at.file);
  await ready(bob);
  await bob.waitForSelector('.sheet-formula');
  ok(await bob.locator('.live-face').count() === 0, 'on their own');
  await pick(bob, 'A2');
  await bob.keyboard.type('x');
  await says(bob, /are protected/);
  await pick(bob, 'A2');
  await bob.keyboard.press('Delete');
  await says(bob, /are protected/);
  await type(bob, 'F3', 'alone');
  await until(() => copies(rkey())[0].workbook.tabs[0].cells.F3?.v === 'alone', 'the rest is saved');
  ok(copies(rkey())[0].workbook.tabs[0].cells.A2.v === 'What' && copies(rkey())[0].workbook.tabs[0].locks.length === 1, 'with what is protected as it was');
  await bob.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(bob, 'F3') === '', 'undo works as ever');
});

for (const page of [alice, bob]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
