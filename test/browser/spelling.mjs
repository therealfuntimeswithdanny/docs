// Spell check in AT Forms and documents, with the one shared dictionary: the
// form editor, the brand kit editor, and people answering a form.

import { ALICE, BOB, db, finish, key, ok, open, origin, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form',
  W = 'cc.coffeencode.dictionary',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa',
  OTHER = '3laaaaaaaaaab';
for (const who of [ALICE, BOB]) db.space.set(key(who, SET, 'self'), { $type: SET, theme: 'light', features: ['forms'], updatedAt: now });
const form = (title, items) => ({ $type: D, createdAt: now, updatedAt: now, title, items, settings: { accepting: true, limitOne: false } });
const english = form('Our anual party', [
  { id: 'name', type: 'short', title: 'What is your name?' },
  { id: 'mail', type: 'short', title: 'Your email', validation: { format: 'email' } },
  { id: 'more', type: 'paragraph', title: 'Anything else we should know about you before the day?' },
]);
const spanish = form('Inscripción al evento', [{ id: 'more', type: 'paragraph', title: '¿Cómo te llamas y vas a traer a un invitado?' }]);
db.space.set(key(ALICE, D, FORM), english);
db.questions.set(FORM, english);
db.questions.set(OTHER, spanish);
db.repo.set(key(ALICE, W, 'self'), { $type: W, words: ['Eurosky'], updatedAt: now });
db.repo.set(key(BOB, W, 'self'), { $type: W, words: ['Bluesky'], updatedAt: now });
const words = (who) => db.repo.get(key(who, W, 'self'))?.words ?? [];

const background = (page, selector) => page.$eval(selector, (el) => el.style.backgroundImage);
const marked = (page, selector) => page.waitForFunction((s) => document.querySelector(s)?.style.backgroundImage, selector, { timeout: 30000 });
const unmarked = (page, selector) => page.waitForFunction((s) => !document.querySelector(s)?.style.backgroundImage, selector);
// Puts the caret in a word of a text box, which opens its card.
const caret = (page, selector, word) =>
  page.$eval(selector, (el, w) => {
    el.focus();
    const at = el.value.indexOf(w) + 1;
    el.setSelectionRange(at, at);
  }, word);
const card = '.draft-spell-pop:not([hidden])';
const choose = (page, name) => page.click(`${card} button:text-is("${name}")`);
const answerPage = async (page, form = FORM) => {
  await page.goto(`${origin}/app/forms/${ALICE}/${form}`);
  await page.waitForSelector('#q-more');
};

const p = await open(ALICE, { spelling: true });

await step('the form editor', async () => {
  await p.goto(`${origin}/app/forms/${FORM}`);
  await p.waitForSelector('.form-item');
  await marked(p, '[data-form-heading]');
  ok((await p.$eval('[data-form-heading]', (el) => el.spellcheck)) === false, "the browser's own checker stands aside");
  await caret(p, '[data-form-heading]', 'anual');
  await p.waitForSelector(card);
  await shot(p, 'sp1-editor');
  await choose(p, 'annual');
  ok((await p.inputValue('[data-form-heading]')) === 'Our annual party', 'a suggestion fixes the word', await p.inputValue('[data-form-heading]'));
  await p.waitForTimeout(2500);
  ok(db.space.get(key(ALICE, D, FORM)).title === 'Our annual party', 'and the fix is saved');
});

await step('cards that are rebuilt are checked again', async () => {
  await p.fill('[data-item="name"] [data-field="title"]', 'What is your nmae?');
  await marked(p, '[data-item="name"] [data-field="title"]');
  await p.click('[data-item="name"] [data-move="1"]');
  await marked(p, '[data-item="name"] [data-field="title"]');
  ok(true, 'after moving a question');
});

await step('a word added in the editor', async () => {
  await p.fill('[data-form-description]', 'Bring your foood and your Eurosky badge.');
  await marked(p, '[data-form-description]');
  await caret(p, '[data-form-description]', 'foood');
  await choose(p, 'Add to dictionary');
  await unmarked(p, '[data-form-description]');
  await p.waitForTimeout(2500);
  ok(words(ALICE).includes('foood') && words(ALICE).includes('Eurosky'), 'goes to the dictionary documents use, keeping its words', words(ALICE).join());
});

await step('the Settings tab, and turning it off', async () => {
  await p.fill('[data-setting-text="confirmation"]', 'We will be in tuoch.');
  await marked(p, '[data-setting-text="confirmation"]');
  ok(true, 'an ending is checked');
  await p.click('[data-form-tab="settings"]');
  await p.fill('[data-setting-text="submitLabel"]', 'Send it of');
  await p.fill('[data-setting-text="submitLabel"]', 'Sned it');
  await marked(p, '[data-setting-text="submitLabel"]');
  await p.click('.doc-menubar__item:text-is("File")');
  await p.click('text=Spelling and grammar check');
  await unmarked(p, '[data-setting-text="submitLabel"]');
  ok((await p.$eval('[data-setting-text="submitLabel"]', (el) => el.spellcheck)) === true, "the browser's own checker is back");
  await p.click('.doc-menubar__item:text-is("File")');
  await p.click('text=Spelling and grammar check');
  await marked(p, '[data-setting-text="submitLabel"]');
});

await step('the brand kit editor, over the page', async () => {
  await p.click('[data-form-design]');
  await p.click('[data-kit-create]');
  await p.fill('.kit-editor [data-brand="tagline"]', 'Growing sinse 1974');
  await marked(p, '.kit-editor [data-brand="tagline"]');
  await caret(p, '.kit-editor [data-brand="tagline"]', 'sinse');
  await p.waitForSelector(`.kit-editor ${card}`);
  await choose(p, 'since');
  ok((await p.inputValue('.kit-editor [data-brand="tagline"]')) === 'Growing since 1974', 'its card can be used');
  await caret(p, '.kit-editor [data-brand="tagline"]', 'since');
});

await step('someone else in the same browser', async () => {
  await p.evaluate((bob) => localStorage.setItem('as', bob), BOB);
  await p.goto(`${origin}/app/forms/${FORM}`);
  await p.waitForSelector('[data-form-description]');
  await p.fill('[data-form-description]', 'I love foood and atproto, honestly.');
  await marked(p, '[data-form-description]');
  await caret(p, '[data-form-description]', 'atproto');
  await choose(p, 'Add to dictionary');
  await p.waitForTimeout(2500);
  ok(words(BOB).includes('atproto') && words(BOB).includes('Bluesky'), 'their word joins their own dictionary', words(BOB).join());
  ok(!words(BOB).includes('foood') && !words(BOB).includes('Eurosky'), "and none of the first person's", words(BOB).join());
});

const b = await open(ALICE, { spelling: true });
const wasm = [];
b.on('request', (request) => { if (request.url().endsWith('.wasm')) wasm.push(request.url()); });

await step('answering a form', async () => {
  await answerPage(b);
  await b.waitForTimeout(1000);
  ok(!wasm.length, 'the checker waits until an answer is being written');
  await b.fill('#q-name', 'Alice Smith');
  await b.fill('#q-more', 'I will recieve it on Thursday.');
  await marked(b, '#q-more');
  ok(wasm.length === 1, 'and then loads');
  ok((await b.$eval('#q-mail', (el) => el.getAttribute('spellcheck'))) === null, 'an email address is left alone');
  await caret(b, '#q-more', 'recieve');
  await b.waitForSelector(`${card} .draft-spell-pop__note`);
  ok(true, 'the card says added words are public');
  await shot(b, 'sp2-answer');
  await b.keyboard.press('Escape');
  ok(!(await b.$(card)), 'Escape closes it');
  await caret(b, '#q-more', 'Thursday');
  await caret(b, '#q-more', 'recieve');
  await choose(b, 'receive');
  ok((await b.inputValue('#q-more')) === 'I will receive it on Thursday.', 'a suggestion fixes the answer');
});

await step('a word added just before sending', async () => {
  await b.fill('#q-more', 'Ask me about Wrangelstrasse when you see me.');
  await marked(b, '#q-more');
  await caret(b, '#q-more', 'Wrangelstrasse');
  await choose(b, 'Add to dictionary');
  await b.click('.form-fill button[type=submit]');
  await b.waitForTimeout(600);
  ok(words(ALICE).includes('Wrangelstrasse') && words(ALICE).includes('Eurosky'), 'is saved at once, keeping the rest', words(ALICE).join());
});

await step('without permission to write the dictionary', async () => {
  db.fail.add(`com.atproto.repo.putRecord ${W}`);
  await answerPage(b);
  await b.fill('#q-more', 'My cat is called Zbigniewa, she is lovely.');
  await marked(b, '#q-more');
  await caret(b, '#q-more', 'Zbigniewa');
  await choose(b, 'Add to dictionary');
  await b.waitForSelector('.app-toast:has-text("sign out and sign in again")', { timeout: 5000 });
  await unmarked(b, '#q-more');
  ok((await b.inputValue('#q-more')).includes('Zbigniewa'), 'the answer stays, and the word is kept here');
  db.fail.clear();
});

await step('turning it off while answering', async () => {
  await b.fill('#q-more', 'Its a mistke, I know it well.');
  await marked(b, '#q-more');
  await caret(b, '#q-more', 'mistke');
  await choose(b, 'Turn off');
  await unmarked(b, '#q-more');
  ok((await b.$eval('#q-more', (el) => el.spellcheck)) === true, "the browser's own checker is back");
});

await step('other languages', async () => {
  await answerPage(b, FORM);
  await b.fill('#q-more', 'Tengo muchas ganas de ir a la fiesta con ustedes.');
  await b.waitForTimeout(2500);
  ok(!(await background(b, '#q-more')), 'an answer in another language is not marked');
  await answerPage(b, OTHER);
  await b.fill('#q-more', 'Sí, voy con mi hermana recieve.');
  await b.waitForTimeout(2500);
  ok(!(await background(b, '#q-more')), 'nor anything on a form in one');
  ok((await b.$eval('#q-more', (el) => el.spellcheck)) === true, "which leaves the browser's own checker");
});

await step('documents, as before', async () => {
  await p.evaluate((alice) => localStorage.setItem('as', alice), ALICE);
  await p.goto(`${origin}/app/document/3laaaaaaaaaac`);
  await p.click('.doc-page__editor');
  await p.keyboard.type('Notes');
  await p.keyboard.press('Enter');
  await p.keyboard.type('A small mistke with foood and Eurosky.');
  await p.waitForSelector('.doc-lint--spelling:text-is("mistke")', { timeout: 30000 });
  // It can have looked while the last word was half typed. Then it looks again.
  await p.waitForFunction(() => [...document.querySelectorAll('.doc-lint--spelling')].map((el) => el.textContent).join() === 'mistke', undefined, { timeout: 10000 }).catch(() => {});
  ok((await p.locator('.doc-lint--spelling').allInnerTexts()).join() === 'mistke', 'words added in a form are known in documents', (await p.locator('.doc-lint--spelling').allInnerTexts()).join());
  await p.click('.doc-lint--spelling');
  await choose(p, 'mistake');
  ok((await p.locator('.doc-page__editor').innerText()).includes('small mistake'), 'and their card still works');
});

ok(!p.errors.length && !b.errors.length, 'no errors', JSON.stringify([p.errors, b.errors]));
await finish();
