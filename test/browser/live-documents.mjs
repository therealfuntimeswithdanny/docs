// Sharing one of your own documents with people, and editing it together: from
// the Share dialog.
import { alice, bob, carol, dialog, DOCS, has, limit, text, typeAtEnd, until, used } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, origin, priv, pub, shot, step } from './harness.mjs';
import { add, all, at, editorOn, newest, old, REF, share, SHARE, pasteImage, SETTINGS, slowUploads, status, VERSION } from './live-documents-setup.mjs';

// Everyone has it, so Settings only has their hours.
const card = (page) => page.locator('#live-hours');
const settingsOf = async (page) => { await page.goto(`${origin}/app/settings`); await page.locator('[data-feature-card="groups"]').waitFor(); await page.waitForTimeout(600); };

await step('Settings shows everyone their hours, with nothing to turn on', async () => {
  await used(ALICE, 1.25);
  await settingsOf(alice);
  await card(alice).getByText('1.2 of 6 hours used this month').waitFor();
  const next = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  ok((await card(alice).innerText()).includes(`Starts again on ${next}.`), 'and when they start again', await card(alice).innerText());
  ok(!await alice.locator('[data-feature="liveEditing"], .settings-feature:has-text("Live editing")').count() && !db.space.get(key(ALICE, SETTINGS, 'self')).features.includes('liveEditing'), 'there is no switch, and she never used one');
  await settingsOf(bob);
  await card(bob).getByText('0 of 6 hours used this month').waitFor();
  ok(!await bob.locator('[data-live-manage]').isVisible() && await alice.locator('[data-live-manage]').isVisible(), 'only whoever runs the site has the link to manage it');
});

await step('asking for more hours', async () => {
  await used(BOB, 6);
  await settingsOf(bob);
  await card(bob).getByText('used all your hours').waitFor();
  await card(bob).getByRole('button', { name: 'Ask for more hours' }).click();
  await card(bob).getByLabel('Hours a month').fill('6');
  await card(bob).getByRole('button', { name: 'Send request' }).click();
  ok(await card(bob).getByLabel('Hours a month').evaluate((input) => input.validity.rangeUnderflow), 'it has to be more than they have');
  await card(bob).getByLabel('Hours a month').fill('20');
  await card(bob).getByLabel('What for?').fill('Our book club writes together on Sundays.');
  await card(bob).scrollIntoViewIfNeeded();
  await shot(bob, 'live-settings-ask');
  await card(bob).getByRole('button', { name: 'Send request' }).click();
  await card(bob).getByText('You asked for 20 hours a month').waitFor();
  ok(!await card(bob).locator('form').isVisible() && await card(bob).getByRole('button', { name: 'Change your request' }).isVisible(), 'and can be changed');
  await card(bob).scrollIntoViewIfNeeded();
  await shot(bob, 'live-settings');
  await settingsOf(alice);
  await alice.getByText('(1 waiting)').waitFor();
  await limit(BOB, 20);
  await settingsOf(bob);
  await card(bob).getByText('6 of 20 hours used this month').waitFor();
  ok(!/You asked|used all/.test(await card(bob).innerText()), 'the answer shows as more hours');
  await bob.goto(`${origin}/app/document/3lbobbobbobbo`);
  await editorOn(bob);
  await share(bob);
  await bob.waitForTimeout(600);
  ok(await bob.locator('[data-share-people]').isVisible() && await bob.locator('[data-share-access]').isVisible(), 'he can share with people, or by link');
  await bob.keyboard.press('Escape');
});

await step('sharing it with someone by handle', async () => {
  await alice.goto(at.own);
  await editorOn(alice);
  await typeAtEnd(alice, ' Typed just before.');
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await add(alice, '@Bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  at.shared = alice.url().split('?')[0];
  await editorOn(alice);
  await alice.waitForSelector('[data-share-dialog][open]');
  await until(async () => await alice.locator('.share-people .share-person').count() === 1, 'the dialog goes on with who has it');
  await shot(alice, 'live-share-people');
  ok(await has(alice, 'Typed just before.'), 'with everything typed so far', await text(alice));
  ok(!priv(ALICE, DOCS).length && !priv(ALICE, VERSION).length, 'it moved out of the private space', priv(ALICE, DOCS).length);
  const [moved] = all();
  ok(!moved.folder && !newest().includes('TAKEN OUT'), 'without the folder, or text taken out before', Object.keys(moved));
  ok([...db.group.keys()].filter((k) => k.includes(`|${VERSION}|3lversionver`)).length === 3, 'with its versions');
  ok(priv(ALICE, REF)[0]?.value.folder === '3lfolderfolde', 'the folder is kept in her list', priv(ALICE, REF)[0]);
  ok([...db.members].filter(([, people]) => people.has(BOB)).length === 1, 'he was let into that document only');
  await alice.keyboard.press('Escape');
});

await step('both write at once, and a viewer reads along', async () => {
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await add(alice, 'carol.test', 'viewer');
  await until(async () => /can read it now/.test(await status(alice)), 'a viewer is added without leaving the page');
  await alice.keyboard.press('Escape');
  await Promise.all([bob.goto(at.shared), carol.goto(at.shared)]);
  await editorOn(bob);
  // From the same spot: neither ends up inside the other's words.
  for (const page of [alice, bob]) await typeAtEnd(page, '');
  await Promise.all([alice.keyboard.type(' From Alice.'), bob.keyboard.type(' From Bob.')]);
  await until(async () => await text(alice) === await text(bob) && await has(alice, 'From Alice.') && await has(alice, 'From Bob.'), 'both have both');
  await until(async () => (await carol.locator('.group-file__page').innerText()).includes('From Bob.'), 'the viewer sees it');
  ok(!await bob.locator('.doc-bar__share[data-action=share]').isVisible(), 'only its owner can share it');
  await until(() => newest().includes('From Bob.') && newest().includes('From Alice.'), 'it is saved');
});

await step('it is in everyone\'s files', async () => {
  await until(() => priv(BOB, REF).length === 1 && priv(CAROL, REF).length === 1, 'opening it put it in their lists');
  const list = await alice.context().newPage();
  await list.goto(`${origin}/app/docs`);
  await until(async () => (await list.locator('.doc-list__item').allInnerTexts()).some((t) => t.includes('Beach plan') && t.includes('Shared by you') && t.includes('Coast')), 'Alice has it, in its folder');
  await list.locator('[data-home-search]').fill('Bob');
  await until(async () => await list.locator('.doc-list__item').count() === 1, 'and can search what others wrote');
  await list.close();
  const theirs = await bob.context().newPage();
  await theirs.goto(`${origin}/app/docs`);
  await until(async () => (await theirs.locator('.doc-list__item').allInnerTexts()).some((t) => t.includes('Beach plan') && t.includes('Shared by @alice.test')), 'Bob has it, with who shared it');
  const item = theirs.locator('.doc-list__item', { hasText: 'Beach plan' });
  await item.locator('[data-copy]').click();
  await until(() => priv(BOB, DOCS).some((d) => d.value.title === 'Copy of Beach plan'), 'and can make a copy of their own');
  ok(await item.first().locator('[data-delete]').getAttribute('title') !== null, 'and take it off the list');
  await shot(theirs, 'live-shared-list');
  await theirs.close();
});

await step('its old address still opens it', async () => {
  const old = await alice.context().newPage();
  await old.goto(at.own);
  await old.waitForURL(at.shared, { timeout: 15000 });
  await editorOn(old);
  ok(await has(old, 'From Bob.'), 'as it is now');
  // When that can't be looked up, it isn't taken for a new document.
  await old.route('**/com.atproto.space.getRecord**groupRef**', (route) => route.abort());
  await old.goto(at.own);
  await until(() => old.locator('[data-doc-gate]').isVisible(), 'and says so when it can\'t be found');
  await old.close();
  ok(!priv(ALICE, DOCS).length, 'and no blank one is made');
});

await step('its public link keeps up with what others write', async () => {
  db.blobs = new Map();
  await share(alice);
  await alice.locator('[data-share-access]').selectOption('link');
  await alice.click('[data-share-confirm-button]');
  await until(() => pub(ALICE, SHARE).length === 1, 'it can have one');
  await alice.keyboard.press('Escape');
  await pasteImage(bob);
  // Whoever saves, only Alice's account can write the public copy.
  await until(() => /\$link/.test(JSON.stringify(pub(ALICE, SHARE)[0]?.value.document)), 'with an image Bob added');
  await alice.goto(`${origin}/app`);
  await typeAtEnd(bob, ' While she was away.');
  await until(() => newest().includes('While she was away.'), 'Bob saves it while she is away');
  ok(!JSON.stringify(pub(ALICE, SHARE)).includes('While she was away.'), 'the public copy waits for her');
  await alice.goto(at.shared);
  await editorOn(alice);
  await until(() => JSON.stringify(pub(ALICE, SHARE)).includes('While she was away.'), 'and catches up when she opens it');
});

await step('folder and tags are each person\'s own', async () => {
  await alice.click('[data-doc-folder]');
  await alice.getByText('No folder', { exact: false }).first().click();
  await until(() => !priv(ALICE, REF)[0].value.folder, 'she takes it out of the folder');
  ok(!newest().includes('3lfolderfolde') && !priv(BOB, REF)[0].value.folder, 'only in her list');
});

await step('downloading it', async () => {
  const there = alice.url();
  await alice.locator('.doc-menubar').getByText('File', { exact: true }).click();
  const [file] = await Promise.all([alice.waitForEvent('download'), alice.getByRole('menuitem', { name: /^Download as Markdown/ }).click()]);
  const title = (await alice.title()).split(/ [—–|·-] /)[0];
  ok(/\.md$/.test(file.suggestedFilename()) && !/^[0-9a-f]{8}-/.test(file.suggestedFilename()), `it is saved by its name`, `${file.suggestedFilename()} for ${title}`);
  await alice.waitForTimeout(3500);
  ok(alice.url() === there, 'without leaving the page', alice.url());
  await typeAtEnd(bob, ' Still here');
  await until(async () => (await text(alice)).includes('Still here'), 'or the others');
});

await step('turning the link off while the public copy is being written', async () => {
  // Bob saves, so Alice's page copies his image before it publishes.
  const uploads = await slowUploads(alice);
  await pasteImage(bob, 1);
  await uploads.started;
  await share(alice);
  await alice.locator('[data-share-access]').selectOption('restricted');
  await until(() => !pub(ALICE, SHARE).length, 'it is off');
  await alice.waitForTimeout(2500);
  ok(!pub(ALICE, SHARE).length, 'and stays off');
  await uploads.stop();
});

await step('deleting it while the public copy is being written', async () => {
  await alice.locator('[data-share-access]').selectOption('link');
  await alice.click('[data-share-confirm-button]');
  await until(() => pub(ALICE, SHARE).length === 1, 'it has a link again');
  await alice.keyboard.press('Escape');
  const uploads = await slowUploads(alice);
  await pasteImage(bob, 2);
  await uploads.started;
  await alice.locator('.doc-menubar').getByText('File', { exact: true }).click();
  await alice.getByRole('menuitem', { name: /^Delete/ }).click();
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await alice.waitForURL(/\/app\/?$/, { timeout: 15000 });
  await alice.waitForTimeout(2500);
  ok(!pub(ALICE, SHARE).length && !priv(ALICE, REF).length, 'nothing public is left', pub(ALICE, SHARE).length);
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
