// A spreadsheet of nearly 3 MB: importing one, saving, changing, sharing and
// finding it again. The pretend host takes no more than a real one does.
import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, step } from './harness.mjs';
const N = 'cc.coffeencode.docs.', SH = `${N}sheet`;
db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, features: ['sheets'], updatedAt: '2026-12-20T10:00:00.000Z' });

const ROWS = 30_000;
const csv = (rows) => Array.from({ length: rows }, (_, r) => (r ? [`2026-${String(1 + (r % 12)).padStart(2, '0')}-${String(1 + (r % 28)).padStart(2, '0')}`, `Item ${(r * 7919) % 9973}`, ((r * 104729) % 99991) / 100, r === rows - 1 ? 'lastplace' : ['Ana', 'Ben', 'Chidi'][r % 3]].join(',') : 'Date,What,Cost,Who')).join('\n');
const p = await open(ALICE);
p.on('dialog', (d) => d.accept());
const status = () => p.locator('[data-doc-status]').innerText();
const until = async (check, what, ms = 25_000) => {
  const end = Date.now() + ms;
  let done = false;
  while (!(done = await check()) && Date.now() < end) await p.waitForTimeout(100);
  ok(done, what, done ? '' : await status().catch(() => ''));
};
const saved = () => priv(ALICE, SH)[0]?.value;
const cell = (page, at) => { const [, col, row] = /^([A-Z])(\d+)$/.exec(at); return page.locator(`.sheet-grid td[data-r="${row - 1}"][data-c="${col.charCodeAt(0) - 65}"]`); };
const go = async (page, at) => { const box = page.locator('[data-sheet-name-box]'); await box.fill(at); await box.press('Enter'); await cell(page, at).waitFor(); };
const type = async (at, text) => { await go(p, at); await p.keyboard.type(text); await p.keyboard.press('Enter'); };
const load = (rows, name) => p.locator('[data-sheet-import-file]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(csv(rows)) });

await step('importing and saving', async () => {
  await p.goto(`${origin}/app/sheets/3laaaaaaaaaaa`);
  await p.waitForSelector('.sheet-grid td');
  await load(ROWS, 'Ledger.csv');
  await until(async () => /^Imported Ledger\.csv\. /.test(await status()), 'every row is taken');
  await go(p, `D${ROWS}`);
  ok(await cell(p, `D${ROWS}`).innerText() === 'lastplace', 'down to the last');
  await until(() => typeof saved()?.workbook.packed === 'string', 'it is saved, compressed');
  ok(Object.keys(saved().workbook).join() === 'packed,about' && JSON.stringify(saved()).length < 1_000_000, 'in one record');
});

let took = 0;
await step('changing it', async () => {
  await type('F1', `=SUM(C2:C${ROWS})`);
  await until(async () => Number((await cell(p, 'F1').innerText()).replace(/[^\d.]/g, '')) > 1e6, 'a sum of all of it');
  await go(p, 'F2');
  took = await p.evaluate(async () => {
    const grid = document.querySelector('[data-sheet-grid]');
    grid.focus();
    const press = (key) => (document.activeElement ?? grid).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const start = performance.now();
    press('Delete');
    for (let i = 0; i < 10; i += 1) press('ArrowDown');
    return performance.now() - start;
  });
  ok(took < 2500, 'moving around stays quick', took);
  await type('F2', 'first');
  await type('F2', 'second');
  await p.keyboard.press('Control+z');
  await until(async () => await cell(p, 'F2').innerText() === 'first', 'undo');
  await p.keyboard.press('Control+z');
  await until(async () => await cell(p, 'F2').innerText() === '', 'and again');
  await p.keyboard.press('Control+y');
  await until(async () => await cell(p, 'F2').innerText() === 'first', 'redo');
  const was = saved().updatedAt;
  await until(() => saved().updatedAt !== was, 'it is saved again');
});

await step('more than fits', async () => {
  await load(ROWS, 'Again.csv');
  await until(async () => /Could not import Again\.csv: with it, this spreadsheet would be too large to save \(.* MB; the most is 3 MB\)/.test(await status()), 'is said before it goes in');
  ok(await p.locator('.sheet-tab').count() === 1, 'and nothing changed');
});

await step('opening it again', async () => {
  await p.reload();
  await p.waitForSelector('.sheet-grid td');
  ok(await cell(p, 'F2').innerText() === 'first' && await cell(p, 'A1').innerText() === 'Date', 'it is all there');
  await go(p, `D${ROWS}`);
  ok(await cell(p, `D${ROWS}`).innerText() === 'lastplace', 'down to the last row');
});

await step('the public copy', async () => {
  await p.locator('[data-action="share"]').first().click();
  await p.locator('[data-share-access]').selectOption('link');
  await p.locator('[data-share-confirm] .button--primary, [data-share-confirm-on]').first().click();
  await until(() => typeof pub(ALICE, `${N}sheetShare`)[0]?.value.workbook.packed === 'string', 'sharing it');
  const v = await open(BOB);
  await v.goto(`${origin}/app/sheets/${ALICE}/3laaaaaaaaaaa`);
  await v.waitForSelector('.sheet-grid td');
  ok(await cell(v, 'F2').innerText() === 'first' && await cell(v, 'B2').innerText() === 'Item 7919', 'someone else reads it');
  await v.close();
});

await step('finding it', async () => {
  await p.goto(`${origin}/app/sheets`);
  await p.getByText('Ledger').first().waitFor();
  await p.locator('input[type="search"]').first().fill('lastplace');
  await until(async () => await p.getByText('Ledger').first().isVisible(), 'by what is in its last row', 10_000);
  await p.locator('input[type="search"]').first().fill('nothinglikethis');
  await until(async () => !await p.getByText('Ledger').first().isVisible().catch(() => false), 'and not by what is not', 10_000);
});

await step('a host that takes less', async () => {
  db.most = 150 * 1024;
  await p.goto(`${origin}/app/sheets/3laaaaaaaaaaa`);
  await p.waitForSelector('.sheet-grid td');
  const was = saved().updatedAt;
  await type('F3', 'more');
  await until(async () => /too large for your account.s host/.test(await status()), 'says so');
  ok(saved().updatedAt === was, 'and what was there stays');
  await p.waitForTimeout(5500);
  await p.goto(`${origin}/app/sheets/3laaaaaaaaaaa`);
  await p.waitForSelector('.sheet-grid td');
  ok(await cell(p, 'F3').innerText() === 'more', 'with the change kept in this browser');
  db.most = undefined;
  await until(() => saved().updatedAt !== was, 'and saved once it can be');
});

console.log(`moving around: ${Math.round(took)} ms`);
ok(!p.errors.length, 'no errors on the page', p.errors);
await finish();
