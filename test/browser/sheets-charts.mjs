// Charts in a spreadsheet: making one, changing it, moving it, and seeing it
// where the spreadsheet can only be read.
import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const N = 'cc.coffeencode.docs.', SH = `${N}sheet`, now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, features: ['sheets'], updatedAt: now });
const table = [['Region', 'Q1', 'Q2', 'Q3', 'Q4'], ['North', '$1,200', '$1,800', '$1,500', '$2,400'], ['South', '$900', '$700', '$1,100', '$1,300'], ['West', '$400', '$650', '$800', '$720']];
const cells = Object.fromEntries(table.flatMap((row, r) => row.map((v, c) => [`${'ABCDE'[c]}${r + 1}`, { v }])));
db.space.set(key(ALICE, SH, '3laaaaaaaaaaa'), { $type: SH, createdAt: now, updatedAt: now, title: 'Sales', workbook: { tabs: [{ id: 'one', name: 'Sales', cells }, { id: 'two', name: 'Notes', cells: { A1: { v: 'Day' }, B1: { v: 'Visits' }, ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [[`A${i + 2}`, { v: `2026-04-${String(i + 1).padStart(2, '0')}` }], [`B${i + 2}`, { v: String(40 + Math.round(30 * Math.sin(i / 3)) + i) }]]).flat()) } }] } });

const p = await open(ALICE, { width: 1400, height: 900 });
p.on('dialog', (d) => d.accept());
const status = () => p.locator('[data-doc-status]').innerText();
const until = async (check, what) => {
  const end = Date.now() + 20_000;
  let done = false;
  while (!(done = await check()) && Date.now() < end) await p.waitForTimeout(80);
  ok(done, what, done ? '' : await status().catch(() => ''));
};
const saved = (tab = 0) => Object.values(priv(ALICE, SH)[0]?.value.workbook.tabs[tab]?.charts ?? {});
const cell = (at) => { const [, col, row] = /^([A-Z])(\d+)$/.exec(at); return p.locator(`.sheet-grid td[data-r="${row - 1}"][data-c="${col.charCodeAt(0) - 65}"]`); };
const go = async (at) => { const box = p.locator('[data-sheet-name-box]'); await box.fill(at); await box.press('Enter'); };
const type = async (at, text) => { await go(at); await p.keyboard.type(text); await p.keyboard.press('Enter'); };
const chart = p.locator('.sheet-editor .sheet-chart');
const saveNow = async () => { const was = priv(ALICE, SH)[0].value.updatedAt; await p.keyboard.press('Control+s'); await until(() => priv(ALICE, SH)[0].value.updatedAt !== was, 'saved'); };

await step('making one', async () => {
  await p.goto(`${origin}/app/sheets/3laaaaaaaaaaa`);
  await p.waitForSelector('.sheet-grid td');
  await go('B2');
  await p.click('[data-doc-toolbar] [data-action="insertChart"]');
  await chart.waitFor();
  ok(await p.locator('[data-chart-panel]').isVisible(), 'its panel opens');
  ok(await p.locator('[data-chart-cells]').inputValue() === 'A1:E4', 'it takes the cells around');
  ok(await p.locator('[data-chart-flag="heads"]').isChecked() && await p.locator('[data-chart-flag="names"]').isChecked() && await p.locator('[data-chart-flag="byRow"]').isChecked(), 'and reads them as people do');
  ok(/^Column chart of North, South, and West, 4 values each, from A1:E4\. North: lowest \$1,200, highest \$2,400\.$/.test(await chart.getAttribute('aria-label')), 'it says what it shows', await chart.getAttribute('aria-label'));
  ok(await chart.locator('svg path[fill^="var(--chart-"]').count() === 12, 'a bar for each number');
  ok(await p.locator('.sheet-grid td.is-charted').count() === 20, 'its cells are marked');
  await shot(p, 'chart-new');
});

await step('changing it', async () => {
  await p.fill('[data-chart-title]', 'Sales by quarter');
  ok((await chart.locator('svg').textContent()).includes('Sales by quarter'), 'the title shows as it is typed');
  await p.press('[data-chart-title]', 'Enter');
  await p.locator('[data-chart-kinds] label', { hasText: 'Line' }).click();
  await p.locator('[data-chart-flag="smooth"]').check();
  await saveNow();
  ok(saved().length === 1 && saved()[0].kind === 'line' && saved()[0].title === 'Sales by quarter' && saved()[0].smooth === true && saved()[0].tab === 'one', 'it is saved', saved());
  const before = await chart.locator('svg').innerHTML();
  await type('B2', '$9,000');
  await until(async () => await chart.locator('svg').innerHTML() !== before, 'it follows its cells');
  ok(await p.locator('[data-chart-panel]').isVisible(), 'the panel stays while cells are changed');
  await p.keyboard.press('Control+z');
  await until(async () => await chart.locator('svg').innerHTML() === before, 'undo too');
  await go('A1:C4');
  await p.click('[data-chart-use]');
  await until(async () => await p.locator('[data-chart-cells]').inputValue() === 'A1:C4', 'other cells, picked');
  await p.fill('[data-chart-cells]', 'nowhere');
  await p.press('[data-chart-cells]', 'Enter');
  ok(/isn’t a range/.test(await p.locator('[data-chart-note]').innerText()), 'nonsense is said to be');
  await p.fill('[data-chart-cells]', 'Notes!A:B');
  await p.press('[data-chart-cells]', 'Enter');
  await until(async () => /^Sales by quarter\. Line chart of Visits, 30 values, from/.test(await chart.getAttribute('aria-label')), 'whole columns of another sheet');
  await shot(p, 'chart-other-sheet');
  await p.keyboard.press('Tab');
  await p.click('[data-chart-close]');
  await p.keyboard.press('Control+z');
  await until(async () => /from A1:C4/.test(await chart.getAttribute('aria-label')), 'undo from the chart itself');
});

await step('moving and resizing', async () => {
  await chart.click();
  const from = await chart.boundingBox();
  await p.mouse.move(from.x + 100, from.y + 20);
  await p.mouse.down();
  await p.mouse.move(from.x + 180, from.y + 90, { steps: 4 });
  await p.mouse.up();
  let at = await chart.boundingBox();
  ok(Math.abs(at.x - from.x - 80) <= 2 && Math.abs(at.y - from.y - 70) <= 2, 'dragged', [from, at]);
  const corner = await chart.locator('.sheet-chart__handle.is-se').boundingBox();
  await p.mouse.move(corner.x + 5, corner.y + 5);
  await p.mouse.down();
  await p.mouse.move(corner.x + 65, corner.y + 45, { steps: 4 });
  await p.mouse.up();
  const wide = await chart.boundingBox();
  ok(Math.abs(wide.width - at.width - 60) <= 2 && Math.abs(wide.height - at.height - 40) <= 2, 'made larger', [at, wide]);
  await p.keyboard.press('ArrowRight');
  at = await chart.boundingBox();
  ok(Math.abs(at.x - wide.x - 8) <= 1, 'the arrow keys move it', [wide, at]);
  await saveNow();
  const { row } = saved()[0];
  await go('A2');
  await p.click('.doc-menubar__item >> nth=3');
  await p.click('text=Row above');
  await saveNow();
  ok(saved()[0].cells === 'A1:C5' && saved()[0].row === row + 1, 'a row added above takes it and its cells along', saved()[0]);
});

await step('two, a copy of the sheet, and deleting', async () => {
  await chart.click();
  await p.keyboard.press('Control+d');
  ok(await chart.count() === 2, 'duplicated');
  await p.keyboard.press('Delete');
  ok(await chart.count() === 1, 'and deleted');
  await p.locator('.sheet-tab').first().click({ button: 'right' });
  await p.click('.doc-menu--context >> text=Duplicate');
  await until(async () => await chart.count() === 1 && await p.locator('.sheet-tab[aria-selected="true"]').innerText() !== 'Sales', 'the copy has it too');
  await type('B2', '$5');
  await saveNow();
  ok(saved(1)[0].tab === priv(ALICE, SH)[0].value.workbook.tabs[1].id && saved(1)[0].tab !== 'one', 'showing its own cells');
});

await step('reading it', async () => {
  await p.locator('.sheet-tab').first().click();
  await p.click('.doc-bar [data-action="share"]');
  await p.locator('[data-share-access]').selectOption('link');
  await p.locator('[data-share-confirm] .button--primary, [data-share-confirm-on]').first().click();
  await until(() => pub(ALICE, `${N}sheetShare`).length > 0, 'shared by link');
  const v = await open(BOB, { width: 1200, height: 800, colorScheme: 'dark' });
  await v.goto(`${origin}/app/sheets/${ALICE}/3laaaaaaaaaaa`);
  const seen = v.locator('.sheet-chart');
  await seen.waitFor();
  ok(await seen.getAttribute('role') === 'img' && /^Sales by quarter\. Line chart/.test(await seen.getAttribute('aria-label')), 'someone with the link sees it');
  ok(await seen.locator('.sheet-chart__handle, button').count() === 0, 'and cannot change it');
  const box = await seen.boundingBox();
  await v.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await v.locator('.sheet-chart__tip').waitFor();
  ok(/^Q?\S+[\s\S]*\$/.test(await v.locator('.sheet-chart__tip').innerText()), 'hovering gives the numbers', await v.locator('.sheet-chart__tip').innerText());
  await shot(v, 'chart-shared-dark');
});
await finish();
