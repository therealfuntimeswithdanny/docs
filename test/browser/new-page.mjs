// The New page at /new: signing in first, which choices show, and that the
// number keys and the buttons open a new, empty file of that kind.
import { ALICE, db, finish, key, ok, open, origin, shot } from './harness.mjs';
const SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-26T10:00:00.000Z';
const setFeatures = (features) => db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features, updatedAt: now });

// Signed out: /new asks to sign in, then comes back to /new.
const signedOut = await open('');
await signedOut.goto(origin + '/new');
await signedOut.waitForURL('**/app/login**');
const back = new URL(signedOut.url()).searchParams.get('redirectUrl');
ok(back === '/new', 'signed out, /new asks to sign in and remembers it', signedOut.url());
await signedOut.fill('.signin input', 'alice.test');
await signedOut.click('.signin button[type=submit]');
await signedOut.waitForURL((u) => u.pathname === '/new', { timeout: 15000 }).catch(() => {});
ok(new URL(signedOut.url()).pathname === '/new', 'after signing in, it goes back to /new', signedOut.url());

// Signed in with Forms and Spreadsheets still off: only Document shows.
setFeatures([]);
const p = await open(ALICE);
const errors = p.errors;
await p.goto(origin + '/new');
await p.waitForSelector('.new-page[data-ready]');
const shown = async () => p.$$eval('[data-new-kind]', (buttons) => buttons.filter((b) => !b.closest('[hidden]')).map((b) => b.dataset.newKind));
ok(JSON.stringify(await shown()) === '["document"]', 'with the switches off, only Document shows', await shown());
ok(await p.isVisible('[data-new-kind="document"]'), 'Document is visible');
await shot(p, 'new-page-off');

// A number whose choice is hidden does nothing.
await p.keyboard.press('2');
await p.waitForTimeout(300);
ok(new URL(p.url()).pathname === '/new', 'key 2 does nothing while Spreadsheet is off', p.url());

// Pressing 1 opens a new document, at a fresh address.
await p.keyboard.press('1');
await p.waitForURL((u) => /^\/app\/document\/[^/]+$/.test(u.pathname), { timeout: 8000 }).catch(() => {});
ok(/^\/app\/document\/[^/]+$/.test(new URL(p.url()).pathname), 'key 1 opens a new document', p.url());
ok(!errors.length, 'no errors on the way', errors.join('; '));

// With Spreadsheets and Forms on: all three show, and each key opens its kind.
setFeatures(['sheets', 'forms']);
const q = await open(ALICE);
await q.goto(origin + '/new');
await q.waitForSelector('.new-page[data-ready]');
const both = await q.$$eval('[data-new-kind]', (buttons) => buttons.filter((b) => !b.closest('[hidden]')).map((b) => b.dataset.newKind));
ok(JSON.stringify(both) === '["document","sheet","form"]', 'with both on, all three show', JSON.stringify(both));
await shot(q, 'new-page-on');
await q.keyboard.press('2');
await q.waitForURL((u) => /^\/app\/sheets\/[^/]+$/.test(u.pathname), { timeout: 8000 }).catch(() => {});
ok(/^\/app\/sheets\/[^/]+$/.test(new URL(q.url()).pathname), 'key 2 opens a new spreadsheet', q.url());

const r = await open(ALICE);
await r.goto(origin + '/new');
await r.waitForSelector('.new-page[data-ready]');
await r.click('[data-new-kind="form"]');
await r.waitForURL((u) => /^\/app\/forms\/[^/]+$/.test(u.pathname), { timeout: 8000 }).catch(() => {});
ok(/^\/app\/forms\/[^/]+$/.test(new URL(r.url()).pathname), 'clicking Form opens a new form', r.url());

await finish();
