// The live editing video on /docs: Maya, Sam and Ines plan a coast cleanup in one
// document, each in their own window, with a table, a photo and a clip.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from '../../test/browser/harness.mjs';
import { ALICE, begin, BOB, CAROL, h, leaflet, LINKS, minutesAgo, NOTES, openDocument, p, paste, putDocument, steady, TEAM, ul, visit, withLive } from './app.mjs';
import { png } from './coast.mjs';
import { captions, endOf, meet, Take, together } from './film.mjs';

// --- Last year's cleanup, drawn ---
const WIDE = { width: 1200, height: 500 };
const bag = (x, y, size, color) => `<g transform="translate(${x} ${y}) scale(${size})"><path d="M-36 0c-14-28-8-62 14-74l-10-16c10 5 20 5 32 5s22 0 32-5l-10 16c22 12 28 46 14 74-20 7-52 7-72 0Z" fill="${color}"/><path d="M-20-73c12 5 28 5 40 0" stroke="#000" stroke-opacity=".28" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M-20-52c-8 12-9 28-5 40" stroke="#fff" stroke-opacity=".3" stroke-width="5" fill="none" stroke-linecap="round"/></g>`;
// `step` is where they are in a stride, from -1 to 1.
const person = (x, y, size, { skin, hair, long, vest = '#ffd43b', step = 0, left, holds }) => `<g transform="translate(${x} ${y}) scale(${left ? -size : size} ${size})">
  <g stroke-linecap="round" fill="none">
    ${holds ? `<path d="M-10-112L-28-72" stroke="${skin}" stroke-width="11"/>` : ''}
    <path d="M-3-60L${-22 * step}-2" stroke="#22304a" stroke-width="16"/><path d="M3-60L${22 * step}-2" stroke="#2f4263" stroke-width="16"/>
  </g>
  ${holds ? bag(-31, -4 + 3 * Math.abs(step), 0.62, holds) : ''}
  ${long ? `<path d="M-18-146c0-14 8-20 18-20s18 6 18 20c0 12 2 22 4 28h-44c3-6 4-16 4-28Z" fill="${hair}"/>` : ''}
  <rect x="-21" y="-122" width="42" height="68" rx="15" fill="${vest}"/><path d="M-21-84h42M-21-70h42" stroke="#fff" stroke-width="6" opacity=".85"/>
  <circle cy="-143" r="17" fill="${skin}"/><path d="M-18-143c-2-16 8-22 18-22s20 6 18 20c-8 0-14-4-18-9-4 6-10 9-18 11Z" fill="${hair}"/>
  <g stroke-linecap="round" fill="none"><path d="M42-78L${62 + 5 * step}-4" stroke="#8b98a5" stroke-width="5"/><path d="M8-110L42-78" stroke="${skin}" stroke-width="11"/></g></g>`;
const SAM = { skin: '#8a5a3c', hair: '#1f1a18' };
const INES = { skin: '#d9a07a', hair: '#2b1d18', long: true, vest: '#ff922b' };
const MAYA = { skin: '#c98d62', hair: '#3a2620', long: true };
const gull = (x, y, flap) => `<path d="M${x} ${y}q14 ${-16 * flap} 28 0q14 ${-16 * flap} 28 0" stroke="#37385a" stroke-width="5" fill="none" stroke-linecap="round"/>`;
// The southern cove in the morning, `time` seconds in.
const shore = (time, inside) => {
  const wave = (at, high, speed, phase) => {
    const top = Array.from({ length: 26 }, (_, i) => `${i * 50 - 25} ${(at + high * Math.sin(i * 0.55 + time * speed + phase) + 9 * Math.sin(time * 0.9 + phase)).toFixed(1)}`);
    return `M-40 520L${top.join('L')}L1260 520Z`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500" width="1200" height="500">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ec9ee"/><stop offset="1" stop-color="#fdeccb"/></linearGradient><linearGradient id="sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eccd97"/><stop offset="1" stop-color="#d3a86f"/></linearGradient></defs>
    <rect width="1200" height="260" fill="url(#sky)"/><circle cx="250" cy="96" r="42" fill="#fff6d8"/>
    <g fill="#fff" opacity=".75"><rect x="${420 + time * 7}" y="62" width="210" height="20" rx="10"/><rect x="${470 + time * 7}" y="46" width="110" height="22" rx="11"/><rect x="${840 + time * 5}" y="104" width="150" height="15" rx="7"/></g>
    <rect y="206" width="1200" height="300" fill="#3f8fb8"/>
    <path d="M1200 92c-70 6-112 36-160 50-48 14-66 44-96 66h256Z" fill="#7f9a62"/><path d="M1200 138c-60 6-98 32-140 44-32 10-44 18-60 28h200Z" fill="#6a5f63"/>
    <path d="M1076 34h26l9 92h-44Z" fill="#fff"/><path d="M1072.500 64h33l2 22h-37Z" fill="#e8504a"/><rect x="1072" y="18" width="34" height="18" rx="4" fill="#33425c"/>
    <g stroke="#dff1f7" stroke-width="5" stroke-linecap="round" opacity=".8">${[[150, 232], [420, 226], [690, 238], [900, 228], [300, 254], [600, 262]].map(([x, y], i) => `<path d="M${x + 14 * Math.sin(time * 1.2 + i)} ${y}h${60 + i * 7}"/>`).join('')}</g>
    <path d="${wave(292, 7, 1.7, 0)}" fill="#7cc0d6"/><path d="${wave(312, 8, 1.4, 1.2)}" fill="#fff"/><path d="${wave(322, 8, 1.4, 1.2)}" fill="url(#sand)"/>
    <g fill="#c2955c" opacity=".55"><ellipse cx="160" cy="436" rx="70" ry="7"/><ellipse cx="560" cy="470" rx="90" ry="8"/><ellipse cx="980" cy="440" rx="80" ry="7"/></g>
    ${gull(520 - time * 26, 118 + 6 * Math.sin(time * 2), 0.6 + 0.6 * Math.sin(time * 7))}${gull(620 - time * 22, 150 + 5 * Math.sin(time * 2 + 1), 0.6 + 0.6 * Math.sin(time * 6 + 2))}${inside}</svg>`;
};
const COLORS = ['#2f9e44', '#1c7ed6', '#2b8a3e', '#f59f00'];
export const HAUL = shore(0.4, `${Array.from({ length: 9 }, (_, i) => bag(470 + i * 62, 398 - (i % 2) * 8, 0.86, COLORS[(i + 1) % 4])).join('')}
  ${person(250, 440, 1.25, { ...SAM, step: 0.25 })}${person(385, 446, 1.2, { ...INES, step: -0.25, left: true })}
  ${Array.from({ length: 8 }, (_, i) => bag(500 + i * 74, 456 + (i % 2) * 8, 1.05, COLORS[i % 4])).join('')}
  <path d="M1100 380v84" stroke="#7a5230" stroke-width="12" stroke-linecap="round"/><rect x="1024" y="312" width="152" height="82" rx="10" fill="#7a5230"/><rect x="1032" y="320" width="136" height="66" rx="6" fill="#fff8e6"/><text x="1100" y="365" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="33" fill="#7a5230">42 bags</text>`);
const WALK = 6;
const walking = (time) => {
  const stride = Math.sin(time * 6.2);
  return shore(time, `<g>${[[770, 422], [905, 462], [1010, 414]].map(([x, y], i) => (time < [2.1, 3.7, 9][i] ? `<g transform="translate(${x} ${y}) rotate(${i * 35 - 20})"><rect x="-6" y="-16" width="12" height="25" rx="4" fill="${['#4dabf7', '#ff6b6b', '#63e6be'][i]}"/><rect x="-3" y="-22" width="6" height="7" rx="2" fill="#fff"/></g>` : '')).join('')}</g>
    ${person(330 + time * 30, 410, 1.05, { ...MAYA, step: Math.sin(time * 5.4 + 1.5), holds: '#1c7ed6' })}
    ${person(590 + time * 56, 462, 1.45, { ...SAM, step: stride, holds: '#2f9e44' })}`);
};

const root = fileURLToPath(new URL('../../', import.meta.url));
// The clip as a phone would have saved it: a real MP4. Kept until the drawing
// changes, since it takes a while.
async function film() {
  const frames = Array.from({ length: WALK * 30 }, (_, index) => walking(index / 30));
  const known = join(root, `test/browser/.out/cache/cleanup-${createHash('sha256').update(frames.join()).digest('hex').slice(0, 16)}.mp4`);
  const before = await readFile(known).catch(() => undefined);
  if (before) return before;
  const work = await mkdtemp(join(tmpdir(), 'cleanup-clip-'));
  const sheet = await browser.newPage({ viewport: WIDE, deviceScaleFactor: 0.8 });
  try {
    await mkdir(join(work, 'frames'));
    await sheet.setContent('<style>* { margin: 0; } svg { display: block; }</style><main></main>');
    for (const [index, frame] of frames.entries()) {
      await sheet.evaluate((picture) => { document.querySelector('main').innerHTML = picture; }, frame);
      await writeFile(join(work, 'frames', `${String(index).padStart(5, '0')}.png`), await sheet.screenshot({ type: 'png' }));
    }
    execFileSync('xcrun', ['swift', join(root, 'scripts/encode-video.swift'), join(work, 'frames'), '30', '3000000', join(work, 'clip.mp4')], { stdio: ['ignore', 'inherit', 'ignore'] });
    await mkdir(dirname(known), { recursive: true });
    await copyFile(join(work, 'clip.mp4'), known);
    return await readFile(known);
  } finally {
    await sheet.close();
    await rm(work, { recursive: true, force: true });
  }
}
// What Ines and Sam have on their computers, made once for light and dark.
export const photo = async () => ({ name: 'last-year.png', type: 'image/png', bytes: await png(browser, HAUL, 1), picture: await png(browser, HAUL, 0.4) });
let kept;
const files = async () => ({
  photo: await photo(),
  clip: { name: 'cleanup.mp4', type: 'video/mp4', bytes: await film(), picture: await png(browser, walking(1), 0.4) },
});

// --- The film ---
// Maya's window is the big one, and Sam's and Ines's sit beside it.
const BIG = { width: 700, height: 579 };
const SMALL = { width: 660, height: 462 };
const ALONE = { x: 800, y: 46, width: 950 };
const LEFT = { x: 516, y: 46, width: 950 };
const SIDE = [{ x: 1289, y: 46, width: 540 }, { x: 1289, y: 454, width: 540 }];
const EDITOR = '.doc-page__editor';
const part = (n) => `${EDITOR} > h2:nth-of-type(${n})`;
// Names stay up while someone writes: here that would depend on how long each
// picture takes. A playing video hides its buttons, and there's room to scroll.
const STYLE = `.live-cursor__name { animation: none; transition: opacity .1s; } .is-still .live-cursor__name { opacity: 0; }
  .is-playing video::-webkit-media-controls { opacity: 0; } .doc-wordcount { display: none; } .ProseMirror { padding-bottom: 420px !important; }`;

export async function live(scheme) {
  await begin(browser, scheme);
  const { photo, clip } = await (kept ??= files());
  const folder = await mkdtemp(join(tmpdir(), 'team-pictures-'));
  return withLive(async () => {
    putDocument(NOTES, leaflet('Cleanup day plan',
      p('Saturday, from the north steps to the southern cove.'),
      h('Who does what'), p(''),
      h('What to bring'), ul('Boots'),
      h('How last year looked'), p(''),
      h('Spread the word'), p(''), p('')), { updatedAt: minutesAgo(5) });
    const window = (page, did, at, size, place) => {
      const { displayName, avatar } = TEAM[did];
      return new Take(page, at, size, { folder, who: { name: displayName.split(' ')[0], avatar }, place: [place] });
    };
    const page = await openDocument(scheme, NOTES, { size: BIG, sharp: 2, people: TEAM });
    const maya = window(page, ALICE, 0, BIG, ALONE);
    const { say, until } = captions();
    await maya.picture();

    // Maya adds the other two.
    say('Bring in your team', 0.1);
    maya.wait(0.3);
    await maya.move('.doc-bar__share[data-action="share"]', { over: 0.7, x: 0.5 });
    await maya.click();
    await maya.look('[data-share-add]', { width: 520, y: 0.5, over: 0.7 });
    await maya.move('[data-share-handle]', { over: 0.55 });
    await maya.click({ settle: 150 });
    await maya.type('sam.example', { each: 0.055 });
    const added = async (handle) => {
      await page.waitForSelector(`[data-share-dialog][open] .share-people .share-person:has-text("${handle}") img`, { timeout: 20000 });
      await steady(page);
    };
    await maya.move('[data-share-add] button[type="submit"]', { over: 0.4, x: 0.5 });
    await maya.click({ act: async () => {
      const { x, y } = maya.where();
      await page.mouse.click(x, y);
      // Adding the first person gives the document a new address.
      await page.waitForURL('**/app/shared/**', { timeout: 20000 });
      await added('sam.example');
    }, settle: 700, fade: 0.25 });
    await maya.move('[data-share-handle]', { over: 0.4 });
    await maya.click({ settle: 150 });
    await maya.type('ines.example', { each: 0.045 });
    maya.wait(0.1);
    maya.hide();
    await page.keyboard.press('Enter');
    await added('ines.example');
    await page.waitForTimeout(700);
    await maya.picture(0.25);
    await maya.look('.share-people', { width: 476, y: 1.5, over: 0.5 });
    maya.wait(0.45);
    await maya.move('[data-share-people] .share-dialog__copy', { over: 0.45 });
    await maya.click({ settle: 400 });
    const address = await page.evaluate(() => navigator.clipboard.readText());
    maya.wait(0.25);
    await maya.move('[data-share-dialog] .share-dialog__footer .button--primary', { over: 0.45, x: 0.5 });
    maya.away(0.7, maya.clock - 0.1);
    await maya.click({ settle: 300 });

    // Sam and Ines open the link.
    const others = [];
    for (const [index, did] of [BOB, CAROL].entries()) {
      const theirs = await visit(did, new URL(address).pathname, scheme, { size: SMALL, sharp: 2, people: TEAM });
      const take = window(theirs, did, maya.clock, SMALL, { ...SIDE[index], x: 1960 });
      take.hidden.push({ from: -1 });
      others.push(take);
    }
    const [sam, ines] = others;
    const all = [maya, sam, ines];
    const pause = (seconds) => all.forEach((take) => take.wait(seconds));
    const still = (on) => Promise.all(all.map((take) => take.page.evaluate((yes) => { document.body.classList.toggle('is-still', yes); }, on)));
    const settled = (time = 500) => page.waitForTimeout(time);
    for (const take of all) {
      await take.page.addStyleTag({ content: STYLE });
      await take.page.waitForFunction(() => document.querySelectorAll('.live-face img').length === 2);
    }
    await still(true);
    await settled(800);
    const words = (one) => one.locator(EDITOR).evaluate((editor) => {
      const copy = editor.cloneNode(true);
      copy.querySelectorAll('.live-cursor').forEach((mark) => mark.remove());
      return [...copy.querySelectorAll('h1, h2, p, th, td')].map((line) => line.textContent).join('\n');
    });
    const same = async () => {
      for (const began = Date.now(); Date.now() - began < 8000;) {
        if (new Set(await Promise.all(all.map((take) => words(take.page)))).size === 1) return;
        await page.waitForTimeout(25);
      }
      throw new Error('The three windows never had the same words');
    };
    // Every window has it, whatever it is.
    const appears = (check, arg) => Promise.all(all.map((take) => take.page.waitForFunction(check, arg, { timeout: 15000 })));
    // Scrolls until something is `top` from the top of the window.
    const goTo = async (take, selector, top, over = 0.8) => {
      const { y } = await take.box(selector);
      const room = await take.page.evaluate(() => { const { scrollTop, scrollHeight, clientHeight } = document.documentElement; return [-scrollTop, scrollHeight - clientHeight - scrollTop]; });
      const by = Math.max(room[0], Math.min(room[1], y - top));
      if (Math.abs(by) > 2) await take.scroll('html', by, over);
    };
    // Several at once: each has its own clock, and they all end at the same time.
    const atOnce = async (...acts) => { for (const act of acts) await act(); await meet(all); };

    say('Everyone opens the same document', maya.clock);
    maya.go(LEFT, 0.9);
    others.forEach((take, index) => take.go(SIDE[index], 0.9, take.clock + 0.15 + index * 0.2));
    await meet(all, 0.25);
    pause(1.9);

    say('And writes at the same time', maya.clock);
    await atOnce(
      async () => endOf(maya, `${EDITOR} > p`, { over: 0.8 }),
      async () => { await goTo(sam, `${EDITOR} > ul`, 250); await sam.look(part(2), { width: 430, x: 0, y: 2.6, over: 0.7, at: sam.clock - 0.6 }); await endOf(sam, `${EDITOR} li p`, { over: 0.4 }); },
      async () => { await goTo(ines, part(3), 220); await ines.look(part(3), { width: 430, x: 0, y: 1.8, over: 0.7, at: ines.clock - 0.6 }); await ines.move(`${part(3)} + p`, { over: 0.4, x: 0.05 }); await ines.click({ settle: 100 }); },
    );
    await still(false);
    await settled(300);
    await together(all, [
      [maya, ' Low tide is at 7:31, so we start early.'],
      [sam, '\nMy van, for the heavy bags\nCoffee for everyone', 0.15],
      [ines, 'We filled 42 bags in one morning!\n', 0.35],
    ], same, { each: 0.075 });
    pause(0.35);

    say('Fill in a table together', maya.clock);
    await still(true);
    await settled(200);
    await atOnce(
      async () => { await sam.look(part(1), { width: 660, over: 0.6 }); await goTo(sam, part(1), 210, 0.6); await sam.move(`${part(1)} + p`, { over: 0.35, x: 0.05 }); await sam.click({ settle: 100 }); },
      async () => { await ines.look(part(1), { width: 660, over: 0.6 }); await goTo(ines, part(1), 180, 0.7); },
    );
    await sam.type('/table', { each: 0.05 });
    sam.wait(0.4);
    await sam.press('Enter', { after: 0.1 });
    await sam.move('[aria-label="3 by 4 table"]', { over: 0.6, x: 0.5, y: 0.5 });
    sam.wait(0.1);
    await sam.click();
    await appears((editor) => document.querySelectorAll(`${editor} tr`).length === 4, EDITOR);
    await settled(300);
    await meet(all, 0.2);
    const row = (n) => `${EDITOR} tr:nth-child(${n})`;
    await sam.look(row(2), { width: 500, x: 0, over: 0.8 });
    await atOnce(
      async () => { await maya.move(`${row(3)} td`, { over: 0.55, x: 0.3 }); await maya.click({ settle: 100 }); },
      async () => { await ines.look(row(4), { width: 500, x: 0, over: 0.8 }); await ines.move(`${row(4)} td`, { over: 0.6, x: 0.3 }); await ines.click({ settle: 100 }); },
    );
    await still(false);
    // Sam's Tab goes on from the last heading to the first row.
    for (const take of [sam, ines]) await take.look(row(take === sam ? 2 : 4), { width: 500, x: 1, over: 0.9, at: maya.clock + 1.9 });
    await together(all, [
      [sam, 'Who\tJob\tWhere\tSam\tDrive the van\tCar park'],
      [maya, 'Maya\tWelcome everyone\tNorth steps', 0.3],
      [ines, 'Ines\tWeigh the bags\tSouthern cove', 0.5],
    ], same, { each: 0.075 });
    pause(0.5);

    say('Drop in photos', maya.clock);
    // The upload waits, so the others can be seen waiting for it.
    let arrive;
    const upload = async (take) => {
      const held = new Promise((resolve) => { arrive = resolve; });
      await take.page.route('**/com.atproto.repo.uploadBlob', async (route) => { await held; await route.fallback(); }, { times: 1 });
    };
    await still(true);
    await settled(200);
    await sam.look(row(2), { width: 660, x: 0.5, over: 0.8 });
    await atOnce(
      async () => { await goTo(maya, part(2), 150, 0.8); await endOf(maya, `${EDITOR} li:last-child p`, { over: 0.4 }); },
      async () => { await ines.look(part(3), { width: 660, over: 0.7 }); await goTo(ines, part(3), 140, 0.8); },
    );
    await still(false);
    // A new line moves what's under it, so it comes before Ines aims.
    await maya.press('Enter', { settle: 100, after: 0 });
    await same();
    await meet(all);
    await upload(ines);
    await together(all, [
      [ines, await ines.bring(`${part(3)} + p`, photo)],
      [maya, 'Gloves, forty pairs', 0.2],
    ], same, { each: 0.075 });
    await settled(300);
    await meet(all);
    pause(0.4);
    arrive();
    await appears((editor) => document.querySelector(`${editor} .doc-atom--image img`)?.naturalWidth > 1, EDITOR);
    await settled();
    await meet(all, 0.3);
    pause(0.2);
    await goTo(maya, part(3), 130, 0.7);
    await meet(all);
    pause(1);
    const poster = maya.clock - 0.3;

    say('Add videos, and play them', maya.clock);
    await still(true);
    await settled(200);
    const empty = `${EDITOR} .doc-atom--image + p`;
    const described = `${EDITOR} .doc-atom--image input`;
    await sam.look(empty, { width: 660, over: 0.5 });
    await atOnce(
      async () => { await goTo(sam, empty, 230, 0.9); },
      async () => { await goTo(maya, empty, 330, 0.9); },
      async () => { await goTo(ines, described, 330, 0.5); await ines.move(described, { over: 0.4 }); await ines.click({ settle: 100 }); },
    );
    await upload(sam);
    await together(all, [
      [sam, await sam.bring(empty, clip, { x: 0.4, over: 0.9 })],
      [ines, 'Sam and Ines beside 42 bags of litter', 0.1],
    ], same, { each: 0.045 });
    arrive();
    const movie = `${EDITOR} .doc-atom--video video`;
    await appears((video) => document.querySelector(video)?.readyState >= 2, movie);
    await settled(900);
    await meet(all, 0.3);
    await ines.press('Tab', { after: 0 });
    // Low enough that what's under it, where the post will be, is out of sight.
    await goTo(maya, movie, 230, 0.6);

    // Maya plays it, at the film's own speed: it's moved along between pictures.
    await maya.move(movie, { over: 0.45, x: 0.045, y: 0.86 });
    maya.wait(0.1);
    maya.clicks.push(maya.clock);
    const playing = maya.clock;
    maya.hide();
    await together([maya], [[maya, { at: 0.05, until: 3.3, act: (seconds) => page.locator(movie).evaluate((video, to) => new Promise((resolve) => {
      document.body.classList.add('is-playing');
      video.addEventListener('seeked', () => requestAnimationFrame(() => requestAnimationFrame(resolve)), { once: true });
      video.currentTime = to + 0.01;
    }), seconds) }]], async () => {}, { tick: 1 / 24 });

    // Sam adds a post while it plays, and Ines a button under that.
    sam.clock = playing - 0.3;
    await goTo(sam, part(4), 130, 0.9);
    await sam.move(`${part(4)} + p`, { over: 0.4, x: 0.05 });
    await sam.click({ settle: 100 });
    sam.wait(0.15);
    sam.hide();
    // It loads in each window once it's on screen there.
    const loaded = async (take) => {
      await take.page.waitForFunction((post) => document.querySelector(post)?.getBoundingClientRect().height > 300, `${EDITOR} .prose-bsky-embed__frame`, { timeout: 15000 });
      await take.page.waitForTimeout(600);
    };
    await paste(sam.page, LINKS.bluesky);
    await loaded(sam);
    await sam.picture(0.3);
    say('Posts and buttons, too', sam.clock - 0.1);
    const post = `${EDITOR} .doc-atom--bsky_post`;
    const button = `${EDITOR} .doc-atom--button`;
    for (const take of [ines, maya]) {
      await take.page.locator(post).evaluate((it) => { const { scrollTop } = document.documentElement; it.scrollIntoView(); window.before = scrollTop; });
      await loaded(take);
      await take.page.evaluate(() => window.scrollTo(0, window.before));
    }
    // Nobody sees it before Sam does.
    ines.clock = sam.clock + 0.2;
    await goTo(ines, `${post} + p`, 250, 1);
    await ines.move(`${post} + p`, { over: 0.35, x: 0.05 });
    await ines.click({ settle: 100 });
    await goTo(maya, part(4), 120, 0.9);
    await ines.type('/button', { each: 0.05 });
    ines.wait(0.3);
    await ines.press('Enter', { after: 0.15 });
    await ines.look(button, { width: 520, x: 0.4, over: 0.6 });
    await ines.type('Sign up to help', { each: 0.055 });
    await ines.press('Tab', { after: 0.1 });
    await ines.type('coastwatch.example', { each: 0.04 });
    await ines.press('Tab', { after: 0.1 });
    await appears((selector) => document.querySelector(selector)?.textContent.includes('Sign up to help'), button);
    await settled(200);
    await meet([maya, ines]);
    await goTo(maya, button, 330, 0.7);
    maya.wait(0.6);
    ines.clock = maya.clock;
    // The clip is out of sight now.
    await page.evaluate(() => { document.body.classList.remove('is-playing'); document.querySelector('video').currentTime = 0; });

    // Sam goes back up, and changes something Maya wrote.
    say('Change each other’s words', maya.clock);
    sam.clock = Math.max(sam.clock, maya.clock);
    await sam.page.evaluate(() => window.scrollTo(0, 0));
    const first = `${EDITOR} > p`;
    await sam.page.waitForTimeout(300);
    await sam.picture(0.35);
    await sam.look(first, { width: 480, x: 0.6, over: 0.8 });
    await maya.page.evaluate(() => window.scrollTo(0, 0));
    await maya.page.waitForTimeout(200);
    await maya.picture(0.35);
    await still(false);
    const word = await sam.words(first, 'early');
    await sam.drag(word, word, 0.4);
    await settled(400);
    await meet(all);
    await together(all, [[sam, 'at six', 0.2]], same, { each: 0.08 });
    pause(1);

    // The finished plan, from top to bottom.
    say('One plan, made by the whole team', maya.clock);
    await still(true);
    await settled(200);
    await meet(all, 0.2);
    maya.go(ALONE, 0.9, maya.clock + 0.1);
    others.forEach((take, index) => take.go({ x: 1960 }, 0.8, take.clock + index * 0.1));
    maya.wait(0.8);
    await goTo(maya, part(3), 130, 1);
    maya.wait(0.35);
    await goTo(maya, movie, 140, 0.8);
    maya.wait(0.35);
    await goTo(maya, button, 360, 1);
    maya.wait(0.9);
    const end = maya.clock;
    await Promise.all(all.map((take) => take.page.close()));
    return { takes: [all], words: until(end), length: end, still: poster, least: 30, most: 47, folder };
  }, []).catch(async (error) => { await rm(folder, { recursive: true, force: true }); throw error; });
}
