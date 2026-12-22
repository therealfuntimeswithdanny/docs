// Using a template from a public link: signed out, signed in, with features off,
// and when signing in is cancelled.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const N = 'cc.coffeencode.docs.',
  SH = N + 'sheet',
  T = N + 'sheetTemplate',
  S = N + 'sheetTemplateShare',
  SET = N + 'settings',
  now = '2026-12-20T10:00:00.000Z';
const wb = (t) => ({ tabs: [{ id: 'a', name: 'S', cells: { A1: { v: t } } }] });
const tpl = (title, d, extra = {}) => ({
  createdAt: now,
  updatedAt: `2026-12-${d}T10:00:00.000Z`,
  title,
  description: 'About ' + title,
  workbook: wb(title),
  ...extra,
});
const set = (did, features, more = {}) => db.space.set(key(did, SET, 'self'), { $type: SET, theme: 'light', features, updatedAt: now, ...more });
const K = (i) =>
  '3l' +
  String(i)
    .padStart(11, 'a')
    .replace(/\d/g, (c) => 'bcdefghijk'[c]);
db.repo.set(key(ALICE, S, K(1)), { $type: S, ...tpl('Shared one', 10) });
const url = `${origin}/app/sheet-templates/${ALICE}/${K(1)}`,
  F = 'cc.coffeencode.drive.form';
db.repo.set(key(ALICE, 'cc.coffeencode.drive.formTemplateShare', K(1)), {
  createdAt: now,
  updatedAt: now,
  title: 'Shared form',
  form: { description: '', items: [{ id: 'q1', type: 'short', title: 'Q' }], settings: {} },
});
const furl = `${origin}/app/form-templates/${ALICE}/${K(1)}`;
const as = (did) => (did === ALICE ? 'A' : 'B');

const links = async () => {
  // Visitor to spreadsheet in one press. Bob has a dark theme, no apps on.
  set(BOB, ['docSharing'], { theme: 'dark', hideTemplates: true });
  const v = await open('');
  await v.goto(url);
  await v.waitForSelector('.sheet-grid td');
  ok(await v.locator('[data-template-app-note="alpha"]').isVisible(), 'visitor is told it turns on an alpha app');
  await shot(v, 'h1-visitor');
  await v.click('[data-shared-signin]');
  await v.waitForURL('**/app/login**');
  ok(!/use|start|intent/i.test(new URL(v.url()).search.replace(/redirectUrl/, '')), 'nothing about using it in the address', v.url());
  await v.fill('.signin input', 'bob.test');
  await v.click('.signin button[type=submit]');
  await v.waitForURL((u) => /\/app\/sheets\/[^/]+$/.test(u.pathname));
  await v.waitForSelector('.sheet-grid td');
  const b = db.space.get(key(BOB, SET, 'self'));
  ok(priv(BOB, SH).length === 1 && b.features.includes('sheets') && !b.features.includes('templates'), 'signed in, AT Sheets on, spreadsheet made', b);
  ok(b.theme === 'dark' && b.hideTemplates && b.features.includes('docSharing'), 'other settings kept', b);
  await v.goBack();
  await v.waitForSelector('.sheet-grid td');
  await v.waitForTimeout(500);
  await v.reload();
  await v.waitForSelector('[data-template-use]:not([hidden])');
  await v.waitForTimeout(500);
  ok(priv(BOB, SH).length === 1, 'Back and reload make no second one', priv(BOB, SH).length);
  // Signed in with Forms off: one press. Opening alone makes nothing.
  for (const q of ['', '?use=1']) {
    await v.goto(furl + q);
    await v.waitForSelector('[data-template-needs-app]:not([hidden])');
    await v.waitForTimeout(400);
  }
  ok(!priv(BOB, F).length, 'opening a link makes nothing');
  await shot(v, 'h2-needs-app');
  const before = JSON.stringify(db.space.get(key(BOB, SET, 'self')));
  db.fail.add(`com.atproto.space.getRecord ${SET}`);
  await v.reload();
  await v.waitForSelector('[data-template-needs-app]:not([hidden])');
  await v.click('[data-template-needs-app]');
  await v.waitForSelector('.app-dialog');
  ok(JSON.stringify(db.space.get(key(BOB, SET, 'self'))) === before && !priv(BOB, F).length, 'settings that cannot be read are never overwritten');
  db.fail.clear();
  await v.click('text=Not now');
  await v.click('[data-template-needs-app]');
  await v.waitForURL((u) => /\/app\/forms\/[^/]+$/.test(u.pathname));
  ok(priv(BOB, F).length === 1 && db.space.get(key(BOB, SET, 'self')).features.includes('forms'), 'one press turns on AT Forms and makes the form');
  // Save with Templates off.
  await v.goto(url);
  await v.click('[data-template-turn-on]');
  await v.waitForSelector('[data-template-source-wrap]:not([hidden])');
  ok(priv(BOB, T).length === 1 && db.space.get(key(BOB, SET, 'self')).features.includes('templates'), 'one press turns on Templates and saves it');
  // Sign-in abandoned: the promise to carry on is dropped.
  const w = await open('');
  await w.goto(url);
  await w.click('[data-shared-signin]');
  await w.waitForURL('**/app/login**');
  await w.goto(url);
  await w.waitForSelector('[data-shared-ready]');
  await w.evaluate((d) => localStorage.setItem('as', d), BOB);
  const n = priv(BOB, SH).length;
  await w.goto(url);
  await w.waitForSelector('[data-template-use]:not([hidden])');
  await w.waitForTimeout(500);
  ok(priv(BOB, SH).length === n, 'an abandoned sign-in makes nothing later');
  // A visitor who cancels sees why, keeps their place, and can still finish.
  const x = await open('');
  await x.goto(url);
  await x.evaluate(() => localStorage.setItem('fake-cancel', '?state=s&error=access_denied&error_description=Rejected'));
  const m = priv(BOB, SH).length;
  await x.click('[data-shared-signin]');
  await x.waitForURL('**/app/login**');
  await x.fill('.signin input', 'bob.test');
  await x.click('.signin button[type=submit]');
  await x.waitForSelector('text=Sign-in failed: Rejected');
  ok(
    new URL(x.url()).searchParams.get('redirectUrl') === new URL(url).pathname.replaceAll('%3A', ':') && priv(BOB, SH).length === m,
    'a visitor who cancels keeps their place',
    x.url(),
  );
  await x.evaluate(() => localStorage.removeItem('fake-cancel'));
  await x.fill('.signin input', 'bob.test');
  await x.click('.signin button[type=submit]');
  await x.waitForURL((u) => /\/app\/sheets\/[^/]+$/.test(u.pathname));
  ok(priv(BOB, SH).length === m + 1, 'and trying again makes exactly one');
  await x.evaluate((a) => {
    localStorage.setItem('as', '');
    localStorage.setItem('fake-return', `/app/forms/${a}/3laaaaaaaaaaa`);
  }, ALICE);
  await x.goto(origin + '/app?state=s&error=access_denied&error_description=Rejected');
  await x.waitForSelector('text=Sign-in failed: Rejected');
  ok(
    new URL(x.url()).searchParams.get('authType') === 'forms' && x.url().includes('forms'),
    'a respondent who cancels is asked for the smaller set again',
    x.url(),
  );
  for (const p of [v, w, x]) ok(!p.errors.length, 'no page errors (links)', p.errors);
};
await step('links', links);
await finish();
