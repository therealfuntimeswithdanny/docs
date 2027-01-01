// What happens in each video. They follow one document, Maya's notes from
// three days on the coast, from the first line to finding it again later. The one
// about live editing is about a team, in team.mjs.

import { browser } from '../../test/browser/harness.mjs';
import {
  ALICE, begin, BOB, BRING, CAROL, db, fieldNotes, h, INTRO, leaflet, key, LINKS, minutesAgo, NOTES, openDocument, p, paste, picture, put, putDocument, TEAM, TIDES, ul, visit, withOthers,
} from './app.mjs';
import { captions, endOf, Take } from './film.mjs';
import { finish, Mate, share, together } from './mates.mjs';
import { live } from './team.mjs';

export const EDITOR = '.doc-page__editor';
const TRIP = { folder: 'travel', tags: ['t-ideas'] };
const shelves = () => {
  put('folder', 'travel', { name: 'Travel' });
  put('tag', 't-ideas', { name: 'Ideas', color: 'blue' });
};

// --- Sam, who's in the document too ---
const words = (page) => page.locator(EDITOR).evaluate((editor) => {
  const copy = editor.cloneNode(true);
  // The editor puts an empty picture beside someone's cursor.
  copy.querySelectorAll('.live-cursor, .ProseMirror-separator').forEach((mark) => mark.remove());
  return [copy.querySelectorAll('.doc-icon, img, iframe').length, ...[...copy.querySelectorAll('h1, h2, p, th, td')].map((line) => line.textContent)].join('\n');
});
export const same = async (one, other) => { const [a, b] = await Promise.all([one, other].map(words)); return a === b; };
same.differs = async (one, other) => {
  const [a, b] = (await Promise.all([one, other].map(words))).map((all) => all.split('\n'));
  const at = a.findIndex((line, n) => line !== b[n]);
  return `“${a[at]}” is “${b[at]}” for them`;
};
export const ready = async (page) => { await page.waitForSelector(EDITOR, { timeout: 20000 }); await page.addStyleTag({ content: CARET }); await page.waitForTimeout(700); };
const CARET = '* { caret-animation: manual; } .ProseMirror, input, textarea { caret-color: #1a73e8; } ::-webkit-scrollbar { display: none; }';
// Shares what's open in `page` with Sam, who comes in. `before` is what he does
// before he's in the picture, such as putting his cursor somewhere.
async function join(page, scheme, take, before) {
  const address = await share(page, ['sam.example'], ready);
  const theirs = await visit(BOB, address, scheme, { sharp: 1 });
  await ready(theirs);
  await together([page, theirs]);
  await before?.(theirs);
  await page.waitForTimeout(500);
  return new Mate(theirs, take, { same });
}
// Maya's window on a document Sam is in already.
async function withSam(scheme, document, { more = TRIP, before, into, ...options } = {}) {
  putDocument(NOTES, document, more);
  const page = await openDocument(scheme, NOTES, options);
  const take = into ?? new Take(page, 0);
  const sam = await join(page, scheme, take, before);
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
  await page.mouse.move(take.where().x, take.where().y);
  await page.waitForTimeout(200);
  take.page = page;
  return { page, take, sam };
}
// Where a line ends on his page, and his cursor put there.
export const endOn = (selector) => async (his) => {
  await his.locator(selector).first().scrollIntoViewIfNeeded();
  return his.locator(selector).first().evaluate((line) => { const range = document.createRange(); range.selectNodeContents(line); const last = [...range.getClientRects()].at(-1) ?? line.getBoundingClientRect(); return { x: last.right + 2, y: last.top + last.height / 2 }; });
};
export const atEnd = (selector) => async (his) => {
  const { x, y } = await endOn(selector)(his);
  // Not ⌘→ as well: at the end of a line that selects a picture under it.
  await his.mouse.click(x, y);
};

export const STORIES = {
  async icons(scheme) {
    await begin(browser, scheme);
    shelves();
    const { say, until } = captions();
    const line = (n) => `${EDITOR} li:nth-child(${n}) p`;
    const { page, take, sam } = await withSam(scheme, fieldNotes(), { before: atEnd(`${EDITOR} li:nth-child(3) p`) });
    // Sam adds one more, with an icon of its own.
    sam.from(0.15).type('\nBinoculars for the seals', { each: 0.05 }).wait(1.4).type(' :binoc', { each: 0.09 })
      .does(async (his) => { await his.waitForSelector('.icon-suggest:not([hidden]) .icon-suggest__item svg'); await his.keyboard.press('Enter'); }, { settle: 400 });
    await take.picture();
    say('Type {:} and a name', 0.1);
    take.wait(0.5);
    await take.look(line(2), { width: 640, x: 0.42, y: 1.6, over: 1.1 });
    for (const [n, name] of [[3, 'coffee'], [2, 'map'], [1, 'shoe']]) {
      await endOf(take, line(n), { over: n === 3 ? 0.9 : 0.45 });
      await take.type(` :${name}`, { each: n === 3 ? 0.075 : 0.045 });
      await page.waitForSelector('.icon-suggest:not([hidden]) .icon-suggest__item svg', { timeout: 20000 });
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
    const { say, until } = captions();
    const { page, take: owner, sam } = await withSam(scheme, fieldNotes({ picture: blobs.cove }), { before: atEnd(`${EDITOR} > p`), people: TEAM });
    sam.from(0.1).type(' Go for the seals.', { each: 0.07 });
    await owner.picture();
    say('Share it with a link', 0.1);
    owner.wait(0.9);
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
    const shared = await visit(CAROL, `/app/document/${ALICE}/${NOTES}`, scheme, { size, people: TEAM });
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

  live,

  async tour(scheme) {
    const blobs = await begin(browser, scheme);
    shelves();
    putDocument(NOTES, leaflet('', p('')), TRIP);
    const page = await openDocument(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Write it', 0.1);
    take.wait(0.3);
    await take.look(EDITOR, { width: 760, x: 0.45, y: 0, over: 1 });
    await take.move(`${EDITOR} > :first-child`, { over: 0.6, x: 0.2 });
    await take.click();
    await take.type('Field notes', { each: 0.06 });
    await take.press('Enter', { after: 0.1 });
    await take.type('Three days on the coast, and the tide tables were wrong twice.', { each: 0.03 });
    take.wait(0.3);
    // The same page, a few days of writing later, with Sam in it.
    await page.waitForTimeout(2500);
    await page.close();
    const last = `${EDITOR} > p:last-of-type`;
    const { page: full, sam } = await withSam(scheme, leaflet('Field notes', p(INTRO), picture(blobs.cove, 'The southern cove at sunset'), h('What to bring next time'), ul(`${BRING[0]} :shoe-prints:`, `${BRING[1]} :map:`, `${BRING[2]} :mug-hot:`), h('Tide log'), TIDES, h('Next time'), p('Start at the north steps and finish at the southern cove.')), { into: take, before: atEnd(last) });
    await full.waitForSelector('.doc-icon svg');
    say('Add pictures, tables and icons', take.clock);
    take.away(0.8);
    await take.picture(0.35);
    take.wait(0.8);
    const still = take.clock - 0.1;
    await take.scroll('html', 760, 1.5);
    say('Write it together', take.clock);
    sam.in(0.1).type(' Leave by six, and stay for the sunset.', { each: 0.05 });
    await finish(take, 0.3);
    await take.scroll('html', -760, 0.8);
    sam.in(0).move(endOn(`${EDITOR} > p`), { over: 0.4 }).click().type(' Seals, too!', { each: 0.07 });
    await endOf(take, `${EDITOR} h1`, { over: 0.5 });
    await take.type(', May', { each: 0.09 });
    await finish(take, 0.4);
    say('Add people, or share a link', take.clock);
    await take.move('.doc-bar__share[data-action="share"], .doc-bar [data-action="share"]', { over: 0.7 });
    await take.click();
    await take.look('.share-dialog__card', { width: 780, over: 0.8 });
    take.wait(1.9);
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
  },

  async writing(scheme) {
    await begin(browser, scheme);
    shelves();
    const { say, until } = captions();
    const { page, take, sam } = await withSam(scheme, leaflet('Field notes', h('Tide log'), p(''), p('')));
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
    say('Fill in tables together', take.clock);
    await take.look(`${EDITOR} table`, { width: 800, y: 0.5, over: 0.7 });
    take.wait(0.3);
    // Sam does the last row.
    sam.in(0.1).move(`${EDITOR} tr:nth-child(3) td`, { over: 0.5 }).click().type('Saturday\t07:31\tSeals at the point', { each: 0.075 });
    for (const cell of ['Day', 'Low tide', 'Notes', 'Friday', '06:42', 'Rock pools']) {
      await take.type(cell, { each: 0.05 });
      if (cell !== 'Rock pools') await take.press('Tab', { settle: 30, fade: 0, after: 0.08 });
    }
    await finish(take);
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
    take.wait(0.4);
    say('Save your own as a template', take.clock);
    take.away(0.8);
    await take.move('.doc-menubar__item >> nth=0', { over: 0.7 });
    await take.click();
    await take.look('.doc-menu', { width: 760, x: 0.5, y: 0.5, over: 0.7 });
    await take.move('.doc-menu__item:has-text("Save as template")', { over: 0.6 });
    take.wait(0.2);
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('.app-dialog .doc-dialog__card', { width: 980, over: 0.7 });
    take.wait(1.5);
    await take.press('Escape', { settle: 300, fade: 0.2 });
    take.away(0.6);
    // Shared meanwhile, and Sam is in it too.
    await home.waitForTimeout(2500);
    const sam = await join(home, scheme, take, atEnd(`${EDITOR} p >> text=Seals, two of them`));
    say('Or finish it together', take.clock);
    await take.picture(0.3);
    sam.in(0.1).type('. And one swimming!', { each: 0.07 });
    await finish(take, 1.4);
    const still = take.clock - 0.5;
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
  },

  async spelling(scheme) {
    await begin(browser, scheme);
    shelves();
    const { page, take, sam } = await withSam(scheme, leaflet('Field notes', p('We definately left too late on Saturday, but the fog waited for us.'), p('It lifted from Skerrow Point at ten, and there were seals on every rock.')), { spelling: true, before: atEnd(`${EDITOR} > p >> nth=1`) });
    await page.waitForSelector('.doc-lint--spelling', { timeout: 20000 });
    await page.waitForTimeout(800);
    const { say, until } = captions();
    sam.from(0.3).type(' Even the small ones.', { each: 0.08 });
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
    const { say, until } = captions();
    const { page, take, sam } = await withSam(scheme, leaflet('Field notes', p(INTRO), h('Saturday'), p('')), { before: atEnd(`${EDITOR} > p`) });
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
    sam.in(0.1).type(' I’m in!', { each: 0.08 });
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
    const { say, until } = captions();
    const { page, take, sam } = await withSam(scheme, leaflet('Field notes', p('Sam filmed the whole walk, from the headland down to the cove.'), p('')), { before: atEnd(`${EDITOR} > p`) });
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
    // Sam adds one.
    await sam.page.bringToFront();
    await sam.page.locator(last).click();
    await paste(sam.page, LINKS.mastodon);
    await page.bringToFront();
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
    const { say, until } = captions();
    const { page, take, sam } = await withSam(scheme, leaflet('', p('')), { more: {} });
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
    take.wait(0.5);
    say('Then work on it together', take.clock);
    sam.in(0).move(endOn(`${EDITOR} li:nth-child(3) p`), { over: 0.5 }).click().press('Meta+ArrowRight').type('\nBinoculars', { each: 0.09 });
    await finish(take, 0.6);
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
    return { takes: [take], words: until(take.clock), length: take.clock, still, files, most: 17 };
  },

  async history(scheme) {
    const blobs = await begin(browser, scheme);
    shelves();
    const whole = fieldNotes({ picture: undefined });
    const version = (minutes, kind, content, name) => put('version', `3lversion${minutes}`, { document: NOTES, createdAt: minutesAgo(minutes), kind, title: 'Field notes', content, ...(name ? { name } : {}) });
    version(3, 'auto', whole);
    version(22, 'manual', whole, 'With the tide log');
    version(23, 'auto', whole);
    version(41, 'auto', leaflet('Field notes', p(INTRO), h('What to bring next time'), ul(...BRING)));
    version(1460, 'manual', leaflet('Field notes', p(INTRO), picture(blobs.fog, 'Seals in the fog')), 'First draft');
    version(1475, 'auto', leaflet('Field notes', p(INTRO)));
    const { page, take, sam } = await withSam(scheme, whole, { before: atEnd(`${EDITOR} > p`) });
    const { say, until } = captions();
    // Sam cuts everything after the first paragraph.
    sam.from(0.5).press('Meta+Shift+ArrowDown', { settle: 300 }).wait(0.7).press('Backspace', { fade: 0.15 });
    await take.picture();
    say('Someone cut too much?', 0.1);
    take.wait(1.9);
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
    db.space.get(key(ALICE, 'cc.coffeencode.docs.settings', 'self')).features = ['docSharing'];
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
    const { page, take, sam } = await withSam(scheme, leaflet('Field notes', p('Three days on the coast, from the north steps to the southern cove.'), h('Friday'), p('Rock pools by the north steps, and lunch out of the wind.'), h('Saturday'), p('Fog until ten, then seals at the point. The best chips are at the harbor.'), h('Sunday'), p('We left the north steps at six and had the southern cove to ourselves.'), h('What to bring next time'), ul(...BRING), h('Tide log'), TIDES, h('Next time'), p('Leave by six, and stay for the sunset.')), { before: atEnd(`${EDITOR} > p >> nth=2`) });
    // The shortcut is for where the cursor is.
    await page.locator(EDITOR).focus();
    const { say, until } = captions();
    await take.picture();
    say('Find any word', 0.1);
    take.wait(0.7);
    await take.press('Meta+Shift+H', { settle: 300, after: 0.2 });
    await take.look('[data-find-bar]', { width: 940, x: 0, y: 1.6, over: 0.9 });
    await take.type('north steps', { each: 0.07, settle: 30 });
    take.wait(0.9);
    sam.in(0.3).type(' Save me some!', { each: 0.09 });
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
// Sam works in these too, on the real live server.
withOthers(STORIES, ['icons', 'sharing', 'tour', 'writing', 'templates', 'spelling', 'bluesky', 'embeds', 'importing', 'history', 'finding']);
