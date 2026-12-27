// Editing a group's document together: who gets it, typing at the same time,
// cursors, undo, images, and someone watching.
// First: it sets the waits the pages are built with.
import { addPerson, alice, approve, at, bob, carol, has, makeGroup, newDocument, png, saved, text, typeAtEnd, until } from './live-setup.mjs';
import { ALICE, BOB, db, finish, key, live, ok, shot, step } from './harness.mjs';

// Everything the server is sent, to look for anything it could read.
const sent = [];
for (const page of [alice, bob, carol]) {
  page.on('websocket', (socket) => { socket.on('framesent', ({ payload }) => { if (payload !== 'ping') sent.push(String(payload)); }); });
  page.on('request', (request) => { if (new URL(request.url()).pathname.startsWith('/api/live')) sent.push(`${request.url()} ${request.postData() ?? ''}`); });
}

await step('without approval, nothing changes', async () => {
  await makeGroup();
  await newDocument('Before');
  ok(![...db.group].some(([k, v]) => k.includes('drive.group|') && v.live), 'no key is made');
  ok(live.sockets.size === 0 && await alice.locator('[data-live-people]').count() === 0, 'and nothing connects');
  await alice.click('.doc-bar__home');
  await alice.waitForURL(at.group);
});

await step('approved, but not turned on in Settings, nothing changes either', async () => {
  await approve();
  const settings = key(ALICE, 'cc.coffeencode.docs.settings', 'self'), on = db.space.get(settings);
  db.space.set(settings, { ...on, features: ['groups'] });
  await addPerson('bob.test', /^Editor/);
  ok(![...db.group].some(([k, v]) => k.includes('drive.group|') && v.live), 'no key is made');
  db.space.set(settings, on);
});

await step('once it is on, two people write at the same time and a third watches', async () => {
  await addPerson('carol.test', /^Viewer/);
  ok([...db.group].some(([k, v]) => k.includes('drive.group|') && v.live?.keys.length === 1), 'the group has a key, kept when people were added');
  await newDocument('Beach plan');
  await alice.keyboard.type('Bring gloves.');
  await until(() => saved(ALICE)[0]?.title === 'Beach plan' || saved(ALICE).length, 'it saves as a new document');
  await Promise.all([bob.goto(at.file), carol.goto(at.file)]);
  await bob.waitForSelector('.ProseMirror', { timeout: 15000 });
  ok(await has(bob, 'Bring gloves.'), 'the other person has the latest, saved or not', await text(bob));
  await bob.locator('.ProseMirror > p').last().click();
  await bob.keyboard.press('End');
  await bob.keyboard.press('Enter');
  await Promise.all([
    alice.locator('.ProseMirror h1').click().then(() => alice.keyboard.press('End')).then(() => alice.keyboard.type(' for Saturday morning', { delay: 25 })),
    bob.keyboard.type('And some bags too, please.', { delay: 25 }),
  ]);
  await until(async () => await text(alice) === await text(bob) && await has(alice, 'Beach plan for Saturday morning') && await has(alice, 'And some bags too, please.'), 'both have both');
  await until(async () => /Saturday morning/.test(await carol.locator('h1').first().textContent()) && (await carol.locator('.group-file__page').innerText()).includes('And some bags too, please.'), 'and the viewer sees it as it happens');
  ok(await carol.locator('.ProseMirror').count() === 0 && (await carol.locator('.group-file__banner').innerText()).includes('Alice and Bob are editing'), 'who can only read', await carol.locator('.group-file__banner').innerText());
  await until(() => saved()[0]?.title === 'Beach plan for Saturday morning' && JSON.stringify(saved()[0]).includes('bags too, please'), 'it is saved, by one of them');
  ok(saved(BOB).length === 0, 'only one');
});

await step('who is here, and where', async () => {
  await alice.locator('.ProseMirror > p').first().click();
  await bob.locator('.live-cursor').first().waitFor();
  ok(await bob.locator('.live-cursor__name').first().textContent() === 'Alice', 'their cursor has their name');
  ok(await bob.locator('.live-face').count() === 2, 'the others are at the top', await bob.locator('.live-face').count());
  await alice.keyboard.press('Shift+End');
  await alice.keyboard.press('Shift+Home');
  await bob.locator('.live-selection').first().waitFor();
  await shot(bob, 'live-editing');
  await shot(carol, 'live-watching');
  await alice.keyboard.press('End');
});

await step('undo takes back only what you did', async () => {
  await typeAtEnd(alice, ' ALICE-WAS-HERE');
  await until(() => has(bob, 'ALICE-WAS-HERE'), 'it arrives');
  await bob.locator('.ProseMirror h1').click();
  await bob.keyboard.press('Home');
  await bob.keyboard.type('BOB ');
  await until(() => has(alice, 'BOB '), 'so does the reply');
  await alice.keyboard.press('ControlOrMeta+z');
  await until(async () => !await has(bob, 'ALICE-WAS-HERE') && await has(bob, 'BOB '), 'only hers is gone');
  await bob.keyboard.press('ControlOrMeta+z');
  await until(async () => !await has(alice, 'BOB '), 'and then his');
});

await step('an image from the person who isn\'t saving', async () => {
  await bob.locator('.ProseMirror > p').last().click();
  await bob.keyboard.press('End');
  await bob.evaluate((data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'dot.png', { type: 'image/png' }));
    document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, png);
  const loaded = (page, where) => page.locator(`${where} img:not(.doc-atom__empty img)`).evaluateAll((all) => all.some((img) => img.src.startsWith('blob:') && img.naturalWidth > 0));
  await until(() => loaded(alice, '.ProseMirror'), 'shows for the other editor');
  await until(() => loaded(carol, '.group-file__page'), 'and for the viewer');
  await until(() => /\$link/.test(JSON.stringify(saved(ALICE)[0]?.document)), 'is saved by the one who saves');
  await until(() => ![...db.group.keys()].some((k) => k.includes('groupUpload')), 'and the note that held it is gone');
});

await step('the server can\'t read any of it', async () => {
  const all = sent.join('\n');
  const kinds = (t) => sent.filter((frame) => frame.startsWith(`{"t":"${t}"`)).length;
  ok(kinds('init') && kinds('steps') > 10 && kinds('cursor') && kinds('saved') && all.includes('/api/live/'), 'what it was sent was looked at', ['init', 'steps', 'cursor', 'saved'].map(kinds));
  const [{ key: groupKey }] = [...db.group].find(([k]) => k.includes('drive.group|'))[1].live.keys;
  const readable = ['Beach', 'gloves', 'bags', 'ALICE', 'Saturday', 'Before', 'Coast', '"steps":[', '"doc"', 'stepType', '2026-', groupKey].filter((word) => all.includes(word));
  ok(!readable.length, 'no title, text, time or key is in it', readable);
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
