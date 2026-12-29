import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanPath } from '../src/client/decks/model.ts';
import { iconOutline } from '../src/client/icons/outline.ts';

const outline = (d: string) => iconOutline({ width: 512, height: 512, paths: [d] }).d;

test('an icon becomes a path a slide can keep', () => {
  const made = iconOutline({ width: 640, height: 512, paths: ['M10 10l20 0 0 20z', 'm1.5.5h2v2z'] });
  assert.deepEqual(made, { d: 'M100 100L300 100L300 300ZM15 5L35 5L35 25Z', w: 6400, h: 5120 });
  assert.deepEqual(cleanPath(made), made);
});

test('short curves go on from the one before', () => {
  assert.equal(outline('M0 0c0 10 10 20 20 20s10-5 20-5'), 'M0 0C0 100 100 200 200 200C300 200 300 150 400 150');
  assert.equal(outline('M0 0s10-5 20-5'), 'M0 0C0 0 100 -50 200 -50');
});

test('the flags of an arc can be written together', () => {
  assert.equal(outline('M0 8a8 8 0 1 0 16 0'), outline('M0 8a8 8 0 1016 0'));
  assert.match(outline('M0 8a8 8 0 1016 0'), /160 80$/);
});

test('a path that goes on after closing starts where it closed', () => {
  assert.equal(outline('M10 10l20 0 0 20zl5 5'), 'M100 100L300 100L300 300ZM100 100L150 150');
});

test('sums of decimals don’t leave tiny numbers behind', () => {
  // 0.1 + 0.2 - 0.3 is 5.5e-17.
  assert.equal(outline('M.1 0l.2 0-.3 0 1 1'), 'M1 0L3 0L0 0L10 10');
});
