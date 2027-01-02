// The app kept on the device (serviceWorker.ts): its pages and code don't wait
// for the network, a new version takes over, and no other page is kept.
import { ALICE, db, finish, key, ok, open, origin, site, step } from './harness.mjs';
import { readdir } from 'node:fs/promises';
import { writeServiceWorker } from '../../scripts/service-worker.mjs';
const SET = 'cc.coffeencode.docs.settings', DOC = 'cc.coffeencode.docs.document';
const at = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: [], updatedAt: at });
db.space.set(key(ALICE, DOC, '3laaaaaaaaaaa'), { createdAt: at, updatedAt: at, title: 'Report', document: { title: 'Report', pages: [] } });
// Only what the lists need: the rest is kept as it's used.
const release = (version) => writeServiceWorker(site, ['/assets/pages/all.js'], version);
await release('one');

const p = await open(ALICE);
await p.addInitScript(() => localStorage.setItem('docs:keep-app', '1'));
let from = new Map();
p.on('response', (response) => from.set(new URL(response.url()).pathname, response.fromServiceWorker()));
const goto = async (path) => { from = new Map(); await p.goto(origin + path); };
const list = () => p.waitForSelector('#app .home .doc-list__item:has-text("Report")');
const caches = () => p.evaluate(async () => (await window.caches.keys()).sort().join());

await step('the next time it\'s opened', async () => {
  await goto('/app');
  await list();
  await p.waitForFunction(() => navigator.serviceWorker.controller);
  await goto('/app?tab=x');
  await list();
  ok(from.get('/app') && from.get('/assets/pages/all.js') && from.get('/assets/app.css'), 'its page, code and styles come from the device', JSON.stringify([...from]));
  await goto('/app/document/3laaaaaaaaaaa');
  await p.waitForSelector('.ProseMirror');
  ok(from.get('/app/document/3laaaaaaaaaaa'), 'an editor\'s page too');
  const chunks = (await readdir(`${site}/assets/chunks`)).length;
  const kept = await p.evaluate(async () => (await (await window.caches.open('app-one')).keys()).map(({ url }) => new URL(url).pathname));
  ok(chunks && kept.some((path) => path.startsWith('/assets/chunks/')), 'code is kept once it\'s used');
  ok(!kept.some((path) => /^\/(fake|api)/.test(path)), 'and nobody\'s files are', kept.join());
});

await step('pages for everyone', async () => {
  for (const path of ['/marketplace', '/app/login', `/app/document/${ALICE}/3laaaaaaaaaaa`]) {
    const answers = [];
    const note = (response) => { if (new URL(response.url()).pathname === path) answers.push(response.fromServiceWorker()); };
    p.on('response', note);
    await p.goto(origin + path, { waitUntil: 'commit' }).catch(() => { /* it goes elsewhere */ });
    p.off('response', note);
    ok(answers.length && !answers.includes(true), `${path} comes from the network`, answers.join());
  }
});

await step('a new version', async () => {
  await goto('/app');
  await list();
  const update = async (version) => {
    await release(version);
    await p.evaluate(() => new Promise((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      void navigator.serviceWorker.getRegistration().then((registration) => registration.update());
    }));
  };
  await p.evaluate(() => { window.samePage = true; });
  await update('two');
  ok(await caches() === 'app-one,app-two', 'leaves the last one for tabs still on it', await caches());
  ok(await p.evaluate(() => window.samePage), 'and the page as it is');
  await p.click('.home__account:not(.bell)');
  await p.click('.account-menu a[href="/app/settings"]');
  await p.waitForFunction(() => window.location.pathname === '/app/settings' && !window.samePage);
  ok(true, 'until the next page is opened');
  await p.waitForSelector('#app h1');
  await p.waitForLoadState('networkidle');
  await update('three');
  // That's done just after it takes over.
  for (let i = 0; i < 20 && (await caches()).includes('app-one'); i += 1) await p.waitForTimeout(100);
  ok(await caches() === 'app-three,app-two', 'older ones are deleted', await caches());
});

await step('offline', async () => {
  await goto('/app');
  await list();
  await p.context().setOffline(true);
  await p.reload();
  await p.waitForSelector(':text("You\'re offline.")');
  ok(new URL(p.url()).pathname === '/app', 'says so, rather than asking to sign in');
  await p.context().setOffline(false);
  await p.waitForSelector('#app .home .doc-list__item:has-text("Report")');
  ok(true, 'and carries on once it\'s back');
});
ok(!p.errors.length, 'no errors on the page', p.errors.join());
await finish();
