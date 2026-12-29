// What the tests of building presentations together share.
import { db } from './harness.mjs';

export const DECK = 'cc.coffeencode.drive.deck';
export const ready = (page) => page.locator('.deck-canvas__overlay').waitFor({ timeout: 20000 });
// Where something in slide units is on someone's screen.
export const at = async (page, x, y) => { const box = await page.locator('.deck-canvas__overlay').boundingBox(); return [box.x + (x * box.width) / 1920, box.y + (y * box.height) / 1080]; };
export const drag = async (page, [x1, y1], [x2, y2]) => {
  await page.mouse.move(...await at(page, x1, y1));
  await page.mouse.down();
  await page.mouse.move(...await at(page, (x1 + x2) / 2, (y1 + y2) / 2), { steps: 4 });
  await page.mouse.move(...await at(page, x2, y2), { steps: 4 });
  await page.mouse.up();
};
export const item = (page, id) => page.locator(`.deck-canvas__slide [data-id="${id}"]`).first();
export const words = async (page, id) => (await item(page, id).innerText()).replace(/\s+/g, ' ').trim();
// Where it is on the slide, in slide units. All at once: it can be drawn again
// at any time.
export const spot = (page, id) => page.evaluate((which) => {
  const box = document.querySelector(`.deck-canvas__slide [data-id="${which}"]`).getBoundingClientRect();
  const all = document.querySelector('.deck-canvas__overlay').getBoundingClientRect();
  const scale = 1920 / all.width;
  return { x: (box.x - all.x) * scale, y: (box.y - all.y) * scale, w: box.width * scale, h: box.height * scale };
}, id);
export const line = (page) => page.locator('[data-doc-status]').textContent();
export const slides = (page) => page.locator('.deck-film__card').count();
export const menu = async (page, name, what) => {
  await page.locator('.doc-menubar').getByText(name, { exact: true }).click();
  await page.locator('.doc-menu__item', { hasText: what }).first().click();
};
// Every saved copy of a shared presentation, newest first.
export const copies = (rkey) => [...db.group].filter(([k]) => k.endsWith(`|${DECK}|${rkey}`)).map(([k, v]) => ({ who: k.split('|')[1], ...v })).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
export const toggleCursors = async (page, name) => {
  await page.click('[data-cursors]');
  await page.click(`[data-cursors-switch="${name}"]`);
  await page.keyboard.press('Escape');
};
export const pointing = (page, did) => page.locator(`[data-pointer="${did}"] svg`).isVisible();
// A presentation with a title, a box and something to click through.
const text = (t) => ({ paras: [{ runs: [{ t }] }] });
export const beach = {
  size: { w: 1920, h: 1080 },
  theme: { id: 'daylight', name: 'Daylight', heading: 'Inter', body: 'Inter', colors: { bg: '#ffffff', text: '#16181d', bg2: '#eef1f6', text2: '#4a5160', a1: '#3457d5', a2: '#e5383b', a3: '#2dc653', a4: '#ffb703', a5: '#8a3ab9', a6: '#0f6b78', link: '#3457d5' } },
  master: { items: [] }, layouts: [{ id: 'blank', name: 'Blank', items: [] }],
  slides: [
    { id: 'plan', layout: 'blank', items: [
      { id: 'head', type: 'shape', geom: 'rect', x: 200, y: 100, w: 1500, h: 160, text: text('Beach cleanup') },
      { id: 'box', type: 'shape', geom: 'rect', x: 300, y: 500, w: 400, h: 240, fill: { type: 'solid', color: 'a1' }, text: text('North') },
      { id: 'other', type: 'shape', geom: 'ellipse', x: 1200, y: 500, w: 300, h: 300, fill: { type: 'solid', color: 'a3' } },
    ], anims: [{ id: 'in', item: 'box', cls: 'in', effect: 'fade', start: 'click', ms: 200 }] },
    { id: 'end', layout: 'blank', items: [{ id: 'bye', type: 'shape', geom: 'rect', x: 200, y: 400, w: 1500, h: 200, text: text('Thank you') }] },
  ],
};
