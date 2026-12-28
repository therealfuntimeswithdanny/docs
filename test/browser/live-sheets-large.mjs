// A spreadsheet of nearly 3 MB edited together, through the real Worker: how it
// gets to the others, to someone who comes later, and to the saved copy.
import { addPerson, alice, at, bob, carol, makeGroup, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, step } from './harness.mjs';
import { copies, cell, line, ready, shows, type } from './live-sheets-setup.mjs';

for (const did of [ALICE, BOB, CAROL]) {
  const k = key(did, 'cc.coffeencode.docs.settings', 'self');
  db.space.set(k, { ...db.space.get(k), features: ['groups', 'sheets', ...(did === ALICE ? ['liveEditing'] : [])] });
}
for (const page of [alice, bob, carol]) page.setDefaultTimeout(20_000);
const rkey = () => at.file.split('/').pop();
const ROWS = 30_000;
const csv = Array.from({ length: ROWS }, (_, r) => (r === ROWS - 1 ? 'end,of,the,file' : `2026-${String(1 + (r % 12)).padStart(2, '0')}-11,Item ${(r * 7919) % 9973},${((r * 104729) % 99991) / 100},${['Ana', 'Ben', 'Chidi'][r % 3]}`)).join('\n');
const go = async (page, name) => { const box = page.locator('[data-sheet-name-box]'); await box.fill(name); await box.press('Enter'); await cell(page, name).waitFor(); };

await step('one imports it, and the other gets all of it', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await addPerson('carol.test', /^Viewer/);
  await alice.goto(at.group);
  await alice.getByRole('button', { name: 'New spreadsheet' }).click();
  await ready(alice);
  at.file = alice.url().split('?')[0];
  await type(alice, 'A1', 'x');
  await until(() => copies(rkey()).length, 'it starts small');
  await bob.goto(at.file);
  await ready(bob);
  await alice.locator('[data-sheet-import-file]').setInputFiles({ name: 'Ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await until(async () => await bob.locator('.sheet-tab').count() === 2, 'the other has the new sheet');
  await bob.locator('.sheet-tab').nth(1).click();
  await go(bob, `D${ROWS}`);
  await until(async () => await shows(bob, `D${ROWS}`) === 'file', 'down to the last row');
  await go(bob, 'F1');
  await type(bob, 'F1', 'from bob');
  await until(async () => await shows(alice, 'F1') === 'from bob', 'and can change it');
});

await step('it is saved, and someone else opens it', async () => {
  await until(() => typeof copies(rkey())[0]?.workbook.packed === 'string', 'compressed, in one record', await line(alice));
  ok(JSON.stringify(copies(rkey())[0]).length < 1_000_000, 'that an account takes');
  await carol.goto(at.file);
  await ready(carol);
  await carol.locator('.sheet-tab').nth(1).click();
  await until(async () => await shows(carol, 'F1') === 'from bob', 'they see the same');
  await type(alice, 'F2', 'to carol');
  await until(async () => await shows(carol, 'F2') === 'to carol', 'and what happens next');
  await bob.reload();
  await ready(bob);
  await bob.locator('.sheet-tab').nth(1).click();
  await until(async () => await shows(bob, 'F2') === 'to carol', 'as does whoever comes back');
});

await step('typing where to go while others change things', async () => {
  const box = bob.locator('[data-sheet-name-box]');
  await box.fill('C77');
  await type(alice, 'F3', 'meanwhile');
  await until(async () => await shows(bob, 'F3') === 'meanwhile', 'a change arrives');
  ok(await box.inputValue() === 'C77', 'and leaves it alone', await box.inputValue());
  await box.press('Enter');
  await cell(bob, 'C77').waitFor();
  ok(await box.inputValue() === 'C77' && await cell(bob, 'C77').evaluate((td) => td.classList.contains('is-active')), 'then it goes there');
  await box.fill('zz');
  await box.press('Escape');
  ok(await box.inputValue() === 'C77', 'Escape puts back where it is');
});

await step('undoing the import', async () => {
  await alice.locator('[data-sheet-grid]').focus();
  for (let i = 0; i < 4 && await alice.locator('.sheet-tab').count() > 1; i += 1) { await alice.keyboard.press('Control+z'); await alice.waitForTimeout(400); }
  await until(async () => await bob.locator('.sheet-tab').count() === 1 && await shows(bob, 'A1') === 'x', 'takes it out for everyone');
});

ok(![alice, bob, carol].some((page) => page.errors.length), 'no errors', [alice, bob, carol].flatMap((page) => page.errors));
await live.worker.stop();
await finish();
