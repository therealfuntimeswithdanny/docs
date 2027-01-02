import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_SETTINGS, isEnabled, settingsFrom, FEATURES, stagesFrom, togglable, withFeature,
} from '../src/shared/features.ts';
import { themeCss } from '../scripts/theme-css.mjs';

const stages = stagesFrom({ docSharing: 'beta', sheets: 'alpha', forms: 'beta', cellMerging: 'beta', socialEmbeds: 'beta', templates: 'alpha', formLogic: 'alpha', hiddenScores: 'beta' });

test('stages default to off for missing or unknown values', () => {
  assert.deepEqual(stagesFrom({ docSharing: 'on', sheets: 'nonsense' }), { docSharing: 'on', sheets: 'off', forms: 'off', decks: 'off', cellMerging: 'off', socialEmbeds: 'off', templates: 'off', formLogic: 'off', hiddenScores: 'off', responseCopy: 'off', icons: 'off', groups: 'off', atmosphereGroups: 'off', liveEditing: 'off', ownDevices: 'off', customDomains: 'off', publishing: 'off', images: 'off', privateFiles: 'off' });
  assert.deepEqual(stagesFrom(undefined), { docSharing: 'off', sheets: 'off', forms: 'off', decks: 'off', cellMerging: 'off', socialEmbeds: 'off', templates: 'off', formLogic: 'off', hiddenScores: 'off', responseCopy: 'off', icons: 'off', groups: 'off', atmosphereGroups: 'off', liveEditing: 'off', ownDevices: 'off', customDomains: 'off', publishing: 'off', images: 'off', privateFiles: 'off' });
});

test('alpha and beta features start off and follow the person\'s choice', () => {
  assert.equal(isEnabled('sheets', stages, DEFAULT_SETTINGS), false);
  assert.equal(isEnabled('docSharing', stages, DEFAULT_SETTINGS), false);
  const on = withFeature(withFeature(DEFAULT_SETTINGS, 'sheets', true), 'docSharing', true);
  assert.equal(isEnabled('sheets', stages, on), true);
  assert.equal(isEnabled('docSharing', stages, on), true);
  assert.equal(isEnabled('forms', stages, on), false);
  assert.equal(isEnabled('sheets', stages, withFeature(on, 'sheets', false)), false);
});

test('on ignores the choice; off ignores it too', () => {
  const shipped = stagesFrom({ docSharing: 'on', sheets: 'off', forms: 'beta' });
  assert.equal(isEnabled('docSharing', shipped, DEFAULT_SETTINGS), true);
  assert.equal(isEnabled('sheets', shipped, settingsFrom({ features: ['sheets'] })), false);
});

test('settings records are read leniently', () => {
  assert.deepEqual(settingsFrom({ theme: 'dark', features: ['forms', 'forms', 'nope', 3] }), { theme: 'dark', features: ['forms'], hideCursors: false, hideMyCursor: false, hideTemplates: false, hideSheetTemplates: false, hideFormTemplates: false, hideDeckTemplates: false });
  assert.deepEqual(settingsFrom({ theme: 'sepia' }), DEFAULT_SETTINGS);
  assert.deepEqual(settingsFrom(null), DEFAULT_SETTINGS);
});

test('hiding mouse pointers is remembered through other changes', () => {
  const hidden = settingsFrom({ hideMyCursor: true, hideCursors: 'yes' });
  assert.deepEqual([hidden.hideMyCursor, hidden.hideCursors], [true, false]);
  assert.equal(withFeature(hidden, 'forms', true).hideMyCursor, true);
});

test('closing the Templates row is remembered through other changes', () => {
  const closed = settingsFrom({ theme: 'dark', features: ['templates'], hideTemplates: true });
  assert.equal(closed.hideTemplates, true);
  assert.equal(withFeature(closed, 'forms', true).hideTemplates, true);
  assert.equal(settingsFrom({ hideTemplates: 'yes' }).hideTemplates, false);
  // Each tab's row is remembered by itself.
  const forms = settingsFrom({ hideFormTemplates: true });
  assert.deepEqual([forms.hideTemplates, forms.hideSheetTemplates, forms.hideFormTemplates], [false, false, true]);
});

test('settings lists features by section', () => {
  assert.deepEqual(togglable(stages, 'beta').map((f) => f.id), ['docSharing', 'forms', 'cellMerging', 'socialEmbeds', 'hiddenScores']);
  assert.deepEqual(togglable(stages, 'alpha').map((f) => f.id), ['sheets', 'templates', 'formLogic']);
});

test('dark blocks follow the system unless a theme is forced, without changing specificity', () => {
  const css = `a { color: red; }
@media (prefers-color-scheme: dark) {
  :root { --ink: #fff; }
  body.is-editor, [data-color="a,b"] { --x: 1; }
}
b { color: blue; }`;
  const out = themeCss(css);
  assert.ok(out.includes('@media (prefers-color-scheme: dark) {\n:root:where(:not([data-theme="light"])) { --ink: #fff; }'));
  assert.ok(out.includes(':where(:root:not([data-theme="light"])) body.is-editor, :where(:root:not([data-theme="light"])) [data-color="a,b"] {'));
  assert.ok(out.includes('\n:root:where([data-theme="dark"]) { --ink: #fff; }'));
  assert.ok(out.includes(':where(:root[data-theme="dark"]) body.is-editor, :where(:root[data-theme="dark"]) [data-color="a,b"]'));
  assert.ok(out.startsWith('a { color: red; }') && out.endsWith('b { color: blue; }'));
});

test('one-line dark blocks are rewritten too', () => {
  const out = themeCss('@media (prefers-color-scheme: dark) { .x.is-on { color: green; } }');
  assert.ok(out.includes(':where(:root:not([data-theme="light"])) .x.is-on { color: green; }'));
  assert.ok(out.includes(':where(:root[data-theme="dark"]) .x.is-on'));
});

test('every feature has its card on the Settings page', () => {
  const html = readFileSync(new URL('../public/app/settings.html', import.meta.url), 'utf8');
  for (const { id } of FEATURES) assert.ok(html.includes(`data-feature-card="${id}"`), id);
});
