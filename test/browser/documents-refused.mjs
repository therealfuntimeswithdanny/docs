// Document templates when a save, publish or delete is refused.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.docs.document',
  T = 'cc.coffeencode.docs.template',
  S = 'cc.coffeencode.docs.templateShare',
  SET = 'cc.coffeencode.docs.settings',
  now = '2026-12-20T10:00:00.000Z';
const rec = (title, text) => ({
  createdAt: now,
  updatedAt: now,
  title,
  document: {
    $type: 'pub.leaflet.document',
    author: ALICE,
    title,
    pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ block: { $type: 'pub.leaflet.blocks.text', plaintext: text } }] }],
  },
});
for (const d of [ALICE, BOB]) db.space.set(key(d, SET, 'self'), { $type: SET, features: ['templates'], updatedAt: now });
db.space.set(key(ALICE, D, '3laaaaaaaaaaa'), { $type: D, ...rec('Doc', 'first') });
db.space.set(key(ALICE, T, '3lbbbbbbbbbbb'), { $type: T, ...rec('Tpl', 'body'), description: 'd' });
db.repo.set(key(ALICE, S, '3lccccccccccc'), { $type: S, ...rec('Public', 'pub') });
const p = await open(ALICE);
p.on('dialog', (d) => {
  d.dismiss().catch(() => {});
});
await step('sign-in return', async () => {
  const v = await open('');
  const u = `${origin}/app/document/template/${ALICE}/3lccccccccccc`;
  await v.goto(u);
  await v.click('[data-shared-signin]');
  await v.waitForSelector('.signin input');
  await v.fill('.signin input', 'bob.test');
  await v.click('.signin button[type=submit]');
  await v.waitForURL((x) => /\/app\/document\/[^/]+$/.test(x.pathname));
  await v.waitForSelector('.doc-page__editor');
  ok(!v.errors.length, 'signing in from a template goes straight to the new document');
});
await step('unsaved text', async () => {
  await p.goto(origin + '/app/document/3laaaaaaaaaaa');
  await p.waitForSelector('.doc-page__editor');
  await p.click('.doc-page__editor p >> nth=0');
  await p.keyboard.press('End');
  await p.keyboard.type(' TYPED');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.click('button:has-text("Save template")');
  await p.waitForSelector('.app-toast a');
  ok(
    priv(ALICE, T).some((t) => JSON.stringify(t.value).includes('first TYPED')),
    'text typed a moment ago is in the template',
  );
});
await step('save refused', async () => {
  const n = priv(ALICE, T).length;
  db.fail.add(`com.atproto.space.putRecord ${T}`);
  await p.click('.app-toast__close');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.click('button:has-text("Save template")');
  await p.waitForTimeout(700);
  const txt = (await p.locator('.app-dialog, .app-toast, [data-doc-status], .doc-status').allInnerTexts()).join(' | ');
  ok(
    /sign (out|in)/i.test(txt) && !/Saved as template/.test(txt) && priv(ALICE, T).length === n,
    'refused save says to sign in again, no success message',
    txt,
  );
  await shot(p, 'c1');
  db.fail.clear();
  ok(await p.locator('.app-dialog').isVisible(), 'and says so in a dialog');
  await p.click('text=Not now');
});
await step('publish refused', async () => {
  db.fail.add(`com.atproto.repo.putRecord ${S}`);
  await p.goto(origin + '/app/document/template/3lbbbbbbbbbbb');
  await p.click('button:has-text("Publish as template")');
  await p.click('.app-dialog .button--primary');
  await p.waitForTimeout(700);
  ok(
    (await p.locator('[data-template-state="private"]').isVisible()) &&
      (await p.locator('button:has-text("Publish as template")').isEnabled()) &&
      pub(ALICE, S).length === 1,
    'refused publish stays private',
  );
  await shot(p, 'c2');
  db.fail.clear();
});
await step('Done with failing save', async () => {
  await p.goto(origin + '/app/document/template/3lbbbbbbbbbbb/edit');
  await p.waitForSelector('.doc-page__editor');
  db.fail.add(`com.atproto.space.putRecord ${T}`);
  await p.click('.doc-page__editor p >> nth=0');
  await p.keyboard.type('KEEPME ');
  await p.click('[data-doc-template-done]');
  await p.waitForTimeout(900);
  ok(
    p.url().endsWith('/edit') && (await p.locator('.doc-page__editor').innerText()).includes('KEEPME'),
    'Done with a failed save stays put, edit still there',
    p.url(),
  );
  await shot(p, 'c3');
  db.fail.clear();
  await p.click('[data-doc-template-done]');
  await p.waitForURL('**/app/document/template/3lbbbbbbbbbbb');
  const t = priv(ALICE, T).find((x) => x.rkey === '3lbbbbbbbbbbb').value;
  ok(JSON.stringify(t).includes('KEEPME') && t.description === 'd', 'and saves once it can');
});
await step('delete both, public refused', async () => {
  db.repo.set(key(ALICE, S, '3lbbbbbbbbbbb'), { $type: S, ...rec('Tpl', 'body') });
  db.fail.add(`com.atproto.repo.deleteRecord ${S}`);
  await p.goto(origin + '/app/document/template/3lbbbbbbbbbbb');
  await p.waitForSelector('[data-template-state="public"]:not([hidden])');
  await p.click('[data-template-more]');
  await p.click('text=Delete…');
  await p.click('button:has-text("Delete both")');
  await p.waitForTimeout(700);
  ok(priv(ALICE, T).some((x) => x.rkey === '3lbbbbbbbbbbb') && p.url().includes('3lbbb'), 'failed public delete keeps the private one');
});
ok(!p.errors.length, 'no page errors', p.errors);
await finish();
