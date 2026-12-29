// The other kinds of files of your own, open on two devices: a spreadsheet (and
// one that a form fills in), a presentation and a form.
import { newDeck } from '../../src/client/decks/themes.ts';
import { bothTogether, DECK, device, F, FORM, old, put, SHEET, stored, until, wait } from './live-own-setup.mjs';
import { ALICE, BOB, db, finish, key, live, ok, priv, shot, step } from './harness.mjs';

const R = 'cc.coffeencode.drive.formResponse';
const save = (page) => page.keyboard.press('Control+s');
const title = async (page, words) => { const box = page.locator('.doc-bar__title'); await box.fill(words); await box.press('Enter'); };
const two = async (path, ready) => { const a = await device(path); await a.waitForSelector(ready); const b = await device(path); await b.waitForSelector(ready); await bothTogether(a, b); return [a, b]; };
const fine = async (...pages) => { for (const page of pages) { ok(!page.errors.length, 'no errors on the page', page.errors); await page.context().close(); } };

const sheet = async () => step('a spreadsheet', async () => {
  put(SHEET, { title: 'Costs', folder: '3lfolderfolde', workbook: { tabs: [{ id: 'a', name: 'Sheet1', cells: { A1: { v: 'Item' } } }] } });
  const [a, b] = await two(`/app/sheets/${F}`, '.sheet-grid td');
  const cell = (page, r, c) => page.locator(`.sheet-grid td[data-r="${r}"][data-c="${c}"]`).first();
  const type = async (page, r, c, words) => { await cell(page, r, c).click(); await page.keyboard.type(words); await page.keyboard.press('Enter'); };
  await type(a, 1, 0, 'Tea');
  await until(async () => await cell(b, 1, 0).innerText() === 'Tea', 'spreadsheet: a cell typed in one shows in the other');
  await type(b, 1, 1, '3');
  await until(async () => await cell(a, 1, 1).innerText() === '3', 'spreadsheet: and back');
  await until(() => { const { cells } = stored(SHEET).workbook.tabs[0]; return cells.A2?.v === 'Tea' && cells.B2?.v === '3'; }, 'spreadsheet: it’s saved');
  ok(stored(SHEET).folder === '3lfolderfolde', 'spreadsheet: in its folder');
  await title(b, 'Prices');
  await until(async () => await a.inputValue('.doc-bar__title') === 'Prices' && stored(SHEET).title === 'Prices', 'spreadsheet: so does a new name');
  await fine(a, b);
});

const deck = async () => step('a presentation', async () => {
  put(DECK, { title: 'Talk', deck: newDeck() });
  const [a, b] = await two(`/app/decks/${F}`, '.deck-canvas__overlay');
  const slides = (page) => page.locator('[data-doc-workspace] [data-slide]').count();
  await title(a, 'Beach talk');
  await until(async () => await b.inputValue('.doc-bar__title') === 'Beach talk', 'presentation: a new name shows in the other');
  const before = stored(DECK).deck.slides?.length ?? 1;
  await b.locator('.doc-menubar__item', { hasText: 'Slide' }).click();
  await b.locator('.doc-menu').getByText('New slide').first().click();
  await until(() => stored(DECK).title === 'Beach talk' && (stored(DECK).deck.slides?.length ?? 0) === before + 1, 'presentation: a new slide from the other is saved');
  await slides(a);
  await fine(a, b);
});

const form = async () => {
  const items = [{ id: 'q1', type: 'short', title: 'Name' }], settings = { accepting: true, limitOne: false };
  await step('a form', async () => {
    put(FORM, { title: 'RSVP', description: '', items, settings, published: true, tags: ['3ltagtagtagt'] });
    db.questions.set(F, { updatedAt: old, title: 'RSVP', items, settings });
    const [a, b] = await two(`/app/forms/${F}`, '.form-item');
    await a.fill('[data-form-heading]', 'Garden party');
    await until(async () => await b.inputValue('[data-form-heading]') === 'Garden party', 'form: what’s typed in one shows in the other');
    await b.fill('[data-item="q1"] [data-field="title"]', 'Your name');
    await until(async () => await a.inputValue('[data-item="q1"] [data-field="title"]') === 'Your name', 'form: and back');
    await until(() => stored(FORM).title === 'Garden party' && stored(FORM).items[0].title === 'Your name', 'form: it’s saved');
    await until(() => db.questions.get(F).items[0].title === 'Your name' && db.questions.get(F).title === 'Garden party', 'form: and what people answer keeps up');
    ok(stored(FORM).published === true && stored(FORM).tags?.length === 1 && !('owner' in stored(FORM)), 'form: it’s still live, with its tags, and still yours alone', stored(FORM));
    // Closing it on one closes it.
    await b.click('[data-form-tab="settings"]');
    await b.uncheck('[data-setting="accepting"]');
    await until(() => db.questions.get(F).settings.accepting === false, 'form: closing it on one closes it');
    await b.check('[data-setting="accepting"]');
    await until(() => db.questions.get(F).settings.accepting === true, 'form: and opening it opens it');
    // An answer, and a spreadsheet for them, made on the device that doesn't save.
    db.space.set(key(BOB, R, '3lanswerans'), { $type: R, createdAt: old, updatedAt: old, answers: [{ question: 'q1', value: 'Bob here' }] });
    for (const page of [a, b]) await page.click('[data-form-tab="responses"]');
    await b.getByText('1 response').first().waitFor();
    await b.click('text=Link to Sheets');
    await b.waitForSelector('text=View in Sheets');
    await until(() => Boolean(stored(FORM).sheet?.rkey), 'form: a spreadsheet linked on one is kept');
    await a.click('[data-form-tab="questions"]');
    await a.fill('[data-form-heading]', 'Garden party!');
    await until(() => stored(FORM).title === 'Garden party!' && Boolean(stored(FORM).sheet?.rkey), 'form: whichever of them saves');
    await shot(a, 'live-own-form');
    await fine(a, b);
  });
  await step('a spreadsheet that a form fills in', async () => {
    const [{ rkey }] = priv(ALICE, SHEET).filter(({ value }) => value.form);
    const cells = () => JSON.stringify(stored(SHEET, rkey).workbook);
    ok(cells().includes('Bob here'), 'it has the first answer');
    const [a, b] = await two(`/app/sheets/${rkey}`, '.sheet-grid td');
    db.space.set(key(BOB, R, '3lanswerlat'), { $type: R, createdAt: old, updatedAt: old, answers: [{ question: 'q1', value: 'Late one' }] });
    await a.reload(); await a.waitForSelector('.sheet-grid td'); await bothTogether(a, b);
    await until(() => cells().includes('Late one'), 'a new answer is added while it’s open on both');
    await wait(800);
    ok(cells().split('Late one').length === 2 && cells().split('Bob here').length === 2, 'once', cells());
    ok(stored(SHEET, rkey).form === F, 'and it’s still linked');
    await fine(a, b);
  });
};

const only = process.argv[2];
await Promise.all(Object.entries({ sheet, deck, form }).filter(([name]) => !only || name === only).map(([, run]) => run()));
await live.worker.stop();
await finish();
