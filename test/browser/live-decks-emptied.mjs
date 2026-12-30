// Two people who each delete one of the last two slides at the same moment
// leave a presentation with none. It still opens, for them and for others.
import { alice, bob, makeGroup, addPerson, at as site, until } from './live-setup.mjs';
import { ALICE, BOB, db, finish, key, live, ok, step } from './harness.mjs';
import { beach, copies, DECK, ready, slides } from './live-decks-setup.mjs';

const old = '2026-12-20T10:00:00.000Z', FILE = '3lbeachbeach3';
for (const did of [ALICE, BOB]) db.space.set(key(did, 'cc.coffeencode.docs.settings', 'self'), { features: ['groups', 'decks'], updatedAt: old });

await step('both of the last two slides deleted at once', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  const [group] = [...db.group.keys()].filter((k) => k.includes('|cc.coffeencode.drive.group|'));
  db.group.set(group.replace(/\|cc\.coffeencode\.drive\.group\|.*$/, `|${DECK}|${FILE}`), { createdAt: old, updatedAt: old, title: 'Beach cleanup', deck: { ...beach, theme: { ...beach.theme, name: 'Sand', colors: { ...beach.theme.colors, bg: '#fff3d6' } } } });
  const file = `${site.group.replace(/\/$/, '')}/deck/${FILE}`;
  await Promise.all([alice, bob].map((page) => page.goto(file).then(() => ready(page))));
  await until(async () => await alice.locator('[data-live-people] .live-face').count() === 1, 'they are both there');
  await alice.locator('.deck-film__card').nth(0).click();
  await bob.locator('.deck-film__card').nth(1).click();
  await Promise.all([alice, bob].map((page) => page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })))));
  for (const page of [alice, bob]) await until(async () => await slides(page) === 0, 'no slides are left');
  await until(() => copies(FILE)[0]?.updatedAt !== old && !(copies(FILE)[0].deck.slides ?? []).length, 'and that is saved');
});

await step('opened again', async () => {
  await alice.reload();
  await ready(alice);
  ok(true, 'it opens while the other one has it open');
  await alice.keyboard.press('Control+m');
  for (const page of [alice, bob]) await until(async () => await slides(page) === 1, 'and a slide can be added');
});

for (const page of [alice, bob]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
