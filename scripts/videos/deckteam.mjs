// The live editing video on /decks: Maya, Sam and Ines make a talk together, each
// in their own window, and then Maya presents it to the other two.

import { addThem, everyone, filmed, theyCome, window } from './crew.mjs';
import { along, captions, meet, play, together } from './film.mjs';
import { ALICE, at, begin, card, drawn, editor, HAUL, PIECES, putDeck, quiet, same as alike, STEPS, TALK, talk, TITLE, tool } from './talk.mjs';
import { photo } from './team.mjs';

// All the shape of a slide, so a slide show fills them.
const BIG = { width: 900, height: 506 };
const SMALL = { width: 800, height: 450 };
const ALONE = { x: 800, y: 84, width: 1260 };
const LEFT = { x: 518, y: 166, width: 950 };
const SIDE = [{ x: 1290, y: 108, width: 540 }, { x: 1290, y: 454, width: 540 }];
// The side windows look at the slide itself, near enough to read.
const SLIDE = { x: 176, y: 102, width: 618, height: 348 };
const STYLE = `.deck-show:not(.is-following) .deck-show__bar { opacity: 0 !important; } .deck-show { cursor: none; }`;

let kept;
export async function live(scheme) {
  await begin(scheme);
  const picture = await (kept ??= photo());
  return filmed(['decks', 'templates'], async (folder) => {
    const [found, ...haul] = PIECES.found.items;
    const [sand, coast, car, steps, cove, ...arrows] = PIECES.map.items;
    putDeck(TALK, TITLE, talk([
      { ...PIECES.title, text: { title: TITLE, subtitle: 'Saturday' } },
      { ...PIECES.found, items: [found, haul[0], haul[1], { ...HAUL[2], text: { ...HAUL[2].text, paras: [{ runs: [{ t: 'Fewer bottles' }] }] } }] },
      { layout: 'content', text: { title: '' }, transition: { type: 'push', dir: 'left', ms: 700 } },
      { ...PIECES.map, items: [sand, coast, car, { ...steps, x: 860, y: 880 }, { ...cove, x: 1370, y: 250 }, ...arrows] },
      { layout: 'content', text: { title: 'How the day' }, transition: { type: 'push', dir: 'left', ms: 700 } },
    ], scheme === 'dark' ? 'daylight-dark' : 'daylight'));
    const page = await editor(scheme, `/app/decks/${TALK}`, { size: BIG });
    const maya = window(folder, page, ALICE, 0, BIG, ALONE);
    const { say, until } = captions();
    await maya.picture();

    // Maya adds the other two.
    say('Bring in your team', 0.1);
    const address = await addThem(maya, { ready: async () => { await drawn(page); await quiet(page); } });

    say('Everyone opens the same slides', maya.clock);
    const all = await theyCome(maya, { folder, open: (did) => editor(scheme, address, { did, size: SMALL, sharp: 2 }), size: SMALL, left: LEFT, side: SIDE, style: STYLE });
    const [, sam, ines] = all;
    const others = [sam, ines];
    const pause = (seconds) => all.forEach((take) => take.wait(seconds));
    const same = everyone(all, alike);
    const spot = async (take, x, y) => ({ ...await at(take.page, x, y), width: 0, height: 0 });
    const goTo = async (take, n, over = 0.5) => {
      // The small windows don't have room for every slide in the list.
      await take.page.locator(card(n)).scrollIntoViewIfNeeded();
      await take.move(card(n), { over, x: 0.5, y: 0.5 });
      await take.click({ settle: 350, fade: 0.15 });
    };
    // The caret at the end of what's written there.
    const write = async (take, x, y, over = 0.6) => {
      await take.move(await spot(take, x, y), { over });
      await take.click({ act: async () => { const { x: left, y: top } = take.where(); await take.page.mouse.click(left, top, { clickCount: 2 }); }, settle: 200 });
      // With no box open, this would move the slide instead.
      await take.page.locator('.is-editing [contenteditable="true"], [contenteditable="true"].is-editing').first().waitFor({ timeout: 3000 }).catch(() => { throw new Error(`No text box opened at ${x}, ${y}`); });
      await take.page.keyboard.press('Meta+ArrowDown');
      await take.page.waitForTimeout(120);
    };
    // Something moved over the slide, for `together`: the others go on meanwhile.
    const lift = async (take, from, to, { after = 0, reach = 0.5, over = 1 } = {}) => {
      const [a, b] = [await at(take.page, ...from), await at(take.page, ...to)];
      const began = take.clock + after;
      const way = along([a, b]);
      take.show();
      take.cursor.push({ at: began, ...take.where() }, { at: began + reach, ...a });
      for (let i = 1; i <= 30; i += 1) take.cursor.push({ at: began + reach + 0.1 + (over * i) / 30, ...way(i / 30) });
      take.clicks.push(began + reach + 0.05);
      let down, up;
      return { at: after + reach + 0.1, until: after + reach + 0.1 + over, act: async (seconds) => {
        if (!down) { down = true; await take.page.mouse.move(a.x, a.y); await take.page.mouse.down(); }
        const n = Math.min(1, seconds / over);
        const { x, y } = way(n);
        await take.page.mouse.move(x, y);
        if (n > 0.999 && !up) { up = true; await take.page.mouse.up(); }
      } };
    };

    pause(1.5);

    // Each on a slide of their own.
    say('Each work on a slide', maya.clock);
    await write(maya, 1240, 710, 0.7);
    await goTo(sam, 2);
    await sam.look(SLIDE, { width: SLIDE.width, over: 0.6 });
    await write(sam, 1545, 790, 0.5);
    await goTo(ines, 3);
    await ines.look(SLIDE, { width: SLIDE.width, over: 0.6 });
    await write(ines, 900, 165, 0.5);
    await meet(all);
    await together(all, [
      [maya, ', from the north steps to the southern cove'],
      [sam, ' since the refill tap opened', 0.1],
      [ines, 'What a morning looks like', 0.2],
    ], same, { each: 0.075 });
    await ines.page.keyboard.press('Escape');
    await ines.page.waitForTimeout(100);
    const body = { ...await spot(ines, 960, 620) };
    await together(all, [[ines, await ines.bring(body, picture, { over: 0.9, x: 0, y: 0 })]], async () => {});
    const seen = (take, n) => take.page.waitForFunction((index) => document.querySelectorAll('.deck-film__card')[index].querySelector('img')?.naturalWidth > 1, n - 1, { timeout: 15000 });
    await Promise.all(all.map((take) => seen(take, 3)));
    await page.waitForTimeout(700);
    await meet(all, 0.3);
    pause(0.5);
    await goTo(maya, 3, 0.6);
    await meet(all);
    pause(1);
    const poster = maya.clock - 0.3;

    // All three on one.
    say('Or on the same one', maya.clock);
    for (const take of others) take.away(0.5);
    await Promise.all(all.map((take) => goTo(take, 4, 0.6)));
    for (const take of others) await take.look(SLIDE, { width: SLIDE.width, over: 0.5 });
    await write(ines, 900, 165, 0.5);
    await meet(all);
    await together(all, [
      [maya, await lift(maya, [1025, 945], [1025, 365], { over: 1.1 })],
      [sam, await lift(sam, [1535, 315], [1535, 765], { after: 0.5, over: 1.1 })],
      [ines, ' on Saturday', 0.4],
    ], same, { each: 0.085, tick: 1 / 24 });
    await page.waitForTimeout(200);
    await meet(all);
    pause(0.9);

    // Sam makes a diagram, and Maya changes the look of all of it.
    say('Turn a list into a diagram', maya.clock);
    sam.away(0.5);
    ines.away(0.5);
    await Promise.all(all.map((take) => goTo(take, 5, 0.55)));
    await ines.look(SLIDE, { width: SLIDE.width, over: 0.5 });
    await sam.move(tool('diagram'), { over: 0.5 });
    await sam.click({ settle: 400, fade: 0.15 });
    await sam.move('.deck-cards button:has-text("Steps in a row")', { over: 0.45 });
    await sam.click({ settle: 600, fade: 0.2 });
    await sam.move('.deck-text--outline', { over: 0.45 });
    await sam.click({ settle: 100 });
    await sam.page.keyboard.press('Meta+A');
    await write(ines, 700, 165, 0.6);
    await sam.look('.deck-text--outline', { width: 620, x: 0, y: 0.7, over: 0.6 });
    await meet(all);
    await together(all, [
      [sam, STEPS.join('\n')],
      [ines, ' runs', 0.6],
    ], same, { each: 0.05 });
    pause(0.6);

    say('Change the look for everyone', maya.clock);
    sam.away(0.5);
    await maya.move(await spot(maya, 1000, 1050), { over: 0.3 });
    await maya.click({ settle: 150 });
    await maya.move(tool('panel:design'), { over: 0.5 });
    await maya.click({ settle: 700, fade: 0.2 });
    await maya.move('.deck-theme:has-text("Harbor")', { over: 0.55, x: 0.5, y: 0.45 });
    await sam.page.keyboard.press('Escape');
    await sam.page.locator('[aria-label="Close panel"]:visible').first().click().catch(() => {});
    await meet(all, 0.2);
    await maya.click({ settle: 1100, fade: 0.35 });
    await same();
    await meet(all, 0.35);
    pause(1.1);

    // Maya presents it, and they go along.
    say('Then present it together', maya.clock);
    await goTo(maya, 2, 0.6);
    await maya.move('.deck-present__main', { over: 0.55 });
    await maya.click({ settle: 800, fade: 0.25 });
    maya.hide();
    for (const take of others) await take.page.locator('.deck-follow button', { hasText: 'Follow' }).waitFor();
    ines.away(0.5);
    await meet(all, 0.2);
    pause(0.2);
    for (const [index, take] of others.entries()) {
      take.wait(index * 0.2);
      await take.move('.deck-follow .button--primary', { over: 0.6 });
      await take.click({ settle: 700, fade: 0.25 });
      take.hide();
    }
    await meet(all);
    pause(0.6);
    const place = (take) => take.page.locator('.deck-show__count').textContent();
    const there = async () => { for (let i = 0; i < 300 && new Set(await Promise.all(all.map(place))).size > 1; i += 1) await page.waitForTimeout(25); };
    const next = (seconds) => play(all, seconds, { act: () => page.keyboard.press('ArrowRight'), same: there });
    await next(0.9);
    pause(0.7);
    await next(1);
    pause(0.3);
    await page.keyboard.press('l');
    const box = await page.locator('.deck-show .deck-stage').boundingBox();
    const way = along([[380, 390], [860, 330], [1150, 365], [1330, 430], [1430, 600], [1535, 720], [1640, 720], [1690, 770], [1600, 850], [1480, 830]].map(([x, y]) => ({ x: box.x + (x * box.width) / 1920, y: box.y + (y * box.height) / 1080 })));
    await play(all, 2.4, { during: async (n) => { const { x, y } = way(n); await page.mouse.move(x, y); } });
    await page.keyboard.press('l');
    say('One talk, made by the whole team', maya.clock);
    await next(0.9);
    pause(2.2);
    await meet(all);
    const end = maya.clock;
    return { takes: [all], words: until(end), length: end, still: poster, least: 30, most: 50, folder };
  });
}
