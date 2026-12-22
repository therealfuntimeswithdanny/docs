import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState, TextSelection } from 'prosemirror-state';
import { documentBlanks, fillKey, fillPlugin, goToBlank, stopFilling } from '../src/client/editor/blanks.ts';
import { docFromLeaflet } from '../src/client/editor/leaflet.ts';
import { STARTERS } from '../src/client/templates/starters.ts';
import { findBlanks, hasBlank, nextBlank } from '../src/shared/blanks.ts';

const blanksIn = (text: string) => findBlanks(text).map(({ from, to }) => text.slice(from, to));

test('text in square brackets is a blank', () => {
  assert.deepEqual(blanksIn('Dear [Name], see you on [Date and time].'), ['[Name]', '[Date and time]']);
  assert.deepEqual(blanksIn('[名前] [x-ray results] [Year 2]'), ['[名前]', '[x-ray results]', '[Year 2]']);
});

test('checkboxes, citations and links are not blanks', () => {
  for (const text of ['[ ]', '[x] done', '[X]', '[1]', '[2024]', '[]', '[text](https://example.com)', '[two\nlines]', 'a[b', `[${'long '.repeat(80)}]`]) assert.equal(hasBlank(text), false, text);
});

test('the next blank goes round at the ends', () => {
  const at = (place: number) => (one: number) => one - place;
  assert.equal(nextBlank([1, 3, 5], at(3)), 5);
  assert.equal(nextBlank([1, 3, 5], at(5)), 1);
  assert.equal(nextBlank([1, 3, 5], at(3), true), 1);
  assert.equal(nextBlank([1, 3, 5], at(1), true), 5);
  assert.equal(nextBlank([], at(1)), undefined);
});

const start = (...lines: string[]) => {
  const doc = docFromLeaflet({ title: 'T', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: lines.map((plaintext) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext } })) }] });
  return EditorState.create({ doc, plugins: [fillPlugin()] });
};
const selected = (state: EditorState) => state.doc.textBetween(state.selection.from, state.selection.to);

test('filling in a document goes from blank to blank, and ends with none left', () => {
  let state = start('Dear [Name],', 'On [Date].');
  const next = (back = false) => { state = state.apply(goToBlank(state, back)!); };
  const type = (text: string) => { state = state.apply(state.tr.insertText(text)); };
  next();
  assert.equal(selected(state), '[Name]');
  for (const letter of 'Ana') type(letter);
  // Still in the first one, so the next isn't skipped or repeated.
  assert.ok(fillKey.getState(state)?.current);
  next();
  assert.equal(selected(state), '[Date]');
  next();
  assert.equal(selected(state), '[Date]', 'the only one left');
  type('Friday');
  assert.equal(state.doc.child(1).textContent, 'Dear Ana,');
  assert.equal(goToBlank(state), undefined);
});

test('moving away leaves the blank, and stopping clears it', () => {
  let state = start('Dear [Name],', 'Elsewhere');
  state = state.apply(goToBlank(state)!);
  state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  assert.equal(fillKey.getState(state)?.current, undefined);
  assert.equal(fillKey.getState(state)?.blanks.length, 1);
  state = state.apply(stopFilling(state));
  assert.deepEqual(fillKey.getState(state), { on: false, blanks: [] });
});

test('a new line is not part of the blank, and it stops when none are left', () => {
  let state = start('- [One]', '[Two]');
  state = state.apply(goToBlank(state)!);
  state = state.apply(state.tr.insertText('done'));
  assert.ok(fillKey.getState(state)?.current);
  state = state.apply(state.tr.split(state.selection.from));
  assert.equal(fillKey.getState(state)?.current, undefined);
  state = state.apply(goToBlank(state)!);
  state = state.apply(state.tr.insertText('done'));
  assert.equal(fillKey.getState(state)?.on, true, 'until the cursor leaves the last one');
  state = state.apply(state.tr.setSelection(TextSelection.atStart(state.doc)));
  assert.equal(fillKey.getState(state)?.on, false);
  state = state.apply(state.tr.insertText('[Smith]'));
  assert.deepEqual(fillKey.getState(state)?.blanks, []);
});

test('code is left out, and the starters have blanks', () => {
  const doc = docFromLeaflet({ title: 'T', pages: [{ blocks: [{ block: { $type: 'pub.leaflet.blocks.code', plaintext: 'list[index]' } }] }] });
  assert.equal(documentBlanks(doc).length, 0);
  assert.ok(STARTERS.filter(({ body }) => documentBlanks(docFromLeaflet(body)).length > 3).length >= 3);
});
