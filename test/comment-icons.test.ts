import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iconFacets, namedIn, placedIcons } from '../src/shared/commentIcons.ts';
import { groupFrom, groupRefFrom } from '../src/shared/groups.ts';
import { remember } from '../src/client/groups/refs.ts';
import type { DocsStore } from '../src/client/store.ts';

const star = { name: 'star', style: 'solid' as const };
const feature = { $type: 'cc.coffeencode.docs.icon', ...star };

test('an icon in a comment is a facet on its own name, in bytes', () => {
  const text = 'é 🎉 :star: ok :star:';
  const icons = namedIn(text).map(({ start, end }) => ({ start, end, icon: star }));
  const facets = iconFacets(text, icons);
  assert.deepEqual(facets, [{ index: { byteStart: 8, byteEnd: 14 }, features: [feature] }, { index: { byteStart: 18, byteEnd: 24 }, features: [feature] }]);
  assert.deepEqual(placedIcons(text, facets), icons);
});

test('icons are still in their place once the text is trimmed and cut', () => {
  const text = '\uFEFF  é :star: and :star:';
  const facets = iconFacets(text, namedIn(text).map(({ start, end }) => ({ start, end, icon: star })));
  const shown = text.trim().slice(0, 12);
  assert.deepEqual(placedIcons(text, facets, shown).map(({ start, end }) => shown.slice(start, end)), [':star:']);
});

test('someone else’s facets can’t hide words, overlap or break anything', () => {
  const at = (byteStart: unknown, byteEnd: unknown, features: unknown = [feature]) => ({ index: { byteStart, byteEnd }, features });
  const text = 'rude :star: x';
  assert.deepEqual(placedIcons(text, [at(0, 11), at(0, 4), at(-1, 11), at(5, 99), at(5.5, 11), at('5', 11), at(5, 11, 'no'), at(5, 11, [null]), at(5, 11, [{ ...feature, name: 'x" onload="' }]), null, {}]), []);
  assert.equal(placedIcons(text, [at(5, 11), at(5, 11)]).length, 1);
  assert.deepEqual(placedIcons(text, 'nope'), []);
});

test('only a name on its own is an icon', () => {
  const names = (text: string) => namedIn(text).map(({ name }) => name);
  assert.deepEqual(names(':star::heart: (:mug-saucer:)'), ['star', 'heart', 'mug-saucer']);
  assert.deepEqual(names('10:30:45 a:b:c :Star: :a--b: :: : x:'), []);
});

test('a group’s icon is read with care, and kept in each member’s list', async () => {
  assert.deepEqual(groupFrom({ name: 'Crew', icon: { ...star, color: '#FF0000', size: 300 } }).icon, { ...star, color: '#ff0000' });
  assert.equal('icon' in groupFrom({ name: 'Crew', icon: { name: '<b>', style: 'solid' } }), false);
  const kept = new Map<string, Record<string, unknown>>();
  const store = {
    did: 'did:plc:me', listGroupRefs: async () => [...kept].map(([rkey, value]) => ({ rkey, value })),
    putGroupRef: async (rkey: string, value: Record<string, unknown>) => { kept.set(rkey, value); },
  } as unknown as DocsStore;
  const place = { owner: 'did:plc:owner', key: 'one', name: 'Crew' };
  await remember(store, place);
  await remember(store, { ...place, icon: star });
  assert.deepEqual(groupRefFrom({ rkey: 'one', value: kept.get('one')! }).icon, star);
  await remember(store, place);
  assert.equal('icon' in kept.get('one')!, false);
  assert.equal(kept.size, 1);
});
