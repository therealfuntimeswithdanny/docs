// Undoing a delete, and what happens when the page is closed first.

import { ALICE, db, finish, key, ok, open, origin, pub, shot, step } from './harness.mjs';
const C = 'cc.coffeencode.docs.',
  T = C + 'template',
  S = C + 'templateShare',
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

tpl('3l1', 'One', 'a');
tpl('3l2', 'Two', 'b');
tpl('3l3', 'Three', 'c');
await step('undo', async () => {
  await p.goto(origin + '/app/docs');
  await card('One').waitFor();
  await del('One');
  ok((await card('One').count()) === 0 && has('3l1'), 'hidden at once, still stored');
  await shot(p, 'i1-undo');
  await p.click('.app-toast__action');
  await card('One').waitFor();
  ok(
    has('3l1') &&
      (await p.evaluate(
        () => document.activeElement.className === 'template-card__more' && !localStorage.getItem('docs:template-deletes:' + localStorage.getItem('as')),
      )),
    'undone, focus on its card, nothing left waiting',
  );
});
await step('time up', async () => {
  await del('One');
  await p.mouse.move(5, 5);
  await p.waitForSelector('.app-toast', { state: 'detached', timeout: 13000 });
  await p.waitForTimeout(400);
  ok(!has('3l1'), 'gone when the time is up');
});
await step('two quick', async () => {
  tpl('3l1', 'One', 'a');
  await p.reload();
  await card('Two').waitFor();
  await del('Two');
  await del('Three');
  await p.waitForTimeout(400);
  ok(!has('3l2') && has('3l3'), 'a second delete finishes the first');
  await p.click('.app-toast__action');
  await card('Three').waitFor();
  ok(has('3l3') && (await card('Two').count()) === 0, 'and only the second can be undone');
});
await step('reload', async () => {
  await del('Three');
  await p.reload();
  await p.waitForSelector('.app-toast__action');
  await card('One').waitFor();
  ok((await card('Three').count()) === 0, 'after a reload it stays hidden, with undo');
  await p.click('.app-toast__close');
  await p.waitForTimeout(400);
  ok(!has('3l3'), 'then it goes');
});
await step('both', async () => {
  const old = { $type: S, ...rec('Pub', 'PUBLISHED') };
  tpl('3l4', 'Pub', 'CHANGED');
  db.repo.set(key(ALICE, S, '3l4'), old);
  await p.reload();
  await card('Pub').waitFor();
  await p.waitForSelector('.template-card__badge:not([hidden])');
  await del('Pub', true);
  ok(!pub(ALICE, S).length && has('3l4'), 'public copy goes at once');
  await p.click('.app-toast__action');
  await card('Pub').waitFor();
  const back = pub(ALICE, S)[0]?.value;
  ok(JSON.stringify(back?.document) === JSON.stringify(old.document), 'undo publishes the same record, not the unpublished changes');
});
await step('both, republish refused', async () => {
  await del('Pub', true);
  db.fail.add(`com.atproto.repo.putRecord ${S}`);
  await p.click('.app-toast__action');
  await p.waitForSelector("text=public link isn't");
  ok((await card('Pub').count()) === 1, 'says the public link is not back');
  db.fail.clear();
});
await step('refused', async () => {
  db.fail.add(`com.atproto.space.deleteRecord ${T}`);
  await del('One');
  await p.click('.app-toast__close');
  await p.waitForSelector('.app-dialog');
  ok((await card('One').count()) === 1 && /wasn't deleted/.test(await p.locator('.app-dialog').innerText()), 'a refused delete brings it back and says so');
  db.fail.clear();
  await p.keyboard.press('Escape');
});
await step('changed since', async () => {
  await del('One');
  db.space.get(key(ALICE, T, '3l1')).updatedAt = '2026-12-21T10:00:00.000Z';
  await p.click('.app-toast__close');
  await p.waitForSelector('text=was kept');
  ok(has('3l1') && (await card('One').count()) === 1, 'kept when it changed since');
});
await step('editor, closed row', async () => {
  await p.click('[data-templates-toggle]');
  await p.waitForTimeout(300);
  await p.goto(origin + '/app/document/template/3l1/edit');
  await p.waitForSelector('.doc-page__editor');
  await p.click('.doc-page__editor p >> nth=0');
  await p.keyboard.type('UNSAVED ');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Delete template…');
  await p.click('.app-dialog__danger');
  await p.waitForURL('**/app/docs');
  await p.waitForSelector('.app-toast__action');
  ok(has('3l1') && (await p.locator('[data-templates-body]').isHidden()), 'undo is offered with the row closed');
  await p.click('.app-toast__action');
  await p.waitForTimeout(200);
  await p.goBack();
  await p.waitForSelector('.doc-page__editor');
  await p.waitForFunction(() => document.querySelector('.doc-page__editor')?.textContent.includes('UNSAVED'));
  ok(true, 'back in the editor, unsaved text is there');
  await p.keyboard.type('more');
  await p.click('[data-doc-template-done]');
  await p.waitForURL(/template\/3l1$/);
  ok(JSON.stringify(db.space.get(key(ALICE, T, '3l1'))).includes('UNSAVED'), 'and it saves again');
});
await step('cut short', async () => {
  const k = 'docs:template-deletes:' + ALICE;
  tpl('3l9', 'Half', 'a');
  await p.evaluate(
    ([k]) => localStorage.setItem(k, JSON.stringify([{ kind: 'document', rkey: '3l9', title: 'Half', stamp: '2026-12-20T10:00:00.000Z', started: true }])),
    [k],
  );
  await p.goto(origin + '/app/docs');
  await p.waitForTimeout(900);
  ok(!has('3l9') && !(await p.locator('.app-toast').count()), 'a delete that had begun is finished without offering undo');
  await p.goto(origin + '/app/document/template/3l1');
  await p.waitForSelector('[data-template-more]');
});
await step('page', async () => {
  await p.click('[data-template-more]');
  await p.click('text=Delete…');
  await p.click('.app-dialog__danger');
  await p.waitForURL('**/app/docs');
  await p.waitForSelector('.app-toast__action');
  await p.click('.app-toast__close');
  await p.waitForTimeout(400);
  ok(!has('3l1'), 'deleted from its page');
});

ok(!p.errors.length, 'no page errors', p.errors);
await finish();
