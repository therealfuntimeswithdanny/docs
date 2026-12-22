import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_ENDING, endingsOf, linkName, linkValuesIn, logicFrom, numberFrom, type Score, scoresFrom, START, type Rule } from '../src/client/forms/logic.ts';
import {
  addOption, type Answer, answerError, DEFAULT_SETTINGS, type FormItem, type FormSettings, itemsFrom, optionIdsOf, questionsRecord, removeOption, responseFrom, settingsFrom, storedItems,
} from '../src/client/forms/model.ts';
import { endingCounts, linkCounts, scoreSummaries } from '../src/client/forms/outcomes.ts';
import { syncResponses } from '../src/client/forms/sheetLink.ts';
import { hasPhrase, nextFrom, outcomeOf, plainText, planOf, ruleText, scoreText, walk } from '../src/client/forms/walk.ts';

// A meetup sign-up: speakers and listeners take different pages and meet again
// on the last one.
const items = (): FormItem[] => [
  { id: 'role', type: 'choice', title: 'Are you coming to speak or to listen?', required: true, options: ['Speak', 'Listen'], optionIds: ['sp', 'li'], other: true },
  { id: 'talk', type: 'section', title: 'Your talk' },
  { id: 'topic', type: 'short', title: 'Topic', required: true },
  { id: 'slides', type: 'file', title: 'Slides', files: { types: ['image', 'video', 'document'], max: 1 } },
  { id: 'lunch', type: 'section', title: 'Lunch' },
  { id: 'food', type: 'checkboxes', title: 'What do you eat?', options: ['Meat', 'Fish', 'Neither'], optionIds: ['m', 'f', 'n'] },
  { id: 'last', type: 'section', title: 'Last things' },
  { id: 'notes', type: 'paragraph', title: 'Notes' },
];
const rule = (value: Partial<Rule> & Pick<Rule, 'then'>): Rule => ({ id: value.id ?? `r${Math.random().toString(36).slice(2)}`, match: 'all', when: [], ...value });
const form = (rules: Rule[] = [], settings: Partial<FormSettings> = {}, after: NonNullable<FormSettings['logic']>['after'] = [], list = items()) =>
  ({ items: list, settings: { ...DEFAULT_SETTINGS, logic: { rules, after }, ...settings } as FormSettings });
const answersOf = (values: Record<string, Partial<Answer>>) => (item: FormItem): Answer | undefined => (values[item.id] ? { question: item.id, ...values[item.id] } : undefined);
const run = (value: ReturnType<typeof form>, values: Record<string, Partial<Answer>> = {}, today = '2027-01-10') => walk(planOf(value), answersOf(values), today);
const isRole = (option: string) => ({ question: 'role', op: 'any' as const, options: [option] });
const branches = [
  rule({ id: 'a', then: 'go', page: 'talk', when: [isRole('sp')] }),
  rule({ id: 'b', then: 'go', page: 'lunch', when: [isRole('li')] }),
];

test('a form without logic goes through every page to the default ending', () => {
  const plan = planOf({ items: items(), settings: DEFAULT_SETTINGS });
  assert.equal(plan.branches, false);
  assert.deepEqual(plan.problems, []);
  const result = walk(plan, answersOf({}));
  assert.deepEqual(result.path, [0, 1, 2, 3]);
  assert.deepEqual(result.seen, ['role', 'topic', 'slides', 'food', 'notes']);
  assert.deepEqual([...result.required], ['role', 'topic']);
  assert.equal(result.ending.id, DEFAULT_ENDING);
  assert.equal(result.ending.message, 'Your response has been recorded.');
});

test('answers choose the page, and separate paths can meet again', () => {
  const value = form(branches, {}, [{ from: 'talk', page: 'last' }]);
  assert.deepEqual(planOf(value).problems, []);
  assert.deepEqual(run(value, { role: { value: 'Speak' } }).path, [0, 1, 3]);
  assert.deepEqual(run(value, { role: { value: 'Listen' } }).path, [0, 2, 3]);
  // No rule fits: on to the next page.
  assert.deepEqual(run(value, { role: { other: 'Help out' } }).path, [0, 1, 3]);
  assert.equal(nextFrom(run(value, { role: { value: 'Listen' } }), 0).rule?.id, 'b');
});

test('the first rule that fits wins', () => {
  const value = form([rule({ id: 'x', then: 'go', page: 'last', when: [{ question: 'role', op: 'answered' }] }), ...branches]);
  assert.deepEqual(run(value, { role: { value: 'Speak' } }).path, [0, 3]);
});

test('answers on a path someone left count for nothing', () => {
  const after = [{ from: 'talk', page: 'last' }];
  const ending = { id: 'cats', heading: 'Cats' };
  const value = form([
    ...branches,
    rule({ then: 'ending', ending: 'cats', when: [{ question: 'topic', op: 'has', text: ['cats'] }] }),
    // Negative conditions about a question they never saw don't fit either.
    rule({ then: 'require', items: ['notes'], when: [{ question: 'topic', op: 'lacks', text: ['dogs'] }] }),
  ], { endings: [ending] }, after);
  const typed = { topic: { value: 'All about cats' } };
  const speaker = run(value, { ...typed, role: { value: 'Speak' } });
  assert.equal(speaker.ending.id, 'cats');
  assert.ok(speaker.required.has('notes'));
  const listener = run(value, { ...typed, role: { value: 'Listen' } });
  assert.equal(listener.ending.id, DEFAULT_ENDING);
  assert.ok(!listener.required.has('notes'));
  assert.deepEqual(listener.seen, ['role', 'food', 'notes']);
  assert.deepEqual(outcomeOf(planOf(value), listener), { ending: DEFAULT_ENDING, path: [START, 'lunch', 'last'], seen: ['role', 'food', 'notes'] });
});

test('a question left blank is "is not", "doesn\'t contain" and "left blank"', () => {
  for (const when of [{ question: 'role', op: 'none' as const, options: ['sp'] }, { question: 'role', op: 'blank' as const }]) {
    assert.deepEqual(run(form([rule({ then: 'go', page: 'last', when: [when] })])).path, [0, 3]);
  }
  assert.deepEqual(run(form([rule({ then: 'go', page: 'last', when: [isRole('sp')] })])).path, [0, 1, 2, 3]);
});

test('all and any', () => {
  const when = [{ question: 'food', op: 'any' as const, options: ['m'] }, { question: 'food', op: 'any' as const, options: ['f'] }];
  const ending = (match: 'all' | 'any', values: string[]) => run(form([rule({ then: 'ending', ending: 'e', match, when })], { endings: [{ id: 'e' }] }), { food: { values } }).ending.id;
  assert.equal(ending('all', ['Meat']), DEFAULT_ENDING);
  assert.equal(ending('all', ['Meat', 'Fish']), 'e');
  assert.equal(ending('any', ['Fish']), 'e');
  assert.equal(ending('any', ['Neither']), DEFAULT_ENDING);
});

test('checkboxes: any, all and none of the options, and Other', () => {
  const list = items();
  list[5].other = true;
  const holds = (op: 'any' | 'all' | 'none', options: string[], answer: Partial<Answer>) =>
    run(form([rule({ then: 'ending', ending: 'e', when: [{ question: 'food', op, options }] })], { endings: [{ id: 'e' }] }, [], list), { food: answer }).ending.id === 'e';
  assert.ok(holds('all', ['m', 'f'], { values: ['Meat', 'Fish', 'Neither'] }));
  assert.ok(!holds('all', ['m', 'f'], { values: ['Meat'] }));
  assert.ok(holds('none', ['m', 'f'], { values: ['Neither'] }));
  assert.ok(!holds('none', ['m', 'f'], { values: ['Neither', 'Fish'] }));
  assert.ok(holds('any', ['@other'], { values: ['Meat'], other: 'Eggs' }));
  assert.ok(!holds('any', ['@other'], { values: ['Meat'] }));
});

test('ending early, picking the ending for later, and where a page leads', () => {
  const endings = [{ id: 'no', heading: 'Sorry', unsaved: true }, { id: 'speaker', heading: 'See you on stage' }];
  const value = form([
    rule({ then: 'go', ending: 'no', when: [{ question: 'topic', op: 'has', text: ['crypto'] }] }),
    rule({ then: 'ending', ending: 'speaker', when: [isRole('sp')] }),
  ], { endings }, [{ from: 'talk', ending: DEFAULT_ENDING }]);
  assert.deepEqual(planOf(value).problems.map((p) => p.page), ['lunch', 'last']);
  const out = run(value, { role: { value: 'Speak' }, topic: { value: 'Crypto!' } });
  assert.deepEqual([out.path, out.ending.id, out.ending.unsaved], [[0, 1], 'no', true]);
  // Finishing the form normally leaves the ending to the rules.
  assert.equal(run(value, { role: { value: 'Speak' }, topic: { value: 'Bread' } }).ending.id, 'speaker');
  assert.equal(run(value, { role: { value: 'Listen' }, topic: { value: 'Bread' } }).ending.id, DEFAULT_ENDING);
});

test('a rule that waits for a page someone jumps over still goes by what they said', () => {
  const either = rule({ id: 'e', then: 'go', ending: 'big', match: 'any', when: [{ question: 'topic', op: 'has', text: ['rust'] }, { question: 'food', op: 'any', options: ['f'] }] });
  const value = form([...branches, either], { endings: [{ id: 'big' }] }, [{ from: 'talk', page: 'last' }]);
  assert.deepEqual(planOf(value).problems, []);
  // The rule waits for Lunch, which a speaker never sees.
  const speaker = run(value, { role: { value: 'Speak' }, topic: { value: 'Rust' } });
  assert.deepEqual(speaker.path, [0, 1, 3]);
  assert.equal(speaker.ending.id, 'big');
  assert.equal(nextFrom(speaker, 3).rule?.id, 'e');
  assert.equal(run(value, { role: { value: 'Speak' }, topic: { value: 'Go' } }).ending.id, DEFAULT_ENDING);
  assert.equal(run(value, { role: { value: 'Listen' }, food: { values: ['Fish'] } }).ending.id, 'big');
  // The same when their path ends before the next page.
  const short = form([...branches, either], { endings: [{ id: 'big' }] }, [{ from: 'talk', ending: DEFAULT_ENDING }]);
  assert.equal(run(short, { role: { value: 'Speak' }, topic: { value: 'Rust' } }).ending.id, 'big');
  // It can't take anyone back, or to where they already are.
  const back = form([...branches, { ...either, ending: undefined, page: 'last' }], {}, [{ from: 'talk', page: 'last' }]);
  assert.deepEqual(run(back, { role: { value: 'Speak' }, topic: { value: 'Rust' } }).path, [0, 1, 3]);
});

test('showing, hiding and requiring questions', () => {
  const list: FormItem[] = [
    { id: 'reply', type: 'choice', title: 'Want a reply?', options: ['Yes', 'No'], optionIds: ['y', 'n'] },
    { id: 'mail', type: 'short', title: 'Email', validation: { format: 'email' } },
    { id: 'why', type: 'paragraph', title: 'Why not?' },
  ];
  const value = form([
    rule({ then: 'require', items: ['mail'], when: [{ question: 'reply', op: 'any', options: ['y'] }] }),
    rule({ then: 'hide', items: ['mail'], when: [{ question: 'reply', op: 'any', options: ['n'] }] }),
    rule({ then: 'show', items: ['why'], when: [{ question: 'reply', op: 'any', options: ['n'] }] }),
  ], {}, [], list);
  assert.deepEqual(planOf(value).problems, []);
  assert.deepEqual(run(value).seen, ['reply', 'mail']);
  assert.deepEqual([...run(value).required], []);
  const yes = run(value, { reply: { value: 'Yes' } });
  assert.deepEqual([yes.seen, [...yes.required]], [['reply', 'mail'], ['mail']]);
  assert.deepEqual(run(value, { reply: { value: 'No' } }).seen, ['reply', 'why']);
});

test('hide wins over show, any show rule is enough, and a hidden required question asks nothing', () => {
  const show = (option: string) => rule({ then: 'show', items: ['topic'], when: [isRole(option)] });
  const value = form([show('sp'), show('li')]);
  assert.ok(run(value, { role: { value: 'Listen' } }).visible.has('topic'));
  const hidden = run(value);
  assert.ok(!hidden.visible.has('topic') && !hidden.required.has('topic'));
  const both = form([show('sp'), rule({ then: 'hide', items: ['topic'], when: [isRole('sp')] })]);
  assert.ok(!run(both, { role: { value: 'Speak' } }).visible.has('topic'));
});

test('a question shown because of one that is itself hidden stays hidden', () => {
  const list: FormItem[] = [
    { id: 'a', type: 'short', title: 'A' }, { id: 'b', type: 'short', title: 'B' }, { id: 'c', type: 'short', title: 'C' },
  ];
  const chain = form([
    rule({ then: 'show', items: ['b'], when: [{ question: 'a', op: 'answered' }] }),
    rule({ then: 'show', items: ['c'], when: [{ question: 'b', op: 'answered' }] }),
  ], {}, [], list);
  assert.deepEqual(run(chain, { a: { value: 'x' }, b: { value: 'x' } }).seen, ['a', 'b', 'c']);
  assert.deepEqual(run(chain, { b: { value: 'typed before' } }).seen, ['a']);
});

test('a page with everything on it hidden is skipped, but still leads where it says', () => {
  const value = form([rule({ id: 'h', then: 'hide', items: ['topic', 'slides'], when: [isRole('li')] })], {}, [{ from: 'talk', page: 'last' }]);
  const result = run(value, { role: { value: 'Listen' } });
  assert.deepEqual(result.path, [0, 3]);
  assert.equal(nextFrom(result, 0).to, 3);
  // A page with only a title and description is still a page.
  const titled = [...items(), { id: 'bye', type: 'section' as const, title: 'Bye' }];
  assert.deepEqual(run(form([], {}, [], titled)).path, [0, 1, 2, 3, 4]);
});

test('broken and unfinished rules are ignored whole, and say why', () => {
  const cases: Array<[Rule, RegExp]> = [
    [rule({ then: 'go', page: 'last' }), /Add a condition/],
    [rule({ then: 'go', when: [isRole('sp')] }), /Choose where to go/],
    [rule({ then: 'go', page: 'gone', when: [isRole('sp')] }), /page that was deleted/],
    [rule({ then: 'go', ending: 'gone', when: [isRole('sp')] }), /ending that was deleted/],
    [rule({ then: 'go', page: 'talk', when: [{ question: 'food', op: 'answered' }] }), /only go forward/],
    [rule({ then: 'go', page: 'last', when: [{ question: 'gone', op: 'answered' }] }), /question that was deleted/],
    [rule({ then: 'go', page: 'last', when: [isRole('sp'), isRole('gone')] }), /option of .* that was deleted/],
    [rule({ then: 'go', page: 'last', when: [{ question: 'role', op: 'any', options: [] }] }), /Choose an answer/],
    [rule({ then: 'go', page: 'last', when: [{ question: 'role', op: 'has', text: ['x'] }] }), /changed type/],
    [rule({ then: 'go', page: 'last', when: [{ question: 'topic', op: 'has' }] }), /word or phrase/],
    [rule({ then: 'go', page: 'last', when: [{ question: 'topic', op: 'lacks', text: ['?!'] }] }), /only punctuation/],
    [rule({ then: 'show', when: [isRole('sp')] }), /Choose what to show/],
    [rule({ then: 'show', items: ['topic'], when: [{ question: 'food', op: 'answered' }] }), /comes after/],
    [rule({ then: 'hide', items: ['role'], when: [isRole('sp')] }), /also asks about/],
    [rule({ then: 'require', items: ['talk'], when: [isRole('sp')] }), /deleted/],
  ];
  for (const [broken, why] of cases) {
    const plan = planOf(form([broken]));
    assert.equal(plan.rules.length, 0, String(why));
    assert.match(plan.problems.find((p) => p.rule === broken.id)!.message, why);
    assert.deepEqual(walk(plan, answersOf({ role: { value: 'Speak' }, topic: { value: 'x' } })).path, [0, 1, 2, 3]);
  }
});

test('moving a page before the one that leads to it breaks the rule instead of looping', () => {
  const list = items();
  const moved = [...list.slice(4, 6), ...list.slice(1, 4), list[0], ...list.slice(6)];
  const plan = planOf(form(branches, {}, [{ from: 'talk', page: 'lunch' }], moved));
  assert.equal(plan.rules.length, 0);
  assert.equal(plan.problems.filter((p) => /only go forward/.test(p.message)).length, 3);
  assert.deepEqual(walk(plan, answersOf({ role: { value: 'Speak' } })).path, [0, 1, 2]);
});

test('pages and endings nothing leads to are pointed out', () => {
  const plan = planOf(form([], { endings: [{ id: 'lost' }] }, [{ from: START, page: 'last' }]));
  assert.deepEqual(plan.problems.map((p) => p.page ?? p.ending), ['talk', 'lunch', 'lost']);
});

test('a form that opens with a page title has no page before it', () => {
  const list = items().slice(1);
  const value = form([], {}, [{ from: 'talk', page: 'last' }], list);
  assert.deepEqual(run(value).path, [0, 2]);
  assert.equal(planOf(value).pages[0].id, 'talk');
});

test('text ignores capitals, accents, spaces and punctuation, and matches whole words', () => {
  assert.equal(plainText('  Don’t—STOP,  Café! '), 'dont stop cafe');
  assert.ok(hasPhrase('Hi! Please  CANCEL my order.', 'cancel my order'));
  assert.ok(hasPhrase('I dont want it', "don't want"));
  assert.ok(!hasPhrase('please start', 'art'));
  assert.ok(!hasPhrase('cancelled', 'cancel'));
  assert.ok(!hasPhrase('order my cancel', 'cancel my order'));
  assert.ok(hasPhrase('paid $50 for C++', '50') && hasPhrase('paid $50 for C++', 'c++') && hasPhrase('great👍', '👍'));
  assert.ok(!hasPhrase('anything', '...'));
  // No spaces between words, and marks that aren't accents.
  assert.ok(hasPhrase('注文をキャンセルしたいです', 'キャンセル'));
  assert.ok(!hasPhrase('かき', 'がき'));
  assert.ok(hasPhrase('मुझे हिन्दी आती है', 'हिन्दी') && !hasPhrase('मुझे हिन्दी आती है', 'हन्द'));
});

test('text conditions take several phrases', () => {
  const ends = (op: 'has' | 'lacks' | 'is', value: string) =>
    run(form([rule({ then: 'ending', ending: 'e', when: [{ question: 'notes', op, text: ['refund', 'money back'] }] })], { endings: [{ id: 'e' }] }), { notes: { value } }).ending.id === 'e';
  assert.ok(ends('has', 'I want my money back!') && !ends('has', 'All good'));
  assert.ok(ends('lacks', 'All good') && !ends('lacks', 'Refund please'));
  assert.ok(ends('is', 'Refund.') && !ends('is', 'Refund please'));
});

test('numbers, dates and times', () => {
  const list: FormItem[] = [
    { id: 'n', type: 'short', title: 'How many?', validation: { format: 'number' } },
    { id: 'd', type: 'date', title: 'When?' },
    { id: 't', type: 'time', title: 'At?' },
  ];
  const holds = (question: string, op: Rule['when'][number]['op'], value: string, answer: string, to?: string) =>
    run(form([rule({ then: 'ending', ending: 'e', when: [{ question, op, value, to }] })], { endings: [{ id: 'e' }] }, [], list), { [question]: { value: answer } }).ending.id === 'e';
  assert.ok(holds('n', 'gt', '9', '10') && !holds('n', 'gt', '10', '10') && holds('n', 'gte', '10', '10'));
  assert.ok(holds('n', 'eq', '1.5', '1,5') && holds('n', 'between', '1', '3', '3') && !holds('n', 'between', '1', '4', '3'));
  assert.ok(!holds('n', 'lt', '10', 'not a number'));
  assert.ok(holds('d', 'lt', '2027-03-01', '2027-02-28') && !holds('d', 'lt', '2027-03-01', '2027-03-01'));
  // Today is 10 January 2027.
  assert.ok(holds('d', 'lt', 'today', '2027-01-09') && !holds('d', 'lt', 'today', '2027-01-10'));
  assert.ok(holds('d', 'lt', 'today+14', '2027-01-23') && !holds('d', 'lt', 'today+14', '2027-01-24'));
  assert.ok(holds('d', 'between', 'today-7', '2027-01-03', 'today'));
  assert.ok(holds('t', 'lt', '12:00', '09:30') && holds('t', 'between', '09:00', '17:00', '17:00'));
  const backwards = planOf(form([rule({ then: 'ending', ending: 'e', when: [{ question: 'n', op: 'between', value: '5', to: '1' }] })], { endings: [{ id: 'e' }] }, [], list));
  assert.match(backwards.problems[0].message, /before the first/);
});

test('numbers as people type them', () => {
  for (const [typed, number] of [['12', 12], [' 1.5 ', 1.5], ['1,5', 1.5], ['1,000', 1000], ['-12,500.75', -12500.75], ['1,234,567', 1234567], ['0,125', 0.125], ['.5', 0.5], ['5.', 5]] as const) {
    assert.equal(numberFrom(typed), number, typed);
    assert.equal(answerError({ id: 'n', type: 'short', validation: { format: 'number' } }, { question: 'n', value: typed }), undefined, typed);
  }
  for (const typed of ['', 'ten', '1 000', '1,00,000', '1.2.3', '1e5', '12,3456,7', 'Infinity']) assert.equal(numberFrom(typed), undefined, typed);
});

test('options keep their ids through renames, additions and removals', () => {
  const item: FormItem = { id: 'q', type: 'choice', title: 'Q', options: ['Red', 'Blue'] };
  addOption(item, 'Green');
  assert.equal(item.optionIds, undefined);
  const [red, blue, green] = optionIdsOf(item);
  item.options![0] = 'Blue';
  addOption(item, 'Pink', 1);
  assert.deepEqual([item.optionIds![0], item.optionIds![2], item.optionIds![3]], [red, blue, green]);
  removeOption(item, 0);
  assert.deepEqual([item.options, item.optionIds!.slice(1)], [['Pink', 'Blue', 'Green'], [blue, green]]);
  assert.deepEqual(itemsFrom(storedItems([item]))[0], { ...item });
  // Ids that don't line up with the options would point rules at the wrong ones.
  assert.equal(itemsFrom([{ id: 'q', type: 'choice', title: '', options: ['a', 'b'], optionIds: ['x'] }])[0].optionIds, undefined);
});

test('a form without logic is stored as it always was', () => {
  const { logic: _l, ...settings } = form().settings;
  assert.deepEqual(settingsFrom({ ...DEFAULT_SETTINGS }), DEFAULT_SETTINGS);
  assert.deepEqual(settingsFrom({ ...settings, logic: { rules: [], after: [] }, endings: [] }), DEFAULT_SETTINGS);
  assert.deepEqual(storedItems([{ id: 'q', type: 'choice', title: 'Q', options: ['a'] }]), [{ id: 'q', type: 'choice', title: 'Q', options: ['a'] }]);
});

test('logic and endings survive saving and publishing, broken rules included', () => {
  const broken = rule({ id: 'gone', then: 'go', page: 'last', when: [{ question: 'deleted', op: 'answered' }] });
  const endings = [
    { id: DEFAULT_ENDING, copy: true, button: { label: 'Book', url: 'https://cal.com/x' } },
    { id: 'no', heading: 'Sorry', message: 'Full', unsaved: true, image: { $type: 'blob', ref: { $link: 'cid' } }, alt: 'A door' },
  ];
  const value = form([...branches, broken], { endings, thanksHeading: 'Ta' }, [{ from: START, page: 'last' }]);
  const record = JSON.parse(JSON.stringify(questionsRecord({ title: '', description: '', ...value }, 'now')));
  assert.deepEqual(settingsFrom(record.settings), value.settings);
  assert.deepEqual(itemsFrom(record.items), value.items);
  const [first, second] = endingsOf(settingsFrom(record.settings));
  assert.deepEqual([first.heading, first.message, first.copy, second.unsaved], ['Ta', DEFAULT_SETTINGS.confirmation, true, true]);
});

test('logic from someone else\'s form is read warily', () => {
  assert.equal(logicFrom({ rules: 'x', after: [{ from: 'a' }] }), undefined);
  // Dropping only the condition would make this apply to everyone who fits the other.
  assert.equal(logicFrom({ rules: [{ id: 'r', then: 'go', page: 'p', when: [{ question: 'q', op: 'answered' }, { question: 'q', op: 'regex' }] }] }), undefined);
  const read = (button: unknown) => settingsFrom({ endings: [{ id: 'e', button }] }).endings![0].button;
  assert.equal(read({ label: 'x', url: 'javascript:alert(1)' }), undefined);
  assert.equal(read({ label: 'x', url: 'https://bank.example@evil.example' }), undefined);
  assert.equal(read({ label: 'x', url: 'mailto:a@b.example' }), undefined);
  assert.deepEqual(read({ url: 'https://cal.com/x' }), { url: 'https://cal.com/x' });
  // The default ending can't turn people away, and its wording is in the settings.
  assert.equal(settingsFrom({ endings: [{ id: DEFAULT_ENDING, unsaved: true, heading: 'x' }, { id: '@start' }] }).endings, undefined);
  const many = planOf(form(Array.from({ length: 200 }, (_v, i) => rule({ id: `r${i}`, then: 'go', page: 'last', when: [isRole('sp')] }))));
  assert.equal(many.rules.length, 200);
});

test('a response keeps its outcome', () => {
  const outcome = { ending: 'no', path: [START, 'talk'], seen: ['role'] };
  assert.deepEqual(responseFrom('did:x', 'self', { answers: [], outcome }).outcome, outcome);
  assert.equal('outcome' in responseFrom('did:x', 'self', { answers: [], outcome: { path: 'x' } }), false);
});

test('rules in words', () => {
  const value = form([
    ...branches,
    rule({ then: 'ending', ending: 'e', match: 'any', when: [{ question: 'topic', op: 'has', text: ['bread', 'cake'] }, { question: 'food', op: 'all', options: ['m', 'f'] }] }),
    rule({ then: 'hide', items: ['slides', 'notes'], when: [{ question: 'topic', op: 'blank' }] }),
  ], { endings: [{ id: 'e', heading: 'Yum' }] });
  const plan = planOf(value);
  assert.deepEqual(value.settings.logic!.rules.map((r) => ruleText(r, plan)), [
    'If “Are you coming to speak or to listen?” is Speak, go to Page 2: Your talk',
    'If “Are you coming to speak or to listen?” is Listen, go to Page 3: Lunch',
    'If “Topic” contains “bread” or “cake” or “What do you eat?” includes all of Meat and Fish, end with “Yum”',
    'If “Topic” is left blank, hide “Slides” and “Notes”',
  ]);
});

test('the linked sheet says where people went, and what they were not shown', () => {
  const list = items();
  const settings = settingsFrom({ ...DEFAULT_SETTINGS, logic: { rules: branches, after: [] }, endings: [{ id: 'vip', heading: 'Welcome aboard' }] });
  const at = '2027-01-10T10:00:00.000Z';
  const old = responseFrom('did:plc:a', 'self', { createdAt: at, updatedAt: at, answers: [{ question: 'role', value: 'Speak' }] });
  const before = syncResponses({ tabs: [] }, { rkey: 's', tab: '', columns: [], rows: [] }, list, [old], (did) => did, new Set(), at, settings);
  assert.deepEqual(before.link.columns, ['role', 'topic', 'slides', 'food', 'notes']);
  const later = responseFrom('did:plc:b', 'self', {
    createdAt: at, updatedAt: at, answers: [{ question: 'role', value: 'Listen' }],
    outcome: { ending: 'vip', path: [START, 'lunch', 'last', 'gone'], seen: ['role', 'food', 'notes'] },
  });
  const { workbook, link } = syncResponses(before.workbook, before.link, list, [old, later], (did) => did, new Set(), at, settings);
  assert.deepEqual(link.columns.slice(-2), ['@ending', '@path']);
  const cell = (address: string) => workbook.tabs[0].cells[address]?.v ?? '';
  assert.deepEqual(['H1', 'I1'].map(cell), ['Ending', 'Path']);
  // Before logic, a blank is only a blank.
  assert.deepEqual(['D2', 'H2', 'I2'].map(cell), ['', '', '']);
  assert.deepEqual(['D3', 'F3', 'H3', 'I3'].map(cell), ['Not shown', '', 'Welcome aboard', 'Page 1 → Page 3 → Page 4 → a deleted page']);
  assert.deepEqual(endingCounts(settings, [old, later]), { answered: 1, counts: [{ label: 'Default ending', count: 0 }, { label: 'Welcome aboard', count: 1 }] });
  assert.equal(endingCounts(settings, [old]), undefined);
});

test('a rule, or the choice after a page, is given as the reason', () => {
  const plan = form(branches, {}, [{ from: 'talk', page: 'last' }]);
  const speaking = run(plan, { role: { value: 'Speak' } });
  assert.equal(nextFrom(speaking, 0).rule?.id, 'a');
  assert.deepEqual(nextFrom(speaking, 1), { from: 1, to: 3, after: 1 });
  assert.deepEqual(nextFrom(speaking, 3), { from: 3, ending: DEFAULT_ENDING });
  // An ending chosen earlier is why the last page leads there.
  const chosen = form([...branches, rule({ id: 'e', then: 'ending', ending: 'vip', when: [isRole('li')] })], { endings: [{ id: 'vip' }] }, [{ from: 'last', ending: DEFAULT_ENDING }]);
  assert.deepEqual([nextFrom(run(chosen, { role: { value: 'Listen' } }), 3)].map(({ ending, rule: why, after }) => [ending, why?.id, after]), [['vip', 'e', undefined]]);
});

// A price list: a ticket by how many, extras, and an hourly rate.
const shop = (): FormItem[] => [
  { id: 'ticket', type: 'choice', title: 'Ticket', options: ['Student', 'Adult'], optionIds: ['st', 'ad'], other: true },
  { id: 'many', type: 'short', title: 'How many', validation: { format: 'number' } },
  { id: 'two', type: 'section', title: 'Extras' },
  { id: 'extras', type: 'checkboxes', title: 'Extras', options: ['Lunch', 'Bag', 'Discount'], optionIds: ['lu', 'ba', 'di'] },
  { id: 'hours', type: 'short', title: 'Hours', validation: { format: 'number' } },
  { id: 'three', type: 'section', title: 'Last' },
  { id: 'note', type: 'paragraph', title: 'Note' },
];
const price: Score = { id: 'price', name: 'Total', before: '$', parts: [
  { question: 'ticket', points: { st: '10.10', ad: '20.20', '@other': '1' }, times: 'many' },
  { question: 'extras', points: { lu: '0.1', ba: '0.2', di: '-5' } },
  { question: 'hours', each: '1.5' },
] };
const got = (value: ReturnType<typeof form>, values: Record<string, Partial<Answer>> = {}, links = new Map<string, string>()) => walk(planOf(value), answersOf(values), '2027-01-10', links);

test('a score adds up options, multiplied numbers and decimals', () => {
  const value = form([], { scores: [price] }, [], shop());
  assert.deepEqual(planOf(value).problems, []);
  const total = (values: Record<string, Partial<Answer>>) => got(value, values).scores[0];
  assert.deepEqual(total({}), { id: 'price', value: 0 });
  assert.equal(total({ ticket: { value: 'Student' }, many: { value: '3' } }).value, 30.3);
  assert.equal(total({ ticket: { value: 'Adult' }, many: { value: '1,000' } }).value, 20200);
  assert.equal(total({ ticket: { other: 'Press' }, many: { value: '2' } }).value, 2);
  // Asked how many and left blank: none yet.
  assert.equal(total({ ticket: { value: 'Adult' } }).value, 0);
  assert.equal(total({ extras: { values: ['Lunch', 'Bag'] } }).value, 0.3);
  assert.equal(total({ extras: { values: ['Discount'] }, hours: { value: '2' } }).value, -2);
  assert.equal(total({ hours: { value: 'two' } }).value, 0);
  // Never asked how many: one.
  const alone = form([rule({ then: 'hide', items: ['many'], when: [{ link: 'solo', op: 'answered' }] })], { scores: [price], linkValues: ['solo'] }, [], shop());
  assert.equal(got(alone, { ticket: { value: 'Adult' }, many: { value: '9' } }, new Map([['solo', 'yes']])).scores[0].value, 20.2);
});

test('the most there was to get, from the questions someone was shown', () => {
  const points: Score = { id: 'p', name: 'Points', outOf: true, parts: [
    { question: 'ticket', points: { st: '1', ad: '3' } }, { question: 'extras', points: { lu: '2', ba: '2', di: '-5' } },
  ] };
  const value = form([rule({ then: 'go', page: 'three', when: [{ question: 'ticket', op: 'any', options: ['st'] }] })], { scores: [points] }, [], shop());
  assert.deepEqual(got(value, { ticket: { value: 'Adult' }, extras: { values: ['Lunch'] } }).scores[0], { id: 'p', value: 5, max: 7 });
  // Students skip the extras, so those can't count against them.
  assert.deepEqual(got(value, { ticket: { value: 'Student' }, extras: { values: ['Lunch'] } }).scores[0], { id: 'p', value: 1, max: 3 });
  assert.equal(scoreText(points, 5, 7), '5 out of 7');
  assert.equal(scoreText(price, 12.5), '$12.50');
  assert.equal(scoreText(price, -1200), '−$1,200');
  for (const [after, shown] of [[' points', '3 points'], ['points', '3 points'], ['%', '3%'], [' €', '3 €']]) assert.equal(scoreText({ after }, 3), shown);
  assert.equal(scoreText({ after: 'points', outOf: true }, 3, 4), '3 out of 4 points');
});

test('rules about scores, wherever the path goes', () => {
  const settings = { scores: [price], endings: [{ id: 'big' }] };
  const go = rule({ id: 'g', then: 'go', ending: 'big', when: [{ score: 'price', op: 'gte', value: '100' }] });
  const value = form([rule({ id: 'skip', then: 'go', page: 'three', when: [{ question: 'ticket', op: 'any', options: ['ad'] }] }), go], settings, [], shop());
  assert.deepEqual(planOf(value).problems, []);
  assert.equal(got(value, { hours: { value: '100' } }).ending.id, 'big');
  assert.equal(got(value, { hours: { value: '10' } }).ending.id, DEFAULT_ENDING);
  // Adults skip Extras, the last page that counts, and still get there.
  assert.equal(got(value, { ticket: { value: 'Adult' }, many: { value: '5' } }).ending.id, 'big');
  const between = form([rule({ then: 'ending', ending: 'big', when: [{ score: 'price', op: 'between', value: '1', to: '2' }] })], settings, [], shop());
  assert.equal(got(between, { hours: { value: '1' } }).ending.id, 'big');
  assert.equal(got(between, { hours: { value: '2' } }).ending.id, DEFAULT_ENDING);
});

test('someone who was never asked anything that counts has no score', () => {
  const quiz: Score = { id: 'quiz', name: 'Quiz', outOf: true, parts: [{ question: 'extras', points: { lu: '1', ba: '1' } }] };
  const lost: Score = { id: 'lost', name: 'Lost', parts: [{ question: 'ticket', points: { st: '-2', ad: '-2' } }] };
  const skip = rule({ id: 'skip', then: 'go', page: 'three', when: [{ question: 'ticket', op: 'any', options: ['st'] }] });
  const low = rule({ id: 'low', then: 'ending', ending: 'low', when: [{ score: 'quiz', op: 'lt', value: '1' }] });
  const value = form([skip, low], { scores: [quiz], endings: [{ id: 'low' }] }, [], shop());
  // Taking it and getting nothing right is not the same as skipping it.
  assert.equal(got(value, { ticket: { value: 'Adult' } }).ending.id, 'low');
  const skipped = got(value, { ticket: { value: 'Student' } });
  assert.equal(skipped.ending.id, DEFAULT_ENDING);
  assert.deepEqual(skipped.scores, []);
  assert.ok(!('scores' in outcomeOf(planOf(value), skipped)));
  // Nor can it be the highest because the others are below nothing.
  const top = form([skip, rule({ id: 't', then: 'ending', ending: 'low', when: [{ score: 'quiz', op: 'top' }] })], { scores: [quiz, lost], endings: [{ id: 'low' }] }, [], shop());
  assert.equal(got(top, { ticket: { value: 'Student' } }).ending.id, DEFAULT_ENDING);
  assert.deepEqual(got(top, { ticket: { value: 'Student' } }).scores.map(({ id }) => id), ['lost']);
  // A page with only their score on it has nothing to show them.
  const list = shop();
  const live = form([rule({ then: 'hide', items: ['extras'], when: [{ question: 'ticket', op: 'any', options: ['st'] }] })], { scores: [quiz] }, [],
    [...list, { id: 'result', type: 'section', title: 'Result' }, { id: 'live', type: 'score', score: 'quiz' }] as FormItem[]);
  const reaches = (ticket: string) => got(live, { ticket: { value: ticket } }).path.includes(planOf(live).pages.findIndex(({ id }) => id === 'result'));
  assert.deepEqual([reaches('Adult'), reaches('Student')], [true, false]);
});

test('the highest score picks the ending', () => {
  const kinds: Score[] = [{ id: 'x', name: 'Espresso', parts: [{ question: 'extras', points: { lu: '1', ba: '1' } }] }, { id: 'y', name: 'Latte', parts: [{ question: 'ticket', points: { ad: '1', st: '-1' } }] }];
  const top = (id: string) => rule({ id, then: 'ending', ending: `e${id}`, when: [{ score: id, op: 'top' }] });
  const value = form([top('x'), top('y')], { scores: kinds, endings: [{ id: 'ex' }, { id: 'ey' }] }, [], shop());
  assert.deepEqual(planOf(value).problems, []);
  assert.equal(got(value, { ticket: { value: 'Adult' } }).ending.id, 'ey');
  // A tie goes to the first rule, and nothing scored picks neither.
  assert.equal(got(value, { ticket: { value: 'Adult' }, extras: { values: ['Lunch'] } }).ending.id, 'ex');
  assert.equal(got(value).ending.id, DEFAULT_ENDING);
  assert.match(planOf(form([top('x')], { scores: kinds.slice(0, 1), endings: [{ id: 'ex' }] }, [], shop())).problems[0].message, /only one score/);
});

test('scores that no longer work say why, and leave out only what is wrong', () => {
  const broken: Score = { id: 'b', name: 'B', parts: [{ question: 'gone', points: {} }, { question: 'note' }, { question: 'hours', times: 'gone' }, { question: 'extras', points: { lu: '2' } }] };
  const list = [...shop(), { id: 'live', type: 'score', score: 'nope' } as FormItem];
  const plan = planOf(form([rule({ id: 'r', then: 'ending', ending: DEFAULT_ENDING, when: [{ score: 'nope', op: 'gt', value: '1' }] })], { scores: [broken, { id: 'none', name: '', parts: [] }] }, [], list));
  const about = (key: 'score' | 'item' | 'rule', id: string) => plan.problems.filter((problem) => problem[key] === id).map(({ message }) => message);
  assert.equal(about('score', 'b').length, 3);
  assert.match(about('score', 'none')[0], /Nothing counts/);
  assert.match(about('item', 'live')[0], /deleted, or never chosen/);
  assert.match(about('rule', 'r')[0], /score that was deleted/);
  assert.equal(walk(plan, answersOf({ extras: { values: ['Lunch'] } })).scores[0].value, 2);
  // Showing something by a score it counts toward would go in circles.
  assert.match(planOf(form([rule({ then: 'show', items: ['hours'], when: [{ score: 'price', op: 'gt', value: '1' }] })], { scores: [price] }, [], shop())).problems[0].message, /through a score/);
});

test('values from the link: which it takes, and rules about them', () => {
  assert.deepEqual(['source', 'utm_source', 'code', 'State', 'a b', '__proto__', '-x', ''].map((name) => Boolean(linkName(name))), [true, true, false, false, false, false, false, false]);
  assert.deepEqual(linkValuesIn(['source', 'plan'], '?source=News%20letter&code=x&other=1&plan=%20'), [{ name: 'source', value: 'News letter' }]);
  assert.deepEqual(linkValuesIn(undefined, '?source=a'), []);
  assert.equal(linkValuesIn(['source'], `?source=${'x'.repeat(900)}`)[0].value.length, 500);
  const value = form([
    rule({ id: 'v', then: 'ending', ending: 'vip', when: [{ link: 'source', op: 'is', text: ['newsletter'] }] }),
    rule({ id: 'n', then: 'show', items: ['note'], when: [{ link: 'source', op: 'lacks', text: ['news'] }] }),
    rule({ id: 'j', then: 'go', page: 'last', when: [{ link: 'source', op: 'answered' }] }),
  ].map((r) => (r.id === 'n' ? { ...r, items: ['notes'] } : r)), { linkValues: ['source'], endings: [{ id: 'vip' }] });
  assert.deepEqual(planOf(value).problems, []);
  const came = got(value, {}, new Map([['source', 'Newsletter']]));
  assert.equal(came.ending.id, 'vip');
  assert.deepEqual(came.path, [0, 3]);
  const without = got(value);
  assert.equal(without.ending.id, DEFAULT_ENDING);
  assert.deepEqual(without.path, [0, 1, 2, 3]);
  assert.ok(without.seen.includes('notes'));
  value.settings.linkValues = undefined;
  assert.equal(planOf(value).problems.filter(({ message }) => /no longer carries/.test(message)).length, 3);
});

test('scores and link values survive saving, publishing and answering', () => {
  const settings = {
    ...DEFAULT_SETTINGS, scores: [{ ...price, after: ' points', outOf: true }], linkValues: ['source'],
    endings: [{ id: '@default', scores: ['price'] }], logic: { rules: [rule({ id: 'r', then: 'ending', ending: '@default', when: [{ score: 'price', op: 'gt', value: '1.5' }, { link: 'source', op: 'answered' }] })], after: [] },
  } as FormSettings;
  const list = [...shop(), { id: 'live', type: 'score', title: 'So far', score: 'price' } as FormItem];
  assert.deepEqual(settingsFrom(JSON.parse(JSON.stringify(settings))), settings);
  assert.deepEqual(storedItems(itemsFrom(storedItems(list))), storedItems(list));
  const published = questionsRecord({ title: 'T', description: '', items: list, settings }, '2027-01-10T10:00:00.000Z');
  assert.deepEqual(settingsFrom(published.settings).scores, settings.scores);
  // Records on a PDS can't hold decimals, so no number may be a number.
  const numbers = (value: unknown): unknown[] => (typeof value === 'number' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(numbers) : []);
  assert.deepEqual(numbers(settings.scores), []);
  const outcome = outcomeOf(planOf({ items: list, settings }), got({ items: list, settings }, { ticket: { value: 'Student' }, many: { value: '1' } }));
  assert.deepEqual(outcome.scores, [{ id: 'price', value: '10.1' }]);
  const at = '2027-01-10T10:00:00.000Z';
  const response = responseFrom('did:plc:a', 'self', { createdAt: at, updatedAt: at, answers: [], outcome, linkValues: [{ name: 'source', value: '=1+1' }, { name: 'state', value: 'x' }, 7] });
  assert.deepEqual(response.outcome, outcome);
  assert.deepEqual(response.linkValues, [{ name: 'source', value: '=1+1' }]);
});

test('scores from someone else\'s form are read warily', () => {
  assert.equal(scoresFrom('x'), undefined);
  assert.equal(scoresFrom([{ id: '@score', name: 'a', parts: [] }, 4, null]), undefined);
  const [score] = scoresFrom([{ id: 'a', name: 5, before: 'x'.repeat(99), parts: [{ question: 'q', points: { ok: '1', bad: 'lots', '<b>': '2', num: 3 } }, { question: 'q', each: '9' }, 'no'] }, { id: 'a' }])!;
  assert.equal(score.name, '');
  assert.equal(score.before!.length, 20);
  assert.deepEqual(score.parts, [{ question: 'q', points: { ok: '1' } }]);
});

test('rules about scores and the link, in words', () => {
  const value = form([
    rule({ then: 'ending', ending: DEFAULT_ENDING, when: [{ score: 'price', op: 'between', value: '10', to: '20.5' }, { link: 'source', op: 'is', text: ['newsletter', 'ad'] }] }),
  ], { scores: [price], linkValues: ['source'] }, [], shop());
  assert.equal(ruleText(value.settings.logic!.rules[0], planOf(value)), 'If score “Total” is between 10 and 20.5 and “source” in the link is “newsletter” or “ad”, end with “Default ending”');
});

test('scores and link values in the summary and the linked sheet', () => {
  const at = '2027-01-10T10:00:00.000Z';
  const settings = settingsFrom({ ...DEFAULT_SETTINGS, scores: [price], linkValues: ['source'] });
  const answer = (who: string, value?: string, source?: string) => responseFrom(`did:plc:${who}`, 'self', {
    createdAt: at, updatedAt: at, answers: [], ...(value ? { outcome: { ending: DEFAULT_ENDING, path: [START], seen: [], scores: [{ id: 'price', value }] } } : {}), ...(source ? { linkValues: [{ name: 'source', value: source }] } : {}),
  });
  const responses = [answer('a', '10.5', 'ad'), answer('b', '-2', '=1+1'), answer('c'), answer('d', '3.5', 'ad')];
  assert.deepEqual(scoreSummaries(settings, responses).map(({ count, average, lowest, highest }) => [count, average, lowest, highest]), [[3, 4, -2, 10.5]]);
  assert.deepEqual(linkCounts('source', responses)!.counts.map(({ label, count }) => [label, count]), [['ad', 2], ['=1+1', 1], ['None', 1]]);
  assert.deepEqual(linkCounts('source', [answer('a', '1', 'x'), answer('b', '1', 'y'), answer('c', '1', 'z')], 2)!.counts.map(({ label, count }) => [label, count]), [['x', 1], ['y', 1], ['Everything else', 1]]);
  const { workbook, link } = syncResponses({ tabs: [] }, { rkey: 's', tab: '', columns: [], rows: [] }, shop(), responses, (did) => did, new Set(), at, settings);
  // No rules, so where people went says nothing.
  assert.deepEqual(link.columns.slice(-2), ['@score-price', '@link-source']);
  const cell = (address: string) => workbook.tabs[0].cells[address]?.v ?? '';
  assert.deepEqual(['H1', 'I1', 'H2', 'I2', 'H3', 'I3', 'H4', 'I4'].map(cell), ['Total', 'source', '10.5', 'ad', '-2', "'=1+1", '', '']);
});
