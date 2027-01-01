// Two people building the same form at once: typing, adding, moving and
// deleting blocks, with everyone's mouse pointer on the form.
import { alice, bob, carol, dialog, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, origin, priv, shot, step } from './harness.mjs';
import { add, REF, SETTINGS } from './live-documents-setup.mjs';
import { card, copies, FORM, line, options, pointer, pointing, pointsAt, ready, title, titles, toggleCursors } from './live-forms-setup.mjs';

const old = '2026-12-20T10:00:00.000Z', F = '3lcleanupsign';
// Bob has nothing turned on, like most people who are sent one.
for (const [did, features] of [[ALICE, ['forms']], [BOB, []], [CAROL, []]]) db.space.set(key(did, SETTINGS, 'self'), { features, updatedAt: old });
db.space.set(key(ALICE, FORM, F), {
  createdAt: old, updatedAt: old, title: 'Cleanup sign-up', description: 'Saturday at ten.', folder: '3lfolderfolde',
  items: [
    { id: 'name', type: 'short', title: 'Your name', required: true },
    { id: 'beach', type: 'choice', title: 'Which beach?', options: ['North', 'South'], required: true },
    { id: 'notes', type: 'paragraph', title: 'Anything else?' },
  ],
  settings: { accepting: true, confirmation: 'See you there.' },
});
let shared = '';

await step('sharing a form moves it', async () => {
  await alice.goto(`${origin}/app/forms/${F}`);
  await ready(alice);
  await title(alice, 'notes').fill('Anything we should know?');
  await alice.click('[data-form-people]');
  await alice.waitForSelector('[data-share-add]');
  await shot(alice, 'live-forms-share');
  await add(alice, 'bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  shared = alice.url().split('?')[0];
  await ready(alice);
  await until(async () => await alice.locator('dialog[open] .share-people .share-person').count() === 1, 'and the dialog goes on from there');
  const [moved] = copies(F);
  ok(moved.items[2].title === 'Anything we should know?' && moved.owner === ALICE && !moved.folder, 'what was just typed came along', moved);
  const [{ value: left }] = priv(ALICE, FORM);
  ok(left.group.owner === ALICE && left.group.shared && !left.items.length && !left.description, 'only a pointer is left of her own', left);
  ok(priv(ALICE, REF)[0].value.kind === 'form' && priv(ALICE, REF)[0].value.folder === '3lfolderfolde', 'her list has it, in its folder');
  await add(alice, 'carol.test', 'viewer');
  await until(async () => await alice.locator('dialog[open] .share-people .share-person').count() === 2, 'a viewer is added too');
  await alice.keyboard.press('Escape');
});

// Nothing after this works without it.
if (!shared) { console.log(alice.errors, await alice.locator('body').innerText()); await live.worker.stop(); await finish(); process.exit(1); }

await step('both open it', async () => {
  await bob.goto(shared);
  await ready(bob);
  await carol.goto(shared);
  await carol.waitForSelector('.group-file__form [data-item="beach"]');
  for (const page of [alice, bob]) await until(async () => await page.locator('[data-live-people] .live-face').count() === 2, 'each sees the others at the top');
  ok(!await bob.locator('[data-form-people]').isVisible(), 'only its owner can share it');
});

await step('they type in the same question', async () => {
  await title(alice, 'name').click();
  await alice.keyboard.press('End');
  await title(bob, 'name').click();
  await bob.keyboard.press('Home');
  await Promise.all([alice.keyboard.type(' and surname', { delay: 40 }), bob.keyboard.type('Tell us: ', { delay: 40 })]);
  for (const page of [alice, bob]) await until(async () => await title(page, 'name').inputValue() === 'Tell us: Your name and surname', 'both have all of it, letter by letter');
  await until(async () => (await carol.locator('[data-item="name"] h3').textContent()).startsWith('Tell us: Your name and surname'), 'and someone viewing sees it');
  ok(await alice.evaluate(() => document.activeElement.selectionStart === document.activeElement.value.length), 'her cursor stays where she was typing');
  ok(await bob.evaluate(() => document.activeElement.selectionStart === 'Tell us: '.length), 'and so does his');
  await until(async () => (await alice.locator(`[data-pointer-field="${BOB}"]`).isVisible()) && (await alice.locator(`[data-pointer-field="${BOB}"] span`).textContent()).includes('Bob'), 'the question he is typing in is outlined, with his name');
});

await step('mouse pointers', async () => {
  await alice.setViewportSize({ width: 1024, height: 800 });
  const box = await card(bob, 'beach').boundingBox();
  await bob.mouse.move(box.x + 5, box.y + 5);
  await bob.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25, { steps: 5 });
  const near = (at) => at?.item === 'beach' && Math.abs(at.x - 0.5) < 0.03 && Math.abs(at.y - 0.25) < 0.06;
  await until(async () => near(await pointsAt(alice, BOB)), 'his mouse is on the same spot of the same question, in a window of another size');
  await until(async () => near(await pointsAt(carol, BOB)) || (await pointsAt(carol, BOB))?.item === 'beach', 'someone viewing sees it as well');
  ok((await pointer(alice, BOB).innerText()).includes('Bob'), 'with his name');
  await shot(alice, 'live-forms-pointer');
  await alice.evaluate(() => window.scrollTo(0, 120));
  await until(async () => near(await pointsAt(alice, BOB)), 'it stays there when she scrolls');
  const sent = live.sockets.size;
  await toggleCursors(bob, 'mine');
  await bob.mouse.move(box.x + 60, box.y + 40);
  await until(async () => !await pointing(alice, BOB), 'he can hide it');
  await toggleCursors(bob, 'mine');
  await bob.mouse.move(box.x + 90, box.y + 40);
  await until(async () => await pointing(alice, BOB), 'and show it again');
  ok(sent === live.sockets.size, 'over the same connection');
  await alice.setViewportSize({ width: 1280, height: 860 });
});

await step('blocks', async () => {
  // Each does something to the form at the same moment.
  await title(alice, 'notes').click();
  await alice.keyboard.press('End');
  await Promise.all([
    alice.keyboard.type(' Allergies?', { delay: 40 }),
    (async () => {
      await card(bob, 'beach').locator('.form-edit-option__input').last().click();
      await bob.keyboard.press('Enter');
      await bob.keyboard.type('Harbour', { delay: 30 });
    })(),
  ]);
  for (const page of [alice, bob]) {
    await until(async () => (await options(page, 'beach')).join() === 'North,South,Harbour', 'an option someone adds is there for both');
    await until(async () => await title(page, 'notes').inputValue() === 'Anything we should know? Allergies?', 'and what the other typed meanwhile');
  }
  ok(await alice.evaluate(() => document.activeElement.closest('[data-item]')?.dataset.item === 'notes'), 'she is still in her question');

  // Dragged by its handle, as the other sees it.
  const handle = card(bob, 'notes').locator('.form-item__drag');
  await card(bob, 'notes').hover();
  const from = await handle.boundingBox(), to = await card(bob, 'name').boundingBox();
  await bob.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await bob.mouse.down();
  await bob.mouse.move(from.x + 10, from.y - 40, { steps: 6 });
  await until(async () => /is moving/.test(await pointer(alice, BOB).innerText()), 'dragging a block says so');
  await shot(alice, 'live-forms-dragging');
  await alice.keyboard.type('!');
  await bob.mouse.move(to.x + 30, to.y + 4, { steps: 8 });
  await bob.mouse.up();
  for (const page of [alice, bob]) await until(async () => (await titles(page)).join('|') === 'Anything we should know? Allergies?!|Tell us: Your name and surname|Which beach?', 'it moves for both, with what was typed while it was dragged');
  ok(await alice.evaluate(() => document.activeElement.closest('[data-item]')?.dataset.item === 'notes'), 'she is still typing in it, where it is now');

  await card(alice, 'beach').click();
  await card(alice, 'beach').locator('[data-remove], [data-delete]').first().click();
  await until(async () => (await titles(bob)).length === 2, 'a question deleted by one is gone for the other');
});

// Nobody else has a rule until something in it is chosen.
await step('a rule one of them is still writing', async () => {
  const rule = alice.locator('#form-logic .logic-rule.is-open');
  await card(alice, 'name').click();
  await card(alice, 'name').locator('[data-item-logic]').click();
  await until(async () => await rule.count() === 1, 'she starts a rule');
  await title(bob, 'notes').fill('Anything we should know? Pets?');
  await until(async () => /Pets\?$/.test(await title(alice, 'notes').inputValue()), 'he types a question meanwhile');
  ok(await rule.count() === 1, 'her rule is still there, and open');
  await rule.locator('[data-logic-target]').selectOption({ index: 1 });
  await until(() => copies(F)[0]?.settings.logic?.rules.length === 1, 'what she chooses in it is saved for both');
  await title(bob, 'notes').fill('Anything we should know? Pets? Kids?');
  await until(async () => /Kids\?$/.test(await title(alice, 'notes').inputValue()), 'he types on');
  ok(await rule.count() === 1, 'it stays, now that they both have it');
  await rule.locator('[data-logic-delete]').click();
  await until(() => !copies(F)[0]?.settings.logic?.rules?.length, 'deleted, it is gone for both');
  await alice.click('[data-logic-close]');
  await title(bob, 'notes').fill('Anything we should know? Allergies?!');
  await until(async () => await title(alice, 'notes').inputValue() === 'Anything we should know? Allergies?!', 'and he takes his words back');
});

await step('settings and the look', async () => {
  await bob.click('[data-form-tab="settings"]');
  await until(async () => !await pointing(alice, BOB), 'he is not on this tab any more');
  await bob.locator('[data-setting-text="submitLabel"]').fill('Sign me up');
  await alice.click('[data-form-tab="settings"]');
  await until(async () => await alice.locator('[data-setting-text="submitLabel"]').inputValue() === 'Sign me up', 'settings reach the other');
  await alice.click('[data-form-tab="questions"]');
  await alice.locator('[data-live-people] button', { hasText: /^B/i }).click();
  await until(async () => await alice.locator('[data-form-panel="settings"]').isVisible(), 'clicking his face goes to where he is');
});

await step('it saves', async () => {
  await until(() => copies(F)[0]?.items.length === 2 && copies(F)[0].settings.submitLabel === 'Sign me up', 'one of them saves it for both');
  await until(async () => /^Saved/.test(await line(alice)) && /^Saved/.test(await line(bob)), 'and it says so to each');
  await alice.reload();
  await ready(alice);
  ok((await titles(alice)).join('|') === 'Anything we should know? Allergies?!|Tell us: Your name and surname', 'opened again, it is all there');
});
for (const [name, page] of [['Alice', alice], ['Bob', bob], ['Carol', carol]]) ok(!page.errors.length, `no errors for ${name}`, page.errors);
await live.worker.stop();
await finish();
