// Formulas that go wrong: the spreadsheet they're in opens all the same, for
// its owner and for whoever it's shared with.
import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const N = 'cc.coffeencode.docs.', SH = `${N}sheet`, ID = '3laaaaaaaaaaa';
const now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, features: ['sheets'], updatedAt: now });
db.space.set(key(ALICE, SH, ID), {
  $type: SH, createdAt: now, updatedAt: now, title: 'Positions',
  workbook: { tabs: [{ id: 'one', name: 'One', cells: { A1: { v: '4' }, A2: { v: '5' }, B1: { v: '6' }, B2: { v: '7' } } }] },
});

const p = await open(ALICE);
const cell = (page, at) => page.locator(`.sheet-grid td[data-r="${at.slice(1) - 1}"][data-c="${at.charCodeAt(0) - 65}"]`);
const stored = () => priv(ALICE, SH)[0].value.workbook.tabs[0].cells;
const until = async (check, what) => {
  const end = Date.now() + 15_000;
  let done = false;
  while (!(done = await check()) && Date.now() < end) await p.waitForTimeout(100);
  ok(done, what);
};
// The last can't be worked out at all: there's no month to name.
const FORMULAS = [
  ['D1', '=INDEX(A1:A2,3/2)', '4'], ['D2', '=INDEX(A1:B2,0,0)', '4'], ['D3', '=VLOOKUP(4,A1:B2,1.5,FALSE)', '4'],
  ['D4', '=HLOOKUP(4,A1:B2,1.5,FALSE)', '4'], ['D5', '=TEXT(1E+300,"mmm")', '#ERROR!'], ['D6', '=A1+B1', '10'],
];
const shows = async (page, who) => {
  await page.waitForSelector('.sheet-grid td');
  for (const [at, formula, answer] of FORMULAS) {
    const text = await cell(page, at).innerText();
    ok(text === answer, `${who}: ${formula} is ${answer}`, text);
  }
};

await step('typing them', async () => {
  await p.goto(`${origin}/app/sheets/${ID}`);
  await p.waitForSelector('.sheet-grid td');
  for (const [at, formula] of FORMULAS) {
    await cell(p, at).click();
    await p.keyboard.type(formula);
    await p.keyboard.press('Enter');
  }
  await shows(p, 'typed');
  await until(() => FORMULAS.every(([at, formula]) => stored()[at]?.v === formula), 'they are saved');
});

await step('opening it again', async () => {
  await p.reload();
  await shows(p, 'opened again');
  await shot(p, 'sheet-errors');
});

let v;
await step('sharing it', async () => {
  await p.locator('[data-action="share"]').first().click();
  await p.locator('[data-share-access]').selectOption('link');
  await p.locator('[data-share-confirm] .button--primary, [data-share-confirm-on]').first().click();
  await until(() => pub(ALICE, `${N}sheetShare`).length > 0, 'shared by link');
  v = await open(BOB);
  await v.goto(`${origin}/app/sheets/${ALICE}/${ID}`);
  await shows(v, 'shared');
});
for (const [name, page] of Object.entries({ p, v })) ok(page && !page.errors.length, `no page errors (${name})`, page?.errors);
await finish();
