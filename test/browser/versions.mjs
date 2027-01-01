// Copying a document's version history to a template.

import { ALICE, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const C = 'cc.coffeencode.docs.',
  D = C + 'document',
  T = C + 'template',
  S = C + 'templateShare',
  V = C + 'version',
  SET = C + 'settings',
  now = '2026-12-20T10:00:00.000Z';
const blk = (t) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: t } });
const rec = (title, ...lines) => ({
  createdAt: now,
  updatedAt: now,
  title,
  document: { $type: 'pub.leaflet.document', author: ALICE, title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: lines.map(blk) }] },
});
db.space.set(key(ALICE, SET, 'self'), { $type: SET, features: ['templates', 'sheets', 'forms'], updatedAt: now });
const p = await open(ALICE);
const card = (t) => p.locator('[data-template-key]').filter({ has: p.locator('.template-card__name', { hasText: new RegExp('^' + t + '$') }) });
const del = async (t, both) => {
  await card(t).locator('.template-card__more').click();
  await p.click('[data-card-action=delete]');
  await p.click(both ? 'button:has-text("Delete both")' : '.app-dialog__danger');
  await p.waitForSelector('.app-toast__action');
};
const tpl = (k, title, ...l) => db.space.set(key(ALICE, T, k), { $type: T, ...rec(title, ...l) });
const has = (k) => db.space.has(key(ALICE, T, k));
const sel = () => p.evaluate(() => String(getSelection()));

db.space.set(key(ALICE, D, '3d1'), { $type: D, ...rec('Plan', 'current text') });
const at = (m) => new Date(Date.parse(now) - m * 60000).toISOString();
for (let m = 1; m <= 130; m++)
  db.space.set(key(ALICE, V, `3v${String(1000 - m)}`), {
    $type: V,
    document: m % 2 ? '3d1' : 'other',
    createdAt: at(m),
    kind: m === 129 ? 'manual' : 'auto',
    ...(m === 129 ? { name: 'First draft' } : {}),
    title: 'Old plan',
    content: rec('Old plan', `text ${m}`).document,
  });
const save = async (tick) => {
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.waitForSelector('.app-dialog input[type=checkbox]');
  ok(!(await p.isChecked('.app-dialog input[type=checkbox]')), 'off to start with');
  if (tick) {
    await p.check('.app-dialog input[type=checkbox]');
    await shot(p, 'i6-save');
  }
  await p.click('button:has-text("Save template")');
};
const mine = () => priv(ALICE, V).filter((v) => !['3d1', 'other'].includes(v.value.document));
await step('without', async () => {
  await p.goto(origin + '/app/document/3d1');
  await p.waitForSelector('.doc-page__editor');
  await save(false);
  await p.waitForSelector('text=Saved as template');
  ok(!mine().length, 'nothing copied unless asked');
  await p.click('.app-toast__close');
});
await step('with', async () => {
  const first = priv(ALICE, T)[0].rkey;
  await save(true);
  await p.waitForSelector('text=with 51 versions');
  const k = priv(ALICE, T).find((t) => t.rkey !== first);
  const v = mine();
  ok(v.length === 51 && v.every((x) => x.value.document === k.rkey) && v.some((x) => x.value.name === 'First draft'), '50 latest and the named one', v.length);
  ok(!('editorHistory' in k.value), 'no undo history in it');
  await p.goto(`${origin}/app/document/template/${k.rkey}/edit`);
  await p.waitForSelector('.doc-page__editor');
  await p.click('.doc-bar__actions [data-action=versionHistory]');
  await p.waitForSelector('.doc-versions__item');
  ok((await p.locator('.doc-versions__item').count()) >= 30, 'listed in the template', await p.locator('.doc-versions__item').count());
  await p.locator('.doc-versions__item').first().click();
  await p.waitForSelector('[data-version-viewer]:not([hidden])');
  ok((await p.locator('[data-version-viewer-body]').innerText()).includes('text 1'), 'can be looked at');
  await shot(p, 'i7-versions');
  await p.click('[data-version-restore]');
  await p.waitForFunction(() => document.querySelector('.doc-page__editor').textContent.includes('text 1'));
  ok((await p.inputValue('[data-doc-bar-title]')) === 'Plan', 'restored, and the template keeps its name', await p.inputValue('[data-doc-bar-title]'));
  await p.click('.doc-menubar__item >> nth=0');
  const menu = await p.locator('.doc-menu').innerText();
  ok(/Version history/.test(menu) && !/Name this version/.test(menu), 'menu has history only', menu);
  await p.keyboard.press('Escape');
  await p.click('[data-doc-template-done]');
  await p.waitForURL(new RegExp(`/document/template/${k.rkey}$`));
  ok(!('editorHistory' in db.space.get(key(ALICE, T, k.rkey))), 'still no undo history after editing');
  await p.click('button:has-text("Publish as template")');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('text=Your template is public');
  const pubd = JSON.stringify(pub(ALICE, S)[0].value);
  ok(!/First draft|text 3|editorHistory/.test(pubd), 'published without versions');
  await p.click('.app-dialog >> text=Done');
  await p.click('[data-template-more]');
  await p.click('text=Delete…');
  await p.click('button:has-text("Delete both")');
  await p.waitForURL('**/app/docs');
  await p.waitForSelector('.app-toast__action');
  ok(mine().length === 52, 'versions wait too', mine().length);
  await p.click('.app-toast__close');
  await p.waitForTimeout(1500);
  ok(!mine().length && priv(ALICE, V).length === 130, "its versions go with it, the document's stay", `${mine().length} ${priv(ALICE, V).length}`);
});
await step('old undo history', async () => {
  db.space.set(key(ALICE, T, '3l7'), { $type: T, ...rec('Heavy', 'body'), editorHistory: { v: 1, base: {}, events: [] } });
  await p.goto(origin + '/app/document/template/3l7/edit');
  await p.waitForSelector('.doc-page__editor');
  await p.click('.doc-page__editor p >> nth=0');
  await p.keyboard.type('x');
  await p.click('[data-doc-template-done]');
  await p.waitForURL(/3l7$/);
  ok(!('editorHistory' in db.space.get(key(ALICE, T, '3l7'))), 'an older template loses it when next saved');
});
await step('part way', async () => {
  await p.goto(origin + '/app/document/3d1');
  await p.waitForSelector('.doc-page__editor');
  db.fail.add(`com.atproto.space.putRecord ${V}`);
  await save(true);
  await p.waitForSelector('text=but only 0 of');
  ok(true, 'says when versions could not be copied');
  db.fail.clear();
});

ok(!p.errors.length, 'no page errors', p.errors);
await finish();
