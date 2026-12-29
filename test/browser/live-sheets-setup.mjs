// What the tests of editing spreadsheets together share.
import { alice, bob, carol, dialog } from './live-setup.mjs';
import { db } from './harness.mjs';

export const SHEETS = 'cc.coffeencode.docs.sheet';
export const ready = (page) => page.waitForSelector('.sheet-grid td[data-r]', { timeout: 20000 });
const at = (name) => { const [, letters, row] = name.match(/^([A-Z]+)(\d+)$/); return { r: Number(row) - 1, c: [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 }; };
// The first: an old version that was looked at has a grid too.
export const cell = (page, name) => { const { r, c } = at(name); return page.locator(`.sheet-grid td[data-r="${r}"][data-c="${c}"]`).first(); };
export const shows = async (page, name) => (await cell(page, name).textContent()).trim();
export const pick = async (page, name) => { await cell(page, name).click(); };
export const type = async (page, name, value, end = 'Enter') => { await pick(page, name); await page.keyboard.type(value); if (end) await page.keyboard.press(end); };
export const formula = (page) => page.locator('[data-sheet-formula]').inputValue();
export const line = (page) => page.locator('[data-doc-status]').textContent();
// Whether the line at the top said this just now. Saving can put its own words
// there a moment later, so all of them are kept.
for (const page of [alice, bob, carol]) {
  await page.addInitScript(() => {
    window.lines = [];
    new MutationObserver(() => {
      const text = document.querySelector('[data-doc-status]')?.textContent;
      if (text && window.lines.at(-1)?.text !== text) window.lines.push({ text, at: Date.now() });
    }).observe(document, { childList: true, characterData: true, subtree: true });
  });
}
export const heard = (page, words) => {
  const from = Date.now() - 1500;
  return async () => (await page.evaluate((since) => {
    const { lines } = window;
    // What it says now counts too, however long it has been there.
    return lines.filter(({ at }, i) => at >= since || i === lines.length - 1).map(({ text }) => text);
  }, from)).some((text) => words.test(text));
};
export const tabs = (page) => page.locator('.sheet-tab').evaluateAll((all) => all.map((tab) => tab.firstChild.textContent));
export const menu = async (page, name, item) => {
  await page.locator('.doc-menubar').getByText(name, { exact: true }).click();
  // Not by role: some are check boxes.
  await page.locator('.doc-menu__item', { hasText: item }).first().click();
};
// Right-click on a cell, or a tab.
export const context = async (page, target, item) => {
  await target.click({ button: 'right' });
  await page.locator('.doc-menu--context').getByText(item, { exact: true }).last().click();
};
export const confirm = (page, name) => dialog(page).getByRole('button', { name }).click();
// Every saved copy of a shared spreadsheet, newest first.
export const copies = (rkey) => [...db.group].filter(([k]) => k.endsWith(`|${SHEETS}|${rkey}`)).map(([k, v]) => ({ who: k.split('|')[1], ...v })).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
