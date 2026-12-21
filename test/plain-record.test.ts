import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lexParse } from '@atproto/lex';
import { plainRecord } from '../src/client/plainRecord.ts';

test('records read from the space keep image references as plain $link JSON', () => {
  const record = {
    title: 'Trip',
    document: { pages: [{ blocks: [{ block: {
      $type: 'pub.leaflet.blocks.image',
      image: { $type: 'blob', ref: { $link: 'bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy' }, mimeType: 'image/png', size: 10 },
    } }] }] },
  };
  const parsed = lexParse(JSON.stringify(record)) as object;
  assert.notEqual(JSON.stringify(parsed), JSON.stringify(record)); // what the space client hands back
  assert.deepEqual(plainRecord(parsed), record);
  assert.equal(JSON.stringify(plainRecord(parsed)), JSON.stringify(record));
});
