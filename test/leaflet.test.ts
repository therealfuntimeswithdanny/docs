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

test('an uploaded video round-trips as a cc.coffeencode.docs.video block', () => {
  const blob = { $type: 'blob', ref: { $link: 'bafkreivideo' }, mimeType: 'video/mp4', size: 1234 };
  const doc = docFromLeaflet({ title: 'Clip', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ block: { $type: 'cc.coffeencode.docs.video', video: blob, alt: 'A wave', aspectRatio: { width: 16, height: 9 } } }] }] });
  const video = doc.child(1);
  assert.equal(video.type.name, 'video');
  assert.deepEqual(video.attrs.blob, blob);
  const [wrapper] = leafletBlocksFromDoc(doc);
  assert.deepEqual(wrapper.block, { $type: 'cc.coffeencode.docs.video', video: blob, aspectRatio: { width: 16, height: 9 }, alt: 'A wave' });
});

test('a video embedded by URL still round-trips as an iframe block', () => {
  const doc = docFromLeaflet({ title: 'Old', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ block: { $type: 'pub.leaflet.blocks.iframe', url: 'https://cdn.example/video/abc.mp4', title: 'Embedded video' } }] }] });
  assert.equal(doc.child(1).type.name, 'video');
  assert.equal(leafletBlocksFromDoc(doc)[0].block.$type, 'pub.leaflet.blocks.iframe');
});

test('paragraph indent and line spacing survive a save and reload', () => {
  const doc = docFromLeaflet({
    pages: [{
      $type: 'pub.leaflet.pages.linearDocument',
      blocks: [
        { block: text('It was a dark night.'), indent: true, lineHeight: 2 },
        { block: text('Rain.'), lineHeight: 1.5 },
        { block: text('Plain.') },
        { block: text('Bogus.'), lineHeight: 9 },
      ],
    }],
  });
  const [first, second, third, fourth] = [doc.child(1), doc.child(2), doc.child(3), doc.child(4)];
  assert.deepEqual([first.attrs.indent, first.attrs.lineHeight], [true, 2]);
  assert.deepEqual([second.attrs.indent, second.attrs.lineHeight], [false, 1.5]);
  assert.deepEqual([third.attrs.indent, third.attrs.lineHeight], [false, null]);
  assert.equal(fourth.attrs.lineHeight, null);

  const saved = leafletBlocksFromDoc(doc);
  assert.equal(saved[0].indent, true);
  assert.equal(saved[0].lineHeight, 2);
  assert.equal(saved[1].indent, undefined);
  assert.equal(saved[1].lineHeight, 1.5);
  assert.equal('lineHeight' in saved[2], false);
});
