// The live editing video on /forms: Maya, Sam and Ines build the sign-up for
// the cleanup together, each in their own window, and Maya sends it.

import { found, ICON, PICKER } from './app.mjs';
import { ALICE, alike, begin, CLEANUP, editor, EVERYONE, putForm, Q, ready, visit } from './cleanup.mjs';
import { addThem, crowd, everyone, filmed, theyCome, window } from './crew.mjs';
import { along, captions, meet, together } from './film.mjs';
import { photo } from './team.mjs';

const BIG = { width: 820, height: 640 };
const SMALL = { width: 660, height: 462 };
const ALONE = { x: 800, y: 60, width: 990 };
const LEFT = { x: 518, y: 74, width: 950 };
const SIDE = [{ x: 1290, y: 46, width: 540 }, { x: 1290, y: 454, width: 540 }];
const people = crowd(EVERYONE);

const item = (id) => `.form-items [data-item="${id}"]`;
const title = (id) => `${item(id)} [data-field="title"]`;
const option = (id, n) => `${item(id)} .form-edit-option__input >> nth=${n - 1}`;
let kept;
export async function live(scheme) {
  await begin(scheme);
  const picture = await (kept ??= photo());
  return filmed(['forms', 'formLogic', 'templates', 'sheets'], async (folder) => {
    putForm(CLEANUP, { published: false, items: [
      { ...Q.help, options: Q.help.options.slice(0, 2), optionIds: Q.help.optionIds.slice(0, 2) },
      { ...Q.shift, title: '' },
      { ...Q.bring, options: Q.bring.options.slice(0, 1), optionIds: Q.bring.optionIds.slice(0, 1) },
    ] });
    const page = await editor(scheme, CLEANUP, { size: BIG, people });
    const maya = window(folder, page, ALICE, 0, BIG, ALONE);
    const { say, until } = captions();
    await maya.picture();

    say('Bring in your team', 0.1);
    const address = await addThem(maya, { button: '[data-form-people]', ready });

    say('Everyone opens the same form', maya.clock);
    const all = await theyCome(maya, { folder, open: async (did) => { const theirs = await visit(did, address, scheme, { size: SMALL, sharp: 2, people }); await ready(theirs); return theirs; }, size: SMALL, left: LEFT, side: SIDE });
    const [, sam, ines] = all;
    const pause = (seconds) => all.forEach((take) => take.wait(seconds));
    const same = everyone(all, alike);
    // Brings a question into view, `top` from the top of their window.
    const bring = async (take, id, top = 120, over = 0.6) => {
      const { y } = await take.box(item(id));
      const by = await take.page.evaluate((wanted) => { const { scrollTop, scrollHeight, clientHeight } = document.documentElement; return Math.max(-scrollTop, Math.min(wanted, scrollHeight - clientHeight - scrollTop)); }, y - top);
      if (Math.abs(by) > 2) await take.scroll('html', by, over);
    };
    const into = async (take, selector, over = 0.55) => { await take.move(selector, { over, x: 0.3 }); await take.click({ settle: 150 }); await take.page.evaluate(() => { const box = document.activeElement; box.setSelectionRange(box.value.length, box.value.length); }); };
    pause(1.2);

    // Each has a question.
    say('Write the questions together', maya.clock);
    await bring(sam, 'help');
    await bring(ines, 'bring');
    await bring(maya, 'shift', 80);
    await into(sam, option('help', 2));
    await into(ines, option('bring', 1));
    await into(maya, title('shift'));
    await meet(all);
    await together(all, [
      [maya, 'Which shift would you like?', 0.1],
      [sam, '\nDonate instead'],
      [ines, '\nBuckets\nA litter picker\nCoffee', 0.2],
    ], same, { each: 0.08 });
    await meet(all, 0.15);
    pause(0.5);
    const about = (id) => `${item(id)} [data-field="description"]`;
    // Writing the choices took the questions they're for out of view.
    await bring(sam, 'shift');
    await bring(ines, 'bring');
    await into(sam, about('shift'));
    await into(ines, about('bring'));
    await meet(all);
    await together(all, [[sam, 'Low tide is at 7:31.'], [ines, 'We have spares of everything.', 0.3]], same, { each: 0.07 });
    await meet(all, 0.15);
    pause(0.8);

    // Two of them at once.
    say('Put icons beside them', maya.clock);
    const icon = (id) => `${item(id)} [data-item-icon]`;
    const pickers = [[sam, 'shift', 'clock'], [ines, 'bring', 'mitten']];
    for (const [take, id] of pickers) await bring(take, id);
    for (const [take, id] of pickers) { await take.move(icon(id), { over: 0.5, x: 0.5, y: 0.5 }); await take.click({ settle: 500, fade: 0.15 }); await take.page.waitForSelector(PICKER); }
    await meet(all);
    await together(all, pickers.map(([take, , word], n) => [take, word, n * 0.2]), async () => {}, { each: 0.08 });
    await Promise.all(pickers.map(([take]) => found(take.page)));
    await meet(all, 0.12);
    pause(0.4);
    for (const [take] of pickers) await take.move(ICON, { over: 0.4, x: 0.5, y: 0.5 });
    await meet(all);
    for (const [take] of pickers) await take.click({ settle: 500, fade: 0.15 });
    await page.waitForTimeout(500);
    await meet(all, 0.2);
    pause(1.3);

    // Sam moves one while Ines adds a picture.
    say('Move things around', maya.clock);
    await bring(sam, 'shift', 66, 0.5);
    await sam.page.hover(item('bring'));
    const from = await sam.box(`${item('bring')} .form-item__drag`);
    if (from.y + from.height > SMALL.height) throw new Error(`The handle is out of Sam's window, at ${from.y}`);
    const to = await sam.box(item('shift'));
    await sam.move(`${item('bring')} .form-item__drag`, { over: 0.6, x: 0.5, y: 0.5 });
    await meet(all);
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    const way = along([start, { x: start.x + 6, y: start.y - 30 }, { x: to.x + to.width / 2, y: to.y + 6 }]);
    const began = sam.clock;
    for (let i = 1; i <= 30; i += 1) sam.cursor.push({ at: began + i / 24, ...way(i / 30) });
    let down, up;
    await together(all, [[sam, { at: 0.05, until: 1.3, act: async (seconds) => {
      if (!down) { down = true; await sam.page.mouse.move(start.x, start.y); await sam.page.mouse.down(); }
      const { x, y } = way(Math.min(1, seconds / 1.2));
      await sam.page.mouse.move(x, y);
      if (seconds >= 1.2 && !up) { up = true; await sam.page.mouse.up(); }
    } }]], async () => {}, { tick: 1 / 24 });
    if (!up) await sam.page.mouse.up();
    await same();
    if (!await page.evaluate(() => { const ids = [...document.querySelectorAll('.form-items > li')].map(({ dataset }) => dataset.item); return ids.indexOf('bring') < ids.indexOf('shift'); })) throw new Error('Nothing was moved');
    await page.waitForTimeout(400);
    await meet(all, 0.2);
    pause(0.3);
    // Her own question stayed where it was, with this one now above it.
    await bring(maya, 'bring', 80, 0.7);
    await meet(all);
    pause(1.1);

    say('Add pictures', maya.clock);
    await ines.move('[data-add="image"]', { over: 0.7 });
    await ines.click({ act: async () => {
      const { x, y } = ines.where();
      const [chooser] = await Promise.all([ines.page.waitForEvent('filechooser'), ines.page.mouse.click(x, y)]);
      await chooser.setFiles({ name: picture.name, mimeType: picture.type, buffer: picture.bytes });
      await ines.page.waitForFunction(() => [...document.querySelectorAll('.form-items img')].some((img) => img.naturalWidth > 1), undefined, { timeout: 15000 });
    }, settle: 700, fade: 0.25 });
    await page.waitForFunction(() => [...document.querySelectorAll('.form-items img')].some((img) => img.naturalWidth > 1), undefined, { timeout: 15000 });
    const added = await page.evaluate(() => document.querySelector('.form-items li:has(img)').dataset.item);
    for (const take of [ines, maya]) await bring(take, added, 60, 0.6);
    await meet(all, 0.2);
    pause(0.8);

    say('Change the look for everyone', maya.clock);
    await maya.move('[data-form-design]', { over: 0.6 });
    await maya.click({ settle: 600, fade: 0.2 });
    await maya.move('#form-design [data-theme]:has-text("Ocean")', { over: 0.6, y: 0.4 });
    await maya.click({ settle: 1100, fade: 0.3 });
    await meet(all, 0.35);
    pause(0.6);
    await maya.move('#form-design [data-design-close]', { over: 0.5, x: 0.5, y: 0.5 });
    await maya.click({ settle: 400, fade: 0.2 });
    const below = await page.evaluate(() => document.documentElement.scrollTop);
    if (below) await maya.scroll('html', -below, 0.8);
    await meet(all);
    pause(1.1);
    const poster = maya.clock - 0.3;

    // Sent, and changed again.
    say('Send it when it’s ready', maya.clock);
    await maya.move('[data-form-send]', { over: 0.6 });
    await maya.click({ settle: 500, fade: 0.2 });
    await maya.move('[data-send-publish]', { over: 0.6 });
    await maya.click({ act: async () => { await page.click('[data-send-publish]'); await page.waitForSelector('[data-send-published]:not([hidden])'); }, settle: 600, fade: 0.2 });
    maya.wait(0.9);
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()));
    await maya.picture(0.2);

    say('Changes go live when you say so', maya.clock);
    await bring(sam, 'shift');
    await into(sam, title('shift'));
    await meet(all);
    await together(all, [[sam, ' Pick one']], same, { each: 0.09 });
    await page.waitForSelector('[data-form-update]:not([hidden])', { timeout: 15000 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(300);
    await meet(all, 0.2);
    await maya.move('[data-form-update] button', { over: 0.6 });
    maya.wait(0.3);
    await maya.click({ settle: 1200, fade: 0.25 });
    await meet(all, 0.2);
    say('One form, made by the whole team', maya.clock);
    pause(2.6);
    await meet(all);
    const end = maya.clock;
    return { takes: [all], words: until(end), length: end, still: poster, least: 30, most: 50, folder };
  });
}
