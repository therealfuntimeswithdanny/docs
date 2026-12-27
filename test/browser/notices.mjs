// The bell: hearing that someone shared a document with you, added you to a
// group, or answered about live editing hours.
import { alice, at as inGroup, bob, carol, dialog, limit, makeGroup, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, origin, priv, shot, step } from './harness.mjs';
import { add, at, editorOn, REF, SETTINGS, setRole, share, shareWithBob, status } from './live-documents-setup.mjs';

db.space.set(key(ALICE, SETTINGS, 'self'), { features: ['groups', 'liveEditing'], updatedAt: '2026-12-20T10:00:00.000Z' });
const count = (page) => page.locator('.bell__count').textContent();
const home = async (page) => { await page.goto(`${origin}/app`); await page.locator('[data-bell]').waitFor(); };
const openBell = async (page) => { await page.click('[data-bell]'); await page.locator('.bell__panel').waitFor(); };
const items = (page) => page.locator('.bell__item');
const row = (page, text) => page.locator('.bell__item', { hasText: text });

await step('someone shares a document with you', async () => {
  await home(bob);
  await openBell(bob);
  await bob.getByText('Nothing new.').waitFor();
  ok(await count(bob) === '', 'nothing at first');
  await bob.keyboard.press('Escape');
  ok(!await bob.locator('.bell__panel').isVisible(), 'Escape closes it');
  await shareWithBob();
  await alice.getByText('People get a notification in AT Drive.').waitFor();
  await home(bob);
  await until(async () => await count(bob) === '1', 'the bell says there is one');
  ok(await bob.locator('[data-bell]').getAttribute('aria-label') === 'Notifications, 1 new', 'in words too');
  await bob.locator('.home__bar').screenshot({ path: new URL('./.out/screenshots/notices-count.png', import.meta.url).pathname });
  await openBell(bob);
  await row(bob, '@alice.test shared “Beach plan” with you.').waitFor();
  await until(async () => await count(bob) === '', 'seen once it is open');
  await shot(bob, 'notices');
  await row(bob, 'Beach plan').locator('a').click();
  await bob.waitForURL(at.shared);
  await editorOn(bob);
  await home(bob);
  await openBell(bob);
  await row(bob, 'Beach plan').waitFor();
  ok(await bob.locator('.bell__item.is-new').count() === 0 && await count(bob) === '', 'still listed, but not as new');
});

await step('it is on the other pages with an account menu', async () => {
  for (const path of ['/app', '/new', '/app/settings', '/app/groups', '/app/live-admin']) {
    await alice.goto(origin + path);
    await alice.locator('[data-bell]').waitFor();
    ok(await alice.locator('[data-bell]').count() === 1, `once on ${path}`);
    await openBell(alice);
    for (const width of [1280, 1000, 700, 390]) {
      await alice.setViewportSize({ width, height: 860 });
      const box = await alice.locator('.bell__panel').boundingBox();
      ok(box.x >= 0 && box.x + box.width <= width, `its list fits on ${path} at ${width}`, box);
    }
    await alice.setViewportSize({ width: 1280, height: 860 });
    if (path === '/new') await shot(alice, 'notices-new');
  }
  await alice.goto(at.shared);
  await editorOn(alice);
  ok(await alice.locator('[data-bell]').count() === 0, 'not in the editor');
  await share(alice);
});

await step('a second person, who can only read it', async () => {
  await add(alice, 'carol.test', 'viewer');
  await until(async () => /can read it now, and has a notification about it/.test(await status(alice)), 'its owner hears they were told', await status(alice));
  await home(carol);
  await openBell(carol);
  await row(carol, '@alice.test shared “Beach plan” with you, to read.').waitFor();
  await row(carol, 'Beach plan').getByRole('button', { name: 'Dismiss' }).click();
  await carol.getByText('Nothing new.').waitFor();
  await carol.reload();
  await openBell(carol);
  await carol.getByText('Nothing new.').waitFor();
});

await step('taken off before looking', async () => {
  await setRole(alice, 'carol.test', 'remove');
  await until(async () => /can't open it any more/.test(await status(alice)), 'removed');
  await add(alice, 'carol.test', 'viewer');
  await until(async () => /has a notification/.test(await status(alice)), 'added again');
  await setRole(alice, 'carol.test', 'remove');
  await until(async () => /can't open it any more/.test(await status(alice)), 'and removed again');
  await home(carol);
  await openBell(carol);
  await carol.getByText('Nothing new.').waitFor();
  ok(await items(carol).count() === 0, 'nothing is left of it');
});

await step('something that was never shared', async () => {
  await live.worker.call(BOB, 'PUT', `/api/notices/sent/made-up/${CAROL}`, { kind: 'document' });
  await home(carol);
  await until(async () => await count(carol) === '1', 'the server can\'t tell');
  await openBell(carol);
  await carol.getByText('Nothing new.').waitFor();
  await until(async () => (await (await live.worker.call(CAROL, 'GET', '/api/notices')).json()).notices.length === 0, 'but it isn\'t shown, and goes');
});

await step('when the notification can\'t be sent, it is still shared', async () => {
  await alice.route('**/api/notices/**', (route) => route.abort());
  await add(alice, 'carol.test', 'editor');
  await until(async () => /can edit it now\. Send them the link\./.test(await status(alice)), 'its owner is told to send the link', await status(alice));
  await alice.unroute('**/api/notices/**');
  await alice.keyboard.press('Escape');
});

await step('added to a group', async () => {
  await makeGroup();
  await alice.click('[data-group-tab="people"]');
  await alice.getByRole('button', { name: 'Add a person' }).click();
  await dialog(alice).locator('input').fill('bob.test');
  await dialog(alice).locator('button[type=submit]').click();
  await dialog(alice).getByRole('button', { name: /^Editor/ }).click();
  await dialog(alice).getByText('They get a notification in AT Drive.').waitFor();
  await alice.keyboard.press('Escape');
  await home(bob);
  await openBell(bob);
  await row(bob, '@alice.test added you to the group “Coast crew”.').waitFor();
  ok(await items(bob).count() === 2 && /Coast crew/.test(await items(bob).first().textContent()), 'the newest first');
  ok(await row(bob, 'Coast crew').locator('a').getAttribute('href') === new URL(inGroup.group).pathname, 'it leads to the group');
});

await step('blocking someone', async () => {
  await row(bob, 'Coast crew').getByRole('button', { name: 'Block' }).click();
  await dialog(bob).getByText('They aren\'t told').waitFor();
  await dialog(bob).getByRole('button', { name: 'Block' }).click();
  await bob.getByText('Nothing new.').waitFor();
  await bob.locator('.bell__blocked', { hasText: '@alice.test' }).waitFor();
  ok(await bob.locator('.bell__panel').isVisible(), 'the list stays open');
  await live.worker.call(ALICE, 'PUT', `/api/notices/sent/another/${BOB}`, { kind: 'document' });
  ok((await (await live.worker.call(BOB, 'GET', '/api/notices')).json()).unseen === 0, 'nothing more from them');
  await bob.getByRole('button', { name: 'Unblock' }).click();
  await until(async () => await bob.locator('.bell__blocked').textContent() === '', 'until they are unblocked');
});

await step('live editing hours', async () => {
  await live.worker.call(BOB, 'PUT', '/api/live/request', { hours: 20 });
  await alice.goto(`${origin}/app/settings`);
  await until(async () => await count(alice) === '1', 'whoever runs the site hears someone asked');
  await openBell(alice);
  await row(alice, '@bob.test asked for 20 hours of live editing a month.').locator('a').click();
  await alice.waitForURL(`${origin}/app/live-admin`);
  await limit(BOB, 20);
  await home(bob);
  await openBell(bob);
  await row(bob, 'You have 20 hours of live editing a month now.').waitFor();
  ok(await row(bob, '20 hours').getByRole('button', { name: 'Block' }).count() === 0, 'there is nobody to block');
  await bob.setViewportSize({ width: 390, height: 760 });
  await live.worker.call(ALICE, 'PUT', `/api/notices/sent/${at.shared.split('/').pop()}/${BOB}`, { kind: 'document' });
  await bob.reload();
  await openBell(bob);
  await row(bob, 'Beach plan').waitFor();
  await shot(bob, 'notices-phone');
  const { x, width } = await bob.locator('.bell__panel').boundingBox();
  ok(x >= 0 && x + width <= 390, 'it fits on a phone', { x, width });
  await bob.setViewportSize({ width: 1280, height: 860 });
});

await step('deleting a shared document doesn\'t wait for the server', async () => {
  const listed = () => priv(ALICE, REF).filter((ref) => ref.value.key === at.shared.split('/').pop()).length;
  ok(listed() === 1, 'it is in her list');
  await alice.route('**/api/notices/sent/**', () => { /* never answers */ });
  await alice.goto(`${origin}/app`);
  await alice.locator('.doc-list__item', { hasText: 'Beach plan' }).locator('[data-delete]').click();
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await until(() => !listed(), 'nothing is left in her list');
  await alice.unroute('**/api/notices/sent/**');
  await home(bob);
  await openBell(bob);
  await until(async () => await row(bob, 'Beach plan').count() === 0 && await row(bob, 'Loading').count() === 0, 'and whoever was told doesn\'t see it any more');
});

await step('a sign-in from before the permission', async () => {
  db.fail.add('liveEditing');
  await home(carol);
  await openBell(carol);
  await carol.getByText('Sign out, then sign in again, to get notifications.').waitFor();
  db.fail.delete('liveEditing');
});
for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
