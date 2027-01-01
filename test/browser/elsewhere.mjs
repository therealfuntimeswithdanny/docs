// One of your own files open in two tabs, or on two devices: neither writes over
// what the other saved, and nothing typed in either is lost.

import { newDeck } from '../../src/client/decks/themes.ts';
import { ALICE, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';

const N = 'cc.coffeencode.docs.', V = 'cc.coffeencode.drive.', SET = `${N}settings`;
const old = '2026-12-20T10:00:00.000Z';
const F = '3laaaaaaaaaaa';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['sheets', 'decks', 'templates'], updatedAt: old });
const text = (words) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: words } });
const document = { title: 'First', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [text('Hello')] }] };
const workbook = { tabs: [{ id: 'a', name: 'Sheet1', cells: { A1: { v: 'Hello' } } }] };
const KINDS = [
  { noun: 'document', collection: `${N}document`, path: '/app/document', body: { document }, backup: 'docs:backup' },
  { noun: 'spreadsheet', collection: `${N}sheet`, path: '/app/sheets', body: { workbook }, backup: 'docs:sheet-backup' },
  { noun: 'presentation', collection: `${V}deck`, path: '/app/decks', body: { deck: newDeck() }, backup: 'docs:deck-backup' },
  { noun: 'template', name: 'document template', collection: `${N}template`, path: '/app/document/template', edit: '/edit', body: { document }, backup: undefined },
  { noun: 'template', name: 'spreadsheet template', collection: `${N}sheetTemplate`, path: '/app/sheet/template', edit: '/edit', body: { workbook }, backup: undefined },
];
const until = async (test) => { for (let i = 0; i < 100; i += 1) { if (await test()) return true; await new Promise((r) => setTimeout(r, 80)); } return false; };

const check = async ({ noun, name = noun, collection, path, edit = '', body, backup }) => {
  const at = `${origin}${path}/${F}${edit}`;
  const stored = () => db.space.get(key(ALICE, collection, F));
  const all = () => priv(ALICE, collection);
  const reset = () => {
    for (const { rkey } of all()) db.space.delete(key(ALICE, collection, rkey));
    db.space.set(key(ALICE, collection, F), { $type: collection, createdAt: old, updatedAt: old, title: 'First', ...structuredClone(body) });
  };
  const good = (page) => page.on('dialog', (d) => d.accept());
  const go = async (page) => { await page.goto(at); await page.waitForSelector('[data-doc-workspace]:not([hidden])'); await page.waitForTimeout(150); };
  const device = async () => { const page = await open(ALICE); good(page); await go(page); return page; };
  const tab = async (page) => { const other = await page.context().newPage(); good(other); await go(other); return other; };
  const title = async (page, words) => { const box = page.locator('.doc-bar__title'); await box.fill(words); await box.press('Enter'); };
  const save = (page) => page.keyboard.press('Control+s');
  const changed = (page) => page.getByText(`This ${noun} has changed`).waitFor();
  const say = (good, words, ...more) => ok(good, `${name}: ${words}`, ...more);

  await step(`${name}, two devices`, async () => {
    reset();
    const [a, b] = [await device(), await device()];
    await title(a, 'From the laptop');
    await save(a);
    await until(() => stored().title === 'From the laptop');
    await title(a, 'From the laptop again');
    await save(a);
    say(await until(() => stored().title === 'From the laptop again'), 'one after the other saves without asking');
    await title(b, 'From the phone');
    await save(b);
    await changed(b);
    say(stored().title === 'From the laptop again', 'the newer one isn’t written over', stored().title);
    if (noun === 'document') await shot(b, 'elsewhere-changed');
    // Not now: it stays put, saves nothing, and asks again.
    await b.click('text=Not now');
    await title(b, 'From the phone, more');
    await save(b);
    await changed(b);
    say(stored().title === 'From the laptop again' && all().length === 1, 'nor after Not now');
    await b.click('text=Save mine as a copy');
    await b.waitForFunction((id) => !location.pathname.includes(id), F);
    const copy = all().find(({ rkey }) => rkey !== F);
    say(all().length === 2 && copy.value.title === 'Copy of From the phone, more' && stored().title === 'From the laptop again' && (body.deck || JSON.stringify(copy.value).includes('Hello')), 'mine is kept as a copy, with the last of it', all().map(({ value }) => value.title));
    await b.waitForSelector('[data-doc-workspace]:not([hidden])');
    await title(b, 'The copy goes on');
    await save(b);
    say(await until(() => all().some(({ value }) => value.title === 'The copy goes on')), 'and the copy saves as ever');
    await a.context().close(); await b.context().close();
  });

  await step(`${name}, two tabs`, async () => {
    reset();
    const a = await device(), b = await tab(a);
    // Both at once: only one of them can be first.
    await title(a, 'Left'); await title(b, 'Right');
    await Promise.all([save(a), save(b)]);
    await until(async () => (await a.getByText('has changed').count()) + (await b.getByText('has changed').count()) > 0);
    const asked = [await a.getByText('has changed').count(), await b.getByText('has changed').count()];
    say(asked[0] + asked[1] === 1, 'of two saves at the same moment, one is asked about', asked);
    const [first, second] = asked[0] ? [b, a] : [a, b];
    say(stored().title === (asked[0] ? 'Right' : 'Left'), 'and the other is what’s stored', stored().title);
    await second.click('text=Discard mine and reload');
    await second.waitForFunction((want) => document.querySelector('.doc-bar__title')?.value === want, stored().title);
    await second.waitForTimeout(300);
    await title(second, 'After reloading');
    await save(second);
    say(await until(() => stored().title === 'After reloading'), 'after loading the latest, it saves again');
    // The first tab is behind now. Coming back to it says so before any typing.
    await first.waitForTimeout(3100);
    await first.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await first.click('text=Load the latest');
    await first.waitForFunction(() => document.querySelector('.doc-bar__title')?.value === 'After reloading');
    say(true, 'a tab left behind offers the latest');
    await a.context().close();
  });

  if (edit) return;
  await step(`${name}, filed from the home page`, async () => {
    reset();
    const a = await device();
    db.space.set(key(ALICE, collection, F), { ...stored(), folder: '3lfolder', tags: ['3ltag'] });
    await title(a, 'Renamed here');
    await save(a);
    await until(() => stored().title === 'Renamed here');
    say(stored().folder === '3lfolder' && stored().tags?.join() === '3ltag', 'its new folder and tags stay, without asking', stored().folder);
    await a.context().close();
  });

  await step(`${name}, deleted`, async () => {
    reset();
    const a = await device();
    db.space.delete(key(ALICE, collection, F));
    await title(a, 'Still typing');
    await save(a);
    await a.getByRole('heading', { name: `This ${noun} was deleted` }).waitFor();
    say(!all().length, 'it doesn’t come back by itself');
    await a.click('text=Save mine as a copy');
    await a.waitForFunction((id) => !location.pathname.includes(id), F);
    say(all().length === 1 && all()[0].value.title === 'Copy of Still typing', 'what was typed is kept');
    await a.context().close();
  });

  await step(`${name}, a save that arrived unheard`, async () => {
    reset();
    const a = await device();
    await title(a, 'Saved, no answer');
    db.fail.add(`after com.atproto.space.putRecord ${collection}`);
    await save(a);
    say(await until(() => stored().title === 'Saved, no answer' && ![...db.fail].some((f) => f.startsWith('after') && f.endsWith(collection))), 'it’s stored, and the page is told otherwise');
    await title(a, 'Going on');
    await save(a);
    say(await until(() => stored().title === 'Going on') && !await a.getByText('has changed').count(), 'its own save isn’t taken for someone else’s');
    await a.context().close();
  });

  await step(`${name}, closed before it saved`, async () => {
    const page = await open(ALICE);
    good(page);
    const failing = `com.atproto.space.putRecord ${collection}`;
    const leave = async (words) => {
      reset();
      await go(page);
      db.fail.add(failing);
      await title(page, words);
      await page.waitForTimeout(1300);
      await page.goto(`${origin}/app/settings`);
      db.fail.delete(failing);
    };
    await leave('Not saved yet');
    await go(page);
    say(await until(() => stored().title === 'Not saved yet') && !await page.getByText('Unsaved edits').count(), 'opened again, it’s restored and saved');
    await leave('Offline edit');
    // Another device saves meanwhile, earlier than the edit by its clock.
    db.space.set(key(ALICE, collection, F), { ...stored(), title: 'From elsewhere', updatedAt: '2026-12-21T10:00:00.000Z' });
    await go(page);
    await page.getByText('Unsaved edits').waitFor();
    await page.waitForTimeout(500);
    say(stored().title === 'From elsewhere', 'edits made on an older version don’t replace a newer one', stored().title);
    await page.click('text=Ask me later');
    await page.reload();
    await page.getByText('Unsaved edits').waitFor();
    await page.click('text=Save my edits as a copy');
    await page.waitForFunction((id) => !location.pathname.includes(id), F);
    say(all().some(({ value }) => value.title === 'Copy of Offline edit') && stored().title === 'From elsewhere', 'they’re offered until they’re kept');
    await go(page);
    await page.waitForTimeout(500);
    say(!await page.getByText('Unsaved edits').count(), 'and only until then');
    // What's kept after an ordinary save is nothing at all.
    await title(page, 'Plain');
    await save(page);
    await until(() => stored().title === 'Plain');
    await page.waitForTimeout(1300);
    say(await page.evaluate((prefix) => !Object.keys(localStorage).some((name) => name.startsWith(prefix)), backup), 'nothing is left behind after saving');
    // From before the page said what its changes were made on.
    await page.evaluate(([prefix, id, value]) => { localStorage.setItem(`${prefix}:${id}`, value); }, [backup, `${ALICE}:${F}`, JSON.stringify({ savedAt: Date.now() + 1000, record: { ...stored(), title: 'Kept by the last version', ...(noun === 'document' ? { document: { ...stored().document, title: 'Kept by the last version' } } : {}) } })]);
    await go(page);
    say(await until(() => stored().title === 'Kept by the last version'), 'edits kept by an earlier version of AT Drive still come back');
    say(!page.errors.length, 'no errors on the page', page.errors);
    await page.context().close();
  });
};
// Forms look by themselves (form-stable.mjs); their templates are the same page.
const formTemplate = async () => {
  await step('form template', async () => {
    const T = `${V}formTemplate`, record = { $type: T, createdAt: old, updatedAt: old, title: 'First', form: { description: '', items: [{ id: 'q', type: 'short', title: 'Name' }], settings: {} } };
    db.space.set(key(ALICE, T, F), record);
    const page = await open(ALICE);
    await page.goto(`${origin}/app/form/template/${F}/edit`);
    await page.waitForSelector('.form-item');
    await page.fill('[data-form-title]', 'Mine');
    ok(await until(() => db.space.get(key(ALICE, T, F)).title === 'Mine'), 'form template: saves');
    await page.fill('[data-form-title]', 'Mine again');
    ok(await until(() => db.space.get(key(ALICE, T, F)).title === 'Mine again'), 'form template: and again, without asking');
    db.space.set(key(ALICE, T, F), { ...record, title: 'Theirs', updatedAt: '2026-12-21T10:00:00.000Z' });
    await page.fill('[data-form-title]', 'Mine too');
    await page.waitForSelector('[data-form-conflict]:not([hidden])');
    ok(db.space.get(key(ALICE, T, F)).title === 'Theirs', 'form template: isn’t written over');
    await page.click('[data-conflict-keep]');
    ok(await until(() => db.space.get(key(ALICE, T, F)).title === 'Mine too'), 'form template: unless asked to');
    await page.context().close();
  });
};
const only = process.argv[2];
await Promise.all(KINDS.filter(({ name, noun }) => !only || (name ?? noun) === only || only === 'templates' && noun === 'template').slice(0, 3).map(check));
if (!only) await Promise.all([...KINDS.slice(3).map(check), formTemplate()]);
await finish();
