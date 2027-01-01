// The film on the homepage: all of AT Drive, as Maya, Sam and Ines plan the
// cleanup day from the other videos in it. Each scene is one app, in its color.
// It starts where a project does, among your files, and ends with all of its
// files in one folder.

import { browser } from '../../test/browser/harness.mjs';
import { ALICE, BOB, CAROL, db, h, key, leaflet, minutesAgo, NOTES, p, picture, put, putDocument, table, ul, upload, visit } from './app.mjs';
import * as sheets from './budget.mjs';
import { at as cell, frame, menu, sweep, tap } from './cells.mjs';
import * as forms from './cleanup.mjs';
import { crowd, filmed } from './crew.mjs';
import { PLACES, presenting } from './decks.mjs';
import { atEnd, EDITOR, ready, same } from './docs.mjs';
import { captions, endOf, Take, WINDOW } from './film.mjs';
import { finish, Mate, share, together } from './mates.mjs';
import * as talk from './talk.mjs';
import { HAUL, photo } from './team.mjs';

const ALL = ['docSharing', 'templates', 'forms', 'formLogic', 'sheets', 'decks'];
const PEOPLE = crowd(forms.EVERYONE);
const { Q } = forms;
// Empties everything for the next scene, and gives back the pictures on the PDS.
const world = (scheme) => forms.begin(scheme, ALL);

// Shares what's open in `page` with Sam and Ines, who come in.
async function invite(page, take, { open, ready: there, alike, before = [] }) {
  const address = await share(page, ['sam.example', 'ines.example'], there);
  const others = await Promise.all([BOB, CAROL].map((did) => open(did, address)));
  for (const one of others) await there(one);
  await together([page, ...others]);
  for (const [index, act] of before.entries()) await act?.(others[index]);
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
  await page.mouse.move(take.where().x, take.where().y);
  await page.waitForTimeout(700);
  take.page = page;
  return others.map((one) => new Mate(one, take, { same: alike }));
}
const leave = (...pages) => Promise.all(pages.map((page) => page.close()));

// What's in Maya's Drive besides.
const besides = () => {
  put('folder', 'home', { name: 'Home' });
  put('folder', 'cleanup', { name: 'Coast cleanup' });
  putDocument('3lother1', leaflet('Letter to the coast watch', p('…')), { folder: 'cleanup', updatedAt: minutesAgo(300) });
  putDocument('3lother2', leaflet('Fish stew for six', p('…')), { folder: 'home', updatedAt: minutesAgo(420) });
  putDocument('3lother3', leaflet('Books to take', p('…')), { folder: 'home', updatedAt: minutesAgo(560) });
};

const SCENES = {
  // Among the files, a new one.
  async start({ scheme, scene, say }) {
    await world(scheme);
    besides();
    const page = await visit(ALICE, '/app', scheme, { people: PEOPLE });
    await page.waitForSelector('.doc-list__item');
    await page.waitForTimeout(1200);
    const take = scene('suite', page);
    await take.picture();
    say('Plan a whole project in AT Drive', take.clock + 0.1);
    take.wait(1.1);
    const kind = (name) => `[data-new-kind="${name}"]`;
    await take.look('[data-menu-button="new"]', { width: 700, x: 0.3, y: 3.4, over: 1.1 });
    await tap(take, '[data-menu-button="new"]', { over: 0.9, x: 0.5, y: 0.5 }, { settle: 300, fade: 0.15 });
    take.wait(0.35);
    for (const [name, over] of [['sheet', 0.4], ['form', 0.3], ['deck', 0.3], ['document', 0.5]]) {
      await take.move(kind(name), { over, x: 0.45, y: 0.5 });
      take.wait(0.15);
      await take.picture(0.08);
    }
    await take.click({ act: async () => {} });
    take.wait(0.25);
    await leave(page);
    return [take];
  },

  // All three write the plan.
  async docs({ scheme, scene, say }) {
    await world(scheme);
    putDocument(NOTES, leaflet('Cleanup plan',
      p('Saturday, from the north steps to the southern cove.'),
      h('What to bring'), ul('Boots for the rock pools', 'Gloves, forty pairs'),
      h('Who does what'), table(['Who', 'Job', 'Where'], ['Maya', 'Welcome everyone', 'North steps'], ['Sam', 'Drive the van', 'Car park'], ['Ines', '', '']),
      p('')));
    const open = (did, path, sharp = 1) => visit(did, path, scheme, { sharp, people: PEOPLE });
    const page = await open(ALICE, `/app/document/${NOTES}`, 3);
    await ready(page);
    await page.addStyleTag({ content: '.ProseMirror { padding-bottom: 420px !important; }' });
    const take = scene('docs');
    const job = `${EDITOR} tr:nth-child(4) td:nth-child(2)`;
    const [sam, ines] = await invite(page, take, { open, ready, alike: same, before: [
      atEnd(`${EDITOR} li:last-child p`),
      async (hers) => { const { x, y, height } = await hers.locator(job).boundingBox(); await hers.mouse.click(x + 14, y + height / 2); },
    ] });
    await take.picture();
    say('Write the plan in AT Docs', take.clock + 0.3);
    take.wait(0.5);
    await take.look(`${EDITOR} h2`, { width: 900, x: 0.5, y: 3, over: 1 });
    await endOf(take, `${EDITOR} > p`, { over: 0.9 });
    await take.type(' Low tide is at 7:31.', { each: 0.06 });
    say('Everyone can write at once', take.clock);
    sam.in(0).type('\nMy van, for the heavy bags\nCoffee for everyone', { each: 0.06 });
    ines.in(0.25).type('Weigh the bags\tSouthern cove', { each: 0.08 });
    await take.type(' Wear layers, and bring a friend!', { each: 0.07 });
    await finish(take, 0.4);
    say('Drop in a photo', take.clock);
    const last = `${EDITOR} > p:last-of-type`;
    const { y } = await take.box(last);
    await take.scroll('html', Math.max(0, y - 250), 0.9);
    const { at, act } = await take.bring(last, await (kept ??= photo()), { over: 0.9, x: 0.1 });
    take.wait(at);
    await act();
    await page.waitForFunction((one) => document.querySelector(one)?.naturalWidth > 1, `${EDITOR} .doc-atom--image img`, { timeout: 15000 });
    await page.waitForTimeout(600);
    await take.picture(0.3);
    take.wait(0.3);
    await take.scroll('html', 230, 0.9);
    take.wait(1.6);
    await leave(page, sam.page, ines.page);
    return [take];
  },

  // A sign-up that looks like theirs, answered on a phone.
  async forms({ scheme, scene, say }) {
    let blobs = await world(scheme);
    forms.put('kit', '3lcoastwatcha', { name: 'Coast Watch', include: ['banner'], look: forms.lookOf(blobs) });
    const take = scene('forms');
    const { page, sam } = await forms.withSam(scheme, { items: [{ ...Q.bring, title: '' }, Q.shift] }, { into: take });
    await page.click('[data-form-design]');
    await page.waitForSelector('#form-design [data-kit]');
    await page.waitForTimeout(900);
    await take.picture();
    say('Sign up helpers with AT Forms', take.clock + 0.3);
    const title = '[data-item="bring"] [data-field="title"]';
    sam.in(0.5).move(title, { over: 0.5, x: 0.3 }).click().type(Q.bring.title, { each: 0.09 });
    take.wait(1.7);
    say('Make it look like yours', take.clock);
    await take.move('#form-design [data-kit]', { over: 0.9 });
    await take.click({ settle: 1500, fade: 0.35 });
    await finish(take, 2);
    await leave(page, sam.page);

    blobs = await world(scheme);
    forms.putForm(forms.CLEANUP, { items: [Q.bring], settings: { look: forms.lookOf(blobs) } });
    const phone = await forms.answering(CAROL, scheme, forms.CLEANUP, { people: PEOPLE });
    await phone.evaluate(() => scrollTo(0, document.querySelector('.form-card:has(.form-fill__input)').getBoundingClientRect().top + scrollY - 230));
    await phone.waitForTimeout(300);
    const hers = scene('forms', phone, take.clock, forms.PHONE);
    await hers.picture();
    say('People can answer on a phone', hers.clock + 0.3);
    hers.wait(1.1);
    await tap(hers, '.form-option:has-text("Gloves")', { over: 0.6 });
    hers.wait(0.15);
    await tap(hers, '.form-option:has-text("Coffee")', { over: 0.4 });
    hers.wait(0.2);
    await tap(hers, '[data-fill-next]', { over: 0.6 }, { settle: 1300, fade: 0.25 });
    hers.wait(1.4);
    await leave(phone);
    return [take, hers];
  },

  // The answers, counted and drawn.
  async sheets({ scheme, scene, say }) {
    await world(scheme);
    forms.putForm(forms.CLEANUP, { items: [Q.bring] });
    forms.putAnswers();
    for (const record of db.space.values()) if (record.$type === forms.KINDS.response) record.answers = record.answers.filter(({ question }) => question === 'bring');
    // As Ines did on the phone.
    db.space.get(key(forms.HELPERS[1], forms.KINDS.response, 'self')).answers[0].values = ['Gloves', 'Coffee'];
    // The form makes the spreadsheet, and Maya counts beside the answers.
    const form = await forms.visit(ALICE, `/app/forms/${forms.CLEANUP}?tab=responses`, scheme);
    await form.click('[data-results-sheet] button');
    await form.waitForSelector('[data-results-sheet] a');
    for (let tries = 0; tries < 40 && ![...db.space.values()].some(({ sheet, items: asked }) => sheet && asked); tries += 1) await form.waitForTimeout(250);
    await leave(form);
    const [where, record] = [...db.space].find(([, value]) => value.$type === sheets.KINDS.sheet);
    const [first] = record.workbook.tabs;
    Object.assign(first.cells, sheets.tab('Count', [[['Bringing', sheets.HEAD], ['People', sheets.HEAD_RIGHT]], ['Gloves'], ['Buckets'], ['Litter picker'], ['Coffee']], { at: 'E1' }).cells);
    first.cols = { A: 130, B: 110, C: 128, D: 24, E: 90, F: 58 };
    // For the last scene: the same sheet, when they're done with it.
    const count = (row) => `=COUNTIF(C:C,"*"&E${row}&"*")`;
    made = structuredClone(record.workbook);
    for (const row of [2, 3, 4, 5]) made.tabs[0].cells[`F${row}`] = { v: count(row) };
    Object.assign(made.tabs[0].cells, { C3: { v: 'Gloves, Coffee' }, C5: { v: 'Buckets, Coffee' } });

    const page = await sheets.editor(scheme, where.split('|')[2]);
    const take = scene('sheets');
    const { sam } = await sheets.join(page, scheme, take, 'C14');
    take.page = page;
    await take.picture();
    say('Answers arrive in AT Sheets', take.clock + 0.3);
    take.wait(0.6);
    await frame(take, 0, 96, 760, 0.9);
    take.wait(1.5);
    say('Count them with a formula', take.clock);
    await tap(take, cell('F2'), { over: 0.7 }, { settle: 120 });
    await take.type(count(2), { each: 0.05 });
    take.wait(0.2);
    await take.press('Enter', { settle: 150, after: 0.35 });
    await sweep(take, 'F2', 'F5', 0.45);
    await take.press('Meta+d', { settle: 150, after: 0.5 });
    say('Turn them into a chart', take.clock);
    take.away(0.8);
    await tap(take, cell('E2'), { over: 0.5 }, { settle: 120 });
    await menu(take, 'Insert', 'Chart', 0.45);
    await take.click({ settle: 800, fade: 0.25 });
    take.wait(0.4);
    await tap(take, '[data-chart-close]', { over: 0.5 }, { settle: 400, fade: 0.2 });
    const chart = await take.box('.sheet-chart');
    const grip = { x: chart.x + chart.width * 0.5, y: chart.y + 14, width: 0, height: 0 };
    await take.drag(grip, { ...grip, x: grip.x + 1106 - chart.width - chart.x }, 0.6);
    say('It keeps up as others work', take.clock);
    sam.in(0).move(cell('C3'), { over: 0.4 }).click().type('Gloves, Coffee\n', { each: 0.06 }).wait(0.1).move(cell('C5'), { over: 0.3 }).click().type('Buckets, Coffee\n', { each: 0.06 });
    await finish(take, 0.2);
    await page.waitForTimeout(300);
    await take.picture(0.2);
    take.wait(1.3);
    await leave(page, sam.page);
    return [take];
  },

  // A talk for the day, then shown to everyone.
  async decks({ scheme, scene, say }) {
    await world(scheme);
    const [big, sub, note] = talk.HAUL;
    const found = { ...talk.PIECES.found, items: [talk.PIECES.found.items[0], { ...big, y: 60 }, sub, { ...note, text: { ...note.text, paras: [{ runs: [{ t: 'Fewer bottles' }] }] } }] };
    talk.putDeck(talk.TALK, 'Welcome, volunteers', talk.talk([{ ...talk.PIECES.title, text: { title: talk.TITLE, subtitle: 'Saturday, from the north steps' } }, found, PLACES, { ...talk.PIECES.map, transition: { type: 'morph', ms: 1000 } }], scheme === 'dark' ? 'daylight-dark' : 'daylight'));
    const open = (did, path, sharp = 1) => talk.editor(scheme, path, { did, sharp, people: PEOPLE });
    const page = await open(ALICE, `/app/decks/${talk.TALK}`, 3);
    const take = scene('decks');
    const there = async (one) => { await talk.drawn(one); await talk.quiet(one); };
    const second = (one) => one.click(talk.card(2));
    const [sam, ines] = await invite(page, take, { open, ready: there, alike: talk.same, before: [second, second] });
    await second(page);
    await page.mouse.move(take.where().x, take.where().y);
    await page.waitForTimeout(700);
    await presenting(page);
    await take.picture();
    say('Make the talk in AT Deck', take.clock + 0.3);
    sam.in(0.5).move(talk.on(1545, 790), { over: 0.6 }).click({ twice: true }).press('Meta+ArrowDown').type(' since the refill tap opened', { each: 0.07 });
    ines.in(0.7).move(talk.on(1480, 175), { over: 0.6 }).drag(talk.on(1480, 435), { over: 1 });
    take.wait(2.2);
    say('Change the whole look at once', take.clock);
    await tap(take, talk.tool('panel:design'), { over: 0.8 }, { settle: 700, fade: 0.2 });
    await finish(take, 0.1);
    await tap(take, '.deck-theme:has-text("Harbor")', { over: 0.6, x: 0.5, y: 0.45 }, { settle: 900, fade: 0.35 });
    take.wait(1.4);
    say('Then show everyone', take.clock);
    await tap(take, '.deck-present__main', { over: 0.8 }, { settle: 500, fade: 0.25 });
    take.hide();
    take.wait(1.1);
    const next = (seconds) => take.play(seconds, { act: () => page.keyboard.press('ArrowRight') });
    await next(1);
    take.wait(1);
    await next(1.4);
    take.wait(1.7);
    await leave(page, sam.page, ines.page);
    return [take];
  },

  // All of it, in one place.
  async end({ scheme, scene, say }) {
    const blobs = await world(scheme);
    besides();
    db.space.delete(key(ALICE, 'cc.coffeencode.docs.document', '3lother1'));
    const inside = (minutes) => ({ folder: 'cleanup', updatedAt: minutesAgo(minutes) });
    putDocument(NOTES, leaflet('Cleanup plan', p('Saturday, from the north steps to the southern cove. Low tide is at 7:31.'), h('What to bring'), ul('Boots for the rock pools', 'Gloves, forty pairs', 'My van, for the heavy bags', 'Coffee for everyone'), picture(await upload(browser, HAUL), 'Sam and Ines beside 42 bags of litter')), inside(40));
    forms.putForm(forms.CLEANUP, { items: [Q.bring, Q.shift], settings: { look: forms.lookOf(blobs) }, ...inside(25) });
    sheets.putSheet(sheets.BUDGET, `${forms.TITLE} (Responses)`, made?.tabs ?? [sheets.budget()], inside(12));
    talk.putDeck(talk.TALK, 'Welcome, volunteers', talk.talk(['found', 'map'], scheme === 'dark' ? 'harbor-dark' : 'harbor'), inside(3));
    const page = await visit(ALICE, '/app/folders/cleanup', scheme, { people: PEOPLE });
    await page.waitForSelector('.doc-list__item');
    await page.waitForTimeout(1200);
    const take = scene('suite', page);
    await take.picture();
    say('Keep it all in one folder', take.clock + 0.3);
    take.wait(1.2);
    await tap(take, '[data-home-layout="grid"]', { over: 0.9, x: 0.5 }, { settle: 2500, fade: 0.35 });
    take.still = take.clock + 1;
    take.wait(1.3);
    say('Bring in Word, Excel and PowerPoint', take.clock);
    await tap(take, '[data-menu-button="import"]', { over: 0.6, x: 0.5, y: 0.5 }, { settle: 300, fade: 0.15 });
    await take.look('[data-menu-button="import"]', { width: 760, x: 0.3, y: 3.4, over: 0.9 });
    take.wait(0.5);
    for (const kind of ['document', 'sheet', 'deck']) {
      await take.move(`[data-import-kind="${kind}"]`, { over: 0.35, x: 0.7, y: 0.5 });
      await take.picture(0.08);
      take.wait(0.3);
    }
    take.away(0.8);
    say('Free, with no ads', take.clock);
    await take.press('Escape', { settle: 200, fade: 0.2, after: 0 });
    await take.move({ x: 1040, y: 610, width: 0, height: 0 }, { over: 0.9 });
    take.wait(2.1);
    await leave(page);
    return [take];
  },
};
let kept, made;

// The whole film, or some of its scenes to look at.
export async function suite(scheme, wanted = Object.keys(SCENES)) {
  await world(scheme);
  return filmed(undefined, async (folder) => {
    const { say, until } = captions();
    const takes = [];
    let clock = 0;
    const scene = (set, page = null, at = clock, size = WINDOW) => new Take(page, at, size, { folder, set });
    for (const name of wanted) {
      const began = clock;
      takes.push(...await SCENES[name]({ scheme, scene, say }));
      clock = takes.at(-1).clock;
      console.log(`  ${name}: ${(clock - began).toFixed(1)} seconds`);
    }
    return { takes, words: until(clock), length: clock, still: takes.at(-1).still ?? clock - 1, least: 60, most: 80, folder };
  });
}
export const STORIES = { tour: (scheme) => suite(scheme) };
