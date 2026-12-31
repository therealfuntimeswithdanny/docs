// Two people and a filter: both see the same rows, and what one does in the
// middle of it doesn't undo or hide what the other is doing.
import { addPerson, alice, at, bob, makeGroup, until } from './live-setup.mjs';
import { ALICE, BOB, db, finish, key, live, ok, step } from './harness.mjs';
import { cell, context, copies, menu, ready, shows, type } from './live-sheets-setup.mjs';

for (const did of [ALICE, BOB]) {
  const k = key(did, 'cc.coffeencode.docs.settings', 'self');
  db.space.set(k, { ...db.space.get(k), features: ['groups', 'sheets'] });
}
const rkey = () => at.file.split('/').pop();
const heads = (page) => page.locator('.sheet-grid [data-row-head]').evaluateAll((all) => all.slice(0, 5).map((th) => th.textContent).join());

await step('one filters, and the other sees it', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await alice.goto(at.group);
  await alice.getByRole('button', { name: 'New spreadsheet' }).click();
  await ready(alice);
  at.file = alice.url().split('?')[0];
  for (const [name, value] of [['A1', 'Name'], ['B1', 'City'], ['A2', 'Ada'], ['B2', 'Leeds'], ['A3', 'Bo'], ['B3', 'York'], ['A4', 'Cy'], ['B4', 'Leeds']]) await type(alice, name, value);
  await until(() => copies(rkey()).length, 'saved');
  await bob.goto(at.file);
  await ready(bob);
  await cell(alice, 'A2').click();
  await menu(alice, 'Data', 'Filter');
  await until(async () => await bob.locator('[data-filter]').count() === 2, 'the buttons');
  await alice.click('[data-filter="1"]');
  await alice.locator('.filter-menu__value', { hasText: 'York' }).click();
  await alice.click('.filter-menu >> text=Apply');
  for (const page of [alice, bob]) await until(async () => await heads(page) === '1,2,4,5,6', 'the same rows');
});
await step('while it changes around it', async () => {
  await context(bob, cell(bob, 'A1'), 'Insert row above');
  for (const page of [alice, bob]) await until(async () => await heads(page) === '1,2,3,5,6', 'a row above it');
  // A change of the other's doesn't take away the row someone is writing in.
  await cell(alice, 'A3').dblclick();
  await alice.keyboard.type('!');
  await type(bob, 'B3', 'York');
  await until(async () => await shows(alice, 'B3') === 'York', 'written by the other');
  ok(await alice.locator('.sheet-cell-editor').isVisible() && (await heads(alice)).startsWith('1,2,3,5'), 'the row stays', await heads(alice));
  await alice.keyboard.press('Enter');
  await until(async () => await shows(bob, 'A3') === 'Ada!', 'and what was typed gets there');
});
await step('undoing it', async () => {
  await menu(bob, 'Data', 'Show all the rows');
  for (const page of [alice, bob]) await until(async () => await heads(page) === '1,2,3,4,5', 'all of them');
  await bob.keyboard.press('Control+z');
  await until(async () => (await heads(alice)).startsWith('1,2,5'), 'back, as it is now');
  await until(() => copies(rkey())[0].workbook.tabs[0].filter?.cells === 'A2:B5', 'saved where it is', copies(rkey())[0]?.workbook.tabs[0].filter);
});
await step('a list and colors', async () => {
  await menu(alice, 'Data', 'Show all the rows');
  await cell(alice, 'B3').click();
  await menu(alice, 'Data', 'Dropdown list');
  await alice.fill('[data-rules-cells]', 'B3:B5'); await alice.fill('[data-rules-items]', 'Leeds\nYork\nHull');
  // Typing in a box here isn't undone by what the other does.
  await context(bob, cell(bob, 'A1'), 'Insert row above');
  await until(async () => await shows(alice, 'A3') === 'Name', 'a row above while it’s open');
  ok(await alice.inputValue('[data-rules-items]') === 'Leeds\nYork\nHull', 'nothing typed is lost');
  await alice.fill('[data-rules-cells]', 'B4:B6'); await alice.click('dialog[data-rules] >> text=Save');
  await until(async () => await bob.locator('[data-pick]').count() >= 2, 'the other has the list');
  await cell(bob, 'B4').click(); await bob.keyboard.press('Alt+ArrowDown'); await bob.click('.pick-menu >> text=Hull');
  await until(async () => await shows(alice, 'B4') === 'Hull', 'and picks from it');
  await cell(bob, 'A4').click(); await menu(bob, 'Format', 'Conditional formatting');
  await bob.fill('[data-rules-cells]', 'A4:B6'); await bob.selectOption('[data-rules-op]', 'has'); await bob.fill('[data-rules-a]', 'hull'); await bob.click('dialog[data-rules] >> text=Save'); await bob.click('dialog[data-rules] >> text=Close');
  await until(async () => await cell(alice, 'B4').evaluate((el) => getComputedStyle(el).backgroundColor) === 'rgb(252, 232, 230)', 'and the colors');
  await until(() => Object.keys(copies(rkey())[0].workbook.tabs[0].rules ?? {}).length === 2, 'saved');
});
await step('picking from a list while someone else works', async () => {
  const open = () => alice.locator('.pick-menu').count();
  await cell(alice, 'B5').click(); await alice.keyboard.press('Alt+ArrowDown');
  ok(await open() === 1, 'the list is open');
  await type(bob, 'D1', 'busy');
  await until(async () => await shows(alice, 'D1') === 'busy', 'the other types elsewhere');
  await alice.waitForTimeout(200);
  ok(await open() === 1, 'and it stays open');
  await alice.click('.pick-menu >> text=York', { timeout: 3000 });
  await until(async () => await shows(bob, 'B5') === 'York', 'to pick from');
  await cell(alice, 'B5').click(); await alice.keyboard.press('Alt+ArrowDown');
  await context(bob, cell(bob, 'A2'), 'Insert row above');
  await until(async () => await shows(alice, 'B6') === 'York', 'the cell moves down');
  await alice.waitForTimeout(200);
  ok(await open() === 0, 'and its list closes');
});
ok(!alice.errors.length && !bob.errors.length, 'no errors', [alice.errors, bob.errors]);
await live.worker.stop();
await finish();
