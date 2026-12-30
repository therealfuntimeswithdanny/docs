// Dates in the order someone types them, times, and printing.
import { writeFile } from 'node:fs/promises';
import { ALICE, BOB, db, finish, key, ok, open, origin, step } from './harness.mjs';

const D = 'cc.coffeencode.docs.sheet', SHARE = 'cc.coffeencode.docs.sheetShare', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
for (const who of [ALICE, BOB]) db.space.set(key(who, SET, 'self'), { $type: SET, theme: 'light', features: ['sheets'], updatedAt: now });
const workbook = (cells, more = {}) => ({ tabs: [{ id: 'one', name: 'Costs', cells: Object.fromEntries(Object.entries(cells).map(([at, v]) => [at, typeof v === 'string' ? { v } : v])), ...more }] });
let made = 0;
const book = async (p, cells, more) => {
  made += 1;
  const rkey = `3ldates${String.fromCharCode(96 + made).repeat(6)}`;
  db.space.set(key(ALICE, D, rkey), { $type: D, createdAt: now, updatedAt: now, title: 'Dates', workbook: workbook(cells, more) });
  await p.goto(`${origin}/app/sheets/${rkey}`);
  await p.waitForSelector('.sheet-grid td');
  await p.waitForFunction(() => document.querySelector('[data-doc-status]').textContent === 'All changes saved');
  return rkey;
};
const at = (name) => { const [, letter, row] = /^([A-Z])(\d+)$/.exec(name); return `td[data-r="${row - 1}"][data-c="${letter.charCodeAt(0) - 65}"]`; };
const shows = async (p, name) => (await p.locator(at(name)).first().innerText()).trim();
const pick = async (p, name) => { await p.fill('[data-sheet-name-box]', name); await p.press('[data-sheet-name-box]', 'Enter'); };
const type = async (p, name, text) => { await pick(p, name); await p.keyboard.type(text); await p.keyboard.press('Enter'); };
const menu = async (p, name, item) => { await p.click(`[data-doc-menubar] >> text=${name}`); await p.locator('.doc-menu__item', { hasText: item }).first().click(); };

const uk = await open(ALICE, { locale: 'en-GB' });
await step('typed in Britain', async () => {
  await book(uk, {});
  await type(uk, 'A1', '5/3/2026'); await type(uk, 'A2', '31 Dec 2026'); await type(uk, 'A3', '=A1+7'); await type(uk, 'B1', '9:00'); await type(uk, 'B2', '5:30 pm'); await type(uk, 'B3', '=B2-B1');
  const seen = await Promise.all(['A1', 'A2', 'A3', 'B1', 'B2', 'B3'].map((name) => shows(uk, name)));
  ok(seen.join() === '05/03/2026,31 Dec 2026,12/03/2026,9:00,17:30,8:30', 'day first, and hours between two times', seen);
  await pick(uk, 'A1');
  ok(await uk.inputValue('[data-sheet-formula]') === '2026-03-05', 'kept so it’s the same day for everyone');
  await pick(uk, 'B1:B3');
  ok((await uk.textContent('[data-sheet-summary]')).startsWith('Sum: 35:00'), 'hours are added up as hours', await uk.textContent('[data-sheet-summary]'));
});
await step('pasted, and the other way around', async () => {
  await pick(uk, 'D1');
  await uk.evaluate(() => navigator.clipboard.writeText('4/5/2026\t4/5/2026\n12/25/2026\t25/12/2026'));
  await uk.keyboard.press('Control+v');
  await pick(uk, 'D1'); const first = await uk.inputValue('[data-sheet-formula]');
  await pick(uk, 'E1'); const second = await uk.inputValue('[data-sheet-formula]');
  ok(first === '2026-04-05' && second === '2026-05-04', 'each column goes by its own dates', [first, second]);
  await menu(uk, 'Format', 'I type dates month first');
  await type(uk, 'F1', '5/3/2026');
  ok(await shows(uk, 'F1') === '05/03/2026' && await shows(uk, 'A1') === '05/03/2026', 'what’s there stays');
  await pick(uk, 'F1');
  ok(await uk.inputValue('[data-sheet-formula]') === '2026-05-03', 'and the next is month first');
  await uk.waitForFunction(() => document.querySelector('[data-doc-status]').textContent.includes('May 3'));
  ok(db.space.get(key(ALICE, SET, 'self')).dateOrder === 'mdy' && db.space.get(key(ALICE, SET, 'self')).features.includes('sheets'), 'saved with the other settings');
  await pick(uk, 'A1'); await menu(uk, 'Format', 'date, 31 Jan 2026');
  ok(await shows(uk, 'A1') === '5 Mar 2026', 'and any date can be written another way', await shows(uk, 'A1'));
  delete db.space.get(key(ALICE, SET, 'self')).dateOrder;
});

const cells = { A1: { v: 'Month', s: { b: true, fill: '#188038', color: '#ffffff' } }, B1: { v: 'Sales', s: { b: true, fill: '#fff2a8' } }, C1: 'A note that is much longer than its column is wide', ...Object.fromEntries(Array.from({ length: 120 }, (_, i) => [[`A${i + 2}`, { v: `2026-${String(i % 12 + 1).padStart(2, '0')}-01`, s: { date: 'dmy' } }], [`B${i + 2}`, `£${1000 + i}`]]).flat()) };
const charts = { c1: { kind: 'column', tab: 'one', cells: 'A1:B7', row: 1, col: 4, x: 0, y: 0, w: 480, h: 300, heads: true, names: true, title: 'Sales' } };
await step('on paper', async () => {
  db.space.get(key(ALICE, SET, 'self')).theme = 'dark';
  await book(uk, cells, { frozenRows: 1, charts });
  const seen = await uk.evaluate(async () => {
    window.dispatchEvent(new Event('beforeprint'));
    const box = document.querySelector('.sheet-print');
    const found = { rows: box.querySelectorAll('tr').length, charts: box.querySelectorAll('figure svg').length, head: box.querySelector('thead').textContent, screen: getComputedStyle(box).display };
    window.dispatchEvent(new Event('afterprint'));
    return { ...found, left: document.querySelectorAll('.sheet-print').length, body: document.body.className.includes('printing') };
  });
  ok(seen.rows === 121 && seen.charts === 1 && seen.head.startsWith('Month') && seen.screen === 'none' && !seen.left && !seen.body, 'every row, the chart and nothing on screen', seen);
  const pdf = await uk.pdf({ preferCSSPageSize: true, printBackground: true });
  await writeFile(new URL('./.out/sheet.pdf', import.meta.url), pdf);
  ok((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length >= 3, 'and it goes on to as many pages as it takes', pdf.length);
  await uk.evaluate(() => { window.printed = 0; window.print = () => { window.printed += 1; }; });
  await menu(uk, 'File', 'Print this sheet');
  ok(await uk.evaluate(() => window.printed) === 1, 'from the menu too');
});
await step('someone with the link', async () => {
  db.repo.set(key(ALICE, SHARE, '3lprintaaaaaa'), { $type: SHARE, createdAt: now, updatedAt: now, title: 'Shared costs', workbook: workbook(cells, { charts }) });
  const bob = await open(BOB);
  await bob.goto(`${origin}/app/sheets/${ALICE}/3lprintaaaaaa`);
  await bob.waitForSelector('.sheet-grid td');
  await bob.evaluate(() => { window.print = () => { window.dispatchEvent(new Event('beforeprint')); }; });
  await bob.click('[data-shared-download]'); await bob.click('[data-download="print"]');
  ok(await bob.locator('.sheet-print tr').count() === 121, 'can print it as well');
  ok(!bob.errors.length, 'no errors on their page', bob.errors);
});
ok(!uk.errors.length, 'no errors on the page', uk.errors);
await finish();
