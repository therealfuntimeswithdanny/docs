import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockToHtml, documentToHtml } from '../src/client/editor/preview.ts';
import { picture, sampleDocument } from './document-sample.ts';
import { brokeOut, poisoned } from './hostile.ts';

test('nothing in a document someone else wrote gets out of where it belongs', () => {
  let tried = 0;
  for (const { at, record } of poisoned(sampleDocument)) {
    let html: string;
    // One that can't be read at all shows an error instead.
    try { html = documentToHtml(record as Record<string, unknown>); } catch { continue; }
    assert.equal(brokeOut(html), false, `through ${at}`);
    tried += 1;
  }
  assert.ok(tried > 200, String(tried));
});

test('a picture keeps its shape only if it’s written in whole numbers', () => {
  const html = (aspectRatio: unknown) => blockToHtml({ $type: 'pub.leaflet.blocks.image', image: picture, aspectRatio });
  assert.match(html({ width: 4, height: 3 }), /style="aspect-ratio:4\/3"/);
  for (const bad of [{ width: '4', height: 3 }, { width: 4, height: 0 }, { width: -4, height: 3 }, { width: 4.5, height: 3 }, { width: 4 }, 'wide', null, undefined]) {
    assert.doesNotMatch(html(bad), /style/, JSON.stringify(bad));
  }
});
