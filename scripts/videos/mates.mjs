// Working on a file together, for the videos: sharing it for real, and someone
// else who's in it at the same time. A Mate has a browser of their own that
// isn't in the picture. What they do is written down first, each part with when
// it happens in the film, and done once Maya's film gets there (`catchUp` in
// film.mjs), so what shows in her window is what really arrived in it.

import { pace } from './film.mjs';

// Names stay up: when they go again would depend on how long pictures take.
export const NAMES = `.live-cursor__name { animation: none !important; } .live-pointer { transition: none !important; }
  .live-pointer .live-pointer__name { opacity: 1 !important; transition: none !important; }`;

// Adds people in the real Share window, and closes it. The first one moves the
// file: `page` is at its new address afterwards, which this returns.
export async function share(page, handles, ready) {
  await page.click('.doc-bar__share[data-action="share"], .doc-bar [data-action="share"], [data-form-people]');
  await page.waitForSelector('[data-share-add]');
  for (const handle of handles) {
    await page.locator('[data-share-handle]').last().fill(handle);
    await page.locator('[data-share-add] button[type="submit"]').last().click();
    // For a spreadsheet of a form's answers, it asks first.
    const added = page.locator(`.share-people .share-person:has-text("${handle}")`).first();
    const sure = page.locator('dialog[open] button:has-text("Add them")').first();
    await added.or(sure).first().waitFor({ timeout: 20000 });
    if (await sure.isVisible()) await sure.click();
    await added.waitFor({ timeout: 20000 });
  }
  await page.waitForURL('**/app/shared/**', { timeout: 20000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()));
  await ready?.(page);
  return new URL(page.url()).pathname;
}

// Everyone's faces are there, in every window.
export const together = (pages) => Promise.all(pages.map(async (page) => {
  await page.addStyleTag({ content: NAMES });
  await page.waitForFunction((count) => document.querySelectorAll('.live-face img').length === count, pages.length - 1, { timeout: 20000 });
}));

const ease = (n) => (n < 0.5 ? 4 * n ** 3 : 1 - (-2 * n + 2) ** 3 / 2);
const KEYS = { '\n': 'Enter', '\t': 'Tab' };

export class Mate {
  // `take` is the window that sees it. `same` says when that has what this one
  // has: both pages are given to it.
  constructor(page, take, { same } = {}) {
    Object.assign(this, { page, take, same, time: take.clock, beats: [], spot: { x: 560, y: 420 } });
    let seed = 11;
    this.random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    take.mates.push(this);
  }

  // What comes next starts at this time in the film, or later than now.
  from(time) { this.time = time; return this; }
  in(seconds) { this.time = this.take.clock + seconds; return this; }
  wait(seconds) { this.time += seconds; return this; }
  get done() { return !this.beats.length; }

  // Something they do. The picture waits until Maya's page has it too, or has
  // changed at all if there's no way to tell.
  does(act, { same = this.same, fade = 0, settle = 60 } = {}) {
    this.beats.push({ at: this.time, fade, act: async () => {
      const before = await this.take.page.evaluate(() => window.filmSeen);
      await act(this.page);
      if (same) await this.until(() => same(this.take.page, this.page));
      else await this.heard(before);
      await this.take.page.waitForTimeout(settle);
    } });
    return this;
  }
  async heard(before, most = 1200) {
    await this.take.page.waitForFunction((seen) => window.filmSeen > seen, before, { timeout: most, polling: 20 }).catch(() => {});
  }
  async until(check, most = 9000) {
    for (const began = Date.now(); Date.now() - began < most;) {
      if (await check()) return;
      await this.page.waitForTimeout(25);
    }
    throw new Error(`What someone else did never arrived${this.same?.differs ? `: ${await this.same.differs(this.take.page, this.page)}` : ''}`);
  }

  // Their mouse goes somewhere. `where` is a selector or a function that says
  // where on their own page, asked when it starts.
  move(where, { over = 0.7, x = 0.5, y = 0.5 } = {}) {
    const steps = pace.rough ? 2 : Math.max(2, Math.round(over * 24));
    const began = this.time;
    let from, to;
    for (let step = 1; step <= steps; step += 1) {
      this.time = began + (over * step) / steps;
      this.beats.push({ at: this.time, act: async () => {
        if (step === 1) {
          from = this.spot;
          to = await this.at(where, x, y);
        }
        const n = ease(step / steps);
        this.spot = { x: from.x + (to.x - from.x) * n, y: from.y + (to.y - from.y) * n };
        const before = await this.take.page.evaluate(() => window.filmSeen);
        await this.page.mouse.move(this.spot.x, this.spot.y);
        await this.heard(before, 350);
      } });
    }
    return this;
  }
  async at(where, x = 0.5, y = 0.5) {
    if (typeof where === 'function') return where(this.page);
    if (typeof where !== 'string') return where;
    const box = await this.page.locator(where).first().boundingBox();
    if (!box) throw new Error(`Nothing on their page is ${where}`);
    const spot = { x: box.x + box.width * x, y: box.y + box.height * y };
    // A click out there would land on nothing, and the film would go on without it.
    const { width, height } = this.page.viewportSize();
    if (spot.x < 0 || spot.y < 0 || spot.x > width || spot.y > height) throw new Error(`Out of their window (${Math.round(spot.x)}, ${Math.round(spot.y)}): ${where}`);
    return spot;
  }
  click(options = {}) {
    this.wait(0.12);
    return this.does(async (page) => { await page.mouse.click(this.spot.x, this.spot.y, { clickCount: options.twice ? 2 : 1 }); }, { ...options });
  }
  // With the mouse down, from where it is.
  drag(where, { over = 0.8 } = {}) {
    this.wait(0.12).does((page) => page.mouse.down(), { settle: 0 });
    this.move(where, { over });
    return this.wait(0.05).does((page) => page.mouse.up());
  }
  press(key, options) { return this.does((page) => page.keyboard.press(key), options); }
  // A letter at a time, as they arrive.
  type(text, { each = 0.075, ...options } = {}) {
    const letters = pace.rough ? text.match(/[\s\S]{1,6}/g) : [...text];
    for (const part of letters) {
      for (const letter of part) this.wait(each * (0.65 + 0.7 * this.random()) * (letter === ' ' ? 1.25 : /[.,\n\t]/.test(letter) ? 2 : 1));
      this.does(async (page) => { for (const letter of part) await (KEYS[letter] ? page.keyboard.press(KEYS[letter]) : page.keyboard.type(letter)); }, { settle: 0, ...options });
    }
    return this;
  }
}

// Goes on with the film until the others are done with what they're doing.
export async function finish(take, after = 0) {
  const last = Math.max(take.clock, ...take.mates.flatMap(({ beats }) => beats.map(({ at }) => at)));
  take.clock = last;
  await take.catchUp();
  take.wait(after);
}
