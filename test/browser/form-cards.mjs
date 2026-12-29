// A form's cards in the editor: dragged into place with the mouse or a finger,
// moved with the arrows, and left alone when another one changes.
import { ALICE, close, db, finish, key, ok, open, origin, step } from './harness.mjs';

const D = 'cc.coffeencode.drive.form',
  SET = 'cc.coffeencode.docs.settings',
  F = '3laaaaaaaaaaa';
const now = '2026-12-20T10:00:00.000Z';
const items = [
  { id: 'a', type: 'short', title: 'First' },
  { id: 'b', type: 'choice', title: 'Second', options: ['Red', 'Blue'] },
  { id: 'p', type: 'section', title: 'More' },
  { id: 'c', type: 'paragraph', title: 'Third' },
  ...Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, type: 'short', title: `Extra ${i + 1}` })),
];
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['forms'], updatedAt: now });
db.space.set(key(ALICE, D, F), { $type: D, createdAt: now, updatedAt: now, title: 'Trip', items, settings: {} });

const order = (p) => p.locator('.form-items [data-item]').evaluateAll((all) => all.map((li) => li.dataset.item).join(' '));
const stored = () => db.space.get(key(ALICE, D, F)).items.map((item) => item.id).join(' ');
const until = async (what, wanted) => { for (let i = 0; i < 80 && (await what()) !== wanted; i += 1) await new Promise((r) => setTimeout(r, 50)); return what(); };
// From the top, so the bar there covers no card, and once fonts have loaded and
// nothing is moving any more.
const settled = async (p) => {
  await p.evaluate(async () => { window.scrollTo(0, 0); await document.fonts.ready; });
  let before;
  await until(async () => { const box = JSON.stringify(await p.locator('[data-item="p"]').boundingBox()); const still = box === before; before = box; return still; }, true);
};
const middle = async (p, selector) => { const box = await p.locator(selector).boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };

// Tall enough to drop a card without the page scrolling, until it's meant to.
const p = await open(ALICE, { viewport: { width: 1280, height: 1400 } });
await p.goto(`${origin}/app/forms/${F}`);
await p.waitForSelector('.form-item');

await step('dragging a card', async () => {
  await settled(p);
  await p.mouse.move(...(await middle(p, '[data-item="a"] [data-drag]')));
  await p.mouse.down();
  const [x, y] = await middle(p, '[data-item="p"]');
  await p.mouse.move(x, y - 60, { steps: 5 });
  await p.mouse.move(x, y + 4, { steps: 5 });
  ok((await p.innerText('.form-dragging')) === 'First' && (await p.locator('.form-drop').count()) === 1, 'its name goes with the pointer, and a line shows where it lands');
  ok((await order(p)).startsWith('a b p c'), 'nothing moves until it’s let go');
  await p.mouse.up();
  ok((await order(p)).startsWith('b p a c'), 'then it’s there', await order(p));
  ok((await p.locator('.form-dragging, .form-drop, .is-dragged').count()) === 0, 'and the line is gone');
  ok((await until(stored, 'b p a c x0 x1 x2 x3 x4 x5 x6 x7')).startsWith('b p a c'), 'saved', stored());
  ok((await p.locator('[data-item="b"] [data-move="-1"]').isDisabled()) && !(await p.locator('[data-item="a"] [data-move="-1"]').isDisabled()), 'the first card can’t go up');
});

await step('changing your mind', async () => {
  await settled(p);
  await p.mouse.move(...(await middle(p, '[data-item="b"] [data-drag]')));
  await p.mouse.down();
  await p.mouse.move(...(await middle(p, '[data-item="a"]')), { steps: 5 });
  await p.keyboard.press('Escape');
  await p.mouse.up();
  ok((await order(p)).startsWith('b p a c'), 'Escape leaves it where it was', await order(p));
});

await step('dragging further than the page shows', async () => {
  await p.setViewportSize({ width: 1280, height: 860 });
  await settled(p);
  await p.mouse.move(...(await middle(p, '[data-item="b"] [data-drag]')));
  await p.mouse.down();
  await p.mouse.move(600, 500, { steps: 3 });
  await p.mouse.move(600, 850, { steps: 3 });
  await p.waitForFunction(() => window.scrollY + window.innerHeight > document.querySelector('[data-item="x7"]').getBoundingClientRect().bottom + window.scrollY);
  await p.mouse.up();
  ok((await order(p)).endsWith('x7 b'), 'the page scrolls along', await order(p));
});

await step('the arrows, and typing', async () => {
  await p.click('[data-item="c"] [data-move="-1"]');
  ok((await order(p)).startsWith('p c a'), 'an arrow moves one place', await order(p));
  ok(await p.evaluate(() => document.activeElement.closest('[data-item]')?.dataset.item === 'c' && document.activeElement.dataset.move === '-1'), 'and can be pressed again');
  ok((await p.innerText('[data-item="p"] [data-page-number]')).toLowerCase() === 'page 1', 'the page that opens the form is page 1');
  await p.fill('[data-item="a"] [data-field="title"]', 'First of all');
  await p.evaluate(() => { document.querySelector('[data-item="c"]').dataset.same = 'yes'; });
  await p.click('[data-item="a"] [data-duplicate]');
  ok((await p.locator('[data-same]').count()) === 1, 'the other cards stay the ones they were');
  ok((await p.locator('[data-field="title"]').evaluateAll((all) => all.filter((one) => one.value === 'First of all').length)) === 2, 'a copy comes after it');
  await p.click('[data-item="b"] .form-edit-option:nth-child(1) button');
  ok((await p.locator('[data-item="b"] .form-edit-option__input').count()) === 1, 'an option can be taken off');
});

await step('with a finger', async () => {
  db.space.set(key(ALICE, D, F), { $type: D, createdAt: now, updatedAt: now, title: 'Trip', items: items.slice(0, 4), settings: {} });
  const phone = await open(ALICE, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.goto(`${origin}/app/forms/${F}`);
  await phone.waitForSelector('.form-item');
  const client = await phone.context().newCDPSession(phone);
  const [x, y] = await middle(phone, '[data-item="a"] [data-drag]');
  const touch = (type, at) => client.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  const [, to] = await middle(phone, '[data-item="b"]');
  await touch('touchStart', [x, y]);
  for (let i = 1; i <= 6; i += 1) await touch('touchMove', [x, y + ((to + 30 - y) * i) / 6]);
  await touch('touchEnd');
  ok((await until(() => order(phone), 'b a p c')) === 'b a p c', 'it moves too', await order(phone));
  ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing sticks out');
  await phone.context().close();
});

ok(p.errors.length === 0, 'no page errors', p.errors.join(' | '));
await close();
finish();
