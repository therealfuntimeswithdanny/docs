// The presentation the videos on /decks are about: Maya, Sam and Ines's talk for
// the cleanup day, as in the other videos. Nobody in it is real, and its
// numbers are made up.

import { box, chart, come, deck, diagram, table } from '../../src/client/templates/deckStarters.ts';
import { reconnected } from '../../src/client/decks/model.ts';
import { browser } from '../../test/browser/harness.mjs';
import { ALICE, begin as start, BOB, CAROL, db, key, minutesAgo, steady, TEAM, visit } from './app.mjs';
import { Take } from './film.mjs';
import { Mate, share, together } from './mates.mjs';

export { ALICE, BOB, CAROL, db, key, minutesAgo, steady, TEAM, visit };
const D = 'cc.coffeencode.drive.';
export const KINDS = { deck: `${D}deck`, version: `${D}deckVersion`, template: `${D}deckTemplate`, share: `${D}deckShare` };
export const TALK = '3lcleanuptalk';
export const TITLE = 'Coast cleanup day';
export const PINK = '#b4306f';

// --- What's on the slides ---
const pen = (id, x, y, w, h, pts, color, width, marker = false) => ({ id, type: 'draw', x, y, w, h, vw: w, vh: h, pts, line: { color, w: width }, ...(marker ? { marker: true } : {}) });
const arrow = (id, from, side, to, end) => ({ id, type: 'line', kind: 'curve', x: 0, y: 0, w: 10, h: 10, line: { color: 'text', w: 5 }, end: 'triangle', from: { item: from, side }, to: { item: to, side: end } });
export const label = (id, x, y, words, color, w = 330) => box(id, x, y, w, 130, words, { size: 40, b: true, color: 'bg', align: 'center' }, { geom: 'roundRect', adj: 250, fill: { type: 'solid', color } }, 'middle');
const PUSH = { type: 'push', dir: 'left', ms: 700 };
export const FOUND = chart('found', 'column', [120, 280, 1080, 660], ['Bottles', 'Rope', 'Wrappers', 'Cans'], [{ name: 'Spring', values: ['140', '62', '118', '75'] }, { name: 'Autumn', values: ['96', '71', '84', '58'] }], { labels: true });
export const HAUL = [
  box('big', 1290, 320, 510, 190, '42 bags', { size: 104, b: true, color: 'a1', font: '+heading' }, {}, 'bottom'),
  box('bigsub', 1290, 510, 510, 130, 'filled in one morning', { size: 38, color: 'text2' }),
  box('note', 1290, 700, 510, 180, 'Fewer bottles since the refill tap opened', { size: 38, b: true, color: 'text' }, { geom: 'roundRect', adj: 100, fill: { type: 'solid', color: 'bg2' } }, 'middle'),
];
export const STEPS = ['Meet at six', 'Pick up gloves', 'Clean to the cove', 'Weigh the bags', 'Coffee'];
export const DAY = diagram('day', 'process', STEPS, [120, 380, 1680, 420]);
export const PIECES = {
  title: { layout: 'title', text: { title: TITLE, subtitle: 'Saturday, from the north steps to the southern cove' }, notes: 'Welcome everyone, and thank the council for the bins.', transition: { type: 'fade', ms: 600 } },
  found: { layout: 'heading', text: { title: 'What we picked up last year' }, notes: 'Bottles are down since the refill tap opened.\nAsk who was here last year.', transition: PUSH, items: [FOUND, ...HAUL] },
  map: {
    layout: 'heading', text: { title: 'Where to meet' }, notes: 'The car park fills up by seven.', transition: { type: 'cube', dir: 'left', ms: 900 },
    items: [
      pen('sand', 420, 560, 1300, 260, '0,200 150,120 340,170 560,60 760,120 980,20 1300,90', 'a4', 60, true),
      pen('coast', 380, 440, 1360, 330, '0,260 120,190 260,230 380,120 520,160 640,70 820,130 960,30 1140,90 1360,10', 'a1', 12),
      label('car', 300, 330, 'Car park', 'a1'), label('steps', 860, 300, 'North steps', 'a2'), label('cove', 1370, 700, 'The cove', 'a3'),
      arrow('one', 'car', 1, 'steps', 3), arrow('two', 'steps', 1, 'cove', 0),
    ],
  },
  day: { layout: 'heading', text: { title: 'How the day runs' }, notes: 'Low tide is at 7:31, so we start early.', transition: PUSH, items: [DAY] },
  who: { layout: 'heading', text: { title: 'Who does what' }, transition: PUSH, items: [table('who', [120, 300], [520, 660, 500], 110, [['Who', 'Job', 'Where'], ['Maya', 'Welcome everyone', 'North steps'], ['Sam', 'Drive the van', 'Car park'], ['Ines', 'Weigh the bags', 'Southern cove']], 'banded')] },
  end: { layout: 'section', text: { title: 'See you there', body: 'Bring boots and a bottle for water' }, notes: 'Coffee is on Sam.', transition: { type: 'iris', ms: 700 } },
};
export { box, chart, come, diagram, table };
// The slides it's made of, by name or as they are. Connectors find their places
// from what they join.
export function talk(slides = Object.values(PIECES), theme = 'harbor') {
  const made = deck(theme, slides.map((one) => (typeof one === 'string' ? PIECES[one] : one)));
  return { ...made, slides: made.slides.map((slide) => reconnected(made, slide)) };
}

// --- The app ---
export const begin = (scheme, features = ['decks', 'templates']) => start(browser, scheme, features);
export const putDeck = (rkey, title, contents, more = {}, did = ALICE) => db.space.set(key(did, KINDS.deck, rkey), { $type: KINDS.deck, createdAt: minutesAgo(3000), updatedAt: minutesAgo(5), title, deck: contents, ...more });
export const drawn = async (page) => {
  await page.locator('.deck-canvas__overlay').waitFor({ timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
};
// Without the speaker notes, which leaves more room for the slide.
export const quiet = async (page) => {
  await page.addStyleTag({ content: '.deck-notes { display: none !important; }' });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForTimeout(200);
};
export const editor = async (scheme, path, { did = ALICE, notes = false, people = TEAM, ...options } = {}) => {
  const page = await visit(did, path, scheme, { caret: PINK, people, ...options });
  await drawn(page);
  if (!notes) await quiet(page);
  return page;
};
// Where something in slide units is on someone's screen.
export const at = async (page, x, y) => { const all = await page.locator('.deck-canvas__overlay').boundingBox(); return { x: all.x + (x * all.width) / 1920, y: all.y + (y * all.height) / 1080 }; };
export const on = (x, y) => (page) => at(page, x, y);
export const item = (id) => `.deck-canvas__slide [data-id="${id}"]`;
export const card = (n) => `.deck-film__card >> nth=${n - 1}`;
export const tool = (action) => `.doc-toolbar [data-action="${action}"]`;

// What both see on the slide they both have open: if it isn't the same one,
// the small pictures of all of them.
const seen = (page) => page.evaluate(() => {
  const clean = (root) => [...root.querySelectorAll('[data-id]')].map((one) => { const { left, top, width, transform, rotate } = one.style; return [one.dataset.id, left, top, width, transform, rotate, one.textContent, [...one.querySelectorAll('[fill], [stroke]')].map((part) => [part.getAttribute('fill'), part.getAttribute('stroke')].join()).join(' ')].join('|'); }).join('\n');
  return { slide: document.querySelector('.deck-film__card.is-current')?.dataset.id, now: clean(document.querySelector('.deck-canvas__slide')), all: document.querySelectorAll('.deck-film__card').length };
});
export const same = async (one, other) => {
  const [a, b] = await Promise.all([seen(one), seen(other)]);
  return a.all === b.all && (a.slide !== b.slide || a.now === b.now);
};

// Maya's window on a presentation Sam has open too, and Sam: { page, take, sam }.
// `slide` is the one both begin on, and `his` where Sam does instead.
export async function withSam(scheme, contents, { slide = 1, his = slide, title = TITLE, more, take: about, ...options } = {}) {
  putDeck(TALK, title, contents, more);
  const first = await editor(scheme, `/app/decks/${TALK}`, options);
  const address = await share(first, ['sam.example'], drawn);
  await first.close();
  const page = await editor(scheme, address, options);
  const theirs = await editor(scheme, address, { ...options, did: BOB, sharp: 1 });
  await together([page, theirs]);
  if (slide > 1) await page.click(card(slide));
  if (his > 1) await theirs.click(card(his));
  await page.waitForTimeout(700);
  const take = new Take(page, 0, undefined, about);
  return { page, take, sam: new Mate(theirs, take, { same }), theirs, address };
}
