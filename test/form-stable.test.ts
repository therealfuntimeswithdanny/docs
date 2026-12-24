import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  answerError, copyOfForm, fittingAnswer, isOpen, offeredOptions, optionProblems, settingsFrom, summarize, type FormItem, type FormResponse,
} from '../src/client/forms/model.ts';

const choice: FormItem = { id: 'q', type: 'choice', title: 'Pick', options: ['Red', 'Blue'] };
const boxes: FormItem = { ...choice, type: 'checkboxes' };

test('a form is closed by its switch or once its closing time has passed', () => {
  const at = Date.parse('2026-12-24T12:00:00Z');
  const settings = settingsFrom({ closesAt: '2026-12-24T12:00:00.000Z' });
  assert.equal(isOpen(settings, at - 1), true);
  assert.equal(isOpen(settings, at), false);
  assert.equal(isOpen(settingsFrom({ accepting: false }), at), false);
  assert.equal(settingsFrom({ closesAt: 'soon' }).closesAt, undefined);
});

test('a copy of a form drops its closing time', () => {
  const copy = copyOfForm({ settings: { accepting: true, closesAt: '2020-01-01T00:00:00Z' } }, 'now', 'Copy');
  assert.deepEqual(copy.settings, { accepting: true });
});

test('an earlier answer loses options the question no longer has', () => {
  assert.equal(fittingAnswer(choice, { question: 'q', value: 'Green' }), undefined);
  assert.deepEqual(fittingAnswer(boxes, { question: 'q', values: ['Green', 'Blue'] }), { question: 'q', values: ['Blue'] });
  assert.equal(fittingAnswer(choice, { question: 'q', other: 'Teal' }), undefined);
  assert.deepEqual(fittingAnswer({ ...choice, other: true }, { question: 'q', other: 'Teal' }), { question: 'q', other: 'Teal' });
});

test('empty and repeated options are not offered, and are pointed out', () => {
  const item: FormItem = { ...choice, options: ['A', '', 'A', ' '] };
  assert.deepEqual(offeredOptions(item), ['A']);
  assert.equal(optionProblems(item).length, 2);
  assert.deepEqual(optionProblems(choice), []);
  // Nothing to pick can't be required.
  assert.equal(answerError({ ...choice, options: [''], required: true }, undefined), undefined);
  assert.equal(answerError({ ...choice, required: true }, undefined), 'This question is required.');
});

test('answers to a removed option are still counted', () => {
  const response = (value: string) => ({ answers: new Map([['q', { question: 'q', value }]]) }) as unknown as FormResponse;
  const summary = summarize(choice, [response('Red'), response('Green'), response('Green')]);
  assert.ok(summary.kind === 'options');
  assert.deepEqual(summary.counts, [{ label: 'Red', count: 1 }, { label: 'Blue', count: 0 }, { label: 'Green', count: 2, former: true }]);
});
