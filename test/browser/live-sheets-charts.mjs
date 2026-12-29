// Two people and a chart: both changing it, its cells changing, and one of them
// taking it away while the other has it open.
import { addPerson, alice, at, bob, carol, makeGroup, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, step } from './harness.mjs';
import { cell, context, copies, menu, ready, shows, type } from './live-sheets-setup.mjs';

for (const did of [ALICE, BOB, CAROL]) {
  const k = key(did, 'cc.coffeencode.docs.settings', 'self');
  db.space.set(k, { ...db.space.get(k), features: ['groups', 'sheets', ...(did === ALICE ? ['liveEditing'] : [])] });
}
const rkey = () => at.file.split('/').pop();
const chart = (page) => page.locator('.sheet-chart');
const says = (page) => chart(page).first().getAttribute('aria-label');
const saved = () => Object.values(copies(rkey())[0]?.workbook.tabs[0].charts ?? {});

await step('one makes it, and the other has it too', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await addPerson('carol.test', /^Viewer/);
  await alice.goto(at.group);
  await alice.getByRole('button', { name: 'New spreadsheet' }).click();
  await ready(alice);
  at.file = alice.url().split('?')[0];
  for (const [name, value] of [['A1', 'Fruit'], ['B1', 'Sold'], ['A2', 'Pears'], ['B2', '12'], ['A3', 'Figs'], ['B3', '30']]) await type(alice, name, value);
  await until(() => copies(rkey()).length, 'saved');
  await bob.goto(at.file);
  await ready(bob);
  await carol.goto(at.file);
  await ready(carol);
  await menu(alice, 'Insert', 'Chart');
  for (const page of [bob, carol]) await until(async () => await chart(page).count() === 1 && /^Column chart of Sold, 2 values, from A1:B3/.test(await says(page)), 'there it is');
  ok(await chart(bob).getAttribute('role') !== 'img' && await chart(carol).getAttribute('role') === 'img', 'only those who edit can change it');
});

await step('both change it at once', async () => {
  await chart(bob).click();
  await bob.keyboard.press('Enter');
  await bob.locator('[data-chart-title]').waitFor();
  await alice.fill('[data-chart-title]', 'Fruit sold');
  await bob.locator('[data-chart-kinds] label', { hasText: 'Bar' }).click();
  await until(async () => await alice.locator('[data-chart-kinds] input:checked').inputValue() === 'bar', 'the kind, while the other is typing');
  ok(await alice.locator('[data-chart-title]').evaluate((el) => el === document.activeElement && el.value) === 'Fruit sold', 'who keeps what they typed, and the keyboard');
  await alice.keyboard.press('Enter');
  for (const page of [alice, bob, carol]) await until(async () => /^Fruit sold\. Bar chart/.test(await says(page)), 'title from one, kind from the other');
  ok(await bob.locator('[data-chart-title]').inputValue() === 'Fruit sold', 'in the panel too');
  await context(bob, cell(bob, 'A2'), 'Insert row above');
  await until(async () => await shows(alice, 'A3') === 'Pears' && await alice.locator('[data-chart-cells]').inputValue() === 'A1:B4', 'a row added in its cells');
  await until(() => saved().length === 1 && saved()[0].cells === 'A1:B4' && saved()[0].title === 'Fruit sold' && saved()[0].kind === 'bar', 'saved');
});

await step('one takes it away while the other has it open', async () => {
  await alice.locator('[data-chart-delete]').click();
  await until(async () => await chart(bob).count() === 0 && await chart(carol).count() === 0, 'gone for everyone');
  ok(await bob.locator('[data-chart-panel]').isHidden(), 'and so is the panel');
  await alice.locator('[data-sheet-grid]').focus();
  await alice.keyboard.press('Control+z');
  await until(async () => await chart(bob).count() === 1 && /^Fruit sold\. Bar chart/.test(await says(bob)), 'undo brings it back');
});

ok(![alice, bob, carol].some((page) => page.errors.length), 'no errors', [alice, bob, carol].flatMap((page) => page.errors));
await live.worker.stop();
await finish();
