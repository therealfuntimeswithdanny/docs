import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALICE, browser, close, db, key, open, origin } from '../test/browser/harness.mjs';

// Makes the video about logic on the site's pages, in light and dark, from the
// real app: it uses the form editor and the page people answer on, with the
// browser tests' pretend PDS behind them. It needs a Mac, for its video encoder.
//
//   npm run logic-video            both
//   npm run logic-video -- dark    one of them
//   npm run logic-video -- light --stills 2,8,19   only those seconds, as PNGs
//
// The app is photographed each time something changes. Those pictures then go on
// a stage (stage() below) that adds the cursor, the zooms and the captions, and
// is drawn frame by frame, so the timing never depends on how fast this ran.
// Writes public/videos/logic-<scheme>.mp4, and a still of each to
// public/screenshots/forms-logic-<scheme>.png.

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const stills = args.includes('--stills') ? args[args.indexOf('--stills') + 1].split(',').map(Number) : undefined;
const schemes = ['light', 'dark'].filter((scheme) => args.includes(scheme));
const FPS = 30;
const BITS = 800_000;
const SIZE = { width: 1280, height: 800 };
// Captions have a band of their own, so they never cover the app.
const BAND = 96;
const EDITOR = { width: SIZE.width, height: SIZE.height - BAND };
const PHONE = { width: 400, height: 460 };

const D = 'cc.coffeencode.drive.form';
const R = 'cc.coffeencode.drive.formResponse';
const SET = 'cc.coffeencode.docs.settings';
const FORM = '3laaaaaaaaaaa';
const now = '2026-12-20T10:00:00.000Z';
const listen = { id: 'listen', match: 'all', when: [{ question: 'role', op: 'any', options: ['listen'] }], then: 'go', page: 'seat' };
const form = {
  $type: D, createdAt: now, updatedAt: now, title: 'Community meetup', description: 'Tell us how you’re joining.',
  items: [
    { id: 'role', type: 'choice', title: 'Are you coming to speak or to listen?', required: true, options: ['Speak', 'Listen'], optionIds: ['speak', 'listen'] },
    { id: 'talk', type: 'section', title: 'Your talk' },
    { id: 'topic', type: 'short', title: 'What is your talk called?' },
    { id: 'seat', type: 'section', title: 'Your seat' },
    { id: 'guests', type: 'choice', title: 'Are you bringing anyone?', options: ['Just me', 'One friend'] },
  ],
  settings: {
    accepting: true, limitOne: true, allowEdit: false, closedMessage: '', confirmation: '',
    logic: { rules: [listen], after: [{ from: 'talk', ending: 'speaker' }, { from: 'seat', ending: 'listener' }] },
    endings: [
      { id: 'speaker', heading: 'Thanks for offering to speak!', message: 'We’ll be in touch about the schedule.' },
      { id: 'listener', heading: 'Your seat is saved', message: 'See you there.', confetti: true },
    ],
  },
};

// One page of the app, photographed as it's used. `clock` is the time in the
// video, in seconds, and what happens in it takes as long as it says.
class Take {
  constructor(page, size, at) {
    Object.assign(this, { page, size, clock: at, pictures: [], cursor: [{ at, x: size.width * 0.5, y: size.height * 0.92 }], clicks: [], camera: [{ at, x: 0, y: 0, width: size.width, over: 0 }] });
  }

  async picture() {
    this.pictures.push({ at: this.clock, src: (await this.page.screenshot({ type: 'png' })).toString('base64') });
  }

  wait(seconds) { this.clock += seconds; }

  async move(selector, over = 0.7) {
    const target = this.page.locator(selector).first();
    const box = await target.boundingBox();
    // A little off the middle, as people do, and on the box of a wide choice.
    const x = box.x + Math.min(box.width * 0.55, 90);
    const y = box.y + box.height * 0.6;
    this.cursor.push({ at: this.clock, ...this.where() }, { at: this.clock + over, x, y });
    this.clock += over;
    await this.page.mouse.move(x, y);
    await this.page.waitForTimeout(220);
    await this.picture();
  }

  where() { const { x, y } = this.cursor.at(-1); return { x, y }; }

  // `on` is what was clicked. When clicking it moves it, the cursor and the
  // camera go with it, so what someone is looking at stays where it was.
  async click({ act, on } = {}) {
    this.wait(0.12);
    this.clicks.push(this.clock);
    const { x, y } = this.where();
    const place = async () => (on ? this.page.locator(on).first().boundingBox() : { x: 0, y: 0 });
    const before = await place();
    if (act) await act(); else await this.page.mouse.click(x, y);
    await this.page.waitForTimeout(320);
    this.wait(0.08);
    const after = await place();
    const [across, down] = [after.x - before.x, after.y - before.y];
    if (across || down) {
      this.cursor.push({ at: this.clock, x, y }, { at: this.clock + 0.12, x: x + across, y: y + down });
      const { x: left, y: up, width } = this.camera.at(-1);
      this.look(left + across, up + down, width, 0.12);
      await this.page.mouse.move(x + across, y + down);
      await this.page.waitForTimeout(150);
    }
    await this.picture();
  }

  async type(text, each = 0.06) {
    for (const letter of text) {
      await this.page.keyboard.type(letter);
      this.wait(each);
      await this.picture();
    }
  }

  // Zooms to part of the page, in its own pixels.
  look(x, y, width, over = 0.9, at = this.clock) { this.camera.push({ at, x, y, width, over }); }
}

const words = [];
const say = (text, from, to) => words.push({ text, from, to });

async function record(scheme) {
  words.length = 0;
  for (const [id] of db.space) if (id.includes(`|${R}|`)) db.space.delete(id);
  db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: scheme, features: ['forms', 'formLogic'], updatedAt: now });
  db.space.set(key(ALICE, D, FORM), structuredClone(form));
  const look = { deviceScaleFactor: 2, colorScheme: scheme };

  // --- Making the rule ---
  // Enough pixels for the closest zoom.
  const page = await open(ALICE, { ...look, deviceScaleFactor: 3, viewport: EDITOR });
  await page.goto(`${origin}/app/forms/${FORM}`);
  await page.waitForSelector('.form-item');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  const card = await page.locator('[data-item="role"]').boundingBox();
  const edit = new Take(page, EDITOR, 0);
  await edit.picture();
  edit.wait(0.7);
  say('Any question can have logic', 0.2, 2.9);
  edit.look(card.x - 40, card.y - 30, card.width + 80, 1.1);
  await edit.move('[data-item="role"] [data-item-logic]', 1.2);
  edit.wait(0.2);
  await edit.click({ on: '[data-item="role"] [data-item-logic]' });
  edit.wait(0.25);
  await page.waitForSelector('.logic-rule.is-open');
  const rule = '.logic-rule.is-open';
  // Fills the picture with the panel, from the top of one part of the rule.
  const panel = async (selector, over) => {
    const box = await page.locator(`${rule} ${selector}`).first().boundingBox();
    edit.look(EDITOR.width - 452, box.y - 34, 452, over);
  };
  await panel('[data-condition="0"]', 1);
  edit.wait(0.6);
  say('If they choose Speak…', 3.1, 0);
  await edit.move(`${rule} .logic-options label:has-text("Speak")`, 0.8);
  await edit.click({ on: `${rule} .logic-options` });
  edit.wait(0.7);
  await panel('.logic-options', 0.8);
  await edit.move(`${rule} [data-logic-target]`, 0.9);
  words.at(-1).to = edit.clock;
  say('…take them to Your talk', edit.clock, edit.clock + 2.9);
  await edit.click({
    on: `${rule} [data-logic-target]`,
    act: async () => {
      await page.focus(`${rule} [data-logic-target]`);
      await page.selectOption(`${rule} [data-logic-target]`, 'p:talk');
    },
  });
  edit.wait(1.2);
  await edit.move(`${rule} [data-logic-done]`, 0.6);
  await edit.click();
  // Back to the question, which now says what it does.
  const after = await page.locator('[data-item="role"]').boundingBox();
  const wide = after.width + 60;
  edit.look(after.x - 30, after.y + after.height - (wide * EDITOR.height) / EDITOR.width + 24, wide, 1);
  edit.wait(0.6);
  words.at(-1).to = edit.clock;
  say('Rules read like sentences', edit.clock + 0.2, edit.clock + 2.3);
  edit.wait(2.4);
  const answering = edit.clock;

  // --- Two people answering ---
  await page.waitForTimeout(2500);
  await page.click('[data-form-send]');
  await page.click('[data-send-publish]');
  await page.waitForSelector('[data-send-published]:not([hidden])');
  await page.close();
  const people = [];
  for (const [name, start] of [['ada', 0], ['sam', 0.35]]) {
    const phone = await open(ALICE, { ...look, viewport: PHONE });
    await phone.addInitScript((handle) => localStorage.setItem('fake-handle', handle), `${name}.example`);
    await phone.goto(`${origin}/app/forms/${ALICE}/${FORM}`);
    await phone.waitForSelector('.form-option');
    // Room to scroll any page to its top.
    await phone.addStyleTag({ content: 'body { padding-bottom: 600px; }' });
    await phone.evaluate(() => document.fonts.ready);
    await phone.waitForTimeout(500);
    people.push(new Take(phone, PHONE, answering + start));
  }
  const [ada, sam] = people;
  say('Two people open the same form', answering + 0.1, answering + 2.7);
  // To the top of the page they're on, past who's answering.
  const down = (take) => take.page.evaluate(() => {
    const first = document.querySelector('.form-card--section') ?? document.querySelector('.form-card--head');
    window.scrollTo(0, first.getBoundingClientRect().top + scrollY - 14);
  });
  const answer = async (take, option, then) => {
    await down(take);
    await take.picture();
    take.wait(0.8);
    await take.move(`.form-option:has-text("${option}")`, 0.8);
    await take.click();
    take.wait(0.25);
    await take.move('[data-fill-next]', 0.6);
    await take.click({ act: async () => { await take.page.click('[data-fill-next]'); await take.page.waitForSelector(then); await down(take); } });
    take.wait(0.5);
  };
  const finish = async (take) => {
    await take.move('[data-fill-next]', 0.6);
    await take.click({
      act: async () => {
        await take.page.click('[data-fill-next]');
        await take.page.waitForSelector('[data-fill-next]', { state: 'detached' });
        await down(take);
      },
    });
  };
  await answer(ada, 'Speak', '#q-topic');
  await ada.move('#q-topic', 0.5);
  await ada.click();
  await ada.type('Bees in the city');
  ada.wait(0.6);
  // Both people on their own pages says the most in one picture.
  const still = ada.clock - 0.1;
  await finish(ada);
  await answer(sam, 'Listen', '.form-option:has-text("Just me")');
  await sam.move('.form-option:has-text("One friend")', 0.6);
  await sam.click();
  sam.wait(0.9);
  await finish(sam);
  // The confetti, as fast as it can be photographed.
  const began = Date.now();
  while (Date.now() - began < 2600) {
    sam.pictures.push({ at: sam.clock + (Date.now() - began) / 1000, src: (await sam.page.screenshot({ type: 'png' })).toString('base64') });
  }
  const ended = Math.max(ada.clock, sam.clock);
  say('Their answers take them to different pages', answering + 2.9, ended - 0.5);
  say('One form. Everyone gets their own path.', ended - 0.3, ended + 3.2);
  await Promise.all(people.map(({ page: phone }) => phone.close()));
  const plain = ({ pictures, cursor, clicks, camera, size }) => ({ pictures, cursor, clicks, camera, size });
  return { edit: plain(edit), people: people.map(plain), answering, still, length: ended + 3.4, words: structuredClone(words) };
}

// Runs in a page of its own: returns a function that draws any moment.
function stage({ film, scheme, size, band }) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, size);
  document.body.append(canvas);
  const paint = canvas.getContext('2d');
  paint.imageSmoothingQuality = 'high';
  const dark = scheme === 'dark';
  const colors = dark ? { back: '#17141f', edge: '#3d3650', words: '#f3effb' } : { back: '#eeeaf8', edge: '#d5cdea', words: '#2b2140' };
  const clamp = (n) => Math.max(0, Math.min(1, n));
  const ease = (n) => (n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2);
  const mix = (a, b, n) => a + (b - a) * n;

  const kept = new Map();
  const load = async (picture) => {
    if (!kept.has(picture)) {
      const bytes = Uint8Array.from(atob(picture.src), (letter) => letter.charCodeAt(0));
      kept.set(picture, createImageBitmap(new Blob([bytes], { type: 'image/png' })));
      for (const [old, bitmap] of [...kept].slice(0, -8)) { kept.delete(old); void bitmap.then((b) => b.close()); }
    }
    return kept.get(picture);
  };
  const cursorAt = (take, time) => {
    const next = take.cursor.findIndex(({ at }) => at > time);
    if (next === -1) return take.cursor.at(-1);
    const [from, to] = [take.cursor[Math.max(0, next - 1)], take.cursor[next]];
    const n = ease(clamp((time - from.at) / (to.at - from.at || 1)));
    // A slight arc looks like a hand.
    return { x: mix(from.x, to.x, n), y: mix(from.y, to.y, n) - Math.sin(n * Math.PI) * Math.hypot(to.x - from.x, to.y - from.y) * 0.04 };
  };
  const cameraAt = (take, time) => {
    let view = take.camera[0];
    for (const shot of take.camera.slice(1)) {
      if (shot.at > time) break;
      const n = ease(clamp((time - shot.at) / shot.over));
      const width = Math.exp(mix(Math.log(view.width), Math.log(shot.width), n));
      view = { x: mix(view.x, shot.x, n), y: mix(view.y, shot.y, n), width };
    }
    return view;
  };
  const arrow = new Path2D('M0 0 L0 19 L4.6 14.8 L7.6 21.6 L10.8 20.2 L7.9 13.6 L14 13.6 Z');

  // One page of the app, in a rectangle.
  const drawTake = async (take, time, [x, y, width, height], radius) => {
    const view = cameraAt(take, time);
    const scale = width / view.width;
    paint.save();
    paint.beginPath();
    paint.roundRect(x, y, width, height, radius);
    paint.clip();
    paint.translate(x - view.x * scale, y - view.y * scale);
    paint.scale(scale, scale);
    const last = take.pictures.findLastIndex(({ at }) => at <= time);
    const current = take.pictures[Math.max(0, last)];
    // Changes fade in over a moment rather than jumping.
    const n = clamp((time - current.at) / 0.12);
    if (n < 1 && last > 0) paint.drawImage(await load(take.pictures[last - 1]), 0, 0, take.size.width, take.size.height);
    paint.globalAlpha = last > 0 ? n : 1;
    paint.drawImage(await load(current), 0, 0, take.size.width, take.size.height);
    paint.globalAlpha = 1;
    const spot = cursorAt(take, time);
    for (const at of take.clicks) {
      const age = (time - at) / 0.45;
      if (age < 0 || age > 1) continue;
      paint.beginPath();
      paint.arc(spot.x, spot.y, (6 + 22 * age) / scale ** 0.5, 0, Math.PI * 2);
      paint.fillStyle = `rgba(150, 110, 230, ${0.45 * (1 - age)})`;
      paint.fill();
    }
    const pressed = take.clicks.some((at) => time >= at - 0.06 && time < at + 0.1);
    paint.translate(spot.x, spot.y);
    // The cursor grows less than the page does.
    const grow = (1.5 / scale ** 0.45) * (pressed ? 0.88 : 1);
    paint.scale(grow, grow);
    paint.shadowColor = 'rgba(0, 0, 0, .35)';
    paint.shadowBlur = 5;
    paint.shadowOffsetY = 2;
    paint.fillStyle = '#111';
    paint.fill(arrow);
    paint.shadowColor = 'transparent';
    paint.lineWidth = 1.6;
    paint.lineJoin = 'round';
    paint.strokeStyle = '#fff';
    paint.stroke(arrow);
    paint.restore();
  };

  const area = { width: size.width, height: size.height - band };
  const drawPeople = async (time) => {
    const top = 26;
    const height = area.height - top;
    const [first] = film.people;
    const width = (height * first.size.width) / first.size.height;
    const gap = 44;
    const left = (size.width - width * 2 - gap) / 2;
    for (const [index, take] of film.people.entries()) {
      const box = [left + index * (width + gap), top, width, height];
      await drawTake(take, time, box, 20);
      paint.beginPath();
      paint.roundRect(...box, 20);
      paint.lineWidth = 2;
      paint.strokeStyle = colors.edge;
      paint.stroke();
    }
  };

  const drawAt = async (time) => {
    paint.globalAlpha = 1;
    paint.fillStyle = colors.back;
    paint.fillRect(0, 0, size.width, size.height);
    // One scene fades into the other.
    const n = clamp((time - film.answering + 0.25) / 0.5);
    if (n < 1) await drawTake(film.edit, time, [0, 0, area.width, area.height], 0);
    if (n > 0) {
      const under = n < 1 ? await createImageBitmap(canvas) : undefined;
      paint.fillStyle = colors.back;
      paint.fillRect(0, 0, size.width, size.height);
      await drawPeople(time);
      if (under) { paint.globalAlpha = 1 - n; paint.drawImage(under, 0, 0); paint.globalAlpha = 1; under.close(); }
    }
    paint.fillStyle = colors.back;
    paint.fillRect(0, area.height, size.width, band);
    paint.font = '700 42px Lato';
    paint.textAlign = 'center';
    paint.textBaseline = 'middle';
    paint.fillStyle = colors.words;
    for (const { text, from, to } of film.words) {
      const shown = Math.min(clamp((time - from) / 0.25), clamp((to - time) / 0.2));
      if (shown <= 0) continue;
      paint.globalAlpha = shown;
      paint.fillText(text, size.width / 2, area.height + band / 2 + (1 - shown) * 8);
    }
    paint.globalAlpha = 1;
  };
  return async (time) => {
    await drawAt(time);
    // The end fades into the start, since it plays over and over.
    const n = clamp((time - film.length + 0.4) / 0.4);
    if (n > 0) {
      const under = await createImageBitmap(canvas);
      await drawAt(0);
      paint.globalAlpha = 1 - n;
      paint.drawImage(under, 0, 0);
      under.close();
    }
    return canvas.toDataURL('image/png').split(',')[1];
  };
}

const work = await mkdtemp(join(tmpdir(), 'logic-video-'));
try {
  for (const scheme of schemes.length ? schemes : ['light', 'dark']) {
    const film = await record(scheme);
    console.log(`${scheme}: ${film.length.toFixed(1)} seconds, ${film.edit.pictures.length + film.people.reduce((sum, take) => sum + take.pictures.length, 0)} pictures of the app`);
    const page = await browser.newPage({ viewport: SIZE });
    await page.goto(`${origin}/app/login`);
    await page.setContent('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@700&display=block"><p style="font: 700 42px Lato">.</p>');
    await page.evaluate(() => document.fonts.load('700 42px Lato'));
    await page.evaluate(`window.draw = (${stage})(${JSON.stringify({ film, scheme, size: SIZE, band: BAND })})`);
    const draw = async (time, file) => writeFile(file, Buffer.from(await page.evaluate((at) => window.draw(at), time), 'base64'));
    if (stills) {
      for (const time of stills) await draw(time, join(root, `test/browser/.out/screenshots/video-${scheme}-${String(time).padStart(4, '0')}.png`));
      continue;
    }
    const frames = join(work, scheme);
    await mkdir(frames);
    const count = Math.round(film.length * FPS);
    for (let index = 0; index < count; index += 1) await draw(index / FPS, join(frames, `${String(index).padStart(5, '0')}.png`));
    await mkdir(join(root, 'public/videos'), { recursive: true });
    // The encoder leaves files of its own beside what it writes.
    const made = join(work, `${scheme}.mp4`);
    execFileSync('xcrun', ['swift', join(root, 'scripts/encode-video.swift'), frames, String(FPS), String(BITS), made], { stdio: ['ignore', 'inherit', 'ignore'] });
    await copyFile(made, join(root, `public/videos/logic-${scheme}.mp4`));
    await copyFile(join(frames, `${String(Math.round(film.still * FPS)).padStart(5, '0')}.png`), join(root, `public/screenshots/forms-logic-${scheme}.png`));
    await page.close();
  }
} finally {
  await rm(work, { recursive: true, force: true });
  await close();
}

// The site's pages ask for the videos and stills by version.
if (!stills) execFileSync('node', ['scripts/image-urls.mjs'], { cwd: root, stdio: 'inherit' });
