// What happens in each video. They follow one document, Maya's notes from
// three days on the coast, from the first line to finding it again later.

import { browser } from '../../test/browser/harness.mjs';
import {
  ALICE, begin, BOB, BRING, db, fieldNotes, h, INTRO, leaflet, key, LINKS, minutesAgo, NOTES, openDocument, p, paste, PEOPLE, picture, put, putDocument, steady, TIDES, ul, visit, withLive,
} from './app.mjs';
import { captions, HALF, meet, Take, typeTogether } from './film.mjs';

const EDITOR = '.doc-page__editor';
const TRIP = { folder: 'travel', tags: ['t-ideas'] };
const shelves = () => {
  put('folder', 'travel', { name: 'Travel' });
  put('tag', 't-ideas', { name: 'Ideas', color: 'blue' });
};
// Puts the cursor at the end of a line, by clicking there.
const endOf = async (take, selector, options) => {
  const box = await take.box(selector);
  const text = await take.page.locator(selector).first().evaluate((line) => { const range = document.createRange(); range.selectNodeContents(line); const { right } = range.getBoundingClientRect(); return right; });
  await take.move({ x: Math.min(text + 4, box.x + box.width - 2), y: box.y, width: 2, height: box.height }, options);
  await take.click({ settle: 150 });
};

export const STORIES = {
  async icons(scheme) {
    await begin(browser, scheme);
    shelves();
    putDocument(NOTES, fieldNotes(), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    const line = (n) => `${EDITOR} li:nth-child(${n}) p`;
    await take.picture();
    say('Type {:} and a name', 0.1);
    take.wait(0.5);
    await take.look(line(2), { width: 640, x: 0.42, y: 1.6, over: 1.1 });
    for (const [n, name] of [[3, 'coffee'], [2, 'map'], [1, 'shoe']]) {
      await endOf(take, line(n), { over: n === 3 ? 0.9 : 0.45 });
      await take.type(` :${name}`, { each: n === 3 ? 0.075 : 0.045 });
      await page.waitForSelector('.icon-suggest:not([hidden]) .icon-suggest__item svg', { timeout: 4000 });
      await page.waitForTimeout(500);
      take.wait(0.12);
      await take.picture();
      take.wait(n === 3 ? 0.6 : 0.45);
      // The second one steams.
      if (n === 3) await take.press('ArrowDown', { after: 0.4 });
      await take.press('Enter', { after: n === 3 ? 0.45 : 0.15 });
    }
    say('Change its color and size', take.clock);
    await take.move(`${line(3)} .doc-icon`, { over: 0.6, x: 0.5, y: 0.5 });
    await take.click();
    await take.look(line(3), { width: 560, x: 0.36, y: 1.6, over: 0.7 });
    take.wait(0.2);
    await take.move('.icon-controls__color', { over: 0.5 });
    await take.click({ act: () => page.fill('[data-icon-color]', '#c2570c') });
    take.wait(0.15);
    await take.move('.icon-controls [data-size="200"]', { over: 0.45 });
    await take.click();
    take.wait(0.5);
    const still = take.clock - 0.35;
    say('Font Awesome, built in', take.clock);
    await take.move(`${EDITOR} h1`, { over: 0.8, x: 0.4 });
    take.away(1.1, take.clock - 0.8);
    await take.click();
    take.wait(1.5);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async sharing(scheme) {
    const blobs = await begin(browser, scheme);
    shelves();
    putDocument(NOTES, fieldNotes({ picture: blobs.cove }), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const owner = new Take(page, 0);
    await owner.picture();
    say('Share it with a link', 0.1);
    owner.wait(0.35);
    await owner.move('.doc-bar__share[data-action="share"]', { over: 0.8 });
    await owner.click();
    await owner.look('.share-dialog__card', { width: 640, over: 0.8 });
    owner.wait(0.15);
    await owner.move('[data-share-access]', { over: 0.6 });
    await owner.click({ act: () => page.selectOption('[data-share-access]', 'link') });
    await owner.look('.share-dialog__card', { width: 800, over: 0.5 });
    owner.wait(0.7);
    await owner.move('[data-share-confirm-button]', { over: 0.6 });
    await owner.click({ settle: 600 });
    await owner.look('.share-dialog__card', { width: 700, over: 0.4 });
    owner.wait(0.3);
    await owner.move('[data-share-role]', { over: 0.5 });
    await owner.click({ act: () => page.selectOption('[data-share-role]', 'commenter'), settle: 600 });
    owner.wait(0.15);
    await owner.move('[data-share-copy]', { over: 0.5 });
    await owner.click({ settle: 400 });
    owner.wait(0.45);

    // Wide enough for comments to sit beside the page.
    const size = { width: 1260, height: 720 };
    const shared = await visit(BOB, `/app/document/${ALICE}/${NOTES}`, scheme, { size });
    await shared.waitForSelector('[data-shared-ready]');
    await shared.waitForTimeout(1200);
    const reader = new Take(shared, owner.clock, size);
    await reader.picture();
    say('Reading it takes no account', reader.clock + 0.1);
    reader.wait(1.5);
    const from = await reader.words('[data-shared-article]', 'wrong twice');
    say('And friends can comment', reader.clock + 0.5);
    await reader.drag(from, from, 0.5);
    await reader.move('.comment-add', { over: 0.45 });
    await reader.click();
    await reader.look('[data-comment-composer]', { width: 760, x: 0, y: 0.4, over: 0.8 });
    await reader.type('Told you to bring two!', { each: 0.05 });
    reader.wait(0.15);
    await reader.move('[data-composer-submit]', { over: 0.45 });
    await reader.click({ settle: 700 });
    const still = reader.clock + 0.3;
    reader.wait(1.6);
    await page.close();
    await shared.close();
    return { takes: [owner, reader], words: until(reader.clock), length: reader.clock, still };
  },

  // The one film with two windows all the way, and longer than the others.
  async live(scheme) {
    const blobs = await begin(browser, scheme);
    return withLive(async () => {
      putDocument(NOTES, leaflet('Field notes', p('Three days on the coast, written up while they’re still fresh.'), picture(blobs.cove, 'The southern cove at sunset'), h('What to bring next time'), ul('Waterproof boots', 'A paper map'), h('Next time'), p('')));
      [['Films from the headland', 90], ['Fish stew for six', 1500], ['Places to stay', 4000]].forEach(([title, minutes], index) => put('document', `3lsamsown${index}`, { title, document: leaflet(title, p('…')), updatedAt: minutesAgo(minutes) }, BOB));
      const page = await openDocument(scheme, NOTES, { size: HALF });
      const theirs = await visit(BOB, '/app/docs', scheme, { size: HALF });
      await theirs.waitForSelector('.doc-list__item');
      await theirs.waitForTimeout(600);
      const { say, until } = captions();
      const both = [[page, ALICE], [theirs, BOB]].map(([one, did]) => {
        const { displayName, avatar } = PEOPLE[did];
        return Object.assign(new Take(one, 0, HALF), { who: { name: displayName.split(' ')[0], avatar } });
      });
      const [owner, guest] = both;
      const pause = (seconds) => both.forEach((take) => take.wait(seconds));
      guest.hidden.push({ from: -1 });
      await meet(both);

      say('Add someone by their handle', 0.1);
      owner.wait(0.5);
      await owner.move('.doc-bar__share[data-action="share"]', { over: 0.8, x: 0.5 });
      await owner.click();
      await owner.look('[data-share-add]', { width: 500, y: 0.7, over: 0.8 });
      await owner.move('[data-share-handle]', { over: 0.7 });
      await owner.click({ settle: 150 });
      await owner.type('sam.example', { each: 0.08 });
      owner.wait(0.3);
      await owner.move('[data-share-add] button[type="submit"]', { over: 0.6, x: 0.5 });
      await owner.click({ act: async () => {
        const { x, y } = owner.where();
        await page.mouse.click(x, y);
        // Adding the first person gives the document a new address.
        await page.waitForURL('**/app/shared/**', { timeout: 20000 });
        await page.waitForSelector('[data-share-dialog][open] .share-people .share-person img', { timeout: 15000 });
        await steady(page);
      }, settle: 700, fade: 0.25 });
      await owner.look('.share-people .share-person', { width: 500, y: 1.2, over: 0.7 });
      owner.wait(1);
      say('Send them the link', owner.clock);
      await owner.move('[data-share-people] .share-dialog__copy', { over: 0.7 });
      await owner.click({ settle: 400 });
      owner.wait(0.6);
      const address = await page.evaluate(() => navigator.clipboard.readText());
      await owner.move('[data-share-dialog] .share-dialog__footer .button--primary', { over: 0.6, x: 0.5 });
      owner.away(0.8, owner.clock - 0.2);
      await owner.click({ settle: 300 });

      // Sam opens it.
      guest.clock = owner.clock;
      guest.quiet = guest.clock;
      await theirs.goto(address);
      await steady(theirs);
      for (const one of both) {
        // Names stay up while someone writes. Here that would depend on how
        // long each picture takes. And there's room to scroll past the picture.
        await one.page.addStyleTag({ content: '.live-cursor__name { animation: none; transition: opacity .1s; } .is-still .live-cursor__name { opacity: 0; } .ProseMirror { padding-bottom: 150px !important; }' });
        await one.page.waitForSelector('.live-face img');
        await one.page.waitForFunction((image) => document.querySelector(image)?.naturalWidth > 0, `${EDITOR} img`);
        await one.page.evaluate(() => { document.body.classList.add('is-still'); window.scrollTo(0, 0); });
      }
      await page.waitForTimeout(700);
      await guest.picture(0.35);
      owner.wait(0.5);
      await owner.picture(0.25);
      say('See who’s here', owner.clock);
      for (const take of both) await take.look('.live-face', { width: 330, x: 0.5, y: 0.5, over: 0.9, at: owner.clock + 0.2 });
      owner.wait(2.3);
      guest.clock = owner.clock;

      const words = (one) => one.locator(EDITOR).evaluate((editor) => {
        const copy = editor.cloneNode(true);
        copy.querySelectorAll('.live-cursor').forEach((mark) => mark.remove());
        return [...copy.querySelectorAll('h1, h2, p')].map((line) => line.textContent).join('\n');
      });
      const same = async () => {
        for (const from = Date.now(); Date.now() - from < 8000;) {
          if (await words(page) === await words(theirs)) return;
          await page.waitForTimeout(25);
        }
        throw new Error('The two windows never had the same words');
      };
      say('Write at the same time', owner.clock);
      const last = `${EDITOR} > p:last-child`;
      const near = { width: 340, x: 0, y: 1.85, over: 1 };
      for (const take of both) {
        const at = take.clock;
        await take.scroll('html', 412, 1);
        await take.look(`${EDITOR} > h2:nth-of-type(2)`, { ...near, at });
      }
      await owner.move(last, { over: 0.7, x: 0.05 });
      await owner.click({ settle: 100 });
      owner.hide();
      await endOf(guest, `${EDITOR} li:nth-child(2) p`, { over: 0.6 });
      for (const take of both) await take.page.evaluate(() => document.body.classList.remove('is-still'));
      await guest.press('Enter', { settle: 700 });
      await meet(both);
      await typeTogether(both, [[guest, 'Coffee, twice as much\nBinoculars for the seals'], [owner, 'Leave by seven, stay for sunset.', 0.5]], same, { each: 0.1 });
      await page.waitForTimeout(700);
      await meet(both);
      pause(0.8);
      const still = owner.clock - 0.2;

      say('Change each other’s words', owner.clock);
      const word = await guest.words(last, 'seven');
      await guest.drag(word, word, 0.5);
      await page.waitForSelector('.live-selection');
      await page.waitForTimeout(200);
      await meet(both);
      pause(0.6);
      await typeTogether(both, [[guest, 'six']], same, { each: 0.12 });
      await page.waitForTimeout(700);
      await meet(both);
      pause(0.7);
      await typeTogether(both, [[owner, ' Fine.']], same, { each: 0.1 });
      await page.waitForTimeout(700);
      await meet(both);
      pause(0.9);

      say('You both have the latest', owner.clock);
      for (const take of both) {
        const at = take.clock;
        await take.page.evaluate(() => document.body.classList.add('is-still'));
        await take.page.waitForTimeout(200);
        await take.picture(0.4);
        take.away(1.2, at);
      }
      pause(2.8);
      const end = owner.clock;
      await Promise.all([page, theirs].map((one) => one.close()));
      return { takes: [both], words: until(end), length: end, still, least: 20, most: 30 };
    });
  },

  async tour(scheme) {
    const blobs = await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('', p('')), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Write it', 0.1);
    take.wait(0.4);
    await take.look(EDITOR, { width: 760, x: 0.45, y: 0, over: 1 });
    await take.move(`${EDITOR} > :first-child`, { over: 0.6, x: 0.2 });
    await take.click();
    await take.type('Field notes', { each: 0.07 });
    await take.press('Enter', { after: 0.1 });
    await take.type('Three days on the coast, and the tide tables were wrong twice.', { each: 0.034 });
    take.wait(0.4);
    // The same page, a few days of writing later.
    await page.waitForTimeout(2500);
    putDocument(NOTES, leaflet('Field notes', p(INTRO), picture(blobs.cove, 'The southern cove at sunset'), h('What to bring next time'), ul(`${BRING[0]} :shoe-prints:`, `${BRING[1]} :map:`, `${BRING[2]} :mug-hot:`), h('Tide log'), TIDES, h('Next time'), p('Start at the north steps and finish at the southern cove.')), TRIP);
    const full = await openDocument(scheme);
    await full.waitForSelector('.doc-icon svg');
    take.page = full;
    say('Add pictures, tables and icons', take.clock);
    take.away(0.8);
    await take.picture(0.35);
    take.wait(1);
    const still = take.clock - 0.1;
    await take.scroll('html', 760, 1.7);
    take.wait(0.9);
    await take.scroll('html', -760, 0.9);
    say('It stays private', take.clock);
    await take.look('[data-doc-visibility]', { width: 480, x: 0.4, y: 0.5, over: 0.8 });
    await take.move('[data-doc-visibility]', { over: 0.8 });
    take.wait(1);
    say('Share it when you’re ready', take.clock);
    take.away(0.8);
    await take.move('.doc-bar__share[data-action="share"]', { over: 0.8 });
    await take.click();
    await take.look('.share-dialog__card', { width: 780, over: 0.8 });
    take.wait(1.3);
    await page.close();
    await full.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async writing(scheme) {
    await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('Field notes', h('Tide log'), p(''), p('')), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Type {/} for any block', 0.1);
    take.wait(0.4);
    const line = `${EDITOR} > p:nth-child(3)`;
    await take.look(line, { width: 760, x: 0.46, y: 5.5, over: 1 });
    await take.move(line, { over: 0.8, x: 0.05 });
    await take.click();
    await take.type('/', { each: 0.05 });
    await page.waitForTimeout(150);
    await take.picture();
    take.wait(0.6);
    await take.type('tab', { each: 0.1, settle: 60 });
    take.wait(0.4);
    await take.press('Enter', { settle: 350, after: 0.3 });
    await take.look('.doc-table-picker', { width: 760, x: 0.3, y: 0.6, over: 0.6 });
    await take.move('.doc-table-picker__grid > :nth-child(23)', { over: 0.7, x: 0.5, y: 0.5 });
    take.wait(0.2);
    await take.click();
    say('Tables fill in with {tab}', take.clock);
    await take.look(`${EDITOR} table`, { width: 800, y: 0.5, over: 0.7 });
    take.wait(0.3);
    for (const cell of ['Day', 'Low tide', 'Notes', 'Friday', '06:42', 'Rock pools', 'Saturday', '07:31', 'Seals at the point']) {
      await take.type(cell, { each: 0.03 });
      if (cell !== 'Seals at the point') await take.press('Tab', { settle: 30, fade: 0, after: 0.06 });
    }
    const still = take.clock + 0.15;
    take.wait(0.4);
    say('Markdown works too', take.clock);
    await take.look(`${EDITOR} table`, { width: 800, y: 1, over: 0.7 });
    await take.move(`${EDITOR} > p:last-child`, { over: 0.6, x: 0.05 });
    await take.click({ settle: 100 });
    await take.type('## Next time', { each: 0.07, settle: 20 });
    await take.press('Enter', { settle: 60 });
    await take.type('- Leave the house by six', { each: 0.06, settle: 20 });
    take.wait(0.3);
    take.away(1.1);
    take.wait(1.8);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async templates(scheme) {
    const blobs = await begin(browser, scheme);
    shelves();
    put('template', '3ltripjournal', { title: 'Trip journal', description: 'One page for each day away.', document: leaflet('Trip journal', p('**Where:** [Place]'), p('**Weather:** [Sun, fog or rain]'), h('Today'), p('[The best thing we saw]'), h('Worth remembering'), ul('[Something to bring next time]')) });
    putDocument(NOTES, fieldNotes({ picture: blobs.cove }), TRIP);
    const { say, until } = captions();
    const home = await visit(ALICE, '/app/docs', scheme);
    await home.waitForSelector('.doc-list__item');
    await home.waitForSelector('.template-card__use');
    await home.waitForTimeout(700);
    const take = new Take(home, 0);
    await take.picture();
    say('Start from a template', 0.1);
    take.wait(0.5);
    await take.look('.template-card', { width: 760, x: 1.2, y: 0.5, over: 1 });
    await take.move('.template-card__use', { over: 1 });
    await take.click({ act: async () => { const { x, y } = take.where(); await home.mouse.click(x, y); await home.waitForURL('**/app/document/*'); await home.waitForSelector(EDITOR); await home.addStyleTag({ content: '* { caret-animation: manual; } .ProseMirror { caret-color: #1a73e8; } ::-webkit-scrollbar { display: none; }' }); }, settle: 700, fade: 0.3 });
    take.away(0.01);
    take.wait(0.5);
    say('Fill in the blanks with {tab}', take.clock);
    await take.look(EDITOR, { width: 760, x: 0.42, y: 0.3, over: 0.8 });
    take.wait(1);
    // The first one is chosen already.
    for (const answer of ['The southern cove', 'Sun, at last', 'Seals, two of them, asleep on a rock', 'More coffee']) {
      await take.type(answer, { each: 0.038 });
      if (answer !== 'More coffee') await take.press('Tab', { settle: 60, fade: 0.05, after: 0.18 });
    }
    const still = take.clock + 0.2;
    take.wait(0.5);
    say('Or save any document as one', take.clock);
    take.away(0.8);
    await take.move('.doc-menubar__item >> nth=0', { over: 0.7 });
    await take.click();
    await take.look('.doc-menu', { width: 760, x: 0.5, y: 0.5, over: 0.7 });
    await take.move('.doc-menu__item:has-text("Save as template")', { over: 0.6 });
    take.wait(0.2);
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('.app-dialog .doc-dialog__card', { width: 980, over: 0.7 });
    take.wait(2);
    await home.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async spelling(scheme) {
    await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('Field notes', p('We definately left too late on Saturday, but the fog waited for us.'), p('It lifted from Skerrow Point at ten, and there were seals on every rock.')), TRIP);
    const page = await openDocument(scheme, NOTES, { spelling: true });
    await page.waitForSelector('.doc-lint--spelling', { timeout: 20000 });
    await page.waitForTimeout(800);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('It checks as you write', 0.1);
    take.wait(0.6);
    await take.look(`${EDITOR} > p`, { width: 640, x: 0.4, y: 3, over: 1.1 });
    take.wait(0.8);
    const word = (text) => `.doc-lint--spelling:has-text("${text}")`;
    await take.move(word('definately'), { over: 0.9 });
    await take.click();
    say('Fix it with a click', take.clock);
    take.wait(0.8);
    await take.move('.draft-spell-pop__suggestion:text-is("definitely")', { over: 0.6 });
    take.wait(0.2);
    await take.click({ settle: 1200 });
    take.wait(0.7);
    await take.move(word('Skerrow'), { over: 0.8 });
    await take.click();
    say('Teach it your own words', take.clock);
    const still = take.clock + 0.6;
    take.wait(0.9);
    await take.move('.draft-spell-pop__minor:has-text("dictionary")', { over: 0.6 });
    take.wait(0.2);
    await take.click({ settle: 1400 });
    take.wait(0.9);
    say('Checked right in your browser', take.clock);
    take.away(1.1);
    take.wait(2.1);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async bluesky(scheme) {
    await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('Field notes', p(INTRO), h('Saturday'), p('')), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Mention people with {@}', 0.1);
    take.wait(0.4);
    const last = `${EDITOR} > p:last-child`;
    await take.look(last, { width: 720, x: 0.44, y: 2, over: 1 });
    await take.move(last, { over: 0.8, x: 0.05 });
    await take.click();
    await take.type('Out to the point with @sam', { each: 0.055 });
    await page.waitForSelector('.mention-picker--editor:not([hidden]) li img');
    await page.waitForTimeout(400);
    await take.picture();
    take.wait(0.9);
    await take.press('Enter', { after: 0.15 });
    await take.type('to look for seals.', { each: 0.045 });
    take.wait(0.3);
    await take.press('Enter', { after: 0.15 });
    say('Paste a Bluesky link', take.clock);
    take.wait(0.5);
    take.hide();
    await paste(page, LINKS.bluesky);
    await page.waitForSelector('.prose-bsky-embed__frame');
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await take.picture(0.3);
    await take.look('.prose-bsky-embed__frame', { width: 1000, y: 0.3, over: 0.9 });
    take.wait(1);
    await take.scroll('html', 300, 1);
    say('The post joins your page', take.clock);
    const still = take.clock + 0.6;
    await take.look('.prose-bsky-embed__frame', { width: 840, over: 1 });
    take.wait(2.6);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async embeds(scheme) {
    await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('Field notes', p('Sam filmed the whole walk, from the headland down to the cove.'), p('')), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Paste a YouTube link', 0.1);
    take.wait(0.4);
    const last = `${EDITOR} > p:last-child`;
    await take.look(last, { width: 860, y: 2.4, over: 1 });
    await take.move(last, { over: 0.8, x: 0.05 });
    await take.click();
    take.wait(0.3);
    take.hide();
    await paste(page, LINKS.youtube);
    await page.waitForSelector('[data-social-load]');
    await page.waitForTimeout(500);
    await take.picture(0.2);
    take.wait(0.9);
    say('It loads when someone clicks', take.clock);
    await take.move('[data-social-load]', { over: 0.8, x: 0.5 });
    take.wait(0.2);
    await take.click({ settle: 900, fade: 0.25 });
    take.away(0.8);
    // Down to the player's controls.
    const seen = 190;
    await take.scroll('html', seen, 0.8);
    const still = take.clock + 0.6;
    await take.live(2);
    say('Add Mastodon, X or Facebook posts', take.clock);
    take.hide();
    // A real click: the player has the keyboard now.
    await page.click(last);
    await page.waitForTimeout(100);
    await paste(page, LINKS.mastodon);
    await page.waitForSelector('.social-embed--mastodon iframe');
    await page.waitForTimeout(1800);
    const down = await page.locator('.social-embed--mastodon').evaluate((post) => post.getBoundingClientRect().top + scrollY - 190);
    await page.evaluate((top) => window.scrollTo(0, top), seen);
    await take.scroll('html', down - seen, 1.2);
    take.wait(2.8);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async importing(scheme) {
    await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('', p('')));
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Bring in Markdown or Word', 0.1);
    take.wait(0.3);
    const menu = async (item, over = 0.6) => {
      await take.move('.doc-menubar__item >> nth=0', { over });
      await take.click({ settle: 200 });
      await take.move(`.doc-menu__item:has-text("${item}")`, { over });
    };
    await menu('Import Markdown', 0.75);
    take.wait(0.3);
    await take.click({ act: async () => {
      await page.keyboard.press('Escape');
      await page.setInputFiles('[data-doc-import-file]', { name: 'field-notes.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Field notes\n\n${INTRO}\n\n## What to bring next time\n\n${BRING.map((one) => `- ${one}`).join('\n')}\n\n## Next time\n\nStart at the north steps and finish at the southern cove.\n`) });
      await page.waitForSelector(`${EDITOR} li`);
      await page.evaluate(() => window.scrollTo(0, 0));
    }, settle: 500, fade: 0.35 });
    await take.look(EDITOR, { width: 860, x: 0.46, y: 0.35, over: 0.9 });
    take.wait(1.9);
    take.away(0.8);
    say('Download it any way you like', take.clock);
    const files = [];
    const land = (name, kind, color) => files.push({ at: take.clock + 0.05, name, kind, color, x: 1230, y: 250 + files.length * 112 });
    for (const [item, kind, color] of [['Download as Word', 'DOC', '#2b579a'], ['Download as Markdown', 'MD', '#5f6368'], ['Download as web page', 'WEB', '#e8710a']]) {
      await menu(item, files.length ? 0.38 : 0.65);
      const got = page.waitForEvent('download');
      await take.click({ settle: 150 });
      land((await got).suggestedFilename(), kind, color);
      take.wait(0.15);
    }
    await menu('Download as PDF', 0.38);
    await take.click({ settle: 150 });
    // The browser's own print window makes this one, so it has no download.
    land(files[0].name.replace(/\.docx$/, '.pdf'), 'PDF', '#c5221f');
    const still = take.clock + 0.8;
    take.wait(2.1);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, files };
  },

  async history(scheme) {
    const blobs = await begin(browser, scheme);
    shelves();
    const whole = fieldNotes({ picture: undefined });
    putDocument(NOTES, leaflet('Field notes', p('Three days on the coast.'), h('What to bring next time'), ul(BRING[0])), TRIP);
    const version = (minutes, kind, content, name) => put('version', `3lversion${minutes}`, { document: NOTES, createdAt: minutesAgo(minutes), kind, title: 'Field notes', content, ...(name ? { name } : {}) });
    version(3, 'auto', leaflet('Field notes', p('Three days on the coast.'), h('What to bring next time'), ul(...BRING)));
    version(22, 'manual', whole, 'With the tide log');
    version(23, 'auto', whole);
    version(41, 'auto', leaflet('Field notes', p(INTRO), h('What to bring next time'), ul(...BRING)));
    version(1460, 'manual', leaflet('Field notes', p(INTRO), picture(blobs.fog, 'Seals in the fog')), 'First draft');
    version(1475, 'auto', leaflet('Field notes', p(INTRO)));
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Cut too much?', 0.1);
    take.wait(1);
    await take.move('.doc-bar__actions [data-action="versionHistory"]', { over: 0.9 });
    await take.click({ settle: 600, fade: 0.2 });
    say('Drafts are saved as you write', take.clock);
    await take.look('[data-doc-versions]', { width: 540, x: 0.5, y: 0.4, over: 0.9 });
    take.wait(1.3);
    await take.move('.doc-versions__item:has-text("With the tide log")', { over: 0.7 });
    take.wait(0.2);
    await take.click({ settle: 500, fade: 0.2 });
    say('Look back at any of them', take.clock);
    take.away(0.9);
    const still = take.clock + 1.2;
    take.wait(2.3);
    await take.move('[data-version-restore]', { over: 0.7 });
    say('Restore one with a click', take.clock - 0.4);
    take.wait(0.2);
    await take.click({ settle: 700, fade: 0.25 });
    await take.move('[data-version-close]', { over: 0.6 });
    await take.click({ settle: 400, fade: 0.2 });
    await take.look(EDITOR, { width: 860, y: 0.42, over: 0.9 });
    take.wait(2.4);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async folders(scheme) {
    await begin(browser, scheme);
    db.space.get(key(ALICE, 'cc.coffeencode.docs.settings', 'self')).features = ['docSharing', 'icons', 'socialEmbeds'];
    put('folder', 'travel', { name: 'Travel' });
    put('folder', 'recipes', { name: 'Recipes' });
    put('tag', 't-ideas', { name: 'Ideas', color: 'blue' });
    put('tag', 't-draft', { name: 'Draft', color: 'orange' });
    const list = [['Field notes', 2], ['Packing list', 60, 'travel', ['t-ideas']], ['Fish stew for six', 300, 'recipes'], ['Letter to the coast watch', 1500, undefined, ['t-draft']], ['Train times', 1600, 'travel'], ['Books to take', 3000, undefined, ['t-ideas']]];
    list.forEach(([title, minutes, folder, tags = []], index) => putDocument(index ? `3lother${index}` : NOTES, leaflet(title, p('…')), { updatedAt: minutesAgo(minutes), ...(folder ? { folder } : {}), tags }));
    // Narrow enough to see a document's name and its buttons together.
    const size = { width: 868, height: 496 };
    const page = await visit(ALICE, '/app/docs', scheme, { size });
    await page.waitForSelector('.doc-list__item');
    await page.waitForTimeout(600);
    const { say, until } = captions();
    const take = new Take(page, 0, size);
    const row = `.doc-list__item[data-rkey="${NOTES}"]`;
    await take.picture();
    say('Move it to a folder', 0.1);
    take.wait(0.4);
    await take.move(`${row} [data-move]`, { over: 1, x: 0.5 });
    await take.click({ settle: 250 });
    take.wait(0.35);
    await take.move('.org-pop__item:has-text("Travel")', { over: 0.55 });
    await take.click({ settle: 400 });
    take.wait(0.5);
    say('Add colored tags', take.clock);
    await take.move(`${row} [data-tags]`, { over: 0.6, x: 0.5 });
    await take.click({ settle: 250 });
    await take.type('Coast', { each: 0.08, settle: 20 });
    take.wait(0.2);
    await take.press('Enter', { settle: 450, after: 0.4 });
    await take.move('.org-pop__item:has-text("Ideas")', { over: 0.5 });
    await take.click({ settle: 300 });
    take.wait(0.5);
    await take.press('Escape', { after: 0.2 });
    say('Then see just what you need', take.clock);
    take.away(1);
    await take.move('.tag-filter:has-text("Ideas")', { over: 1, x: 0.5 });
    take.wait(0.1);
    await take.click({ settle: 300, fade: 0.25 });
    const still = take.clock + 0.6;
    take.wait(2.4);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async finding(scheme) {
    await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('Field notes', p('Three days on the coast, from the north steps to the southern cove.'), h('Friday'), p('Rock pools by the north steps, and lunch out of the wind.'), h('Saturday'), p('Fog until ten, then seals at the point. The best chips are at the harbor.'), h('Sunday'), p('We left the north steps at six and had the southern cove to ourselves.'), h('What to bring next time'), ul(...BRING), h('Tide log'), TIDES, h('Next time'), p('Leave by six, and stay for the sunset.')), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Find any word', 0.1);
    take.wait(0.7);
    await take.press('Meta+Shift+H', { settle: 300, after: 0.2 });
    await take.look('[data-find-bar]', { width: 940, x: 0, y: 1.6, over: 0.9 });
    await take.type('north steps', { each: 0.07, settle: 30 });
    take.wait(0.9);
    say('Change it everywhere', take.clock);
    await take.move('[data-replace-input]', { over: 0.6 });
    await take.click({ settle: 100 });
    await take.type('harbor steps', { each: 0.06 });
    take.wait(0.2);
    await take.move('[data-replace-all]', { over: 0.5, x: 0.5 });
    await take.click({ settle: 400 });
    const still = take.clock - 0.6;
    take.wait(0.9);
    await take.move('[data-find-close]', { over: 0.45, x: 0.5 });
    await take.click({ settle: 200 });
    say('Jump around with the outline', take.clock);
    take.away(0.8);
    await take.move('.doc-menubar__item:text-is("View")', { over: 0.8 });
    await take.click({ settle: 200 });
    await take.move('.doc-menu__item:has-text("Outline")', { over: 0.4 });
    await take.click({ settle: 350, fade: 0.2 });
    take.wait(0.2);
    await take.move('.doc-outline__item:has-text("Tide log")', { over: 0.6 });
    await take.jump();
    take.wait(2.2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },
};
