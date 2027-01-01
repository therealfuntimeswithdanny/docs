// Three people on one file, each in a window of their own: how the live editing
// videos on /decks, /sheets and /forms begin. Maya shares it in the real Share
// window, and Sam and Ines open it.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ALICE, BOB, CAROL, steady, TEAM, withLive } from './app.mjs';
import { meet, Take } from './film.mjs';
import { NAMES } from './mates.mjs';

// Films with three windows have many pictures, so they're kept in a folder.
export async function filmed(features, work) {
  const folder = await mkdtemp(join(tmpdir(), 'team-pictures-'));
  return withLive(() => work(folder), features).catch(async (error) => { await rm(folder, { recursive: true, force: true }); throw error; });
}
// The three of them, and everyone else but whoever has the name of one of them.
export const crowd = (others) => {
  const names = Object.values(TEAM).map(({ handle }) => handle);
  return { ...Object.fromEntries(Object.entries(others).filter(([, { handle }]) => !names.includes(handle))), ...TEAM };
};
export const window = (folder, page, did, time, size, place) => {
  const { displayName, avatar } = TEAM[did];
  return new Take(page, time, size, { folder, who: { name: displayName.split(' ')[0], avatar }, place: [place] });
};

// Maya adds the other two by handle. Returns the file's new address.
export async function addThem(maya, { button = '.doc-bar [data-action="share"]', width = 560, ready }) {
  const { page } = maya;
  maya.wait(0.3);
  await maya.move(button, { over: 0.7, x: 0.5 });
  await maya.click();
  await maya.look('[data-share-add]', { width, y: 0.5, over: 0.7 });
  await maya.move('[data-share-handle]', { over: 0.5 });
  await maya.click({ settle: 150 });
  await maya.type('sam.example', { each: 0.055 });
  const added = async (handle) => {
    await page.waitForSelector(`dialog[open] .share-people .share-person:has-text("${handle}") img`, { timeout: 20000 });
    await steady(page);
  };
  await maya.move('[data-share-add] button[type="submit"]', { over: 0.4, x: 0.5 });
  await maya.click({ act: async () => {
    const { x, y } = maya.where();
    await page.mouse.click(x, y);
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
  maya.wait(0.9);
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()));
  await ready(page);
  await maya.picture(0.25);
  maya.away(0.7);
  return new URL(page.url()).pathname;
}

// Sam's and Ines's windows come in beside Maya's. `open` opens one for someone.
export async function theyCome(maya, { folder, open, size, left, side, style = '' }) {
  const others = [];
  for (const [index, did] of [BOB, CAROL].entries()) {
    const take = window(folder, await open(did), did, maya.clock, size, { ...side[index], x: 1960 });
    take.hidden.push({ from: -1 });
    others.push(take);
  }
  const all = [maya, ...others];
  for (const take of all) {
    await take.page.addStyleTag({ content: `${NAMES}\n${style}` });
    await take.page.waitForFunction(() => document.querySelectorAll('.live-face img').length === 2);
  }
  await maya.page.waitForTimeout(600);
  maya.go(left, 0.9);
  others.forEach((take, index) => take.go(side[index], 0.9, take.clock + 0.15 + index * 0.2));
  await meet(all, 0.25);
  return all;
}

// Waits until everyone has the same, by `alike(page, page)`.
export const everyone = (all, alike) => async () => {
  const [{ page }, ...others] = all;
  for (const began = Date.now(); Date.now() - began < 9000;) {
    if ((await Promise.all(others.map((take) => alike(page, take.page)))).every(Boolean)) return;
    await page.waitForTimeout(25);
  }
  throw new Error('The three windows never had the same in them');
};
export { ALICE, BOB, CAROL };
