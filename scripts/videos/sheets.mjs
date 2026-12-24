// What happens in each video on /sheets. They follow one spreadsheet, the budget
// for the cleanup in the videos on /forms, and the lists that go with it.

import { ADDRESS } from './app.mjs';
import { ALICE, begin, BOB, BUDGET, budget, CARET, db, donations, editor, GRID, HEAD, HEAD_RIGHT, HELPERS, ITEMS, KINDS, litterLog, minutesAgo, MONEY, put, putSheet, steady, tab, TEAL, TITLE, TOTAL, visit, WIDTHS, xlsxFile } from './budget.mjs';
import { begin as beginForms, CLEANUP, HELPERS as PEOPLE, putForm, putResponse, Q } from './cleanup.mjs';
import { captions, Take } from './film.mjs';

// --- Cells ---
const place = (ref) => { const [, letters, number] = ref.match(/^([A-Z]+)(\d+)$/); return [Number(number) - 1, [...letters].reduce((n, one) => n * 26 + one.charCodeAt(0) - 64, 0) - 1]; };
const at = (ref) => { const [row, col] = place(ref); return `.sheet-grid td[data-r="${row}"][data-c="${col}"]`; };
const tap = async (take, selector, move = {}, click = {}) => { await take.move(selector, { over: 0.55, ...move }); await take.click(click); };
const go = (take, ref, over = 0.5) => tap(take, at(ref), { over }, { settle: 120 });
// Drags from one cell to another, well inside both.
const sweep = async (take, from, to, over = 0.5) => {
  const [a, b] = [await take.box(at(from)), await take.box(at(to))];
  await take.drag({ ...a, x: a.x + a.width * 0.35 }, { ...b, width: b.width * 0.65 }, over);
};
// Some keys at once, where what shows between them only flickers.
const keys = async (take, text, each = 0.045) => {
  take.hide();
  await take.page.keyboard.type(text);
  await take.page.waitForTimeout(60);
  take.wait(each * text.length);
  await take.picture(0);
};
const button = (action) => `[data-doc-toolbar] [data-action="${action}"]`;
// A camera that shows `width` of the page, from a corner.
const frame = (take, x, y, width, over = 0.8) => take.look({ x, y, width, height: (width * 4) / 7 }, { width, over });
// The table from its first column, with the formula bar above it.
const close = (take, width = 700, over = 0.8) => frame(take, 0, 100, width, over);
const menu = async (take, name, item, over = 0.55) => {
  await tap(take, `.doc-menubar__item:has-text("${name}")`, { over }, { settle: 200 });
  await take.move(`.doc-menu__item:has-text("${item}")`, { over });
  take.wait(0.1);
};
// Color pickers and lists belong to the system, and don't show in a picture of the page.
const pick = (page, selector, color) => () => page.locator(selector).evaluate((input, value) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }, color);
const FILL = '.sheet-color:has([data-sheet-fill])';
const INK = '.sheet-color:has([data-sheet-color])';
// Suggestions are in alphabetical order, so SUM is the second for =SU.
const SUM = '.sheet-suggest li[data-fn="SUM"]';
const saved = (page) => page.waitForSelector('[data-doc-status]:has-text("Saved at")', { timeout: 20000 });
const PLAIN = {};

export const STORIES = {
  async tour(scheme) {
    await begin(scheme);
    const widths = { widths: WIDTHS, frozenRows: undefined };
    putSheet(BUDGET, '', [tab('Budget', [], widths)]);
    const page = await editor(scheme, BUDGET, { address: ADDRESS });
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Start with a blank sheet', 0.1);
    take.wait(0.2);
    await tap(take, '[data-sheet-title]', { over: 0.6, most: 70 });
    await take.type(TITLE, { each: 0.045 });
    take.wait(0.35);
    await close(take, 760, 0.8);
    await go(take, 'A1', 0.45);
    for (const [index, text] of ['Gloves', 'Supplies', '40', '2.50'].entries()) {
      await take.type(text, { each: 0.045 });
      if (index < 3) await take.press('Tab', { settle: 60, fade: 0, after: 0.05 });
    }
    await take.press('Enter', { settle: 80, after: 0.45 });
    await page.waitForTimeout(300);
    // The same sheet, a few rows later.
    putSheet(BUDGET, TITLE, [budget({ look: PLAIN, foot: { b: true }, total: 'later', ...widths })]);
    const full = await editor(scheme, BUDGET, { address: ADDRESS });
    await full.click(at('E9'));
    await full.waitForTimeout(200);
    take.page = full;
    await take.picture(0.35);
    say('Formulas do the math', take.clock);
    take.wait(0.5);
    await take.type('=SU', { each: 0.09 });
    take.wait(0.25);
    await take.press('ArrowDown', { settle: 60, after: 0.2 });
    await take.press('Tab', { settle: 80, after: 0.1 });
    await sweep(take, 'E2', 'E8', 0.45);
    await take.press('Enter', { settle: 120, after: 0.9 });
    say('Make it look good', take.clock);
    take.away(0.7);
    await sweep(take, 'A1', 'E1', 0.4);
    await tap(take, button('bold'), { over: 0.45 }, { settle: 120 });
    await tap(take, FILL, { over: 0.4 }, { act: pick(full, '[data-sheet-fill]', TEAL), settle: 120, fade: 0.2 });
    await tap(take, INK, { over: 0.25 }, { act: pick(full, '[data-sheet-color]', '#ffffff'), settle: 120, fade: 0.2 });
    const still = take.clock + 0.3;
    take.wait(0.7);
    say('Share it, or keep it private', take.clock);
    await tap(take, '.doc-bar__share[data-action="share"]', { over: 0.6 }, { settle: 400, fade: 0.2 });
    await take.look('.share-dialog__card', { width: 760, over: 0.7 });
    take.wait(2.1);
    await page.close();
    await full.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async formulas(scheme) {
    await begin(scheme);
    const sheet = budget();
    for (const ref of ['E2', 'E9']) sheet.cells[ref].v = '';
    putSheet(BUDGET, TITLE, [sheet]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Type {=} and click the cells', 0.1);
    take.wait(0.2);
    await close(take, 700, 0.9);
    await go(take, 'E2', 0.8);
    await take.type('=', { each: 0.1 });
    await go(take, 'C2', 0.45);
    await take.type('*', { each: 0.1 });
    await go(take, 'D2', 0.4);
    take.wait(0.1);
    await take.press('Enter', { settle: 120, after: 0.5 });
    say('It suggests functions as you type', take.clock);
    await go(take, 'E9', 0.5);
    await take.type('=SU', { each: 0.12 });
    const still = take.clock + 0.2;
    take.wait(0.7);
    await tap(take, SUM, { over: 0.5, most: 60 }, { settle: 120 });
    await sweep(take, 'E2', 'E8', 0.45);
    await take.press('Enter', { settle: 120, after: 0.9 });
    say('Change one number, and the rest follow', take.clock);
    await go(take, 'C2', 0.6);
    await take.type('60', { each: 0.1 });
    await take.press('Enter', { settle: 120, after: 1.2 });
    say('Select cells to see their total', take.clock);
    take.away(0.6);
    await sweep(take, 'E7', 'E8', 0.35);
    await take.look('[data-sheet-summary]', { width: 620, over: 0.7 });
    take.wait(1.7);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async functions(scheme) {
    await begin(scheme);
    // The prices are in a list of their own, and nothing is added up yet.
    const sheet = budget({ total: false });
    for (const [index] of ITEMS.entries()) sheet.cells[`D${index + 2}`].v = '';
    const list = tab('List', [[['Price list', HEAD], ['Each', HEAD_RIGHT]], ...[1, 5, 3, 0, 2, 6, 4].map((index) => [ITEMS[index][0], [`${ITEMS[index][3]}`, MONEY]])], { at: 'G1' });
    const kinds = tab('Kinds', [[['Kind', HEAD], ['Total', HEAD_RIGHT]], ...['Supplies', 'Tools', 'Transport', 'Food'].map((kind) => [kind, ['', MONEY]])], { at: 'J1' });
    Object.assign(sheet.cells, list.cells, kinds.cells);
    Object.assign(sheet.cols, { A: 140, B: 90, C: 90, D: 90, E: 90, F: 24, G: 130, H: 70, I: 24, J: 90, K: 170 });
    putSheet(BUDGET, TITLE, [sheet]);
    const page = await editor(scheme);
    await page.click(at('D2'));
    await page.waitForTimeout(150);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Pick from 95 functions', 0.1);
    take.wait(0.3);
    await tap(take, button('functions'), { over: 0.8 }, { settle: 350, fade: 0.2 });
    await take.look('.sheet-functions[open] .doc-dialog__card', { width: 720, y: 0.4, over: 0.7 });
    take.wait(0.7);
    await take.type('look', { each: 0.09 });
    take.wait(0.5);
    await tap(take, '[data-functions-list] button:has-text("XLOOKUP")', { over: 0.5 }, { settle: 250, fade: 0.2 });
    say('Look up each price in a list', take.clock);
    await frame(take, 0, 100, 800, 0.8);
    take.wait(0.7);
    await go(take, 'A2', 0.55);
    await take.type(',', { each: 0.08 });
    await keys(take, 'G:G,', 0.08);
    await keys(take, 'H:H', 0.08);
    take.wait(1);
    await take.press('Enter', { settle: 120, after: 0.6 });
    await sweep(take, 'D2', 'D8', 0.45);
    await take.press('Meta+d', { settle: 150, fade: 0.2, after: 1.6 });
    say('Then total up each kind', take.clock);
    await frame(take, 240, 100, 830, 0.9);
    await go(take, 'K2', 0.7);
    await take.type('=SUMIF(', { each: 0.05 });
    await keys(take, 'B:B,', 0.07);
    await go(take, 'J2', 0.4);
    await take.type(',', { each: 0.07 });
    await keys(take, 'E:E', 0.07);
    take.wait(1);
    await take.press('Enter', { settle: 120, after: 0.3 });
    await sweep(take, 'K2', 'K5', 0.35);
    await take.press('Meta+d', { settle: 150, fade: 0.2, after: 0 });
    const still = take.clock + 0.8;
    take.wait(2.4);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 20 };
  },

  async filling(scheme) {
    await begin(scheme);
    putSheet(BUDGET, TITLE, [budget({ costs: false })]);
    const page = await editor(scheme);
    await page.click(at('E2'));
    await page.waitForTimeout(150);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Write a formula once', 0.1);
    take.wait(0.2);
    await close(take, 700, 0.9);
    take.wait(0.6);
    for (const part of ['=', 'C2', '*', 'D2']) await keys(take, part, 0.09);
    take.wait(0.2);
    await take.press('Enter', { settle: 120, after: 0.5 });
    say('Fill it down with {⌘} {D}', take.clock);
    await sweep(take, 'E2', 'E8', 0.55);
    take.wait(0.15);
    await take.press('Meta+d', { settle: 150, fade: 0.2, after: 1.3 });
    say('See every formula with {⌘} {`}', take.clock);
    await take.press('Meta+`', { settle: 150, fade: 0.2, after: 1.2 });
    say('Add a row, and they all keep up', take.clock);
    await take.move(at('A5'), { over: 0.6 });
    await take.click({ act: () => page.mouse.click(take.where().x, take.where().y, { button: 'right' }), settle: 200 });
    await tap(take, '.doc-menu__item:has-text("Insert row above")', { over: 0.5 }, { settle: 200, fade: 0.25 });
    const still = take.clock + 0.4;
    take.wait(0.9);
    await go(take, 'A5', 0.4);
    for (const text of ['Posters', 'Supplies', '20', '$0.75']) { await take.type(text, { each: 0.03 }); await take.press('Tab', { settle: 50, fade: 0, after: 0.04 }); }
    await take.press('Meta+d', { settle: 120, after: 0.35 });
    await take.press('Meta+`', { settle: 150, fade: 0.2, after: 1.5 });
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async tabs(scheme) {
    await begin(scheme);
    const more = [[], [['Donations so far'], '', '', '', ['', MONEY]], [['Still to find', TOTAL], ['', TOTAL], ['', TOTAL], ['', TOTAL], ['=E9-E11', { ...TOTAL, ...MONEY }]]];
    putSheet(BUDGET, TITLE, [budget({ more }), donations()]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Keep related sheets together', 0.1);
    take.wait(0.5);
    await tap(take, '.sheet-tab:has-text("Donations")', { over: 0.9, x: 0.4 }, { fade: 0.2 });
    take.wait(1.4);
    await tap(take, '.sheet-tab:has-text("Budget")', { over: 0.6, x: 0.4 }, { fade: 0.2 });
    say('Use one in another’s formulas', take.clock);
    await close(take, 720, 0.8);
    await go(take, 'E11', 0.7);
    await take.type('=SUM(Donations!D2:D8)', { each: 0.05 });
    take.wait(0.3);
    await take.press('Enter', { settle: 120, after: 0 });
    const still = take.clock + 0.4;
    take.wait(1.5);
    say('Add, rename or copy them', take.clock);
    take.away(0.7);
    await tap(take, '[data-action="addTab"]', { over: 0.7 }, { settle: 250, fade: 0.2 });
    take.wait(0.2);
    await take.move('.sheet-tab[aria-selected="true"]', { over: 0.5, x: 0.35 });
    await take.click({ act: () => page.mouse.dblclick(take.where().x, take.where().y), settle: 350, fade: 0.2 });
    await page.keyboard.press('Meta+A');
    await take.type('Helpers', { each: 0.07 });
    take.wait(0.15);
    await take.press('Enter', { settle: 350, fade: 0.2, after: 0.1 });
    await frame(take, 0, 274, 640, 0.7);
    await tap(take, '.sheet-tab:has-text("Donations") .sheet-tab__menu', { over: 0.8 }, { settle: 250, fade: 0.15 });
    take.wait(1.7);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async sorting(scheme) {
    await begin(scheme);
    putSheet(BUDGET, 'Donations', [donations()]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('See the biggest gifts first', 0.1);
    take.wait(0.4);
    await go(take, 'D3', 0.8);
    await tap(take, button('sortDesc'), { over: 0.8 }, { settle: 200, fade: 0.3 });
    await close(take, 700, 0.8);
    const still = take.clock + 1.2;
    take.wait(2);
    say('Or sort by name', take.clock);
    await go(take, 'A3', 0.6);
    take.away(0.6);
    await menu(take, 'Data', 'Sort by this column, A → Z');
    await take.click({ settle: 200, fade: 0.3 });
    await close(take, 700, 0.8);
    take.wait(1.5);
    say('The headings stay on top', take.clock);
    await go(take, 'C3', 0.6);
    await take.click({ act: () => page.mouse.click(take.where().x, take.where().y, { button: 'right' }), settle: 200 });
    await tap(take, '.doc-menu__item:has-text("Sort A → Z")', { over: 0.6 }, { settle: 200, fade: 0.3 });
    take.wait(2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async find(scheme) {
    await begin(scheme);
    putSheet(BUDGET, 'Who does what', [tab('Helpers', [[['Who', HEAD], ['Shift', HEAD], ['Job', HEAD], ['Bringing', HEAD]], ...HELPERS], { widths: [170, 110, 120, 170], frozenRows: 1 })]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Find anything with {⌘} {F}', 0.1);
    take.wait(1.1);
    await take.press('Meta+f', { settle: 250, fade: 0.15, after: 0.3 });
    await frame(take, 200, 100, 920, 0.9);
    await take.type('Early', { each: 0.1 });
    take.wait(1.2);
    for (let turn = 0; turn < 2; turn += 1) await take.press('Enter', { settle: 100, after: 0.6 });
    say('Replace it everywhere at once', take.clock);
    await tap(take, '[data-replace-input]', { over: 0.6 });
    await take.type('Sunrise', { each: 0.08 });
    take.wait(0.3);
    await tap(take, '[data-replace-all]', { over: 0.5 }, { settle: 200, fade: 0.25 });
    const still = take.clock + 0.3;
    take.wait(1);
    await tap(take, '[data-find-close]', { over: 0.6 }, { settle: 200, fade: 0.15 });
    await close(take, 700, 0.8);
    take.wait(2.2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async answers(scheme) {
    await beginForms(scheme);
    const items = [Q.help, Q.shift];
    putForm(CLEANUP, { items });
    const answer = (people) => people.forEach((did) => {
      const index = PEOPLE.indexOf(did);
      putResponse(did, [{ question: 'help', value: Q.help.options[[0, 0, 1, 0, 1, 0, 1, 0, 0, 0][index]] }, { question: 'shift', value: Q.shift.options[[0, 1, 0, 0, 1, 0, 1, 0, 0, 0][index]] }], {}, 30 + index * 47);
    });
    answer(PEOPLE.slice(3));
    // The form makes the spreadsheet, and Maya adds a corner of their own.
    const form = await visit(ALICE, `/app/forms/${CLEANUP}?tab=responses`, scheme);
    await form.click('[data-results-sheet] button');
    await form.waitForSelector('[data-results-sheet] a');
    // Its link to the spreadsheet is saved a little later.
    for (let tries = 0; tries < 40 && ![...db.space.values()].some(({ sheet, items: asked }) => sheet && asked); tries += 1) await form.waitForTimeout(250);
    await form.close();
    const [where, record] = [...db.space].find(([, value]) => value.$type === KINDS.sheet);
    const rkey = where.split('|')[2];
    const [first] = record.workbook.tabs;
    Object.assign(first.cells, tab('Count', [[['Shift', HEAD], ['People', HEAD_RIGHT]], ...Q.shift.options.map((one) => [one])], { at: 'F1' }).cells);
    first.cols = { A: 150, B: 130, C: 170, D: 110, E: 30, F: 110, G: 80 };
    const page = await editor(scheme, rkey);
    await page.waitForTimeout(800);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Form answers arrive as rows', 0.1);
    take.wait(0.4);
    await frame(take, 0, 96, 840, 0.9);
    take.wait(2);
    say('Count them with a formula', take.clock);
    await go(take, 'G2', 0.7);
    await take.type('=COUNTIF(', { each: 0.05 });
    await keys(take, 'D:D,', 0.08);
    await go(take, 'F2', 0.4);
    take.wait(0.3);
    await take.press('Enter', { settle: 120, after: 0.2 });
    await take.press('Meta+d', { settle: 120, after: 1 });
    await saved(page);
    answer(PEOPLE.slice(0, 3));
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('text=sam.example');
    await steady(page, CARET);
    await page.waitForTimeout(1200);
    say('New answers add to the count', take.clock);
    take.wait(0.3);
    await take.picture(0.35);
    const still = take.clock + 1.4;
    take.wait(0.8);
    await take.move(at('G2'), { over: 0.7 });
    take.wait(2.2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async numbers(scheme) {
    await begin(scheme);
    const sheet = budget({ money: PLAIN });
    const beside = tab('Beside', [[['Share', HEAD_RIGHT], ['Buy by', HEAD_RIGHT]], ...ITEMS.map((_, i) => [`=E${i + 2}/E$9`, ['', '2027-05-10', '2027-05-10', '2027-05-10', '2027-05-14', '2027-05-14', '2027-05-14'][i]])], { at: 'F1' });
    Object.assign(sheet.cells, beside.cells);
    Object.assign(sheet.cols, { F: 100, G: 110 });
    putSheet(BUDGET, TITLE, [sheet]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Turn numbers into money', 0.1);
    take.wait(0.3);
    await frame(take, 0, 50, 880, 0.9);
    await sweep(take, 'D2', 'E9', 0.6);
    await tap(take, button('fmtCurrency'), { over: 0.6 }, { settle: 150, fade: 0.25 });
    take.wait(1);
    say('Or percents, as exact as you like', take.clock);
    await sweep(take, 'F2', 'F8', 0.5);
    await tap(take, button('fmtPercent'), { over: 0.6 }, { settle: 150, fade: 0.2 });
    take.wait(0.5);
    await tap(take, button('decimalsLess'), { over: 0.4 }, { settle: 120 });
    take.wait(0.15);
    await take.click({ settle: 120 });
    const still = take.clock + 0.3;
    take.wait(0.9);
    say('Dates tidy themselves up', take.clock);
    await go(take, 'G2', 0.7);
    await take.type('5/3/2027', { each: 0.09 });
    take.wait(0.3);
    await take.press('Enter', { settle: 150, after: 2 });
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async style(scheme) {
    await begin(scheme);
    putSheet(BUDGET, TITLE, [budget({ title: TITLE, look: PLAIN, foot: PLAIN })]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Pick from over 1,900 Google fonts', 0.1);
    take.wait(0.3);
    await tap(take, button('googleFonts'), { over: 0.8 }, { settle: 1200, fade: 0.2 });
    await take.look('.sheet-fonts[open] .doc-dialog__card', { width: 860, y: 0.45, over: 0.7 });
    take.wait(0.5);
    await take.type('hand', { each: 0.1 });
    await page.waitForTimeout(1500);
    await take.picture(0.15);
    take.wait(0.7);
    const font = '[data-fonts-list] button[data-font="Patrick Hand"]';
    await page.locator(font).scrollIntoViewIfNeeded();
    await take.picture();
    await tap(take, font, { over: 0.5 }, { settle: 900, fade: 0.25 });
    take.away(0.6);
    await take.move('[data-sheet-size]', { over: 0.6 });
    await take.click({ act: () => page.selectOption('[data-sheet-size]', '20'), settle: 200, fade: 0.25 });
    take.wait(0.3);
    say('Make the headings stand out', take.clock);
    await sweep(take, 'A2', 'E2', 0.45);
    await tap(take, button('bold'), { over: 0.5 }, { settle: 120 });
    await tap(take, FILL, { over: 0.45 }, { act: pick(page, '[data-sheet-fill]', TEAL), settle: 120, fade: 0.2 });
    await tap(take, INK, { over: 0.3 }, { act: pick(page, '[data-sheet-color]', '#ffffff'), settle: 120, fade: 0.2 });
    say('And the total too', take.clock + 0.2);
    await sweep(take, 'A10', 'E10', 0.45);
    await tap(take, button('bold'), { over: 0.5 }, { settle: 120 });
    await tap(take, FILL, { over: 0.35 }, { act: async () => { await pick(page, '[data-sheet-color]', TOTAL.color)(); await pick(page, '[data-sheet-fill]', TOTAL.fill)(); }, settle: 120, fade: 0.2 });
    await go(take, 'G5', 0.5);
    await frame(take, 0, 100, 760, 0.8);
    const still = take.clock + 1;
    take.wait(1.7);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async merging(scheme) {
    await begin(scheme);
    const heads = [['Kind', HEAD], ['Item', HEAD], ['How many', HEAD_RIGHT], ['Price', HEAD_RIGHT], ['Cost', HEAD_RIGHT]];
    const rows = ITEMS.map(([item, kind, count, price], i) => [i && ITEMS[i - 1][1] === kind ? '' : [kind, { b: true }], item, `${count}`, [`${price}`, MONEY], [`=C${i + 3}*D${i + 3}`, MONEY]]);
    putSheet(BUDGET, TITLE, [tab('Budget', [[['What the cleanup costs', { b: true, size: 14 }]], heads, ...rows, [['Total', TOTAL], ['', TOTAL], ['', TOTAL], ['', TOTAL], ['=SUM(E3:E9)', { ...TOTAL, ...MONEY }]]], { widths: [130, 160, 100, 100, 110], frozenRows: 2 })]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Merge cells for a title', 0.1);
    take.wait(0.4);
    await sweep(take, 'A1', 'E1', 0.6);
    await tap(take, button('toggleMerge'), { over: 0.7 }, { settle: 200, fade: 0.2 });
    await tap(take, button('alignCenter'), { over: 0.35 }, { settle: 200, fade: 0.2 });
    take.wait(0.6);
    say('Or one label for a few rows', take.clock);
    await close(take, 720, 0.8);
    for (const [index, [from, to]] of [['A3', 'A4'], ['A5', 'A6'], ['A8', 'A9']].entries()) {
      await sweep(take, from, to, 0.25);
      await take.click({ act: () => page.mouse.click(take.where().x, take.where().y, { button: 'right' }), settle: 200 });
      await tap(take, '.doc-menu__item:has-text("Merge cells")', { over: index ? 0.25 : 0.45 }, { settle: 200, fade: 0.2 });
    }
    await go(take, 'C5', 0.4);
    const still = take.clock + 0.2;
    take.wait(0.7);
    say('Excel files keep them too', take.clock);
    take.away(0.7);
    await menu(take, 'File', 'Download as Excel');
    const [file] = await Promise.all([page.waitForEvent('download'), take.click({ settle: 250 })]);
    const files = [{ at: take.clock, name: file.suggestedFilename(), kind: 'XLS', color: '#107c41', x: 1180, y: 480 }];
    take.wait(2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, files };
  },

  async big(scheme) {
    await begin(scheme);
    const log = litterLog(240);
    log.cols.C = 70;
    putSheet(BUDGET, 'Litter log', [log]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    const GRID_BOX = '[data-sheet-grid]';
    await take.picture();
    say('Lost your headings?', 0.1);
    take.wait(0.5);
    await take.scroll(GRID_BOX, 1500, 1.1);
    take.wait(0.5);
    await take.scroll(GRID_BOX, -1500, 0.7);
    say('Freeze them in place', take.clock);
    await go(take, 'A1', 0.5);
    await tap(take, button('freezeRow'), { over: 0.7 }, { settle: 200, fade: 0.2 });
    await take.scroll(GRID_BOX, 1800, 1.1);
    const still = take.clock + 0.2;
    take.wait(0.6);
    say('Drag a column wider', take.clock);
    await frame(take, 0, 100, 800, 0.8);
    const edge = await take.box('[data-resize="2"]');
    await take.move(edge, { over: 0.7, x: 0.5, y: 0.5 });
    await page.mouse.down();
    take.clicks.push(take.clock);
    const from = take.where();
    take.cursor.push({ at: take.clock, ...from }, { at: take.clock + 0.6, x: from.x + 56, y: from.y });
    const began = take.clock;
    for (let step = 1; step <= 14; step += 1) {
      const n = step / 14;
      await page.mouse.move(from.x + 56 * (n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2), from.y);
      take.clock = began + 0.6 * n;
      await take.picture(0);
    }
    await page.mouse.up();
    await page.waitForTimeout(200);
    await take.picture();
    take.wait(0.9);
    say('Jump straight to any cell', take.clock);
    await tap(take, '[data-sheet-name-box]', { over: 0.7 }, { settle: 150 });
    await take.type('A200', { each: 0.12 });
    take.wait(0.2);
    await take.press('Enter', { settle: 300, fade: 0.2, after: 0.15 });
    await frame(take, 0, 190, 780, 0.8);
    take.wait(1.9);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async templates(scheme) {
    await begin(scheme);
    putSheet(BUDGET, TITLE, [budget()]);
    const { say, until } = captions();
    const home = await visit(ALICE, '/app/sheets', scheme);
    await home.waitForSelector('.template-card__use');
    await home.waitForTimeout(800);
    const take = new Take(home, 0);
    await take.picture();
    say('Start from a template', 0.1);
    take.wait(0.3);
    const invoice = '.template-card:has-text("Invoice")';
    await take.look(invoice, { width: 820, over: 0.9 });
    await take.move(`${invoice} .template-card__use`, { over: 0.9 });
    await take.click({ act: async () => { const { x, y } = take.where(); await home.mouse.click(x, y); await home.waitForURL(/\/app\/sheets\/[^/]+$/); await home.waitForSelector(GRID); await steady(home, CARET); }, settle: 800, fade: 0.3 });
    take.away(0.01);
    say('Fill in the blanks with {tab}', take.clock);
    take.wait(0.3);
    await close(take, 760, 0.8);
    take.wait(0.2);
    // It opens with the first one chosen.
    for (const text of ['Coast Watch', 'CW-14', 'The north steps', 'hello@coastwatch.example']) {
      await take.type(text, { each: 0.035 });
      await take.press('Tab', { settle: 80, fade: 0.05, after: 0.12 });
    }
    await take.type('Harbor Books', { each: 0.035 });
    await take.press('Enter', { settle: 80, after: 0.2 });
    await take.press('Escape', { settle: 80, after: 0 });
    say('The formulas are already there', take.clock + 0.1);
    await go(take, 'A12', 0.5);
    for (const [index, text] of ['Cleanup kits', '30', '12'].entries()) {
      await take.type(text, { each: 0.045 });
      await take.press(index < 2 ? 'Tab' : 'Enter', { settle: 100, after: 0.12 });
    }
    take.wait(0.2);
    await take.scroll('[data-sheet-grid]', 215, 0.7);
    const still = take.clock + 0.3;
    take.wait(1.1);
    say('Save any sheet as your own', take.clock);
    take.away(0.7);
    await menu(take, 'File', 'Save as template');
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('.app-dialog .doc-dialog__card', { width: 1060, over: 0.6 });
    take.wait(1.9);
    await home.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async sharing(scheme) {
    await begin(scheme);
    putSheet(BUDGET, TITLE, [budget(), donations()]);
    const page = await editor(scheme, BUDGET, { address: ADDRESS });
    const { say, until } = captions();
    const owner = new Take(page, 0);
    await owner.picture();
    say('Share it with a link', 0.1);
    owner.wait(0.35);
    await tap(owner, '.doc-bar__share[data-action="share"]', { over: 0.8 });
    await owner.look('.share-dialog__card', { width: 640, over: 0.8 });
    owner.wait(0.15);
    await owner.move('[data-share-access]', { over: 0.6 });
    await owner.click({ act: () => page.selectOption('[data-share-access]', 'link') });
    await owner.look('.share-dialog__card', { width: 800, over: 0.5 });
    owner.wait(0.8);
    await tap(owner, '[data-share-confirm-button]', { over: 0.6 }, { settle: 700 });
    await owner.look('.share-dialog__card', { width: 700, over: 0.4 });
    owner.wait(0.4);
    await tap(owner, '[data-share-copy]', { over: 0.5 }, { settle: 400 });
    owner.wait(0.6);

    const shared = await visit(BOB, `/app/sheets/${ALICE}/${BUDGET}`, scheme, { address: ADDRESS });
    await shared.waitForSelector('[data-shared-ready]');
    await shared.waitForTimeout(900);
    const reader = new Take(shared, owner.clock);
    await reader.picture();
    say('People can look, but not change it', reader.clock + 0.3);
    reader.wait(1);
    await go(reader, 'E9', 0.7);
    const still = reader.clock + 0.3;
    reader.wait(0.7);
    await tap(reader, '[data-shared-view] [role="tab"]:has-text("Donations")', { over: 0.6, x: 0.4 }, { fade: 0.2 });
    reader.wait(0.7);
    say('And make a copy of their own', reader.clock);
    await reader.move('[data-shared-copy]', { over: 0.8 });
    await reader.click({ act: async () => { const { x, y } = reader.where(); await shared.mouse.click(x, y); await shared.waitForURL(/\/app\/sheets\/[^/]+$/); await shared.waitForSelector('[data-doc-toolbar]'); await shared.waitForSelector(GRID); await steady(shared, CARET); }, settle: 900, fade: 0.35 });
    await frame(reader, 0, 0, 760, 0.8);
    reader.wait(1.8);
    await page.close();
    await shared.close();
    return { takes: [owner, reader], words: until(reader.clock), length: reader.clock, still };
  },

  async files(scheme) {
    await begin(scheme);
    putSheet(BUDGET, '', [tab('Sheet1', [])]);
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Bring in Excel or CSV files', 0.1);
    take.wait(0.3);
    await menu(take, 'File', 'Import CSV or Excel', 0.7);
    take.wait(0.2);
    const buffer = await xlsxFile([budget(), donations()], TITLE);
    await take.click({ act: async () => {
      await page.keyboard.press('Escape');
      await page.setInputFiles('[data-sheet-import-file]', { name: 'Cleanup budget.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
      await page.waitForSelector('.sheet-tab:has-text("Donations")');
    }, settle: 500, fade: 0.35 });
    await close(take, 760, 0.9);
    take.wait(0.5);
    say('Formulas and colors come along', take.clock);
    await go(take, 'E9', 0.7);
    const still = take.clock + 0.5;
    take.wait(1.9);
    take.away(0.7);
    say('And download either kind', take.clock);
    const files = [];
    for (const [item, kind, color] of [['Download as Excel', 'XLS', '#107c41'], ['Download this sheet as CSV', 'CSV', '#5f6368']]) {
      await menu(take, 'File', item, files.length ? 0.45 : 0.6);
      const got = page.waitForEvent('download');
      await take.click({ settle: 150 });
      files.push({ at: take.clock + 0.05, name: (await got).suggestedFilename(), kind, color, x: 1180, y: 420 + files.length * 112 });
      take.wait(0.3);
    }
    take.wait(2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, files };
  },

  async history(scheme) {
    await begin(scheme);
    const workbook = (...tabs) => ({ tabs: structuredClone(tabs) });
    putSheet(BUDGET, TITLE, [budget({ items: ITEMS.slice(0, 3) })]);
    const version = (minutes, kind, content, name) => put('version', `3lversion${minutes}`, { sheet: BUDGET, createdAt: minutesAgo(minutes), kind, title: TITLE, content, ...(name ? { name } : {}) });
    version(3, 'auto', workbook(budget({ items: ITEMS.slice(0, 5) })));
    version(22, 'manual', workbook(budget()), 'Sent to Sam');
    version(23, 'auto', workbook(budget()));
    version(41, 'auto', workbook(budget({ items: ITEMS.slice(0, 6) })));
    version(1460, 'manual', workbook(budget({ items: ITEMS.slice(0, 4), look: { b: true }, foot: { b: true } })), 'First draft');
    version(1475, 'auto', workbook(budget({ items: ITEMS.slice(0, 2), look: { b: true }, foot: { b: true } })));
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Deleted too much?', 0.1);
    take.wait(1);
    await tap(take, '.doc-bar__actions [data-action="versionHistory"]', { over: 0.9 }, { settle: 600, fade: 0.2 });
    say('Versions are saved as you work', take.clock);
    await take.look('[data-doc-versions]', { width: 540, x: 0.5, y: 0.4, over: 0.9 });
    take.wait(1.3);
    await take.move('.doc-versions__item:has-text("Sent to Sam")', { over: 0.7 });
    take.wait(0.2);
    await take.click({ settle: 500, fade: 0.2 });
    say('Look back at any of them', take.clock);
    take.away(0.9);
    const still = take.clock + 1.2;
    take.wait(2.2);
    await take.move('[data-version-restore]', { over: 0.7 });
    say('Restore one with a click', take.clock - 0.4);
    take.wait(0.2);
    await take.click({ settle: 700, fade: 0.25 });
    await tap(take, '[data-version-close]', { over: 0.6 }, { settle: 400, fade: 0.2 });
    await close(take, 760, 0.9);
    take.wait(2.2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async folders(scheme) {
    await begin(scheme, ['sheets', 'cellMerging', 'forms', 'docSharing']);
    put('folder', 'cleanup', { name: 'Coast cleanup' });
    put('folder', 'home', { name: 'Home' });
    put('tag', 't-money', { name: 'Money', color: 'green' });
    put('tag', 't-lists', { name: 'Lists', color: 'orange' });
    const list = [[TITLE, 2], ['Donations', 60, 'cleanup', ['t-money']], ['Who does what', 300, 'cleanup', ['t-lists']], ['Household budget', 1500, 'home', ['t-money']], ['Litter log', 1600, 'cleanup'], ['Books to read', 3000, 'home', ['t-lists']]];
    list.forEach(([title, minutes, folder, tags = []], index) => putSheet(index ? `3lother${index}` : BUDGET, title, [budget()], { updatedAt: minutesAgo(minutes), ...(folder ? { folder } : {}), tags }));
    // Narrow enough to see a spreadsheet's name and its buttons together.
    const size = { width: 868, height: 496 };
    const page = await visit(ALICE, '/app/sheets', scheme, { size });
    await page.waitForSelector('.doc-list__item');
    await page.waitForTimeout(600);
    const { say, until } = captions();
    const take = new Take(page, 0, size);
    const row = `.doc-list__item[data-rkey="${BUDGET}"]`;
    await take.picture();
    say('Keep it with the rest', 0.1);
    take.wait(0.4);
    await take.move(`${row} [data-move]`, { over: 1, x: 0.5 });
    await take.click({ settle: 250 });
    take.wait(0.35);
    await tap(take, '.org-pop__item:has-text("Coast cleanup")', { over: 0.55 }, { settle: 400 });
    take.wait(0.6);
    say('Add colored tags', take.clock);
    await take.move(`${row} [data-tags]`, { over: 0.6, x: 0.5 });
    await take.click({ settle: 250 });
    await take.type('Coast', { each: 0.08, settle: 20 });
    take.wait(0.2);
    await take.press('Enter', { settle: 450, after: 0.4 });
    await tap(take, '.org-pop__item:has-text("Money")', { over: 0.5 }, { settle: 300 });
    take.wait(0.5);
    await take.press('Escape', { after: 0.2 });
    say('Then see just what you need', take.clock);
    take.away(1);
    await take.move('.tag-filter:has-text("Money")', { over: 1, x: 0.5 });
    take.wait(0.1);
    await take.click({ settle: 300, fade: 0.25 });
    const still = take.clock + 0.6;
    take.wait(2.4);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },
};
