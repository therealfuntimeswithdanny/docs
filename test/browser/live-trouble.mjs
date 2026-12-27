// Editing together when things go wrong: lost connections, whoever saves
// leaving or going quiet, and reloading.
// First: it sets the waits the pages are built with.
import { alice, at, bob, DOCS, has, openTogether, people, saved, text, typeAtEnd, until } from './live-setup.mjs';
import { ALICE, BOB, db, finish, live, ok, step } from './harness.mjs';

await step('two people in a document', () => openTogether('Beach plan'));

await step('losing the connection, and writing meanwhile', async () => {
  live.down = true;
  for (const s of live.sockets) s.cut();
  await typeAtEnd(alice, ' While away A.');
  await bob.locator('.ProseMirror h1').click();
  await bob.keyboard.press('End');
  await bob.keyboard.type(' (away B)');
  await alice.getByText('Not connected').first().waitFor();
  ok(!await has(bob, 'While away A.'), 'nothing gets through');
  live.down = false;
  await until(async () => await text(alice) === await text(bob) && await has(bob, 'While away A.') && await has(alice, '(away B)'), 'both sets of changes come together');
  await until(() => JSON.stringify(saved()[0]).includes('While away A.') && saved()[0].title.includes('(away B)'), 'and are saved');
});

await step('whoever saves leaves, and someone else takes over', async () => {
  await typeAtEnd(alice, ' Last from A.');
  await alice.click('.doc-bar__home');
  await alice.waitForURL(at.group);
  await typeAtEnd(bob, ' Only B now.');
  await until(() => JSON.stringify(saved(BOB)[0] ?? '').includes('Only B now.') && JSON.stringify(saved(BOB)[0]).includes('Last from A.'), 'his account has the document now');
  await until(() => [...db.group.keys()].some((k) => k.includes(`|${BOB}|`) && k.includes('groupLock')) && ![...db.group.keys()].some((k) => k.includes(`|${ALICE}|`) && k.includes('groupLock')), 'and he holds the file');
});

await step('whoever saves is gone right after the copy was written', async () => {
  await alice.goto(at.file);
  await alice.waitForSelector('.ProseMirror');
  const before = saved(BOB)[0].updatedAt;
  await typeAtEnd(bob, ' Written, not reported.');
  db.slow = { [`com.atproto.space.putRecord ${DOCS}`]: 1500 };
  await bob.keyboard.press('ControlOrMeta+s');
  await bob.waitForTimeout(800);
  await bob.close({ runBeforeUnload: false });
  await until(() => saved(BOB)[0].updatedAt !== before, 'the copy arrives after they left');
  db.slow = undefined;
  await typeAtEnd(alice, ' Next, from A.');
  await until(() => JSON.stringify(saved(ALICE)[0]).includes('Next, from A.') && JSON.stringify(saved(ALICE)[0]).includes('Written, not reported.'), 'and the next save goes on from it');
  ok(saved()[0] === saved(ALICE)[0], 'as the newest');
});

const bob2 = await people[BOB].context().newPage();
bob2.setDefaultTimeout(8000);
bob2.on('dialog', (d) => { void d.accept(); });
await step('whoever saves goes quiet without leaving', async () => {
  await bob2.goto(at.file);
  await bob2.waitForSelector('.ProseMirror');
  await until(async () => (await bob2.locator('.live-face').count()) >= 1, 'both are here');
  // As when a laptop's lid closes: her page stops, and nobody is told.
  await alice.evaluate(() => { window.stopped = true; const end = Date.now() + 14000; setTimeout(() => { while (Date.now() < end); }, 0); });
  await typeAtEnd(bob2, ' While she sleeps.');
  await until(() => JSON.stringify(saved(BOB)[0] ?? '').includes('While she sleeps.'), 'someone else saves', 13000);
  await until(async () => has(alice, 'While she sleeps.').catch(() => false), 'and she catches up on waking', 20000);
  await typeAtEnd(alice, ' Awake.');
  await until(() => JSON.stringify(saved()[0]).includes('Awake.'), 'without saving over it');
});

await step('reloading in the middle of typing loses nothing', async () => {
  await typeAtEnd(bob2, ' Just before reloading');
  await bob2.reload();
  await bob2.waitForSelector('.ProseMirror');
  await until(() => has(bob2, 'Just before reloading'), 'it is all there');
  live.down = true;
  for (const s of live.sockets) s.cut();
  await typeAtEnd(bob2, ' OFFLINE WORDS');
  await bob2.waitForTimeout(1300);
  live.down = false;
  await bob2.reload();
  await bob2.waitForSelector('.ProseMirror');
  await until(() => has(bob2, 'OFFLINE WORDS'), 'what was written offline goes back in');
  await until(() => has(alice, 'OFFLINE WORDS'), 'and reaches the others');
  // But not over what someone else has written since.
  await bob2.context().setOffline(true);
  for (const s of live.sockets) if (s.who === BOB) s.cut();
  await typeAtEnd(bob2, ' LATE WORDS');
  await bob2.waitForTimeout(1300);
  await typeAtEnd(alice, ' Meanwhile.');
  await until(() => JSON.stringify(saved()[0]).includes('Meanwhile.'), 'someone goes on writing');
  await bob2.context().setOffline(false);
  await bob2.evaluate(() => window.stop());
  await bob2.goto(at.file);
  await bob2.waitForSelector('.ProseMirror');
  await until(async () => await has(bob2, 'LATE WORDS') || await bob2.getByRole('button', { name: 'Save as a copy' }).count(), 'then they come together, or a copy is offered');
  ok(await has(bob2, 'Meanwhile.'), 'and nothing of theirs is lost');
});

for (const page of [alice]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
