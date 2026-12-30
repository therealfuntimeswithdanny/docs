// AT Deck keeps what's put in it: at the most a presentation can hold, when
// something else is done while a file or a spreadsheet is on its way, and when
// what's stored can't be read.

import { readFile } from 'node:fs/promises';
import { ALICE, db, finish, key, ok, open, origin, priv, step } from './harness.mjs';
import { beach, item, line, menu, ready, spot } from './live-decks-setup.mjs';

const DECK = 'cc.coffeencode.drive.deck',
  SHEET = 'cc.coffeencode.docs.sheet',
  SET = 'cc.coffeencode.docs.settings',
  now = '2026-12-20T10:00:00.000Z';
db.blobs = new Map();
db.space.set(key(ALICE, SET, 'self'), { $type: SET, features: ['decks', 'templates', 'sheets'], updatedAt: now });
const p = await open(ALICE, { viewport: { width: 1440, height: 900 } });
const box = (id, more = {}) => ({ id, type: 'shape', geom: 'rect', x: 200, y: 200, w: 300, h: 200, fill: { type: 'solid', color: 'a1' }, ...more });
const blank = (id, items = []) => ({ id, layout: 'blank', items });
let made = 0;
const start = async (deck, title = 'Kept') => {
  const rkey = `3keep${(made += 1)}`;
  db.space.set(key(ALICE, DECK, rkey), { $type: DECK, createdAt: now, updatedAt: now, title, deck: deck.packed ? deck : { ...beach, ...deck } });
  await p.goto(`${origin}/app/decks/${rkey}`);
  return rkey;
};
const stored = (rkey) => priv(ALICE, DECK).find((r) => r.rkey === rkey)?.value;
const until = async (test) => {
  for (let i = 0; i < 40; i += 1) {
    if (await test()) return true;
    await p.waitForTimeout(150);
  }
  return false;
};
const save = async () => {
  await p.locator('.deck-canvas').first().focus().catch(() => {});
  await p.keyboard.press('Control+s');
  await until(async () => /^Saved/.test(await line(p)));
};
const cards = () => p.locator('.deck-film__card').count();

await step('a slide with as much on it as it can hold', async () => {
  const rkey = await start({ slides: [blank('full', Array.from({ length: 400 }, (_, i) => box(`b${i}`, { x: (i % 20) * 90, y: Math.floor(i / 20) * 50, w: 60, h: 30 })))] });
  await ready(p);
  await item(p, 'b399').click();
  await p.keyboard.press('Control+d');
  ok(await until(async () => /400 things/.test(await line(p))), 'says so when one more is added', await line(p));
  ok((await p.locator('.deck-canvas__slide .ds-item').count()) === 400, 'and does not add what would be lost', await p.locator('.deck-canvas__slide .ds-item').count());
  await p.click('.doc-toolbar [data-action="draw"]').catch(() => {});
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.keyboard.press('p');
  const at = await p.locator('.deck-canvas__overlay').boundingBox();
  await p.mouse.move(at.x + 100, at.y + at.height - 40);
  await p.mouse.down();
  await p.mouse.move(at.x + 300, at.y + at.height - 60, { steps: 5 });
  await p.mouse.up();
  await p.waitForTimeout(200);
  ok((await p.locator('.deck-canvas__slide .ds-item').count()) === 400, 'nor a drawing', await p.locator('.deck-canvas__slide .ds-item').count());
  await save();
  ok(stored(rkey).deck.slides?.[0].items.length === 400 || Boolean(stored(rkey).deck.packed), 'it still saves');
});

await step('as many slides as there can be', async () => {
  await start({ slides: Array.from({ length: 499 }, (_, i) => blank(`s${i}`)) });
  await ready(p);
  await p.click('.deck-film__card >> nth=0');
  await p.keyboard.press('Shift+ArrowDown');
  await p.keyboard.press('Control+d');
  ok(await until(async () => /500 slides/.test(await line(p))), 'no more are duplicated', await line(p));
  ok((await cards()) === 499, 'and none of the last ones are lost', await cards());
});

await step('a long text', async () => {
  const rkey = await start({ slides: [blank('one', [box('words', { w: 1500, text: { paras: [{ runs: [{ t: 'x'.repeat(19_990) }] }], fit: 'shrink' } })])] });
  await ready(p);
  await item(p, 'words').dblclick();
  await p.keyboard.press('Control+End');
  await p.keyboard.insertText('0123456789');
  await p.keyboard.insertText('LOST');
  await p.keyboard.press('Escape');
  await save();
  const text = stored(rkey).deck.slides[0].items[0].text.paras[0].runs.map((r) => r.t).join('');
  ok(text.endsWith('0123456789') && text.length === 20_000, 'takes no more than can be read again', `${text.length} ${text.slice(-20)}`);
});

await step('notes, undone from the toolbar while writing them', async () => {
  const rkey = await start({ slides: [blank('one')] });
  await ready(p);
  await p.click('[data-deck-notes-text]');
  await p.keyboard.type('Say hello');
  await until(async () => p.locator('.doc-toolbar [data-action="undo"]').isEnabled());
  await p.click('.doc-toolbar [data-action="undo"]');
  ok(await until(async () => (await p.inputValue('[data-deck-notes-text]')) === ''), 'are taken out of the box too', await p.inputValue('[data-deck-notes-text]'));
  await p.keyboard.type('Say goodbye');
  await save();
  ok(stored(rkey).deck.slides[0].notes === 'Say goodbye' && (await p.inputValue('[data-deck-notes-text]')) === 'Say goodbye', 'and what is written next is what is saved', stored(rkey).deck.slides[0].notes);
});

await step('a presentation that can not be read', async () => {
  const rkey = await start({ packed: 'AAAA' });
  ok(await until(() => p.locator('[data-doc-gate]').isVisible()), 'says it could not be opened');
  await p.waitForTimeout(500);
  ok(stored(rkey).deck.packed === 'AAAA' && stored(rkey).updatedAt === now, 'and is not saved over', JSON.stringify(stored(rkey)).slice(0, 200));
});

await step('a chart updated from its spreadsheet', async () => {
  const chart = { id: 'chart', type: 'chart', kind: 'column', x: 200, y: 200, w: 600, h: 400, cats: ['A'], series: [{ name: 'N', values: ['1'] }], sheet: { rkey: '3sheet', tab: 't1', range: 'A1:B2', title: 'Numbers', at: now } };
  db.space.set(key(ALICE, SHEET, '3sheet'), { $type: SHEET, createdAt: now, updatedAt: now, title: 'Numbers', workbook: { tabs: [{ id: 't1', name: 'One', cells: { A1: { v: '' }, B1: { v: 'N' }, A2: { v: 'A' }, B2: { v: '42' } } }] } });
  await start({ slides: [blank('one', [chart])] });
  await ready(p);
  await item(p, 'chart').click();
  db.slow = { [`com.atproto.space.getRecord ${SHEET}`]: 1500 };
  await menu(p, 'Tools', 'Update charts');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(100);
  await p.locator('.deck-canvas').first().focus();
  await item(p, 'chart').click();
  for (let i = 0; i < 10; i += 1) await p.keyboard.press('ArrowRight');
  const moved = await spot(p, 'chart');
  ok(await until(async () => /up to date/.test(await line(p))), 'gets the new values', await line(p));
  db.slow = undefined;
  const after = await spot(p, 'chart');
  ok(moved.x > 280 && Math.abs(after.x - moved.x) < 3, 'and stays where it was moved meanwhile', JSON.stringify([moved, after]));
});

await step('a web page made of it', async () => {
  await menu(p, 'File', 'Download');
  await p.locator('dialog[open]').getByText('Web page', { exact: false }).first().click();
  const [file] = await Promise.all([p.waitForEvent('download'), p.locator('dialog[open]').getByRole('button', { name: 'Download' }).click()]);
  const html = await readFile(await file.path(), 'utf8');
  ok(html.includes('"chart"') && !html.includes('3sheet') && !html.includes('Numbers'), 'says nothing about the spreadsheet');
});

await step('a picture replaced while something else is chosen', async () => {
  const PIC = (n) => ({ $type: 'blob', ref: { $link: `bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyk${n}` }, mimeType: 'image/png', size: 10 });
  for (const n of ['e', 'a']) { db.blobs.set(PIC(n).ref.$link, Buffer.from('x')); db.uploadedBy.set(PIC(n).ref.$link, new Set([ALICE])); }
  const rkey = await start({ slides: [blank('one', [{ id: 'a', type: 'image', blob: PIC('e'), x: 100, y: 100, w: 400, h: 400 }, { id: 'b', type: 'image', blob: PIC('a'), x: 900, y: 100, w: 400, h: 400 }])] });
  await ready(p);
  const at = await p.locator('.deck-canvas__overlay').boundingBox();
  const click = (x, y, more) => p.mouse.click(at.x + (x / 1920) * at.width, at.y + (y / 1080) * at.height, more);
  await click(300, 300);
  await p.waitForTimeout(100);
  await click(300, 300, { button: 'right' });
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.locator('text=Replace picture').click()]);
  db.slow = { 'com.atproto.repo.uploadBlob ': 1000 };
  await chooser.setFiles({ name: 'new.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await p.waitForTimeout(150);
  await click(1100, 300);
  await p.waitForTimeout(1500);
  db.slow = undefined;
  await save();
  const [a, b] = stored(rkey).deck.slides[0].items;
  ok(b.blob.ref.$link === PIC('a').ref.$link, 'leaves the other one alone', JSON.stringify([a.blob, b.blob]));
  ok(a.blob.ref.$link !== PIC('e').ref.$link, 'and changes the one it was for', JSON.stringify([a.blob, b.blob]));
});

await step('a file imported into a presentation', async () => {
  const link = { paras: [{ runs: [{ t: 'Back', link: '#slide:first' }] }] };
  await start({ slides: [blank('first', [box('x', { text: { paras: [{ runs: [{ t: 'First' }] }] } })]), blank('second', [box('y', { link: '#slide:first', text: link })])] });
  await ready(p);
  await menu(p, 'File', 'Download');
  const [file] = await Promise.all([p.waitForEvent('download'), p.locator('dialog[open]').getByRole('button', { name: 'Download' }).click()]);
  const bytes = await readFile(await file.path());
  const upload = { name: 'More.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: bytes };
  const bring = async () => {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), menu(p, 'File', 'Import')]);
    await chooser.setFiles(upload);
  };
  const rkey = await start({ slides: [blank('mine', [box('z')])] });
  await ready(p);
  await bring();
  ok(await until(() => stored(rkey).deck.slides?.length === 3), 'adds its slides', await line(p));
  const all = stored(rkey).deck.slides;
  const went = all[2].items[0].link;
  ok(went === `#slide:${all[1].id}` && all[2].items[0].text.paras[0].runs[0].link === went, 'whose links still lead to each other', JSON.stringify([went, all.map((s) => s.id)]));

  const full = await start({ slides: Array.from({ length: 499 }, (_, i) => blank(`s${i}`)) });
  await ready(p);
  await bring();
  ok(await until(() => p.getByText('Only the first 1 of its 2 slides').isVisible()), 'and says when they do not all fit', await line(p));
  await p.keyboard.press('Escape');
  await save();
  const kept = stored(full).deck;
  ok(kept.slides ? kept.slides.at(-1).id === 's498' : false, 'without losing the last ones there were', kept.packed ? 'packed' : kept.slides.at(-1).id);

  const many = await start({ layouts: Array.from({ length: 60 }, (_, i) => ({ id: i ? `l${i}` : 'blank', name: `L${i}`, items: [box('deco')] })), slides: [{ id: 'mine', layout: 'l59', items: [box('z')] }] });
  await ready(p);
  await bring();
  await until(async () => /import/i.test(await line(p)));
  await save();
  const { layouts, slides } = stored(many).deck;
  ok(layouts.length <= 60 && slides.every((s) => layouts.some((l) => l.id === s.layout)), 'and never leaves a slide without its layout', `${layouts.length} ${slides.map((s) => s.layout)}`);
});

ok(p.errors.length === 0, 'no errors in the editor', p.errors);
await finish();
