// What happens in each video on /sheets. They follow one spreadsheet, the budget
// for the cleanup in the videos on /forms, and the lists that go with it.

import { CAROL, found, ICON, PICKER, TEAM, withOthers } from './app.mjs';
import { ALICE, begin, BUDGET, budget, CARET, db, donations, editor, EVERYONE, GRID, HEAD, HEAD_RIGHT, HELPERS, ITEMS, join, KINDS, litterLog, minutesAgo, MONEY, put, putSheet, steady, tab, TEAL, TITLE, TOTAL, visit, WIDTHS, withSam, xlsxFile } from './budget.mjs';
import { begin as beginForms, CLEANUP, HELPERS as PEOPLE, putForm, putResponse, Q } from './cleanup.mjs';
import { at, button, close, FILL, frame, go, INK, keys, menu, pick, SUM, sweep, tap } from './cells.mjs';
import { captions, Take } from './film.mjs';
import { finish } from './mates.mjs';
import { live } from './sheetteam.mjs';

const saved = (page) => page.waitForSelector('[data-doc-status]:has-text("Saved at")', { timeout: 20000 });
const PLAIN = {};
// The film as it was made, once everyone in it is done.
const film = (take, until, more) => ({ takes: [take], words: until(take.clock), length: take.clock, ...more });
// Sam goes to a cell and fills in what's there, and the ones after it.
const fills = (sam, ref, text, { over = 0.5, ...how } = {}) => sam.move(at(ref), { over }).click('same' in how ? { same: how.same } : {}).type(`${text}\n`, { each: 0.1, ...how });
const SHARE = '.doc-bar__share[data-action="share"], .doc-bar [data-action="share"]';

export const STORIES = {
  live,

  async tour(scheme) {
    await begin(scheme);
    const widths = { widths: WIDTHS, frozenRows: undefined };
    putSheet(BUDGET, '', [tab('Budget', [], widths)]);
    const blank = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(blank, 0);
    await take.picture();
    say('Start with a blank sheet', 0.1);
    take.wait(0.2);
    await tap(take, '[data-sheet-title]', { over: 0.6, most: 70 });
    await take.type(TITLE, { each: 0.045 });
    take.wait(0.3);
    await close(take, 760, 0.8);
    await go(take, 'A1', 0.45);
    for (const [index, text] of ['Gloves', 'Supplies', '40', '2.50'].entries()) {
      await take.type(text, { each: 0.045 });
      if (index < 3) await take.press('Tab', { settle: 60, fade: 0, after: 0.05 });
    }
    await take.press('Enter', { settle: 80, after: 0.35 });
    await blank.waitForTimeout(300);
    await blank.close();
    // The same sheet, a few rows later, with Sam in it.
    const { page, sam } = await withSam(scheme, [budget({ look: PLAIN, foot: { b: true }, total: 'later', ...widths })], { into: take, his: 'C6' });
    await page.click(at('E9'));
    await page.waitForTimeout(200);
    await take.picture(0.35);
    say('Formulas do the math', take.clock);
    take.wait(0.4);
    await take.type('=SU', { each: 0.09 });
    take.wait(0.25);
    await tap(take, SUM, { over: 0.4, most: 60 }, { settle: 120 });
    await sweep(take, 'E2', 'E8', 0.45);
    await take.press('Enter', { settle: 120, after: 0.7 });
    say('And keep up with everyone', take.clock);
    take.away(0.7);
    fills(sam.in(0), 'C2', '60');
    fills(sam.wait(0.2), 'C7', '45');
    await sweep(take, 'A1', 'E1', 0.4);
    await tap(take, button('bold'), { over: 0.45 }, { settle: 120 });
    await tap(take, FILL, { over: 0.4 }, { act: pick(page, '[data-sheet-fill]', TEAL), settle: 120, fade: 0.2 });
    await tap(take, INK, { over: 0.25 }, { act: pick(page, '[data-sheet-color]', '#ffffff'), settle: 120, fade: 0.2 });
    await finish(take, 0.6);
    const still = take.clock - 0.2;
    say('Add people, or share a link', take.clock);
    await tap(take, SHARE, { over: 0.6 }, { settle: 400, fade: 0.2 });
    await take.look('.share-dialog__card', { width: 760, over: 0.7 });
    take.wait(2);
    return film(take, until, { still, most: 17 });
  },

  async formulas(scheme) {
    await begin(scheme);
    const sheet = budget();
    for (const ref of ['E2', 'E9']) sheet.cells[ref].v = '';
    const { say, until } = captions();
    const { page, take, sam } = await withSam(scheme, [sheet], { his: 'A4' });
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
    say('Change a number, and the rest follow', take.clock);
    fills(sam.in(0.1), 'C2', '60', { each: 0.14 });
    await finish(take, 1.1);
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
    const { page, take, sam } = await withSam(scheme, [sheet], { his: 'G4' });
    await page.click(at('D2'));
    await page.waitForTimeout(150);
    const { say, until } = captions();
    await take.picture();
    say('Pick from 150 functions', 0.1);
    take.wait(0.3);
    await menu(take, 'Insert', 'Function', 0.5);
    await take.click({ settle: 350, fade: 0.2 });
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
    await take.press('Meta+d', { settle: 150, fade: 0.2, after: 0.2 });
    // Sam puts up the price of gloves.
    fills(sam.in(0), 'H5', '3.25');
    await finish(take, 0.7);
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
    const { page, take, sam } = await withSam(scheme, [budget({ costs: false })], { his: 'A8' });
    await page.click(at('E2'));
    await page.waitForTimeout(150);
    const { say, until } = captions();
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
    take.wait(0.5);
    // Maya sees formulas where Sam sees what they come to.
    fills(sam.in(0), 'A5', 'Posters\tSupplies\t20\t$0.75', { each: 0.06, same: null });
    await finish(take);
    await go(take, 'E5', 0.4);
    await take.press('Meta+d', { settle: 120, after: 0.35 });
    await take.press('Meta+`', { settle: 150, fade: 0.2, after: 1.5 });
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async tabs(scheme) {
    await begin(scheme);
    const more = [[], [['Donations so far'], '', '', '', ['', MONEY]], [['Still to find', TOTAL], ['', TOTAL], ['', TOTAL], ['', TOTAL], ['=E9-E11', { ...TOTAL, ...MONEY }]]];
    const { page, take, sam } = await withSam(scheme, [budget({ more }), donations()]);
    await sam.page.click('.sheet-tab:has-text("Donations")');
    const { say, until } = captions();
    await take.picture();
    say('Keep related sheets together', 0.1);
    take.wait(0.5);
    await tap(take, '.sheet-tab:has-text("Donations")', { over: 0.9, x: 0.4 }, { fade: 0.2 });
    // Sam is busy on this one.
    fills(sam.in(0), 'D6', '75');
    await finish(take, 0.4);
    await tap(take, '.sheet-tab:has-text("Budget")', { over: 0.6, x: 0.4 }, { fade: 0.2 });
    say('Use one in another’s formulas', take.clock);
    await close(take, 720, 0.8);
    await go(take, 'E11', 0.7);
    await take.type('=SUM(Donations!D2:D8)', { each: 0.05 });
    take.wait(0.3);
    await take.press('Enter', { settle: 120, after: 0 });
    const still = take.clock + 0.4;
    take.wait(0.5);
    sam.in(0).move(at('D7'), { over: 0.3 }).click().type('90', { each: 0.12 }).press('Enter');
    await finish(take, 0.8);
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
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
  },

  async sorting(scheme) {
    await begin(scheme);
    const { page, take, sam } = await withSam(scheme, [donations()], { title: 'Donations', his: 'D8' });
    const { say, until } = captions();
    await take.picture();
    say('See the biggest gifts first', 0.1);
    fills(sam.from(0.2), 'D8', '200', { each: 0.12, over: 0.3 });
    await finish(take, 0.2);
    await go(take, 'D3', 0.7);
    await menu(take, 'Data', 'Sort by this column, Z → A', 0.5);
    await take.click({ settle: 200, fade: 0.3 });
    await close(take, 700, 0.8);
    const still = take.clock + 1.2;
    take.wait(2);
    say('Or sort by name', take.clock);
    await go(take, 'A3', 0.6);
    take.away(0.6);
    await menu(take, 'Data', 'Sort by this column, A → Z');
    await take.click({ settle: 200, fade: 0.3 });
    await close(take, 700, 0.8);
    fills(sam.in(0.1), 'B4', 'Tea and cake', { each: 0.07 });
    await finish(take, 0.4);
    say('The headings stay on top', take.clock);
    await go(take, 'C3', 0.6);
    await take.click({ act: () => page.mouse.click(take.where().x, take.where().y, { button: 'right' }), settle: 200 });
    await tap(take, '.doc-menu__item:has-text("Sort A → Z")', { over: 0.6 }, { settle: 200, fade: 0.3 });
    take.wait(2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
  },

  async find(scheme) {
    await begin(scheme);
    const { page, take, sam } = await withSam(scheme, [tab('Helpers', [[['Who', HEAD], ['Shift', HEAD], ['Job', HEAD], ['Bringing', HEAD]], ...HELPERS], { widths: [170, 110, 120, 170], frozenRows: 1 })], { title: 'Who does what', his: 'D6' });
    const { say, until } = captions();
    await take.picture();
    say('Find anything with {⌘} {F}', 0.1);
    fills(sam.from(0.2), 'D6', 'The raffle', { each: 0.08, over: 0.3 });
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
    const { sam } = await join(page, scheme, take, 'F6');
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
    await take.press('Meta+d', { settle: 120, after: 0.2 });
    sam.in(0).move(at('F6'), { over: 0.3 }).click().type('Best day yet!', { each: 0.07 }).press('Enter');
    await finish(take, 0.4);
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
    const { page, take, sam } = await withSam(scheme, [sheet], { his: 'C4' });
    const { say, until } = captions();
    await take.picture();
    say('Turn numbers into money', 0.1);
    take.wait(0.3);
    await frame(take, 0, 50, 880, 0.9);
    await sweep(take, 'D2', 'E9', 0.6);
    await tap(take, button('fmtCurrency'), { over: 0.6 }, { settle: 150, fade: 0.25 });
    fills(sam.in(0), 'C4', '25');
    await finish(take, 0.4);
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
    const { page, take, sam } = await withSam(scheme, [budget({ title: TITLE, look: PLAIN, foot: PLAIN })], { his: 'C5' });
    const { say, until } = captions();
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
    fills(sam.in(0.1), 'C5', '18', { each: 0.2 });
    fills(sam.wait(0.3), 'C8', '40', { each: 0.2 });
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

  async charts(scheme) {
    await begin(scheme);
    const litter = tab('Litter', [
      [['Found', HEAD], ['Spring', HEAD_RIGHT], ['Autumn', HEAD_RIGHT]],
      ['Bottles', '140', '96'], ['Rope', '62', '71'], ['Wrappers', '118', '84'], ['Cans', '75', '58'],
    ], { widths: [104, 72, 78] });
    const { page, take, sam } = await withSam(scheme, [litter], { title: 'What we picked up', his: 'C4' });
    const { say, until } = captions();
    await take.picture();
    say('Turn numbers into a chart', 0.1);
    take.wait(0.4);
    await go(take, 'A2', 0.7);
    await menu(take, 'Insert', 'Chart', 0.5);
    await take.click({ settle: 800, fade: 0.25 });
    take.wait(0.7);
    say('Pick how it looks', take.clock);
    for (const [kind, stay] of [['Line', 0.8], ['Bar', 0.8], ['Column', 0.5]]) {
      await tap(take, `[data-chart-kinds] label:has-text("${kind}")`, { over: 0.5, x: 0.5, y: 0.5 }, { settle: 400, fade: 0.2 });
      take.wait(stay);
    }
    await tap(take, '[data-chart-close]', { over: 0.6 }, { settle: 400, fade: 0.2 });
    // Off the numbers, so both show.
    const chart = await take.box('.sheet-chart');
    const grip = { x: chart.x + chart.width * 0.5, y: chart.y + 14, width: 0, height: 0 };
    await take.drag(grip, { ...grip, x: grip.x + 320 - chart.x }, 0.6);
    say('It follows the numbers', take.clock);
    await frame(take, 0, 100, 880, 0.7);
    sam.in(0).move(at('B3'), { over: 0.4 }).click().type('150\n', { each: 0.12 }).wait(0.3).move(at('C5'), { over: 0.4 }).click().type('110\n', { each: 0.12 });
    await finish(take, 0.2);
    await page.waitForTimeout(300);
    await take.picture(0.2);
    take.wait(1.7);
    return film(take, until, { still: take.clock - 0.6 });
  },

  async rules(scheme) {
    await begin(scheme);
    const jobs = tab('To bring', [
      [['Item', HEAD], ['Who', HEAD], ['Where it is', HEAD]],
      ['Gloves', 'Ines'], ['Litter bags', 'Maya'], ['Litter pickers', 'Sam'], ['Buckets', 'Tom'], ['Van for the day', 'Sam'], ['Coffee', 'Priya'],
    ], { widths: [170, 110, 150] });
    const { page, take, sam } = await withSam(scheme, [jobs], { title: 'Cleanup list', his: 'C4' });
    const { say, until } = captions();
    const save = 'dialog[data-rules] button:has-text("Save")';
    await take.picture();
    say('Pick from a list you make', 0.1);
    take.wait(0.2);
    await sweep(take, 'C2', 'C7', 0.5);
    await menu(take, 'Data', 'Dropdown list', 0.5);
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('dialog[data-rules]', { width: 760, over: 0.6 });
    await take.move('[data-rules-items]', { over: 0.4, x: 0.3 });
    await take.click({ settle: 100 });
    await take.type('To buy\nOrdered\nReady', { each: 0.05 });
    await tap(take, save, { over: 0.4 }, { settle: 500, fade: 0.2 });
    await close(take, 700, 0.6);
    const chooses = (cell, words) => sam.move(`${at(cell)} [data-pick]`, { over: 0.45 }).click({ settle: 250 }).move(`.pick-menu >> text=${words}`, { over: 0.35 }).click().wait(0.1);
    sam.in(0);
    chooses('C4', 'Ready');
    await tap(take, `${at('C2')} [data-pick]`, { over: 0.5, x: 0.5, y: 0.5 }, { settle: 250, fade: 0.1 });
    await tap(take, '.pick-menu >> text=Ordered', { over: 0.4, x: 0.4 }, { settle: 200 });
    await finish(take, 0.2);
    say('Color cells by what’s in them', take.clock);
    take.away(0.5);
    await sweep(take, 'A2', 'C7', 0.5);
    await menu(take, 'Format', 'Conditional formatting', 0.5);
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('dialog[data-rules]', { width: 760, over: 0.6 });
    await take.move('[data-rules-on]', { over: 0.4 });
    await take.click({ act: () => page.selectOption('[data-rules-on]', 'C') });
    await take.move('[data-rules-op]', { over: 0.3 });
    await take.click({ act: () => page.selectOption('[data-rules-op]', 'is') });
    await tap(take, '[data-rules-a]', { over: 0.3, x: 0.3 }, { settle: 100 });
    await take.type('Ready', { each: 0.06 });
    await tap(take, 'dialog[data-rules] [aria-label="Green"]', { over: 0.35, x: 0.5, y: 0.5 }, { settle: 150 });
    await tap(take, save, { over: 0.4 }, { settle: 400, fade: 0.2 });
    await tap(take, 'dialog[data-rules] button:has-text("Close")', { over: 0.35 }, { settle: 300, fade: 0.2 });
    await close(take, 700, 0.6);
    say('It keeps up as you both work', take.clock);
    sam.in(0);
    chooses('C6', 'Ready');
    chooses('C3', 'Ready');
    await finish(take, 0.5);
    // The color of who changed a cell goes again.
    await page.waitForTimeout(1800);
    await take.picture(0.4);
    take.wait(1.5);
    return film(take, until, { still: take.clock - 0.6, most: 20 });
  },

  async icons(scheme) {
    await begin(scheme);
    const { page, take, sam } = await withSam(scheme, [budget()], { his: 'A7' });
    const { say, until } = captions();
    const find = async (cell, word) => {
      await go(take, cell, 0.5);
      await menu(take, 'Insert', 'Icon', 0.4);
      await take.click({ settle: 500, fade: 0.15 });
      await take.type(word, { each: 0.07 });
      // The first search fetches them all.
      await found(page);
      await page.waitForTimeout(300);
      await take.picture(0.12);
      take.wait(0.35);
      await tap(take, ICON, { over: 0.45, x: 0.5, y: 0.5 }, { settle: 700, fade: 0.15 });
    };
    await take.picture();
    say('Put an icon in any cell', 0.1);
    take.wait(0.3);
    await find('A2', 'mitten');
    sam.in(0.1).move(at('A7'), { over: 0.5 }).click().does(async (his) => { await his.locator(button('icon')).click(); await his.waitForSelector(PICKER); }).wait(0.3).does(async (his) => { await his.keyboard.type('mug'); await found(his); await his.waitForTimeout(300); })
      .move(ICON, { over: 0.4 }).does(async (his) => { await his.mouse.click(sam.spot.x, sam.spot.y); await his.waitForTimeout(700); })
      .wait(0.5).move(at('C11'), { over: 0.5 }).click();
    await find('A6', 'van');
    await finish(take, 0.2);
    say('Give it a color', take.clock);
    await menu(take, 'Insert', 'Icon', 0.4);
    await take.click({ settle: 500, fade: 0.15 });
    await tap(take, `${PICKER} input[type="color"]`, { over: 0.5, x: 0.5 }, { act: () => page.locator(`${PICKER} input[type="color"]`).evaluate((input) => { input.value = '#d9480f'; input.dispatchEvent(new Event('change', { bubbles: true })); }), settle: 400 });
    await take.press('Escape', { settle: 300 });
    await close(take, 640, 0.8);
    await take.move(at('B9'), { over: 0.5 });
    take.wait(1.7);
    return film(take, until, { still: take.clock - 0.6, most: 17 });
  },

  async merging(scheme) {
    await begin(scheme);
    const heads = [['Kind', HEAD], ['Item', HEAD], ['How many', HEAD_RIGHT], ['Price', HEAD_RIGHT], ['Cost', HEAD_RIGHT]];
    const rows = ITEMS.map(([item, kind, count, price], i) => [i && ITEMS[i - 1][1] === kind ? '' : [kind, { b: true }], item, `${count}`, [`${price}`, MONEY], [`=C${i + 3}*D${i + 3}`, MONEY]]);
    const { page, take, sam } = await withSam(scheme, [tab('Budget', [[['What the cleanup costs', { b: true, size: 14 }]], heads, ...rows, [['Total', TOTAL], ['', TOTAL], ['', TOTAL], ['', TOTAL], ['=SUM(E3:E9)', { ...TOTAL, ...MONEY }]]], { widths: [130, 160, 100, 100, 110], frozenRows: 2 })]);
    const { say, until } = captions();
    await take.picture();
    say('Merge cells for a title', 0.1);
    take.wait(0.4);
    await sweep(take, 'A1', 'E1', 0.6);
    await tap(take, button('toggleMerge'), { over: 0.7 }, { settle: 200, fade: 0.2 });
    await tap(take, button('alignCenter'), { over: 0.35 }, { settle: 200, fade: 0.2 });
    take.wait(0.6);
    say('Or one label for a few rows', take.clock);
    fills(sam.in(0.4), 'C9', '45', { each: 0.2 });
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
    const { page, take, sam } = await withSam(scheme, [log], { title: 'Litter log' });
    await sam.page.fill('[data-sheet-name-box]', 'D202');
    await sam.page.press('[data-sheet-name-box]', 'Enter');
    const { say, until } = captions();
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
    await take.type('A210', { each: 0.12 });
    take.wait(0.2);
    await take.press('Enter', { settle: 300, fade: 0.2, after: 0.15 });
    await frame(take, 0, 190, 780, 0.8);
    // Where Sam is working.
    sam.in(0.3).move(at('D202'), { over: 0.3 }).click().type('Bottles', { each: 0.1 }).press('Enter');
    await finish(take, 1.3);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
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
    take.wait(0.7);
    say('Save your own as a template', take.clock);
    take.away(0.7);
    await menu(take, 'File', 'Save as template');
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('.app-dialog .doc-dialog__card', { width: 1060, over: 0.6 });
    take.wait(1.4);
    await take.press('Escape', { settle: 300, fade: 0.2 });
    take.away(0.6);
    // Shared meanwhile, and Sam is in it too.
    await saved(home);
    const { sam } = await join(home, scheme, take);
    await home.locator('[data-sheet-grid]').evaluate((grid) => { grid.scrollTop = 215; });
    await home.waitForTimeout(300);
    say('Or finish it together', take.clock);
    await take.picture(0.3);
    fills(sam.in(0), 'A13', 'Posters\t20\t3', { each: 0.09 });
    await finish(take, 1.4);
    await home.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 20 };
  },

  async sharing(scheme) {
    await begin(scheme);
    const { page, take: owner, sam } = await withSam(scheme, [budget(), donations()], { his: 'C4' });
    const { say, until } = captions();
    await owner.picture();
    say('Share it with a link', 0.1);
    fills(sam.from(0.2), 'C4', '18', { each: 0.14, over: 0.3 });
    await finish(owner, 0.1);
    await tap(owner, SHARE, { over: 0.7 });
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

    const shared = await visit(CAROL, `/app/sheets/${ALICE}/${BUDGET}`, scheme, { people: { ...EVERYONE, ...TEAM } });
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
    return { takes: [owner, reader], words: until(reader.clock), length: reader.clock, still, most: 17 };
  },

  async files(scheme) {
    await begin(scheme);
    const { page, take, sam } = await withSam(scheme, [tab('Sheet1', [])], { title: '' });
    const { say, until } = captions();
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
    take.wait(0.6);
    say('Then work on it together', take.clock);
    fills(sam.in(0), 'C2', '60', { each: 0.14 });
    await finish(take, 0.8);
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
    return { takes: [take], words: until(take.clock), length: take.clock, still, files, most: 17 };
  },

  async history(scheme) {
    await begin(scheme);
    const workbook = (...tabs) => ({ tabs: structuredClone(tabs) });
    const version = (minutes, kind, content, name) => put('version', `3lversion${minutes}`, { sheet: BUDGET, createdAt: minutesAgo(minutes), kind, title: TITLE, content, ...(name ? { name } : {}) });
    version(3, 'auto', workbook(budget()));
    version(22, 'manual', workbook(budget()), 'Sent to Ines');
    version(23, 'auto', workbook(budget()));
    version(41, 'auto', workbook(budget({ items: ITEMS.slice(0, 6) })));
    version(1460, 'manual', workbook(budget({ items: ITEMS.slice(0, 4), look: { b: true }, foot: { b: true } })), 'First draft');
    version(1475, 'auto', workbook(budget({ items: ITEMS.slice(0, 2), look: { b: true }, foot: { b: true } })));
    const { page, take, sam } = await withSam(scheme, [budget()], { his: 'A5' });
    const { say, until } = captions();
    sam.from(0.3).move(at('A5'), { over: 0.3 }).drag(at('E8'), { over: 0.7 }).wait(0.3).press('Backspace', { fade: 0.1 });
    await take.picture();
    say('Deleted too much?', 0.1);
    await finish(take, 0.6);
    await tap(take, '.doc-bar__actions [data-action="versionHistory"]', { over: 0.9 }, { settle: 600, fade: 0.2 });
    say('Versions are saved as you work', take.clock);
    await take.look('[data-doc-versions]', { width: 540, x: 0.5, y: 0.4, over: 0.9 });
    take.wait(1.3);
    await take.move('.doc-versions__item:has-text("Sent to Ines")', { over: 0.7 });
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
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
  },

  async folders(scheme) {
    await begin(scheme, ['sheets', 'forms', 'docSharing']);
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
// Sam works in these too, on the real live server.
withOthers(STORIES, ['tour', 'formulas', 'functions', 'filling', 'tabs', 'sorting', 'find', 'answers', 'numbers', 'style', 'charts', 'rules', 'icons', 'merging', 'big', 'templates', 'sharing', 'files', 'history']);
