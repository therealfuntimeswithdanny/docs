// Document templates: deleting from the editor, older sign-ins, the feature
// turned off, and phones.

import { ALICE, IMG, db, finish, key, ok, open, origin, priv, pub, shot } from './harness.mjs';
const D = 'cc.coffeencode.docs.document',
  T = 'cc.coffeencode.docs.template',
  S = 'cc.coffeencode.docs.templateShare',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z',
  t = (s) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: s } });
for (const did of [ALICE]) db.space.set(key(did, SET, 'self'), { $type: SET, theme: 'light', features: ['templates'], updatedAt: now });
db.space.set(key(ALICE, D, '3laaaaaaaaaaa'), {
  $type: D,
  createdAt: now,
  updatedAt: now,
  title: 'Weekly sync',
  folder: 'work',
  tags: ['t1'],
  editorHistory: { secret: 1 },
  document: {
    $type: 'pub.leaflet.document',
    author: ALICE,
    title: 'Weekly sync',
    pages: [
      {
        $type: 'pub.leaflet.pages.linearDocument',
        blocks: [
          t('Agenda for Monday'),
          {
            block: {
              $type: 'pub.leaflet.blocks.image',
              image: { $type: 'blob', ref: { $link: IMG }, mimeType: 'image/png', size: 70 },
              aspectRatio: { width: 1, height: 1 },
            },
          },
          { block: { $type: 'pub.leaflet.blocks.iframe', url: 'https://tracker.example/embed', title: 'x' } },
          t('Closing'),
        ],
      },
    ],
  },
});
const p = await open(ALICE);
p.on('dialog', (d) => d.accept());
const vis = (s) => p.locator(s).isVisible();
const tpl = { value: { $type: T, createdAt: now, updatedAt: now, title: 'Monday sync', document: { title: 'Monday sync', pages: [{ blocks: [t('a')] }] } } },
  s = { value: { ...tpl.value, $type: S } };
// delete both, from the editor
db.space.set(key(ALICE, T, '3lbbbbbbbbbbb'), tpl.value);
db.repo.set(key(ALICE, S, '3lbbbbbbbbbbb'), s.value);
await p.goto(origin + '/app/document/template/3lbbbbbbbbbbb/edit');
await p.waitForSelector('.doc-page__editor');
await p.click('.doc-menubar__item >> nth=0');
await shot(p, '18-edit-menu');
await p.click('text=Delete template…');
await p.click('button:has-text("Delete both")');
await p.waitForURL('**/app/docs');
await p.waitForSelector('.app-toast__action');
await p.click('.app-toast__close');
await p.waitForTimeout(500);
await p.waitForTimeout(300);
ok(!priv(ALICE, T).length && !pub(ALICE, S).length, 'delete both from the editor');
// permission not granted yet
db.fail.add(`com.atproto.space.listRecords ${T}`);
await p.goto(origin + '/app/docs');
await p.waitForSelector('[data-templates-status]:not([hidden])');
await p.waitForSelector('.doc-list__item');
ok((await p.locator('.template-card').count()) === 4, 'old sign-in: row explains, starters and documents still work');
await shot(p, '19-permission');
db.fail.clear();
// feature off
db.space.set(key(ALICE, SET, 'self'), { $type: SET, features: [], updatedAt: now });
await p.goto(origin + '/app/docs');
await p.waitForSelector('.doc-list__item');
ok(!(await vis('[data-templates]')), 'off: row hidden');
await p.goto(origin + '/app/document/3laaaaaaaaaaa');
await p.waitForSelector('.doc-page__editor');
await p.click('.doc-menubar__item >> nth=0');
ok((await p.locator('text=Save as template…').count()) === 0 && (await p.locator('text=Make a copy').count()) === 1, 'off: menu item hidden');
await p.goto(origin + '/app/document/template/resume');
await p.waitForSelector('text=Templates are off');
await p.goto(origin + '/app/settings');
await p.waitForSelector('#feature-templates');
await p.click('#feature-templates .switch');
await p.waitForTimeout(300);
ok(db.space.get(key(ALICE, SET, 'self')).features.includes('templates'), 'turns on in Settings under Alpha');
ok((await p.locator('[data-settings-stage="alpha"] #feature-templates').count()) === 1, 'listed under Alpha');
// phone + dark
const m = await open(ALICE, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
await m.goto(origin + '/app/docs');
await m.waitForSelector('.template-card');
await m.waitForTimeout(500);
await shot(m, '20-phone');
ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways page scroll');
await m.goto(origin + '/app/document/template/project-plan');
await m.waitForSelector('[data-template-article] p');
await m.waitForTimeout(300);
await shot(m, '21-phone-template');
ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: template page fits');
for (const [n, x] of Object.entries({ p, m })) ok(!x.errors.length, `no page errors (${n})`, x.errors);
await finish();
