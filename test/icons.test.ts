import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docFromLeaflet, leafletBlocksFromDoc } from '../src/client/editor/leaflet.ts';
import { documentToMarkdown, richTextSegments } from '../src/client/editor/export.ts';
import { iconFrom, ICON_FEATURE } from '../src/shared/icons.ts';
import { shareDescription } from '../src/shared/share.ts';

const facet = (byteStart: number, byteEnd: number, extra: Record<string, unknown> = {}) => ({
  index: { byteStart, byteEnd }, features: [{ $type: ICON_FEATURE, name: 'mug-saucer', style: 'solid', ...extra }],
});
const documentWith = (plaintext: string, facets: unknown[]) => ({
  title: 'T', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ block: { $type: 'pub.leaflet.blocks.text', plaintext, facets } }] }],
});
// "é " is 3 bytes and ":mug-saucer:" 12, twice over, side by side.
const text = 'é :mug-saucer::mug-saucer: fin';
const facets = [facet(3, 15, { color: '#ff0000', size: 200, rotate: 90, flip: 'both' }), facet(15, 27)];

test('icons survive a save and reload, between other text', () => {
  const doc = docFromLeaflet(documentWith(text, facets));
  const paragraph = doc.child(1);
  assert.deepEqual([...Array(paragraph.childCount).keys()].map((i) => paragraph.child(i).type.name), ['text', 'icon', 'icon', 'text']);
  const [saved] = leafletBlocksFromDoc(doc);
  assert.equal(saved.block.plaintext, text);
  assert.deepEqual(saved.block.facets, facets);
});

test('unknown values are dropped or reset, never passed on', () => {
  assert.equal(iconFrom({ name: 'x" onload="', style: 'solid' }), undefined);
  assert.equal(iconFrom({ name: 'star', style: 'duotone' }), undefined);
  assert.deepEqual(iconFrom({ name: 'star', style: 'regular', color: 'red;background:url(x)', size: 999, rotate: 45, flip: 'no' }),
    { name: 'star', style: 'regular', color: '', size: 100, rotate: 0, flip: '' });
  // A facet that can't be drawn leaves its text.
  const doc = docFromLeaflet(documentWith(':bad:', [facet(0, 5, { style: 'nope' })]));
  assert.equal(doc.child(1).textContent, ':bad:');
});

test('downloads see one run per icon, and link previews leave icons out', () => {
  assert.equal(richTextSegments(text, facets).filter((segment) => segment.icon).length, 2);
  assert.match(documentToMarkdown(documentWith(text, facets)), /é :mug-saucer::mug-saucer: fin/);
  assert.equal(shareDescription(documentWith(text, facets)), 'é  fin'.replace(/\s+/g, ' '));
});
