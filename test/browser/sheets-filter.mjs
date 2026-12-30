// Filters: choosing which rows show, and that the others are never touched.
import { ALICE, BOB, db, finish, key, ok, open, origin, shot, step } from './harness.mjs';

const D = 'cc.coffeencode.docs.sheet', SHARE = 'cc.coffeencode.docs.sheetShare', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['sheets'], updatedAt: now });
const ROWS = [['Name', 'City', 'Paid'], ['Ada', 'Leeds', '£120'], ['Bo', 'York', '£80'], ['Cy', 'Leeds', '£300'], ['Di', 'Hull', '£80'], ['Ed', 'York', '£45']];
const cells = () => Object.fromEntries(ROWS.flatMap((row, r) => row.map((v, c) => [`${'ABC'[c]}${r + 1}`, { v }])));
const p = await open(ALICE);
let made = 0;
const book = async (more = {}, extra = {}) => {
  made += 1;
  const rkey = `3lfilter${String.fromCharCode(96 + made).repeat(5)}`;
  db.space.set(key(ALICE, D, rkey), { $type: D, createdAt: now, updatedAt: now, title: 'Payments', workbook: { tabs: [{ id: 'one', name: 'S', cells: { ...cells(), ...extra }, ...more }] } });
  await p.goto(`${origin}/app/sheets/${rkey}`);
  await p.waitForSelector('.sheet-grid td');
  await p.waitForFunction(() => document.querySelector('[data-doc-status]').textContent === 'All changes saved');
  return () => db.space.get(key(ALICE, D, rkey)).workbook.tabs[0];
};
const YORK = { filter: { cells: 'A1:C6', cols: { B: { hide: ['York'] } } } };
const td = (name) => p.locator(`.sheet-grid td[data-r="${name.slice(1) - 1}"][data-c="${name.charCodeAt(0) - 65}"]`);
const pick = async (name) => { await p.fill('[data-sheet-name-box]', name); await p.press('[data-sheet-name-box]', 'Enter'); };
const heads = () => p.locator('.sheet-grid [data-row-head]').evaluateAll((all) => all.slice(0, 7).map((th) => th.textContent).join());
const status = () => p.textContent('[data-doc-status]');
// What's in the cells, hidden ones too, once saved.
const saved = async (tab) => { await p.keyboard.press('Control+s'); await p.waitForFunction(() => /^Saved at/.test(document.querySelector('[data-doc-status]').textContent)); const all = tab().cells; return (col, to = 8) => Array.from({ length: to }, (_, i) => all[`${col}${i + 1}`]?.v ?? '').join(); };

await step('making one', async () => {
  const tab = await book();
  await pick('B2');
  await p.click('[data-action="filter"]');
  ok(await p.locator('[data-filter]').count() === 3, 'a button on each heading');
  await p.click('[data-filter="1"]');
  ok((await p.locator('.filter-menu__value').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')).join() === 'Hull 1,Leeds 2,York 2', 'lists the values', await p.locator('.filter-menu__value').allInnerTexts());
  await shot(p, 'sheets-filter-menu');
  await p.locator('.filter-menu__value', { hasText: 'York' }).click();
  await p.click('.filter-menu >> text=Apply');
  ok(await heads() === '1,2,4,5,7,8,9', 'the rows that don’t fit are gone', await heads());
  await pick('A2');
  ok(await p.textContent('[data-sheet-summary]') === 'Showing 3 of 5 rows', 'and it says so', await p.textContent('[data-sheet-summary]'));
  await shot(p, 'sheets-filter-on');
  await p.keyboard.press('ArrowDown');
  ok(await p.inputValue('[data-sheet-name-box]') === 'A4', 'arrow keys pass over them');
  await p.click('[data-filter="2"]');
  await p.selectOption('.filter-menu select', 'gt'); await p.fill('.filter-menu [aria-label="Value"]', '100'); await p.keyboard.press('Enter');
  ok(await heads() === '1,2,4,7,8,9,10', 'a condition as well', await heads());
  await p.keyboard.press('Control+z');
  ok(await heads() === '1,2,4,5,7,8,9', 'undone');
  await p.click('[data-filter="1"]'); await p.click('.filter-menu >> text=Clear'); 
  ok(await p.locator('.filter-menu .button').isDisabled(), 'something has to be ticked');
  await p.fill('.filter-menu [type="search"]', 'hu'); await p.click('.filter-menu__value'); await p.keyboard.press('Enter');
  ok(await heads() === '1,5,7,8,9,10,11', 'only the one picked', await heads());
  await saved(tab);
  ok(JSON.stringify(tab().filter) === '{"cells":"A1:C6","cols":{"B":{"show":["Hull"]}}}', 'kept', tab().filter);
  await pick('A1'); await p.keyboard.press('Alt+ArrowDown');
  ok(await p.locator('.filter-menu').isVisible(), 'by the keyboard'); await p.keyboard.press('Escape');
  ok(!await p.locator('.filter-menu').isVisible() && await p.evaluate(() => document.activeElement.hasAttribute('data-sheet-grid')), 'and back');
  await p.keyboard.press('Control+Shift+L');
  ok(await heads() === '1,2,3,4,5,6,7' && !await p.locator('[data-filter]').count(), 'gone again');
});
await step('on a short screen', async () => {
  await p.setViewportSize({ width: 1000, height: 440 });
  await p.click('[data-action="filter"]'); await p.click('[data-filter="1"]');
  ok(await p.locator('.filter-menu').evaluate((el) => { const box = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(box.left + 40, box.top + 12)); }), 'the menu is over the toolbar, not under it');
  await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 1280, height: 860 });
});
await step('deleting leaves hidden rows', async () => {
  const tab = await book(YORK);
  await pick('A2:C5'); await p.keyboard.press('Delete');
  let has = await saved(tab);
  ok(has('A', 6) === 'Name,,Bo,,,Ed', 'their values', has('A', 6));
  await p.keyboard.press('Control+z'); await pick('A2:A5');
  await p.click('[data-doc-menubar] >> text=Data'); await p.click('text=Delete selected rows');
  has = await saved(tab);
  ok(has('A', 6) === 'Name,Bo,Ed,,,' && tab().filter.cells === 'A1:C3', 'and the rows themselves', [has('A', 6), tab().filter]);
});
await step('copying and pasting pass over them', async () => {
  const tab = await book(YORK, { F2: { v: 'x' }, F3: { v: 'y' }, F4: { v: 'z' } });
  await pick('A2:A5'); await p.keyboard.press('Control+c');
  ok((await p.evaluate(() => navigator.clipboard.readText())).split('\n').join() === 'Ada,Cy,Di', 'copies what shows');
  await pick('F2'); await p.keyboard.press('Control+v');
  const has = await saved(tab);
  ok(has('F', 6) === ',Ada,y,Cy,Di,', 'and pastes into what shows', has('F', 6));
  await p.evaluate(() => navigator.clipboard.writeText('1\n2\n3')); await pick('G2'); await p.keyboard.press('Control+v');
  ok((await saved(tab))('G', 6) === ',1,,2,3,', 'from elsewhere too', (await saved(tab))('G', 6));
  await pick('A2:A5'); await p.keyboard.press('Control+x'); 
  ok(/can.t be cut/.test(await status()), 'cutting says why not', await status());
  await pick('H2'); await p.keyboard.press('Control+v');
  ok((await saved(tab))('A', 6) === 'Name,Ada,Bo,Cy,Di,Ed', 'and takes nothing away');
});
await step('writing in it', async () => {
  const tab = await book(YORK);
  await pick('B2'); await p.keyboard.type('York'); await p.keyboard.press('Enter');
  ok((await heads()).startsWith('1,2,4'), 'a row stays while it’s written in', await heads());
  await p.click('[data-doc-menubar] >> text=Data'); await p.click('text=Apply the filter again');
  ok(await heads() === '1,4,5,7,8,9,10', 'until it’s applied again', await heads());
  await pick('A7'); await p.keyboard.type('Flo'); await p.keyboard.press('Tab'); await p.keyboard.type('Leeds'); await p.keyboard.press('Enter');
  await saved(tab);
  ok(tab().filter.cells === 'A1:C7', 'a row under it becomes part of it', tab().filter.cells);
  await p.click('[data-filter="0"]'); await p.click('text=Sort Z → A');
  ok((await saved(tab))('A', 7) === 'Name,Flo,Ed,Di,Cy,Bo,Ada', 'sorted under the headings, hidden rows too', (await saved(tab))('A', 7));
});
await step('someone with the link', async () => {
  db.repo.set(key(ALICE, SHARE, '3lfilteredaaa'), { $type: SHARE, createdAt: now, updatedAt: now, title: 'Payments', workbook: { tabs: [{ id: 'a', name: 'S', cells: cells(), ...YORK }] } });
  const bob = await open(BOB);
  await bob.goto(`${origin}/app/sheets/${ALICE}/3lfilteredaaa`);
  await bob.waitForSelector('.sheet-grid td');
  const text = await bob.innerText('.sheet-grid');
  ok(text.includes('Ada') && !text.includes('Ed') && await bob.locator('.sheet-filter.is-on').count() === 1 && !await bob.locator('[data-filter]').count(), 'sees the same rows');
  ok(!bob.errors.length, 'no errors on their page', bob.errors);
});
ok(!p.errors.length, 'no errors on the page', p.errors);
await finish();
