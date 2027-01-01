// Groups with two people: making one, adding someone, one editing while the
// other reads, moving a file in, and roles.

import { ALICE, BOB, CAROL, db, finish, fromMenu, key, ok, open, origin, priv, shot, step } from './harness.mjs';

const settings = { features: ['groups', 'sheets', 'forms', 'templates'], updatedAt: '2026-12-20T10:00:00.000Z' };
for (const did of [ALICE, BOB]) db.space.set(key(did, 'cc.coffeencode.docs.settings', 'self'), settings);
db.space.set(key(ALICE, 'cc.coffeencode.docs.document', '3mine'), {
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', title: 'Old notes',
  document: { $type: 'pub.leaflet.content', pages: [] },
});

const alice = await open(ALICE);
const bob = await open(BOB);
for (const page of [alice, bob]) {
  await page.context().route('https://public.api.bsky.app/**resolveHandle**', (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { did: BOB } }));
}
const dialog = (page) => page.locator('dialog[open]').last();
const groupDocs = () => [...db.group].filter(([k]) => k.includes('|cc.coffeencode.docs.document|'));
let group, file;

await step('make a group and add someone', async () => {
  await alice.goto(`${origin}/app/groups`);
  // The button is in the page's HTML, and works once the page has loaded.
  await alice.getByText('not in any groups yet').waitFor();
  await alice.click('[data-group-new]');
  await dialog(alice).locator('input').fill('Coast crew');
  await dialog(alice).getByRole('button', { name: 'Create' }).click();
  await alice.waitForURL(/\/app\/groups\/did:/);
  group = alice.url();
  await alice.click('[data-group-tab="people"]');
  await alice.getByRole('button', { name: 'Add a person' }).click();
  await dialog(alice).locator('input').fill('@bob.test');
  await dialog(alice).locator('button[type=submit]').click();
  await dialog(alice).getByRole('button', { name: /^Editor/ }).click();
  await dialog(alice).getByText('Send them this link').waitFor();
  await alice.keyboard.press('Escape');
  await alice.getByText('@bob.test').waitFor();
  ok([...db.members.values()][0].get(BOB)?.write === true, 'an editor can write');
  await shot(alice, 'groups-people');
});

await step('one person edits, the other reads', async () => {
  await alice.click('[data-group-tab="files"]');
  await fromMenu(alice, 'new', 'document');
  await alice.waitForSelector('.ProseMirror');
  file = alice.url().split('?')[0];
  await alice.locator('.ProseMirror h1').first().click();
  await alice.keyboard.type('Beach plan');
  await alice.keyboard.press('Enter');
  await alice.keyboard.type('Bring gloves.');
  for (let i = 0; i < 80 && !JSON.stringify(groupDocs()).includes('Bring gloves'); i++) await alice.waitForTimeout(250);
  ok(JSON.stringify(groupDocs()).includes('Bring gloves'), 'the editor saves to the group', [...db.group.keys()]);
  ok(!priv(ALICE, 'cc.coffeencode.docs.document').some((d) => d.value.title === 'Beach plan'), 'and not to their own files');
  await shot(alice, 'groups-editing');
  await bob.goto(file);
  await bob.getByText('@alice.test is editing').waitFor({ timeout: 15000 });
  ok(await bob.locator('.ProseMirror').count() === 0, 'the other person gets no editor');
  ok((await bob.locator('.group-file').innerText()).includes('Bring gloves'), 'but can read it');
  await shot(bob, 'groups-reading');
});

await step('once they leave, the other can edit', async () => {
  await alice.click('.doc-bar__home');
  await alice.getByText('Beach plan').waitFor();
  ok(![...db.group.keys()].some((k) => k.includes('groupLock')), 'leaving lets go of the file');
  await bob.getByRole('button', { name: 'Start editing' }).click({ timeout: 40000 });
  await bob.waitForSelector('.ProseMirror', { timeout: 15000 });
  await bob.locator('.ProseMirror p').last().click();
  await bob.keyboard.press('End');
  await bob.keyboard.type(' And bags.');
  for (let i = 0; i < 80 && !JSON.stringify(groupDocs()).includes('And bags'); i++) await bob.waitForTimeout(250);
  ok(groupDocs().some(([k, v]) => k.includes(`|${BOB}|`) && JSON.stringify(v).includes('And bags')), 'their save is on their own account');
  await alice.goto(file);
  await alice.getByText('@bob.test is editing').waitFor({ timeout: 15000 });
  ok((await alice.locator('.group-file').innerText()).includes('And bags'), 'and the creator reads the newest copy');
});

await step('what was just typed is saved on the way out', async () => {
  await bob.locator('.ProseMirror p').last().click();
  await bob.keyboard.press('End');
  await bob.keyboard.type(' Water too.');
  await bob.click('.doc-bar__home');
  await bob.waitForURL(group);
  ok(JSON.stringify(groupDocs()).includes('Water too'), 'saved before letting go');
});

await step('a copy saved by someone else is never written over', async () => {
  await alice.goto(file);
  await alice.getByText('Nobody is editing').or(alice.locator('.ProseMirror')).first().waitFor({ timeout: 20000 });
  await alice.waitForSelector('.ProseMirror', { timeout: 20000 });
  // Bob saves behind Alice's back, as after her computer slept, with a clock an hour fast.
  const [, held] = groupDocs().find(([k]) => k.includes(`|${BOB}|`) && k.endsWith(file.split('/').pop()));
  const theirs = { ...held, title: 'Beach plan, by Bob', updatedAt: new Date(Date.now() + 3_600_000).toISOString() };
  const bobKey = groupDocs().find(([k]) => k.includes(`|${BOB}|`) && k.endsWith(file.split('/').pop()))[0];
  db.group.set(bobKey, theirs);
  await alice.locator('.ProseMirror p').last().click();
  await alice.keyboard.type(' Mine.');
  await alice.getByText('Someone else changed this').first().waitFor({ timeout: 40000 });
  ok(!groupDocs().some(([k, v]) => k.includes(`|${ALICE}|`) && JSON.stringify(v).includes('Mine.')), 'the save is refused');
  // Opened afresh, her edit goes on top of his, despite the clocks.
  alice.on('dialog', (d) => { void d.accept(); });
  await alice.goto(group);
  await alice.goto(file);
  await alice.waitForSelector('.ProseMirror', { timeout: 20000 });
  await alice.locator('.ProseMirror p').last().click();
  await alice.keyboard.press('End');
  await alice.keyboard.type(' After.');
  const after = () => groupDocs().find(([k, v]) => k.includes(`|${ALICE}|`) && JSON.stringify(v).includes('After.'))?.[1];
  for (let i = 0; i < 60 && !after(); i++) await alice.waitForTimeout(250);
  ok(after()?.updatedAt > theirs.updatedAt, 'and counts as newer', [after()?.updatedAt, theirs.updatedAt]);
  await alice.click('.doc-bar__home');
  await alice.waitForURL(group);
});

await step('move one of your own files in', async () => {
  await alice.goto(group);
  await fromMenu(alice, 'move', 'document');
  await dialog(alice).getByRole('button', { name: 'Old notes' }).click();
  await alice.locator('[data-group-files]').getByText('Old notes').waitFor();
  ok(!db.space.has(key(ALICE, 'cc.coffeencode.docs.document', '3mine')), 'it left their own files');
  await shot(alice, 'groups-files');
});

await step('a spreadsheet in the group', async () => {
  await fromMenu(alice, 'new', 'sheet');
  await alice.waitForSelector('[data-sheet-title]');
  const sheet = alice.url().split('?')[0];
  await alice.fill('[data-sheet-title]', 'Snack costs');
  await alice.press('[data-sheet-title]', 'Enter');
  const saved = () => [...db.group].some(([k, v]) => k.includes('|cc.coffeencode.docs.sheet|') && v.title === 'Snack costs');
  for (let i = 0; i < 80 && !saved(); i++) await alice.waitForTimeout(250);
  ok(saved(), 'it saves to the group');
  await bob.goto(sheet);
  await bob.getByText('@alice.test is editing').waitFor({ timeout: 15000 });
  ok(await bob.locator('.group-file__sheet .sheet-viewer__grid').isVisible(), 'the other person reads it');
  await shot(bob, 'groups-sheet-reading');
  await alice.click('.doc-bar__home');
  await alice.locator('[data-group-files]').getByText('Snack costs').waitFor();
});

await step('the same layout as your own files', async () => {
  const titles = async () => (await alice.locator('[data-group-files] .doc-list__title').allInnerTexts()).map((title) => title.trim()).join();
  ok(await alice.getAttribute('.home__tab.is-current', 'href') === '/app/groups' && await alice.isVisible('.home__tab[href="/app/sheets"]'), 'the tabs are there');
  await alice.selectOption('[data-home-sort]', 'title');
  ok(await titles() === 'Beach plan,Old notes,Snack costs', 'the order can be picked', await titles());
  await alice.fill('[data-group-search]', 'gloves');
  ok(await titles() === 'Beach plan' && await alice.locator('.doc-list__snippet mark').count() === 1, 'a file is found by what it says', await titles());
  await alice.fill('[data-group-search]', 'zebra');
  await alice.getByText('Nothing matches “zebra”').waitFor();
  await alice.fill('[data-group-search]', '');
  await alice.click('[data-home-layout="grid"]');
  await alice.locator('[data-group-files] .template-thumb').nth(2).waitFor();
  await alice.waitForTimeout(500);
  await shot(alice, 'groups-grid');
  await alice.click('.home__tabs a[href="/app"]');
  await alice.waitForFunction(() => document.querySelector('[data-home-list]')?.matches('.doc-list--grid') && document.querySelector('[data-home-sort]').value === 'title');
  ok(true, 'and both are kept for your own files');
  await alice.click('.home__tabs a[href="/app/groups"]');
  await alice.locator('[data-groups] a').waitFor();
  await shot(alice, 'groups-list');
  await alice.fill('[data-group-search]', 'zebra');
  ok(!await alice.locator('[data-groups] a').count(), 'groups can be searched');
  await alice.fill('[data-group-search]', 'coast');
  await alice.click('[data-groups] a');
  await alice.click('[data-home-layout="list"]');
  await alice.selectOption('[data-home-sort]', 'updated');
  await alice.locator('[data-menu-button="new"]').click();
  await shot(alice, 'groups-list-view');
  await alice.keyboard.press('Escape');
  ok(!await alice.locator('[data-new-kind="document"]').isVisible(), 'Escape closes a menu');
});

await step('templates and brand kits go in, and come out', async () => {
  db.space.set(key(ALICE, 'cc.coffeencode.drive.brandKit', '3kit'), { name: 'Coast colors', include: [], look: {}, createdAt: '2026-12-01T00:00:00.000Z' });
  // Picked while the group is still loading.
  db.slow = { 'com.atproto.space.getRecord cc.coffeencode.drive.group': 1500 };
  await alice.goto(group);
  await alice.click('[data-group-tab="kits"]');
  ok(await alice.locator('[data-group-name]').innerText() !== 'Coast crew', 'a tab can be picked before the group has loaded');
  await alice.getByRole('button', { name: 'Add one of my brand kits' }).waitFor({ timeout: 15000 });
  db.slow = undefined;
  await alice.getByRole('button', { name: 'Add one of my brand kits' }).click();
  await dialog(alice).getByRole('button', { name: 'Coast colors' }).click();
  await alice.locator('.group-list').getByText('Coast colors').waitFor();
  db.space.set(key(BOB, 'cc.coffeencode.drive.brandKit', '3kit'), { name: 'My own colors', include: [], look: {}, createdAt: '2026-12-01T00:00:00.000Z' });
  await bob.goto(group);
  await bob.click('[data-group-tab="kits"]');
  await bob.getByRole('button', { name: 'Copy to mine' }).click();
  const bobs = () => priv(BOB, 'cc.coffeencode.drive.brandKit');
  for (let i = 0; i < 40 && bobs().length < 2; i++) await bob.waitForTimeout(250);
  ok(bobs().length === 2 && bobs().find((k) => k.rkey === '3kit').value.name === 'My own colors', 'a member gets a new copy, and their own kit is untouched', bobs());
  await alice.getByRole('button', { name: 'Remove' }).click();
  await dialog(alice).getByRole('button', { name: 'Remove' }).click();
  await alice.getByText('No brand kits').waitFor();
  ok(true, 'removed from the group');
  await alice.getByRole('button', { name: 'Add one of my brand kits' }).click();
  await dialog(alice).getByRole('button', { name: 'Coast colors' }).click();
  await alice.locator('.group-list').getByText('Coast colors').waitFor({ timeout: 8000 });
  ok(true, 'and it can be added again');
  await alice.click('[data-group-tab="templates"]');
  await alice.getByText('No templates').waitFor();
});

await step('pictures travel with a document', async () => {
  // Its address is made from its bytes, as a PDS makes it.
  const IMG = 'bafkreidlp6sdj6jkroakvmbntpy2clsj77foijheae5byt3iwz7d2k542a';
  const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  db.blobs = new Map([[IMG, PICTURE]]);
  db.uploadedBy.set(IMG, new Set([ALICE]));
  db.space.set(key(ALICE, 'cc.coffeencode.docs.document', '3pic'), {
    createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z', title: 'With picture',
    document: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
      { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.image', image: { $type: 'blob', ref: { $link: IMG }, mimeType: 'image/png', size: PICTURE.length }, aspectRatio: { width: 1, height: 1 } } },
      { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Under the picture.' } },
    ] }] },
  });
  await alice.goto(group);
  await fromMenu(alice, 'move', 'document');
  await dialog(alice).getByRole('button', { name: 'With picture' }).click();
  await alice.locator('[data-group-files]').getByText('With picture').waitFor();
  ok(db.blobs.has(IMG), 'the picture is kept after moving in');
  await bob.goto(`${group}/document/3pic`);
  await bob.waitForSelector('.ProseMirror', { timeout: 20000 });
  await bob.locator('.ProseMirror p').last().click();
  await bob.keyboard.type('Nice one.');
  const theirs = () => groupDocs().some(([k, v]) => k.includes(`|${BOB}|`) && JSON.stringify(v).includes('Nice one'));
  for (let i = 0; i < 160 && !theirs(); i++) await bob.waitForTimeout(250);
  ok(theirs(), 'someone else can save a document with a picture in it');
  ok(db.uploadedBy.get(IMG).has(BOB), 'the picture is copied to their account first');
  await bob.click('.doc-bar__home');
  await bob.waitForURL(group);
});

await step('someone leaving the group doesn\'t stop others saving', async () => {
  // Carol saved last. While Bob has her copy open, she's removed, and the
  // creator's account takes the copy over as it was.
  const [space] = [...db.members.keys()];
  const at = (did) => `${space}|${did}|cc.coffeencode.docs.document|3carol`;
  const record = db.group.get(`${space}|${ALICE}|cc.coffeencode.drive.group|self`);
  const now = new Date().toISOString();
  record.members.push({ did: CAROL, role: 'editor' });
  db.members.get(space).set(CAROL, { did: CAROL, read: true, write: true });
  db.group.set(at(CAROL), { createdAt: now, updatedAt: now, title: 'By Carol', document: { $type: 'pub.leaflet.content', pages: [] } });
  await bob.goto(`${group}/document/3carol`);
  await bob.waitForSelector('.ProseMirror', { timeout: 20000 });
  db.group.set(at(ALICE), db.group.get(at(CAROL)));
  record.members = record.members.filter((m) => m.did !== CAROL);
  db.members.get(space).delete(CAROL);
  await bob.locator('.ProseMirror p').last().click();
  await bob.keyboard.type('Still here.');
  const saved = () => JSON.stringify(db.group.get(at(BOB)) ?? '').includes('Still here');
  for (let i = 0; i < 100 && !saved(); i++) await bob.waitForTimeout(250);
  ok(saved(), 'the save goes through', await bob.locator('[data-doc-status]').innerText());
  bob.once('dialog', (d) => { void d.accept(); });
  await bob.click('.doc-bar__home');
  await bob.waitForURL(group);
});

await step('a viewer only reads, and a removed person is out', async () => {
  await alice.click('[data-group-tab="people"]');
  await alice.getByRole('button', { name: 'Make viewer' }).click();
  await alice.getByRole('button', { name: 'Make editor' }).waitFor();
  ok(groupDocs().some(([k, v]) => k.includes(`|${ALICE}|`) && JSON.stringify(v).includes('And bags')), 'what they wrote is kept by the creator');
  await alice.goto(file);
  await alice.waitForSelector('.ProseMirror');
  ok((await alice.locator('.ProseMirror').innerText()).includes('And bags'), 'and is still the file');
  await alice.goto(group);
  await alice.click('[data-group-tab="people"]');
  await bob.goto(`${group}/document/3mine`);
  await bob.getByText('Only editors can change it').waitFor({ timeout: 15000 });
  await alice.getByRole('button', { name: 'Remove' }).click();
  await dialog(alice).getByRole('button', { name: 'Remove' }).click();
  await alice.getByText('@bob.test').waitFor({ state: 'detached' });
  await bob.goto(group);
  await bob.getByText('aren\'t in this group').waitFor({ timeout: 15000 });
  ok(true, 'turned away after removal');
});

await step('on a phone', async () => {
  await alice.setViewportSize({ width: 390, height: 780 });
  await alice.goto(group);
  await alice.locator('[data-group-files]').getByText('Old notes').waitFor();
  ok(await alice.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the group page fits');
  await shot(alice, 'groups-phone');
  await alice.click('[data-menu-button="move"]');
  const box = await alice.locator('[data-move-kind="document"]').boundingBox();
  ok(box.x >= 0 && box.x + box.width <= 390, 'and so does its menu', box);
});

ok(!alice.errors.length && !bob.errors.length, 'no page errors', [alice.errors, bob.errors]);
await finish();
