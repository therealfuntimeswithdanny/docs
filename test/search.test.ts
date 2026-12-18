import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyOfRecord } from '../src/client/copy.ts';
import { documentText, highlightHtml, parseQuery, searchDocument } from '../src/client/search.ts';

const text = (plaintext: string) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext } });
const doc = (blocks: unknown[]) => ({ $type: 'pub.leaflet.document', title: 'Trip', pages: [{ blocks }] });

test('a document\'s text includes headings, list items, nested ones, and table cells', () => {
  const body = documentText(doc([
    { block: { $type: 'pub.leaflet.blocks.header', level: 2, plaintext: 'Packing' } },
    { block: { $type: 'pub.leaflet.blocks.unorderedList', children: [
      { content: { plaintext: 'Boots' }, children: [{ content: { plaintext: 'Spare laces' } }] },
    ] } },
    { block: { $type: 'pub.leaflet.blocks.table', rows: [{ cells: [{ plaintext: 'Friday' }, { plaintext: '06:42' }] }] } },
    { block: { $type: 'pub.leaflet.blocks.image' } },
    text('The end.'),
  ]));
  assert.equal(body, 'Packing\nBoots\nSpare laces\nFriday\n06:42\nThe end.');
  assert.equal(documentText(undefined), '');
  assert.equal(documentText({ pages: 'nope' }), '');
});

test('every word must be in the title or the text, in any case', () => {
  const body = 'We walked the headland path at low tide and found rock pools.';
  assert.ok(searchDocument('Field notes', body, parseQuery('ROCK pools')));
  assert.ok(searchDocument('Field notes', body, parseQuery('field tide')));
  assert.equal(searchDocument('Field notes', body, parseQuery('rock seals')), undefined);
  assert.deepEqual(searchDocument('Field notes', body, parseQuery('   ')), { snippet: '' });
});

test('a match in the text comes with a snippet around it; a title-only match has none', () => {
  const body = `${'Lorem ipsum dolor sit amet. '.repeat(10)}The seals were at the point.${' Consectetur adipiscing elit.'.repeat(10)}`;
  const hit = searchDocument('Notes', body, parseQuery('seals'));
  assert.ok(hit?.snippet.includes('The seals were at the point.'));
  assert.ok(hit!.snippet.startsWith('…') && hit!.snippet.endsWith('…'));
  assert.ok(hit!.snippet.length < 170);
  assert.deepEqual(searchDocument('Seals', 'Nothing here.', parseQuery('seals')), { snippet: '' });
  assert.deepEqual(searchDocument('x', 'seals at the start', parseQuery('seals')), { snippet: 'seals at the start' });
});

test('highlighting marks the search words and escapes the rest', () => {
  assert.equal(highlightHtml('Tide <b>log</b>: low tide', parseQuery('tide')), '<mark>Tide</mark> &lt;b&gt;log&lt;/b&gt;: low <mark>tide</mark>');
  assert.equal(highlightHtml('a.b (c)', parseQuery('.b (c')), 'a<mark>.b</mark> <mark>(c</mark>)');
  assert.equal(highlightHtml('plain & simple', parseQuery('')), 'plain &amp; simple');
});

test('a copy keeps the text, folder and tags, but not the undo history or dates', () => {
  const original = {
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z',
    title: 'Trip', document: doc([text('Boots')]), folder: 'travel', tags: ['t1'], editorHistory: { done: [] },
  };
  const copy = copyOfRecord(original, '2026-12-17T00:00:00.000Z');
  assert.equal(copy.title, 'Copy of Trip');
  assert.equal((copy.document as { title: string }).title, 'Copy of Trip');
  assert.deepEqual((copy.document as { pages: unknown }).pages, original.document.pages);
  assert.equal(copy.folder, 'travel');
  assert.deepEqual(copy.tags, ['t1']);
  assert.equal('editorHistory' in copy, false);
  assert.equal(copy.createdAt, '2026-12-17T00:00:00.000Z');
  assert.equal(copy.updatedAt, '2026-12-17T00:00:00.000Z');
  assert.equal(original.title, 'Trip');
  assert.equal(copyOfRecord({ title: 'Untitled' }, 'now').title, 'Copy of Untitled document');
});
