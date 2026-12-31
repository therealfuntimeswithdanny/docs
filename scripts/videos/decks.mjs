// What happens in each video on /decks. They're all about one talk (talk.mjs),
// which Sam works on too while Maya shows how it's done.

import { readFile } from 'node:fs/promises';
import { withLive } from './app.mjs';
import { live as team } from './deckteam.mjs';
import { along, captions, meet, PHONE, play, Take } from './film.mjs';
import { finish, Mate, share, together } from './mates.mjs';
import {
  ALICE, at, begin, BOB, card, CAROL, db, drawn, editor, HAUL, key, KINDS, label, minutesAgo, on, PIECES, putDeck, quiet, same, STEPS, TALK, talk, TEAM, TITLE, tool, visit, withSam,
} from './talk.mjs';

const tap = async (take, target, move = {}, click = {}) => { await take.move(target, move); await take.click(click); };
const menu = async (take, name, item_, over = 0.5) => {
  await tap(take, `.doc-menubar button:text-is("${name}")`, { over }, { settle: 200 });
  await take.move(`.doc-menu [role^=menuitem]:has-text("${item_}")`, { over });
  take.wait(0.1);
};
// The show's own buttons go away after a while: here they never come.
const SHOW = '.deck-show:not(.is-following) .deck-show__bar { opacity: 0 !important; } .deck-show { cursor: none; }';
const presenting = (page) => page.addStyleTag({ content: SHOW });
// A menu of the browser's own can't be photographed, so its choice is made for it.
const choose = (take, selector, value) => () => take.page.locator(selector).first().selectOption(value);
const EFFECT = '.deck-panel select';
const ADD = '.deck-select--add';
const SHARE = '.doc-bar [data-action="share"]';
const live = (work) => withLive(work, ['decks', 'templates']);
// The slide with the panel beside it, without the small pictures of the others.
const slideAndPanel = (take, options) => take.look({ x: 222, y: 118, width: 898, height: 513 }, { width: 898, ...options });
const spots = (page, list) => Promise.all(list.map(([x, y]) => at(page, x, y)));
const text = (words, style, more = {}) => ({ paras: [words].flat().map((t) => ({ runs: [{ t }] })), style, valign: 'middle', inset: 30, ...more });
const film = (take, words, more) => ({ takes: [take], words: words(take.clock), length: take.clock, ...more });
// The places with what's there, and the same places on a map: what Morph is for.
const PLACES = {
  layout: 'heading', text: { title: 'Where to meet' }, transition: { type: 'push', dir: 'left', ms: 700 },
  items: [
    label('car', 120, 330, 'Car park', 'a1', 420), label('steps', 120, 520, 'North steps', 'a2', 420), label('cove', 120, 710, 'The cove', 'a3', 420),
    ...[['Free until noon', 330], ['We start here at six', 520], ['Coffee and the scales', 710]].map(([words, y], i) => ({ ...label(`fact${i}`, 580, y, '', 'bg2', 900), text: text(words, { size: 40, color: 'text' }) })),
  ],
};
// Lets people with the link see it, as the Share window does, or comment too.
const withLink = async (page, role) => {
  await page.click(SHARE);
  await page.selectOption('[data-share-access]', 'link');
  await page.click('[data-share-confirm-button]');
  await page.locator('[data-share-role]').waitFor();
  if (role) await page.selectOption('[data-share-role]', role);
  await page.waitForTimeout(700);
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()));
};
// Points with the laser: along these places on the slide shown in `box`.
const laser = (take, box, list) => {
  const way = along(list.map(([x, y]) => ({ x: box.x + (x * box.width) / 1920, y: box.y + (y * box.height) / 1080 })));
  return async (n, time) => { const to = way(n); take.cursor.push({ at: time, ...to }); await take.page.mouse.move(to.x, to.y); };
};
// The talk as a PowerPoint file, made by the app itself.
let kept;
const powerPoint = async (scheme) => {
  putDeck('3lforexport1', TITLE, talk());
  const page = await editor(scheme, '/app/decks/3lforexport1');
  await page.click('.doc-menubar button:text-is("File")');
  await page.click('.doc-menu [role^=menuitem]:has-text("Download")');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] button.button--primary')]);
  const bytes = await readFile(await file.path());
  await page.close();
  db.space.delete(key(ALICE, KINDS.deck, '3lforexport1'));
  return bytes;
};

export const STORIES = {
  live: team,

  // Every slide in another look.
  async themes(scheme) {
    await begin(scheme);
    const contents = talk([{ ...PIECES.title, text: { title: TITLE, subtitle: 'Saturday' } }, 'found', 'day', 'who'], scheme === 'dark' ? 'daylight-dark' : 'daylight');
    return live(async () => {
      const { page, take, sam } = await withSam(scheme, contents);
      const { say, until } = captions();
      const theme = (name) => `.deck-theme:has-text("${name}")`;
      await take.picture();
      say('Pick one of ten themes', 0.1);
      sam.from(0.3).move(on(420, 640), { over: 0.6 }).click({ twice: true }).press('Meta+ArrowDown').type(', from the north steps to the southern cove', { each: 0.075 });
      take.wait(0.5);
      await tap(take, tool('panel:design'), { over: 0.7 }, { settle: 700, fade: 0.2 });
      await slideAndPanel(take, { over: 0.9 });
      for (const [name, after] of [['Ember', 0.7], ['Fern', 0.6], ['Harbor', 0.8]]) {
        await tap(take, theme(name), { over: 0.5, x: 0.5, y: 0.45 }, { settle: 900, fade: 0.3 });
        take.wait(after);
      }
      say('Light or dark', take.clock);
      const other = scheme === 'dark' ? 'Light' : 'Dark';
      await tap(take, `.deck-panel .deck-segments [aria-label="${other}"]`, { over: 0.55 }, { settle: 700, fade: 0.35 });
      take.wait(0.75);
      const still = take.clock - 0.2;
      say('Every slide changes with it', take.clock);
      take.away(0.9);
      await tap(take, card(2), { over: 0.6 }, { settle: 500, fade: 0.2 });
      take.wait(0.7);
      await tap(take, card(4), { over: 0.45 }, { settle: 500, fade: 0.2 });
      await finish(take, 1.3);
      return film(take, until, { still });
    });
  },

  // A chart from typed numbers, and a diagram from a list.
  async charts(scheme) {
    await begin(scheme);
    const contents = talk([{ layout: 'content', text: { title: 'What we picked up' } }, { layout: 'content', text: { title: 'How the day' } }]);
    return live(async () => {
      const { page, take, sam } = await withSam(scheme, contents);
      const { say, until } = captions();
      await take.picture();
      say('Turn numbers into a chart', 0.1);
      sam.from(0.15).move(on(800, 180), { over: 0.5 }).click({ twice: true }).press('Meta+ArrowDown').type(' last year', { each: 0.07 });
      take.wait(0.9);
      await tap(take, tool('chart'), { over: 0.7 }, { settle: 400 });
      take.wait(0.2);
      await tap(take, '.deck-cards button', { over: 0.45 }, { settle: 700, fade: 0.2 });
      take.wait(0.2);
      await tap(take, '.deck-panel button:has-text("Edit data")', { over: 0.55 }, { settle: 400, fade: 0.2 });
      await take.look('dialog[open] .deck-hint', { width: 800, y: 8.5, over: 0.6 });
      await tap(take, 'dialog[open] [data-cell="0:1"]', { over: 0.5, x: 0.3 }, { settle: 150 });
      await take.catchUp();
      await page.evaluate(() => navigator.clipboard.writeText('Spring\tAutumn\n140\t96\n62\t71\n118\t84\n75\t58'));
      await take.press('Meta+V', { after: 0.35 });
      for (const [row, name] of ['Bottles', 'Rope', 'Wrappers', 'Cans'].entries()) {
        await page.locator(`dialog[open] [data-cell="${row + 1}:0"]`).fill(name);
        take.wait(0.1);
        await take.picture(0.05);
      }
      take.wait(0.3);
      take.away(0.7);
      await tap(take, 'dialog[open] button:has-text("Save")', { over: 0.45 }, { settle: 600, fade: 0.25 });
      await tap(take, '.deck-panel label:has-text("Show values")', { over: 0.55, x: 0.1, y: 0.5 }, { settle: 300 });
      take.wait(0.7);
      const still = take.clock - 0.45;
      say('Or a list into a diagram', take.clock);
      sam.in(0).move(card(2), { over: 0.5 }).click();
      await tap(take, card(2), { over: 0.6 }, { settle: 400, fade: 0.2 });
      await tap(take, tool('diagram'), { over: 0.55 }, { settle: 400 });
      take.wait(0.15);
      sam.in(0.2).move(on(600, 180), { over: 0.5 }).click({ twice: true }).press('Meta+ArrowDown').type(' runs', { each: 0.09 });
      await tap(take, '.deck-cards button:has-text("Steps in a row")', { over: 0.45 }, { settle: 600, fade: 0.2 });
      await tap(take, '.deck-text--outline', { over: 0.5 }, { settle: 100 });
      await page.keyboard.press('Meta+A');
      for (const [n, line] of STEPS.entries()) {
        for (const part of line.match(/.{1,4}/g)) { take.hide(); await page.keyboard.type(part); take.wait(0.075); await take.catchUp(); await take.picture(0); }
        if (n < STEPS.length - 1) await page.keyboard.press('Enter');
      }
      await page.waitForTimeout(200);
      await take.picture(0.1);
      await finish(take, 1.6);
      return film(take, until, { still, most: 20 });
    });
  },

  // Choosing how a slide arrives, then Morph, full screen.
  async transitions(scheme) {
    await begin(scheme);
    return live(async () => {
      const { page, take, sam } = await withSam(scheme, talk(['title', 'found', PLACES, { ...PIECES.map, transition: undefined }]), { slide: 2 });
      const { say, until } = captions();
      await presenting(page);
      await page.click(tool('panel:animate'));
      await page.waitForTimeout(400);
      await take.picture();
      say('Fifteen ways to change slides', 0.1);
      await slideAndPanel(take, { over: 1 });
      sam.from(0.2).move(on(1000, 180), { over: 0.6 }).click({ twice: true }).press('Meta+ArrowDown').type(' in May', { each: 0.08 });
      take.wait(0.3);
      const effect = async (type, seconds) => {
        await take.move(EFFECT, { over: 0.45, x: 0.6 });
        take.wait(0.1);
        take.clicks.push(take.clock);
        await take.play(seconds, { act: choose(take, EFFECT, type) });
      };
      take.wait(1);
      for (const type of ['cube', 'blinds', 'zoom']) {
        await effect(type, 0.95);
        take.wait(0.3);
      }
      take.away(0.6);
      await tap(take, card(4), { over: 0.5 });
      say('Morph moves things into place', take.clock);
      await slideAndPanel(take, { over: 0.7 });
      await effect('morph', 1.25);
      take.wait(0.4);
      take.away(0.6);
      await tap(take, card(3), { over: 0.5 });
      await tap(take, '.deck-present__main', { over: 0.5 }, { settle: 500, fade: 0.25 });
      take.hide();
      take.wait(0.8);
      await take.play(1.5, { act: () => page.keyboard.press('ArrowRight') });
      take.wait(1.4);
      return film(take, until, { still: take.clock - 0.6, most: 20 });
    });
  },

  // Maya and Sam each make something come in, then she plays it.
  async animations(scheme) {
    await begin(scheme);
    return live(async () => {
      const { page, take, sam } = await withSam(scheme, talk(['title', { ...PIECES.found, items: PIECES.found.items.filter(({ id }) => id !== 'bigsub') }, 'map']), { slide: 2 });
      const { say, until } = captions();
      await presenting(page);
      await page.click(tool('panel:animate'));
      await sam.page.click(tool('panel:animate'));
      await page.waitForTimeout(400);
      await take.picture();
      say('Bring things in one at a time', 0.1);
      await slideAndPanel(take, { over: 1 });
      const add = async (spot, effect, seconds) => {
        await tap(take, { ...await at(page, ...spot), width: 0, height: 0 }, { over: 0.55 }, { settle: 300 });
        await take.move(ADD, { over: 0.5, x: 0.5 });
        take.wait(0.1);
        take.clicks.push(take.clock);
        await take.play(seconds, { act: choose(take, ADD, effect) });
      };
      take.wait(0.2);
      sam.from(1.4).move(on(1540, 800), { over: 0.7 }).click().does((his) => his.locator(ADD).selectOption('in:fly'));
      await add([660, 640], 'in:wipe', 0.7);
      take.wait(0.2);
      await add([1500, 450], 'in:zoom', 0.7);
      await finish(take, 0.5);
      say('On a click, or by themselves', take.clock);
      take.away(0.6);
      await tap(take, '.deck-present__main', { over: 0.6 }, { settle: 500, fade: 0.25 });
      take.hide();
      take.wait(0.6);
      let still;
      for (let n = 0; n < 3; n += 1) {
        await take.play(0.7, { act: () => page.keyboard.press('ArrowRight') });
        still = take.clock;
        take.wait(0.45);
      }
      take.wait(1);
      return film(take, until, { still });
    });
  },

  // Pen, highlighter, and connectors that stay attached.
  async drawing(scheme) {
    await begin(scheme);
    const [, , car, steps, cove, one, two] = PIECES.map.items;
    return live(async () => {
      const { page, take, sam } = await withSam(scheme, talk(['title', { ...PIECES.map, items: [car, { ...steps, x: 860, y: 860 }, { ...cove, x: 1370, y: 300 }, one, two] }]), { slide: 2 });
      const { say, until } = captions();
      await take.picture();
      say('Draw on any slide', 0.1);
      sam.from(0.3).move(on(1250, 200), { over: 0.7 });
      take.wait(0.2);
      const color = (n) => `.deck-ink .deck-swatch >> nth=${n}`;
      await tap(take, tool('draw'), { over: 0.6 }, { settle: 400, fade: 0.15 });
      await tap(take, color(1), { over: 0.4 }, { settle: 200 });
      const coast = [[380, 760], [470, 700], [560, 690], [640, 730], [720, 700], [800, 610], [900, 590], [1000, 640], [1100, 600], [1200, 530], [1320, 480], [1440, 520], [1560, 540], [1660, 470], [1740, 440]];
      await take.trace(await spots(page, coast), { over: 1.5 });
      await tap(take, tool('draw'), { over: 0.55 }, { settle: 400, fade: 0.15 });
      await tap(take, '.deck-ink button:has-text("Highlighter")', { over: 0.35 }, { settle: 200 });
      await tap(take, color(4), { over: 0.35 }, { settle: 200 });
      await take.trace(await spots(page, coast.map(([x, y]) => [x + 20, y + 120])), { over: 1.3 });
      await take.press('Escape', { after: 0 });
      take.wait(0.3);
      say('Arrows stay joined to things', take.clock);
      sam.in(0).move(on(1025, 925), { over: 0.6 }).drag(on(1025, 365), { over: 1 }).wait(0.2);
      sam.move(on(1535, 365), { over: 0.5 }).drag(on(1535, 800), { over: 0.9 }).move(on(1700, 960), { over: 0.4 });
      take.wait(0.8);
      await take.move({ ...await at(page, 300, 900), width: 0, height: 0 }, { over: 0.7 });
      await finish(take, 1.6);
      return film(take, until, { still: take.clock - 0.9 });
    });
  },

  // An icon for each thing to bring: Maya finds two, and Sam one.
  async icons(scheme) {
    await begin(scheme);
    // New things land in the middle of the slide, which is where the second goes.
    const cards = ['Waterproof boots', 'Gloves, forty pairs', 'A bottle for water'].map((words, i) => ({ ...label(`bring${i}`, 120 + i * 580, 300, '', 'bg2', 520), adj: 60, h: 590, text: text(words, { size: 44, color: 'text', b: true, align: 'center' }, { valign: 'bottom', inset: 50 }) }));
    return live(async () => {
      const { page, take, sam, theirs } = await withSam(scheme, talk(['title', { layout: 'heading', text: { title: 'What to bring' }, items: cards }]), { slide: 2 });
      const { say, until } = captions();
      const OPEN = '.icon-picker:not([hidden])';
      const found = `${OPEN} .icon-picker__grid .icon-picker__icon svg`;
      const middle = await at(page, 960, 540);
      await take.picture();
      say('Search Font Awesome’s icons', 0.1);
      take.wait(0.3);
      const find = async (word, n, { slow = 1 } = {}) => {
        await tap(take, tool('icon'), { over: 0.6 * slow }, { settle: 600, fade: 0.15 });
        await take.type(word, { each: 0.075 });
        await page.waitForTimeout(900);
        await take.picture(0.12);
        take.wait(0.35 * slow);
        await tap(take, found, { over: 0.45 }, { settle: 900, fade: 0.15 });
        await take.carry(middle, await at(page, 380 + n * 580, 540), { over: 0.7, reach: 0.4 });
      };
      await find('shoe', 0);
      sam.in(0.2).move(tool('icon'), { over: 0.6 }).click().does(async (his) => {
        await his.keyboard.type('mitten');
        await his.waitForTimeout(1200);
      }, { same: undefined }).move(found, { over: 0.5 }).does(async (his) => { await his.mouse.click(sam.spot.x, sam.spot.y); await his.waitForTimeout(700); }).move(on(1250, 200), { over: 0.7 });
      await find('bottle water', 2, { slow: 0.85 });
      await finish(take, 0.3);
      const still = take.clock + 1.2;
      say('They take your theme’s colors', take.clock);
      await tap(take, tool('fillColor'), { over: 0.6 }, { settle: 300, fade: 0.15 });
      await tap(take, '.deck-popover .deck-swatch >> nth=5', { over: 0.45, x: 0.5, y: 0.5 }, { settle: 300 });
      await take.press('Escape', { after: 0 });
      await take.move({ ...await at(page, 1500, 1040), width: 0, height: 0 }, { over: 0.6 });
      take.wait(1.4);
      void theirs;
      return film(take, until, { still, most: 20 });
    });
  },

  // What the presenter sees, and what the room does.
  async presenter(scheme) {
    await begin(scheme);
    const slides = talk(['title', 'found', 'map', 'day']);
    slides.slides[1].anims = [{ id: 'a1', item: 'big', cls: 'in', effect: 'zoom', start: 'click', ms: 500 }, { id: 'a2', item: 'bigsub', cls: 'in', effect: 'fade', start: 'with', ms: 500 }];
    putDeck(TALK, TITLE, slides);
    const page = await editor(scheme, `/app/decks/${TALK}`, { notes: true });
    await presenting(page);
    await page.click(card(2));
    await page.waitForTimeout(500);
    await page.click('.deck-present__main');
    await page.waitForTimeout(400);
    const [popup] = await Promise.all([page.context().waitForEvent('page'), page.keyboard.press('s')]);
    const size = { width: 1000, height: 660 };
    await popup.setViewportSize(size);
    await popup.evaluate(() => document.fonts.ready);
    // The film's time, not how long it took to make.
    await popup.evaluate(() => {
      for (const name of ['clock', 'now']) {
        const real = document.querySelector(`[data-${name}]`);
        const shown = real.cloneNode(true);
        shown.removeAttribute(`data-${name}`);
        shown.dataset.film = name;
        real.replaceWith(shown);
        real.hidden = true;
        document.body.append(real);
      }
    });
    const tell = (seconds) => popup.evaluate((s) => {
      document.querySelector('[data-film="clock"]').textContent = `1:${String(12 + Math.floor(s)).padStart(2, '0')}`;
      document.querySelector('[data-film="now"]').textContent = '5:52 PM';
    }, seconds);
    await tell(0);
    await popup.click('[data-do="larger"]');
    await popup.waitForTimeout(600);
    const { say, until } = captions();
    const hers = new Take(popup, 0, size, { who: { name: 'What you see' }, place: [{ x: 520, y: 126, width: 930 }] });
    const room = new Take(page, 0, undefined, { who: { name: 'What everyone sees' }, place: [{ x: 1288, y: 276, width: 556 }] });
    room.hidden.push({ from: -1 });
    const both = [hers, room];
    hers.cursor[0] = { at: 0, x: 420, y: 470 };
    const meanwhile = async (seconds) => {
      for (const end = hers.clock + seconds; hers.clock < end - 0.01;) {
        const next = Math.min(end, Math.floor(hers.clock + 1.001));
        both.forEach((take) => { take.clock = next; });
        await tell(next);
        await meet(both);
      }
    };
    const go = (seconds, more) => play(both, seconds, { ...more, during: async (n, time) => { await tell(time); await more.during?.(n, time); } });
    const next = async (seconds) => {
      hers.wait(0.1);
      hers.clicks.push(hers.clock);
      await go(seconds, { act: () => popup.click('[data-do="next"]') });
    };
    await meet(both);
    say('Notes only you can see', 0.1);
    await meanwhile(1.9);
    await hers.move('[data-do="next"]', { over: 0.7 });
    await next(0.7);
    await meanwhile(1);
    say('And what comes next', hers.clock);
    await meanwhile(0.6);
    await next(1);
    await meanwhile(1.2);
    await tap(hers, '[data-tool="laser"]', { over: 0.5 }, { settle: 150 });
    say('Point things out with a laser', hers.clock);
    const box = await popup.locator('[data-current] .deck-stage').boundingBox();
    await hers.move({ x: box.x + box.width * 0.3, y: box.y + box.height * 0.36, width: 0, height: 0 }, { over: 0.6 });
    await meet(both);
    await go(1.7, { during: laser(hers, box, [[576, 389], [860, 330], [1150, 365], [1330, 430], [1430, 600], [1500, 720]]) });
    const still = hers.clock - 0.3;
    await go(1.3, { during: laser(hers, box, [[1500, 720], [1600, 700], [1690, 770], [1600, 850], [1480, 830], [1400, 770]]) });
    await meanwhile(0.9);
    return film(hers, until, { takes: [both], still });
  },

  // Maya presents, and Sam's screen goes along.
  async following(scheme) {
    await begin(scheme);
    const size = { width: 800, height: 450 };
    return live(async () => {
      const { page, theirs, take: whole } = await withSam(scheme, talk(['title', 'found', 'map', 'day']), { slide: 2, size, sharp: 2 });
      whole.mates.length = 0;
      await Promise.all([presenting(page), theirs.addStyleTag({ content: '.live-pointers { display: none; }' })]);
      const { say, until } = captions();
      const window = (one, name, avatar, x) => new Take(one, 0, size, { who: { name, avatar }, place: [{ x, y: 228, width: 768 }] });
      const [maya, sam] = [window(page, 'Maya', TEAM[ALICE].avatar, 406), window(theirs, 'Sam', TEAM[BOB].avatar, 1194)];
      const both = [maya, sam];
      const pause = (seconds) => both.forEach((take) => take.wait(seconds));
      await meet(both);
      say('Present, and others can follow', 0.1);
      pause(0.5);
      await tap(maya, '.deck-present__main', { over: 0.8 }, { settle: 700, fade: 0.25 });
      maya.hide();
      await theirs.locator('.deck-follow button', { hasText: 'Follow' }).waitFor();
      await meet(both, 0.2);
      pause(0.5);
      await tap(sam, '.deck-follow .button--primary', { over: 0.8 }, { settle: 700, fade: 0.25 });
      sam.hide();
      await meet(both);
      pause(0.7);
      const place = (one) => one.locator('.deck-show__count').textContent();
      const there = async () => { for (let i = 0; i < 200 && await place(page) !== await place(theirs); i += 1) await page.waitForTimeout(25); };
      const next = (seconds) => play(both, seconds, { act: () => page.keyboard.press('ArrowRight'), same: there });
      say('Every screen moves together', maya.clock);
      await next(1);
      pause(0.7);
      await page.keyboard.press('l');
      const box = await page.locator('.deck-show .deck-stage').boundingBox();
      const point = (list) => laser({ page, cursor: [] }, box, list);
      await play(both, 1.8, { during: point([[380, 390], [860, 330], [1150, 365], [1330, 430], [1430, 600], [1500, 720]]) });
      const still = maya.clock - 0.3;
      await play(both, 1.2, { during: point([[1500, 720], [1600, 700], [1690, 770], [1600, 850], [1480, 830]]) });
      await page.keyboard.press('l');
      pause(0.3);
      await next(0.8);
      pause(1.4);
      await meet(both);
      return film(maya, until, { takes: [both], still });
    });
  },

  // Building it, changing its look, and showing it.
  async tour(scheme) {
    await begin(scheme);
    const [big, sub, note] = HAUL;
    const found = { ...PIECES.found, items: [PIECES.found.items[0], { ...big, y: 60 }, sub, { ...note, text: { ...note.text, paras: [{ runs: [{ t: 'Fewer bottles' }] }] } }] };
    return live(async () => {
      const { page, take, sam } = await withSam(scheme, talk([{ ...PIECES.title, text: { title: TITLE, subtitle: 'Saturday, from the north steps' } }, found, PLACES, { ...PIECES.map, transition: { type: 'morph', ms: 1000 } }], scheme === 'dark' ? 'daylight-dark' : 'daylight'), { slide: 2 });
      const { say, until } = captions();
      await presenting(page);
      await take.picture();
      say('Make slides together', 0.1);
      sam.from(0.2).move(on(1545, 790), { over: 0.6 }).click({ twice: true }).press('Meta+ArrowDown').type(' since the refill tap opened', { each: 0.07 });
      take.wait(0.5);
      await take.carry(await at(page, 1480, 175), await at(page, 1480, 435), { over: 0.9 });
      await finish(take, 0.3);
      // Nothing chosen, so the panels' buttons have room.
      await tap(take, { ...await at(page, 1000, 1040), width: 0, height: 0 }, { over: 0.4 }, { settle: 200 });
      say('Change the whole look at once', take.clock);
      await tap(take, tool('panel:design'), { over: 0.6 }, { settle: 700, fade: 0.2 });
      await tap(take, '.deck-theme:has-text("Harbor")', { over: 0.6, x: 0.5, y: 0.45 }, { settle: 900, fade: 0.35 });
      const still = take.clock + 0.6;
      take.wait(1);
      say('Then show everyone', take.clock);
      await tap(take, '.deck-present__main', { over: 0.8 }, { settle: 500, fade: 0.25 });
      take.hide();
      take.wait(0.7);
      const next = (seconds) => take.play(seconds, { act: () => page.keyboard.press('ArrowRight') });
      await next(1);
      take.wait(0.6);
      await next(1.4);
      take.wait(1.5);
      return film(take, until, { still, most: 16 });
    });
  },

  async templates(scheme) {
    await begin(scheme);
    return live(async () => {
      putDeck(TALK, TITLE, talk());
      const { say, until } = captions();
      const home = await visit(ALICE, '/app/decks', scheme, { people: TEAM });
      await home.waitForSelector('.template-card__use');
      await home.waitForTimeout(1200);
      const take = new Take(home, 0);
      await take.picture();
      say('Start from a template', 0.1);
      take.wait(0.5);
      const pitch = '.template-card:has-text("Pitch")';
      await take.look(pitch, { width: 820, over: 0.9 });
      await take.move(`${pitch} .template-card__use`, { over: 0.9 });
      await take.click({ act: async () => {
        const { x, y } = take.where();
        await home.mouse.click(x, y);
        await home.waitForURL(/\/app\/decks\/[^/]+$/);
        await drawn(home);
        await quiet(home);
      }, settle: 900, fade: 0.3 });
      take.away(0.01);
      say('Fill in the blanks with {tab}', take.clock);
      take.wait(0.6);
      for (const words of ['Coast Watch', 'We keep the beach clean', 'There’s more plastic every spring']) {
        await take.type(words, { each: 0.055 });
        take.wait(0.15);
        await take.press('Tab', { settle: 500, fade: 0.15, after: 0.3 });
      }
      const still = take.clock;
      await take.press('Escape', { settle: 200, after: 0.2 });

      // Shared meanwhile, and Sam is in it too.
      await home.waitForFunction(() => /saved/i.test(document.querySelector('.doc-bar')?.textContent ?? ''));
      const address = await share(home, ['sam.example'], drawn);
      const theirs = await editor(scheme, address, { did: BOB, sharp: 1 });
      await together([home, theirs]);
      await quiet(home);
      for (const page of [home, theirs]) await page.click(card(4));
      await home.waitForTimeout(700);
      say('Then make it yours, together', take.clock);
      await take.picture(0.3);
      const sam = new Mate(theirs, take, { same });
      sam.in(0.2).move(on(700, 165), { over: 0.6 }).click({ twice: true }).press('Meta+ArrowDown').type(' on the day', { each: 0.09 });
      await tap(take, tool('panel:design'), { over: 0.9 }, { settle: 600, fade: 0.2 });
      take.wait(0.5);
      await tap(take, '.deck-theme:has-text("Harbor")', { over: 0.7, x: 0.5, y: 0.45 }, { settle: 900, fade: 0.35 });
      await finish(take, 1.6);
      return film(take, until, { still, most: 16 });
    });
  },

  // Someone to work on it with, and a link for everyone else.
  async sharing(scheme) {
    await begin(scheme);
    return live(async () => {
      putDeck(TALK, TITLE, talk());
      const page = await editor(scheme, `/app/decks/${TALK}`);
      await page.click(card(2));
      await page.waitForTimeout(500);
      const { say, until } = captions();
      const take = new Take(page, 0);
      await take.picture();
      say('Add people to work with you', 0.1);
      take.wait(0.3);
      await tap(take, SHARE, { over: 0.7 }, { settle: 400, fade: 0.15 });
      await take.look('.share-dialog__card', { width: 700, over: 0.7 });
      await tap(take, '[data-share-handle]', { over: 0.4 }, { settle: 150 });
      await take.type('sam.example', { each: 0.06 });
      await take.move('[data-share-add] button[type="submit"]', { over: 0.4, x: 0.5 });
      await take.click({ act: async () => {
        const { x, y } = take.where();
        await page.mouse.click(x, y);
        await page.waitForURL('**/app/shared/**', { timeout: 20000 });
        await page.waitForSelector('.share-people .share-person:has-text("sam.example") img', { timeout: 20000 });
        await drawn(page);
      }, settle: 700, fade: 0.25 });
      take.wait(0.7);
      const theirs = await editor(scheme, new URL(page.url()).pathname, { did: BOB, sharp: 1 });
      await together([page, theirs]);
      await theirs.click(card(2));
      await theirs.waitForTimeout(500);
      say('Or let anyone with the link look', take.clock);
      await take.move('[data-share-access]', { over: 0.6 });
      await take.click({ act: () => page.selectOption('[data-share-access]', 'link') });
      take.wait(0.4);
      await tap(take, '[data-share-confirm-button]', { over: 0.5 }, { settle: 800, fade: 0.2 });
      await tap(take, '[data-share-copy]', { over: 0.5 }, { settle: 300 });
      take.wait(0.3);
      const sam = new Mate(theirs, take, { same });
      await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()));
      // Its new address opens on the first slide.
      await quiet(page);
      await page.click(card(2));
      await page.waitForTimeout(400);
      await take.picture(0.2);
      take.away(0.7);
      sam.in(0.2).move(on(1000, 180), { over: 0.6 }).click({ twice: true }).press('Meta+ArrowDown').type(' in May', { each: 0.08 });
      await finish(take, 0.6);
      const still = take.clock - 0.2;

      const phone = await visit(CAROL, `/app/decks/${ALICE}/${TALK}`, scheme, { size: PHONE, people: TEAM });
      await phone.waitForSelector('[data-shared-ready]');
      await phone.waitForTimeout(1000);
      const ines = new Take(phone, take.clock, PHONE);
      await ines.picture();
      ines.wait(0.8);
      for (let n = 0; n < 2; n += 1) { await tap(ines, '.shared-deck [data-do="next"]', { over: n ? 0.2 : 0.6 }, { settle: 900, fade: 0.25 }); ines.wait(0.6); }
      ines.wait(0.6);
      return film(ines, until, { takes: [take, ines], still, most: 17 });
    });
  },

  // Ines asks something through the link, and Sam answers it on the slide.
  async comments(scheme) {
    await begin(scheme);
    return live(async () => {
      const { page, theirs } = await withSam(scheme, talk(['title', 'found', 'map']), { slide: 2 });
      await withLink(page, 'commenter');
      const { say, until } = captions();
      const size = { width: 1260, height: 720 };
      const shared = await visit(CAROL, `/app/decks/${ALICE}/${TALK}`, scheme, { size, people: TEAM });
      await shared.waitForSelector('[data-shared-ready]');
      await shared.click('.shared-deck [data-do="next"]');
      await shared.waitForTimeout(1200);
      const ines = new Take(shared, 0, size);
      await ines.picture();
      say('Ask about anything on a slide', 0.1);
      ines.wait(0.4);
      await tap(ines, '[data-shared-comment]', { over: 0.7 }, { settle: 400, fade: 0.15 });
      const stage = await shared.locator('.deck-stage').first().boundingBox();
      await tap(ines, { x: stage.x + stage.width * 0.8, y: stage.y + stage.height * 0.4, width: 0, height: 0 }, { over: 0.7 }, { settle: 300 });
      await tap(ines, '[data-composer-text]', { over: 0.5, x: 0.3 }, { settle: 100 });
      await ines.type('Which beach was this?', { each: 0.055 });
      await tap(ines, '[data-composer-submit]', { over: 0.45 }, { settle: 900, fade: 0.2 });
      ines.wait(0.9);
      const still = ines.clock - 0.2;

      // The same comments a real server would find.
      for (const one of [page, theirs]) {
        await one.route('https://constellation.microcosm.blue/**', (route) => {
          const url = new URL(route.request().url());
          const [collection] = url.searchParams.get('source').split(':');
          const records = [...db.repo].filter(([k, value]) => k.split('|')[1] === collection && value.subject?.uri === url.searchParams.get('subject')).map(([k]) => ({ did: k.split('|')[0], collection, rkey: k.split('|')[2] }));
          return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { total: records.length, records, cursor: null } });
        });
        await one.reload();
        await drawn(one);
        await quiet(one);
      }
      await together([page, theirs]);
      await page.click(card(1));
      await theirs.click(card(2));
      await page.click('[data-doc-comments-button]');
      await page.waitForSelector('[data-doc-comments] .comment-card');
      await page.waitForTimeout(700);
      const take = new Take(page, ines.clock);
      const sam = new Mate(theirs, take, { same });
      await take.picture();
      say('See every comment beside it', take.clock);
      take.wait(0.6);
      await tap(take, '[data-doc-comments] .comment-card__cell', { over: 0.8 }, { settle: 600, fade: 0.2 });
      take.wait(0.3);
      say('Then fix it together', take.clock);
      sam.in(0.1).move(on(1500, 575), { over: 0.7 }).click({ twice: true }).press('Meta+ArrowDown').type(' at the cove', { each: 0.08 });
      await take.move({ ...await at(page, 1000, 1200), width: 0, height: 0 }, { over: 0.7 });
      await finish(take, 1.7);
      return film(take, until, { takes: [ines, take], still, most: 16 });
    });
  },

  // Sam deletes too much, and Maya goes back to how it was.
  async history(scheme) {
    await begin(scheme);
    const version = (minutes, kind, slides, name) => db.space.set(key(ALICE, KINDS.version, `3lversion${minutes}`), { $type: KINDS.version, deck: TALK, createdAt: minutesAgo(minutes), kind, title: TITLE, content: talk(slides), ...(name ? { name } : {}) });
    const whole = ['title', 'found', 'map', 'day'];
    version(3, 'auto', whole);
    version(22, 'manual', whole, 'Sent to Ines');
    version(23, 'auto', whole);
    version(41, 'auto', ['title', 'found', 'map']);
    version(1460, 'manual', ['title', { ...PIECES.found, items: HAUL.slice(0, 2) }], 'First draft');
    version(1475, 'auto', ['title']);
    return live(async () => {
      const { take, sam } = await withSam(scheme, talk(whole), { slide: 2 });
      const { say, until } = captions();
      await take.picture();
      say('Something went missing?', 0.1);
      sam.from(0.2).move(on(700, 640), { over: 0.6 }).click().press('Backspace').wait(0.2).move(on(1480, 420), { over: 0.4 }).click().press('Escape', { same: undefined }).press('Backspace').move(on(1250, 560), { over: 0.5 });
      await finish(take, 0.2);
      await tap(take, '.doc-bar__actions [data-action="versionHistory"]', { over: 0.7 }, { settle: 600, fade: 0.2 });
      say('Versions are saved as you work', take.clock);
      await take.look('[data-doc-versions]', { width: 540, x: 0.5, y: 0.4, over: 0.8 });
      take.wait(0.9);
      await take.move('.doc-versions__item:has-text("Sent to Ines")', { over: 0.6 });
      take.wait(0.15);
      await take.click({ settle: 900, fade: 0.2 });
      take.away(0.9);
      take.wait(1.7);
      const still = take.clock - 0.2;
      await take.move('[data-version-restore]', { over: 0.7 });
      say('Restore one with a click', take.clock - 0.4);
      take.wait(0.2);
      await take.click({ settle: 1200, fade: 0.25 });
      const close = take.page.locator('[data-version-close]');
      if (await close.isVisible()) await tap(take, '[data-version-close]', { over: 0.6 }, { settle: 500, fade: 0.2 });
      take.wait(1.8);
      return film(take, until, { still, most: 17 });
    });
  },

  // A PowerPoint file in, and three kinds out.
  async files(scheme) {
    await begin(scheme);
    const buffer = await (kept ??= powerPoint(scheme));
    putDeck('3lolder1', 'Tide pools for beginners', talk(['title', 'map'], 'fern'), { updatedAt: minutesAgo(2900) });
    return live(async () => {
      const page = await visit(ALICE, '/app/decks', scheme, { people: TEAM });
      await page.waitForSelector('.doc-list__item');
      await page.waitForTimeout(1200);
      const { say, until } = captions();
      const take = new Take(page, 0);
      await take.picture();
      say('Bring in PowerPoint files', 0.1);
      take.wait(0.5);
      await take.move('button:has-text("Import")', { over: 0.9 });
      await take.click({ act: async () => {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('button:has-text("Import")').first().click()]);
        await chooser.setFiles({ name: 'Coast cleanup day.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer });
        await page.waitForURL(/\/app\/decks\/[^/]+$/);
        await drawn(page);
        await page.waitForFunction(() => document.querySelectorAll('.deck-film__card').length > 5);
      }, settle: 1500, fade: 0.35 });
      take.wait(0.9);
      say('Charts and animations come along', take.clock);
      await tap(take, card(2), { over: 0.6 }, { settle: 600, fade: 0.2 });
      take.wait(0.5);
      // Shared meanwhile, and Sam is in it too.
      await page.waitForFunction(() => /saved/i.test(document.querySelector('.doc-bar')?.textContent ?? ''));
      const address = await share(page, ['sam.example'], drawn);
      const theirs = await editor(scheme, address, { did: BOB, sharp: 1 });
      await together([page, theirs]);
      for (const one of [page, theirs]) await one.click(card(2));
      await page.waitForTimeout(700);
      say('Carry on with it together', take.clock);
      await take.picture(0.3);
      const sam = new Mate(theirs, take, { same });
      sam.in(0.1).move(on(1000, 180), { over: 0.5 }).click({ twice: true }).press('Meta+ArrowDown').type(' in May', { each: 0.08 });
      await finish(take, 0.7);
      const still = take.clock - 0.45;
      say('Download it to open anywhere', take.clock);
      await menu(take, 'File', 'Download', 0.5);
      await take.click({ settle: 300, fade: 0.15 });
      take.wait(0.7);
      await take.move('dialog[open] .button--primary', { over: 0.45 });
      const got = page.waitForEvent('download');
      await take.click({ settle: 500, fade: 0.15 });
      const files = [{ at: take.clock + 0.05, name: (await got).suggestedFilename(), kind: 'PPT', color: '#c43e1c', x: 1180, y: 420 }];
      take.wait(2);
      return film(take, until, { still, files, most: 17 });
    });
  },

  async folders(scheme) {
    await begin(scheme, ['decks', 'sheets']);
    const put = (name, rkey, record) => { const type = `cc.coffeencode.docs.${name}`; db.space.set(key(ALICE, type, rkey), { $type: type, createdAt: minutesAgo(3000), updatedAt: minutesAgo(5), ...record }); };
    put('folder', 'cleanup', { name: 'Coast cleanup' });
    put('folder', 'home', { name: 'Home' });
    put('tag', 't-talks', { name: 'Talks', color: 'green' });
    put('tag', 't-ideas', { name: 'Ideas', color: 'orange' });
    const list = [[TITLE, 2, undefined, [], 'harbor'], ['Welcome, volunteers', 60, 'cleanup', ['t-talks'], 'ember'], ['Tide pools for beginners', 300, 'cleanup', ['t-ideas'], 'fern'], ['Trip photos', 1500, 'home', [], 'orbit'], ['Asking for new bins', 1600, 'cleanup', ['t-talks'], 'ledger'], ['Garden plans', 3000, 'home', ['t-ideas'], 'kiln']];
    list.forEach(([title, minutes, folder, tags, theme], index) => putDeck(index ? `3lother${index}` : TALK, title, talk([{ ...PIECES.title, text: { title, subtitle: '' } }], theme), { updatedAt: minutesAgo(minutes), ...(folder ? { folder } : {}), tags }));
    const size = { width: 868, height: 496 };
    const page = await visit(ALICE, '/app/decks', scheme, { size });
    await page.waitForSelector('.doc-list__item');
    await page.waitForTimeout(900);
    const { say, until } = captions();
    const take = new Take(page, 0, size);
    const row = `.doc-list__item[data-rkey="${TALK}"]`;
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
    await tap(take, '.org-pop__item:has-text("Talks")', { over: 0.5 }, { settle: 300 });
    take.wait(0.5);
    await take.press('Escape', { after: 0.2 });
    say('Then see just what you need', take.clock);
    take.away(1);
    await take.move('.tag-filter:has-text("Talks")', { over: 1, x: 0.5 });
    take.wait(0.1);
    await take.click({ settle: 300, fade: 0.25 });
    const still = take.clock + 0.6;
    take.wait(2.4);
    return film(take, until, { still });
  },
};
