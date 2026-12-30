// Editing a group's spreadsheet together: typing at the same time, who's where,
// the same cell, undo, rows and tabs moving around someone, and watching.
import { addPerson, alice, at, bob, carol, makeGroup, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, shot, step } from './harness.mjs';
import { cell, confirm, context, copies, formula, heard, line, menu, pick, ready, shows, tabs, type } from './live-sheets-setup.mjs';

for (const did of [ALICE, BOB, CAROL]) {
  const k = key(did, 'cc.coffeencode.docs.settings', 'self');
  db.space.set(k, { ...db.space.get(k), features: ['groups', 'sheets'] });
}
const sent = [];
for (const page of [alice, bob, carol]) page.on('websocket', (socket) => { socket.on('framesent', ({ payload }) => { if (payload !== 'ping') sent.push(String(payload)); }); });
const rkey = () => at.file.split('/').pop();

await step('two people fill it in at the same time, and a third watches', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await addPerson('carol.test', /^Viewer/);
  await alice.goto(at.group);
  await alice.getByRole('button', { name: 'New spreadsheet' }).click();
  await ready(alice);
  at.file = alice.url().split('?')[0];
  await alice.locator('[data-sheet-title]').fill('Cleanup budget');
  await alice.keyboard.press('Enter');
  await type(alice, 'A1', 'Gloves', 'Tab');
  await alice.keyboard.type('12');
  await alice.keyboard.press('Enter');
  await until(() => copies(rkey()).length, 'it saves as a new spreadsheet');
  await Promise.all([bob.goto(at.file).then(() => ready(bob)), carol.goto(at.file).then(() => ready(carol))]);
  ok(await shows(bob, 'A1') === 'Gloves' && await bob.locator('[data-sheet-title]').inputValue() === 'Cleanup budget', 'the other person has the latest, saved or not');
  const list = async (page, col, values) => { await pick(page, `${col}2`); for (const value of values) { await page.keyboard.type(value, { delay: 15 }); await page.keyboard.press('Enter'); } };
  await Promise.all([list(alice, 'A', ['Bags', 'Tongs', 'Water']), list(bob, 'B', ['8', '20', '5', '=SUM(B1:B4)'])]);
  for (const [who, page] of Object.entries({ alice, bob, carol })) await until(async () => await shows(page, 'A4') === 'Water' && await shows(page, 'B5') === '45', `${who} has both columns, and the total`);
  ok(await carol.locator('.sheet-formula').count() === 0 && (await carol.locator('.group-file__banner').innerText()).includes('Alice and Bob are editing'), 'the third can only read');
  await until(() => copies(rkey())[0]?.workbook.tabs[0].cells.B5?.v === '=SUM(B1:B4)', 'it is saved');
  ok(new Set(copies(rkey()).map((copy) => copy.who)).size === 1, 'by one of them');
});

await step('who is here, and where', async () => {
  await pick(alice, 'A2');
  await alice.keyboard.press('Shift+ArrowDown');
  await until(async () => /rgb/.test(await cell(bob, 'A2').evaluate((td) => td.style.boxShadow)) && Boolean(await cell(bob, 'A3').evaluate((td) => td.style.boxShadow)), 'their cells have an outline');
  await until(async () => await bob.locator('.live-cell-name:visible').first().textContent() === 'Alice', 'with their name');
  ok((await cell(bob, 'A2').getAttribute('title')) === 'Alice is here', 'and on hovering', await cell(bob, 'A2').getAttribute('title'));
  await shot(bob, 'live-sheets');
  await until(async () => !await bob.locator('.live-cell-name:visible').count(), 'the name goes after a moment');
  await pick(bob, 'A2');
  ok(/var\(--sel\)|rgb/.test(await cell(bob, 'A2').evaluate((td) => td.style.boxShadow)), 'both of you in one cell');
  ok(await bob.locator('button.live-face').count() === 1, 'only people who write can be gone to', await bob.locator('.live-face').count());
});

await step('what someone changes flashes', async () => {
  await type(alice, 'D8', 'new');
  await bob.waitForSelector('.sheet-grid td.is-flash');
  ok(await shows(bob, 'D8') === 'new', 'where they wrote');
  await until(async () => { await pick(bob, 'F3'); return !await bob.locator('.sheet-grid td.is-flash').count(); }, 'and it stops');
});

await step('the same cell: whoever is last', async () => {
  await pick(alice, 'C1');
  await alice.keyboard.type('from Alice');
  await pick(bob, 'C1');
  await bob.keyboard.type('from Bob');
  await bob.keyboard.press('Enter');
  await until(async () => await shows(alice, 'C1') === 'from Bob' || await alice.locator('.sheet-cell-editor').isVisible(), 'it arrives while she types');
  ok(await alice.locator('.sheet-cell-editor').inputValue() === 'from Alice', 'and leaves what she is typing alone');
  await alice.keyboard.press('Enter');
  await until(async () => await shows(alice, 'C1') === 'from Alice' && await shows(bob, 'C1') === 'from Alice', 'the last one stays');
  await bob.locator('.sheet-grid').click({ position: { x: 300, y: 200 } });
  await bob.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(alice, 'C1') === 'from Bob' && await shows(bob, 'C1') === 'from Bob', 'undo brings back yours');
});

await step('undo takes back only what you did', async () => {
  await type(alice, 'A6', 'Alice row');
  await until(async () => await shows(bob, 'A6') === 'Alice row', 'hers arrives');
  await type(bob, 'A7', 'Bob row');
  await until(async () => await shows(alice, 'A7') === 'Bob row', 'and theirs');
  await alice.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(bob, 'A6') === '' && await shows(bob, 'A7') === 'Bob row', 'only hers is gone');
  await alice.keyboard.press('ControlOrMeta+Shift+z');
  await until(async () => await shows(bob, 'A6') === 'Alice row', 'and comes back');
});

await step('cutting, while someone adds a row above', async () => {
  await type(alice, 'F3', 'cut me');
  await type(alice, 'F4', 'stays');
  await pick(alice, 'F3');
  await alice.keyboard.press('ControlOrMeta+x');
  await until(async () => await shows(bob, 'F4') === 'stays', 'they have both');
  await context(bob, cell(bob, 'F2'), 'Insert row above');
  await until(async () => await shows(alice, 'F5') === 'stays', 'the row is there');
  await pick(alice, 'G1');
  await alice.keyboard.press('ControlOrMeta+v');
  await until(async () => await shows(bob, 'G1') === 'cut me' && await shows(bob, 'F4') === '' && await shows(bob, 'F5') === 'stays', 'the cell that was cut is the one that moves');
  await alice.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(bob, 'F4') === 'cut me' && await shows(bob, 'G1') === '', 'undo puts it back');
  await bob.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(alice, 'F3') === 'cut me', 'and the row goes');
  await pick(alice, 'F3');
  await alice.keyboard.press('Shift+ArrowDown');
  await alice.keyboard.press('Delete');
  await until(async () => await shows(bob, 'F4') === '', 'cleared');
});

await step('rows added above where someone is typing', async () => {
  await pick(bob, 'E5');
  await bob.keyboard.type('=B1+B5');
  await context(alice, cell(alice, 'A3'), 'Insert row above');
  await until(async () => await shows(bob, 'A4') === 'Tongs', 'the row is there');
  ok(await bob.locator('.sheet-cell-editor').inputValue() === '=B1+B6', 'what they type still means the same cells', await bob.locator('.sheet-cell-editor').inputValue());
  await bob.keyboard.press('Enter');
  await until(async () => await shows(alice, 'E6') === '57' && await shows(alice, 'E5') === '', 'and lands in the row it began in');
  await pick(alice, 'B6');
  ok(await formula(alice) === '=SUM(B1:B5)', 'the total grew with it', await formula(alice));
  await pick(bob, 'E6');
  await bob.keyboard.type('nowhere to go');
  await context(alice, cell(alice, 'A6'), 'Delete row 6');
  const cellGone = heard(bob, /The cell you were typing in was deleted/);
  await until(async () => !await bob.locator('.sheet-cell-editor').isVisible() && await cellGone(), 'a row deleted under them says so');
  await alice.keyboard.press('ControlOrMeta+z');
  await until(async () => await shows(bob, 'B6') === '45', 'undone, it is back for both');
});

await step('sorting, while someone is in the middle of it', async () => {
  await pick(bob, 'A4');
  await pick(alice, 'A1');
  await alice.keyboard.press('Shift+ArrowDown');
  await alice.keyboard.press('Shift+ArrowDown');
  await alice.keyboard.press('Shift+ArrowDown');
  await alice.keyboard.press('Shift+ArrowRight');
  await Promise.all([type(bob, 'D1', 'mine'), menu(alice, 'Data', 'Sort by this column, A → Z')]);
  const column = async (page) => (await Promise.all([1, 2, 3, 4, 5, 6].map(async (r) => `${await shows(page, `A${r}`)} ${await shows(page, `B${r}`)} ${await shows(page, `D${r}`)}`))).join('|');
  await until(async () => { const [a, b, c] = await Promise.all([column(alice), column(bob), column(carol)]); return a === b && b === c && a.startsWith('Bags 8') && a.includes('mine'); }, 'everyone has the same rows');
});

await step('tabs', async () => {
  await alice.click('[data-action="addTab"]');
  await until(async () => (await tabs(bob)).length === 2, 'a new one is there for both');
  await type(alice, 'B2', '7');
  await until(async () => await bob.locator('.sheet-tab').nth(1).locator('.sheet-tab__people i').count() === 1, 'a dot shows who is on it');
  ok(await alice.locator('.sheet-tab').nth(0).locator('.sheet-tab__people i').count() === 1, 'on the other one too');
  await until(async () => { await bob.locator('button.live-face').first().click(); return await bob.locator('.sheet-tab').nth(1).getAttribute('aria-selected') === 'true' && await bob.locator('[data-sheet-name-box]').inputValue() === 'B3'; }, 'clicking a face goes to where they are');
  await alice.locator('.sheet-tab').nth(0).click();
  await pick(alice, 'F1');
  await alice.keyboard.type('=Sheet2!B2*2');
  await alice.keyboard.press('Enter');
  await bob.locator('.sheet-tab').nth(1).dblclick();
  await bob.locator('dialog[open] input').fill('Prices');
  await confirm(bob, 'Rename');
  await until(async () => (await tabs(alice))[1] === 'Prices', 'renamed for both');
  await pick(alice, 'F1');
  ok(await formula(alice) === '=Prices!B2*2' && await shows(alice, 'F1') === '14', 'with the formulas that use it', await formula(alice));
  await context(alice, alice.locator('.sheet-tab').nth(1), 'Delete');
  await confirm(alice, 'Delete sheet');
  const sheetGone = heard(bob, /The sheet you were on was deleted/);
  await until(async () => (await tabs(bob)).length === 1 && await sheetGone(), 'deleted while someone is on it, they go to the next');
  await alice.keyboard.press('ControlOrMeta+z');
  await until(async () => (await tabs(bob)).join() === (await tabs(alice)).join() && (await tabs(bob)).length === 2, 'and undo brings it back');
});

await step('formatting and titles', async () => {
  await bob.locator('.sheet-tab').nth(0).click();
  await alice.locator('.sheet-tab').nth(0).click();
  await pick(alice, 'A1');
  await alice.keyboard.press('ControlOrMeta+b');
  await pick(bob, 'A1');
  await bob.keyboard.press('ControlOrMeta+i');
  const look = (page) => cell(page, 'A1').evaluate((td) => { const s = getComputedStyle(td); return `${s.fontWeight} ${s.fontStyle}`; });
  await until(async () => await look(alice) === '700 italic' && await look(bob) === '700 italic', 'both apply');
  await bob.locator('[data-sheet-title]').fill('Beach budget');
  await bob.keyboard.press('Enter');
  await until(async () => await alice.locator('[data-sheet-title]').inputValue() === 'Beach budget' && await carol.locator('h1').first().textContent() === 'Beach budget', 'the title is shared too');
});

await step('losing the connection', async () => {
  live.down = true;
  for (const socket of live.sockets) socket.cut();
  await until(async () => /Not connected/.test(await line(bob)), 'it says so');
  await type(bob, 'A9', 'written offline');
  await type(alice, 'C9', 'also offline');
  live.down = false;
  await until(async () => await shows(alice, 'A9') === 'written offline' && await shows(bob, 'C9') === 'also offline', 'what was written meanwhile goes in');
});

await step('the server can\'t read any of it', async () => {
  const all = sent.join('\n');
  const kinds = (t) => sent.filter((frame) => frame.startsWith(`{"t":"${t}"`)).length;
  ok(kinds('init') && kinds('steps') > 10 && kinds('cursor') && kinds('saved'), 'what it was sent was looked at', ['init', 'steps', 'cursor', 'saved'].map(kinds));
  const readable = ['Gloves', 'Bags', '=SUM(', 'budget', 'offline', 'Prices', '"cells"', '"ops"', '2026-'].filter((word) => all.includes(word));
  ok(!readable.length, 'no title, cell or time is in it', readable);
});

await step('opened again, it is all there', async () => {
  await until(() => JSON.stringify(copies(rkey())[0]).includes('written offline'), 'saved');
  await Promise.all([alice, bob].map(async (page) => { await page.reload(); await ready(page); }));
  await until(async () => await shows(alice, 'A9') === 'written offline' && await shows(bob, 'C9') === 'also offline', 'for both');
});

await step('on a phone', async () => {
  await bob.setViewportSize({ width: 390, height: 780 });
  await until(async () => await bob.locator('.live-face').count() > 0, 'who else is there still shows');
  await pick(alice, 'B3');
  await type(bob, 'A10', 'from a phone');
  await until(async () => await shows(alice, 'A10') === 'from a phone', 'and writing works');
  ok(await bob.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out at the side');
  const box = await bob.locator('.live-face').first().boundingBox();
  ok(box && box.x >= 0 && box.x + box.width <= 390, 'the faces are on the screen', box);
  await shot(bob, 'live-sheets-phone');
});

for (const page of [alice, bob, carol]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
