// When editing together stops: someone is removed, the month's limit, and
// signing in from before it asked for permission.
// First: it sets the waits the pages are built with.
import { alice, at, bob, dialog, has, newDocument, openTogether, people, saved, typeAtEnd, until } from './live-setup.mjs';
import { ALICE, db, finish, live, ok, shot, step } from './harness.mjs';

await step('two people in a document', () => openTogether('Beach plan'));

await step('a document is deleted while someone else has it open', async () => {
  const kept = at.file;
  await newDocument('Short-lived');
  await until(() => saved(ALICE).length, 'a second document');
  await bob.goto(at.file);
  await bob.waitForSelector('.ProseMirror');
  await typeAtEnd(bob, ' Mine too.');
  await until(() => has(alice, 'Mine too.'), 'open for both');
  await alice.getByRole('button', { name: 'File', exact: true }).click();
  await alice.getByText('Delete', { exact: false }).last().click();
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await alice.waitForURL(at.group);
  await bob.getByText('Someone in the group deleted this document').waitFor();
  await bob.waitForTimeout(2500);
  ok(saved().length === 0, 'and it stays deleted', saved().length);
  at.file = kept;
  await Promise.all([alice.goto(at.file), bob.goto(at.file)]);
  await Promise.all([alice.waitForSelector('.ProseMirror'), bob.waitForSelector('.ProseMirror')]);
});

await step('written alone after a live session, then opened by two at once', async () => {
  const leave = (page) => page.click('.doc-bar__home').then(() => page.waitForURL(at.group));
  await typeAtEnd(alice, ' Live words.');
  await until(() => JSON.stringify(saved()[0]).includes('Live words.'), 'a session was saved');
  await Promise.all([leave(alice), leave(bob)]);
  db.fail.add('liveEditing');
  await bob.goto(at.file);
  await bob.waitForSelector('.ProseMirror', { timeout: 15000 });
  await typeAtEnd(bob, ' SOLO WORDS.');
  await until(() => JSON.stringify(saved()[0]).includes('SOLO WORDS.'), 'someone edits it alone');
  await leave(bob);
  db.fail.delete('liveEditing');
  await Promise.all([alice.goto(at.file), bob.goto(at.file)]);
  await Promise.all([alice.waitForSelector('.ProseMirror', { timeout: 25000 }), bob.waitForSelector('.ProseMirror', { timeout: 25000 })]);
  ok(await has(alice, 'SOLO WORDS.') && await has(bob, 'SOLO WORDS.'), 'both have the newer copy');
  await typeAtEnd(alice, ' Afterwards.');
  await until(async () => await has(bob, 'Afterwards.') && JSON.stringify(saved()[0]).includes('Afterwards.'), 'and go on from it');
  ok(JSON.stringify(saved()[0]).includes('SOLO WORDS.') && JSON.stringify(saved()[0]).includes('Live words.'), 'with nothing lost');
});

await step('someone is removed in the middle of it', async () => {
  const page = await people[ALICE].context().newPage();
  page.setDefaultTimeout(8000);
  await page.goto(at.group);
  await page.click('[data-group-tab="people"]');
  await page.locator('.group-row', { hasText: '@bob.test' }).getByRole('button', { name: 'Remove' }).click();
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await bob.getByText('You\'re no longer in this group').waitFor();
  ok(await bob.locator('.ProseMirror').getAttribute('contenteditable') === 'false', 'they can\'t write any more');
  await shot(bob, 'live-removed');
  await page.getByText('@bob.test').waitFor({ state: 'detached' });
  ok([...db.group].find(([k]) => k.includes('drive.group|'))[1].live.keys.length === 2, 'and the key changes for the next session');
  await typeAtEnd(alice, ' Without Bob.');
  await until(() => JSON.stringify(saved(ALICE)[0]).includes('Without Bob.'), 'the rest carry on');
  await page.close();
});

await step('the month\'s limit', async () => {
  await live.worker.call(ALICE, 'PUT', '/api/live-admin/cap', { hours: 0 });
  await alice.goto(at.group);
  await alice.goto(at.file);
  await alice.waitForSelector('.ProseMirror', { timeout: 15000 });
  await alice.getByText('has reached its limit for this month').waitFor();
  ok(live.sockets.size === 0 || await alice.locator('.live-face').count() === 0, 'one at a time from here');
  await typeAtEnd(alice, ' On my own.');
  await until(() => JSON.stringify(saved(ALICE)[0]).includes('On my own.'), 'which still saves');
  await live.worker.call(ALICE, 'PUT', '/api/live-admin/cap', { hours: 800 });
});

await step('a sign-in from before the permission', async () => {
  await alice.goto(at.group);
  db.fail.add('liveEditing');
  await alice.goto(at.file);
  await alice.waitForSelector('.ProseMirror', { timeout: 15000 });
  await alice.getByText('sign out, then sign in again').waitFor();
  db.fail.delete('liveEditing');
});

for (const page of [alice, bob]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
