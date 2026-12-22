import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_ENDING, endingsOf, logicFrom, numberFrom, START, type Rule } from '../src/client/forms/logic.ts';
import {
  addOption, type Answer, answerError, DEFAULT_SETTINGS, type FormItem, type FormSettings, itemsFrom, optionIdsOf, questionsRecord, removeOption, responseFrom, settingsFrom, storedItems,
} from '../src/client/forms/model.ts';
import { endingCounts } from '../src/client/forms/outcomes.ts';
import { syncResponses } from '../src/client/forms/sheetLink.ts';
import { hasPhrase, nextFrom, outcomeOf, plainText, planOf, ruleText, walk } from '../src/client/forms/walk.ts';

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
    [rule({ then: 'hide', items: ['role'], when: [isRole('sp')] }), /changes it too/],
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
  assert.deepEqual(value.settings.logic!.rules.map((r) => ruleText(r, plan, value.items)), [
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
