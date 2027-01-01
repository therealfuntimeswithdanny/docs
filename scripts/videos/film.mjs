import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, origin } from '../../test/browser/harness.mjs';

// The look all the videos on the site share: the app is a window on its own
// color, the camera goes in on what's happening, and a caption under it says
// what that is. A page as narrow as a phone is drawn as one, tapped rather than
// clicked.
//
// A Take is one page of the real app, photographed each time something
// changes, with the moves of the cursor and the camera written down beside the
// pictures. The stage (at the end) then draws any moment from those, so a
// video's timing never depends on how fast it was made. It needs a Mac, for
// its video encoder.

const root = fileURLToPath(new URL('../../', import.meta.url));
export const FPS = 60;
export const SIZE = { width: 1600, height: 1000 };
export const WINDOW = { width: 1120, height: 640 };
export const PHONE = { width: 330, height: 532 };
const BITS = 1_500_000;
// In seconds. A film can ask for longer, up to MOST.
const LENGTH = [10, 15];
const MOST = 80;
const MOST_BYTES = 5_000_000;

// What differs between the sets: where the files go, and the colors.
const SETS = {
  docs: {
    video: 'docs-', still: 'docs-', ripple: '26, 115, 232', dim: '8, 24, 60',
    light: { back: '#1a73e8', shape: '#2b7eeb', words: '#ffffff', key: '#ffffff', keyEdge: '#a9c9f7', keyWords: '#174ea6', edge: 'rgba(12, 52, 120, .22)', shade: 'rgba(6, 34, 88, .5)' },
    dark: { back: '#12305f', shape: '#173a71', words: '#e6efff', key: '#e6efff', keyEdge: '#8fb1e8', keyWords: '#12305f', edge: 'rgba(255, 255, 255, .16)', shade: 'rgba(0, 0, 0, .55)' },
  },
  // scripts/screenshots.mjs has pictures called forms-<name> already.
  forms: {
    video: 'forms-', still: 'forms-video-', ripple: '114, 72, 185', dim: '30, 14, 62',
    light: { back: '#7248b9', shape: '#7f56c5', words: '#ffffff', key: '#ffffff', keyEdge: '#cdb8f0', keyWords: '#52308f', edge: 'rgba(48, 20, 98, .24)', shade: 'rgba(38, 14, 84, .5)' },
    dark: { back: '#35215f', shape: '#3f2a6e', words: '#f1e9ff', key: '#f1e9ff', keyEdge: '#b596e6', keyWords: '#35215f', edge: 'rgba(255, 255, 255, .16)', shade: 'rgba(0, 0, 0, .55)' },
  },
  // And ones called sheets-<name>.
  sheets: {
    video: 'sheets-', still: 'sheets-video-', ripple: '24, 128, 56', dim: '4, 40, 18',
    light: { back: '#188038', shape: '#239046', words: '#ffffff', key: '#ffffff', keyEdge: '#a8dab5', keyWords: '#0d652d', edge: 'rgba(4, 56, 22, .26)', shade: 'rgba(3, 48, 18, .5)' },
    dark: { back: '#12402a', shape: '#184d33', words: '#e6f7ea', key: '#e6f7ea', keyEdge: '#8fcfa3', keyWords: '#12402a', edge: 'rgba(255, 255, 255, .16)', shade: 'rgba(0, 0, 0, .55)' },
  },
  // And decks-<name>.
  decks: {
    video: 'decks-', still: 'decks-video-', ripple: '180, 48, 111', dim: '58, 10, 34',
    light: { back: '#b4306f', shape: '#c23f7e', words: '#ffffff', key: '#ffffff', keyEdge: '#efb6d0', keyWords: '#8a1f52', edge: 'rgba(92, 14, 52, .26)', shade: 'rgba(74, 8, 40, .5)' },
    dark: { back: '#4f1a35', shape: '#5e2341', words: '#ffe9f2', key: '#ffe9f2', keyEdge: '#e59bbd', keyWords: '#4f1a35', edge: 'rgba(255, 255, 255, .16)', shade: 'rgba(0, 0, 0, .55)' },
  },
};

// For a quick look at a few stills, whatever moves is photographed less often.
export const pace = { rough: false };

// A suite film goes from app to app, and each take says whose colors it has (`set`).
SETS.suite = {
  video: 'suite-', still: 'suite-video-', ripple: '120, 92, 10', dim: '12, 12, 14',
  light: { back: '#2f3033', shape: '#3a3b3f', words: '#ffffff', key: '#fdd663', keyEdge: '#c9a53c', keyWords: '#2f3033', edge: 'rgba(0, 0, 0, .3)', shade: 'rgba(0, 0, 0, .5)' },
  dark: { back: '#242529', shape: '#2e2f34', words: '#fff4d1', key: '#fdd663', keyEdge: '#b9973a', keyWords: '#242529', edge: 'rgba(255, 255, 255, .16)', shade: 'rgba(0, 0, 0, .55)' },
};

// Always the same "random" numbers, so a video comes out the same each time.
const numbers = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

export class Take {
  // `more`: whose window it is (`who`), where it sits (`place`, and see `go`),
  // whose colors it has if the film goes from app to app (`set`), and a folder to keep the pictures in, when there are too many to hold.
  constructor(page, at, size = WINDOW, more = {}) {
    Object.assign(this, {
      page, size, ...more, clock: at, from: at, pictures: [], clicks: [], hidden: [], carried: [], mates: [], random: numbers(7),
      cursor: [{ at, x: size.width * 0.62, y: size.height * 0.8 }],
      camera: [{ at, x: 0, y: 0, width: size.width, over: 0 }],
    });
  }

  // `fade` is how long it takes to replace the picture before it.
  async picture(fade = 0.12) {
    const at = this.clock;
    const bytes = await this.page.screenshot({ type: 'png', caret: 'initial' });
    if (!this.folder) { this.pictures.push({ at, fade, bytes }); return; }
    // The same as the last one: there's nothing new to show.
    const mark = createHash('sha256').update(bytes).digest('hex');
    if (mark === this.mark) return;
    this.mark = mark;
    const file = join(this.folder, `${mark}.png`);
    await writeFile(file, bytes);
    this.pictures.push({ at, fade, bytes: file });
  }

  // What others did in the same file since the last picture (mates.mjs), each
  // photographed when it happened. Before anything this page does itself, or
  // that would be in their pictures too early.
  async catchUp() {
    if (!this.mates.length) return;
    const now = this.clock;
    for (;;) {
      const mate = this.mates.filter(({ beats }) => beats.length && beats[0].at <= now).sort((a, b) => a.beats[0].at - b.beats[0].at)[0];
      if (!mate) break;
      const beat = mate.beats.shift();
      this.clock = Math.max(beat.at, this.pictures.at(-1)?.at ?? this.from);
      await beat.act();
      await this.picture(beat.fade ?? 0);
    }
    this.clock = now;
  }

  // The window itself moves or changes size: `x` is its middle, `y` its top.
  go(to, over = 0.8, at = this.clock) { this.place.push({ ...this.place.at(-1), ...to, at, over }); }

  // A file dragged in from outside, starting now. Returns what drops it, for
  // `together`, so others can write meanwhile.
  async bring(target, file, { over = 1, x = 0.75, y = 0.5 } = {}) {
    const box = await this.box(target);
    const to = { x: box.x + box.width * x, y: box.y + box.height * y };
    // From beyond the bottom right of what the camera shows.
    const view = this.camera.at(-1);
    this.show();
    const from = { x: view.x + view.width + 20, y: view.y + (view.width * this.size.height) / this.size.width };
    this.cursor.push({ at: this.clock, ...from }, { at: this.clock + over, ...to });
    this.carried.push({ from: this.clock, to: this.clock + over + 0.1, picture: file.picture });
    this.clicks.push(this.clock + over + 0.1);
    return { at: over + 0.1, act: () => this.page.evaluate(({ at, name, type, data }) => {
      const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([bytes], name, { type }));
      document.elementFromPoint(at.x, at.y).dispatchEvent(new DragEvent('drop', { dataTransfer, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }));
    }, { at: to, name: file.name, type: file.type, data: file.bytes.toString('base64') }) };
  }

  wait(seconds) { this.clock += seconds; }

  where() { const { x, y } = this.cursor.at(-1); return { x, y }; }

  async box(target) {
    if (typeof target !== 'string') return target;
    const box = await this.page.locator(target).first().boundingBox({ timeout: 8000 }).catch(() => undefined);
    if (box) return box;
    // What was there instead.
    const seen = join(fileURLToPath(new URL('../../', import.meta.url)), `test/browser/.out/lost-${process.pid}.png`);
    await this.page.screenshot({ path: seen });
    throw new Error(`Nothing on the page is ${target}: see ${seen}`);
  }

  // The cursor goes to something, a little off its middle, as people do.
  async move(target, { over = 0.65, x = 0.55, y = 0.6, most = 90 } = {}) {
    await this.catchUp();
    const box = await this.box(target);
    const to = { x: box.x + Math.min(box.width * x, most), y: box.y + box.height * y };
    this.show();
    this.cursor.push({ at: this.clock, ...this.where() }, { at: this.clock + over, ...to });
    this.clock += over;
    await this.catchUp();
    await this.page.mouse.move(to.x, to.y);
    await this.page.waitForTimeout(200);
    await this.picture();
  }

  async click({ act, settle = 320, fade = 0.12 } = {}) {
    this.wait(0.1);
    await this.catchUp();
    this.clicks.push(this.clock);
    const { x, y } = this.where();
    if (act) await act(); else await this.page.mouse.click(x, y);
    await this.page.waitForTimeout(settle);
    this.wait(0.08);
    await this.picture(fade);
  }

  // The cursor goes away while someone types, as it does on a Mac.
  hide() { if (!this.hidden.at(-1) || this.hidden.at(-1).to !== undefined) this.hidden.push({ from: this.clock }); }
  show() { const last = this.hidden.at(-1); if (last && last.to === undefined) last.to = this.clock; }

  async press(key, { settle = 250, fade = 0.08, after = 0.1 } = {}) {
    await this.catchUp();
    this.hide();
    await this.page.keyboard.press(key);
    await this.page.waitForTimeout(settle);
    await this.picture(fade);
    this.wait(after);
  }

  // Letters come unevenly, with a breath after words and commas.
  async type(text, { each = 0.05, settle = 0 } = {}) {
    this.hide();
    for (const letter of text) {
      this.wait(each * (0.65 + 0.7 * this.random()) * (letter === ' ' ? 1.25 : /[.,]/.test(letter) ? 2 : 1));
      await this.catchUp();
      await this.page.keyboard.type(letter);
      if (settle) await this.page.waitForTimeout(settle);
      await this.picture(0);
    }
  }

  // Selects text by dragging over it: from the start of one box to the end of another.
  async drag(from, to, over = 0.7) {
    await this.move({ ...from, width: 2 }, { x: 0, over: 0.7 });
    await this.page.mouse.down();
    this.clicks.push(this.clock);
    const began = this.clock;
    const start = this.where();
    const end = { x: to.x + to.width, y: to.y + to.height * 0.6 };
    this.cursor.push({ at: began, ...start }, { at: began + over, ...end });
    for (let step = 1; step <= 14; step += 1) {
      const n = step / 14;
      const eased = n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2;
      this.clock = began + over * n;
      await this.catchUp();
      await this.page.mouse.move(start.x + (end.x - start.x) * eased, start.y + (end.y - start.y) * eased);
      await this.picture(0);
    }
    await this.page.mouse.up();
    await this.page.waitForTimeout(250);
    this.wait(0.05);
    await this.picture();
  }

  // Where some words are on the page.
  words(selector, text) {
    return this.page.locator(selector).first().evaluate((root, wanted) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.data.indexOf(wanted);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x, y, width, height };
      }
      throw new Error(`“${wanted}” isn’t on the page`);
    }, text);
  }

  // Moves something that scrolls, a frame at a time.
  async scroll(selector, by, over = 0.8) {
    await this.catchUp();
    const start = await this.page.locator(selector).first().evaluate((box) => box.scrollTop);
    const steps = Math.round(over * (pace.rough ? 5 : 30));
    const began = this.clock;
    for (let step = 1; step <= steps; step += 1) {
      const n = step / steps;
      const eased = n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2;
      this.clock = began + n * over;
      await this.catchUp();
      await this.page.locator(selector).first().evaluate((box, top) => { box.scrollTop = top; }, start + by * eased);
      await this.picture(0);
    }
  }

  // Clicks something that scrolls the page smoothly, and scrolls it here
  // instead, so it's as smooth in the video.
  async jump(over = 0.9) {
    await this.page.evaluate(() => {
      const scroll = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (how) { scroll.call(this, { ...how, behavior: 'instant' }); };
    });
    const top = () => this.page.evaluate(() => document.documentElement.scrollTop);
    const from = await top();
    let to = from;
    await this.click({ act: async () => {
      await this.page.mouse.down();
      await this.page.mouse.up();
      await this.page.waitForTimeout(250);
      to = await top();
      await this.page.evaluate((back) => { document.documentElement.scrollTop = back; }, from);
    }, settle: 100 });
    await this.scroll('html', to - from, over);
  }

  // Something that moves by itself, as fast as it can be photographed.
  async live(seconds) {
    const began = Date.now();
    const at = this.clock;
    while (Date.now() - began < seconds * 1000) {
      this.clock = at + (Date.now() - began) / 1000;
      await this.picture(0.04);
    }
    this.clock = at + seconds;
  }

  // Drags something from one place to another, with the mouse down.
  async carry(from, to, { over = 0.8, reach = 0.6, steps = pace.rough ? 5 : Math.round(over * 30), settle = 250 } = {}) {
    await this.move({ ...from, width: 0, height: 0 }, { over: reach });
    this.wait(0.08);
    await this.catchUp();
    await this.page.mouse.down();
    this.clicks.push(this.clock);
    const began = this.clock;
    this.cursor.push({ at: began, ...from }, { at: began + over, ...to });
    for (let step = 1; step <= steps; step += 1) {
      const n = step / steps;
      const eased = n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2;
      this.clock = began + over * n;
      await this.catchUp();
      await this.page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
      await this.picture(0);
    }
    await this.page.mouse.up();
    await this.page.waitForTimeout(settle);
    this.wait(0.05);
    await this.picture();
  }

  // Draws a line through some points, with the mouse down.
  async trace(points, { over = 1.2, reach = 0.5, settle = 200 } = {}) {
    await this.move({ ...points[0], width: 0, height: 0 }, { over: reach });
    await this.page.mouse.down();
    const began = this.clock;
    const way = along(points);
    const steps = pace.rough ? 12 : Math.round(over * 40);
    for (let step = 1; step <= steps; step += 1) {
      const to = way(step / steps);
      this.clock = began + (over * step) / steps;
      await this.catchUp();
      this.cursor.push({ at: this.clock, ...to });
      await this.page.mouse.move(to.x, to.y);
      await this.picture(0);
    }
    await this.page.mouse.up();
    await this.page.waitForTimeout(settle);
    this.wait(0.05);
    await this.picture();
  }

  // Something the page animates by itself, a picture at a time (see `play`).
  play(seconds, options) { return play([this], seconds, options); }

  // The camera goes to part of the page: around something, `width` wide, never
  // past the page's edges.
  async look(target, { width, over = 0.9, x = 0.5, y = 0.5, at = this.clock } = {}) {
    const box = await this.box(target);
    const wide = Math.min(this.size.width, width ?? box.width + 80);
    const high = (wide * this.size.height) / this.size.width;
    const within = (value, most) => Math.max(0, Math.min(most, value));
    this.camera.push({
      at, over, width: wide,
      x: within(box.x + box.width * x - wide / 2, this.size.width - wide),
      y: within(box.y + box.height * y - high / 2, this.size.height - high),
    });
  }

  away(over = 0.9, at = this.clock) { this.camera.push({ at, over, x: 0, y: 0, width: this.size.width }); }
}

// Where something is on its way through some points, from 0 to 1, slow at both ends.
export function along(points) {
  const ends = points.reduce((all, { x, y }, i) => [...all, i ? all[i - 1] + Math.hypot(x - points[i - 1].x, y - points[i - 1].y) : 0], []);
  return (n) => {
    const far = ends.at(-1) * (n < 0.5 ? 2 * n * n : 1 - (-2 * n + 2) ** 2 / 2);
    const next = Math.max(1, ends.findIndex((end) => end >= far - 0.01));
    const part = (far - ends[next - 1]) / (ends[next] - ends[next - 1] || 1);
    const [a, b] = [points[next - 1], points[next]];
    return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
  };
}

// Pages keep time by `filmClock` while they play: nothing in them moves until
// it's told how much later it is. So what they animate is as smooth in the video
// as on a screen, however long each picture takes. `act` is what starts it, and
// `same` waits until every page has heard of it.
export async function play(takes, seconds, { act, same, during, tick = 1 / FPS, also = [] } = {}) {
  if (pace.rough) tick = 0.15;
  const pages = [...takes.map(({ page }) => page), ...also];
  const each = (work, arg) => Promise.all(pages.map((page) => page.evaluate(work, arg)));
  const from = Math.max(...takes.map(({ clock }) => clock));
  for (const take of takes) { take.clock = from; await take.catchUp(); }
  await each(() => window.filmClock.hold());
  await act?.();
  await same?.();
  const steps = Math.max(1, Math.round(seconds / tick));
  for (let step = 1; step <= steps; step += 1) {
    await during?.(step / steps, from + (seconds * step) / steps);
    await each((ms) => window.filmClock.step(ms), (seconds * 1000) / steps);
    for (const take of takes) {
      take.clock = from + (seconds * step) / steps;
      await take.catchUp();
    }
    await Promise.all(takes.map((take) => take.picture(0)));
  }
  await each(() => window.filmClock.release());
}

// Brings takes of the same moment to the same time, and photographs them all.
export async function meet(takes, fade) {
  const now = Math.max(...takes.map(({ clock }) => clock));
  await Promise.all(takes.map((take) => { take.clock = now; return take.picture(fade); }));
}

// People doing things at the same time, each in their own window. Each part is
// who, what they type (a new line is Enter, a tab is Tab) and how long they
// wait first. Or, instead of typing, something to do `at` a time, or over and
// over `until` another, told how long it's been. Every `tick`, `same` waits
// until every window has what was typed, and all are photographed.
const KEYS = { '\n': 'Enter', '\t': 'Tab' };
export async function together(takes, parts, same, { each = 0.06, tick = 1 / 15 } = {}) {
  if (pace.rough) tick = 0.3;
  const from = Math.max(...takes.map(({ clock }) => clock));
  const typing = parts.filter(([, what]) => typeof what === 'string').map(([take, text, after = 0]) => {
    let at = from + after;
    return { take, letters: [...text].map((letter) => {
      at += each * (0.65 + 0.7 * take.random()) * (letter === ' ' ? 1.25 : /[.,\n\t]/.test(letter) ? 2 : 1);
      return { letter, at };
    }) };
  });
  const doing = parts.filter(([, what]) => typeof what !== 'string').map(([, { at, until = at, act }]) => ({ from: from + at, to: from + until, act }));
  const end = Math.max(...typing.map(({ letters }) => letters.at(-1).at), ...doing.map(({ to }) => to));
  for (let now = from; now < end; ) {
    const before = now;
    now = Math.min(now + tick, end);
    for (const take of takes) take.clock = now;
    const due = typing.map(({ take, letters }) => ({ take, letters: letters.splice(0, letters.filter(({ at }) => at <= now).length) })).filter(({ letters }) => letters.length);
    const acts = doing.filter((one) => one.from <= now && one.to > before);
    if (!due.length && !acts.length) continue;
    await Promise.all([...acts.map((one) => one.act(now - one.from)), ...due.map(async ({ take, letters }) => {
      take.hide();
      for (const { letter } of letters) await (KEYS[letter] ? take.page.keyboard.press(KEYS[letter]) : take.page.keyboard.type(letter));
    })]);
    await same();
    await Promise.all(takes.map((take) => take.picture(0)));
  }
}

// Puts the cursor at the end of a line, by clicking there.
export async function endOf(take, selector, options) {
  const box = await take.box(selector);
  const text = await take.page.locator(selector).first().evaluate((line) => { const range = document.createRange(); range.selectNodeContents(line); const { right } = range.getBoundingClientRect(); return right; });
  await take.move({ x: Math.min(text + 4, box.x + box.width - 2), y: box.y, width: 2, height: box.height }, options);
  await take.click({ settle: 150 });
}

// The captions: each stays until the next, or until the end.
export function captions() {
  const words = [];
  return {
    say(text, at) {
      if (words.length) words.at(-1).to = Math.min(words.at(-1).to, at);
      words.push({ text, from: at + 0.1, to: Infinity });
    },
    until: (end) => words.map((word) => ({ ...word, to: Math.min(word.to, end) })),
  };
}

// --- Drawing ---
// Runs in a page of its own: returns a function that draws any moment.
function stage({ film, scheme, size, set, sets }) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, size);
  document.body.append(canvas);
  const paint = canvas.getContext('2d', { alpha: false });
  paint.imageSmoothingQuality = 'high';
  const lookOf = (take) => sets[take.set] ?? set;
  const FONT = '600 58px "Merriweather Sans"';
  // Where the window sits, and how much bigger it gets as the camera goes in.
  const HOME = { width: 1384, top: 46 };
  const GROW = 0.045;
  const clamp = (n) => Math.max(0, Math.min(1, n));
  const ease = (n) => (n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2);
  const settle = (n) => 1 - (1 - n) ** 4;
  const mix = (a, b, n) => a + (b - a) * n;

  const kept = new Map();
  const load = (id) => {
    if (kept.has(id)) { const known = kept.get(id); kept.delete(id); kept.set(id, known); return known; }
    const bitmap = fetch(`/film/${id}`).then((response) => response.blob()).then((blob) => createImageBitmap(blob));
    kept.set(id, bitmap);
    for (const [old, known] of [...kept].slice(0, -12)) { kept.delete(old); void known.then((b) => b.close()); }
    return bitmap;
  };
  const cursorAt = (take, time) => {
    const next = take.cursor.findIndex(({ at }) => at > time);
    if (next === -1) return take.cursor.at(-1);
    const [from, to] = [take.cursor[Math.max(0, next - 1)], take.cursor[next]];
    const n = ease(clamp((time - from.at) / (to.at - from.at || 1)));
    // A slight arc looks like a hand.
    return { x: mix(from.x, to.x, n), y: mix(from.y, to.y, n) - Math.sin(n * Math.PI) * Math.hypot(to.x - from.x, to.y - from.y) * 0.05 };
  };
  const cameraAt = (take, time) => {
    let view = take.camera[0];
    for (const shot of take.camera.slice(1)) {
      if (shot.at > time) break;
      const n = ease(clamp((time - shot.at) / (shot.over || 0.001)));
      const width = Math.exp(mix(Math.log(view.width), Math.log(shot.width), n));
      // Whatever is in the middle travels at the zoom's pace, not the clock's.
      const pace = Math.abs(shot.width - view.width) > 1 ? (width - view.width) / (shot.width - view.width) : n;
      view = { x: mix(view.x, shot.x, pace), y: mix(view.y, shot.y, pace), width };
    }
    return view;
  };
  // Where a window with a place of its own is.
  const placeAt = (take, time) => {
    let place = take.place[0];
    for (const next of take.place.slice(1)) {
      if (next.at > time) break;
      const n = ease(clamp((time - next.at) / (next.over || 0.001)));
      place = { x: mix(place.x, next.x, n), y: mix(place.y, next.y, n), width: mix(place.width, next.width, n) };
    }
    return place;
  };
  const arrow = new Path2D('M0 0 L0 19 L4.6 14.8 L7.6 21.6 L10.8 20.2 L7.9 13.6 L14 13.6 Z');

  // A phone is as tall as the window, with its frame.
  const HIGH = (HOME.width * 640) / 1120;
  const FRAME = 13;
  const isPhone = (take) => take.size.width < 480;
  // Whose window it is, or what it is, on its top edge.
  const faces = new Map();
  const drawWho = async ({ name, avatar }, x, y, colors) => {
    if (avatar && !faces.has(name)) {
      const face = new Image();
      face.src = avatar;
      faces.set(name, face.decode().then(() => face));
    }
    const face = avatar && await faces.get(name);
    const room = face ? 56 : 24;
    const [back, words] = scheme === 'dark' ? [colors.key, colors.keyWords] : [colors.keyWords, colors.key];
    paint.save();
    paint.font = '700 27px Lato';
    paint.beginPath();
    paint.roundRect(x, y - 25, paint.measureText(name).width + room + 22, 50, 25);
    paint.fillStyle = back;
    paint.fill();
    paint.fillStyle = words;
    paint.textAlign = 'left';
    paint.textBaseline = 'middle';
    paint.fillText(name, x + room, y + 1);
    if (face) {
      paint.beginPath();
      paint.arc(x + 26, y, 20, 0, Math.PI * 2);
      paint.clip();
      paint.drawImage(face, x + 6, y - 20, 40, 40);
    }
    paint.restore();
  };

  // One window: the page and its cursor. `shift` is how far it is from the middle.
  const drawTake = async (take, time, shift = 0, dim = 0) => {
    const look = lookOf(take);
    const colors = look[scheme];
    const place = take.place && placeAt(take, time);
    const phone = isPhone(take);
    const view = cameraAt(take, time);
    const near = 1 - (view.width / take.size.width);
    const home = phone ? ((HIGH - FRAME * 2) * take.size.width) / take.size.height : place ? place.width : HOME.width;
    const width = home * (1 + (phone || place ? 0 : GROW * clamp(near * 1.8)));
    const height = (width * take.size.height) / take.size.width;
    const full = (home * take.size.height) / take.size.width;
    const x = (place ? place.x - width / 2 : (size.width - width) / 2) + shift;
    const y = (place ? place.y : HOME.top) + (phone ? FRAME : 0) + (full - height) / 2;
    if (x > size.width) return;
    const scale = width / view.width;
    const corner = phone ? 38 : 22;
    const last = Math.max(0, take.pictures.findLastIndex(({ at }) => at <= time));
    const current = take.pictures[last];
    const n = current.fade ? clamp((time - current.at) / current.fade) : 1;
    const [under, over] = await Promise.all([n < 1 && last > 0 ? load(take.pictures[last - 1].id) : undefined, load(current.id)]);
    paint.save();
    paint.beginPath();
    if (phone) paint.roundRect(x - FRAME, y - FRAME, width + FRAME * 2, height + FRAME * 2, corner + FRAME);
    else paint.roundRect(x, y, width, height, corner);
    paint.shadowColor = colors.shade;
    paint.shadowBlur = 60;
    paint.shadowOffsetY = 22;
    paint.fillStyle = phone ? '#16121f' : scheme === 'dark' ? '#1e1f20' : '#fff';
    paint.fill();
    paint.shadowColor = 'transparent';
    if (phone) {
      paint.lineWidth = 2;
      paint.strokeStyle = 'rgba(255, 255, 255, .22)';
      paint.stroke();
      paint.beginPath();
      paint.roundRect(x, y, width, height, corner);
    }
    paint.clip();
    paint.translate(x - view.x * scale, y - view.y * scale);
    paint.scale(scale, scale);
    if (under) paint.drawImage(under, 0, 0, take.size.width, take.size.height);
    paint.globalAlpha = under ? n : 1;
    paint.drawImage(over, 0, 0, take.size.width, take.size.height);
    paint.globalAlpha = 1;

    const spot = cursorAt(take, time);
    for (const at of take.clicks) {
      const age = (time - at) / 0.45;
      if (age < 0 || age > 1) continue;
      paint.beginPath();
      paint.arc(spot.x, spot.y, (7 + 24 * settle(age)) / scale ** 0.45, 0, Math.PI * 2);
      paint.fillStyle = `rgba(${look.ripple}, ${0.42 * (1 - age)})`;
      paint.fill();
    }
    for (const { from, to, picture } of take.carried) {
      if (time < from || time > to + 0.15) continue;
      const image = await load(picture);
      const gone = clamp((time - to) / 0.15);
      const wide = 150 / scale;
      const high = (wide * image.height) / image.width;
      paint.save();
      paint.globalAlpha = 0.9 * (1 - gone);
      paint.translate(spot.x + 8 / scale, spot.y + 10 / scale);
      paint.scale(1 - gone * 0.3, 1 - gone * 0.3);
      paint.shadowColor = 'rgba(0, 0, 0, .4)';
      paint.shadowBlur = 18;
      paint.shadowOffsetY = 6;
      paint.beginPath();
      paint.roundRect(0, 0, wide, high, 8 / scale);
      paint.fill();
      paint.shadowColor = 'transparent';
      paint.clip();
      paint.drawImage(image, 0, 0, wide, high);
      paint.restore();
    }
    const away = take.hidden.reduce((most, { from, to = Infinity }) => Math.max(most, Math.min(clamp((time - from) / 0.15), clamp((to - time) / 0.15 + 1))), 0);
    if (away < 1) {
      const pressed = take.clicks.some((at) => time >= at - 0.06 && time < at + 0.1);
      paint.save();
      paint.globalAlpha = 1 - away;
      paint.translate(spot.x, spot.y);
      if (phone) {
        // A fingertip.
        paint.beginPath();
        paint.arc(0, 0, pressed ? 11 : 13, 0, Math.PI * 2);
        paint.fillStyle = `rgba(24, 16, 40, ${pressed ? 0.5 : 0.32})`;
        paint.fill();
        paint.lineWidth = 2;
        paint.strokeStyle = 'rgba(255, 255, 255, .9)';
        paint.stroke();
        paint.restore();
      } else {
        // The cursor grows less than the page does.
        const grow = (1.75 / scale ** 0.5) * (pressed ? 0.86 : 1);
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
      }
    }
    paint.restore();
    paint.beginPath();
    paint.roundRect(x, y, width, height, corner);
    if (dim) { paint.fillStyle = `rgba(${look.dim}, ${dim})`; paint.fill(); }
    paint.lineWidth = 2;
    paint.strokeStyle = colors.edge;
    paint.stroke();
    if (take.who) await drawWho(take.who, x + 26, y - 11, colors);
  };

  // Files that were downloaded, as they land on top of the window.
  const drawFiles = (time, colors) => {
    film.files?.forEach(({ at, name, kind, color, x, y, until }) => {
      const age = clamp((time - at) / 0.5);
      if (!age) return;
      const n = settle(age);
      const gone = until ? clamp((time - until) / 0.3) : 0;
      if (gone === 1) return;
      paint.save();
      paint.globalAlpha = Math.min(1, age * 3) * (1 - gone);
      paint.translate(x, y + (1 - n) * -90);
      paint.scale(0.86 + 0.14 * n, 0.86 + 0.14 * n);
      paint.font = '700 30px Lato';
      const width = Math.max(300, paint.measureText(name).width + 124);
      paint.beginPath();
      paint.roundRect(-width / 2, -44, width, 88, 18);
      paint.fillStyle = scheme === 'dark' ? '#2d2f31' : '#fff';
      paint.shadowColor = colors.shade;
      paint.shadowBlur = 34;
      paint.shadowOffsetY = 12;
      paint.fill();
      paint.shadowColor = 'transparent';
      paint.beginPath();
      paint.roundRect(-width / 2 + 16, -28, 60, 56, 10);
      paint.fillStyle = color;
      paint.fill();
      paint.fillStyle = '#fff';
      paint.font = '700 19px Lato';
      paint.textAlign = 'center';
      paint.textBaseline = 'middle';
      paint.fillText(kind, -width / 2 + 46, 1);
      paint.fillStyle = scheme === 'dark' ? '#e3e3e3' : '#1f1f1f';
      paint.font = '700 30px Lato';
      paint.textAlign = 'left';
      paint.fillText(name, -width / 2 + 94, 1);
      paint.restore();
    });
  };

  // "Type {/} for any block" draws the / as a key.
  const partsOf = (text) => text.split(/(\{[^}]+\})/).filter(Boolean).map((part) => {
    paint.font = FONT;
    const key = part.startsWith('{') && part.slice(1, -1);
    return key ? { key, width: Math.max(68, paint.measureText(key).width + 40) } : { text: part, width: paint.measureText(part).width };
  });
  const drawWords = (time, colors) => {
    const middle = 920;
    for (const { text, from, to } of film.words) {
      if (time < from || time > to) continue;
      const shown = settle(clamp((time - from) / 0.45));
      const leaving = clamp((to - time) / 0.18);
      const parts = partsOf(text);
      let x = (size.width - parts.reduce((sum, { width }) => sum + width, 0)) / 2;
      const y = middle + (1 - shown) * 26;
      paint.globalAlpha = Math.min(shown, leaving);
      paint.textBaseline = 'middle';
      paint.textAlign = 'left';
      for (const part of parts) {
        if (part.key) {
          paint.beginPath();
          paint.roundRect(x, y - 38, part.width, 76, 16);
          paint.fillStyle = colors.keyEdge;
          paint.fill();
          paint.beginPath();
          paint.roundRect(x, y - 38, part.width, 68, 16);
          paint.fillStyle = colors.key;
          paint.fill();
          paint.fillStyle = colors.keyWords;
          paint.textAlign = 'center';
          paint.fillText(part.key, x + part.width / 2, y - 3);
          paint.textAlign = 'left';
        } else {
          paint.fillStyle = colors.words;
          paint.fillText(part.text, x, y);
        }
        x += part.width;
      }
      paint.globalAlpha = 1;
    }
  };

  const drawBack = (colors) => {
    paint.fillStyle = colors.back;
    paint.fillRect(0, 0, size.width, size.height);
    // A sheet of paper behind the window, with its corner folded.
    paint.fillStyle = colors.shape;
    paint.beginPath();
    paint.moveTo(1010, -80); paint.lineTo(1420, -80); paint.lineTo(1700, 200); paint.lineTo(1700, 1100); paint.lineTo(1010, 1100);
    paint.fill();
  };
  const drawAt = async (time) => {
    paint.globalAlpha = 1;
    const at = Math.max(0, film.scenes.findLastIndex(([{ from }]) => from <= time));
    const scene = film.scenes[at];
    const before = film.scenes[at - 1];
    const drawScene = async (takes, shift, dim) => {
      // Side by side, unless each has a place.
      const apart = takes.length > 1 && !takes[0].place ? 570 : 0;
      for (const [index, take] of takes.entries()) await drawTake(take, time, shift + (index - (takes.length - 1) / 2) * apart, dim);
    };
    // One window slides over the other, or pushes it away if it wouldn't cover it.
    const n = at ? ease(clamp((time - scene[0].from) / 0.7)) : 1;
    const covers = before && ![...before, ...scene].some(isPhone);
    const look = lookOf(scene[0]);
    if (n < 1) drawBack(lookOf(before[0])[scheme]);
    if (n === 1 || look !== lookOf(before[0])) {
      paint.globalAlpha = n;
      drawBack(look[scheme]);
      paint.globalAlpha = 1;
    }
    if (n < 1) await drawScene(before, covers ? -n * 260 : -n * (size.width + 40), covers ? n * 0.35 : 0);
    await drawScene(scene, (1 - n) * (size.width + 40));
    drawFiles(time, look[scheme]);
    drawWords(time, look[scheme]);
  };
  const widest = () => film.words.map(({ text }) => ({ text, width: partsOf(text).reduce((sum, { width }) => sum + width, 0) })).sort((a, b) => b.width - a.width)[0];
  const draw = async (time) => {
    await drawAt(time);
    // The end fades into the start, since it plays over and over.
    const n = clamp((time - film.length + 0.45) / 0.45);
    if (n > 0) {
      const under = await createImageBitmap(canvas);
      await drawAt(0);
      paint.globalAlpha = 1 - n;
      paint.drawImage(under, 0, 0);
      paint.globalAlpha = 1;
      under.close();
    }
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
    const reader = new FileReader();
    return new Promise((done) => { reader.onload = () => done(reader.result.split(',')[1]); reader.readAsDataURL(blob); });
  };
  return { draw, widest: widest() };
}

// Draws a film: { takes, words, length, still, files?, least?, most? }. One of its
// takes can be a pair of them, shown side by side, or any number that each have a
// `place`. With `stills`, only those seconds,
// as PNGs to look at, or 'poster' for its still alone.
export async function make(kind, name, scheme, { takes, ...film }, stills) {
  const set = SETS[kind];
  const pictures = [];
  const bytesOf = (id) => (typeof pictures[id] === 'string' ? readFile(pictures[id]) : pictures[id]);
  const plain = {
    ...film,
    scenes: takes.map((scene) => [scene].flat().map(({ size, from, cursor, camera, clicks, hidden, who, place, set: of, carried, pictures: taken }) => ({
      size, from, cursor, camera, clicks, hidden, who, place, set: of, carried: carried.map((one) => ({ ...one, picture: pictures.push(one.picture) - 1 })),
      pictures: taken.map(({ at, fade, bytes }) => ({ at, fade, id: pictures.push(bytes) - 1 })),
    }))),
  };
  console.log(`${name} ${scheme}: ${film.length.toFixed(1)} seconds, ${pictures.length} pictures of the app`);
  const [least, most] = [film.least ?? LENGTH[0], Math.min(film.most ?? LENGTH[1], MOST)];
  if (film.length < least || film.length > most) throw new Error(`${name} is ${film.length.toFixed(1)} seconds long, not ${least} to ${most}`);
  // A long one has fewer bits a second, to stay as small.
  const bits = Math.min(BITS, Math.floor((MOST_BYTES * 0.92 * 8) / film.length));
  const work = await mkdtemp(join(tmpdir(), 'site-video-'));
  const page = await browser.newPage({ viewport: SIZE });
  try {
    await page.route('**/film/*', async (route) => route.fulfill({ contentType: 'image/png', body: await bytesOf(route.request().url().split('/').pop()) }));
    await page.goto(`${origin}/app/login`);
    await page.setContent('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@700&family=Merriweather+Sans:wght@600&display=block"><p style="font: 600 58px Merriweather Sans">.</p><p style="font: 700 30px Lato">.</p>');
    await page.evaluate(() => Promise.all([document.fonts.load('600 58px "Merriweather Sans"'), document.fonts.load('700 30px Lato')]));
    const widest = await page.evaluate(`(() => { const { draw, widest } = (${stage})(${JSON.stringify({ film: plain, scheme, size: SIZE, set, sets: SETS })}); window.draw = draw; return widest; })()`);
    // Keeps captions clear of the edges.
    if (widest.width > 1120) throw new Error(`“${widest.text}” is ${Math.round(widest.width)} wide; a caption can be 1120`);
    const draw = async (time, file) => writeFile(file, Buffer.from(await page.evaluate((at) => window.draw(at), time), 'base64'));
    const poster = join(root, `public/screenshots/${set.still}${name}-${scheme}.png`);
    if (stills === 'poster') { await draw(film.still, poster); return; }
    if (stills) {
      const out = join(root, 'test/browser/.out/videos');
      await mkdir(out, { recursive: true });
      const times = stills === 'all' ? Array.from({ length: Math.ceil(film.length / 0.75) }, (_, i) => i * 0.75) : stills;
      for (const time of times) await draw(time, join(out, `${set.video}${name}-${scheme}-${time.toFixed(2).padStart(5, '0')}.png`));
      return;
    }
    const frames = join(work, 'frames');
    await mkdir(frames);
    const count = Math.round(film.length * FPS);
    for (let index = 0; index < count; index += 1) await draw(index / FPS, join(frames, `${String(index).padStart(5, '0')}.png`));
    // The encoder leaves files of its own beside what it writes.
    const made = join(work, 'made.mp4');
    execFileSync('xcrun', ['swift', join(root, 'scripts/encode-video.swift'), frames, String(FPS), String(bits), made], { stdio: ['ignore', 'inherit', 'ignore'] });
    const { size } = await stat(made);
    if (size > MOST_BYTES) throw new Error(`${name} is ${(size / 1e6).toFixed(1)} MB`);
    await mkdir(join(root, 'public/videos'), { recursive: true });
    await copyFile(made, join(root, `public/videos/${set.video}${name}-${scheme}.mp4`));
    await copyFile(join(frames, `${String(Math.round(film.still * FPS)).padStart(5, '0')}.png`), poster);
    console.log(`${name} ${scheme}: ${(size / 1e6).toFixed(1)} MB`);
  } finally {
    await page.close();
    for (const folder of [work, film.folder].filter(Boolean)) await rm(folder, { recursive: true, force: true });
  }
}
