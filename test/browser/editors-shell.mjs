// Opening a file and leaving it again without a page load (shell.ts,
// pageLife.ts): what was typed is saved, and nothing of the editor stays behind.
import { newDeck } from '../../src/client/decks/themes.ts';
import { ALICE, db, finish, key, ok, open, origin, step } from './harness.mjs';
const SET = 'cc.coffeencode.docs.settings', DOC = 'cc.coffeencode.docs.document', SHEET = 'cc.coffeencode.docs.sheet', FORM = 'cc.coffeencode.drive.form', DECK = 'cc.coffeencode.drive.deck', REF = 'cc.coffeencode.drive.groupRef';
const at = (hour) => `2026-12-20T1${hour}:00:00.000Z`;
const G = '3lgggggggggga', space = `at:space/${ALICE}/cc.coffeencode.drive.groupSpace/${G}`;
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'sheets', 'decks', 'groups'], updatedAt: at(0) });
const doc = (rkey, title) => db.space.set(key(ALICE, DOC, rkey), { createdAt: at(0), updatedAt: at(0), title, document: { title, pages: [] } });
doc('3laaaaaaaaaaa', 'Report');
doc('3laaaaaaaaaab', 'Letter');
db.space.set(key(ALICE, SHEET, '3lsssssssssss'), { createdAt: at(0), updatedAt: at(0), title: 'Budget', workbook: { sheets: [{ name: 'Sheet1', cells: { A1: { v: '1' } } }] } });
db.space.set(key(ALICE, DECK, '3lddddddddddd'), { $type: DECK, createdAt: at(0), updatedAt: at(0), title: 'Pitch', deck: newDeck() });
db.space.set(key(ALICE, FORM, '3lbbbbbbbbbbb'), { createdAt: at(0), updatedAt: at(1), title: 'Survey', items: [] });
db.space.set(key(ALICE, REF, G), { owner: ALICE, key: G, name: 'Club', addedAt: at(0) });
db.members.set(space, new Map());
db.group.set(`${space}|${ALICE}|cc.coffeencode.drive.group|self`, { name: 'Club', members: [], createdAt: at(0) });
db.group.set(`${space}|${ALICE}|${DOC}|3lccccccccccc`, { createdAt: at(0), updatedAt: at(1), title: 'Club notes', document: { title: 'Club notes', pages: [] } });

const p = await open(ALICE);
// What's listening to the window and document, by asking the ones who add to them.
await p.addInitScript(() => {
  const on = new Map();
  window.listening = () => [...on.values()].reduce((sum, set) => sum + set.size, 0);
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target), remove = target.removeEventListener.bind(target);
    target.addEventListener = (type, run, options) => {
      const id = `${target === window}${type}${Boolean(typeof options === 'object' ? options?.capture : options)}`;
      if (!on.has(id)) on.set(id, new Set());
      if (!options?.once) { on.get(id).add(run); options?.signal?.addEventListener('abort', () => on.get(id).delete(run)); }
      add(type, run, options);
    };
    target.removeEventListener = (type, run, options) => { on.get(`${target === window}${type}${Boolean(typeof options === 'object' ? options?.capture : options)}`)?.delete(run); remove(type, run, options); };
  }
});
const path = () => new URL(p.url()).pathname;
const same = () => p.evaluate(() => window.samePage === true);
const list = () => p.waitForSelector('#app .home .doc-list__item:has-text("Letter")');
const row = (title) => p.click(`.doc-list__item:has-text("${title}") .doc-list__title`);
const settle = async () => { let last; do { last = db.log.length; await p.waitForTimeout(300); } while (last !== db.log.length); };
const stored = (rkey, collection = DOC) => JSON.stringify(db.space.get(key(ALICE, collection, rkey)));
await p.goto(origin + '/app');
await list();
await settle();
await p.evaluate(() => { window.samePage = true; });

const READY = { Pitch: '[data-doc-workspace]:not([hidden])', Report: '.ProseMirror', Budget: '[data-doc-workspace]:not([hidden])', Survey: '[data-form-status]:has-text("Saved")' };
await step('each kind of file', async () => {
  const before = [];
  for (let round = 0; round < 3; round += 1) {
    for (const [title, ready] of Object.entries(READY)) {
      await row(title);
      await p.waitForSelector(ready);
      await p.waitForFunction((name) => document.title.includes(name), title);
      if (!await same()) throw new Error(`${title} was loaded`);
      if (round) { await p.goBack(); } else await p.click('.doc-bar__home');
      await p.waitForFunction(() => /^\/app(\/(docs|sheets|forms|decks))?$/.test(window.location.pathname) && document.querySelector('#app .home'));
      await p.click('[data-home-tab="all"]');
      await list();
    }
    await settle();
    before.push(await p.evaluate(() => window.listening()));
  }
  ok(await same(), 'opens and closes without a page load');
  ok(before[2] === before[1], 'and leaves nothing listening', before.join());
  ok(await p.evaluate(() => document.body.className === 'app-shell' && [...document.body.children].every((e) => e.matches('#app, template, script, .app-toast'))), 'or on the page', await p.evaluate(() => document.body.className + [...document.body.children].map((e) => e.className || e.id).join()));
});

await step('typing, then leaving at once', async () => {
  await row('Report');
  await p.waitForSelector('.ProseMirror-focused');
  await p.keyboard.type('Written in a hurry');
  await p.goBack();
  await list();
  ok(await same() && stored('3laaaaaaaaaaa').includes('Written in a hurry'), 'saves it first');
  await row('Budget');
  await p.waitForSelector(READY.Budget);
  await p.keyboard.type('77');
  await p.click('.doc-bar__home');
  await p.waitForSelector('#app .home');
  ok(await same() && stored('3lsssssssssss', SHEET).includes('77'), 'a cell that\'s being typed in too');
  await p.click('[data-home-tab="all"]');
  await list();
});

await step('one file after another', async () => {
  const report = stored('3laaaaaaaaaaa');
  await row('Letter');
  await p.waitForSelector('.ProseMirror-focused');
  await p.keyboard.type('Only in the letter');
  await p.keyboard.press('Control+s');
  await p.waitForSelector('.doc-bar__status:has-text("Saved at")');
  ok(stored('3laaaaaaaaaab').includes('Only in the letter') && stored('3laaaaaaaaaaa') === report, 'keeps to its own');
  await p.goBack();
  await list();
});

await step('when it can\'t be saved', async () => {
  await row('Letter');
  await p.waitForSelector('.ProseMirror-focused');
  await settle();
  db.fail.add(`com.atproto.space.putRecord ${DOC}`);
  db.fail.add('com.atproto.space.putRecord');
  await p.keyboard.type('Not yet saved');
  const where = path();
  await p.goBack();
  await p.click('dialog[open] button:has-text("Stay")');
  await p.waitForTimeout(200);
  ok(path() === where && await p.locator('.ProseMirror:has-text("Not yet saved")').count() === 1, 'you can stay', path());
  await p.click('.doc-bar__home');
  await p.click('dialog[open] button:has-text("Leave")');
  await p.waitForSelector('#app .home');
  ok(await same(), 'or leave');
  db.fail.clear();
  await p.click('[data-home-tab="all"]');
  await list();
  await row('Letter');
  await p.waitForSelector('.ProseMirror:has-text("Not yet saved")');
  ok(true, 'and it\'s there when it\'s opened again');
  await settle();
  await p.goBack();
  await list();
});

await step('a new file, and one deleted', async () => {
  await p.click('[data-menu-button="new"]');
  await p.click('[data-new-kind="document"]');
  await p.waitForSelector('.ProseMirror-focused');
  await p.keyboard.type('Brand new');
  await p.click('.doc-bar__home');
  await p.waitForSelector('.doc-list__item:has-text("Brand new")');
  ok(await same(), 'is in the list');
  await row('Brand new');
  await p.waitForSelector('.ProseMirror-focused');
  await settle();
  await p.click('.doc-menubar__item:has-text("File")');
  await p.click('.doc-menu__item:has-text("Delete")');
  db.slow = { [`com.atproto.space.listRecords ${DOC}`]: 800 };
  await p.click('dialog[open] button:has-text("Delete")');
  await p.waitForSelector('#app .home .doc-list__item');
  ok(await same() && await p.locator('.doc-list__item:has-text("Brand new")').count() === 0, 'and gone from it at once');
  db.slow = undefined;
  await settle();
});

await step('importing', async () => {
  await p.setInputFiles('[data-home-import-file]', { name: 'Trip.md', mimeType: 'text/markdown', buffer: Buffer.from('# Trip\n\nPack a coat') });
  await p.waitForSelector('.ProseMirror:has-text("Pack a coat")');
  await p.goBack();
  await p.waitForSelector('.doc-list__item:has-text("Trip")');
  ok(await same(), 'opens the new file, and Back closes it');
});

await step('a group\'s file', async () => {
  const locks = () => [...db.group.keys()].filter((k) => /lock/i.test(k)).length;
  await p.goto(origin + `/app/groups/${ALICE}/${G}`);
  await p.click('[data-group-files] .doc-list__item a >> nth=0');
  await p.waitForSelector('.ProseMirror-focused');
  ok(locks() === 1, 'is held while it\'s open', [...db.group.keys()].join(' '));
  await p.keyboard.type('From the club');
  await p.evaluate(() => { window.samePage = true; });
  await p.click('.doc-bar__home');
  await p.waitForSelector('[data-group-files] .doc-list__item');
  await settle();
  ok(await same() && !locks() && JSON.stringify([...db.group.values()]).includes('From the club'), 'and saved and let go of after');
  await p.click('[data-group-files] .doc-list__item a >> nth=0');
  await p.waitForSelector('.ProseMirror-focused');
  ok(locks() === 1, 'and can be opened again');
});
ok(!p.errors.length, 'no errors on the page', p.errors.join());
await finish();
