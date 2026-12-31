// Finding, picking and typing in cells, for the videos on /sheets.

export const place = (ref) => { const [, letters, number] = ref.match(/^([A-Z]+)(\d+)$/); return [Number(number) - 1, [...letters].reduce((n, one) => n * 26 + one.charCodeAt(0) - 64, 0) - 1]; };
export const at = (ref) => { const [row, col] = place(ref); return `.sheet-grid td[data-r="${row}"][data-c="${col}"]`; };
export const tap = async (take, selector, move = {}, click = {}) => { await take.move(selector, { over: 0.55, ...move }); await take.click(click); };
export const go = (take, ref, over = 0.5) => tap(take, at(ref), { over }, { settle: 120 });
// Drags from one cell to another, well inside both.
export const sweep = async (take, from, to, over = 0.5) => {
  const [a, b] = [await take.box(at(from)), await take.box(at(to))];
  await take.drag({ ...a, x: a.x + a.width * 0.35 }, { ...b, width: b.width * 0.65 }, over);
};
// Some keys at once, where what shows between them only flickers.
export const keys = async (take, text, each = 0.045) => {
  take.hide();
  await take.page.keyboard.type(text);
  await take.page.waitForTimeout(60);
  take.wait(each * text.length);
  await take.picture(0);
};
export const button = (action) => `[data-doc-toolbar] [data-action="${action}"]`;
// A camera that shows `width` of the page, from a corner.
export const frame = (take, x, y, width, over = 0.8) => take.look({ x, y, width, height: (width * 4) / 7 }, { width, over });
// The table from its first column, with the formula bar above it.
export const close = (take, width = 700, over = 0.8) => frame(take, 0, 100, width, over);
export const menu = async (take, name, item, over = 0.55) => {
  await tap(take, `.doc-menubar__item:has-text("${name}")`, { over }, { settle: 200 });
  const wanted = `.doc-menu__item:has-text("${item}")`;
  // A long one scrolls.
  const { y, height } = await take.box(wanted);
  const below = y + height + 60 - take.size.height;
  if (below > 0) await take.scroll('.doc-menu:not([hidden])', below, 0.4);
  await take.move(wanted, { over });
  take.wait(0.1);
};
// Color pickers and lists belong to the system, and don't show in a picture of the page.
export const pick = (page, selector, color) => () => page.locator(selector).evaluate((input, value) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }, color);
export const FILL = '.sheet-color:has([data-sheet-fill])';
export const INK = '.sheet-color:has([data-sheet-color])';
// Suggestions are in alphabetical order, so SUM is the second for =SU.
export const SUM = '.sheet-suggest li[data-fn="SUM"]';

// What someone sees in the cells, and whether two people see the same. They may
// be on different sheets.
const seen = (page) => page.evaluate(() => [
  document.querySelector('.sheet-tab[aria-selected="true"]')?.textContent,
  [...document.querySelectorAll('.sheet-grid td[data-r]')].filter(({ dataset }) => dataset.r < 14 && dataset.c < 5).map((td) => td.textContent).join('|'),
]);
export const alike = async (one, other) => { const [[a, first], [b, second]] = await Promise.all([one, other].map(seen)); return a !== b || first === second; };
