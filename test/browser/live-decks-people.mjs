// One presentation shared with people by their handles: moving it, their lists,
// a public link, and deleting it.
import { alice, bob, carol, dialog, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, origin, priv, shot, step } from './harness.mjs';
import { add, REF, SETTINGS, status } from './live-documents-setup.mjs';
import { at, beach, copies, DECK, drag, ready, slides, spot, words } from './live-decks-setup.mjs';

const VERSION = 'cc.coffeencode.drive.deckVersion';
const old = '2026-12-20T10:00:00.000Z', FILE = '3lbeachbeach2';
for (const [did, features] of [[ALICE, ['liveEditing', 'decks']], [BOB, []], [CAROL, ['decks']]]) db.space.set(key(did, SETTINGS, 'self'), { features, updatedAt: old });
db.space.set(key(ALICE, DECK, FILE), { createdAt: old, updatedAt: old, title: 'Beach cleanup', folder: '3lfolderfolde', deck: beach });
for (const n of ['a', 'b']) db.space.set(key(ALICE, VERSION, `3lversionver${n}`), { deck: FILE, createdAt: old, kind: 'auto', title: 'Beach cleanup', content: beach });
const own = `${origin}/app/decks/${FILE}`;
let shared = '';
const share = async (page) => { await page.click('.doc-bar [data-action=share]'); await page.waitForSelector('[data-share-dialog][open]'); };

await step('adding the first person moves it', async () => {
  await alice.goto(own);
  await ready(alice);
  await drag(alice, [1350, 650], [1350, 850]);
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await shot(alice, 'live-decks-share');
  await add(alice, 'bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  shared = alice.url().split('?')[0];
  await ready(alice);
  await until(async () => await alice.locator('[data-share-dialog][open] .share-people .share-person').count() === 1, 'and the dialog goes on from there');
  const [moved] = copies(FILE);
  ok(Math.abs(moved.deck.slides[0].items[2].y - 700) < 15 && !moved.folder && !priv(ALICE, DECK).length, 'what was just moved came along, and the private copy is gone');
  ok([...db.group.keys()].filter((k) => k.includes(`|${VERSION}|3lversionver`)).length === 2, 'with its versions');
  const [{ value: ref }] = priv(ALICE, REF);
  ok(ref.folder === '3lfolderfolde' && ref.kind === 'deck', 'her list has it in its folder, as a presentation', ref);
  await add(alice, 'carol.test', 'viewer');
  await until(async () => /can (read|see|view) it now/.test(await status(alice)), 'a viewer is added without leaving the page');
  await alice.keyboard.press('Escape');
});

await step('they hear about it, and work on it together', async () => {
  await bob.goto(`${origin}/app`);
  await bob.locator('[data-bell]').click();
  await bob.locator('.bell__item', { hasText: '@alice.test shared “Beach cleanup” with you.' }).locator('a').click();
  await bob.waitForURL(shared);
  await ready(bob);
  await carol.goto(shared);
  await until(async () => await carol.locator('.deck-view__slide').count() === 2, 'the viewer sees it');
  ok(await bob.locator('.doc-bar [data-action=share]').count() === 0 || !await bob.locator('.doc-bar [data-action=share]').isVisible(), 'only its owner can share it');
  const before = await spot(alice, 'box');
  await drag(bob, [500, 620], [700, 620]);
  await until(async () => Math.abs((await spot(alice, 'box')).x - before.x - 200) < 15, 'she sees what he moves');
  await until(() => Math.abs(copies(FILE)[0].deck.slides[0].items[1].x - 500) < 15, 'it is saved');
  ok(await words(bob, 'head') === 'Beach cleanup' && await slides(bob) === 2, 'the rest is as it was');
});

await step('it is in everyone\'s files', async () => {
  await until(() => priv(BOB, REF).length === 1 && priv(CAROL, REF).length === 1 && priv(BOB, REF)[0].value.kind === 'deck', 'opening it put it in their lists');
  const list = await carol.context().newPage();
  await list.goto(`${origin}/app/decks`);
  const item = list.locator('.doc-list__item', { hasText: 'Beach cleanup' });
  await until(async () => /Shared by @alice\.test/.test(await item.innerText().catch(() => '')), 'under Decks, with who shared it');
  await item.locator('[data-copy]').click();
  await until(() => priv(CAROL, DECK).some((d) => d.value.title === 'Copy of Beach cleanup' && d.value.deck.slides.length === 2), 'and they can make a copy of their own');
  await list.close();
  const hers = await alice.context().newPage();
  await hers.goto(own);
  await hers.waitForURL(shared, { timeout: 15000 });
  await ready(hers);
  ok(await words(hers, 'head') === 'Beach cleanup', 'its old address still opens it');
  await hers.close();
});

await step('deleting it ends it for everyone', async () => {
  const list = await alice.context().newPage();
  await list.goto(`${origin}/app/decks`);
  await list.locator('.doc-list__item', { hasText: 'Shared by you' }).locator('[data-delete]').click();
  await dialog(list).getByRole('button', { name: 'Delete' }).click();
  await until(() => !priv(ALICE, REF).length && !copies(FILE).length, 'it leaves her list, with every copy');
  await until(async () => (await bob.locator('.live-ended').innerText().catch(() => '')).includes('This presentation was deleted'), 'whoever has it open is told');
  await list.close();
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
