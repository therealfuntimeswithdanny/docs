// A presentation in a group: one person edits, the other reads and plays it.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';

const DECK = 'cc.coffeencode.drive.deck';
db.blobs = new Map();
for (const did of [ALICE, BOB]) db.space.set(key(did, 'cc.coffeencode.docs.settings', 'self'), { features: ['groups', 'decks'], updatedAt: '2026-12-20T10:00:00.000Z' });
const alice = await open(ALICE, { viewport: { width: 1440, height: 900 } });
const bob = await open(BOB, { viewport: { width: 1440, height: 900 } });
await alice.context().route('https://public.api.bsky.app/**resolveHandle**', (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { did: BOB } }));
const dialog = (page) => page.locator('dialog[open]').last();
const stored = () => JSON.stringify([...db.group].filter(([k]) => k.includes(`|${DECK}|`)));
let file, group;

await step('one person edits, the other reads', async () => {
  await alice.goto(`${origin}/app/groups`);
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
  await alice.click('[data-group-tab="files"]');
  await alice.getByRole('button', { name: 'New presentation' }).click();
  await alice.waitForURL(/\/deck\//);
  await alice.locator('.deck-canvas__overlay').waitFor();
  file = alice.url().split('?')[0];
  const box = await alice.locator('.deck-canvas__overlay').boundingBox();
  await alice.mouse.dblclick(box.x + box.width / 2, box.y + box.height * 0.43);
  await alice.keyboard.type('Beach plan');
  await alice.keyboard.press('Escape');
  for (let i = 0; i < 60 && !stored().includes('Beach plan'); i += 1) await alice.waitForTimeout(250);
  ok(stored().includes('Beach plan'), 'the editor saves to the group');
  ok(priv(ALICE, DECK).length === 0, 'and not to their own files');
  await shot(alice, 'decks-group-editing');
  await bob.goto(file);
  await bob.getByText('@alice.test is editing').waitFor({ timeout: 15000 });
  await bob.locator('.group-file__deck').getByText('Beach plan').first().waitFor();
  ok((await bob.locator('.doc-toolbar').count()) === 0, 'the other person can read it, with no editor');
  await shot(bob, 'decks-group-reading');
});

await step('downloading it', async () => {
  for (const kind of ['pptx', 'html']) {
    await alice.click('.doc-menubar__item:has-text("File")');
    await alice.click('.doc-menu__item:has-text("Download")');
    await alice.check(`dialog[open] input[value="${kind}"]`);
    const [saved] = await Promise.all([alice.waitForEvent('download', { timeout: 15000 }).catch(() => undefined), alice.click('dialog[open] .button--primary')]);
    const name = saved?.suggestedFilename() ?? 'nothing';
    ok(name.endsWith(`.${kind}`) && !/^[0-9a-f]{8}-/.test(name), `the ${kind} file has the presentation's name`, name);
  }
  await alice.waitForTimeout(1000);
  ok(alice.url().split('?')[0] === file && await bob.getByText('@alice.test is editing').isVisible(), 'and they are still editing it', alice.url());
});

await step('once they leave, the other can edit', async () => {
  await alice.click('.doc-bar__home');
  await alice.waitForURL(group);
  await shot(alice, 'decks-group-files');
  await bob.getByRole('button', { name: 'Start editing' }).click({ timeout: 40000 });
  await bob.locator('.deck-canvas__overlay').waitFor({ timeout: 15000 });
  ok(true, 'the file is free again');
});

ok(alice.errors.length + bob.errors.length === 0, 'no errors', [...alice.errors, ...bob.errors]);
await finish();
