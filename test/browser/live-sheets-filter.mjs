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
ok(!alice.errors.length && !bob.errors.length, 'no errors', [alice.errors, bob.errors]);
await live.worker.stop();
await finish();
