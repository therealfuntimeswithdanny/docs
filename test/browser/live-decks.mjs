// Building a presentation together: writing in the same box, moving things,
// notes, undo, everyone's mouse pointer, and following along while someone
// presents.
import { alice, at as site, bob, carol, dialog, makeGroup, addPerson, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, shot, step } from './harness.mjs';
import { at, beach, copies, DECK, drag, item, line, menu, pointing, ready, slides, spot, toggleCursors, words } from './live-decks-setup.mjs';

const old = '2026-12-20T10:00:00.000Z', FILE = '3lbeachbeach2';
for (const did of [ALICE, BOB, CAROL]) db.space.set(key(did, 'cc.coffeencode.docs.settings', 'self'), { features: did === ALICE ? ['groups', 'liveEditing', 'decks'] : ['groups', 'decks'], updatedAt: old });
const all = [alice, bob];
let file = '';

await step('opened together', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await addPerson('carol.test', /^Viewer/);
  const [group] = [...db.group.keys()].filter((k) => k.includes('|cc.coffeencode.drive.group|'));
  db.group.set(group.replace(/\|cc\.coffeencode\.drive\.group\|.*$/, `|${DECK}|${FILE}`), { createdAt: old, updatedAt: old, title: 'Beach cleanup', deck: beach });
  file = `${site.group.replace(/\/$/, '')}/deck/${FILE}`;
  await Promise.all([alice.goto(file).then(() => ready(alice)), bob.goto(file).then(() => ready(bob)), carol.goto(file)]);
  for (const page of all) await until(async () => await page.locator('[data-live-people] .live-face').count() === 2, 'both others are shown at the top');
  await until(async () => await carol.locator('.deck-view__slide').count() === 2, 'the viewer sees every slide');
  ok(await carol.locator('.doc-toolbar').count() === 0, 'with no editor');
});

await step('writing in the same box', async () => {
  await alice.mouse.dblclick(...await at(alice, 900, 180));
  await bob.mouse.dblclick(...await at(bob, 900, 180));
  // ProseMirror takes a jump to the start right after a click for the browser's.
  await alice.waitForTimeout(300);
  await alice.keyboard.press('Home');
  await bob.keyboard.press('End');
  await Promise.all([alice.keyboard.type('Our ', { delay: 50 }), bob.keyboard.type(' in May', { delay: 50 })]);
  for (const page of all) await until(async () => await words(page, 'head') === 'Our Beach cleanup in May', 'both have what the two typed', 8000);
  await until(async () => await alice.locator(`[data-person-caret="${BOB}"]`).count() === 1, 'and she sees his text cursor');
  await shot(alice, 'live-decks-writing');
  // Long enough to be undone on its own.
  await alice.waitForTimeout(700);
  await alice.keyboard.type('own ');
  await until(async () => await words(bob, 'head') === 'Our own Beach cleanup in May', 'her cursor stayed where it was');
  await until(async () => (await carol.locator('.deck-view__slide').first().innerText()).replace(/\s+/g, ' ').includes('Our own Beach cleanup in May'), 'the viewer reads along');
  await alice.keyboard.press('Control+z');
  await until(async () => !(await words(alice, 'head')).includes('own'), 'undo takes back her own words');
  ok((await words(alice, 'head')).includes('in May'), 'and leaves his', await words(alice, 'head'));
  for (const page of all) { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }
});

await step('moving and coloring the same shape', async () => {
  await bob.mouse.click(...await at(bob, 1350, 650));
  await until(async () => await alice.locator(`[data-person="${BOB}"]`).count() === 1, 'she sees what he selected');
  const before = await spot(alice, 'other');
  await Promise.all([
    drag(alice, [1350, 650], [1350, 850]),
    (async () => { await bob.click('.doc-toolbar [data-action="fillColor"]'); await bob.locator('.deck-popover button').nth(5).click(); })(),
  ]);
  await until(async () => Math.abs((await spot(bob, 'other')).y - before.y - 200) < 15, 'he sees it where she put it');
  await until(() => { const [saved] = copies(FILE); const it = saved?.deck.slides[0].items.find((one) => one.id === 'other'); return it && Math.abs(it.y - 700) < 15 && it.fill.color !== 'a3'; }, 'and both changes are saved');
  await alice.keyboard.press('Escape');
  await bob.keyboard.press('Escape');
});

await step('slides and notes', async () => {
  await bob.locator('.deck-film__card').nth(1).click();
  await until(async () => await alice.locator('.deck-film__card').nth(1).locator('.deck-film__people i').count() === 1, 'a dot shows which slide he has open');
  await alice.locator('[data-live-people] button').first().click();
  await until(async () => await alice.locator('.deck-film__card.is-current').getAttribute('data-id') === 'end', 'his picture goes there');
  await alice.locator('[data-deck-notes-text]').click();
  await bob.locator('[data-deck-notes-text]').click();
  await alice.keyboard.type('Say thanks. ');
  await until(async () => await bob.locator('[data-deck-notes-text]').inputValue() === 'Say thanks. ', 'he sees her note');
  await bob.keyboard.press('End');
  await Promise.all([alice.keyboard.type('Then coffee.', { delay: 30 }), (async () => { await bob.locator('[data-deck-notes-text]').press('Home'); await bob.keyboard.type('First: ', { delay: 30 }); })()]);
  for (const page of all) await until(async () => await page.locator('[data-deck-notes-text]').inputValue() === 'First: Say thanks. Then coffee.', 'notes are put together too', 8000);
  await menu(bob, 'Slide', 'Duplicate');
  await until(async () => await slides(alice) === 3 && await carol.locator('.deck-view__slide').count() === 3, 'a slide he adds is there for everyone');
  await bob.locator('.deck-film').press('Control+z');
  await until(async () => await slides(alice) === 2, 'and gone again');
});

await step('mouse pointers', async () => {
  for (const page of all) await page.locator('.deck-film__card').first().click();
  await alice.setViewportSize({ width: 1100, height: 760 });
  const where = async (page) => { const tip = await page.locator(`[data-pointer="${BOB}"]`).boundingBox(); const [x, y] = await at(page, 1000, 400); return tip && Math.hypot(tip.x - x, tip.y - y); };
  await bob.mouse.move(...await at(bob, 990, 390));
  await bob.mouse.move(...await at(bob, 1000, 400), { steps: 4 });
  await until(async () => await pointing(alice, BOB) && await where(alice) < 6, 'his is on the same spot of the slide, in a window of another size');
  await until(() => pointing(carol, BOB), 'the viewer sees it too');
  await shot(alice, 'live-decks-pointer');
  await shot(carol, 'live-decks-viewer');
  await toggleCursors(alice, 'others');
  await until(async () => !await pointing(alice, BOB), 'she can hide everyone else\'s');
  ok(await pointing(carol, BOB), 'only for herself');
  await until(() => db.space.get(key(ALICE, 'cc.coffeencode.docs.settings', 'self')).hideCursors === true, 'and that is kept in her settings');
  await toggleCursors(alice, 'others');
  await until(() => pointing(alice, BOB), 'and show them again');
  await toggleCursors(bob, 'mine');
  await until(async () => !await pointing(alice, BOB) && !await pointing(carol, BOB), 'he can hide his own from everyone');
  await toggleCursors(bob, 'mine');
  const wiggle = async () => { await bob.mouse.move(...await at(bob, 900 + Math.random() * 200, 420), { steps: 3 }); };
  await wiggle();
  await until(() => pointing(alice, BOB), 'and show it again');
  // The one whose group it is decides what viewers see.
  await bob.click('[data-cursors]');
  ok(await bob.locator('[data-cursors-switch="viewers"]').count() === 0, 'he can\'t decide for viewers');
  await bob.keyboard.press('Escape');
  await carol.click('[data-cursors]');
  ok(await carol.locator('[data-cursors-switch]').count() === 1, 'a viewer only has the switch for what they see');
  await carol.keyboard.press('Escape');
  await alice.click('[data-cursors]');
  await shot(alice, 'live-decks-cursors');
  await alice.keyboard.press('Escape');
  await toggleCursors(alice, 'viewers');
  await until(async () => !await pointing(carol, BOB), 'she can keep them from viewers');
  await wiggle();
  await until(() => pointing(alice, BOB), 'and still sees them herself');
  await alice.waitForTimeout(500);
  ok(!await pointing(carol, BOB), 'nothing about them reaches a viewer any more');
  ok([...db.group].some(([k, v]) => k.includes('|cc.coffeencode.drive.group|') && v.hideCursors === true), 'it is kept with the group');
});

await step('following along', async () => {
  const showing = (page) => page.locator('.deck-show.is-following');
  const count = (page) => showing(page).locator('.deck-show__count').textContent();
  await bob.locator('.deck-canvas').press('Control+F5');
  await bob.locator('.deck-show').waitFor();
  for (const page of [alice, carol]) await until(() => page.locator(`[data-presenting="${BOB}"]`).isVisible(), 'the others hear that he is presenting, pointers or not');
  await shot(alice, 'live-decks-follow-button');
  for (const page of [alice, carol]) { await page.locator(`[data-presenting="${BOB}"] button`, { hasText: 'Follow' }).click(); await showing(page).waitFor(); }
  const box = (page) => page.locator('.deck-show .deck-stage [data-id="box"]').last().evaluate((el) => { const s = getComputedStyle(el); return s.visibility !== 'hidden' && Number(s.opacity) > 0.9; });
  ok(!await box(alice), 'what comes in on a click isn\'t there yet');
  await bob.keyboard.press('ArrowRight');
  for (const page of [alice, carol]) await until(() => box(page), 'his click plays for them');
  await alice.keyboard.press('ArrowRight');
  ok(await count(alice) === '1 / 2', 'they only look on');
  await bob.keyboard.press('l');
  await bob.mouse.move(600, 400);
  await bob.mouse.move(640, 420, { steps: 5 });
  const lit = (page) => page.locator('.deck-show__laser').evaluate((canvas) => canvas.width > 0 && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 200));
  for (const page of [alice, carol]) await until(() => lit(page), 'they see his laser pointer');
  await shot(alice, 'live-decks-following');
  await bob.keyboard.press('d');
  await bob.mouse.move(500, 300); await bob.mouse.down(); await bob.mouse.move(700, 350, { steps: 6 }); await bob.mouse.up();
  for (const page of [alice, carol]) await until(async () => await page.locator('.deck-show .deck-stage svg path[stroke="#e5383b"]').count() === 1, 'and what he draws');
  await carol.locator('.deck-show__stop').click();
  await until(async () => await carol.locator('.deck-show').count() === 0 && await carol.locator(`[data-presenting="${BOB}"]`).isVisible(), 'anyone can stop, and start again');
  await bob.keyboard.press('Escape');
  await bob.keyboard.press('ArrowRight');
  await until(async () => await count(alice) === '2 / 2', 'the next slide comes for those still following');
  await bob.keyboard.press('Escape');
  await until(async () => await alice.locator('.deck-show').count() === 0 && await carol.locator('[data-presenting]').count() === 0, 'it ends for everyone when he stops');
  await dialog(bob).getByRole('button', { name: 'Discard' }).click();
});

await step('saved, and opened again', async () => {
  await until(async () => copies(FILE)[0].deck.slides[1].notes === 'First: Say thanks. Then coffee.', 'the notes are saved');
  await alice.reload();
  await ready(alice);
  ok(await words(alice, 'head') === 'Our Beach cleanup in May', 'she opens it as it was', await words(alice, 'head'));
  await alice.locator('[data-deck-title]').fill('Beach day');
  await alice.keyboard.press('Enter');
  await until(async () => await bob.locator('[data-deck-title]').inputValue() === 'Beach day', 'a new name is there for the other');
  ok(await item(bob, 'bye').isVisible() && !/couldn|failed/i.test(await line(bob)), 'and nothing went wrong', await line(bob));
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
