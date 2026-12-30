// Borders, and text that wraps: rows as tall as their text, exactly.
import { writeFile } from 'node:fs/promises';
import { ALICE, db, finish, key, ok, open, origin, shot, step } from './harness.mjs';

const D = 'cc.coffeencode.docs.sheet', SET = 'cc.coffeencode.docs.settings', now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['sheets'], updatedAt: now });
const p = await open(ALICE);
let made = 0;
const book = async (cells, more = {}) => {
  made += 1;
  const rkey = `3lborder${String.fromCharCode(96 + made).repeat(5)}`;
  db.space.set(key(ALICE, D, rkey), { $type: D, createdAt: now, updatedAt: now, title: 'Invoice', workbook: { tabs: [{ id: 'one', name: 'S', cells: Object.fromEntries(Object.entries(cells).map(([at, v]) => [at, typeof v === 'string' ? { v } : v])), ...more }] } });
  await p.goto(`${origin}/app/sheets/${rkey}`);
  await p.waitForSelector('.sheet-grid td');
  await p.waitForFunction(() => document.querySelector('[data-doc-status]').textContent === 'All changes saved');
  return () => db.space.get(key(ALICE, D, rkey)).workbook.tabs[0].cells;
};
const td = (name) => p.locator(`.sheet-grid td[data-r="${name.slice(1) - 1}"][data-c="${name.charCodeAt(0) - 65}"]`);
const pick = async (name) => { await p.fill('[data-sheet-name-box]', name); await p.press('[data-sheet-name-box]', 'Enter'); };
const css = (name, what) => td(name).evaluate((el, prop) => getComputedStyle(el)[prop], what);
const save = async () => { await p.keyboard.press('Control+s'); await p.waitForFunction(() => /^Saved at/.test(document.querySelector('[data-doc-status]').textContent)); };
// Whether each row is where the grid thinks it is, and none of its text is cut.
const inPlace = () => p.evaluate(() => {
  const rows = [...document.querySelectorAll('.sheet-grid tr')].filter((tr) => tr.querySelector('[data-row-head]'));
  return { off: rows.filter((tr) => Math.abs(tr.getBoundingClientRect().height - parseFloat(tr.style.height)) > 0.5).map((tr) => tr.textContent.slice(0, 12)), cut: [...document.querySelectorAll('.cell-lines')].filter((el) => el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent.slice(0, 20)) };
});
const fine = async (what) => { const { off, cut } = await inPlace(); ok(!off.length && !cut.length, what, { off, cut }); };
const LONG = 'Two nights in Leeds, breakfast included, with parking behind the station and a late check-out on Sunday';

await step('borders', async () => {
  const cells = await book({ B2: 'Item', C2: 'Price', B3: 'Pears', C3: '£4' });
  await pick('B2:C3');
  await p.click('[data-action="borders"]');
  await p.click('[data-border="all"]');
  ok(await css('B2', 'borderRightWidth') === '1px' && await css('B2', 'borderRightColor') === 'rgb(31, 31, 31)' && await css('A2', 'borderRightColor') === 'rgb(31, 31, 31)', 'all of them', [await css('B2', 'borderRightColor'), await css('A2', 'borderRightColor')]);
  await p.selectOption('.border-menu select', 'thick');
  await p.click('[data-border="outer"]');
  ok(await css('C2', 'borderRightWidth') === '3px' && await css('B2', 'borderRightWidth') === '1px' && await css('B1', 'borderBottomWidth') === '3px', 'thicker around, and the panel stays');
  await shot(p, 'sheets-borders');
  await fine('rows stay as tall as they were');
  await p.keyboard.press('Escape');
  await save();
  ok(cells().C3.s.br === 'thick' && cells().B2.s.bt === 'thick' && !cells().A2, 'kept', cells());
  await p.keyboard.press('Control+z');
  ok(await css('C2', 'borderRightWidth') === '1px', 'undone');
  await p.keyboard.press('Control+Shift+Digit6');
  ok(await css('B2', 'borderRightColor') !== 'rgb(31, 31, 31)' && await css('B1', 'borderBottomColor') !== 'rgb(31, 31, 31)', 'none, by the keyboard');
  await pick('A1'); await p.keyboard.press('Control+Shift+Digit7');
  ok(await css('A1', 'borderTopWidth') !== '0px' && await css('A1', 'borderLeftWidth') !== '0px', 'the first cell has all of its sides');
  await fine('and is no taller');
});
await step('wrapping', async () => {
  const cells = await book({ A1: 'Name', A2: LONG, B2: '£120', A3: 'after', D4: { v: LONG, s: { size: 16, b: true, wrap: true, bb: 'thick', bt: 'medium' } }, E6: { v: LONG, s: { wrap: true, font: 'Georgia', i: true } }, F7: { v: 'one\ntwo\nthree' }, A9: { v: LONG, s: { wrap: true, va: 'top', fill: '#fff2a8' } } }, { merges: ['A9:C9'], frozenRows: 1 });
  const before = (await td('A2').boundingBox()).height;
  await pick('A2'); await p.click('[data-action="wrap"]');
  const after = (await td('A2').boundingBox()).height;
  ok(before === 24 && after > 100, 'its row grows', [before, after]);
  await fine('every row fits its text');
  await shot(p, 'sheets-wrap');
  await p.click('[data-doc-menubar] >> text=Format'); await p.click('text=Column width…');
  await p.fill('dialog[open] input', '400'); await p.click('dialog[open] >> text=Set width');
  await p.waitForFunction((was) => document.querySelector('td[data-r="1"][data-c="0"]').getBoundingClientRect().height < was / 2, after);
  await fine('less so in a wider column');
  await pick('A2'); await p.keyboard.press('F2');
  const editor = p.locator('.sheet-cell-editor');
  ok(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && getComputedStyle(el).whiteSpace === 'pre-wrap'), 'and it wraps while it’s written');
  await p.keyboard.press('Escape');
  await pick('B3'); await p.keyboard.type('a'); await p.keyboard.press('Alt+Enter'); await p.keyboard.type('b'); await p.keyboard.press('Enter');
  ok((await td('B3').boundingBox()).height > 38, 'a new line makes room for itself', (await td('B3').boundingBox()).height);
  await pick('B2'); await p.click('[data-doc-menubar] >> text=Format'); await p.click('text=Align to the middle');
  ok(await css('B2', 'verticalAlign') === 'middle', 'aligned in a tall row');
  await save();
  ok(cells().A2.s.wrap === true && cells().B2.s.va === 'middle', 'kept');
});
await step('many, scrolled through and printed', async () => {
  await book(Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`A${i + 1}`, { v: `${i} ${LONG.slice(0, 10 + (i * 7) % 90)}`, s: { wrap: true, bb: 'thin' } }])));
  await pick('A1200');
  await p.waitForTimeout(200);
  const box = await td('A1200').boundingBox(), view = await p.locator('[data-sheet-grid]').boundingBox();
  ok(box && box.y >= view.y && box.y + box.height <= view.y + view.height + 1, 'goes to the right place', [box, view]);
  await fine('rows far down are right too');
  const pdf = await p.pdf({ preferCSSPageSize: true, printBackground: true });
  await writeFile(new URL('./.out/borders.pdf', import.meta.url), pdf);
  ok((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length > 20, 'printed');
});
ok(!p.errors.length, 'no errors on the page', p.errors);
await finish();
