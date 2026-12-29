import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyOfForm, itemsFrom, settingsFrom, settingsNeedingSignIn, takesAnonymous } from '../src/client/forms/model.ts';
import { logSettings } from '../src/client/forms/place.ts';
import { responseTo, scrambled } from '../src/worker/anonymousForm.ts';

const items = itemsFrom([
  { id: 'q', type: 'choice', title: 'Closest planet?', options: ['Venus', 'Mercury'], optionIds: ['v', 'm'] },
  { id: 'why', type: 'paragraph', title: 'Why?' },
]);
const off = { accepting: true, limitOne: false, allowEdit: false, requireSignIn: false };

test('a form asks people to sign in unless its owner said otherwise', () => {
  assert.equal(takesAnonymous(settingsFrom(undefined), items), false);
  assert.equal(takesAnonymous(settingsFrom({ ...off, requireSignIn: undefined }), items), false);
  assert.equal(takesAnonymous(settingsFrom({ ...off, requireSignIn: 'no' }), items), false);
  assert.equal(settingsFrom({ requireSignIn: true }).requireSignIn, undefined, 'only ever stored as off');
  assert.equal(takesAnonymous(settingsFrom(off), items), true);
});

test('what needs an account wins over the setting', () => {
  for (const key of ['limitOne', 'allowEdit', 'hideScores', 'emailCopy'] as const) {
    const settings = settingsFrom({ ...off, [key]: true });
    assert.deepEqual(settingsNeedingSignIn(settings), [key]);
    assert.equal(takesAnonymous(settings, items), false, key);
  }
  assert.equal(takesAnonymous(settingsFrom(off), itemsFrom([{ id: 'f', type: 'file', title: 'CV' }])), false);
});

test('a form that ever took such answers is remembered, and a copy of it starts fresh', () => {
  assert.deepEqual(logSettings({ requireSignIn: false }), { hadAnonymous: true });
  assert.deepEqual(logSettings({ hadAnonymous: true }), { hadAnonymous: true });
  assert.deepEqual(logSettings({ limitOne: true }), {});
  const { settings } = copyOfForm({ title: 'A', items: [], settings: { ...off, hadAnonymous: true } }) as { settings: Record<string, unknown> };
  assert.equal(settings.hadAnonymous, undefined);
  assert.equal(settings.requireSignIn, false);
});

test('scores and endings are worked out from the answers, not taken from the browser', () => {
  const settings = settingsFrom({
    ...off, linkValues: ['source'],
    scores: [{ id: 'total', name: 'Score', parts: [{ question: 'q', points: { m: '1' } }] }],
    endings: [{ id: '@default' }, { id: 'out', unsaved: true }],
    logic: { rules: [{ id: 'r', match: 'all', when: [{ question: 'q', op: 'any', options: ['v'] }], then: 'ending', ending: 'out' }], after: [] },
  });
  const sent = { answers: [{ question: 'q', value: 'Mercury' }], linkValues: [{ name: 'source', value: 'mail' }, { name: 'admin', value: 'yes' }], outcome: { scores: [{ id: 'total', value: '99' }] } };
  const saved = responseTo({ items, settings }, sent) as { outcome: { scores: Array<{ value: string }> }; linkValues: unknown[] };
  assert.equal(saved.outcome.scores[0].value, '1');
  assert.deepEqual(saved.linkValues, [{ name: 'source', value: 'mail' }], 'only what the form asks its link for');
  assert.equal(responseTo({ items, settings }, { answers: [{ question: 'q', value: 'Venus' }] }), undefined, 'an ending that turns people away saves nothing');
  assert.equal(responseTo({ items, settings }, { answers: [{ question: 'q', value: 'Pluto' }] }), undefined, 'not one of the options');
});

test('an address is counted by its network, and can\'t be read back', async () => {
  const of = (address: string) => scrambled(address, 'secret');
  assert.match(await of('203.0.113.7'), /^[0-9a-f]{32}$/);
  assert.notEqual(await of('203.0.113.7'), await of('203.0.113.8'));
  assert.equal(await of('2001:db8:0:1::1'), await of('2001:0DB8:0000:0001:ffff:1:2:3'));
  assert.equal(await of('2001:db8::1'), await of('2001:db8:0:0:5::'));
  assert.notEqual(await of('2001:db8:0:1::1'), await of('2001:db8:0:2::1'));
  assert.notEqual(await of('203.0.113.7'), await scrambled('203.0.113.7', 'another'));
});

test('only the page people answer on may load Turnstile', async () => {
  const { default: app } = await import('../src/worker/index.ts');
  const policy = async (path: string) => (await app.request(path, {}, { ASSETS: { fetch: () => new Response('<p>', { headers: { 'Content-Type': 'text/html' } }) } })).headers.get('Content-Security-Policy') ?? '';
  assert.match(await policy(`/app/forms/did:plc:${'a'.repeat(24)}/3lform`), /script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.doesNotMatch(await policy('/app/forms/3lform'), /challenges/);
  assert.doesNotMatch(await policy('/'), /challenges/);
});
