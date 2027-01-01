// Icons in every app: found, put in, colored, taken away, kept, and shown to
// whoever opens the file. Font Awesome is a stand-in with two icons.
import { ALICE, BOB, db, finish, key, ok, open, origin, pub, shot, step } from './harness.mjs';

const DOC = 'cc.coffeencode.docs.document', SHEET = 'cc.coffeencode.docs.sheet', FORM = 'cc.coffeencode.drive.form', DECK = 'cc.coffeencode.drive.deck', SET = 'cc.coffeencode.docs.settings';
const ID = '3laaaaaaaaaaa', now = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['sheets', 'forms', 'decks', 'templates'], updatedAt: now });
db.space.set(key(ALICE, DOC, ID), { $type: DOC, createdAt: now, updatedAt: now, title: 'Notes', document: { $type: 'pub.leaflet.document', author: ALICE, title: 'Notes', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [] }] } });
db.space.set(key(ALICE, SHEET, ID), { $type: SHEET, createdAt: now, updatedAt: now, title: 'Costs', workbook: { tabs: [{ id: 'one', name: 'Costs', cells: { A1: { v: 'Coffee' }, A2: { v: 'Rent' } } }] } });
db.space.set(key(ALICE, FORM, ID), { $type: FORM, createdAt: now, updatedAt: now, title: 'Trip', items: [{ id: 'a', type: 'short', title: 'Your name' }, { id: 't', type: 'text', title: 'Read this' }], settings: { requireSignIn: false } });

// A square with a square hole, and a triangle.
const KIT = `window.FontAwesome = { findIconDefinition: ({ prefix, iconName }) => prefix === 'fas' && ({
  star: { icon: [512, 512, [], 'f005', 'M0 0l512 0 0 512-512 0zM128 128l0 256 256 0 0-256z'] },
  'mug-saucer': { icon: [640, 512, [], 'f0f4', 'M320 0L640 512 0 512z'] },
})[iconName] || undefined };`;
const FOUND = [['star', 'Star'], ['mug-saucer', 'Mug saucer']].map(([id, label]) => ({ id, label, familyStylesByLicense: { free: [{ style: 'solid' }] } }));
const contacted = [];
const visit = async (options, as = ALICE) => {
  const page = await open(as, options);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.context().route(/^https:\/\/(kit|api)\.fontawesome\.com/, (route) => {
    contacted.push(route.request().url());
    if (route.request().url().includes('api.')) return route.fulfill({ headers: cors, json: { data: { search: FOUND.filter((icon) => icon.id.includes(route.request().postDataJSON()?.variables.query)) } } });
    return route.fulfill({ headers: { ...cors, 'content-type': 'text/javascript' }, body: KIT });
  });
  return page;
};
const until = async (test) => { for (let i = 0; i < 80; i += 1) { if (test()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const p = await visit();
const find = async (query) => {
  await p.fill('.icon-picker__search', query);
  // Without waiting for them: it's the first one found, not a recent one.
  await p.keyboard.press('Enter');
  await p.waitForSelector('.icon-picker', { state: 'detached' });
};
const kept = (collection) => db.space.get(key(ALICE, collection, ID));

await step('Settings', async () => {
  await p.goto(`${origin}/app/settings`);
  await p.waitForSelector('[data-feature="sheets"], [data-feature="docSharing"]');
  const shown = await p.locator('[data-feature]:visible').evaluateAll((all) => all.map((one) => one.dataset.feature));
  ok(shown.length && !['icons', 'socialEmbeds', 'cellMerging'].some((id) => shown.includes(id)), 'no switches for icons, social embeds or merged cells', shown.join());
});

await step('AT Docs', async () => {
  await p.goto(`${origin}/app/document/${ID}`);
  await p.click('.ProseMirror p');
  await p.keyboard.type('Hello ');
  await p.click('.doc-toolbar [data-action="icon"]');
  await find('star');
  await p.waitForSelector('.ProseMirror .doc-icon[data-icon*="star"] svg');
  ok((await p.locator('.ProseMirror .doc-icon').count()) === 1, 'an icon goes in the text');
  await p.keyboard.type('after');
  ok((await p.innerText('.ProseMirror')).includes('after'), 'and typing goes on after it');
});

await step('AT Sheets', async () => {
  contacted.length = 0;
  await p.goto(`${origin}/app/sheets/${ID}`);
  await p.locator('td:has-text("Coffee")').click();
  ok(!contacted.length, 'a spreadsheet without icons doesn’t contact Font Awesome', contacted.join());
  await p.click('.doc-toolbar [data-action="icon"]');
  await find('mug');
  const cell = p.locator('.sheet-grid td:has-text("Coffee")');
  ok((await cell.locator('.doc-icon svg').count()) === 1 && (await cell.innerText()).trim() === 'Coffee', 'an icon goes before the words in the cell');
  await p.keyboard.press('Control+s');
  ok(await until(() => kept(SHEET).workbook.tabs[0].cells.A1.s?.icon === 'solid/mug-saucer'), 'and is saved', JSON.stringify(kept(SHEET).workbook));
  await p.click('.doc-toolbar [data-action="icon"]');
  await shot(p, 'icons-picker');
  await p.locator('.icon-picker input[type="color"]').fill('#ff0000');
  await p.keyboard.press('Escape');
  ok((await cell.locator('.doc-icon').evaluate((one) => getComputedStyle(one).color)) === 'rgb(255, 0, 0)', 'it can have its own color');
  await p.keyboard.type('Tea');
  await p.keyboard.press('Enter');
  ok((await p.locator('.sheet-grid td:has-text("Tea") .doc-icon svg').count()) === 1, 'typing over the cell keeps it');
  await p.locator('.sheet-grid td:has-text("Rent")').click();
  await p.click('.doc-toolbar [data-action="icon"]');
  await find('star');
  await shot(p, 'icons-sheet');
  await p.keyboard.press('Delete');
  ok((await p.locator('.sheet-grid .doc-icon').count()) === 1, 'Delete empties a cell of its icon too');
  await p.keyboard.press('Control+z');
  ok((await p.locator('.sheet-grid .doc-icon').count()) === 2, 'and undo brings it back');
  await until(() => kept(SHEET).workbook.tabs[0].cells.A2?.s?.icon === 'solid/star');
  await p.reload();
  await p.waitForSelector('.sheet-grid td .doc-icon svg');
  ok((await p.locator('.sheet-grid td .doc-icon svg').count()) === 2, 'opened again, they’re drawn once they come');
});

await step('AT Forms', async () => {
  await p.goto(`${origin}/app/forms/${ID}`);
  await p.waitForSelector('.form-item');
  await p.click('[data-form-icon]');
  await find('star');
  await p.click('[data-item="a"] [data-item-icon]');
  await find('mug');
  await p.click('[data-item="t"] [data-item-icon]');
  await find('star');
  ok((await p.locator('.form-icon-button.has-icon svg').count()) === 3, 'icons beside the form’s title, a question’s and a text’s');
  ok(await until(() => kept(FORM).settings.icon?.name === 'star' && kept(FORM).items[0].icon?.name === 'mug-saucer' && kept(FORM).items[1].icon), 'saved', JSON.stringify(kept(FORM)));
  await shot(p, 'icons-form-editor');
  await p.click('[data-item="t"] [data-item-icon]');
  await p.click('.icon-picker >> text=Remove icon');
  ok(await until(() => !kept(FORM).items[1].icon), 'and one can be taken away');
  await p.getByRole('button', { name: 'Preview' }).first().click();
  await p.waitForSelector('.form-fill__title .doc-icon svg');
  ok((await p.locator('.form-fill__question .doc-icon svg').count()) === 1 && (await p.locator('.form-fill .doc-icon').first().getAttribute('aria-hidden')) === 'true', 'people see them on the form, and screen readers read just the title');
  await shot(p, 'icons-form-fill');
  db.space.set(key(ALICE, FORM, ID), { ...kept(FORM), published: true });
  db.questions.set(ID, { $type: 'cc.coffeencode.drive.formQuestions', updatedAt: now, title: 'Trip', items: kept(FORM).items, settings: kept(FORM).settings });
  const bob = await visit({ viewport: { width: 390, height: 800 }, colorScheme: 'dark' }, BOB);
  await bob.goto(`${origin}/app/forms/${ALICE}/${ID}`);
  await bob.waitForSelector('[data-respond-main] .form-fill__question .doc-icon svg');
  ok((await bob.locator('.form-fill__title .doc-icon svg').count()) === 1, 'and on the page they answer on');
  await shot(bob, 'icons-form-phone');
});

await step('AT Deck', async () => {
  await p.goto(`${origin}/app/decks`);
  await p.locator('.template-card').first().waitFor();
  await p.getByRole('button', { name: 'New presentation' }).click();
  await p.waitForSelector('[data-doc-workspace]:not([hidden])');
  const deck = () => [...db.space].find(([k]) => k.includes(DECK))?.[1].deck;
  await p.click('.doc-toolbar [data-action="icon"]');
  await find('star');
  await p.keyboard.press('Control+s');
  const shape = () => deck()?.slides[0].items.find((item) => item.geom === 'custom');
  ok(await until(shape), 'an icon is a shape on the slide', JSON.stringify(deck()?.slides[0]));
  ok(shape().name === 'Star icon' && shape().path.w === 5120 && shape().fill.color === 'a1' && shape().w === 240, 'with its outline, its name and the theme’s color', JSON.stringify(shape()));
  await shot(p, 'icons-deck');
  // Another in its place, with what was done to it kept.
  const on = await p.locator('.deck-canvas path[d^="M0 0"]').last().boundingBox();
  await p.mouse.click(on.x + 12, on.y + on.height / 2, { button: 'right' });
  await p.locator('.doc-menu--context').getByText('Change icon…', { exact: true }).click();
  await find('mug');
  await p.keyboard.press('Control+s');
  ok(await until(() => shape()?.name === 'Mug saucer icon'), 'and can be changed for another', JSON.stringify(shape()));
  ok(shape().h === 240 && shape().w === 300 && shape().x + 150 === 960 && shape().alt === 'Mug saucer icon' && deck().slides[0].items.filter((item) => item.geom === 'custom').length === 1, 'as tall, in the same middle, and described anew', JSON.stringify(shape()));
  contacted.length = 0;
  await p.reload();
  await p.waitForSelector('[data-doc-workspace]:not([hidden])');
  await p.waitForSelector('.deck-canvas path[d^="M150 0"]', { state: 'attached' });
  ok(!contacted.length, 'and is drawn without Font Awesome afterwards', contacted.join());
});

ok(!p.errors.length, 'no errors', p.errors.join(' | '));
await finish();
