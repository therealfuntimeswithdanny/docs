// Everyone's mouse pointer in a document and a spreadsheet: on the same thing
// for each person, for viewers too, and the switches to hide them.
import { alice, at, bob, carol, openTogether, until } from './live-setup.mjs';
import { ALICE, BOB, db, finish, key, live, ok, shot, step } from './harness.mjs';
import { toggleCursors } from './live-decks-setup.mjs';
import { cell, ready, SHEETS } from './live-sheets-setup.mjs';

const settings = (did) => db.space.get(key(did, 'cc.coffeencode.docs.settings', 'self'));
const arrow = (page, did) => page.locator(`[data-pointer="${did}"]`);
const seen = (page, did) => arrow(page, did).locator('svg').isVisible();
// How far someone's arrow is from a spot in something, across and down it.
const off = async (page, did, target, x, y) => {
  const [tip, box] = [await arrow(page, did).boundingBox(), await target(page).boundingBox()];
  return tip && box ? Math.hypot(tip.x - box.x - x * box.width, tip.y - box.y - y * box.height) : 9999;
};
const point = async (page, target, x, y) => {
  const box = await target(page).boundingBox();
  await page.mouse.move(box.x + x * box.width - 8, box.y + y * box.height - 4);
  await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 3 });
};

await step('in a document', async () => {
  await openTogether('Beach plan');
  await bob.locator('.ProseMirror > p').last().click();
  await bob.keyboard.press('End');
  await bob.keyboard.press('Enter');
  await bob.keyboard.type('And some bags too, please.');
  await alice.setViewportSize({ width: 900, height: 700 });
  await carol.goto(at.file);
  const bags = (page) => page.locator('.ProseMirror > p, .group-file__page p').filter({ hasText: 'bags' }).last();
  await until(async () => await bags(alice).isVisible() && await bags(carol).isVisible(), 'all have it open');
  await point(bob, bags, 0.2, 0.5);
  for (const page of [alice, carol]) await until(async () => await seen(page, BOB) && await off(page, BOB, bags, 0.2, 0.5) < 8, 'his pointer is on the same line');
  await shot(alice, 'live-pointers-document');
  await alice.locator('.ProseMirror > p').first().click();
  await alice.keyboard.press('Home');
  for (let i = 0; i < 3; i += 1) await alice.keyboard.press('Enter');
  for (const page of [alice, carol]) await until(async () => await off(page, BOB, bags, 0.2, 0.5) < 8, 'and stays on it as lines are added above');
  ok(await alice.locator('.ProseMirror .live-pointers').count() === 0, 'it is no part of the document');
});

await step('hiding them', async () => {
  await toggleCursors(alice, 'others');
  await until(async () => !await seen(alice, BOB), 'she hides everyone\'s');
  ok(await seen(carol, BOB) && await bob.locator('.live-cursor').count() === 1, 'which changes nothing for the others');
  await toggleCursors(bob, 'mine');
  await until(async () => !await seen(carol, BOB), 'he hides his own');
  await bob.locator('.ProseMirror > p').last().click();
  await until(async () => await alice.locator('.live-cursor').count() === 1, 'where he writes still shows');
  await until(() => settings(ALICE).hideCursors && settings(BOB).hideMyCursor, 'each is kept for their account');
  await Promise.all([alice.reload(), bob.reload()]);
  for (const page of [alice, bob]) await page.waitForSelector('.ProseMirror', { timeout: 15000 });
  await alice.click('[data-cursors]');
  ok(!await alice.locator('[data-cursors-switch="others"]').isChecked() && await alice.locator('[data-cursors-switch="mine"]').isChecked(), 'and the next time');
  await alice.keyboard.press('Escape');
});

await step('in a spreadsheet, with the same choice', async () => {
  const [group] = [...db.group.keys()].filter((k) => k.includes('|cc.coffeencode.drive.group|'));
  const now = '2026-12-20T10:00:00.000Z';
  db.group.set(group.replace(/\|cc\.coffeencode\.drive\.group\|.*$/, `|${SHEETS}|3lbudgetbudge`), { createdAt: now, updatedAt: now, title: 'Costs', workbook: { tabs: [{ id: 'one', name: 'Costs', cells: { A1: { v: 'Gloves' }, D9: { v: 'here' } } }] } });
  const file = `${at.group.replace(/\/$/, '')}/sheet/3lbudgetbudge`;
  await Promise.all([alice, bob, carol].map((page) => page.goto(file).then(() => ready(page))));
  const spot = (page) => cell(page, 'D9');
  await point(bob, spot, 0.5, 0.5);
  await alice.waitForTimeout(600);
  ok(!await seen(alice, BOB).catch(() => false), 'still hidden here');
  await toggleCursors(alice, 'others');
  await toggleCursors(bob, 'mine');
  await point(bob, spot, 0.5, 0.5);
  for (const page of [alice, carol]) await until(async () => await seen(page, BOB) && await off(page, BOB, spot, 0.5, 0.5) < 8, 'his pointer is on the same cell');
  await shot(alice, 'live-pointers-sheet');
  await alice.locator('.sheet-grid td[data-r]').first().hover();
  await alice.mouse.wheel(0, 60);
  await until(async () => await off(alice, BOB, spot, 0.5, 0.5) < 8, 'and stays there as she scrolls');
  await toggleCursors(alice, 'viewers');
  await until(async () => !await seen(carol, BOB), 'viewers no longer see it once the owner says so');
  await point(bob, spot, 0.3, 0.5);
  await until(async () => await off(alice, BOB, spot, 0.3, 0.5) < 8, 'editors still do');
  ok(!await seen(carol, BOB), 'and it does not come back for viewers');
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
