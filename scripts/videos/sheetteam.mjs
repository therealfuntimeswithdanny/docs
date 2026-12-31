// The live editing video on /sheets: Maya, Sam and Ines fill in the budget for
// the cleanup together, each in their own window.

import { ALICE, begin, BUDGET, budget, editor, EVERYONE, GRID, HEAD, HEAD_RIGHT, ITEMS, MONEY, putSheet, steady, tab, TITLE, visit } from './budget.mjs';
import { alike, at, button, go, menu, sweep, tap } from './cells.mjs';
import { addThem, crowd, everyone, filmed, theyCome, window } from './crew.mjs';
import { captions, meet, together } from './film.mjs';

const BIG = { width: 820, height: 640 };
const SMALL = { width: 660, height: 462 };
const ALONE = { x: 800, y: 60, width: 990 };
const LEFT = { x: 518, y: 74, width: 950 };
const SIDE = [{ x: 1290, y: 46, width: 540 }, { x: 1290, y: 454, width: 540 }];
// Whose cell it is stays written beside it: when it goes again would depend on
// how long pictures take.
const STYLE = '.sheet-grid td.is-flash { animation: none !important; }';

const people = crowd(EVERYONE);
const sheet = (name) => `.sheet-tab:has-text("${name}")`;

export async function live(scheme) {
  const features = ['sheets', 'templates', 'forms', 'docSharing'];
  await begin(scheme, features);
  return filmed(features, async (folder) => {
    // Only the first two have their numbers.
    const items = ITEMS.map(([item, kind, count, price], i) => (i < 2 ? [item, kind, count, price] : [item, kind, '', '']));
    putSheet(BUDGET, TITLE, [budget({ items, costs: false, total: 'later' }), tab('By kind', [
      [['Kind', HEAD], ['Cost', HEAD_RIGHT]],
      ...['Supplies', 'Tools', 'Transport', 'Food'].map((kind, i) => [kind, [`=SUMIF(Budget!B2:B8,A${i + 2},Budget!E2:E8)`, MONEY]]),
    ], { widths: [96, 84], id: 'kinds' })]);
    const page = await editor(scheme, BUDGET, { size: BIG, people });
    const maya = window(folder, page, ALICE, 0, BIG, ALONE);
    const { say, until } = captions();
    await maya.picture();
    const ready = async (one) => { await one.waitForSelector(GRID, { timeout: 20000 }); await steady(one); await one.waitForTimeout(700); };

    say('Bring in your team', 0.1);
    const address = await addThem(maya, { ready });

    say('Everyone opens the same budget', maya.clock);
    const all = await theyCome(maya, { folder, open: async (did) => { const theirs = await visit(did, address, scheme, { size: SMALL, sharp: 2, people }); await ready(theirs); return theirs; }, size: SMALL, left: LEFT, side: SIDE, style: STYLE });
    const [, sam, ines] = all;
    const others = [sam, ines];
    const pause = (seconds) => all.forEach((take) => take.wait(seconds));
    const same = everyone(all, alike);
    // Near enough to read, with the names of the columns.
    const near = async (take, over = 0.6) => { const box = await take.box(at('A1')); await take.look({ x: 0, y: box.y - 26, width: 640, height: (640 * SMALL.height) / SMALL.width }, { width: 640, over }); };
    pause(1.2);

    // Each fills in a part of it.
    say('Fill it in together', maya.clock);
    for (const take of others) await near(take);
    await go(sam, 'C4', 0.6);
    await go(ines, 'C7', 0.7);
    await go(maya, 'E2', 0.7);
    await meet(all);
    await together(all, [
      [maya, '=C2*D2\n'],
      [sam, '15\n10\n1\n', 0.1],
      [ines, '30\n30\n', 0.4],
    ], same, { each: 0.15 });
    await go(sam, 'D4', 0.5);
    await go(ines, 'D7', 0.6);
    await meet(all);
    await together(all, [[sam, '9\n4.5\n85\n'], [ines, '1.2\n3.5\n', 0.3]], same, { each: 0.13 });
    await sweep(maya, 'E2', 'E8', 0.5);
    await maya.press('Meta+d', { settle: 300, fade: 0.2, after: 0.3 });
    await same();
    await meet(all, 0.2);

    say('The total keeps up with everyone', maya.clock);
    await go(maya, 'E9', 0.45);
    await together(all, [[maya, '=SUM(E2:E8)\n']], same, { each: 0.09 });
    pause(0.4);
    await go(sam, 'C2', 0.6);
    await go(ines, 'C8', 0.6);
    await meet(all);
    await together(all, [[sam, '60\n'], [ines, '45\n', 0.5]], same, { each: 0.16 });
    await meet(all, 0.15);
    pause(1);
    const poster = maya.clock - 0.3;

    // Ines adds a row while Sam works in one below it.
    say('Everyone keeps their place', maya.clock);
    await go(sam, 'C8', 0.5);
    await ines.move(at('A8'), { over: 0.6, x: 0.4 });
    await ines.click({ act: () => ines.page.mouse.click(ines.where().x, ines.where().y, { button: 'right' }), settle: 250 });
    await tap(ines, '.doc-menu--context .doc-menu__item:has-text("Insert row above")', { over: 0.5 }, { settle: 500, fade: 0.2 });
    await same();
    await go(ines, 'A8', 0.35);
    await meet(all, 0.2);
    pause(0.4);
    await together(all, [[ines, 'First aid kit\tSupplies\t2\t18\t=C8*D8\n'], [sam, '50\n', 1.2]], same, { each: 0.09 });
    await sweep(ines, 'D8', 'E8', 0.35);
    await tap(ines, button('fmtCurrency'), { over: 0.5, x: 0.5 }, { settle: 300, fade: 0.15 });
    await same();
    await meet(all, 0.15);
    pause(0.9);

    // Maya on another sheet, while the numbers still change.
    say('Work on different sheets', maya.clock);
    await tap(maya, sheet('By kind'), { over: 0.7, x: 0.4 }, { settle: 400, fade: 0.2 });
    await go(maya, 'A2', 0.5);
    say('Turn numbers into a chart', maya.clock);
    await menu(maya, 'Insert', 'Chart', 0.5);
    await maya.click({ settle: 700, fade: 0.25 });
    maya.wait(0.6);
    await tap(maya, '[data-chart-close]', { over: 0.6 }, { settle: 400, fade: 0.2 });
    const chart = await maya.box('.sheet-chart');
    const grip = { x: chart.x + chart.width * 0.5, y: chart.y + 14, width: 0, height: 0 };
    await maya.drag(grip, { ...grip, x: grip.x + 244 - chart.x }, 0.5);
    await go(sam, 'D6', 0.5);
    await go(ines, 'D4', 0.5);
    await meet(all);
    say('It changes as they type', maya.clock);
    await together(all, [[sam, '160\n'], [ines, '14\n', 0.9]], same, { each: 0.16 });
    await page.waitForTimeout(400);
    await meet(all, 0.3);
    pause(1.2);

    // Only Maya can change the totals from here on.
    say('Lock what shouldn’t change', maya.clock);
    await tap(maya, sheet('Budget'), { over: 0.6, x: 0.4 }, { settle: 400, fade: 0.2 });
    await sweep(maya, 'E2', 'E10', 0.5);
    await maya.move(at('E6'), { over: 0.3 });
    await maya.click({ act: () => page.mouse.click(maya.where().x, maya.where().y, { button: 'right' }), settle: 250 });
    await tap(maya, '.doc-menu--context .doc-menu__item:has-text("Protect these cells")', { over: 0.5 }, { settle: 700, fade: 0.2 });
    sam.away(0.5);
    await go(sam, 'E10', 0.6);
    await meet(all, 0.2);
    await sam.page.keyboard.type('5');
    await sam.page.waitForTimeout(400);
    await meet(all, 0.2);
    pause(1.4);

    say('One budget, always up to date', maya.clock);
    await near(sam);
    await sam.page.keyboard.press('Escape');
    await go(sam, 'A9', 0.5);
    pause(2);
    await meet(all);
    const end = maya.clock;
    return { takes: [all], words: until(end), length: end, still: poster, least: 30, most: 50, folder };
  });
}
