import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageFrom, imageType, insideOne, newImageKey, openPart, partSize, type Picked, sealPart, sortPicked } from '../src/client/images/files.ts';

const file = (name: string, type = '') => new File(['x'], name, { type });
const at = (path: string, type = ''): Picked => { const parts = path.split('/'); return { file: file(parts.pop()!, type), path: parts }; };

test('a part opens with its own key and place, and nothing else', async () => {
  const key = newImageKey(), bytes = new TextEncoder().encode('a graph of my results');
  const sealed = await sealPart(key, 'image', 0, 2, bytes);
  assert.equal(sealed.length, bytes.length + 28);
  assert.ok(!Buffer.from(sealed).includes('graph'));
  assert.deepEqual(new Uint8Array(await openPart(key, 'image', 0, 2, sealed)), bytes);
  await assert.rejects(openPart(newImageKey(), 'image', 0, 2, sealed));
  await assert.rejects(openPart(key, 'image', 1, 2, sealed));
  await assert.rejects(openPart(key, 'image', 0, 1, sealed));
  await assert.rejects(openPart(key, 'thumb', 0, 2, sealed));
  // The same image twice gives different bytes, so nobody can tell they match.
  assert.notDeepEqual(await sealPart(key, 'image', 0, 2, bytes), sealed);
});

test('a sealed part fits the host\'s limit', async () => {
  const limit = 1000;
  assert.equal((await sealPart(newImageKey(), 'image', 0, 1, new Uint8Array(partSize(limit)))).length, limit);
  assert.ok(partSize(1e12) < 17 * 1024 * 1024);
});

test('images are told from other files', () => {
  assert.equal(imageType(file('a.png', 'image/png')), 'image/png');
  assert.equal(imageType(file('IMG_1.HEIC')), 'image/heic');
  assert.equal(imageType(file('notes.pdf', 'application/pdf')), undefined);
  assert.equal(imageType(file('png')), 'image/png');
  const { images, others } = sortPicked([at('Fair/a.png', 'image/png'), at('Fair/data.csv', 'text/csv'), at('Fair/.DS_Store'), at('Fair/.git/b.png', 'image/png')]);
  assert.deepEqual([images.length, others], [1, 1]);
});

test('one folder keeps its name, and the folders in it', () => {
  const one = insideOne([at('Fair/a.png'), at('Fair/Trial 1/b.png')])!;
  assert.equal(one.name, 'Fair');
  assert.deepEqual(one.picked.map(({ path }) => path), [[], ['Trial 1']]);
  assert.equal(insideOne([at('Fair/a.png'), at('Other/b.png')]), undefined);
  assert.equal(insideOne([at('a.png')]), undefined);
});

test('a record is read warily', () => {
  const blob = { $type: 'blob', ref: { $link: 'bafy' } };
  assert.equal(imageFrom({ name: 'a.png', key: 'k', parts: [] }), undefined);
  assert.equal(imageFrom({ name: 'a.png', parts: [blob] }), undefined);
  const odd = imageFrom({ name: ' ', mimeType: 'text/html', key: 'k', parts: [blob], thumb: 'x' })!;
  assert.deepEqual([odd.name, odd.mimeType, odd.thumb], ['Untitled image', 'application/octet-stream', undefined]);
});
