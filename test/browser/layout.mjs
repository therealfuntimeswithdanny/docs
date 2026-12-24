// The template pages in dark mode and on a phone.

import { ALICE, db, finish, key, ok, open, origin, shot } from './harness.mjs';
db.space.set(key(ALICE, 'cc.coffeencode.docs.settings', 'self'), { features: ['templates', 'forms', 'sheets'], updatedAt: '2026-12-20T10:00:00.000Z' });
const one = async (name, path, sel, opts) => {
  const p = await open(ALICE, opts);
  await p.goto(origin + path);
  await p.waitForSelector(sel);
  await p.waitForTimeout(400);
  await shot(p, `layout-${name}`);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(wide <= 0 && !p.errors.length, `${name} fits, with no errors`, [wide, p.errors]);
};
const dark = { colorScheme: 'dark' },
  phone = { viewport: { width: 390, height: 780 } };
await Promise.all([
  one('sheets-dark', '/app/sheets', '.template-card', dark),
  one('forms-dark', '/app/forms', '.template-card', dark),
  one('sheet-dark', '/app/sheet-templates/monthly-budget', '.sheet-grid td', dark),
  one('form-dark', '/app/form-templates/event-rsvp', '.form-fill', dark),
  one('sheets-phone', '/app/sheets', '.template-card', phone),
  one('sheet-phone', '/app/sheet-templates/schedule-to-do', '.sheet-grid td', phone),
  one('form-phone', '/app/form-templates/event-rsvp', '.form-fill', phone),
]);

// On a phone the Sign in button is as wide as the field, with its label in the middle.
const p = await open('', phone);
await p.goto(`${origin}/app/login`);
const at = await p.locator('.signin__form button[type=submit]').evaluate((button) => {
  const label = document.createRange();
  label.selectNodeContents(button);
  const [a, b, field] = [label, button, document.querySelector('.signin__field')].map((one) => one.getBoundingClientRect());
  return { off: Math.abs(a.x + a.width / 2 - b.x - b.width / 2), narrower: field.width - b.width };
});
ok(at.off < 2 && Math.abs(at.narrower) < 2, 'the Sign in label is in the middle of its button on a phone', at);
await finish();
