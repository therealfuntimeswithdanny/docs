// What happens in each video on /forms. They follow one form, Coast Watch's
// sign-up for a cleanup day, from the first question to the last answer.

import { browser } from '../../test/browser/harness.mjs';
import { ADDRESS } from './app.mjs';
import { ALICE, answering, begin, BOB, CARET, CLEANUP, editor, HELPERS, lookOf, PHONE, put, putAnswers, putForm, Q, QUIZ, steady, visit } from './cleanup.mjs';
import { PICTURES, png } from './coast.mjs';
import { captions, Take } from './film.mjs';

const item = (id) => `[data-item="${id}"]`;

// Brings part of a page to `top`, by scrolling.
const bring = async (take, selector, top = 40, over = 0.7) => {
  const { y } = await take.box(selector);
  const by = await take.page.evaluate((wanted) => {
    const { scrollTop, scrollHeight, clientHeight } = document.documentElement;
    return Math.max(-scrollTop, Math.min(wanted, scrollHeight - clientHeight - scrollTop));
  }, y - top);
  if (Math.abs(by) > 2) await take.scroll('html', by, over);
};
// The same, in a panel at the side.
const bringIn = async (take, panel, selector, top, over = 0.5) => {
  const { y } = await take.box(selector);
  if (Math.abs(y - top) > 8) await take.scroll(panel, y - top, over);
};
// Scrolls before anything is filmed.
const startAt = async (page, selector, top) => {
  await page.evaluate(([one, y]) => scrollTo(0, document.querySelector(one).getBoundingClientRect().top + scrollY - y), [selector, top]);
  await page.waitForTimeout(300);
};
const FIRST = '.form-card:has(.form-fill__input)';
const tap = async (take, selector, move = {}, click = {}) => { await take.move(selector, { over: 0.55, ...move }); await take.click(click); };
// Presses a button that asks for a file, and gives it one.
const choosing = (page, ...files) => async () => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.mouse.down().then(() => page.mouse.up())]);
  await chooser.setFiles(files);
};
const photo = async (name, drawing) => ({ name, mimeType: 'image/png', buffer: await png(browser, drawing, 1) });
// Where a word is in a text box, which has no elements of its own to ask.
const wordIn = (page, selector, word) => page.locator(selector).first().evaluate((field, wanted) => {
  const style = getComputedStyle(field);
  const paint = document.createElement('canvas').getContext('2d');
  paint.font = style.font;
  const { x, y } = field.getBoundingClientRect();
  const start = x + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth) + paint.measureText(field.value.slice(0, field.value.indexOf(wanted))).width;
  return { x: start, y: y + parseFloat(style.paddingTop), width: paint.measureText(wanted).width, height: parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4 };
}, word);
const marked = (page, selector) => page.waitForFunction((one) => document.querySelector(one)?.style.backgroundImage, selector, { timeout: 30000 });
const option = (text) => `.form-option:has-text("${text}")`;

export const STORIES = {
  async tour(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    const items = [Q.help, Q.shift, Q.bring];
    put('kit', '3lcoastwatcha', { name: 'Coast Watch', include: ['banner'], look });
    putForm(CLEANUP, { items: [Q.help], published: false });
    const page = await editor(scheme, CLEANUP, { address: ADDRESS });
    await startAt(page, item('help'), 200);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Build a form', 0.1);
    take.wait(0.2);
    await take.move('[data-add="choice"]', { over: 0.6 });
    await take.jump(0.5);
    const made = `[data-item="${await page.locator('.form-item').nth(1).getAttribute('data-item')}"]`;
    await take.look(made, { width: 860, y: 0.4, over: 0.6 });
    await take.type('Which shift?', { each: 0.045 });
    take.wait(0.3);
    await page.waitForTimeout(2500);
    // The same form, a few questions later.
    putForm(CLEANUP, { items, published: false });
    const full = await editor(scheme, CLEANUP, { address: ADDRESS });
    await full.click('[data-form-design]');
    await full.waitForSelector('#form-design [data-kit]');
    await full.waitForTimeout(700);
    take.page = full;
    say('Make it yours', take.clock);
    take.away(0.6);
    await take.picture(0.35);
    take.wait(0.5);
    await take.move('#form-design [data-kit]', { over: 0.6 });
    await take.click({ settle: 1500, fade: 0.35 });
    const still = take.clock + 0.4;
    take.wait(0.9);
    say('Send a link', take.clock);
    await take.move('[data-form-send]', { over: 0.5 });
    await full.waitForTimeout(2200);
    await take.click({ act: async () => { await full.mouse.down(); await full.mouse.up(); await full.click('[data-send-publish]'); await full.waitForSelector('[data-send-published]:not([hidden])'); }, settle: 700, fade: 0.2 });
    await take.look('.form-send .doc-dialog__card', { width: 800, over: 0.6 });
    take.wait(1.1);
    await page.close();
    await full.close();

    putForm(CLEANUP, { items: [Q.shift], settings: { look } });
    const phone = await answering(BOB, scheme);
    await startAt(phone, FIRST, 230);
    const sam = new Take(phone, take.clock, PHONE);
    await sam.picture();
    say('People answer as themselves', sam.clock + 0.3);
    sam.wait(1);
    await tap(sam, option('Early, 7:30'), { over: 0.5 });
    await tap(sam, '[data-fill-next]', { over: 0.5 }, { settle: 1300, fade: 0.25 });
    sam.wait(0.7);
    await phone.close();

    putForm(CLEANUP, { items, settings: { look } });
    putAnswers();
    const results = await editor(scheme);
    await results.click('[data-form-tab="responses"]');
    await results.waitForSelector('.form-bars__bar');
    await results.waitForTimeout(1500);
    const last = new Take(results, sam.clock);
    await last.picture();
    say('And you see the results', last.clock + 0.3);
    last.wait(0.9);
    await last.look('[data-results-body]', { width: 880, y: 0.2, over: 0.9 });
    last.wait(0.4);
    await last.scroll('html', 230, 0.9);
    last.wait(1);
    await results.close();
    return { takes: [take, sam, last], words: until(last.clock), length: last.clock, still };
  },

  async questions(scheme) {
    const blobs = await begin(scheme);
    putForm(CLEANUP, { items: [], settings: { look: lookOf(blobs) }, published: false });
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Add a question', 0.1);
    take.wait(0.3);
    await take.move('[data-add="choice"]', { over: 0.8 });
    await take.jump(0.6);
    const made = `[data-item="${await page.locator('.form-item').first().getAttribute('data-item')}"]`;
    await take.look(made, { width: 800, y: 0.42, over: 0.8 });
    take.wait(0.3);
    await take.type('How would you like to help?', { each: 0.035 });
    await tap(take, `${made} .form-edit-option__input`, { x: 0.3 }, { settle: 120 });
    await page.keyboard.press('Meta+A');
    for (const answer of ['Pick up litter', 'Sort and weigh it', 'Donate instead']) {
      await take.type(answer, { each: 0.03 });
      if (answer !== 'Donate instead') await take.press('Enter', { settle: 80, after: 0.12 });
    }
    take.wait(0.15);
    say('Pick from eight kinds', take.clock);
    const as = (which, type) => ({ act: () => page.selectOption(`${which} select.form-item__type, ${which} .form-item__type select`, type), settle: 150 });
    await take.move(`${made} .form-item__type`, { over: 0.6 });
    for (const [type, stay] of [['checkboxes', 0.6], ['dropdown', 0.6], ['choice', 0.2]]) { await take.click(as(made, type)); take.wait(stay); }
    await tap(take, `${made} .form-switch`, { over: 0.6, x: 0.2 });
    take.wait(0.2);
    say('Dates, long answers and files too', take.clock);
    take.away(0.6);
    await take.move('[data-add="choice"]', { over: 0.6 });
    await take.jump(0.6);
    const second = `[data-item="${await page.locator('.form-item').nth(1).getAttribute('data-item')}"]`;
    await take.look(second, { width: 800, y: 0.42, over: 0.6 });
    await take.type('A photo from last year', { each: 0.03 });
    await take.move(`${second} .form-item__type`, { over: 0.45 });
    for (const [type, stay] of [['date', 0.45], ['paragraph', 0.45], ['file', 0]]) { await take.click(as(second, type)); take.wait(stay); }
    const still = take.clock + 0.4;
    take.wait(1.5);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async answering(scheme) {
    const blobs = await begin(scheme);
    putForm(CLEANUP, { items: [Q.help, Q.shift], settings: { look: lookOf(blobs) } });
    const page = await answering('', scheme);
    const { say, until } = captions();
    const take = new Take(page, 0, PHONE);
    await take.picture();
    say('Open the link and sign in', 0.1);
    take.wait(0.5);
    await tap(take, '#signin-handle', { over: 0.6 });
    await take.type('sam', { each: 0.12 });
    await page.waitForTimeout(700);
    await take.picture();
    take.wait(0.4);
    await take.move('#signin-suggestions > *', { over: 0.6 });
    take.wait(0.2);
    // Choosing an account signs in with it.
    await take.click({ act: async () => { await page.mouse.down(); await page.mouse.up(); await page.waitForSelector('.form-fill'); await steady(page, CARET); await page.waitForTimeout(900); }, fade: 0.35 });
    say('See who you’re answering as', take.clock);
    await take.look('.form-respondent', { width: 300, y: 1.2, over: 0.8 });
    take.wait(1.4);
    say('Answer, and send', take.clock);
    take.away(0.6);
    await bring(take, `.form-card:has(${option('Pick up litter')})`, 24, 0.9);
    await tap(take, option('Pick up litter'));
    await bring(take, `.form-card:has(${option('Early, 7:30')})`, 170, 0.5);
    await tap(take, option('Early, 7:30'));
    const still = take.clock + 0.1;
    await bring(take, '[data-fill-next]', 400, 0.5);
    await take.move('[data-fill-next]', { over: 0.5 });
    await take.click({ settle: 1200, fade: 0.25 });
    say('Only the form’s owner can read it', take.clock);
    take.wait(0.6);
    await bring(take, '.form-message__heading', 250, 0.7);
    take.wait(1.7);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async pages(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    putForm(CLEANUP, { items: [Q.help, Q.bring], settings: { look }, published: false });
    const page = await editor(scheme);
    await page.click(`${item('help')} [data-field="title"]`);
    await page.waitForTimeout(300);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Split a long form into pages', 0.1);
    take.wait(0.4);
    await take.move('[data-add="section"]', { over: 0.8 });
    await take.jump(0.6);
    const made = `[data-item="${await page.locator('.form-item').nth(1).getAttribute('data-item')}"]`;
    await take.look(made, { width: 800, y: 0.9, over: 0.8 });
    await page.keyboard.press('Meta+A');
    await take.type('What to pack', { each: 0.05 });
    take.wait(0.4);
    say('Put pictures between questions', take.clock);
    take.away(0.7);
    await take.move('[data-add="image"]', { over: 0.8 });
    const cove = await photo('cove.png', PICTURES.cove);
    await page.evaluate(() => { const scroll = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (how) { scroll.call(this, { ...how, behavior: 'instant' }); }; });
    await take.click({ act: choosing(page, cove), settle: 900, fade: 0.25 });
    await take.look('.form-item--image, .form-item:has([data-image])', { width: 820, over: 0.8 });
    take.wait(1.2);
    await page.close();

    putForm(CLEANUP, { items: [Q.help, { id: 'pack', type: 'section', title: 'What to pack' }, { id: 'map', type: 'image', title: '', image: blobs.cove, alt: 'The southern cove' }, Q.bring], settings: { look, progressBar: true } });
    const phone = await answering(BOB, scheme);
    await startAt(phone, '.form-progress', 40);
    const sam = new Take(phone, take.clock, PHONE);
    await sam.picture();
    say('People see how far along they are', sam.clock + 0.3);
    sam.wait(0.9);
    await tap(sam, option('Pick up litter'));
    await tap(sam, '[data-fill-next]', {}, { settle: 700, fade: 0.25 });
    await bring(sam, '.form-progress', 24, 0.8);
    const still = sam.clock + 0.3;
    sam.wait(1);
    await bring(sam, `.form-card:has(${option('Gloves')})`, 60, 0.7);
    await tap(sam, option('Gloves'));
    sam.wait(1.4);
    await phone.close();
    return { takes: [take, sam], words: until(sam.clock), length: sam.clock, still };
  },

  async logic(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs, { cover: undefined });
    const items = [
      Q.help, { id: 'yourshift', type: 'section', title: 'Your shift' }, Q.shift,
      { id: 'yourgift', type: 'section', title: 'Your donation' }, { id: 'give', type: 'choice', title: 'What would you like to give?', options: ['Bags and gloves', 'Coffee for everyone'], optionIds: ['bags', 'coffee'] },
    ];
    const after = [{ from: 'yourshift', ending: '@default' }];
    putForm(CLEANUP, { items, settings: { look, logic: { rules: [], after } }, published: false });
    const page = await editor(scheme);
    await startAt(page, item('help'), 110);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Give a question a rule', 0.1);
    take.wait(0.4);
    await take.look(item('help'), { width: 860, y: 0.6, over: 0.9 });
    await take.move(`${item('help')} [data-item-logic]`, { over: 1 });
    take.away(0.7, take.clock + 0.1);
    await take.click({ settle: 500, fade: 0.2 });
    const rule = '.logic-rule.is-open';
    take.wait(0.4);
    await take.look(`${rule} [data-condition="0"]`, { width: 450, x: 0.5, y: 0.6, over: 0.8 });
    say('If they choose this…', take.clock + 0.2);
    await tap(take, `${rule} .logic-options label:has-text("Donate")`, { over: 0.9 });
    take.wait(0.4);
    say('…send them there', take.clock);
    await bringIn(take, '#form-logic', `${rule} [data-logic-target]`, 330);
    await take.look(`${rule} [data-logic-target]`, { width: 450, x: 0.5, y: 0.3, over: 0.6 });
    await tap(take, `${rule} [data-logic-target]`, { over: 0.8 }, { act: () => page.selectOption(`${rule} [data-logic-target]`, 'p:yourgift') });
    take.wait(0.6);
    await tap(take, `${rule} [data-logic-done]`, { over: 0.6 });
    say('Rules read like sentences', take.clock);
    await take.look('[data-logic-list]', { width: 450, x: 0.5, y: 0.5, over: 0.6 });
    take.wait(1.7);
    await page.close();

    putForm(CLEANUP, { items, settings: { look, logic: { after, rules: [{ id: 'gives', match: 'all', when: [{ question: 'help', op: 'any', options: ['give'] }], then: 'go', page: 'yourgift' }] } } });
    const pair = [];
    for (const [who, at] of [[BOB, 0], [HELPERS[1], 0]]) {
      const phone = await answering(who, scheme);
      await phone.addStyleTag({ content: 'body { padding-bottom: 320px; }' });
      await startAt(phone, FIRST, 14);
      const person = new Take(phone, take.clock + at, PHONE);
      person.cursor[0] = { at: person.clock, x: PHONE.width * 0.7, y: PHONE.height * 0.62 };
      await person.picture();
      pair.push(person);
    }
    const [sam, ines] = pair;
    say('Everyone gets their own questions', sam.clock + 0.4);
    for (const [person, picked, next, wait] of [[sam, 'Pick up litter', 'Early, 7:30', 1], [ines, 'Donate instead', 'Coffee for everyone', 1.7]]) {
      person.wait(wait);
      await tap(person, option(picked), { over: 0.6 });
      await tap(person, '[data-fill-next]', { over: 0.6 }, { settle: 700, fade: 0.25 });
      await bring(person, '.form-card--section', 12, 0.7);
      person.wait(0.4);
      await tap(person, option(next), { over: 0.6 });
    }
    const end = Math.max(sam.clock, ines.clock) + 1.6;
    await Promise.all(pair.map(({ page: phone }) => phone.close()));
    return { takes: [take, pair], words: until(end), length: end, still: end - 1.2, most: 20 };
  },

  async scores(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs, { cover: undefined });
    const items = [
      { id: 'moon', type: 'choice', title: 'What pulls the tide?', required: true, options: ['The wind', 'The moon', 'The seals'], optionIds: ['wind', 'moon', 'seals'] },
      { id: 'many', type: 'choice', title: 'How many high tides on most days?', required: true, options: ['One', 'Two', 'Five'], optionIds: ['one', 'two', 'five'] },
    ];
    const quiz = { title: 'How well do you know the tide?', description: 'A quick quiz before the cleanup.', items };
    const settings = { look, thanksHeading: 'You know your tides!', confirmation: 'See you at the north steps on Saturday.' };
    putForm(QUIZ, { ...quiz, settings, published: false });
    const page = await editor(scheme, QUIZ);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Turn a form into a quiz', 0.1);
    take.wait(0.4);
    await tap(take, '[data-form-logic]', { over: 0.8 }, { settle: 500, fade: 0.2 });
    await tap(take, '[data-score-add]', { over: 0.7 }, { settle: 400 });
    const score = '.logic-rule[data-score].is-open';
    await bringIn(take, '#form-logic', `${score} [data-score-title]`, 190);
    await take.look(`${score} [data-score-title]`, { width: 450, x: 0.5, y: 3, over: 0.7 });
    await page.keyboard.press('Meta+A');
    await take.type('Tide points', { each: 0.05 });
    say('Give each answer its points', take.clock + 0.2);
    take.wait(0.2);
    const worth = (label) => `${score} .logic-worth:has-text("${label}") input`;
    for (const [question, right] of [['moon', 'The moon'], ['many', 'Two']]) {
      await tap(take, `${score} [data-part-add]`, { over: 0.55 }, { act: () => page.selectOption('[data-part-add]', question) });
      await bringIn(take, '#form-logic', worth(right), 300);
      await take.look(`${score} [data-parts]`, { width: 450, at: take.clock, x: 0.5, y: 0.5, over: 0.5 });
      take.camera.at(-1).y = Math.max(0, Math.min(640 - 450 * 640 / 1120, 300 - 120));
      await tap(take, worth(right), { over: 0.5, x: 0.4 }, { settle: 120 });
      await page.keyboard.press('Meta+A');
      await take.type('1', { each: 0.15 });
      take.wait(0.15);
    }
    take.wait(0.8);
    await page.close();

    const points = [{ id: 'tide', name: 'Tide points', outOf: true, parts: [{ question: 'moon', points: { moon: '1' } }, { question: 'many', points: { two: '1' } }] }];
    putForm(QUIZ, { ...quiz, items: [...items, { id: 'so-far', type: 'score', title: '', score: 'tide' }], settings: { ...settings, scores: points, endings: [{ id: '@default', scores: ['tide'] }], celebrate: true } });
    const phone = await answering(BOB, scheme, QUIZ);
    await startAt(phone, FIRST, 24);
    const sam = new Take(phone, take.clock, PHONE);
    await sam.picture();
    say('It adds up as they answer', sam.clock + 0.3);
    sam.wait(0.8);
    await tap(sam, option('The moon'));
    await bring(sam, '.form-score', 380, 0.6);
    sam.wait(0.2);
    await tap(sam, option('Two'));
    sam.wait(0.6);
    await sam.move('[data-fill-next]', { over: 0.5 });
    await sam.click({ settle: 500, fade: 0.2 });
    say('And shows how they did', sam.clock);
    await sam.live(1.6);
    const still = sam.clock - 0.9;
    sam.wait(1.3);
    await phone.close();
    return { takes: [take, sam], words: until(sam.clock), length: sam.clock, still, most: 20 };
  },

  async endings(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    putForm(CLEANUP, { items: [Q.shift], settings: { look, thanksHeading: '', confirmation: '' }, published: false });
    const page = await editor(scheme);
    const card = '[data-ending="@default"]';
    await page.evaluate((one) => scrollTo(0, document.querySelector(one).getBoundingClientRect().top + scrollY - 130), card);
    await page.waitForTimeout(300);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Write your own thank-you', 0.1);
    take.wait(0.3);
    await take.look(`${card} [data-setting-text="thanksHeading"]`, { width: 780, y: 2.2, over: 0.8 });
    await tap(take, `${card} [data-setting-text="thanksHeading"]`, { over: 0.8 }, { settle: 120 });
    await take.type('See you on Saturday!', { each: 0.045 });
    await tap(take, `${card} [data-setting-text="confirmation"]`, { over: 0.4 }, { settle: 120 });
    await take.type('Meet at the north steps, and wear boots.', { each: 0.03 });
    say('Add a button and confetti', take.clock + 0.1);
    await take.look(`${card} [data-ending-url]`, { width: 780, x: 1, y: 1.6, over: 0.7 });
    await tap(take, `${card} [data-ending-url]`, { over: 0.6 }, { settle: 120 });
    await take.type('coastwatch.example/map', { each: 0.03 });
    await tap(take, `${card} [data-ending-button]`, { over: 0.4 }, { settle: 120 });
    await take.type('See the map', { each: 0.04 });
    take.away(0.6);
    await tap(take, `${card} .form-switch:has([data-setting="celebrate"]) input`, { over: 0.7 });
    take.wait(0.5);
    await page.close();

    putForm(CLEANUP, { items: [Q.shift], settings: { look, celebrate: true, endings: [{ id: '@default', button: { label: 'See the map', url: 'https://coastwatch.example/map' } }] } });
    const phone = await answering(BOB, scheme);
    await startAt(phone, FIRST, 60);
    const sam = new Take(phone, take.clock, PHONE);
    await sam.picture();
    say('A proper finish', sam.clock + 0.4);
    sam.wait(0.7);
    await tap(sam, option('Early, 7:30'), { over: 0.5 });
    await sam.move('[data-fill-next]', { over: 0.5 });
    // Down to the ending at once, so the confetti falls on it.
    await sam.click({ act: async () => { await phone.mouse.down(); await phone.mouse.up(); await phone.waitForSelector('.form-message__heading'); await phone.evaluate(() => scrollTo(0, 9999)); }, settle: 120, fade: 0.2 });
    await sam.live(1.9);
    const still = sam.clock - 1.2;
    sam.wait(1.2);
    await phone.close();
    return { takes: [take, sam], words: until(sam.clock), length: sam.clock, still };
  },

  async templates(scheme) {
    const blobs = await begin(scheme);
    putForm(CLEANUP, { items: [Q.help, Q.shift], settings: { look: lookOf(blobs) } });
    const { say, until } = captions();
    const home = await visit(ALICE, '/app/forms', scheme);
    await home.waitForSelector('.template-card__use');
    await home.waitForTimeout(900);
    const take = new Take(home, 0);
    await take.picture();
    say('Start from a template', 0.1);
    take.wait(0.4);
    const rsvp = '.template-card:has-text("Event RSVP")';
    await take.look(rsvp, { width: 800, x: 0.6, over: 0.9 });
    await take.move(`${rsvp} .template-card__use`, { over: 0.9 });
    await take.click({ act: async () => { const { x, y } = take.where(); await home.mouse.click(x, y); await home.waitForURL(/\/app\/forms\/[^/]+$/); await home.waitForSelector('.form-item'); await steady(home, CARET); }, settle: 800, fade: 0.3 });
    take.away(0.01);
    // It opens with the first blank chosen.
    say('Fill in the blanks', take.clock);
    take.wait(0.4);
    await take.look('.fill-bar', { width: 880, y: -3.6, over: 0.8 });
    const next = '.fill-bar [data-fill-next]';
    await take.move(next, { over: 0.6 });
    await take.type('Supper after the cleanup', { each: 0.03 });
    take.wait(0.15);
    await take.click({ settle: 150 });
    await take.type('Saturday at 18:00', { each: 0.03 });
    take.wait(0.15);
    await tap(take, next, { over: 0.2 }, { settle: 150 });
    const still = take.clock - 0.1;
    await take.type('The old boathouse', { each: 0.03 });
    take.wait(0.5);
    say('Or save any form as one', take.clock);
    take.away(0.8);
    await tap(take, '.doc-menubar__item >> nth=0', { over: 0.8 });
    await take.look('.doc-menu', { width: 760, over: 0.6 });
    await take.move('.doc-menu__item:has-text("Save as template")', { over: 0.6 });
    take.wait(0.15);
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('.app-dialog .doc-dialog__card', { width: 900, over: 0.7 });
    take.wait(0.2);
    await home.keyboard.press('Meta+A');
    await take.type('Our suppers', { each: 0.05 });
    take.wait(0.3);
    await tap(take, '.app-dialog button:has-text("Save template")', { over: 0.7 }, { settle: 700 });
    take.away(0.8);
    take.wait(1.9);
    await home.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async spelling(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs, { cover: undefined });
    putForm(CLEANUP, { description: 'Bring gloves and a freind.', items: [Q.help, Q.note], settings: { look }, published: false });
    const page = await editor(scheme, CLEANUP, { spelling: true });
    const about = '[data-form-description]';
    await marked(page, about);
    await page.waitForTimeout(400);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Your writing is checked', 0.1);
    take.wait(0.5);
    await take.look(about, { width: 640, x: 0.35, y: 3, over: 1 });
    take.wait(0.6);
    await take.move(await wordIn(page, about, 'freind'), { over: 0.8, x: 0.5, y: 0.6 });
    await take.click({ settle: 600 });
    take.wait(0.6);
    await take.move('.draft-spell-pop__suggestion:text-is("friend")', { over: 0.6 });
    take.wait(0.15);
    await take.click({ settle: 900 });
    take.wait(0.8);
    await page.close();

    putForm(CLEANUP, { items: [Q.note], settings: { look } });
    const phone = await answering(BOB, scheme, CLEANUP, { spelling: true });
    const note = '#q-note';
    await startAt(phone, FIRST, 270);
    await phone.fill(note, 'x');
    await phone.waitForTimeout(2500);
    await phone.fill(note, '');
    await phone.evaluate(() => document.activeElement.blur());
    await phone.waitForTimeout(400);
    const sam = new Take(phone, take.clock, PHONE);
    await sam.picture();
    say('And so are their answers', sam.clock + 0.3);
    sam.wait(0.7);
    await tap(sam, note, { over: 0.5 }, { settle: 150 });
    await sam.type('I’ll bring extra coffe.', { each: 0.05 });
    await marked(phone, note);
    await phone.waitForTimeout(700);
    await sam.picture(0.2);
    sam.wait(0.7);
    const still = sam.clock + 1.6;
    await sam.move(await wordIn(phone, note, 'coffe'), { over: 0.6, x: 0.5, y: 0.6 });
    await sam.click({ settle: 600 });
    sam.wait(0.7);
    await sam.move('.draft-spell-pop__suggestion:text-is("coffee")', { over: 0.5 });
    await sam.click({ settle: 900 });
    sam.wait(1.5);
    await phone.close();
    return { takes: [take, sam], words: until(sam.clock), length: sam.clock, still };
  },

  async themes(scheme) {
    await begin(scheme);
    putForm(CLEANUP, { items: [Q.help, Q.shift], published: false });
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Start from a theme', 0.1);
    take.wait(0.4);
    await tap(take, '[data-form-design]', { over: 0.8 }, { settle: 600, fade: 0.2 });
    for (const [theme, stay] of [['Forest', 0.7], ['Party', 0.8], ['Ocean', 0.7]]) {
      await take.move(`#form-design [data-theme]:has-text("${theme}")`, { over: 0.5, y: 0.4 });
      await take.click({ settle: 900, fade: 0.25 });
      take.wait(stay);
    }
    say('Add a banner of your own', take.clock);
    const side = '#form-design';
    const by = await page.evaluate(() => document.querySelector('#form-design [data-cover-pick]').getBoundingClientRect().top - 330);
    await take.scroll(side, by, 0.8);
    await take.move(`${side} [data-cover-pick]`, { over: 0.6 });
    await take.click({ act: choosing(page, await photo('cove.png', PICTURES.cove)), settle: 1500, fade: 0.3 });
    take.wait(0.9);
    say('Take the colors from it', take.clock);
    const down = await page.evaluate(() => document.querySelector('#form-design [data-suggested-list]').getBoundingClientRect().top - 360);
    await take.scroll(side, down, 0.8);
    await take.move(`${side} [data-suggested-list] button >> nth=1`, { over: 0.6, x: 0.5, y: 0.5 });
    await take.click({ settle: 900, fade: 0.25 });
    const still = take.clock + 0.4;
    take.wait(1.6);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async brandkits(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    putForm(CLEANUP, { items: [Q.help, Q.shift], settings: { look }, published: false });
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Save your brand as a kit', 0.1);
    take.wait(0.5);
    await tap(take, '[data-form-design]', { over: 0.8 }, { settle: 700, fade: 0.2 });
    take.wait(0.3);
    await tap(take, '#form-design [data-kit-create]', { over: 0.7 }, { settle: 1200, fade: 0.25 });
    take.wait(0.6);
    await tap(take, '.kit-editor label:has([data-kit-part="banner"])', { over: 0.8, x: 0.05 }, { settle: 700, fade: 0.2 });
    take.wait(0.5);
    await tap(take, '[data-kit-save]', { over: 0.8 }, { settle: 1500, fade: 0.25 });
    take.wait(0.6);
    await page.waitForTimeout(1500);
    await page.close();

    putForm(QUIZ, { title: 'How well do you know the tide?', description: 'A quick quiz before the cleanup.', items: [{ id: 'moon', type: 'choice', title: 'What pulls the tide?', options: ['The wind', 'The moon', 'The seals'] }], published: false });
    const other = await editor(scheme, QUIZ);
    await other.click('[data-form-design]');
    await other.waitForSelector('#form-design [data-kit]');
    await other.waitForTimeout(700);
    const next = new Take(other, take.clock);
    await next.picture();
    say('Use it on your next form', next.clock + 0.3);
    next.wait(1.3);
    await next.move('#form-design [data-kit]', { over: 0.8 });
    await next.click({ settle: 1500, fade: 0.35 });
    const still = next.clock + 0.5;
    say('One click, and it’s yours', next.clock + 0.3);
    next.wait(2.6);
    await other.close();
    return { takes: [take, next], words: until(next.clock), length: next.clock, still };
  },

  async sending(scheme) {
    const blobs = await begin(scheme);
    putForm(CLEANUP, { items: [Q.help, Q.shift], settings: { look: lookOf(blobs) }, published: false });
    const page = await editor(scheme, CLEANUP, { address: ADDRESS });
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Send it with a link', 0.1);
    take.wait(0.5);
    await tap(take, '[data-form-send]', { over: 0.9 }, { settle: 500, fade: 0.2 });
    const dialog = '.form-send .doc-dialog__card';
    await take.look(dialog, { width: 800, over: 0.8 });
    take.wait(1.3);
    await tap(take, '[data-send-publish]', { over: 0.7 }, { settle: 1200, fade: 0.2 });
    await take.look(dialog, { width: 700, over: 0.6 });
    take.wait(0.4);
    await tap(take, '[data-send-copy]', { over: 0.6 }, { settle: 400 });
    take.wait(0.8);
    say('Or a code with your logo in it', take.clock);
    await take.move('[data-send-qr-toggle]', { over: 0.7 });
    await take.click({ settle: 1300, fade: 0.25 });
    await take.look(dialog, { width: 900, over: 0.7 });
    const still = take.clock + 0.9;
    take.wait(1.6);
    say('Only people with the link can see it', take.clock);
    take.away(1);
    take.wait(2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },

  async files(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs, { cover: undefined });
    const ask = { id: 'photo', type: 'file', title: 'Share your photos from last year', files: { types: ['image', 'video', 'document'], max: 1 } };
    putForm(CLEANUP, { items: [ask, Q.note], settings: { look }, published: false });
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Ask for photos or files', 0.1);
    take.wait(0.5);
    await take.look(item('photo'), { width: 780, y: 0.5, over: 0.9 });
    take.wait(0.8);
    say('You choose which kinds', take.clock);
    await tap(take, `${item('photo')} fieldset input[value="document"]`, { over: 0.7, x: 0.5 });
    take.wait(0.2);
    await tap(take, `${item('photo')} [data-max-files]`, { over: 0.6 }, { act: () => page.selectOption(`${item('photo')} [data-max-files]`, '5') });
    take.wait(1);
    await page.close();

    putForm(CLEANUP, { items: [{ ...ask, files: { types: ['image', 'video'], max: 5 } }, Q.note], settings: { look } });
    const phone = await answering(BOB, scheme);
    await startAt(phone, FIRST, 60);
    const sam = new Take(phone, take.clock, PHONE);
    await sam.picture();
    say('People add them right there', sam.clock + 0.3);
    sam.wait(0.8);
    const add = '.form-card:has(.form-files) button:has-text("Add file")';
    await sam.move(add, { over: 0.6 });
    await sam.click({ act: choosing(phone, await photo('cove-at-sunset.png', PICTURES.cove)), settle: 500, fade: 0.2 });
    sam.wait(0.4);
    await sam.move(add, { over: 0.4 });
    await sam.click({ act: choosing(phone, await photo('before-the-fog.png', PICTURES.fog)), settle: 500, fade: 0.2 });
    const still = sam.clock + 0.2;
    sam.wait(0.5);
    await bring(sam, '[data-fill-next]', 440, 0.4);
    await sam.move('[data-fill-next]', { over: 0.5 });
    await sam.click({ settle: 1500, fade: 0.25 });
    say('Files stay on their own account', sam.clock);
    sam.wait(0.5);
    await bring(sam, '.form-message__heading', 260, 0.6);
    sam.wait(1.6);
    await phone.close();
    return { takes: [take, sam], words: until(sam.clock), length: sam.clock, still };
  },

  async rules(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    putForm(CLEANUP, { items: [Q.help, Q.shift], settings: { look } });
    const page = await editor(scheme);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Set the rules for answering', 0.1);
    take.wait(0.4);
    await tap(take, '[data-form-tab="settings"]', { over: 0.8 }, { settle: 500, fade: 0.2 });
    take.wait(0.3);
    await take.look('[data-closes-at]', { width: 780, x: 0.5, y: 0.5, over: 0.8 });
    say('Close it by itself', take.clock);
    const friday = new Date(Date.now() + ((12 - new Date().getUTCDay()) % 7 || 7) * 864e5).toISOString().slice(0, 10);
    await tap(take, '[data-closes-at]', { over: 0.8 }, { act: () => page.fill('[data-closes-at]', `${friday}T18:00`), settle: 400 });
    take.wait(1);
    say('Take one answer each, or more', take.clock);
    await take.look('.form-switch:has([data-setting="limitOne"])', { width: 780, y: 0.6, over: 0.7 });
    await tap(take, '.form-switch:has([data-setting="limitOne"]) input', { over: 0.9 });
    const still = take.clock + 0.2;
    take.wait(1.9);
    await page.close();

    putForm(CLEANUP, { items: [Q.help, Q.shift], settings: { look, closesAt: new Date(Date.now() - 36e5).toISOString() } });
    const phone = await visit(BOB, `/app/forms/${ALICE}/${CLEANUP}`, scheme, { size: PHONE });
    await phone.waitForTimeout(2000);
    const sam = new Take(phone, take.clock, PHONE);
    sam.hidden.push({ from: sam.clock });
    await sam.picture();
    say('After that, sign-up is closed', sam.clock + 0.4);
    sam.wait(1.2);
    await bring(sam, '.form-message__heading', 230, 0.9);
    sam.wait(2.2);
    await phone.close();
    return { takes: [take, sam], words: until(sam.clock), length: sam.clock, still };
  },

  async responses(scheme) {
    const blobs = await begin(scheme);
    putForm(CLEANUP, { items: [Q.help, Q.shift, Q.bring, Q.note], settings: { look: lookOf(blobs) } });
    putAnswers();
    const page = await editor(scheme);
    await page.waitForTimeout(500);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('See all the answers at once', 0.1);
    take.wait(0.4);
    await tap(take, '[data-form-tab="responses"]', { over: 0.8 }, { settle: 1800, fade: 0.25 });
    await take.look('[data-results-body]', { width: 860, y: 0.2, over: 0.9 });
    take.wait(0.9);
    await take.scroll('html', 420, 1.5);
    const still = take.clock + 0.2;
    take.wait(0.9);
    take.away(0.8);
    await take.scroll('html', -420, 0.8);
    say('Or one person at a time', take.clock);
    await tap(take, '[data-view="individual"]', { over: 0.7 }, { settle: 600, fade: 0.2 });
    await take.look('[data-results-body]', { width: 800, y: 0.35, over: 0.8 });
    take.wait(0.5);
    for (let turn = 0; turn < 2; turn += 1) { await tap(take, '[data-next]', { over: turn ? 0.1 : 0.7 }, { settle: 400 }); take.wait(0.8); }
    say('Download them as a CSV', take.clock);
    take.away(0.8);
    await take.move('[data-results-csv]', { over: 0.8 });
    const [csv] = await Promise.all([page.waitForEvent('download'), take.click()]);
    const files = [{ at: take.clock, name: csv.suggestedFilename(), kind: 'CSV', color: '#188038', x: 1190, y: 700 }];
    take.wait(1.9);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, files };
  },

  async sheet(scheme) {
    const blobs = await begin(scheme);
    putForm(CLEANUP, { items: [Q.help, Q.shift, Q.bring, Q.note], settings: { look: lookOf(blobs) } });
    putAnswers(HELPERS.slice(1));
    const page = await editor(scheme);
    await page.click('[data-form-tab="responses"]');
    await page.waitForSelector('[data-results-sheet] button');
    await page.waitForTimeout(1500);
    const { say, until } = captions();
    const take = new Take(page, 0);
    await take.picture();
    say('Link the form to a spreadsheet', 0.1);
    take.wait(0.6);
    await take.look('.form-results__head', { width: 800, y: 0.7, over: 0.9 });
    await tap(take, '[data-results-sheet] button', { over: 0.8 }, { settle: 1800, fade: 0.25 });
    take.wait(0.8);
    await take.move('[data-results-sheet] a', { over: 0.5 });
    const open = async () => { await page.waitForURL('**/app/sheets/*'); await page.waitForSelector('text=ines.example'); await steady(page, '#188038'); await page.waitForTimeout(900); };
    await take.click({ act: async () => { const { x, y } = take.where(); await page.mouse.click(x, y); await open(); }, settle: 300, fade: 0.3 });
    take.away(0.01);
    say('Every answer gets a row', take.clock);
    take.wait(0.6);
    await take.look('text=ines.example', { width: 720, x: 0.5, y: -1, over: 1 });
    take.wait(2.6);
    // Sam's comes in while the sheet is closed.
    putAnswers([BOB]);
    await page.waitForTimeout(500);
    await page.reload();
    await page.waitForSelector('text=sam.example');
    await steady(page, '#188038');
    await page.waitForTimeout(1200);
    say('New ones are added when you open it', take.clock);
    take.wait(0.3);
    await take.picture(0.3);
    const still = take.clock + 0.8;
    await take.move('text=sam.example', { over: 0.9 });
    take.wait(3);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still };
  },
};
