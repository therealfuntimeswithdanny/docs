import assert from 'node:assert/strict';
import { test } from 'node:test';
import groupSpace from '../lexicons/cc/coffeencode/drive/groupSpace.json' with { type: 'json' };
import docsSpace from '../lexicons/cc/coffeencode/docs/space.json' with { type: 'json' };
import { contentsOf, treeOf, type LiveContents } from '../src/client/forms/changes.ts';
import { copyOfForm, itemsFrom, settingsFrom } from '../src/client/forms/model.ts';
import { forEveryone } from '../src/client/forms/place.ts';
import { openedOrClosed, whatChanges } from '../src/client/forms/updates.ts';
import { restoredForm, versionOf } from '../src/client/forms/versions.ts';

// Version history for forms: what a version holds, and what restoring one may
// change.

const form = (patch: Partial<LiveContents> = {}, settings: Record<string, unknown> = {}): LiveContents => ({
  title: 'Sign-up', description: 'Saturday',
  items: itemsFrom([{ id: 'name', type: 'short', title: 'Your name' }, { id: 'beach', type: 'choice', title: 'Which beach?', options: ['North', 'South'], optionIds: ['n', 's'] }]),
  settings: settingsFrom({ accepting: true, confirmation: 'Ta', ...settings }), ...patch,
});

test('a version is what someone wrote, and nothing about who answered', () => {
  const everything = {
    ...form({ brandKit: '3lkit', published: true, held: true }, { hideScores: true, hadLog: true, closedAt: '2026-12-01T10:00:00.000Z', closesAt: '2026-12-02T10:00:00.000Z' }),
    hiddenResponses: ['did:plc:someone/self'], reviewers: ['did:plc:bob'], sheet: { rkey: '3lsheet', rows: ['did:plc:someone self'] }, answers: ['x'], group: {}, owner: 'did:plc:alice', folder: 'f', tags: ['t'],
  };
  const version = versionOf(everything);
  assert.deepEqual(Object.keys(version).sort(), ['brandKit', 'description', 'items', 'settings', 'title']);
  assert.ok(!/someone|bob|3lsheet/.test(JSON.stringify(version)));
  const settings = version.settings as Record<string, unknown>;
  for (const key of ['accepting', 'closesAt', 'closedAt', 'hadLog', 'hadAnonymous']) assert.ok(!(key in settings), key);
  assert.equal(settings.confirmation, 'Ta');
});

test('a version is a copy, whatever is typed after it', () => {
  const now = form();
  const version = versionOf(now);
  now.items[1].options![0] = 'Changed';
  assert.ok(!JSON.stringify(version).includes('Changed'));
});

test('opening and closing a form is no new version', () => {
  assert.deepEqual(versionOf(form({}, { accepting: false, closedAt: '2026-12-01T10:00:00.000Z' })), versionOf(form()));
});

test('restoring brings back the questions, with the ids answers go by', () => {
  const was = form();
  const next = restoredForm(versionOf(was), form({ title: 'Later', items: itemsFrom([{ id: 'other', type: 'short', title: 'Other' }]) }));
  assert.equal(next.title, 'Sign-up');
  assert.deepEqual(next.items.map(({ id }) => id), ['name', 'beach']);
  assert.deepEqual(whatChanges(was, next), []);
  assert.throws(() => restoredForm({}, form()), /nothing in that version/);
});

test('restoring never opens, closes or sends a form', () => {
  const version = versionOf(form());
  const closed = restoredForm(version, form({ published: true, held: true }, { accepting: false, closedAt: '2026-12-01T10:00:00.000Z', closesAt: '2026-12-02T10:00:00.000Z' }));
  assert.deepEqual([closed.settings.accepting, closed.settings.closedAt, closed.settings.closesAt], [false, '2026-12-01T10:00:00.000Z', '2026-12-02T10:00:00.000Z']);
  assert.deepEqual([closed.published, closed.held], [true, true]);
  const draft = restoredForm({ ...version, published: true, held: true, settings: { accepting: false, closesAt: '2020-01-01T00:00:00.000Z' } }, form());
  assert.deepEqual([draft.published, draft.held, draft.settings.accepting, draft.settings.closesAt], [undefined, undefined, true, undefined]);
});

test('what the server keeps for a form is still deleted with it', () => {
  const guests = versionOf(form({}, { requireSignIn: false, limitOne: false, allowEdit: false }));
  assert.equal(restoredForm(guests, form()).settings.hadAnonymous, true);
  assert.equal(restoredForm(versionOf(form()), form({}, { requireSignIn: false, limitOne: false, allowEdit: false })).settings.hadAnonymous, true);
  assert.equal(restoredForm(versionOf(form({}, { hideScores: true })), form()).settings.hadLog, true);
  assert.equal(restoredForm(versionOf(form()), form({}, { hadLog: true })).settings.hadLog, true);
});

test('a form held back says so on your other devices, and nowhere else', () => {
  assert.equal(contentsOf(treeOf(form({ published: true, held: true }))).held, true);
  assert.equal(contentsOf(treeOf(form({ published: true }))).held, undefined);
  assert.ok(!('held' in forEveryone({ held: true, items: [] })));
  assert.ok(!('held' in copyOfForm({ held: true, items: [] }, '2026-12-03T10:00:00.000Z', 'Copy')));
});

test('closing a form held back leaves its questions as people have them', () => {
  const live = { title: 'Live', items: [{ id: 'a' }], settings: { accepting: true, confirmation: 'Ta' } };
  const closed = openedOrClosed(live, false, Date.now());
  assert.deepEqual([closed.title, closed.items], [live.title, live.items]);
  const settings = settingsFrom(closed.settings);
  assert.ok(!settings.accepting && settings.closedAt && settings.confirmation === 'Ta');
  assert.equal(settingsFrom(openedOrClosed(closed, true, Date.now()).settings).closedAt, undefined);
});

test('both kinds of space may hold them', () => {
  for (const space of [docsSpace, groupSpace]) assert.ok(space.defs.main.collections.includes('cc.coffeencode.drive.formVersion'));
});
