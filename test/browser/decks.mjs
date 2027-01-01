// AT Deck: making a presentation, animating and presenting it, sharing it,
// opening and saving PowerPoint files, and starting from a template.

import { readFile } from 'node:fs/promises';
import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';

const DECK = 'cc.coffeencode.drive.deck',
  SHARE = DECK + 'Share',
  SET = 'cc.coffeencode.docs.settings',
  now = '2026-12-20T10:00:00.000Z';
db.blobs = new Map();
db.space.set(key(ALICE, SET, 'self'), { $type: SET, features: ['decks', 'templates', 'sheets'], updatedAt: now });
const p = await open(ALICE, { viewport: { width: 1440, height: 900 } });
const saved = () => priv(ALICE, DECK).find((r) => p.url().includes(r.rkey))?.value;
const slides = () => saved()?.deck.slides ?? [];
const words = (item) => (item.text?.paras ?? []).map((one) => one.runs.map((run) => run.t).join('')).join('\n');
// Saves, then waits until what's stored looks right.
const until = async (test, page = p) => {
  await page.keyboard.press('Control+s');
  for (let i = 0; i < 40; i += 1) {
    if (test()) return true;
    await page.waitForTimeout(200);
  }
  return false;
};
// A place on the slide, in its own units.
const at = async (x, y) => {
  const box = await p.locator('.deck-canvas__overlay').boundingBox();
  return [box.x + (x / 1920) * box.width, box.y + (y / 1080) * box.height];
};
const drag = async (x1, y1, x2, y2) => {
  await p.mouse.move(...(await at(x1, y1)));
  await p.mouse.down();
  await p.mouse.move(...(await at((x1 + x2) / 2, (y1 + y2) / 2)), { steps: 3 });
  await p.mouse.move(...(await at(x2, y2)), { steps: 3 });
  await p.mouse.up();
};
const act = (id) => p.click(`.doc-toolbar [data-action="${id}"]`);
const menu = async (name, label) => {
  await p.click(`.doc-menubar button:text-is("${name}")`);
  await p.click(`.doc-menu [role^=menuitem]:has-text("${label}") >> nth=0`);
};
const ready = () => p.waitForSelector('[data-doc-workspace]:not([hidden])');
let link;

await step('a new presentation', async () => {
  await p.goto(origin + '/app/decks');
  // The button is in the page's HTML, and works once the page has loaded.
  await p.locator('.template-card').first().waitFor();
  await p.getByRole('button', { name: 'New presentation' }).click();
  await p.waitForURL(/\/app\/decks\/[^/]+$/);
  await ready();
  await p.mouse.dblclick(...(await at(960, 470)));
  await p.keyboard.type('Beach cleanup');
  await p.keyboard.press('Escape');
  await p.fill('[data-deck-notes-text]', 'Say hello first');
  ok(await until(() => slides()[0]?.items.some((i) => words(i) === 'Beach cleanup')), 'a title typed on the slide is saved', JSON.stringify(slides()[0]));
  ok(await until(() => slides()[0]?.notes === 'Say hello first'), 'and the speaker notes');
});

await step('shapes, undo and drawing', async () => {
  await p.click('.deck-film__card >> nth=0');
  await p.keyboard.press('Control+m');
  await act('layout');
  await p.click('.deck-layouts button:has-text("Blank")');
  await p.keyboard.press('r');
  await drag(300, 300, 700, 600);
  ok(await until(() => slides()[1]?.items.length === 1), 'a shape is drawn', JSON.stringify(slides()[1]));
  const box = slides()[1]?.items[0];
  ok(box && Math.abs(box.x - 300) < 12 && Math.abs(box.w - 400) < 12, 'where it was dragged', JSON.stringify(box));
  await p.keyboard.press('Delete');
  ok(await until(() => slides()[1]?.items.length === 0), 'Delete takes it away');
  await p.keyboard.press('Control+z');
  ok(await until(() => slides()[1]?.items.length === 1), 'and undo brings it back');
  await shot(p, 'decks-shape');
  // A highlighter darkens a light slide, and lightens a dark one.
  await p.keyboard.press('Escape');
  const blend = () => p.locator('.deck-canvas__slide .ds-ink').first().evaluate((path) => getComputedStyle(path.closest('svg')).mixBlendMode);
  await act('draw');
  await p.click('.deck-ink button:has-text("Highlighter")');
  await p.keyboard.press('Escape');
  await drag(300, 800, 900, 820);
  ok(await until(() => slides()[1]?.items.some((item) => item.marker)) && await blend() === 'multiply', 'a highlighter darkens a light slide');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  const { deck: before } = saved();
  const dark = p.locator('.deck-panel .deck-segments [aria-label="Dark"]');
  if (!await dark.isVisible()) await act('panel:design');
  await dark.click();
  ok(await until(() => JSON.stringify(saved().deck.theme) !== JSON.stringify(before.theme)) && await blend() === 'screen', 'and lightens a dark one, where it would hardly show', await blend());
  await shot(p, 'decks-highlighter-dark');
  await p.click('.deck-panel .deck-segments [aria-label="Light"]');
  await until(() => JSON.stringify(saved().deck.theme) === JSON.stringify(before.theme));
});

await step('animations and transitions, played', async () => {
  await p.mouse.click(...(await at(500, 450)));
  await act('panel:animate');
  // How long it's tried out for, over the slide.
  await p.evaluate(() => {
    let began;
    new MutationObserver(() => {
      const there = Boolean(document.querySelector('.deck-preview'));
      if (there) began ??= performance.now();
      else if (began) window.triedFor ??= performance.now() - began;
    }).observe(document.body, { childList: true });
  });
  await p.selectOption('.deck-select--add', 'in:fly');
  await p.waitForFunction(() => window.triedFor, undefined, { timeout: 5000 });
  const triedFor = await p.evaluate(() => window.triedFor);
  await p.selectOption('.deck-panel select >> nth=0', 'fade');
  ok(await until(() => slides()[1]?.anims?.[0]?.effect === 'fly' && slides()[1]?.transition?.type === 'fade'), 'both are saved', JSON.stringify([slides()[1]?.anims, slides()[1]?.transition]));
  ok(triedFor >= slides()[1].anims[0].ms, 'choosing one plays it to its end', `${Math.round(triedFor)} of ${slides()[1].anims[0].ms} ms`);
  await p.waitForTimeout(800);
  await shot(p, 'decks-animate');
  await menu('View', 'Present from the start');
  const stage = p.locator('.deck-show, .ds-stage').first();
  await stage.waitFor();
  await p.getByText('Beach cleanup').last().waitFor();
  const [popup] = await Promise.all([p.context().waitForEvent('page'), p.keyboard.press('s')]);
  await popup.getByText('Say hello first').waitFor();
  ok(true, 'presenter view shows the notes');
  await popup.close();
  await p.bringToFront();
  await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(700);
  await shot(p, 'decks-playing');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  if (await p.locator('[data-doc-workspace]').isHidden()) await p.keyboard.press('Escape');
  ok(await p.locator('.doc-toolbar').isVisible(), 'Escape goes back to the editor');
});

await step('PowerPoint and back', async () => {
  const from = slides();
  await menu('File', 'Download');
  const [file] = await Promise.all([p.waitForEvent('download'), p.locator('dialog[open]').getByRole('button', { name: 'Download' }).click()]);
  const bytes = await readFile(await file.path());
  ok(file.suggestedFilename().endsWith('.pptx') && bytes.subarray(0, 2).toString() === 'PK', 'a PowerPoint file is saved', file.suggestedFilename());
  await p.goto(origin + '/app/decks');
  await p.locator('.doc-list__item').first().waitFor();
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Import' }).click()]);
  await chooser.setFiles({ name: 'From elsewhere.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: bytes });
  await p.waitForURL(/\/app\/decks\/[^/]+$/);
  await ready();
  ok(await until(() => saved()?.title === 'From elsewhere' && slides().length === from.length), 'and opens as a new presentation', JSON.stringify(saved()?.title));
  ok(slides()[1]?.anims?.[0]?.effect === 'fly' && slides()[0]?.notes === 'Say hello first', 'with its animation and notes', JSON.stringify(slides()[1]?.anims));
});

await step('a public link', async () => {
  await p.click('.doc-bar [data-action="share"]');
  await p.selectOption('[data-share-access]', 'link');
  await p.click('[data-share-confirm-button]');
  const copy = () => pub(ALICE, SHARE)[0]?.value;
  ok(await until(() => copy()), 'makes a public copy');
  ok(!JSON.stringify(copy()).includes('Say hello first'), 'without the speaker notes');
  await p.check('[data-share-notes]');
  ok(await until(() => JSON.stringify(copy()).includes('Say hello first')), 'unless they are chosen');
  await p.uncheck('[data-share-notes]');
  ok(await until(() => !JSON.stringify(copy()).includes('Say hello first')), 'and they can be taken out again');
  // Chosen while a save is bringing the public copy up to date.
  for (const wanted of [true, false]) {
    db.slow = { [`com.atproto.repo.getRecord ${SHARE}`]: 700 };
    await p.evaluate(() => { document.querySelector('dialog[open]')?.close(); });
    await p.locator('.doc-bar__title').fill(`Named ${wanted}`);
    await p.keyboard.press('Enter');
    await p.keyboard.press('Control+s');
    await p.evaluate(() => document.querySelector('.doc-bar [data-action="share"]').click());
    await p.locator('[data-share-notes]').setChecked(wanted);
    await p.getByText(wanted ? 'can now read your speaker notes' : 'The speaker notes are private again').waitFor();
    ok(JSON.stringify(copy()).includes('Say hello first') === wanted, `${wanted ? 'added' : 'taken out'} during a save, as it says`);
    db.slow = undefined;
  }
  link = `/app/decks/${ALICE}/${pub(ALICE, SHARE)[0].rkey}`;
});

await step('a visitor can play it, and copy it once signed in', async () => {
  const v = await open('');
  await v.goto(origin + link);
  await v.waitForSelector('[data-shared-ready]');
  await v.getByText('Beach cleanup').first().waitFor();
  await v.click('[data-shared-stage]');
  await v.keyboard.press('ArrowRight');
  await v.waitForTimeout(500);
  await shot(v, 'decks-visitor');
  ok(await v.locator('[data-shared-action="signin"]').isVisible(), 'without signing in');
  ok(!(await v.locator('[data-shared-notes]').isVisible()), 'and sees no notes');
  for (const width of [320, 375]) {
    await v.setViewportSize({ width, height: 700 });
    const buttons = await v.locator('.shared-bar__actions .button:visible').evaluateAll((all) => all.map((one) => { const { left, right, height } = one.getBoundingClientRect(); return [Math.round(left), Math.round(right), Math.round(height)]; }));
    ok(buttons.length === 3 && buttons.every(([left, right, height]) => left >= 0 && right <= width && height < 45), `its buttons fit at ${width} px, a line each`, JSON.stringify(buttons));
  }
  ok(v.errors.length === 0, 'with no errors', v.errors);
  const b = await open(BOB);
  await b.goto(origin + link);
  await b.click('[data-shared-copy]');
  await b.waitForURL(/\/app\/decks\/[^/]+$/);
  await b.locator('.deck-canvas__overlay').waitFor();
  ok(priv(BOB, DECK).length === 1, 'a copy is private to whoever made it');
});

await step('a template, filled in blank by blank', async () => {
  await p.goto(origin + '/app/decks');
  await p.locator('.template-card:has-text("Lesson") .template-card__use').click();
  await p.waitForURL(/\/app\/decks\/[^/]+$/);
  await p.locator('.fill-bar').waitFor();
  await p.keyboard.type('Tides');
  await p.keyboard.press('Tab');
  ok(await until(() => slides()[0]?.items.some((i) => words(i) === 'Tides')), 'typing fills in the first blank', JSON.stringify(slides()[0]));
  await shot(p, 'decks-blanks');
  await p.keyboard.press('Escape');
  ok(await p.locator('.fill-bar').isHidden(), 'and Escape stops');
});

await step('on a phone it is for viewing', async () => {
  const phone = await open(ALICE, { viewport: { width: 390, height: 800 } });
  await phone.goto(origin + link.replace(`${ALICE}/`, ''));
  await phone.locator('[data-deck-small]:not([hidden])').waitFor();
  ok(!(await phone.locator('.doc-toolbar').isVisible()), 'with no editor');
  await shot(phone, 'decks-phone');
  ok(phone.errors.length === 0, 'and no errors', phone.errors);
});

ok(p.errors.length === 0, 'no errors in the editor', p.errors);
await finish();
