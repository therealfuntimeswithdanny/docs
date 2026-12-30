// Comments on a presentation shared by link: letting people write them, writing
// one on a slide and on something on it, the owner seeing it wherever that goes,
// and what's said about slides and notes that aren't shared.
import { ALICE, BOB, CAROL, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
import { newDeck } from '../../src/client/decks/themes.ts';

const DECK = 'cc.coffeencode.drive.deck', SHARE = `${DECK}Share`, COMMENT = 'cc.coffeencode.docs.comment', SET = 'cc.coffeencode.docs.settings';
const ID = '3laaaaaaaaaaa', now = '2026-12-20T10:00:00.000Z';
const NOTE = 'Do not mention the merger', SKIPPED = 'Layoffs in spring';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, features: ['decks'], updatedAt: now });
const words = (t) => ({ paras: [{ runs: [{ t }] }] });
const box = (id, x, y, text) => ({ id, type: 'shape', geom: 'rect', x, y, w: 400, h: 200, fill: { type: 'solid', color: 'a1' }, text: words(text) });
const slide = (id, title, items = [], more = {}) => ({ id, layout: 'blank', items: [{ ...box(`${id}title`, 100, 60, title), ph: { type: 'title' } }, ...items], ...more });
const deck = { ...newDeck(), slides: [
  slide('one', 'Welcome', [], { notes: NOTE }),
  slide('two', 'Plans', [box('build', 300, 500, 'Build it'), box('sell', 1100, 500, 'Sell it')]),
  slide('three', SKIPPED, [], { hidden: true }),
  slide('four', 'Budget', [box('cost', 700, 500, '$4M')]),
] };
db.space.set(key(ALICE, DECK, ID), { $type: DECK, createdAt: now, updatedAt: now, title: 'Our year', deck: JSON.parse(JSON.stringify(deck)) });
const url = `${origin}/app/decks/${ALICE}/${ID}`;
const share = () => pub(ALICE, SHARE)[0]?.value;
const ids = () => share().deck.slides.map((s) => s.id).join();
const until = async (page, check, what) => {
  const end = Date.now() + 20_000;
  let done = false;
  while (!(done = await check()) && Date.now() < end) await page.waitForTimeout(80);
  ok(done, what, done ? '' : `marked: ${await marks(page)}; listed: ${await page.locator('[data-comments-list]').innerText().catch(() => '')}`);
};
// What's marked on the slide on screen: '' is the slide itself.
const marks = (page) => page.locator('[data-comment-mark]').evaluateAll((all) => all.map((mark) => mark.dataset.commentMark || 'slide').sort().join());
const where = (page, text) => page.locator('[data-comment-id]', { hasText: text }).locator('.comment-card__quote').innerText();
const count = (page) => page.locator('.shared-deck .deck-show__count').innerText();
const ready = async (page) => { await page.waitForSelector('[data-shared-ready]'); };
// A place on the shared slide, in its own units.
const press = async (page, x, y) => { const at = await page.locator('.deck-stage').first().boundingBox(); await page.mouse.click(at.x + (x / 1920) * at.width, at.y + (y / 1080) * at.height); };
const submit = async (page, text) => {
  await page.fill('[data-composer-text]', text);
  await page.click('[data-composer-submit]');
  await page.locator('[data-comment-composer]').waitFor({ state: 'hidden' });
};
const next = (page) => page.click('.shared-deck [data-do="next"]');

const a = await open(ALICE, { viewport: { width: 1440, height: 900 } });
let b, c;
const film = (id) => a.locator(`.deck-film__card[data-id="${id}"]`);
const saveNow = async (check, what) => { await a.keyboard.press('Control+s'); await until(a, check, what); };

await step('letting people comment', async () => {
  await a.goto(`${origin}/app/decks/${ID}`);
  await a.waitForSelector('[data-doc-workspace]:not([hidden])');
  ok(await a.locator('[data-doc-comments-button]').isHidden(), 'no comments button while it is private');
  await a.click('.doc-bar [data-action="share"]');
  await a.selectOption('[data-share-access]', 'link');
  await a.click('[data-share-confirm-button]');
  await a.locator('[data-share-role]').waitFor();
  const v = await open('');
  await v.goto(url);
  await ready(v);
  ok(await v.locator('[data-comments]').isHidden() && await v.locator('[data-shared-access="view"]').isVisible(), 'viewers see nothing about comments');
  await a.selectOption('[data-share-role]', 'commenter');
  await until(a, () => share()?.allowComments === true, 'the public copy allows them');
  ok(ids() === 'one,two,four' && !JSON.stringify(share()).includes(NOTE) && !JSON.stringify(share()).includes(SKIPPED), 'and still has no notes or skipped slides');
  ok(/public records/.test(await a.locator('[data-share-status]').innerText()), 'the owner is told they are public');
  await a.click('[data-share-dialog] [data-dialog-close]');
  ok(await a.locator('[data-doc-comments-button]').isVisible(), 'and gets a comments button');
  await v.reload();
  await ready(v);
  ok(/Sign in to comment/.test(await v.locator('[data-comments]').innerText()) && await v.locator('[data-shared-access="comment"]').isVisible() && !await v.locator('[data-shared-comment]').count(), 'someone signed out is asked to sign in');
  ok(!v.errors.length, 'no page errors (signed out)', v.errors);
});

await step('writing one', async () => {
  b = await open(BOB);
  await b.goto(url);
  await ready(b);
  ok(/public records/.test(await b.locator('[data-comments]').innerText()), 'the page says comments are public');
  await next(b);
  await b.click('[data-shared-comment]');
  ok(await b.locator('[data-composer-on] option').allInnerTexts().then((all) => all.join()) === 'The whole slide,Plans,Build it,Sell it', 'it can be on the slide or anything on it');
  await press(b, 1300, 600);
  ok(await b.locator('[data-composer-on]').inputValue() === 'sell' && await count(b) === '2 / 3', 'pressing something picks it, and stays on the slide');
  await submit(b, 'To <b>whom</b>?');
  const [{ value }] = pub(BOB, COMMENT);
  ok(value.subject.uri === `at://${ALICE}/${SHARE}/${ID}` && value.subject.cid && value.text === 'To <b>whom</b>?', 'it is a record on their account', value);
  ok(JSON.stringify(value.slide) === '{"id":"two","item":"sell"}' && !value.anchor && !value.cell, 'that says what it is on, and nothing from the slide', value);
  ok(await marks(b) === 'sell' && await b.locator('.comment-card__text').innerText() === 'To <b>whom</b>?', 'it is marked, and listed as text');
  await next(b);
  ok(await marks(b) === '', 'not on another slide');
  await b.keyboard.press('Control+Alt+m');
  await b.fill('[data-composer-text]', 'Where does this come from?');
  await b.keyboard.press('Control+Enter');
  await until(b, async () => await marks(b) === 'slide', 'one on a whole slide, from the keyboard');
  ok(await where(b, 'Where does') === 'Slide 3 Budget', 'listed with its number there', await where(b, 'Where does'));
  await b.locator('.comment-card__cell', { hasText: 'Sell it' }).click();
  await until(b, async () => await count(b) === '2 / 3' && await marks(b) === 'sell', 'pressing where it is goes there');
  ok(await b.locator('.comment-card.is-active').count() === 1 && await b.locator('.deck-mark.is-active').count() === 1, 'and both stand out');
  await shot(b, 'deck-comments-shared');
  await b.click('.deck-mark');
  ok(await count(b) === '2 / 3', 'pressing a mark doesn’t go on');
  await press(b, 900, 950);
  await until(b, async () => await count(b) === '3 / 3', 'pressing the slide does');
  await b.reload();
  await ready(b);
  await until(b, async () => await b.locator('[data-comment-id]').count() === 2, 'they are found again after a reload');
});

await step('the owner', async () => {
  await a.reload();
  await until(a, async () => await a.locator('[data-doc-comments-count]').innerText() === '2', 'sees how many there are');
  await a.click('[data-doc-comments-button]');
  ok(await where(a, 'whom') === 'Slide 2 Sell it' && await where(a, 'Where does') === 'Slide 4 Budget', 'and where, with the skipped slide counted', await a.locator('[data-doc-comments]').innerText());
  ok(/1 comment/.test(await film('two').getAttribute('aria-label')), 'slides with comments say so');
  await a.locator('.comment-card__cell', { hasText: 'Sell it' }).click();
  await until(a, async () => await marks(a) === 'sell' && /is-current/.test(await film('two').getAttribute('class')), 'pressing one goes to it');
  // Moved on the slide, and then the slide itself.
  const before = await a.locator('.deck-mark').boundingBox();
  await a.locator('.deck-canvas').focus();
  for (let i = 0; i < 5; i += 1) await a.keyboard.press('ArrowDown');
  await until(a, async () => (await a.locator('.deck-mark').boundingBox()).y > before.y, 'the mark moves with its object');
  await film('two').click();
  await a.keyboard.press('Control+ArrowUp');
  await until(a, async () => await where(a, 'whom') === 'Slide 1 Sell it', 'and stays with its slide when that moves');
  await shot(a, 'deck-comments-editor');
  await saveNow(() => ids() === 'two,one,four', 'saved');
  ok(share().allowComments === true, 'saving keeps comments on');
  await b.reload();
  await ready(b);
  await until(b, async () => await b.locator('[data-comment-id]').count() === 2 && await where(b, 'whom') === 'Slide 1 Sell it', 'whoever wrote it sees it there too');
  await a.locator('.comment-card__cell', { hasText: 'Sell it' }).click();
  await a.locator('.deck-canvas').focus();
  await a.keyboard.press('Delete');
  await until(a, async () => await marks(a) === 'slide' && /isn’t on it any more/.test(await where(a, 'whom')), 'with its object deleted, it is on the slide and no other object');
  await a.keyboard.press('Control+z');
  await until(a, async () => await marks(a) === 'sell', 'undo brings it back');
  await a.click('.doc-bar [data-action="versionHistory"]');
  ok(await a.locator('[data-doc-comments]').isHidden() && await a.locator('[data-doc-versions]').isVisible(), 'one panel at a time');
  await a.click('[data-doc-comments-button]');
  ok(await a.locator('[data-doc-comments]').isVisible() && await a.locator('[data-doc-versions]').isHidden(), 'either way');
  await a.click('.doc-toolbar [data-action="panel:format"]');
  ok(await a.locator('[data-doc-comments]').isHidden() && await a.locator('.deck-panel').isVisible(), 'with the options too');
  await a.click('.deck-mark');
  ok(await a.locator('[data-doc-comments] .comment-card.is-active').count() === 1, 'a mark shows its comment');
});

await step('notes and skipped slides', async () => {
  c = await open(CAROL);
  await c.goto(url);
  await ready(c);
  await until(c, async () => await c.locator('[data-comment-id]').count() === 2, 'someone else sees both');
  await film('four').click();
  await a.keyboard.press('Escape');
  await a.click('.doc-menubar button:text-is("Slide")');
  await a.click('.doc-menu [role^=menuitem]:has-text("Skip slide")');
  await until(a, async () => /skipped, so people with the link don’t see this comment/.test(await where(a, 'Where does')), 'the owner still sees one on a slide that is skipped now');
  await saveNow(() => ids() === 'two,one', 'it is out of the public copy');
  await c.reload();
  await ready(c);
  await until(c, async () => await c.locator('[data-comment-id]').count() === 1, 'and so is its comment, for everyone else');
  ok(await c.locator('[data-comments-count]').innerText() === '1' && !/Where does|Budget/.test(await c.locator('body').innerText()), 'with nothing said about it');
  await b.reload();
  await ready(b);
  await until(b, async () => await b.locator('[data-comment-id]').count() === 2, 'whoever wrote it can still find it');
  ok(/isn’t shared any more/.test(await where(b, 'Where does')) && !/Budget/.test(await b.locator('body').innerText()), 'without what the slide was', await where(b, 'Where does'));
  // Notes on, and off again after a comment was removed on the shared page.
  await a.click('.doc-bar [data-action="share"]');
  await a.check('[data-share-notes]');
  await until(a, () => JSON.stringify(share()).includes(NOTE), 'the notes are shared');
  await c.reload();
  await ready(c);
  await c.click('.shared-deck [data-do="next"]');
  await c.getByText(NOTE).waitFor();
  await c.click('[data-shared-comment]');
  ok(!(await c.locator('[data-composer-on]').innerText()).includes(NOTE), 'they are nothing a comment can be on');
  await submit(c, 'Good slide');
  ok(JSON.stringify(pub(CAROL, COMMENT)[0].value.slide) === '{"id":"one"}', 'and aren’t copied into one');
  const o = await open(ALICE);
  await o.goto(url);
  await ready(o);
  await o.locator('[data-comment-id]', { hasText: 'Good slide' }).locator('[data-comment-remove]').click();
  await o.click('.app-dialog button:has-text("Remove")');
  await until(o, () => share().hiddenComments?.length === 1, 'the owner removes one on the shared page');
  await a.uncheck('[data-share-notes]');
  await until(a, () => !JSON.stringify(share()).includes(NOTE), 'the notes are taken out');
  ok(share().hiddenComments?.length === 1 && share().allowComments === true, 'which keeps the removed comment removed');
  await a.click('[data-share-dialog] [data-dialog-close]');
  await c.reload();
  await ready(c);
  await c.click('.shared-deck [data-do="next"]');
  ok(!(await c.locator('body').innerText()).includes(NOTE), 'and nobody reads them');
  ok(!o.errors.length, 'no page errors (owner on the shared page)', o.errors);
});

await step('removing them', async () => {
  ok(await c.locator('[data-comment-id]', { hasText: 'whom' }).locator('[data-comment-remove]').count() === 0, 'nobody else can remove one');
  await a.locator('[data-doc-comments] .comment-card', { hasText: 'whom' }).locator('[data-comment-remove]').click();
  await a.click('.app-dialog button:has-text("Remove")');
  await until(a, () => share().hiddenComments?.length === 2, 'the owner removes one');
  ok(pub(BOB, COMMENT).length === 2, 'which stays on the account it is on');
  await c.reload();
  await ready(c);
  await until(c, async () => /No comments yet/.test(await c.locator('[data-comments-list]').innerText()), 'nobody sees it now');
  await b.reload();
  await ready(b);
  await b.locator('.comment-card [data-comment-remove]').click();
  await b.click('.app-dialog button:has-text("Delete")');
  await until(b, () => pub(BOB, COMMENT).length === 1, 'its author deletes the other');
  // On a phone the list goes below the slides.
  const p = await open(BOB, { viewport: { width: 390, height: 780 }, hasTouch: true });
  await p.goto(url);
  await ready(p);
  await p.click('[data-shared-comment]');
  await press(p, 500, 600);
  await submit(p, 'From a phone');
  ok(await marks(p) === 'build' && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'it works and fits on a phone', await marks(p));
  await shot(p, 'deck-comments-phone');
  const small = await open(ALICE, { viewport: { width: 390, height: 780 }, hasTouch: true });
  await small.goto(`${origin}/app/decks/${ID}`);
  await until(small, async () => await small.locator('[data-doc-comments-count]').innerText() === '1', 'the owner sees it on a phone');
  await small.click('[data-doc-comments-button]');
  await small.locator('.comment-card__cell').click();
  ok(await small.locator('[data-doc-comments]').isHidden(), 'and goes to its slide');
  await a.click('.doc-bar [data-action="share"]');
  await a.selectOption('[data-share-role]', 'viewer');
  await until(a, () => share().allowComments === false, 'comments are turned off');
  await a.click('[data-share-dialog] [data-dialog-close]');
  ok(await a.locator('[data-doc-comments-button]').isHidden() && await a.locator('[data-doc-comments]').isHidden() && await marks(a) === '', 'and the panel and marks go');
  await c.reload();
  await ready(c);
  ok(await c.locator('[data-comments]').isHidden(), 'for everyone');
  ok(priv(ALICE, DECK)[0].value.deck.slides.length === 4, 'the presentation is as it was left');
  for (const [who, page] of Object.entries({ a, b, c, p, small })) ok(!page.errors.length, `no page errors (${who})`, page.errors);
});
await finish();
