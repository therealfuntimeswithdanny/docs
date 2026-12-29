import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  answerError, answerText, copyOfForm, fileKindOf, formSearchText, itemsFrom, pagesOf, responseFrom, settingsFrom, storedAnswers,
  storedItems, summarize, type Answer, type FormItem,
} from '../src/client/forms/model.ts';
import { cellText, syncResponses, type SheetLink } from '../src/client/forms/sheetLink.ts';
import { emptyWorkbook } from '../src/client/sheets/model.ts';

const items: FormItem[] = itemsFrom([
  { id: 'name', type: 'short', title: 'Name', required: true },
  { id: 'mail', type: 'short', title: 'Email', validation: { format: 'email' } },
  { id: 'intro', type: 'text', title: 'About you' },
  { id: 's2', type: 'section', title: 'Page two' },
  { id: 'color', type: 'choice', title: 'Favorite color', options: ['Red', 'Blue'], other: true },
  { id: 'days', type: 'checkboxes', title: 'Days', options: ['Mon', 'Tue', 'Wed'] },
  { id: 'when', type: 'date', title: 'When' },
  { id: 'cv', type: 'file', title: 'CV', files: { types: ['document'], max: 2 } },
]);

test('stored items are read defensively', () => {
  const parsed = itemsFrom([
    { id: 'a', type: 'nope', title: 'x' },
    { id: 'a', type: 'dropdown', title: 'Pick', options: [], other: true },
    { id: 'a', type: 'file', title: 'Up', files: { types: ['bogus'], max: 99 } },
    'junk',
  ]);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0].options, ['Option 1']);
  assert.equal(parsed[0].other, undefined, 'dropdowns have no Other option');
  assert.notEqual(parsed[0].id, parsed[1].id, 'duplicate ids are renamed');
  assert.deepEqual(parsed[1].files, { types: ['image', 'video', 'document'], max: 1 });
  assert.deepEqual(itemsFrom(storedItems(items)), items, 'stored items read back the same');
});

test('settings fall back to the defaults', () => {
  assert.deepEqual(settingsFrom(undefined), {
    accepting: true, limitOne: true, allowEdit: true,
    closedMessage: 'This form is no longer accepting responses.', confirmation: 'Your response has been recorded.',
  });
  assert.equal(settingsFrom({ accepting: false }).accepting, false);
});

test('sections split a form into pages', () => {
  const pages = pagesOf(items);
  assert.equal(pages.length, 2);
  assert.deepEqual(pages[0].items.map((i) => i.id), ['name', 'mail', 'intro']);
  assert.equal(pages[1].section?.id, 's2');
  assert.equal(pagesOf(itemsFrom([{ id: 's', type: 'section', title: 'First' }, { id: 'q', type: 'short', title: 'Q' }])).length, 1);
});

test('answers are checked against their question', () => {
  const [name, mail, , , color, days, when, cv] = items;
  const a = (answer: Omit<Answer, 'question'>) => ({ question: 'x', ...answer });
  assert.equal(answerError(name, undefined), 'This question is required.');
  assert.equal(answerError(name, a({ value: '   ' })), 'This question is required.');
  assert.equal(answerError(name, a({ value: 'Ada' })), undefined);
  assert.equal(answerError(mail, undefined), undefined, 'optional questions can be skipped');
  assert.equal(answerError(mail, a({ value: 'not an email' })), 'Enter an email address.');
  assert.equal(answerError(mail, a({ value: 'ada@example.com' })), undefined);
  assert.equal(answerError(color, a({ value: 'Green' })), 'Choose one of the options.');
  assert.equal(answerError(color, a({ other: 'Green' })), undefined);
  assert.equal(answerError(days, a({ values: ['Mon', 'Fri'] })), 'Choose from the options.');
  assert.equal(answerError(when, a({ value: '2026-13-45' })), 'Enter a date.');
  assert.equal(answerError(when, a({ value: '2026-12-19' })), undefined);
  assert.equal(answerError(cv, a({ files: [{ file: 1 }, { file: 2 }, { file: 3 }] })), 'Upload at most 2 files.');
});

test('only answered questions are stored', () => {
  const answers = new Map<string, Answer>([
    ['name', { question: 'name', value: '  Ada ' }],
    ['mail', { question: 'mail', value: '' }],
    ['color', { question: 'color', value: 'Red', other: 'ignored' }],
    ['days', { question: 'days', values: ['Tue', 'Fri'] }],
    ['gone', { question: 'gone', value: 'deleted question' }],
  ]);
  assert.deepEqual(storedAnswers(items, answers), [
    { question: 'name', value: 'Ada' },
    { question: 'color', value: 'Red' },
    { question: 'days', values: ['Tue'] },
  ]);
});

const response = (did: string, rkey: string, createdAt: string, answers: Answer[], updatedAt = createdAt) =>
  responseFrom(did, rkey, { createdAt, updatedAt, answers });

const responses = [
  response('did:plc:a', 'self', '2026-12-01T10:00:00Z', [
    { question: 'name', value: 'Ada' }, { question: 'color', value: 'Red' }, { question: 'days', values: ['Mon', 'Tue'] },
  ]),
  response('did:plc:b', 'self', '2026-12-02T10:00:00Z', [
    { question: 'name', value: '=HYPERLINK("x")' }, { question: 'color', other: 'Green' }, { question: 'days', values: ['Tue'], other: 'Sun' },
    { question: 'cv', files: [{ file: { ref: 'x' }, name: 'cv.pdf' }] },
  ]),
];

test('answers read as one line of text', () => {
  const [, , , , color, days, , cv] = items;
  assert.equal(answerText(color, responses[1].answers.get('color')), 'Green');
  assert.equal(answerText(days, responses[1].answers.get('days')), 'Tue, Sun');
  assert.equal(answerText(cv, responses[1].answers.get('cv')), 'cv.pdf');
});

test('the summary counts each option', () => {
  const color = summarize(items[4], responses);
  assert.deepEqual(color, {
    kind: 'options', answered: 2, others: ['Green'],
    counts: [{ label: 'Red', count: 1 }, { label: 'Blue', count: 0 }, { label: 'Other', count: 1, other: true }],
  });
  const days = summarize(items[5], responses);
  assert.equal(days.kind === 'options' && days.counts.find((c) => c.label === 'Tue')?.count, 2);
  assert.deepEqual(summarize(items[0], responses), { kind: 'text', answered: 2, values: ['Ada', '=HYPERLINK("x")'] });
  const files = summarize(items[7], responses);
  assert.equal(files.kind === 'files' && files.files.length, 1);
});

test('file kinds come from the type, or else the extension', () => {
  assert.equal(fileKindOf({ type: 'image/png', name: 'a.png' }), 'image');
  assert.equal(fileKindOf({ type: 'application/pdf', name: 'a.pdf' }), 'document');
  assert.equal(fileKindOf({ type: '', name: 'notes.docx' }), 'document');
  assert.equal(fileKindOf({ type: '', name: 'program.exe' }), undefined);
});

test('search covers questions and options; copies drop the link and responses', () => {
  const record = { description: 'Hello', items: storedItems(items), published: true, hiddenResponses: ['x'], sheet: { rkey: 'r' }, title: 'T', createdAt: 'a', updatedAt: 'a' };
  assert.match(formSearchText(record), /Favorite color.*Blue/);
  const copy = copyOfForm(record, 'now', 'Copy of T');
  assert.equal(copy.published, undefined);
  assert.equal(copy.hiddenResponses, undefined);
  assert.equal(copy.sheet, undefined);
  assert.equal(copy.title, 'Copy of T');
  assert.equal(copy.createdAt, 'now');
  // One of a closed quiz is open, and has nothing on the server.
  const closed = copyOfForm({ settings: { accepting: false, closedAt: '2026-12-01T00:00:00Z', hideScores: true, hadLog: true, hadAnonymous: true } }, 'now', 'Copy').settings;
  assert.deepEqual(closed, { accepting: true, hideScores: true });
});

test('typed text never becomes a formula in the sheet', () => {
  assert.equal(cellText('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(cellText("'quoted"), "''quoted");
  assert.equal(cellText('42'), '42');
});

test('responses sync into a linked sheet, appending and updating rows', () => {
  const who = (did: string) => (did === 'did:plc:a' ? '@ada.test' : did);
  const link: SheetLink = { rkey: 'sheet', tab: '', columns: [], rows: [] };
  const first = syncResponses(emptyWorkbook(), link, items, responses, who, new Set(), '2026-12-03T00:00:00Z');
  assert.equal(first.added, 2);
  const tab = first.workbook.tabs.find((t) => t.id === first.link.tab)!;
  assert.equal(tab.name, 'Form responses 1');
  assert.equal(first.workbook.tabs.length, 2, 'the existing tab is kept');
  assert.deepEqual(first.link.columns, ['name', 'mail', 'color', 'days', 'when', 'cv']);
  assert.deepEqual([tab.cells.A1.v, tab.cells.B1.v, tab.cells.C1.v], ['Timestamp', 'Respondent', 'Name']);
  assert.equal(tab.cells.B2.v, '@ada.test');
  assert.equal(tab.cells.C3.v, `'=HYPERLINK("x")`);
  assert.equal(tab.cells.E3.v, 'Green');
  assert.equal(tab.frozenRows, 1);

  // The owner adds a note next to the first response; a new response and an
  // edited one arrive; a question is added to the form.
  tab.cells.J2 = { v: 'called back' };
  const edited = response('did:plc:a', 'self', '2026-12-01T10:00:00Z', [{ question: 'name', value: 'Ada L.' }], '2026-12-04T00:00:00Z');
  const third = response('did:plc:c', '3l', '2026-12-05T10:00:00Z', [{ question: 'name', value: 'Cy' }, { question: 'extra', value: 'Yes' }]);
  const moreItems = [...items, ...itemsFrom([{ id: 'extra', type: 'short', title: 'Extra' }])];
  const second = syncResponses(first.workbook, first.link, moreItems, [edited, responses[1], third], who, new Set(['did:plc:b self']), '2026-12-06T00:00:00Z');
  const tab2 = second.workbook.tabs.find((t) => t.id === second.link.tab)!;
  assert.equal(second.added, 1);
  assert.equal(second.updated, 1);
  assert.equal(tab2.cells.C2.v, 'Ada L.');
  assert.equal(tab2.cells.J2.v, 'called back', 'the owner\'s own cells are kept');
  assert.equal(tab2.cells.C3.v, `'=HYPERLINK("x")`, 'a hidden response keeps its row');
  assert.equal(tab2.cells.C4.v, 'Cy');
  assert.equal(tab2.cells.I1.v, 'Extra', 'a new question gets a new column at the end');
  assert.equal(tab2.cells.I4.v, 'Yes');

  // Deleting the tab starts it again.
  const restarted = syncResponses({ tabs: second.workbook.tabs.filter((t) => t.id !== second.link.tab) }, second.link, items, responses, who, new Set());
  assert.equal(restarted.added, 2);
  assert.notEqual(restarted.link.tab, second.link.tab);
});

test('form routes tell the owner editor from the respondent page', async () => {
  const { FORM_ROUTE, FORMS_ROUTE, RESPOND_ROUTE, formPath, respondPath } = await import('../src/client/routes.ts');
  assert.ok(FORMS_ROUTE.test('/app/forms'));
  assert.equal(FORM_ROUTE.exec(formPath('3lxyz'))?.[1], '3lxyz');
  const respond = RESPOND_ROUTE.exec(respondPath('did:plc:abc123', '3lxyz'));
  assert.deepEqual(respond?.slice(1), ['did:plc:abc123', '3lxyz']);
  assert.deepEqual(RESPOND_ROUTE.exec('/app/forms/did:web:example.com/3lxyz')?.slice(1), ['did:web:example.com', '3lxyz']);
  assert.equal(RESPOND_ROUTE.exec(formPath('3lxyz')), null);
  assert.equal(FORM_ROUTE.exec(respondPath('did:plc:abc123', '3lxyz')), null);
});

test('the sign-in page reads ?redirectUrl= and ?authType=, and only redirects inside the app', async () => {
  const { loginPath, loginTarget, safeRedirect, withoutOAuthParams } = await import('../src/client/routes.ts');
  const origin = 'https://docs.example';
  assert.deepEqual(loginTarget('?redirectUrl=%2Fapp%2Fforms%2Fdid%3Aplc%3Aabc%2F3lxyz&authType=forms', origin), { next: '/app/forms/did:plc:abc/3lxyz', authType: 'forms' });
  assert.deepEqual(loginTarget('?next=/app/sheets', origin), { next: '/app/sheets', authType: 'full' });
  assert.deepEqual(loginTarget('?redirectUrl=/app/docs&next=/app/sheets&authType=nope', origin), { next: '/app/docs', authType: 'full' });
  assert.equal(safeRedirect('https://docs.example/app/forms/3lxyz?tab=responses#top', origin), '/app/forms/3lxyz?tab=responses#top');
  for (const bad of ['https://evil.example/app', '//evil.example/app', '/\\evil.example/app', 'javascript:alert(1)', '/', '/app/login?next=/app', '']) {
    assert.equal(safeRedirect(bad, origin), '/app', bad);
  }
  assert.equal(loginPath('/app'), '/app/login');
  assert.equal(loginPath('/app/docs'), '/app/login?redirectUrl=%2Fapp%2Fdocs');
  assert.equal(loginPath('/app', 'forms'), '/app/login?authType=forms');
  assert.deepEqual(loginTarget(loginPath('/app/forms/did:plc:abc/3lxyz', 'forms').split('?')[1], origin), { next: '/app/forms/did:plc:abc/3lxyz', authType: 'forms' });
  assert.equal(withoutOAuthParams('?code=a&state=b&iss=c'), '');
  assert.equal(withoutOAuthParams('?tab=responses&code=a'), '?tab=responses');
});
