import assert from 'node:assert/strict';
import { test } from 'node:test';
import config from '../app.config.json' with { type: 'json' };
import { APP_SCOPE, RESPONDENT_SCOPE } from '../src/client/config.ts';
import { copyOfForm } from '../src/client/forms/model.ts';
import { forEveryone, FormMoved, isPrivateField, leftOf, placeOf } from '../src/client/forms/place.ts';
import { whatChanges } from '../src/client/forms/updates.ts';

// Forms that several people make: what each of them, and the people answering,
// can see.

const OWNER = 'did:plc:alicealicealicealicealic', KEY = '3lgroupgroupg';
const form = {
  createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z', title: 'Sign-up', description: 'Saturday',
  items: [{ id: 'name', type: 'short', title: 'Your name' }, { id: 'beach', type: 'choice', title: 'Which beach?', options: ['North', 'South'] }],
  settings: { accepting: true, hideScores: true, hadLog: true }, published: true, folder: '3lfolderfolde', tags: ['3ltagtagtagta'],
  hiddenResponses: ['did:plc:someone/self'], sheet: { rkey: '3lsheet' }, reviewers: ['did:plc:bob'],
};

test('answering a form never asks to read other people\'s answers', () => {
  const parts = RESPONDENT_SCOPE.split(' ');
  assert.ok(APP_SCOPE.includes('formResponseSpace?authority=*&action=read '.trim()), 'reviewers need it');
  const responses = parts.filter((part) => part.includes('formResponseSpace'));
  assert.equal(responses.length, 1);
  assert.match(responses[0], /action=read_self/);
  assert.ok(!responses.some((part) => /action=read(&|$)/.test(part)));
  assert.ok(parts.some((part) => part.includes('formSpace?')), 'they still read the questions');
  for (const part of parts) assert.ok(config.scope.split(' ').includes(part), `${part} is part of what the app may ask for`);
});

test('nothing that names people who answered reaches the people sharing a form', () => {
  const shared = forEveryone(form);
  assert.deepEqual(Object.keys(shared).sort(), ['createdAt', 'description', 'items', 'published', 'settings', 'title', 'updatedAt']);
  assert.ok(!JSON.stringify(shared).includes('someone'));
  for (const field of ['hiddenResponses', 'sheet', 'reviewers', 'folder', 'tags', 'group']) assert.ok(isPrivateField(field), field);
});

test('what is left with its maker says where it went, and is never the form', () => {
  const left = leftOf(form, { owner: OWNER, key: KEY });
  assert.deepEqual(placeOf(left), { owner: OWNER, key: KEY });
  assert.deepEqual([left.items, left.description], [[], undefined]);
  assert.deepEqual([left.hiddenResponses, left.sheet, left.reviewers, left.folder, left.published], [form.hiddenResponses, form.sheet, form.reviewers, form.folder, true]);
  assert.deepEqual(left.settings, { hideScores: true, hadLog: true }, 'the server has copies to erase with it');
  const shared = leftOf(form, { owner: OWNER, key: KEY, shared: true });
  assert.deepEqual([shared.folder, shared.tags], [undefined, undefined], 'one shared by handle keeps those in the list of shared files');
  assert.equal(new FormMoved(placeOf(left)!, '3lform').path, `/app/groups/${OWNER}/${KEY}/form/3lform`);
  assert.equal(new FormMoved(placeOf(shared)!, '3lform').path, `/app/shared/${OWNER}/${KEY}`);
  assert.equal(placeOf(form), undefined);
  assert.equal(placeOf({ group: { owner: 'https://example.com', key: KEY } }), undefined);
});

test('a copy has no link, no answers and nobody sharing it', () => {
  const copy = copyOfForm({ ...form, owner: OWNER, group: { owner: OWNER, key: KEY } }, '2026-12-03T10:00:00.000Z', 'Copy');
  for (const field of ['published', 'hiddenResponses', 'sheet', 'owner', 'group', 'reviewers']) assert.ok(!(field in copy), field);
});

test('what an update would change for people answering, in words', () => {
  const next = (change: Record<string, unknown>) => whatChanges(form, { ...form, ...change });
  assert.deepEqual(next({}), []);
  assert.deepEqual(next({ hiddenResponses: [], folder: 'x', reviewers: [] }), [], 'not what only its maker sees');
  assert.deepEqual(next({ items: [form.items[0], { ...form.items[1], optionIds: ['a', 'b'] }] }), [], 'options getting ids is no change');
  assert.deepEqual(next({ title: 'New' }), ['The title or description']);
  assert.deepEqual(next({ items: [{ ...form.items[0], title: 'Name' }, form.items[1], { id: 'new', type: 'text', title: 'Hello' }] }), ['1 other block added', '1 question changed']);
  assert.deepEqual(next({ items: [form.items[1]] }), ['1 question deleted']);
  assert.deepEqual(next({ items: [form.items[1], form.items[0]] }), ['The order']);
  assert.deepEqual(next({ settings: { ...form.settings, accepting: false } }), ['It stops taking responses']);
  assert.deepEqual(next({ settings: { ...form.settings, limitOne: false } }), ['Other settings']);
});
