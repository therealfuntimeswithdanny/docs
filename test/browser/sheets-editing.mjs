// Moving, sorting, replacing and typing in a spreadsheet of your own, where it
// used to lose or scramble what was there.
import { ALICE, db, finish, key, ok, open, origin, step } from './harness.mjs';
const N = 'cc.coffeencode.docs.', SH = `${N}sheet`;
const now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, features: ['sheets'], updatedAt: now });

const p = await open(ALICE);
let made = 0;
const book = async (cells, other = {}) => {
  const id = `3laaaaaaaaa${'bcdefghijklmnop'[made += 1]}b`;
  const from = (all) => Object.fromEntries(Object.entries(all).map(([at, v]) => [at, typeof v === 'string' ? { v } : v]));
  db.space.set(key(ALICE, SH, id), {
    $type: SH, createdAt: now, updatedAt: now, title: `Book ${made}`,
    workbook: { tabs: [{ id: 'one', name: 'One', cells: from(cells) }, { id: 'two', name: 'Two', cells: from(other) }] },
  });
  await p.goto(`${origin}/app/sheets/${id}`);
  await p.waitForSelector('.sheet-grid td');
};
const cell = (at) => p.locator(`.sheet-grid td[data-r="${at.slice(1) - 1}"][data-c="${at.charCodeAt(0) - 65}"]`);
const shows = async (at) => (await cell(at).innerText()).trim();
const pick = async (at) => { await p.locator('[data-sheet-name-box]').fill(at); await p.keyboard.press('Enter'); };
const holds = async (at) => { await pick(at); return p.locator('[data-sheet-formula]').inputValue(); };
const press = (keys) => p.keyboard.press(keys);
const type = async (at, text) => { await pick(at); await p.keyboard.type(text); await press('Enter'); };
const same = async (want, what) => {
  const got = {};
  for (const at of Object.keys(want)) got[at] = await holds(at);
  ok(JSON.stringify(got) === JSON.stringify(want), what, got);
};
const context = async (target, item) => { await target.click({ button: 'right' }); await p.locator('.doc-menu--context').getByText(item, { exact: true }).last().click(); };
const menu = async (name, item) => { await p.locator('.doc-menubar').getByText(name, { exact: true }).click(); await p.locator('.doc-menu__item', { hasText: item }).first().click(); };

await step('cells that were cut are followed', async () => {
  await book({ A1: '5', A2: '6', C1: '=SUM(A1:A2)', C2: '=A1*2' }, { A1: '=One!A2' });
  await pick('A1:A2'); await press('ControlOrMeta+x');
  await pick('D4'); await press('ControlOrMeta+v');
  await same({ A1: '', A2: '', D4: '5', D5: '6', C1: '=SUM(D4:D5)', C2: '=D4*2' }, 'by the formulas that use them');
  await press('ControlOrMeta+z');
  await same({ A1: '5', D4: '', C1: '=SUM(A1:A2)' }, 'and undo puts it all back');
  await pick('A2'); await press('ControlOrMeta+x');
  await p.locator('.sheet-tab', { hasText: 'Two' }).click();
  await pick('B2'); await press('ControlOrMeta+v');
  await same({ B2: '6', A1: '=Two!B2' }, 'on another sheet too');
});

await step('what changes between cutting and pasting', async () => {
  await book({ A1: 'one', A2: 'two', A3: 'three' });
  await pick('A2'); await press('ControlOrMeta+x');
  await context(cell('A1'), 'Insert row above');
  await pick('C1'); await press('ControlOrMeta+v');
  await same({ A2: 'one', A3: '', A4: 'three', C1: 'two' }, 'with a row added, the same cell goes');
  await pick('A2'); await press('ControlOrMeta+x');
  await type('A2', 'new');
  await pick('C2'); await press('ControlOrMeta+v');
  await same({ A2: 'new', C2: 'one' }, 'something typed there since stays');
});

await step('sorting from a column heading', async () => {
  await book({ A1: 'pear', B1: '1', A2: 'apple', B2: '2', A3: 'fig', B3: '3' });
  await p.locator('.sheet-grid th[data-col-head="0"]').click({ position: { x: 20, y: 8 } });
  await menu('Data', 'A → Z');
  await same({ A1: 'apple', B1: '2', A2: 'fig', B2: '3', A3: 'pear', B3: '1' }, 'keeps rows together');
});

await step('find and replace', async () => {
  await book({ A1: '1', A2: '12', B1: '=A1+1' });
  await press('ControlOrMeta+f');
  await p.locator('[data-find-input]').fill('1');
  await p.locator('[data-replace-input]').fill('7');
  await p.locator('[data-replace-all]').click();
  await same({ A1: '7', A2: '72', B1: '=A1+1' }, 'leaves formulas alone');
});

await step('only the values', async () => {
  await book({ A1: '1', A2: '3', B1: '=A1/A2', C1: { v: '', s: { b: true } } });
  await pick('B1'); await press('ControlOrMeta+c');
  await pick('C1:C3'); await press('ControlOrMeta+Shift+v');
  const third = String(1 / 3).slice(0, 12);
  for (const at of ['C1', 'C2', 'C3']) { const v = await holds(at); ok(v.startsWith(third), `all of the number in ${at}`, v); }
  ok(Number(await cell('C1').evaluate((td) => getComputedStyle(td).fontWeight)) >= 600, 'the cell keeps its looks');
});

await step('currencies', async () => {
  await book({});
  for (const [at, v] of [['A1', '£5.50'], ['A2', '€1,200'], ['A3', '¥700'], ['A4', '$3']]) { await type(at, v); ok(await shows(at) === v, `${v} stays`, await shows(at)); }
  await type('B1', '8'); await pick('B1'); await menu('Format', 'Number: pounds');
  ok(await shows('B1') === '£8.00', 'and can be chosen', await shows('B1'));
});

await step('letters that take more than one key', async () => {
  await book({});
  await pick('A1');
  // As Windows says it: AltGr is Ctrl and Alt as well.
  await p.evaluate(() => {
    const at = document.activeElement;
    at.dispatchEvent(new KeyboardEvent('keydown', { key: '@', ctrlKey: true, altKey: true, modifierAltGraph: true, bubbles: true, cancelable: true }));
  });
  const editor = p.locator('.sheet-cell-editor');
  ok(await editor.isVisible() && await editor.inputValue() === '@', 'AltGr starts writing in the cell');
  await editor.evaluate((el) => {
    el.value = 'にほん';
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
  });
  ok(await editor.isVisible(), 'Enter that picks a word leaves the cell open');
  await press('Enter');
  ok(!await editor.isVisible() && await shows('A1') === 'にほん', 'the next one closes it', await shows('A1'));
});

await step('a double-click', async () => {
  await book({ A1: 'one', B2: 'two' });
  const editor = p.locator('.sheet-cell-editor');
  await cell('B2').dblclick();
  ok(await editor.isVisible() && await editor.inputValue() === 'two', 'opens a cell');
  await p.keyboard.type('!'); await press('Enter');
  ok(await shows('B2') === 'two!', 'to go on with what’s there', await shows('B2'));
  await cell('A1').click(); await p.waitForTimeout(700); await cell('A1').click();
  ok(!await editor.isVisible(), 'and two clicks apart don’t');
});

await step('percents, and text on a fill', async () => {
  await book({ A1: { v: '', s: { fmt: 'percent', dp: 0 } }, B1: { v: '0.05', s: { fmt: 'percent', dp: 0 } }, C1: { v: 'x', s: { fill: '#fff2a8' } } });
  await type('A1', '5'); await type('B1', '0.2');
  ok(await shows('A1') === '5%' && await shows('B1') === '20%', '5 is 5%, and what was a fraction stays one', [await shows('A1'), await shows('B1')]);
  await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const color = await p.evaluate(() => getComputedStyle(document.querySelector('td[data-r="0"][data-c="2"]')).color);
  ok(color === 'rgb(31, 31, 31)', 'text on a light fill is dark in the dark theme', color);
});

ok(!p.errors.length, 'no errors on the page', p.errors);
await finish();
