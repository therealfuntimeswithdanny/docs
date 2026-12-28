// A document shared with people: when sharing it fails, taking people off,
// having nobody left, and deleting it.
import { alice, bob, carol, dialog, DOCS, has, limit, typeAtEnd, until, used } from './live-setup.mjs';
import { ALICE, db, finish, key, live, ok, origin, priv, pub, shot, step } from './harness.mjs';
import { add, all, at, DOC, editorOn, line, newest, old, pasteImage, REF, SETTINGS, slowUploads, setRole, share, SHARE, shareWithBob, spaces, reset, status, VERSION } from './live-documents-setup.mjs';

await step('an image still on its way up when it is shared', async () => {
  const settings = db.space.get(key(ALICE, SETTINGS, 'self'));
  db.space.set(key(ALICE, SETTINGS, 'self'), { ...settings, features: ['liveEditing'] });
  db.blobs = new Map();
  await alice.goto(at.own);
  await editorOn(alice);
  await alice.waitForSelector('.doc-bar__share[data-action=share]:visible');
  const uploads = await slowUploads(alice);
  await pasteImage(alice);
  await uploads.started;
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await add(alice, 'bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  at.shared = alice.url().split('?')[0];
  await editorOn(alice);
  ok(/\$link/.test(newest()), 'with an image that was still being uploaded');
  await until(() => alice.locator('.ProseMirror img').evaluateAll((all) => all.some((img) => img.naturalWidth > 0)), 'which shows');
  await uploads.stop();
  await alice.goto(`${origin}/app`);
  await alice.locator('.doc-list__item [data-delete]').click();
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await until(() => !spaces(), 'deleted from the list');
  db.space.set(key(ALICE, SETTINGS, 'self'), settings);
  reset();
});

await step('if sharing it fails, it stays as it was', async () => {
  await alice.goto(at.own);
  await editorOn(alice);
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await shot(alice, 'live-share-first');
  for (const what of ['com.atproto.space.createSpace undefined', 'com.atproto.memberspace.putMembers undefined', `com.atproto.space.putRecord ${VERSION}`, `com.atproto.space.putRecord ${REF}`]) {
    db.fail.add(what);
    await add(alice, 'bob.test', 'editor');
    await until(async () => await alice.locator('.share-dialog__status.is-error').count() > 0, `it says so (${what.split('.').slice(-2).join(' ')})`);
    db.fail.delete(what);
    ok(priv(ALICE, DOCS).some((d) => d.rkey === DOC) && !priv(ALICE, REF).length && spaces() === 0, 'nothing is left behind', { refs: priv(ALICE, REF).length, spaces: spaces() });
  }
  await alice.keyboard.press('Escape');
  await typeAtEnd(alice, ' Still mine.');
  await until(() => JSON.stringify(priv(ALICE, DOCS)).includes('Still mine.'), 'and it can still be edited');
});

await step('typing while it moves', async () => {
  await alice.route('**/com.atproto.memberspace.putMembers**', async (route) => { await new Promise((r) => { setTimeout(r, 1200); }); await route.continue(); });
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await add(alice, 'bob.test', 'editor');
  await alice.waitForTimeout(500);
  await alice.keyboard.press('Escape');
  ok(await alice.locator('[data-share-dialog][open]').count() === 1, 'the dialog stays until it is done');
  await alice.evaluate(() => { document.querySelector('[data-share-dialog]').close(); document.querySelector('.ProseMirror').focus(); });
  await alice.keyboard.type('NOT KEPT');
  ok(!await has(alice, 'NOT KEPT'), 'nothing can be typed that would be lost');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  at.shared = alice.url().split('?')[0];
  await editorOn(alice);
  ok(await has(alice, 'Still mine.') && !priv(ALICE, DOCS).length, 'and it moved with what was there');
  await alice.unroute('**/com.atproto.memberspace.putMembers**');
  await alice.keyboard.press('Escape');
});

await step('deleting it from the editor', async () => {
  await alice.locator('.doc-menubar').getByText('File', { exact: true }).click();
  await alice.getByRole('menuitem', { name: /^Delete/ }).click();
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await alice.waitForURL(/\/app\/?$/);
  ok(!spaces() && !priv(ALICE, REF).length, 'nothing is left of it');
  reset();
});

await step('taking someone off while they are the one saving', async () => {
  await shareWithBob();
  await add(alice, 'carol.test', 'viewer');
  await until(async () => /can read it now/.test(await status(alice)), 'with two people');
  // Bob is first in, so he saves.
  await alice.goto(`${origin}/app`);
  await bob.goto(at.shared);
  await editorOn(bob);
  await alice.goto(at.shared);
  await editorOn(alice);
  await typeAtEnd(bob, ' Last words.');
  await until(() => has(alice, 'Last words.'), 'she has what he wrote');
  await share(alice);
  await alice.waitForSelector('.share-people .share-person');
  await setRole(alice, 'bob.test', 'remove');
  await until(async () => (await bob.locator('.live-ended').innerText().catch(() => '')).includes('isn\'t shared with you any more'), 'he is out at once');
  await until(async () => /can't open it any more/.test(await status(alice)), 'she is told it is done');
  await alice.keyboard.press('Escape');
  await until(() => all()[0]?.who === ALICE && newest().includes('Last words.'), 'what he wrote is saved, on her account', all()[0]?.who);
  await typeAtEnd(alice, ' And on.');
  await until(() => newest().includes('And on.') && newest().includes('Last words.'), 'and it goes on from there');
  await bob.goto(at.shared);
  await bob.getByText('isn\'t shared with you').waitFor();
  ok(true, 'he can\'t open it again');
});

await step('with nobody left it needs no connection, until someone is added', async () => {
  await share(alice);
  await setRole(alice, 'carol.test', 'remove');
  await until(async () => await alice.locator('.share-people .share-person').count() === 0, 'nobody is left');
  await alice.keyboard.press('Escape');
  await alice.goto(`${origin}/app`);
  await until(() => live.sockets.size === 0, 'nothing is connected');
  await alice.goto(at.shared);
  await editorOn(alice);
  await typeAtEnd(alice, ' Alone.');
  await until(() => newest().includes('Alone.'), 'she edits it alone');
  ok(live.sockets.size === 0, 'without the live server', live.sockets.size);
  await typeAtEnd(alice, ' Unsaved yet.');
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await add(alice, 'bob.test', 'editor');
  await until(async () => await alice.locator('[data-share-dialog][open] .share-people .share-person').count() === 1 && live.sockets.size > 0, 'adding someone connects it');
  await alice.keyboard.press('Escape');
  await bob.goto(at.shared);
  await editorOn(bob);
  ok(await has(bob, 'Unsaved yet.'), 'with everything typed before');
  await typeAtEnd(bob, ' Back again.');
  await until(() => has(alice, 'Back again.'), 'and they write together again');
});

await step('reading it while someone edits it alone', async () => {
  await Promise.all([alice.goto(`${origin}/app`), bob.goto(`${origin}/app`)]);
  db.fail.add('liveEditing');
  await bob.goto(at.shared);
  await editorOn(bob);
  await typeAtEnd(bob, ' Bob alone.');
  await until(() => newest().includes('Bob alone.'), 'one at a time, when it can\'t be together');
  db.fail.delete('liveEditing');
  await alice.goto(at.shared);
  await alice.getByText('@bob.test is editing').waitFor();
  await alice.getByRole('button', { name: 'Share' }).click();
  await until(async () => await alice.locator('dialog[open] .share-people .share-person').count() === 1, 'its owner can still say who is in it');
  await setRole(alice, 'bob.test', 'viewer');
  await until(async () => /can read it now/.test(await status(alice)), 'and what they can do');
  ok(all().some((copy) => copy.who === ALICE && JSON.stringify(copy).includes('Bob alone.')), 'keeping what he wrote', all().map((copy) => copy.who));
  await alice.keyboard.press('Escape');
  await bob.goto(at.shared);
  await bob.getByText('Only editors can change it').waitFor();
});

await step('turned off in Settings, and for her account', async () => {
  // With nobody connected there's nothing to wind down first.
  await bob.goto(`${origin}/app`);
  await until(() => live.sockets.size === 0, 'nobody is connected');
  const settings = db.space.get(key(ALICE, SETTINGS, 'self'));
  db.space.set(key(ALICE, SETTINGS, 'self'), { ...settings, features: [] });
  await limit(ALICE, 0);
  await alice.goto(at.shared);
  await editorOn(alice);
  await typeAtEnd(alice, ' On her own.');
  await until(() => newest().includes('On her own.'), 'she can still edit it');
  await share(alice);
  await until(async () => await alice.locator('.share-people .share-person').count() === 1, 'and sees who it is shared with');
  ok(!await alice.locator('[data-share-add]').isVisible(), 'but can\'t add anyone');
  await setRole(alice, 'bob.test', 'editor');
  await until(async () => /can edit it now/.test(await status(alice)), 'or can change what they do');
  await alice.goto(`${origin}/app`);
  db.space.set(key(ALICE, SETTINGS, 'self'), settings);
  await limit(ALICE, null);
});

await step('out of hours, one at a time', async () => {
  await used(ALICE, 6);
  await alice.goto(at.shared);
  await editorOn(alice);
  await alice.getByText('has reached its limit for this month, so one person edits at a time. You can see your hours in Settings.').waitFor();
  await typeAtEnd(alice, ' Past six hours.');
  await until(() => newest().includes('Past six hours.'), 'she can still edit it');
  await share(alice);
  await until(() => alice.locator('[data-share-add]').isVisible(), 'and share it');
  await alice.goto(`${origin}/app`);
  await used(ALICE, 0);
});

await step('a copy left in another tab', async () => {
  // As if a device that had it open since before wrote to the private one.
  db.space.set(key(ALICE, DOCS, DOC), { createdAt: old, updatedAt: '2026-12-21T10:00:00.000Z', title: 'Beach plan', document: { title: 'Beach plan', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [line('From the laptop.')] }] } });
  await alice.goto(at.own);
  await alice.waitForURL(at.shared, { timeout: 15000 });
  await until(() => priv(ALICE, DOCS).length === 1 && priv(ALICE, DOCS)[0].rkey !== DOC && JSON.stringify(priv(ALICE, DOCS)).includes('From the laptop.'), 'is kept as a document of its own');
  await editorOn(alice);
  ok(!await has(alice, 'From the laptop.'), 'and the shared one is as it was');
});

await step('deleting it', async () => {
  await bob.goto(at.shared);
  await editorOn(bob);
  ok(await bob.locator('.doc-menubar').innerText() !== '' && await bob.evaluate(() => ![...document.querySelectorAll('.doc-menubar *')].some((e) => e.textContent.trim() === 'Delete document')), 'only its owner can');
  const list = await alice.context().newPage();
  await alice.goto(`${origin}/app`);
  await list.goto(`${origin}/app/docs`);
  // Everything it had is deleted with it.
  db.repo.set(key(ALICE, SHARE, DOC), { title: 'Beach plan', createdAt: old, updatedAt: old, document: {} });
  const item = list.locator('.doc-list__item', { hasText: 'Shared by you' });
  await item.locator('[data-delete]').click();
  await dialog(list).getByRole('button', { name: 'Delete' }).click();
  await until(() => !priv(ALICE, REF).length, 'it leaves her list');
  ok(!pub(ALICE, SHARE).length && !spaces(), 'with its public copy and its space');
  await until(async () => (await bob.locator('.live-ended').innerText().catch(() => '')).includes('This document was deleted'), 'whoever has it open is told');
  await list.close();
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
