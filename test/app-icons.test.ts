import assert from 'node:assert/strict';
import { test } from 'node:test';
import config from '../app.config.json' with { type: 'json' };
import { contentsOf, merge, treeOf } from '../src/client/forms/changes.ts';
import { itemsFrom, settingsFrom, storedItems } from '../src/client/forms/model.ts';
import { cellIcon, cleanStyle, withoutIcon } from '../src/client/sheets/model.ts';

test('icons, social embeds and merged cells are on for everyone', () => {
  assert.deepEqual([config.features.icons, config.features.socialEmbeds, config.features.cellMerging], ['on', 'on', 'on']);
});

test('a cell keeps an icon and its color, and nothing that isn’t one', () => {
  assert.deepEqual(cleanStyle({ icon: 'solid/mug-saucer', iconColor: '#FF0000' }), { icon: 'solid/mug-saucer', iconColor: '#ff0000' });
  // Someone else's change to a cell comes a part at a time.
  assert.deepEqual(cleanStyle({ iconColor: '#ff0000' }), { iconColor: '#ff0000' });
  for (const icon of ['mug-saucer', 'pro/star', 'solid/"><script>', 'solid/', 7, null]) assert.equal(cleanStyle({ b: true, icon })?.icon, undefined);
  assert.equal(cellIcon({ icon: 'brands/github' })?.name, 'github');
  assert.equal(cellIcon({ iconColor: '#ff0000' }), undefined);
  assert.deepEqual(withoutIcon({ b: true, icon: 'solid/star', iconColor: '#ff0000' }), { b: true });
});

const star = { name: 'star', style: 'solid' as const };
test('a form keeps the icons beside its titles', () => {
  const raw = [{ id: 'a', type: 'short', title: 'Name', icon: { ...star, color: '#FF0000', size: 3 } }, { id: 'b', type: 'image', title: '', icon: star }, { id: 'c', type: 'short', title: '', icon: { name: '"', style: 'solid' } }];
  const items = itemsFrom(raw);
  assert.deepEqual(items[0].icon, { ...star, color: '#ff0000' });
  assert.deepEqual(items.slice(1).map((item) => item.icon), [undefined, undefined]);
  assert.deepEqual(itemsFrom(storedItems(items))[0].icon, items[0].icon);
  assert.deepEqual(settingsFrom({ icon: star }).icon, star);
  assert.equal(settingsFrom({ icon: 'star' }).icon, undefined);
});

test('people editing a form together get each other’s icons', () => {
  const form = (icon: unknown, title: string, own?: unknown) => contentsOf(treeOf({ title: 'Trip', description: '', published: false, items: itemsFrom([{ id: 'a', type: 'short', title, icon }]), settings: settingsFrom({ icon: own }) }));
  const both = contentsOf(merge(treeOf(form(undefined, 'Name')), treeOf(form(star, 'Name', star)), treeOf(form(undefined, 'Full name'))));
  assert.deepEqual([both.items[0].title, both.items[0].icon, both.settings.icon], ['Full name', star, star]);
});
