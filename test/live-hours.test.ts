import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hoursOf, share } from '../src/client/live/hours.ts';

test('hours are rounded down, so the limit only shows once it is reached', () => {
  assert.deepEqual([0, 1, 359, 360, 4500, 6 * 3600 - 1, 6 * 3600].map(hoursOf), ['0', 'under 0.1', 'under 0.1', '0.1', '1.2', '5.9', '6']);
  assert.deepEqual([share(0, 6), share(3 * 3600, 6), share(9 * 3600, 6), share(0, 0)], [0, 0.5, 1, 1]);
});
