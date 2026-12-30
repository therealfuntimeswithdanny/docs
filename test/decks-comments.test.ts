import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiedSlide } from '../src/client/decks/arrange.ts';
import { commentable, isWithheld, itemAt, placeOf } from '../src/client/decks/commentPlaces.ts';
import { deckFrom, itemName, publicDeck, resizedDeck, storedDeck, type Deck, type ShapeItem } from '../src/client/decks/model.ts';
import { fetchSharedDeck } from '../src/shared/deckShare.ts';
import { slideAnchorFrom } from '../src/shared/slideAnchor.ts';
import { sampleDeck } from './deck-sample.ts';

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
// What someone with the link has of it.
const open = (deck: Deck) => deckFrom(storedDeck(publicDeck(deck)));
const shape = (id: string, x: number, y: number, more: Partial<ShapeItem> = {}): ShapeItem => ({ id, type: 'shape', geom: 'rect', x, y, w: 200, h: 100, fill: { type: 'solid', color: 'a1' }, ...more });
const deckOf = (...slides: Array<Partial<Deck['slides'][number]> & { id: string }>) => deckFrom({ ...sampleDeck(), slides: slides.map((slide) => ({ layout: 'blank', items: [], ...slide })) });

test('a comment stays on its slide and object when they move', () => {
  const deck = deckOf({ id: 's1', items: [shape('a', 0, 0), shape('b', 500, 500)] }, { id: 's2', items: [shape('a', 9, 9)] }, { id: 's3' });
  const anchor = { id: 's1', item: 'b' };
  assert.deepEqual([placeOf(deck, anchor)!.index, placeOf(deck, anchor)!.item!.x], [0, 500]);
  const [first, ...rest] = deck.slides;
  const moved: Deck = { ...deck, slides: [...rest, { ...first, items: [{ ...first.items[1], x: 40 }, first.items[0]] }] };
  for (const now of [moved, open(moved), resizedDeck(moved, { w: 1440, h: 1080 })]) {
    const place = placeOf(now, anchor)!;
    assert.deepEqual([place.index, place.slide.id, place.item!.id], [2, 's1', 'b']);
  }
  // A copy of the slide is another slide.
  assert.equal(placeOf({ ...moved, slides: [copiedSlide(first), ...moved.slides] }, anchor)!.index, 3);
});

test('a comment on something deleted is on nothing else', () => {
  const deck = deckOf({ id: 's1', items: [shape('a', 0, 0)] }, { id: 's2', items: [shape('b', 0, 0)] });
  assert.deepEqual([placeOf(deck, { id: 's1', item: 'b' })!.item, placeOf(deck, { id: 's1', item: 'b' })!.gone], [undefined, true]);
  assert.equal(placeOf(deck, { id: 'gone', item: 'a' }), undefined);
});

test('comments about slides that aren’t shared are withheld from the shared page', () => {
  const deck = deckOf({ id: 's1', items: [shape('a', 0, 0)] }, { id: 's2', hidden: true, items: [shape('b', 0, 0, { name: 'Layoffs' })] });
  const there = open(deck);
  assert.equal(isWithheld(there, { id: 's1' }), false);
  assert.equal(isWithheld(there, { id: 's1', item: 'gone' }), false);
  assert.equal(isWithheld(there, { id: 's2' }), true);
  assert.equal(isWithheld(there, { id: 's2', item: 'b' }), true);
  assert.equal(isWithheld(there, undefined), false);
  // A public copy from another app could still have it, marked as skipped.
  assert.equal(isWithheld(deck, { id: 's2' }), true);
  // It's back once the slide is.
  assert.equal(isWithheld(open({ ...deck, slides: deck.slides.map(({ hidden: _hidden, ...slide }) => slide) }), { id: 's2' }), false);
});

test('an anchor holds ids and nothing from the slide', () => {
  assert.deepEqual(slideAnchorFrom({ id: 's1', item: 'a', quote: 'Secret', notes: 'Secret' }), { id: 's1', item: 'a' });
  assert.deepEqual(slideAnchorFrom({ id: 's1', item: '<b>' }), { id: 's1' });
  for (const bad of [undefined, null, 's1', 7, [], {}, { id: 7 }, { id: '' }, { id: 'a b' }, { id: 'x'.repeat(41) }, { item: 'a' }]) assert.equal(slideAnchorFrom(bad), undefined, JSON.stringify(bad));
});

test('the thing under a press is the topmost one, turned as it is', () => {
  const items = [shape('back', 0, 0, { w: 1000, h: 1000 }), shape('front', 100, 100), shape('turned', 600, 600, { w: 300, h: 40, rot: 90 }),
    { id: 'line', type: 'line' as const, kind: 'straight' as const, x: 100, y: 1100, w: 800, h: 400, line: { color: 'text', w: 4 } }];
  const at = (x: number, y: number) => itemAt(items, x, y, 10)?.id;
  assert.deepEqual([at(150, 150), at(50, 50), at(750, 500), at(620, 620), at(1500, 20)], ['front', 'back', 'turned', 'back', undefined]);
  // A line is only where it's drawn, not in all of the box around it.
  assert.deepEqual([at(500, 1300), at(850, 1120)], ['line', undefined]);
});

test('empty placeholders can’t be commented on, and objects have names', () => {
  const deck = sampleDeck();
  for (const slide of deck.slides) for (const item of commentable(deck, slide)) assert.ok(itemName(item), item.type);
  const slide = { id: 's', layout: deck.slides[0].layout, items: deck.slides[0].items.map((item) => ({ ...item, text: { paras: [{ runs: [] }] } }) as ShapeItem) };
  assert.equal(commentable(deck, slide).length, 0);
});

test('the shared page reads whether comments are allowed, and which were removed', async () => {
  const read = async (more: object) => {
    const fetcher = (async (url: string) => Response.json(String(url).includes('getRecord')
      ? { cid: 'c', value: { title: 'Plan', deck: plain(sampleDeck()), ...more } }
      : { id: 'did:plc:a', service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] })) as unknown as typeof fetch;
    const shared = await fetchSharedDeck('did:plc:a', '3l', fetcher);
    return [shared!.allowComments, shared!.hiddenComments];
  };
  assert.deepEqual(await read({}), [false, []]);
  assert.deepEqual(await read({ allowComments: 'yes', hiddenComments: 'x' }), [false, []]);
  assert.deepEqual(await read({ allowComments: true, hiddenComments: ['at://did:plc:b/c/1', 7] }), [true, ['at://did:plc:b/c/1']]);
});
