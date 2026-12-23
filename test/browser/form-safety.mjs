// What keeps a form's answers from being lost: the one answer someone gave,
// the owner's view of all of them, and a question deleted by mistake.
import { readFile } from 'node:fs/promises';
import { ALICE, BOB, close, db, finish, key, ok, open, origin, step } from './harness.mjs';

const R = 'cc.coffeencode.drive.formResponse',
  D = 'cc.coffeencode.drive.form',
  SET = 'cc.coffeencode.docs.settings',
  F = '3laaaaaaaaaaa';
const now = '2026-12-20T10:00:00.000Z';
const items = [{ id: 'q1', type: 'short', title: 'Name' }];
const settings = { accepting: true, limitOne: true, allowEdit: false };
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms'], updatedAt: now });
db.space.set(key(ALICE, D, F), { $type: D, createdAt: now, updatedAt: now, title: 'RSVP', items, settings, published: true });
db.questions.set(F, { updatedAt: now, title: 'RSVP', items, settings });
const answer = (value) => ({ $type: R, createdAt: now, updatedAt: now, answers: [{ question: 'q1', value }] });
const stored = (did) => db.space.get(key(did, R, 'self'))?.answers[0].value;
const form = `${origin}/app/forms/${ALICE}/${F}`;

await step('an earlier answer that can’t be read is never replaced', async () => {
  db.space.set(key(ALICE, R, 'self'), answer('FIRST'));
  db.fail.add(`com.atproto.space.listRecords ${R}`);
  const p = await open(ALICE);
  await p.goto(form);
  await p.waitForSelector('[data-sign-in-again]:not([hidden])');
  ok((await p.locator('#q-q1').count()) === 0, 'no blank form to send over it');
  db.fail.clear();
  await p.click('[data-retry]');
  await p.waitForSelector("text=You've already responded");
  ok(stored(ALICE) === 'FIRST', 'the answer is as it was');
});

await step('answering from a second tab keeps the first answer', async () => {
  db.space.delete(key(ALICE, R, 'self'));
  const p = await open(ALICE);
  await p.goto(form);
  await p.fill('#q-q1', 'SECOND TAB');
  db.space.set(key(ALICE, R, 'self'), answer('FIRST TAB'));
  await p.click('.form-fill button[type=submit]');
  await p.waitForSelector("text=You've already responded");
  ok(stored(ALICE) === 'FIRST TAB', 'the first one stands', stored(ALICE));
});

await step('a first answer, and leaving with one unsent', async () => {
  db.space.delete(key(ALICE, R, 'self'));
  const p = await open(ALICE);
  await p.goto(form);
  await p.waitForSelector('#q-q1');
  const asks = () => p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  ok(!(await asks()), 'nothing typed, nothing asked');
  await p.fill('#q-q1', 'Hello');
  ok(await asks(), 'asks while an answer is unsent');
  await p.click('.form-fill button[type=submit]');
  await p.waitForSelector('.form-message__heading');
  ok(stored(ALICE) === 'Hello' && !(await asks()), 'sent, and no more asking');
});

await step('responses that can’t be read are said to be missing', async () => {
  db.space.set(key(ALICE, R, 'self'), answer('=HYPERLINK("https://example.com")'));
  db.space.set(key(BOB, R, 'self'), answer('Bob was here'));
  db.unreadable = new Set([BOB]);
  const p = await open(ALICE);
  await p.goto(`${origin}/app/forms/${F}?tab=responses`);
  await p.waitForSelector('[data-results-warning]:not([hidden])', { timeout: 15000 });
  ok((await p.innerText('[data-results-count]')) === '1 response', 'counts what was read');
  db.unreadable = undefined;
  await p.click('[data-results-refresh]');
  await p.waitForSelector('text=2 responses');
  ok(await p.locator('[data-results-warning]').isHidden(), 'warning gone once read');

  const [download] = await Promise.all([p.waitForEvent('download'), p.click('[data-results-csv]')]);
  const csv = await readFile(await download.path(), 'utf8');
  ok(csv.includes('Bob was here') && csv.includes('"\'=HYPERLINK('), 'CSV has the answers, with no live formula', csv);

  await p.click('[data-view="individual"]');
  await p.click('[data-hide-account]');
  await p.click('.app-dialog__danger');
  await p.waitForSelector('text=1 response');
  await p.waitForTimeout(1500);
  const hidden = db.space.get(key(ALICE, D, F)).hiddenResponses;
  ok(hidden?.length === 1 && hidden[0].endsWith(' *'), 'the account is removed, not one response', JSON.stringify(hidden));
});

await step('a deleted question can be put back', async () => {
  const p = await open(ALICE);
  await p.goto(`${origin}/app/forms/${F}`);
  await p.waitForSelector('.form-item');
  await p.click('.form-item [data-remove]');
  await p.click('.app-dialog__danger');
  await p.waitForSelector('.app-toast__action');
  ok((await p.locator('.form-item').count()) === 0, 'deleted after asking');
  await p.click('.app-toast__action');
  await p.waitForSelector('.form-item');
  await p.waitForTimeout(1500);
  ok(db.space.get(key(ALICE, D, F)).items[0].id === 'q1', 'back with the same id');
});

// As the owner: the pretend PDS can't show a form to anyone else. Reading
// one's own answers is the same request either way.
await step('someone who has never answered gets the form', async () => {
  db.space.delete(key(ALICE, R, 'self'));
  db.missing = new Set([ALICE]);
  const p = await open(ALICE);
  await p.goto(form);
  await p.waitForSelector('#q-q1');
  ok(true, 'the form opens');
  db.missing = undefined;
});

await finish();
