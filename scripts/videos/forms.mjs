// What happens in each video on /forms. They follow one form, Coast Watch's
// sign-up for a cleanup day, from the first question to the last answer.

import { browser } from '../../test/browser/harness.mjs';
import { ADDRESS, found, ICON, PICKER, withOthers } from './app.mjs';
import { join as joinSheet } from './budget.mjs';
import { at as cell } from './cells.mjs';
import { ABOUT, ALICE, answering, begin, CARET, CLEANUP, editor, HELPERS, join, lookOf, minutesAgo, PHONE, put, putAnswers, putForm, Q, QUIZ, SETTINGS, steady, TITLE, visit, withSam } from './cleanup.mjs';
import { PICTURES, png } from './coast.mjs';
import { captions, Take } from './film.mjs';
import { live } from './formteam.mjs';
import { finish } from './mates.mjs';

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

// The film as it was made, once everyone in it is done.
const film = (take, until, more) => ({ takes: [take], words: until(take.clock), length: take.clock, ...more });
// Sam writes in a question's title, or adds answers after the ones it has.
const titles = (sam, id, text, { each = 0.07, over = 0.5 } = {}) => sam.move(`${item(id)} [data-field="title"]`, { over, x: 0.3 }).click().type(text, { each });
// Without the band above the title, so more of the questions show.
const PLAIN = { cover: undefined, logo: undefined, brand: undefined };

export const STORIES = {
  live,

  async tour(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    const items = [Q.help, Q.shift, Q.bring];
    put('kit', '3lcoastwatcha', { name: 'Coast Watch', include: ['banner'], look });
    const { say, until } = captions();
    const { page, take, sam } = await withSam(scheme, { items: [Q.help] }, { address: ADDRESS });
    for (const one of [page, sam.page]) await startAt(one, item('help'), 200);
    await take.picture();
    say('Build a form', 0.1);
    take.wait(0.2);
    await take.move('[data-add="choice"]', { over: 0.6 });
    await take.jump(0.5);
    const made = `[data-item="${await page.locator('.form-item').nth(1).getAttribute('data-item')}"]`;
    await take.look(made, { width: 860, y: 0.4, over: 0.6 });
    await take.type('Which shift?', { each: 0.045 });
    // Sam fills in the answers.
    say('Write it together', take.clock);
    await startAt(sam.page, made, 200);
    sam.in(0).move(`${made} .form-edit-option__input`, { over: 0.5, x: 0.2 }).click().press('Meta+A').type(Q.shift.options.join('\n'), { each: 0.07 });
    await finish(take, 0.4);
    say('Make it yours', take.clock);
    take.away(0.6);
    await tap(take, '[data-form-design]', { over: 0.6 }, { settle: 700, fade: 0.25 });
    await page.waitForSelector('#form-design [data-kit]');
    await take.move('#form-design [data-kit]', { over: 0.6 });
    await take.click({ settle: 1500, fade: 0.35 });
    const still = take.clock + 0.4;
    take.wait(0.8);
    say('Send a link', take.clock);
    await take.move('[data-form-send]', { over: 0.5 });
    await page.waitForTimeout(2200);
    await take.click({ act: async () => { await page.mouse.down(); await page.mouse.up(); await page.click('[data-send-publish]'); await page.waitForSelector('[data-send-published]:not([hidden])'); }, settle: 700, fade: 0.2 });
    await take.look('.form-send .doc-dialog__card', { width: 800, over: 0.6 });
    take.wait(0.8);
    await Promise.all([page.close(), sam.page.close()]);

    // The same form on another day, with nothing left of the one above.
    await begin(scheme);
    putForm(CLEANUP, { items: [Q.shift], settings: { look } });
    const phone = await answering(HELPERS[1], scheme);
    await startAt(phone, FIRST, 230);
    const ines = new Take(phone, take.clock, PHONE);
    await ines.picture();
    say('People answer as themselves', ines.clock + 0.3);
    ines.wait(0.8);
    await tap(ines, option('Early, 7:30'), { over: 0.5 });
    await tap(ines, '[data-fill-next]', { over: 0.5 }, { settle: 1300, fade: 0.25 });
    ines.wait(0.6);
    await phone.close();

    putForm(CLEANUP, { items, settings: { look } });
    putAnswers();
    const results = await editor(scheme);
    await results.click('[data-form-tab="responses"]');
    await results.waitForSelector('.form-bars__bar');
    await results.waitForTimeout(1500);
    const last = new Take(results, ines.clock);
    await last.picture();
    say('And you see the results', last.clock + 0.3);
    last.wait(0.9);
    await last.look('[data-results-body]', { width: 880, y: 0.2, over: 0.9 });
    last.wait(0.4);
    await last.scroll('html', 230, 0.9);
    last.wait(1);
    await results.close();
    return { takes: [take, ines, last], words: until(last.clock), length: last.clock, still, most: 15 };
  },

  async questions(scheme) {
    const blobs = await begin(scheme);
    const { page, take, sam } = await withSam(scheme, { items: [], settings: { look: lookOf(blobs) } });
    const { say, until } = captions();
    await take.picture();
    say('Add a question', 0.1);
    take.wait(0.2);
    await take.move('[data-add="choice"]', { over: 0.8 });
    await take.jump(0.6);
    const made = `[data-item="${await page.locator('.form-item').first().getAttribute('data-item')}"]`;
    await take.look(made, { width: 800, y: 0.42, over: 0.8 });
    take.wait(0.15);
    await take.type('How would you like to help?', { each: 0.035 });
    // Sam writes the answers.
    await startAt(sam.page, made, 200);
    sam.in(0).move(`${made} .form-edit-option__input`, { over: 0.4, x: 0.2 }).click().press('Meta+A').type('Pick up litter\nSort and weigh it\nDonate instead', { each: 0.05 });
    await finish(take, 0.2);
    say('Pick from eight kinds', take.clock);
    const as = (which, type) => ({ act: () => page.selectOption(`${which} select.form-item__type, ${which} .form-item__type select`, type), settle: 150 });
    await take.move(`${made} .form-item__type`, { over: 0.6 });
    for (const [type, stay] of [['checkboxes', 0.6], ['dropdown', 0.6], ['choice', 0.2]]) { await take.click(as(made, type)); take.wait(stay); }
    await tap(take, `${made} .form-switch`, { over: 0.6, x: 0.2 });
    take.wait(0.1);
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
    take.wait(1.1);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 15 };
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
    const { page, take, sam } = await withSam(scheme, { items: [Q.help, { ...Q.bring, title: '' }], settings: { look } });
    await startAt(sam.page, item('bring'), 200);
    await page.click(`${item('help')} [data-field="title"]`);
    await page.waitForTimeout(300);
    const { say, until } = captions();
    titles(sam.from(0.2), 'bring', Q.bring.title);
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
    const phone = await answering(HELPERS[1], scheme);
    await startAt(phone, '.form-progress', 40);
    const ines = new Take(phone, take.clock, PHONE);
    await ines.picture();
    say('People see how far along they are', ines.clock + 0.3);
    ines.wait(0.9);
    await tap(ines, option('Pick up litter'));
    await tap(ines, '[data-fill-next]', {}, { settle: 700, fade: 0.25 });
    await bring(ines, '.form-progress', 24, 0.8);
    const still = ines.clock + 0.3;
    ines.wait(1);
    await bring(ines, `.form-card:has(${option('Gloves')})`, 60, 0.7);
    await tap(ines, option('Gloves'));
    ines.wait(1.4);
    await phone.close();
    return { takes: [take, ines], words: until(ines.clock), length: ines.clock, still };
  },

  async logic(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs, { cover: undefined });
    const items = [
      Q.help, { id: 'yourshift', type: 'section', title: 'Your shift' }, Q.shift,
      { id: 'yourgift', type: 'section', title: 'Your donation' }, { id: 'give', type: 'choice', title: 'What would you like to give?', options: ['Bags and gloves', 'Coffee for everyone'], optionIds: ['bags', 'coffee'] },
    ];
    const after = [{ from: 'yourshift', ending: '@default' }];
    const { page, take, sam } = await withSam(scheme, { items, settings: { look, logic: { rules: [], after } } });
    for (const one of [page, sam.page]) await startAt(one, item('help'), 110);
    const { say, until } = captions();
    // Sam says a little more under the same question.
    const hint = 'Pick one for now.';
    sam.from(0.2).move(`${item('help')} [data-field="description"]`, { over: 0.5, x: 0.25 }).click().type(hint, { each: 0.07 });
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

    putForm(CLEANUP, { items: items.map((one) => (one.id === 'help' ? { ...one, description: hint } : one)), settings: { look, logic: { after, rules: [{ id: 'gives', match: 'all', when: [{ question: 'help', op: 'any', options: ['give'] }], then: 'go', page: 'yourgift' }] } } });
    const pair = [];
    for (const [who, at] of [[HELPERS[1], 0], [HELPERS[2], 0]]) {
      const phone = await answering(who, scheme);
      await phone.addStyleTag({ content: 'body { padding-bottom: 320px; }' });
      await startAt(phone, FIRST, 14);
      const person = new Take(phone, take.clock + at, PHONE);
      person.cursor[0] = { at: person.clock, x: PHONE.width * 0.7, y: PHONE.height * 0.62 };
      await person.picture();
      pair.push(person);
    }
    const [ines, tom] = pair;
    say('Everyone gets their own questions', ines.clock + 0.4);
    for (const [person, picked, next, wait] of [[ines, 'Pick up litter', 'Early, 7:30', 1], [tom, 'Donate instead', 'Coffee for everyone', 1.7]]) {
      person.wait(wait);
      await tap(person, option(picked), { over: 0.6 });
      await tap(person, '[data-fill-next]', { over: 0.6 }, { settle: 700, fade: 0.25 });
      await bring(person, '.form-card--section', 12, 0.7);
      person.wait(0.4);
      await tap(person, option(next), { over: 0.6 });
    }
    const end = Math.max(ines.clock, tom.clock) + 1.6;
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
    const { page, take, sam } = await withSam(scheme, { ...quiz, items: [{ ...items[0], title: '' }, items[1]], settings }, { rkey: QUIZ });
    await startAt(sam.page, item('moon'), 200);
    const { say, until } = captions();
    titles(sam.from(0.1), 'moon', items[0].title, { each: 0.06, over: 0.4 });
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
    const phone = await answering(HELPERS[1], scheme, QUIZ);
    await startAt(phone, FIRST, 24);
    const ines = new Take(phone, take.clock, PHONE);
    await ines.picture();
    say('It adds up as they answer', ines.clock + 0.3);
    ines.wait(0.8);
    await tap(ines, option('The moon'));
    await bring(ines, '.form-score', 380, 0.6);
    ines.wait(0.2);
    await tap(ines, option('Two'));
    ines.wait(0.6);
    await ines.move('[data-fill-next]', { over: 0.5 });
    await ines.click({ settle: 500, fade: 0.2 });
    say('And shows how they did', ines.clock);
    await ines.live(1.6);
    const still = ines.clock - 0.9;
    ines.wait(1.3);
    await phone.close();
    return { takes: [take, ines], words: until(ines.clock), length: ines.clock, still, most: 20 };
  },

  async endings(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    const { page, take, sam } = await withSam(scheme, { items: [Q.shift], settings: { look, thanksHeading: '', confirmation: '' } });
    const card = '[data-ending="@default"]';
    for (const one of [page, sam.page]) await startAt(one, card, 130);
    const { say, until } = captions();
    await take.picture();
    say('Write your own thank-you', 0.1);
    take.wait(0.3);
    await take.look(`${card} [data-setting-text="thanksHeading"]`, { width: 780, y: 2.2, over: 0.8 });
    await tap(take, `${card} [data-setting-text="thanksHeading"]`, { over: 0.8 }, { settle: 120 });
    await take.type('See you on Saturday!', { each: 0.045 });
    // Sam says where to meet.
    const where = `${card} [data-setting-text="confirmation"]`;
    const reads = (one) => one.inputValue(where);
    sam.in(0).move(where, { over: 0.4, x: 0.2 }).click().type('Meet at the north steps, and wear boots.', { each: 0.045, same: async (one, other) => await reads(one) === await reads(other) });
    take.wait(0.6);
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
    const phone = await answering(HELPERS[1], scheme);
    await startAt(phone, FIRST, 60);
    const ines = new Take(phone, take.clock, PHONE);
    await ines.picture();
    say('A proper finish', ines.clock + 0.4);
    ines.wait(0.7);
    await tap(ines, option('Early, 7:30'), { over: 0.5 });
    await ines.move('[data-fill-next]', { over: 0.5 });
    // Down to the ending at once, so the confetti falls on it.
    await ines.click({ act: async () => { await phone.mouse.down(); await phone.mouse.up(); await phone.waitForSelector('.form-message__heading'); await phone.evaluate(() => scrollTo(0, 9999)); }, settle: 120, fade: 0.2 });
    await ines.live(1.9);
    const still = ines.clock - 1.2;
    ines.wait(1.2);
    await phone.close();
    return { takes: [take, ines], words: until(ines.clock), length: ines.clock, still };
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
    say('Fill in the blanks with {tab}', take.clock);
    take.wait(0.4);
    await take.look('.fill-bar', { width: 880, y: -3.6, over: 0.8 });
    take.wait(0.3);
    await take.type('Supper after the cleanup', { each: 0.03 });
    take.wait(0.25);
    await take.press('Tab', { settle: 150, after: 0.3 });
    await take.type('Saturday at 18:00', { each: 0.03 });
    take.wait(0.25);
    await take.press('Tab', { settle: 150, after: 0.3 });
    const still = take.clock - 0.1;
    await take.type('The old boathouse', { each: 0.03 });
    take.wait(0.3);
    say('Save your own as a template', take.clock);
    take.away(0.8);
    await tap(take, '.doc-menubar__item >> nth=0', { over: 0.8 });
    await take.look('.doc-menu', { width: 760, over: 0.6 });
    await take.move('.doc-menu__item:has-text("Save as template")', { over: 0.6 });
    take.wait(0.15);
    await take.click({ settle: 400, fade: 0.2 });
    await take.look('.app-dialog .doc-dialog__card', { width: 900, over: 0.7 });
    take.wait(1.4);
    await take.press('Escape', { settle: 300, fade: 0.2 });
    take.away(0.6);
    // Shared meanwhile, and Sam is in it too.
    await home.waitForTimeout(2500);
    const coming = '.form-items > li:has(.form-edit-option__input)';
    const sam = await join(home, scheme, take, (his) => startAt(his, coming, 260));
    await startAt(home, coming, 260);
    say('Or finish it together', take.clock);
    await take.picture(0.3);
    const last = '.form-items .form-edit-option__input >> nth=1';
    sam.in(0.1).move(last, { over: 0.5, x: 0.6 }).click().press('End').type('\nI’ll bring dessert', { each: 0.08 });
    await finish(take, 1.4);
    await home.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
  },

  async spelling(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs, { cover: undefined });
    const { page, take, sam } = await withSam(scheme, { description: 'Bring gloves and a freind.', items: [{ ...Q.help, title: '' }, Q.note], settings: { look } }, { spelling: true });
    const about = '[data-form-description]';
    await marked(page, about);
    await page.waitForTimeout(400);
    const { say, until } = captions();
    titles(sam.from(0.2), 'help', Q.help.title);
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
    const phone = await answering(HELPERS[1], scheme, CLEANUP, { spelling: true });
    const note = '#q-note';
    await startAt(phone, FIRST, 270);
    await phone.fill(note, 'x');
    await phone.waitForTimeout(2500);
    await phone.fill(note, '');
    await phone.evaluate(() => document.activeElement.blur());
    await phone.waitForTimeout(400);
    const ines = new Take(phone, take.clock, PHONE);
    await ines.picture();
    say('And so are their answers', ines.clock + 0.3);
    ines.wait(0.7);
    await tap(ines, note, { over: 0.5 }, { settle: 150 });
    await ines.type('I’ll bring extra coffe.', { each: 0.05 });
    await marked(phone, note);
    await phone.waitForTimeout(700);
    await ines.picture(0.2);
    ines.wait(0.7);
    const still = ines.clock + 1.6;
    await ines.move(await wordIn(phone, note, 'coffe'), { over: 0.6, x: 0.5, y: 0.6 });
    await ines.click({ settle: 600 });
    ines.wait(0.7);
    await ines.move('.draft-spell-pop__suggestion:text-is("coffee")', { over: 0.5 });
    await ines.click({ settle: 900 });
    ines.wait(1.5);
    await phone.close();
    return { takes: [take, ines], words: until(ines.clock), length: ines.clock, still };
  },

  async themes(scheme) {
    await begin(scheme);
    const { page, take, sam } = await withSam(scheme, { items: [{ ...Q.help, title: '' }, Q.shift] });
    const { say, until } = captions();
    await take.picture();
    say('Start from a theme', 0.1);
    titles(sam.from(0.9), 'help', Q.help.title, { each: 0.1 });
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

  async icons(scheme) {
    const blobs = await begin(scheme);
    const { page, take, sam } = await withSam(scheme, { items: [{ id: 'who', type: 'short', title: 'Who are you coming with?' }, Q.help], settings: { look: lookOf(blobs, PLAIN) } });
    const { say, until } = captions();
    const find = async (button, word) => {
      await tap(take, button, { over: 0.6, x: 0.5, y: 0.5 }, { settle: 500, fade: 0.15 });
      await page.waitForSelector(PICKER);
      await take.type(word, { each: 0.07 });
      // The first search fetches them all.
      await found(page);
      await page.waitForTimeout(300);
      await take.picture(0.12);
      take.wait(0.35);
      await tap(take, ICON, { over: 0.45, x: 0.5, y: 0.5 }, { settle: 700, fade: 0.15 });
    };
    await take.picture();
    say('Put icons beside your questions', 0.1);
    take.wait(0.3);
    await find('[data-form-icon]', 'umbrella beach');
    const mine = `${item('help')} [data-item-icon]`;
    sam.in(0.1).move(mine, { over: 0.6 }).click().does(async (his) => { await his.waitForSelector(PICKER); await his.waitForTimeout(250); await his.keyboard.type('recycle'); await found(his); await his.waitForTimeout(300); })
      .move(ICON, { over: 0.4 }).does(async (his) => { await his.mouse.click(sam.spot.x, sam.spot.y); await his.waitForTimeout(700); });
    await find(`${item('who')} [data-item-icon]`, 'people group');
    await finish(take, 0.3);
    say('Give each one a color', take.clock);
    await tap(take, `${item('who')} [data-item-icon]`, { over: 0.4, x: 0.5, y: 0.5 }, { settle: 500, fade: 0.15 });
    await tap(take, `${PICKER} input[type="color"]`, { over: 0.5, x: 0.5 }, { act: () => page.locator(`${PICKER} input[type="color"]`).evaluate((input) => { input.value = '#2b8a3e'; input.dispatchEvent(new Event('change', { bubbles: true })); }), settle: 400 });
    await take.press('Escape', { settle: 300 });
    take.wait(0.5);
    say('People see them on the form', take.clock);
    await tap(take, '[data-form-preview]', { over: 0.7, x: 0.5, y: 0.5 }, { settle: 900, fade: 0.3 });
    take.wait(2);
    return film(take, until, { still: take.clock - 0.6, most: 17 });
  },

  async brandkits(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    const { page, take, sam } = await withSam(scheme, { items: [{ ...Q.help, title: '' }, Q.shift], settings: { look } });
    const { say, until } = captions();
    titles(sam.from(0.3), 'help', Q.help.title, { each: 0.09 });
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
    const still = next.clock + 1;
    say('One click, and it’s yours', next.clock + 0.3);
    next.wait(2.6);
    await other.close();
    return { takes: [take, next], words: until(next.clock), length: next.clock, still };
  },

  async sending(scheme) {
    const blobs = await begin(scheme);
    const { page, take, sam } = await withSam(scheme, { items: [{ ...Q.help, title: '' }, Q.shift], settings: { look: lookOf(blobs) } }, { address: ADDRESS });
    const { say, until } = captions();
    titles(sam.from(0), 'help', Q.help.title, { each: 0.05, over: 0.3 });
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
    const { page, take, sam } = await withSam(scheme, { items: [ask, Q.note], settings: { look } });
    await startAt(sam.page, item('photo'), 200);
    const { say, until } = captions();
    const hint = 'Seals, sunsets, muddy boots.';
    sam.from(0.2).move(`${item('photo')} [data-field="description"]`, { over: 0.5, x: 0.25 }).click().type(hint, { each: 0.06 });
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

    putForm(CLEANUP, { items: [{ ...ask, description: hint, files: { types: ['image', 'video'], max: 5 } }, Q.note], settings: { look } });
    const phone = await answering(HELPERS[1], scheme);
    await startAt(phone, FIRST, 60);
    const ines = new Take(phone, take.clock, PHONE);
    await ines.picture();
    say('People add them right there', ines.clock + 0.3);
    ines.wait(0.8);
    const add = '.form-card:has(.form-files) button:has-text("Add file")';
    await ines.move(add, { over: 0.6 });
    await ines.click({ act: choosing(phone, await photo('cove-at-sunset.png', PICTURES.cove)), settle: 500, fade: 0.2 });
    ines.wait(0.4);
    await ines.move(add, { over: 0.4 });
    await ines.click({ act: choosing(phone, await photo('before-the-fog.png', PICTURES.fog)), settle: 500, fade: 0.2 });
    const still = ines.clock + 0.2;
    ines.wait(0.5);
    await bring(ines, '[data-fill-next]', 440, 0.4);
    await ines.move('[data-fill-next]', { over: 0.5 });
    await ines.click({ settle: 1500, fade: 0.25 });
    say('Files stay on their own account', ines.clock);
    ines.wait(0.5);
    await bring(ines, '.form-message__heading', 260, 0.6);
    ines.wait(1.6);
    await phone.close();
    return { takes: [take, ines], words: until(ines.clock), length: ines.clock, still };
  },

  async rules(scheme) {
    const blobs = await begin(scheme);
    const look = lookOf(blobs);
    const { page, take, sam } = await withSam(scheme, { items: [{ ...Q.help, title: '' }, Q.shift], settings: { look } });
    const { say, until } = captions();
    titles(sam.from(0), 'help', Q.help.title, { each: 0.05, over: 0.3 });
    await take.picture();
    say('Set the rules for answering', 0.1);
    await finish(take);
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
    const phone = await visit(HELPERS[1], `/app/forms/${ALICE}/${CLEANUP}`, scheme, { size: PHONE });
    await phone.waitForTimeout(2000);
    const ines = new Take(phone, take.clock, PHONE);
    ines.hidden.push({ from: ines.clock });
    await ines.picture();
    say('After that, sign-up is closed', ines.clock + 0.4);
    ines.wait(1.2);
    await bring(ines, '.form-message__heading', 230, 0.9);
    ines.wait(2.2);
    await phone.close();
    return { takes: [take, ines], words: until(ines.clock), length: ines.clock, still };
  },

  async responses(scheme) {
    const blobs = await begin(scheme);
    putAnswers();
    const { page, take, sam } = await withSam(scheme, { items: [Q.help, Q.shift, Q.bring, Q.note], settings: { look: lookOf(blobs) }, published: true });
    const { say, until } = captions();
    await take.picture();
    say('See all the answers at once', 0.1);
    // Sam is looking over the questions.
    sam.from(0.2).move(`${item('help')} [data-field="title"]`, { over: 0.5, x: 0.4 }).click();
    take.wait(0.6);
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

  async history(scheme) {
    const blobs = await begin(scheme);
    const settings = { ...SETTINGS, look: lookOf(blobs, PLAIN) };
    const version = (minutes, kind, items, name) => put('version', `3lversion${minutes}`, { form: CLEANUP, createdAt: minutesAgo(minutes), kind, title: TITLE, content: { title: TITLE, description: ABOUT, items, settings }, ...(name ? { name } : {}) });
    const whole = [Q.shift, Q.help, Q.bring, Q.note];
    version(3, 'auto', whole);
    version(22, 'manual', whole, 'Sent to Ines');
    version(23, 'auto', whole);
    version(41, 'auto', whole.slice(0, 3));
    version(1460, 'manual', whole.slice(0, 2), 'First draft');
    version(1475, 'auto', whole.slice(0, 1));
    const { page, take, sam } = await withSam(scheme, { items: whole, settings });
    const { say, until } = captions();
    await take.picture();
    say('A question went missing?', 0.1);
    const bin = (id) => `${item(id)} [data-remove]`;
    sam.from(0.2).move(`${item('shift')} [data-field="title"]`, { over: 0.6 }).click().move(bin('shift'), { over: 0.5 }).click({ settle: 300 }).wait(0.2).move(`${item('help')} [data-field="title"]`, { over: 0.5 });
    await finish(take, 0.5);
    await tap(take, '.doc-bar__actions [data-action="versionHistory"]', { over: 0.7 }, { settle: 600, fade: 0.2 });
    say('Versions are saved as you work', take.clock);
    await take.look('[data-doc-versions], .doc-versions', { width: 540, x: 0.5, y: 0.4, over: 0.8 });
    take.wait(0.9);
    await take.move('.doc-versions__item:has-text("Sent to Ines")', { over: 0.6 });
    take.wait(0.15);
    await take.click({ settle: 900, fade: 0.2 });
    take.away(0.9);
    take.wait(1.7);
    const still = take.clock - 0.2;
    await take.move('[data-version-restore]', { over: 0.7 });
    say('Restore one with a click', take.clock - 0.4);
    take.wait(0.2);
    await take.click({ settle: 1200, fade: 0.25 });
    if (await page.locator('[data-version-close]').first().isVisible()) await tap(take, '[data-version-close]', { over: 0.6 }, { settle: 500, fade: 0.2 });
    // The page stays where it was, with the question back above it.
    await page.evaluate(() => { [...document.querySelectorAll('*')].filter((one) => one.scrollTop > 20 && one.querySelector('.form-items')).at(-1)?.setAttribute('data-film-scrolls', ''); });
    if (await page.locator('[data-film-scrolls]').count()) await take.scroll('[data-film-scrolls]', -await page.locator('[data-film-scrolls]').evaluate((box) => box.scrollTop), 0.6);
    take.wait(1.8);
    return film(take, until, { still, most: 17 });
  },

  async sheet(scheme) {
    const blobs = await begin(scheme);
    const answered = HELPERS.filter((_, index) => index !== 1);
    putAnswers(answered);
    const { page, take } = await withSam(scheme, { items: [Q.help, Q.shift, Q.bring, Q.note], settings: { look: lookOf(blobs) }, published: true });
    await page.click('[data-form-tab="responses"]');
    await page.waitForSelector('[data-results-sheet] button');
    await page.waitForTimeout(1500);
    const { say, until } = captions();
    await take.picture();
    say('Link the form to a spreadsheet', 0.1);
    take.wait(0.6);
    await take.look('.form-results__head', { width: 800, y: 0.7, over: 0.9 });
    await tap(take, '[data-results-sheet] button', { over: 0.8 }, { settle: 1800, fade: 0.25 });
    take.wait(0.8);
    await take.move('[data-results-sheet] a', { over: 0.5 });
    const open = async () => { await page.waitForURL('**/app/sheets/*'); await page.waitForSelector('text=tom.example'); await steady(page, '#188038'); await page.waitForTimeout(900); };
    await take.click({ act: async () => { const { x, y } = take.where(); await page.mouse.click(x, y); await open(); }, settle: 300, fade: 0.3 });
    take.away(0.01);
    say('Every answer gets a row', take.clock);
    take.wait(0.6);
    await take.look('text=tom.example', { width: 720, x: 0.5, y: -1, over: 1 });
    take.wait(1.2);
    // Shared with Sam meanwhile, who writes beside them.
    await page.waitForTimeout(2500);
    const { sam } = await joinSheet(page, scheme, take, 'G5');
    say('Add your own columns, together', take.clock);
    await take.picture(0.3);
    await take.look(cell('C6'), { width: 960, x: 0.35, over: 0.6 });
    sam.in(0).move(cell('G1'), { over: 0.4 }).click().type('Ride there\nIn Sam’s van\nBy bike\n', { each: 0.07 });
    await finish(take, 0.9);
    // Ines's comes in while the sheet is closed.
    putAnswers([HELPERS[1]]);
    await page.waitForTimeout(500);
    await page.reload();
    await page.waitForSelector('text=ines.example');
    await steady(page, '#188038');
    await page.waitForTimeout(1200);
    say('New ones are added when you open it', take.clock);
    take.wait(0.3);
    await take.picture(0.3);
    const still = take.clock + 0.8;
    await take.move('text=ines.example', { over: 0.9 });
    take.wait(2);
    await page.close();
    return { takes: [take], words: until(take.clock), length: take.clock, still, most: 17 };
  },
};

// Sam works in these too, on the real live server.
withOthers(STORIES, ['tour', 'questions', 'pages', 'logic', 'scores', 'endings', 'templates', 'spelling', 'themes', 'icons', 'brandkits', 'sending', 'files', 'rules', 'responses', 'history', 'sheet']);
