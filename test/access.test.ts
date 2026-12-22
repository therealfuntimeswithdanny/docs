import assert from 'node:assert/strict';
import { test } from 'node:test';
import config from '../app.config.json' with { type: 'json' };
import { templateAccessOutdated } from '../src/shared/access.ts';
import { oauthScope } from '../src/shared/metadata.ts';
import { TEMPLATE_KIND_IDS, TEMPLATE_KINDS } from '../src/shared/templates.ts';

const now = oauthScope(config.scope);
const without = (id: string) => now.split(' ').filter((part) => !part.includes(id)).join(' ');

test('what the app asks for today is never outdated', () => {
  for (const kind of TEMPLATE_KIND_IDS) assert.equal(templateAccessOutdated(now, kind), false, kind);
});

test('a sign-in from before a kind of template is outdated for that kind only', () => {
  for (const kind of TEMPLATE_KIND_IDS) {
    const before = without(TEMPLATE_KINDS[kind].shareCollection);
    for (const other of TEMPLATE_KIND_IDS) assert.equal(templateAccessOutdated(before, other), other === kind, `${kind}, ${other}`);
  }
});

test('grants written another way are read the same', () => {
  const share = 'cc.coffeencode.docs.share', sheet = 'cc.coffeencode.docs.sheetTemplateShare';
  assert.equal(templateAccessOutdated(`atproto repo?collection=${share}&collection=${sheet}&action=create`, 'sheet'), false);
  assert.equal(templateAccessOutdated(`atproto repo?collection=${share}&action=create`, 'sheet'), true);
  assert.equal(templateAccessOutdated(`atproto repo:${share}?action=create repo:${sheet}?action=create`, 'sheet'), false);
  assert.equal(templateAccessOutdated('atproto repo:*', 'sheet'), false);
  assert.equal(templateAccessOutdated('atproto repo?collection=*&action=create', 'sheet'), false);
});

test('it never guesses', () => {
  for (const unclear of [undefined, '', 'x', 'atproto transition:generic', 'atproto include:cc.coffeencode.docs.authFull', 'atproto repo:cc.coffeencode.dictionary', '%']) {
    assert.equal(templateAccessOutdated(unclear, 'form'), false, String(unclear));
  }
});
