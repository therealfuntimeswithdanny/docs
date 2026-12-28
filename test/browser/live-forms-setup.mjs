// What the tests of building forms together share.
import { db } from './harness.mjs';

export const FORM = 'cc.coffeencode.drive.form', RESPONSE = 'cc.coffeencode.drive.formResponse';
export const ready = (page) => page.waitForSelector('.form-editor .form-items > li, [data-no-answers]', { timeout: 20000 });
export const card = (page, id) => page.locator(`.form-items [data-item="${id}"]`);
export const title = (page, id) => card(page, id).locator('[data-field="title"]');
export const titles = (page) => page.locator('.form-items > li [data-field="title"]').evaluateAll((all) => all.map((field) => field.value));
export const options = (page, id) => card(page, id).locator('.form-edit-option__input').evaluateAll((all) => all.map((field) => field.value));
export const line = (page) => page.locator('[data-form-status]').textContent();
export const menu = async (page, name, item) => {
  await page.locator('.doc-menubar').getByText(name, { exact: true }).click();
  await page.locator('.doc-menu__item', { hasText: item }).first().click();
};
// The button beside everyone's faces, and one of its switches.
export const toggleCursors = async (page, name) => {
  await page.click('[data-cursors]');
  await page.click(`[data-cursors-switch="${name}"]`);
  await page.keyboard.press('Escape');
};
// Every saved copy of a shared form, newest first.
export const copies = (rkey) => [...db.group].filter(([k]) => k.endsWith(`|${FORM}|${rkey}`)).map(([k, v]) => ({ who: k.split('|')[1], ...v })).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
export const pointer = (page, did) => page.locator(`[data-pointer="${did}"]`);
export const pointing = (page, did) => pointer(page, did).locator('svg').isVisible();
// Where a pointer points, on the form: the block under its tip, and how far
// across and down that.
export const pointsAt = (page, did) => page.evaluate((who) => {
  const arrow = document.querySelector(`[data-pointer="${who}"]`);
  if (!arrow || arrow.hidden) return undefined;
  const tip = arrow.getBoundingClientRect();
  for (const block of document.querySelectorAll('.form-main [data-item]')) {
    const box = block.getBoundingClientRect();
    if (tip.top >= box.top && tip.top <= box.bottom && tip.left >= box.left && tip.left <= box.right) return { item: block.dataset.item, x: (tip.left - box.left) / box.width, y: (tip.top - box.top) / box.height };
  }
  return { item: undefined };
}, did);
// A picture chosen for an image block, and whether it can be seen.
export const png = (n = 0) => Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), Buffer.from([n])]);
export const addPicture = async (page, n = 0) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-add="image"]')]);
  await chooser.setFiles({ name: 'map.png', mimeType: 'image/png', buffer: png(n) });
};
export const seesPicture = (page, within) => page.evaluate((selector) => [...document.querySelectorAll(`${selector} img`)].some((img) => img.complete && img.naturalWidth > 0), within);
