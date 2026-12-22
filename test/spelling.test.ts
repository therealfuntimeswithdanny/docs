import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RepoDictionary, SHARED_DICTIONARY_COLLECTION } from '../src/client/dictionary.ts';
import { looksForeign, moveLints } from '../src/client/fieldSpelling.ts';
import type { Lint } from '../src/client/spelling.ts';

const lint = (start: number, end: number, kind = 'Spelling') => ({ start, end, kind }) as Lint;
const places = (lints: Lint[]) => lints.map(({ start, end }) => [start, end]);

test('problems stay on their words while the text around them is edited', () => {
  const lints = [lint(0, 3), lint(8, 12)];
  assert.deepEqual(places(moveLints(lints, 'teh and wrod', 'teh and wrod')), [[0, 3], [8, 12]]);
  assert.deepEqual(places(moveLints(lints, 'teh and wrod', 'teh or wrod')), [[0, 3], [7, 11]]);
  assert.deepEqual(places(moveLints(lints, 'teh and wrod', 'teh and word')), [[0, 3]]);
  assert.deepEqual(places(moveLints(lints, 'teh and wrod', '')), []);
});

test('an answer mostly of unknown words is taken for another language', () => {
  assert.equal(looksForeign('tengo muchas ganas de ir', [lint(0, 5), lint(6, 12), lint(13, 18)]), true);
  assert.equal(looksForeign('I cant wait for teh event', [lint(16, 19)]), false);
  // Too little to tell.
  assert.equal(looksForeign('recieve', [lint(0, 7)]), false);
});

test('only answering a form asks to add to the dictionary, and no other repo', async () => {
  const { RESPONDENT_SCOPE } = await import('../src/client/config.ts');
  const repo = RESPONDENT_SCOPE.split(' ').filter((part) => part.startsWith('repo'));
  assert.deepEqual(repo, [`repo:${SHARED_DICTIONARY_COLLECTION}?action=create&action=update`]);
});

test('writing the dictionary keeps what is there, and tries again after another app wrote', async () => {
  let stored = { words: ['Bluesky'], ignored: 'x' };
  let puts = 0;
  const dictionary = new RepoDictionary('did:plc:a', async (method, _nsid, params) => {
    if (method === 'GET') return { value: stored, cid: `c${puts}` };
    puts += 1;
    if (puts === 1) { stored = { words: ['Bluesky', 'Eurosky'], ignored: 'x' }; throw new Error('InvalidSwap'); }
    stored = params.record as typeof stored;
    return {};
  });
  await dictionary.update(async () => ({ words: ['atproto'], ignored: '' }));
  assert.deepEqual(stored.words, ['Bluesky', 'Eurosky', 'atproto']);
  // An empty list doesn't wipe the one that's there.
  assert.equal(stored.ignored, 'x');
});
