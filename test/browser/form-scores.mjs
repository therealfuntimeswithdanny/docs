// Scores and values from the link: set up in the Logic panel, shown while
// answering and on endings, sent through a sign-in, and read back by the form's
// owner. Then the starters that use them.

import { ALICE, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form',
  R = 'cc.coffeencode.drive.formResponse',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
const FORM = '3laaaaaaaaaaa';
const features = (...list) => db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: list, updatedAt: now });
features('forms', 'formLogic', 'templates');
db.space.set(key(ALICE, D, FORM), {
  $type: D, createdAt: now, updatedAt: now, title: 'Tickets',
  items: [
    { id: 'ticket', type: 'choice', title: 'Which ticket?', required: true, options: ['Student', 'Adult'] },
    { id: 'many', type: 'short', title: 'How many?', validation: { format: 'number' } },
    { id: 'note', type: 'short', title: 'Anything else?' },
    { id: 'more', type: 'section', title: 'Extras' },
    { id: 'extras', type: 'checkboxes', title: 'Extras', options: ['Lunch', 'Bag'] },
  ],
  settings: { accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Shut', confirmation: 'See you there.' },
});
const stored = () => db.space.get(key(ALICE, D, FORM));
const p = await open(ALICE);
p.on('dialog', (dialog) => dialog.accept());
const edit = async () => {
  await p.goto(`${origin}/app/forms/${FORM}`);
  await p.waitForSelector('.form-item');
  await p.waitForTimeout(150);
};
const score = '.logic-rule[data-score].is-open';
const worth = (label) => p.locator(`${score} .logic-worth:has-text("${label}") input`);
const optionsOf = (selector) => p.locator(selector).evaluate((select) => [...select.options].map((option) => option.textContent));

await step('making a score', async () => {
  await edit();
  ok(await p.locator('[data-add="score"]').isHidden(), 'nothing to show without a score');
  await p.click('[data-form-logic]');
  await p.waitForSelector('[data-score-add]');
  await p.click('[data-score-add]');
  ok(await p.evaluate(() => document.activeElement?.matches('[data-score-title]')), 'its name is ready to type');
  ok(/Nothing counts/.test(await p.innerText(`${score} [data-score-problem]`)), 'an empty score says so');
  await p.fill('[data-score-title]', 'Total');
  await p.fill('[data-score-before]', '$');
  ok(/\$12$/.test(await p.innerText('[data-score-sample]')), 'shows how it will look', await p.innerText('[data-score-sample]'));
  ok((await optionsOf('[data-part-add]')).join('|') === 'Count a question…|Which ticket?|How many?|Extras', 'offers choices and numbers only', (await optionsOf('[data-part-add]')).join('|'));
  await p.selectOption('[data-part-add]', 'ticket');
  ok(await p.evaluate(() => document.activeElement?.closest('.logic-worth')?.innerText.includes('Student')), 'the first price is ready to type');
  await worth('Student').fill('10.50');
  await worth('Adult').fill('twenty');
  ok((await worth('Adult').getAttribute('aria-invalid')) === 'true', 'a word is no price');
  await worth('Adult').fill('20');
  ok((await worth('Adult').getAttribute('aria-invalid')) === 'false', 'a number is');
  await p.selectOption(`${score} [data-part-times]`, 'many');
  await p.selectOption('[data-part-add]', 'extras');
  await worth('Lunch').fill('5');
  await shot(p, 'c1-score');
  await p.click('[data-score-done]');
  ok(/From “Which ticket\?”, “Extras”/.test(await p.innerText('[data-scores]')), 'closed, it says what it counts', await p.innerText('[data-scores]'));
  ok(/Counts toward “Total”/.test(await p.innerText('[data-item="many"] [data-item-rules]')), 'and questions say they count');
  await p.waitForTimeout(2500);
  const [saved] = stored().settings.scores;
  const [student, adult] = stored().items[0].optionIds;
  ok(saved.name === 'Total' && saved.before === '$' && saved.parts[0].points[student] === '10.50' && saved.parts[0].points[adult] === '20' && saved.parts[0].times === 'many', 'saved by option, as text', JSON.stringify(saved));
});

await step('rules, link values, the score item and endings', async () => {
  await p.fill('[data-link-new]', 'code');
  await p.keyboard.press('Enter');
  ok(/taken by signing in/.test(await p.innerText('[data-link-problem]')), 'a name signing in uses is refused');
  await p.fill('[data-link-new]', 'source');
  await p.keyboard.press('Enter');
  ok(/source/.test(await p.innerText('[data-links]')) && (await p.locator('[data-link-problem]').isHidden()), 'another is taken');
  await p.click('[data-logic-add]');
  const rule = '.logic-rule[data-rule].is-open';
  const id = stored().settings.scores[0].id;
  await p.selectOption(`${rule} [data-logic-question]`, `s:${id}`);
  ok(!(await optionsOf(`${rule} [data-logic-op]`)).some((name) => /highest/.test(name)), 'one score is never “the highest”');
  await p.selectOption(`${rule} [data-logic-op]`, 'gte');
  await p.fill(`${rule} [data-logic-values] input`, '100');
  await p.selectOption(`${rule} [data-logic-then]`, 'ending');
  await p.selectOption(`${rule} [data-logic-target]`, '+ending');
  const made = await p.locator('[data-endings-list] [data-ending]').getAttribute('data-ending');
  await p.fill(`[data-ending="${made}"] [data-ending-heading]`, 'A big group');
  await p.check(`[data-ending="${made}"] [data-ending-score]`);
  await p.check('[data-ending="@default"] [data-ending-score]');
  await p.click(`${rule} [data-logic-done]`);

  await p.click('[data-logic-add]');
  await p.selectOption(`${rule} [data-logic-question]`, 'l:source');
  await p.selectOption(`${rule} [data-logic-op]`, 'is');
  await p.fill(`${rule} [data-logic-phrase]`, 'news/letter');
  await p.keyboard.press('Enter');
  await p.selectOption(`${rule} [data-logic-then]`, 'hide');
  await p.check(`${rule} .logic-items label:has-text("Anything else?") input`);
  ok(/“source” in the link is “news\/letter”, hide “Anything else\?”/.test(await p.innerText(rule)), 'a rule about the link, in words', await p.innerText(`${rule} [data-rule-text]`));
  await shot(p, 'c2-rules');
  await p.click(`${rule} [data-logic-done]`);

  // The total, on the first page, under how many.
  await p.click('[data-item="many"] [data-field="title"]');
  await p.click('[data-add="score"]');
  const item = p.locator('.form-item--score');
  ok((await item.locator('[data-score-pick]').inputValue()) === id, 'a score item shows the first score');
  await item.locator('[data-field="title"]').fill('Total so far');
  ok(await item.evaluate((li) => li.previousElementSibling?.dataset.item === 'many'), 'under the question it was added from');

  // Renaming reaches everything that names it.
  await p.click('[data-scores] .logic-rule__text');
  await p.fill('[data-score-title]', 'Price');
  ok(/Show “Price”/.test(await p.innerText('[data-ending="@default"]')) && (await optionsOf('[data-score-pick]')).join() === 'Price' && /score “Price”/.test(await p.innerText('[data-logic-list]')), 'renaming it renames it everywhere');
  ok(await p.evaluate(() => document.activeElement?.matches('[data-score-title]')), 'without losing the field being typed in');
  await p.waitForTimeout(2500);
  const { settings, items } = stored();
  ok(settings.logic.rules[0].when[0].score === id && settings.logic.rules[1].when[0].link === 'source' && settings.linkValues.join() === 'source' && settings.endings.every((ending) => ending.scores?.join() === id) && items[2].score === id, 'all saved', JSON.stringify([settings, items[2]]));
  ok(!(await p.locator('.logic-problem:visible').count()), 'and nothing to fix', (await p.locator('.logic-problem:visible').allInnerTexts()).join());
  await p.click('[data-logic-close]');
});

await step('trying it out', async () => {
  await p.click('[data-form-preview]');
  const at = (selector) => p.locator(`.form-preview ${selector}`);
  ok((await at('[data-fill-score]').innerText()) === '$0', 'starts at nothing');
  await at('.form-option:has-text("Student") input').check();
  await at('#q-many').fill('3');
  ok((await at('[data-fill-score]').innerText()) === '$31.50' && /Price: \$31\.50/.test(await at('[data-fill-why]').innerText()), 'adds up as they answer, and the strip says so', await at('[data-fill-why]').innerText());
  ok(await at('#q-note').isVisible(), 'a question for people from anywhere else');
  await at('.form-why--links input').fill('News/Letter');
  ok(await at('#q-note').isHidden(), 'goes for people from the newsletter');
  ok(await at('.form-why--links input').evaluate((input) => document.activeElement === input), 'and the field keeps its focus');
  await shot(p, 'c3-preview');
  await at('#q-many').fill('1,000');
  ok(/\$10,500$/.test(await at('[data-fill-score]').innerText()), 'a thousand is a thousand', await at('[data-fill-score]').innerText());
  await at('[data-fill-next]').click();
  ok(/Also sent: source: News\/Letter/.test(await at('[data-fill-links]').innerText()), 'the last page says what else is sent');
  await at('[data-fill-next]').click();
  ok(/A big group/.test(await at('[data-fill-ending]').innerText()) && /\$10,500/.test(await at('[data-fill-ending]').innerText()), 'a big total gets its own ending, with the total', await at('[data-fill-ending]').innerText());
  await p.click('[data-preview-close]');
});

let address = '';
await step('a link that carries a value', async () => {
  await p.click('[data-form-send]');
  ok(await p.locator('[data-send-problems]').isHidden(), 'nothing to check first');
  await p.click('[data-send-publish]');
  await p.waitForSelector('[data-send-published]:not([hidden])');
  await p.fill('[data-send-values] input', 'news/letter');
  await p.click('[data-send-qr-toggle]');
  await p.waitForSelector('[data-send-qr-code] svg');
  const before = await p.innerHTML('[data-send-qr-code]');
  await p.fill('[data-send-values] input', 'news/letter & co');
  await p.waitForTimeout(300);
  ok((await p.innerHTML('[data-send-qr-code]')) !== before, 'the QR code follows it');
  await p.fill('[data-send-values] input', 'news/letter');
  address = await p.inputValue('[data-send-link]');
  ok(address === `${origin}/app/forms/${ALICE}/${FORM}?source=news%2Fletter`, 'is made in Send', address);
  await shot(p, 'c4-send');
  await p.click('[data-send-copy]');
  await p.waitForTimeout(100);
  ok((await p.evaluate(() => navigator.clipboard.readText())) === address, 'and copied whole');
  await p.keyboard.press('Escape');
});

let r;
await step('answering, through a sign-in', async () => {
  r = await open('');
  await r.goto(origin + '/app/login');
  await r.evaluate((who) => localStorage.setItem('fake-who', who), ALICE);
  // Typed by hand, with its slash as it is.
  await r.goto(address.replace('%2F', '/'));
  await r.waitForSelector('[data-login-form], form input');
  await r.fill('form input >> visible=true >> nth=0', 'alice.test');
  await r.keyboard.press('Enter');
  await r.waitForSelector('[data-fill-form]');
  const scope = await r.evaluate(() => localStorage.getItem('fake-asked'));
  ok(new URL(r.url()).searchParams.get('source') === 'news/letter' && scope !== 'everything' && !/cc\.coffeencode\.docs\./.test(scope), 'signing in keeps the value, and asks only for what answering needs', `${r.url()} ${scope}`);
  ok(await r.locator('#q-note').isHidden(), 'and the rule about it works');
  await r.check('.form-option:has-text("Adult") input');
  await r.fill('#q-many', '2');
  ok((await r.innerText('[data-fill-score]')) === '$40', 'the total adds up');
  await r.click('[data-fill-next]');
  await r.check('.form-option:has-text("Lunch") input');
  ok((await r.innerText('[data-fill-links]')) === 'Also sent: source: news/letter', 'they are told the value is sent');
  await shot(r, 'c5-answer');
  await r.click('[data-fill-next]');
  await r.waitForSelector('.form-scores');
  ok(/Price\s*\$45/.test(await r.innerText('.form-scores')), 'the ending shows the score', await r.innerText('.form-scores'));
  await shot(r, 'c6-ending');
  const { outcome, linkValues } = priv(ALICE, R)[0].value;
  ok(outcome.scores[0].value === '45' && JSON.stringify(linkValues) === '[{"name":"source","value":"news/letter"}]', 'both are saved with the answers', JSON.stringify([outcome, linkValues]));
});

await step('coming back by another link', async () => {
  await r.goto(address.replace('news%2Fletter', 'poster'));
  await r.waitForSelector('.form-scores');
  ok(/\$45/.test(await r.innerText('.form-scores')), 'shows the score again');
  await r.click('button:has-text("Edit")');
  await r.waitForSelector('#q-many');
  await r.fill('#q-many', '6');
  await r.click('[data-fill-next]');
  await r.click('[data-fill-next]');
  await r.waitForSelector('.form-scores');
  const { outcome, linkValues } = priv(ALICE, R)[0].value;
  ok(outcome.scores[0].value === '125' && linkValues[0].value === 'news/letter' && /A big group/.test(await r.innerText('body')), 'new answers change the score and the ending, not where they came from', JSON.stringify([outcome, linkValues]));
  ok(!r.errors.length, 'no errors', r.errors.join());
});

await step('reading them', async () => {
  await p.click('[data-form-tab="responses"]');
  await p.waitForSelector('[data-results-score]');
  ok(/Average\s*\$125/.test(await p.innerText('[data-results-score]')), 'the average score', await p.innerText('[data-results-score]'));
  ok(/news\/letter\s*1/.test((await p.innerText('[data-results-link="source"]')).replace(/\s+/g, ' ')), 'a chart of where people came from', await p.innerText('[data-results-link="source"]'));
  await shot(p, 'c7-responses');
  await p.click('button:has-text("Individual")');
  await p.waitForSelector('[data-results-extras]');
  ok((await p.innerText('[data-results-extras]')) === 'Price: $125 · source: news/letter', 'and both on the response', await p.innerText('[data-results-extras]'));
});

await step('deleting a score', async () => {
  await p.click('[data-form-tab="questions"]');
  await p.click('[data-form-logic]');
  // Still open from before.
  await p.click('[data-score-delete]');
  ok(/One rule asks about it/.test(await p.innerText('.app-dialog')), 'warns about its rules');
  await p.click('.app-dialog__danger');
  await p.waitForSelector('[data-score]', { state: 'detached' });
  ok(!(await p.locator('[data-ending-score]').count()) && /deleted, or never chosen/.test(await p.innerText('.form-item--score')) && /score that was deleted/.test(await p.innerText('[data-logic-list]')), 'its rule and its item say what is wrong', await p.innerText('.form-item--score'));
  await p.waitForTimeout(2500);
  ok(!stored().settings.scores && stored().settings.endings.every((ending) => !ending.scores), 'and it is gone');
  ok(!p.errors.length, 'no errors', p.errors.join());
});

await step('starters', async () => {
  await p.goto(origin + '/app/forms');
  await p.waitForSelector('.template-card');
  ok((await p.locator('.template-card').count()) === 6, 'six with logic turned on');
  await p.locator('[data-templates-row], .template-row, .templates').first().screenshot({ path: 'test/browser/.out/screenshots/c8-starters.png' }).catch(() => shot(p, 'c8-starters'));
  const tryOut = async (id) => {
    await p.goto(`${origin}/app/form-templates/${id}`);
    await p.waitForSelector('[data-template-article] .form-fill');
  };
  const pick = (name) => p.click(`.form-option:has-text("${name}") input`);
  await tryOut('quiz');
  for (const right of ['Mercury', 'Pacific', 'Au', 'Six', 'Peru']) await pick(right);
  await p.click('[data-fill-next]');
  ok(/Full marks!/.test(await p.innerText('[data-fill-ending]')) && /5 out of 5/.test(await p.innerText('[data-fill-ending]')), 'the quiz: full marks', await p.innerText('[data-fill-ending]'));
  await shot(p, 'c9-quiz');
  await tryOut('quiz');
  for (const answer of ['Mars', 'Arctic', 'Au', 'Five', 'Chile']) await pick(answer);
  await p.click('[data-fill-next]');
  ok(/Better luck/.test(await p.innerText('[data-fill-ending]')) && /1 out of 5/.test(await p.innerText('[data-fill-ending]')), 'and not');
  await tryOut('price-quote');
  await pick('Medium');
  await p.fill('#q-quantity', '2');
  await pick('Rush delivery');
  ok((await p.innerText('[data-fill-score]')) === '$85', 'the quote adds up', await p.innerText('[data-fill-score]'));
  await shot(p, 'c10-quote');
  await p.goto(`${origin}/app/form-templates/price-quote`);
  await p.click('[data-template-action=use]');
  await p.waitForURL('**/app/forms/*');
  await p.waitForSelector('.fill-bar:not([hidden])');
  const blanks = [];
  for (let turn = 0; turn < 2; turn++) {
    blanks.push(await p.evaluate(() => { const at = document.activeElement; return at.value?.slice(at.selectionStart, at.selectionEnd); }));
    await p.keyboard.type(turn ? 'Pick a time' : 'Honey');
    if (!turn) await p.click('.fill-bar [data-fill-next]');
  }
  ok(blanks.join() === '[What you offer],[Book a time]', 'a form made from it asks for both blanks, the button on its ending too', blanks.join());
  await shot(p, 'c10-quote-blanks');
  await tryOut('event-paths');
  await p.fill('#q-name', 'Sam');
  await pick('Listen');
  await p.click('[data-fill-next]');
  ok((await p.locator('#q-guests').isVisible()) && !(await p.locator('#q-topic').count()), 'listeners go to their page');
  await p.click('[data-fill-next]');
  ok(/See you there/.test(await p.innerText('[data-fill-ending]')), 'and their ending');
  ok(!p.errors.length, 'no errors', p.errors.join());
});

await step('skipping everything that counts', async () => {
  const before = stored();
  db.space.set(key(ALICE, D, FORM), {
    ...before, title: 'Quiz or not',
    items: [
      { id: 'want', type: 'choice', title: 'Take the quiz?', options: ['Yes', 'No'], optionIds: ['y', 'n'] },
      { id: 'quiz', type: 'section', title: 'The quiz' },
      { id: 'one', type: 'choice', title: 'Nearest planet?', options: ['Mercury', 'Mars'], optionIds: ['me', 'ma'] },
      { id: 'bye', type: 'section', title: 'Goodbye' },
      { id: 'word', type: 'short', title: 'Last words?' },
      { id: 'so-far', type: 'score', title: 'You got', score: 'pts' },
    ],
    settings: {
      ...before.settings, thanksHeading: 'Thanks anyway',
      scores: [{ id: 'pts', name: 'Points', outOf: true, parts: [{ question: 'one', points: { me: '1' } }] }],
      endings: [{ id: '@default', scores: ['pts'] }, { id: 'low', heading: 'Better luck next time', scores: ['pts'] }],
      logic: { after: [], rules: [
        { id: 'skip', match: 'all', when: [{ question: 'want', op: 'any', options: ['n'] }], then: 'go', page: 'bye' },
        { id: 'low', match: 'all', when: [{ score: 'pts', op: 'lt', value: '1' }], then: 'ending', ending: 'low' },
      ] },
    },
  });
  const take = async (want, quiz) => {
    await edit();
    await p.click('[data-form-preview]');
    await p.waitForSelector('.form-fill');
    await p.click(`.form-fill .form-option:has-text("${want}") input`);
    const why = await p.innerText('[data-fill-why]');
    await p.click('.form-fill [data-fill-next]');
    if (quiz) { await p.click(`.form-fill .form-option:has-text("${quiz}") input`); await p.click('.form-fill [data-fill-next]'); }
    const live = await p.locator('.form-card--score').isVisible();
    await shot(p, `c10-${want}-last`);
    await p.click('.form-fill [data-fill-next]');
    return { why, live, ending: await p.innerText('[data-fill-ending]') };
  };
  const wrong = await take('Yes', 'Mars');
  ok(wrong.live && /Better luck/.test(wrong.ending) && /0 out of 1/.test(wrong.ending), 'taking it and getting nothing right is 0', JSON.stringify(wrong));
  const skipped = await take('No');
  ok(/none on this path/.test(skipped.why) && !skipped.live, 'skipping it shows no score', JSON.stringify(skipped));
  ok(/Thanks anyway/.test(skipped.ending) && !/Better luck|out of|Points/.test(skipped.ending), 'and no ending about one', skipped.ending);
  db.space.set(key(ALICE, D, FORM), before);
});

await step('on a phone', async () => {
  const phone = await open(ALICE, { viewport: { width: 360, height: 780 } });
  db.space.set(key(ALICE, D, FORM), { ...stored(), settings: { ...stored().settings, scores: [{ id: 'x', name: 'Total', before: '$', parts: [{ question: 'ticket', points: {}, times: 'many' }] }] } });
  await phone.goto(`${origin}/app/forms/${FORM}`);
  await phone.waitForSelector('.form-item');
  await phone.waitForTimeout(150);
  await shot(phone, 'c11-phone');
  await phone.click('[data-form-logic]');
  await phone.click('[data-scores] .logic-rule__text');
  await shot(phone, 'c12-phone-score');
  ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
  ok(!phone.errors.length, 'no errors', phone.errors.join());
});
await finish();
