// The template marketplace, with the real Worker: publishing into it, finding,
// liking and using a template, and hiding one.
import { ALICE, BOB, CAROL, db, finish, key, live, ok, open, origin, priv, pub, shot, startLive, step } from './harness.mjs';
import { Response as WorkerResponse } from 'miniflare';
import { newDeck } from '../../src/client/decks/themes.ts';
import { LIKE_COLLECTION } from '../../src/shared/market.ts';
import { TEMPLATE_KINDS, templateShareUri } from '../../src/shared/templates.ts';
import { FORM_STARTERS } from '../../src/client/templates/formStarters.ts';
import { SHEET_STARTERS } from '../../src/client/templates/sheetStarters.ts';
import { STARTERS } from '../../src/client/templates/starters.ts';

const now = '2026-12-20T10:00:00.000Z';
const SET = 'cc.coffeencode.docs.settings';
const set = (did, features) => db.space.set(key(did, SET, 'self'), { $type: SET, theme: 'light', features, updatedAt: now });
await startLive(CAROL, {
  pds: 'https://pds.example',
  outside: async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'pds.example') return undefined;
    const value = db.repo.get(key(url.searchParams.get('repo'), url.searchParams.get('collection'), url.searchParams.get('rkey')));
    return value ? WorkerResponse.json({ value }) : WorkerResponse.json({ error: 'RecordNotFound' }, { status: 400 });
  },
});
const tell = (uri) => fetch(`${origin}/api/market/refresh`, { method: 'POST', body: JSON.stringify({ uri }) });
const publish = async (kind, did, rkey, record) => {
  db.repo.set(key(did, TEMPLATE_KINDS[kind].shareCollection, rkey), { createdAt: now, updatedAt: now, ...record });
  await tell(templateShareUri(kind, did, rkey));
};
const K = (i) => `3l${String(i).padStart(11, 'a').replace(/\d/g, (c) => 'bcdefghijk'[c])}`;
const fromStarter = (kind, { title, description, body }, more = {}) => ({ title, description, [TEMPLATE_KINDS[kind].field]: body, ...more });
await publish('document', ALICE, K(1), fromStarter('document', STARTERS[0], { category: 'work', tags: ['team', 'weekly'] }));
await publish('document', ALICE, K(2), fromStarter('document', STARTERS[1]));
await publish('sheet', ALICE, K(3), fromStarter('sheet', SHEET_STARTERS[0], { category: 'money', tags: ['budget', 'team'] }));
await publish('form', ALICE, K(4), fromStarter('form', FORM_STARTERS[0], { category: 'events' }));
await publish('deck', ALICE, K(5), { title: 'Pitch', description: 'Ten slides', deck: newDeck(), tags: ['team'] });
const cards = (p) => p.locator('[data-market-grid] .market-card');
const settle = (p) => p.waitForFunction(() => !document.querySelector('.market__grid.is-loading') && !document.querySelector('[data-market-status]')?.textContent.includes('Loading'));
const until = async (check) => { for (let i = 0; i < 60; i += 1) { if (await check()) return true; await new Promise((r) => { setTimeout(r, 50); }); } return false; };

await step('looking, signed out', async () => {
  const p = await open('');
  await p.goto(`${origin}/app/marketplace`);
  await cards(p).first().waitFor();
  ok(await cards(p).count() === 5, 'all five kinds are listed', await cards(p).count());
  ok(await until(async () => await p.locator('.market-card .template-thumb > *').count() >= 5), 'their pictures are drawn');
  await shot(p, 'market');
  await p.fill('[data-market-search]', 'pitch');
  await until(async () => await cards(p).count() === 1);
  ok(await cards(p).count() === 1 && new URL(p.url()).searchParams.get('q') === 'pitch', 'search, in the address', p.url());
  await p.fill('[data-market-search]', 'nothing like it');
  await p.waitForSelector('text=No templates match');
  await p.fill('[data-market-search]', '');
  await until(async () => await cards(p).count() === 5);
  await p.click('[data-market-kind=sheet]');
  await until(async () => await cards(p).count() === 1);
  ok(await cards(p).count() === 1, 'only spreadsheets');
  await p.goBack();
  await until(async () => await cards(p).count() === 5);
  ok(await cards(p).count() === 5, 'Back undoes a filter');
  await p.click('[data-market-tags] button:has-text("#team")');
  await until(async () => await cards(p).count() === 3);
  ok(await cards(p).count() === 3, 'by tag');
  await p.click('[data-market-chips] button');
  await settle(p);
  await p.selectOption('[data-market-category]', 'money');
  await until(async () => await cards(p).count() === 1);
  ok(await cards(p).count() === 1, 'by category');
  await p.locator('.like-button').click();
  await p.waitForSelector('text=Sign in to like templates');
  ok((await p.getAttribute('[data-market-signin]', 'href')).includes('marketplace%3Fcategory%3Dmoney'), 'signing in comes back here');
  ok(!p.errors.length, 'no errors', p.errors.join('; '));
  for (const [name, options] of [['market-dark', { colorScheme: 'dark' }], ['market-phone', { viewport: { width: 390, height: 800 } }]]) {
    const q = await open('', options);
    await q.goto(`${origin}/app/marketplace`);
    await cards(q).first().waitFor();
    await until(async () => await q.locator('.market-card .template-thumb > *').count() >= 2);
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: nothing sticks out`);
    await shot(q, name);
  }
});

await step('liking and using', async () => {
  set(BOB, ['templates', 'sheets']);
  const p = await open(BOB);
  await p.goto(`${origin}/app/marketplace?kind=document`);
  const like = p.locator('.market-card:has-text("' + STARTERS[0].title + '") .like-button');
  await like.click();
  ok(await until(() => pub(BOB, LIKE_COLLECTION).length === 1), 'the like is on their account');
  ok(await like.getAttribute('aria-pressed') === 'true' && /1/.test(await like.innerText()), 'and shows');
  ok(await until(async () => (await (await fetch(`${origin}/api/market/templates?sort=liked`)).json()).templates[0].likes === 1), 'and is counted');
  await p.reload();
  ok(await until(async () => await like.getAttribute('aria-pressed') === 'true'), 'still there later');
  await p.locator('.market-card .template-card__link').filter({ hasText: STARTERS[0].title }).click();
  await p.waitForSelector('[data-template-like]:not([hidden])');
  ok(await p.getAttribute('[data-template-like]', 'aria-pressed') === 'true', 'and on its own page');
  await shot(p, 'market-template');
  await p.click('[data-template-like]');
  ok(await until(() => pub(BOB, LIKE_COLLECTION).length === 0), 'taken back');
  db.fail.add(`com.atproto.repo.putRecord ${LIKE_COLLECTION}`);
  await until(async () => !await p.getAttribute('[data-template-like]', 'aria-disabled'));
  await p.click('[data-template-like]');
  await p.waitForSelector('dialog:has-text("Sign in again")');
  ok(await p.getAttribute('[data-template-like]', 'aria-pressed') === 'false', 'a sign-in from before likes is asked to sign in again');
  await p.click('dialog button:has-text("Not now")');
  db.fail.clear();
  await p.click('[data-template-use]');
  await p.waitForURL('**/app/document/**');
  ok(await until(async () => (await (await fetch(`${origin}/api/market/templates?sort=used`)).json()).templates[0].uses === 1), 'using it is counted');
});

await step('publishing, and how it is listed', async () => {
  set(ALICE, ['templates']);
  const T = TEMPLATE_KINDS.document.collection, S = TEMPLATE_KINDS.document.shareCollection;
  db.space.set(key(ALICE, T, K(9)), { $type: T, createdAt: now, updatedAt: now, title: 'House rules', document: STARTERS[0].body });
  const p = await open(ALICE);
  await p.goto(`${origin}/app/templates/${K(9)}`);
  await p.click('button:has-text("Publish as template")');
  await p.waitForSelector('dialog select');
  await p.selectOption('dialog select', 'community');
  await p.fill('dialog input[type=text]', 'Home, #Rules, home');
  await shot(p, 'market-publish');
  await p.click('dialog button[type=submit]');
  await p.click('dialog button:has-text("Done")');
  const record = () => db.repo.get(key(ALICE, S, K(9)));
  ok(record().category === 'community' && record().tags.join() === 'home,rules' && !('unlisted' in record()), 'the record says how', JSON.stringify(record().tags));
  const listed = async () => (await (await fetch(`${origin}/api/market/templates?q=house`)).json()).templates.length;
  ok(await until(async () => await listed() === 1), 'it is in the marketplace at once');
  await p.click('[data-template-more]');
  await p.click('[data-template-action=listing]');
  await p.click('dialog input[type=checkbox]');
  await p.click('dialog button[type=submit]');
  ok(await until(async () => await listed() === 0) && record().unlisted === true, 'taken out, and still public');
  await p.click('[data-template-more]');
  await p.click('[data-template-action=listing]');
  ok(!await p.isChecked('dialog input[type=checkbox]'), 'it remembers');
  await p.click('dialog input[type=checkbox]');
  ok(await p.inputValue('dialog input[type=text]') === 'home, rules', 'with its tags');
  await p.click('dialog button[type=submit]');
  ok(await until(async () => await listed() === 1), 'back in');
  await p.click('[data-template-more]');
  await p.click('[data-template-action=unpublish]');
  await p.click('dialog button:has-text("Unpublish")');
  ok(await until(async () => await listed() === 0), 'unpublished, so gone');
  ok(!p.errors.length, 'no errors', p.errors.join('; '));
});

await step('hiding', async () => {
  const b = await open(BOB);
  await b.goto(`${origin}/app/marketplace?review=1`);
  await cards(b).first().waitFor();
  ok(!await b.locator('button:has-text("Hide author")').count() && !await b.isVisible('[data-market-review]'), 'only for whoever runs the site');
  const p = await open(CAROL);
  await p.goto(`${origin}/app/marketplace?review=1`);
  await cards(p).first().waitFor();
  await p.locator('.market-card:has-text("Pitch") button:text-is("Hide")').click();
  ok(await until(async () => await cards(p).count() === 4 && await p.locator('[data-market-hidden] .market-card').count() === 1), 'hidden');
  await shot(p, 'market-review');
  await p.click('[data-market-hidden] button:has-text("Show again")');
  ok(await until(async () => await cards(p).count() === 5), 'and back');
  await p.locator('[data-market-grid] button:has-text("Hide author")').first().click();
  await p.click('dialog button:has-text("Hide author")');
  ok(await until(async () => await cards(p).count() === 0), 'everything by someone');
  ok(!p.errors.length, 'no errors', p.errors.join('; '));
});
ok(priv(BOB, 'cc.coffeencode.docs.document').length === 1, 'one document was made');
await live.worker.stop();
await finish();
