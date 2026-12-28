// Building a form together when things go wrong: lost connections, reloading,
// running out of hours, and one person at a time after that.
import { alice, bob, dialog, limit, until } from './live-setup.mjs';
import { ALICE, BOB, db, finish, key, live, ok, origin, priv, shot, step } from './harness.mjs';
import { add, SETTINGS } from './live-documents-setup.mjs';
import { addPicture, card, copies, FORM, line, options, ready, seesPicture, title, titles } from './live-forms-setup.mjs';

const old = '2026-12-20T10:00:00.000Z', F = '3lcleanupsign';
for (const [did, features] of [[ALICE, ['liveEditing', 'forms']], [BOB, []]]) db.space.set(key(did, SETTINGS, 'self'), { features, updatedAt: old });
db.space.set(key(ALICE, FORM, F), {
  createdAt: old, updatedAt: old, title: 'Cleanup sign-up', description: '',
  items: [{ id: 'name', type: 'short', title: 'Your name' }, { id: 'beach', type: 'choice', title: 'Which beach?', options: ['North', 'South'] }],
  settings: { accepting: true },
});
let shared = '';
const cut = () => { live.down = true; for (const s of live.sockets) s.cut(); };
const both = async (check, what) => { for (const page of [alice, bob]) await until(() => check(page), what); };

await step('two people in a form', async () => {
  await alice.goto(`${origin}/app/forms/${F}`);
  await ready(alice);
  await alice.click('[data-form-people]');
  await add(alice, 'bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  shared = alice.url().split('?')[0];
  await ready(alice);
  await until(async () => await alice.locator('dialog[open] .share-people .share-person').count() === 1, 'it is shared');
  await alice.keyboard.press('Escape');
  await bob.goto(shared);
  await ready(bob);
  await both(async (page) => await page.locator('[data-live-people] .live-face').count() === 1, 'both are in it');
});
if (!shared) { await live.worker.stop(); await finish(); process.exit(1); }

await step('losing the connection, and going on', async () => {
  cut();
  await title(alice, 'name').fill('Your full name');
  await card(bob, 'beach').locator('.form-edit-option__input').last().click();
  await bob.keyboard.press('Enter');
  await bob.keyboard.type('Harbour');
  await until(async () => /Not connected/.test(await line(alice)), 'it says so');
  ok(await title(bob, 'name').inputValue() === 'Your name', 'nothing gets through');
  live.down = false;
  await both(async (page) => await title(page, 'name').inputValue() === 'Your full name' && (await options(page, 'beach')).join() === 'North,South,Harbour', 'both changes come together');
  await until(() => copies(F)[0].items[0].title === 'Your full name' && copies(F)[0].items[1].options.length === 3, 'and are saved');
});

await step('reloading while cut off', async () => {
  cut();
  await title(bob, 'name').fill('Your name, please');
  await addPicture(bob);
  await until(() => seesPicture(bob, '.form-items'), 'he adds a picture too');
  await bob.waitForTimeout(1300);
  live.down = false;
  await bob.reload();
  await ready(bob);
  await both(async (page) => await title(page, 'name').inputValue() === 'Your name, please' && (await titles(page)).length === 3, 'what never arrived goes back in, for both');
  await until(() => seesPicture(alice, '.form-items'), 'and she can see the picture');
  await until(() => copies(F)[0].items.length === 3, 'it is saved');
});

await step('nothing is put over what someone did since', async () => {
  await bob.context().setOffline(true);
  for (const s of live.sockets) if (s.who === BOB) s.cut();
  await title(bob, 'name').fill('LATE WORDS');
  await bob.waitForTimeout(1300);
  await title(alice, 'beach').fill('Which beach is closest?');
  await until(() => copies(F)[0].items.some((item) => item.title === 'Which beach is closest?'), 'she goes on');
  await bob.context().setOffline(false);
  await bob.evaluate(() => window.stop());
  await bob.goto(shared);
  await ready(bob);
  await until(async () => (await titles(bob)).includes('LATE WORDS') || await bob.getByRole('button', { name: 'Save as a copy' }).count(), 'it goes in, or he is offered a copy');
  await both(async (page) => await title(page, 'beach').inputValue() === 'Which beach is closest?', 'and hers stays');
});

await step('running out of hours with both in it', async () => {
  await title(alice, 'beach').fill('Last words');
  await limit(ALICE, 0);
  await both((page) => page.locator('.live-ended').isVisible(), 'it stops for both, and says why');
  await shot(alice, 'live-forms-ended');
  ok(await title(alice, 'beach').evaluate((field) => { field.focus(); return document.activeElement !== field; }), 'nothing more can be typed into it');
  await until(() => copies(F)[0].items.some((item) => item.title === 'Last words'), 'what was typed last is saved');
});

await step('then one at a time', async () => {
  await alice.reload();
  await ready(alice);
  await title(alice, 'beach').fill('On my own');
  await until(() => copies(F)[0].items.some((item) => item.title === 'On my own'), 'she can still edit it');
  await bob.reload();
  await bob.waitForSelector('.group-file__form [data-item="beach"]');
  await until(async () => /@alice\.test is editing/.test(await bob.locator('.group-file__banner').innerText()), 'he reads it meanwhile');
  await until(() => seesPicture(bob, '.group-file__form'), 'pictures and all');
  await shot(bob, 'live-forms-reading');
  // Someone's newer copy that she doesn't have, as after a lapsed lock.
  const [{ who: _who, ...latest }] = copies(F);
  const space = [...db.group.keys()].find((k) => k.endsWith(`|${FORM}|${F}`)).split('|')[0];
  db.group.set(`${space}|${BOB}|${FORM}|${F}`, { ...latest, title: 'Changed by Bob', updatedAt: new Date(Date.now() + 1000).toISOString() });
  await title(alice, 'beach').fill('Not over his');
  await alice.locator('[data-form-conflict]').waitFor({ timeout: 15000 });
  ok(copies(F)[0].title === 'Changed by Bob', 'a newer copy is never saved over');
  await alice.click('[data-conflict-keep]');
  await alice.waitForURL(/\/app\/forms\//, { timeout: 15000 });
  await until(() => priv(ALICE, FORM).some(({ value }) => !value.group && value.items.some((item) => item.title === 'Not over his')), 'hers can be kept as a form of her own');
});
for (const [name, page] of [['Alice', alice], ['Bob', bob]]) ok(!page.errors.length, `no errors for ${name}`, page.errors);
await live.worker.stop();
await finish();
