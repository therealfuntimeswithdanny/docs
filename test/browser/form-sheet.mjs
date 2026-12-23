// A form's linked spreadsheet: new responses are never saved over.
import { ALICE, BOB, db, finish, key, ok, open, origin, priv, step } from './harness.mjs';

const R = 'cc.coffeencode.drive.formResponse',
  D = 'cc.coffeencode.drive.form',
  SH = 'cc.coffeencode.docs.sheet',
  SET = 'cc.coffeencode.docs.settings',
  F = '3laaaaaaaaaaa';
const now = '2026-12-20T10:00:00.000Z';
const items = [{ id: 'q1', type: 'short', title: 'Name' }];
const settings = { accepting: true, limitOne: true };
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms', 'sheets'], updatedAt: now });
db.space.set(key(ALICE, D, F), { $type: D, createdAt: now, updatedAt: now, title: 'RSVP', items, settings, published: true });
db.questions.set(F, { updatedAt: now, title: 'RSVP', items, settings });
const answer = (value) => ({ $type: R, createdAt: now, updatedAt: now, answers: [{ question: 'q1', value }] });
db.space.set(key(ALICE, R, 'self'), answer('Alice here'));

await step('a spreadsheet changed elsewhere isn’t saved over', async () => {
  const p = await open(ALICE);
  await p.goto(`${origin}/app/forms/${F}?tab=responses`);
  await p.waitForSelector('text=1 response');
  await p.click('text=Link to Sheets');
  await p.waitForSelector('text=View in Sheets');
  await p.waitForTimeout(1500);
  const [{ rkey }] = priv(ALICE, SH);
  const sheet = () => db.space.get(key(ALICE, SH, rkey));
  ok(sheet().workbook.tabs.some((tab) => tab.rowKeys), 'rows carry their keys');

  await p.goto(`${origin}/app/sheets/${rkey}`);
  await p.waitForSelector('text=Alice here');
  ok(sheet().workbook.tabs.some((tab) => tab.rowKeys), 'and keep them');
  // New responses arrive from somewhere else while it's open.
  db.space.set(key(ALICE, SH, rkey), { ...sheet(), title: 'Changed elsewhere', updatedAt: new Date().toISOString() });
  const title = p.locator('.doc-bar__title');
  await title.fill('Mine');
  await title.press('Enter');
  await p.waitForSelector('text=This spreadsheet has changed');
  ok(sheet().title === 'Changed elsewhere', 'the newer one is still there', sheet().title);
  await p.click('text=Save mine as a copy');
  await p.waitForFunction((old) => !location.pathname.endsWith(old), rkey);
  ok(priv(ALICE, SH).some(({ value }) => value.title === 'Copy of Mine' && !value.form), 'mine is kept as a copy');
});

await step('unsaved edits to a sheet that has since changed are offered, not applied', async () => {
  const [{ rkey }] = priv(ALICE, SH).filter(({ value }) => value.form);
  const p = await open(ALICE);
  await p.addInitScript(([name, value]) => {
    if (!sessionStorage.getItem('set')) { localStorage.setItem(name, value); sessionStorage.setItem('set', '1'); }
  }, [`docs:sheet-backup:${ALICE}:${rkey}`, JSON.stringify({ savedAt: Date.now() + 60_000, base: 'older', record: { ...db.space.get(key(ALICE, SH, rkey)), title: 'Unsaved' } })]);
  await p.goto(`${origin}/app/sheets/${rkey}`);
  await p.waitForSelector('text=Unsaved edits');
  await p.click('text=Ask me later');
  await p.reload();
  await p.waitForSelector('text=Unsaved edits');
  ok(db.space.get(key(ALICE, SH, rkey)).title !== 'Unsaved', 'still there later, and not applied');
  await p.click('text=Save my edits as a copy');
  await p.waitForFunction((old) => !location.pathname.endsWith(old), rkey);
  ok(priv(ALICE, SH).length === 3, 'kept as a copy');
});

await step('a response that arrives before it’s opened is added', async () => {
  db.space.set(key(BOB, R, 'self'), answer('Bob too'));
  const [{ rkey }] = priv(ALICE, SH).filter(({ value }) => value.form);
  const p = await open(ALICE);
  await p.goto(`${origin}/app/sheets/${rkey}`);
  await p.waitForSelector('text=Bob too');
  ok(true, 'added on opening');
});

await finish();
