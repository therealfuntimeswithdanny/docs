import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docFromLeaflet, docTitle, leafletBlocksFromDoc } from '../src/client/editor/leaflet.ts';
import { schema } from '../src/client/editor/schema.ts';

const text = (plaintext: string, facets?: unknown[]) => ({ $type: 'pub.leaflet.blocks.text', plaintext, ...(facets ? { facets } : {}) });
const sample = {
  $type: 'pub.leaflet.document',
  title: 'Trip notes',
  pages: [{
    $type: 'pub.leaflet.pages.linearDocument',
    blocks: [
      { block: { $type: 'pub.leaflet.blocks.header', level: 2, plaintext: 'Packing' } },
      { block: text('Bring boots', [{ index: { byteStart: 6, byteEnd: 11 }, features: [{ $type: 'pub.leaflet.richtext.facet#bold' }] }]) },
      { block: { $type: 'pub.leaflet.blocks.horizontalRule' } },
    ],
  }],
};

test('a document opens with its title first and no description', () => {
  const doc = docFromLeaflet(sample);
  assert.equal(doc.child(0).type, schema.nodes.title);
  assert.equal(docTitle(doc), 'Trip notes');
  assert.equal(doc.child(1).type, schema.nodes.heading);
  assert.equal(schema.nodes.description, undefined);
});

test('an empty document is a title and one empty paragraph', () => {
  const doc = docFromLeaflet({});
  assert.equal(doc.childCount, 2);
  assert.equal(doc.child(0).type, schema.nodes.title);
  assert.equal(doc.child(1).type, schema.nodes.paragraph);
});

test('blocks survive a round trip through the editor', () => {
  const blocks = leafletBlocksFromDoc(docFromLeaflet(sample));
  const types = blocks.map((wrapper) => wrapper.block.$type);
  assert.deepEqual(types, ['pub.leaflet.blocks.header', 'pub.leaflet.blocks.text', 'pub.leaflet.blocks.horizontalRule']);
  const body = blocks[1].block as { plaintext: string; facets: Array<{ index: unknown; features: Array<{ $type: string }> }> };
  assert.equal(body.plaintext, 'Bring boots');
  assert.deepEqual(body.facets[0].index, { byteStart: 6, byteEnd: 11 });
  assert.equal(body.facets[0].features[0].$type, 'pub.leaflet.richtext.facet#bold');
});
