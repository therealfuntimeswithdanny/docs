import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docFromLeaflet, docTitle, leafletBlocksFromDoc } from '../src/client/editor/leaflet.ts';
import { LINE_HEIGHTS, lineHeightFrom } from '../src/client/editor/leafletFormat.ts';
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
        { block: text('It was a dark night.'), indent: true, lineHeight: 200 },
        { block: text('Rain.'), lineHeight: 150 },
        { block: text('Plain.') },
        { block: text('Bogus.'), lineHeight: 900 },
      ],
    }],
  });
  const [first, second, third, fourth] = [doc.child(1), doc.child(2), doc.child(3), doc.child(4)];
  assert.deepEqual([first.attrs.indent, first.attrs.lineHeight], [true, 200]);
  assert.deepEqual([second.attrs.indent, second.attrs.lineHeight], [false, 150]);
  assert.deepEqual([third.attrs.indent, third.attrs.lineHeight], [false, null]);
  assert.equal(fourth.attrs.lineHeight, null);

  const saved = leafletBlocksFromDoc(doc);
  assert.equal(saved[0].indent, true);
  assert.equal(saved[0].lineHeight, 200);
  assert.equal(saved[1].indent, undefined);
  assert.equal(saved[1].lineHeight, 150);
  assert.equal('lineHeight' in saved[2], false);
});

test('line spacing saved as a multiplier (before it became a percentage) still loads', () => {
  const doc = docFromLeaflet({
    pages: [{
      $type: 'pub.leaflet.pages.linearDocument',
      blocks: [{ block: text('a'), lineHeight: 2 }, { block: text('b'), lineHeight: 1.15 }, { block: text('c'), lineHeight: 1.5 }],
    }],
  });
  assert.deepEqual([doc.child(1), doc.child(2), doc.child(3)].map((node) => node.attrs.lineHeight), [200, 115, 150]);
});

test('pasted line spacing is read from CSS', () => {
  assert.equal(lineHeightFrom('1.15'), 115);
  assert.equal(lineHeightFrom('150%'), 150);
  assert.equal(lineHeightFrom('2'), 200);
  assert.equal(lineHeightFrom('24px'), null);
  assert.equal(lineHeightFrom('normal'), null);
  assert.equal(lineHeightFrom(undefined), null);
});

// AT Protocol records can't hold decimals (@atproto/lex-cbor throws "Non-integer
// numbers are not supported"), so a PDS rejects a record that has one. The
// document body and the undo history (ProseMirror JSON) both go into the record.
const decimals = (value: unknown, path = '$'): string[] => {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? [] : [`${path} = ${value}`];
  if (Array.isArray(value)) return value.flatMap((item, index) => decimals(item, `${path}[${index}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => decimals(item, `${path}.${key}`));
  return [];
};

test('a saved document holds only whole numbers, as AT Protocol requires', () => {
  const { nodes } = schema;
  const doc = nodes.doc.create(null, [
    nodes.title.create(null, schema.text('Spacing')),
    ...LINE_HEIGHTS.map((lineHeight) => nodes.paragraph.create({ lineHeight, indent: true, align: 'justify' }, schema.text(`At ${lineHeight}%`))),
    nodes.image.create({ blob: { $type: 'blob', ref: { $link: 'bafkreiimage' }, mimeType: 'image/png', size: 10 }, width: 640, height: 480 }),
    nodes.ordered_list.create({ start: 3 }, [nodes.list_item.create(null, [nodes.paragraph.create(null, schema.text('three'))])]),
  ]);
  assert.deepEqual(decimals(leafletBlocksFromDoc(doc)), []);
  assert.deepEqual(decimals(doc.toJSON()), []);
});
