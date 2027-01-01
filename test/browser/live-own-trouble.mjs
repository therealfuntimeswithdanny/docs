// A document of your own on two devices, when something goes wrong or happens at
// the same moment.
import { bothTogether, device, DOCUMENT, documentOf, put, SET, stored, together, until, wait } from './live-own-setup.mjs';
import { ALICE, BOB, cidOf, db, finish, key, live, ok, open, origin, shot, step } from './harness.mjs';

const at = (rkey) => `/app/document/${rkey}`;
const text = (page) => page.locator('.ProseMirror').evaluate((el) => [...el.children].map((c) => { const copy = c.cloneNode(true); copy.querySelectorAll('.live-cursor').forEach((x) => x.remove()); return copy.textContent; }).join('\n'));
const has = async (page, words) => (await text(page)).includes(words);
const typeAtEnd = async (page, words) => { await page.locator('.ProseMirror > p').last().click(); await page.keyboard.press('End'); await page.keyboard.type(words); };
const body = (rkey) => JSON.stringify(stored(DOCUMENT, rkey)?.document ?? null);
const shown = (page) => page.waitForSelector('.ProseMirror > p', { timeout: 15000 });
const make = (rkey) => put(DOCUMENT, documentOf('Plan', 'Hello'), rkey);
const pair = async (rkey) => { make(rkey); const a = await device(at(rkey)); await shown(a); const b = await device(at(rkey)); await shown(b); await bothTogether(a, b); return [a, b]; };
const done = async (...pages) => { for (const page of pages) { ok(!page.errors.length, 'no errors on the page', page.errors); await page.context().close(); } };
const counted = (page) => { const seen = { loads: 0 }; page.on('load', () => { seen.loads += 1; }); return seen; };
const hours = (n) => live.worker.db.prepare('INSERT OR REPLACE INTO live_usage (month, owner, seconds, messages) VALUES (?, ?, ?, 10)').bind(new Date().toISOString().slice(0, 7), ALICE, Math.round(n * 3600)).run();

await step('three open it at the same moment', async () => {
  make('3lsamesamesam');
  db.space.set(key(ALICE, SET, 'self'), { ...stored(SET, 'self'), liveKeys: undefined });
  const frames = [];
  const all = await Promise.all([1, 2, 3].map(async () => { const page = await open(ALICE); page.on('websocket', (ws) => { ws.on('framesent', ({ payload }) => frames.push(String(payload))); ws.on('framereceived', ({ payload }) => frames.push(String(payload))); }); await page.goto(origin + at('3lsamesamesam')); return page; }));
  for (const page of all) await shown(page);
  await until(async () => (await Promise.all(all.map(together))).every(Boolean), 'all three get into the same session', 25000);
  await typeAtEnd(all[0], ' Secretwords.');
  await until(async () => (await Promise.all(all.map((page) => has(page, 'Secretwords')))).every(Boolean), 'and see the same');
  await until(() => body('3lsamesamesam').includes('Secretwords'), 'it’s saved');
  ok(frames.length > 10 && !frames.some((frame) => /Secretwords|Hello|Plan/.test(frame)), 'the server is never sent a word of it', frames.length);
  ok(!frames.some((frame) => frame.includes(stored(SET, 'self').liveKeys[0].key)), 'nor the key');
  await done(...all);
});

await step('a picture', async () => {
  const [a, b] = await pair('3lpicturepic');
  // A host that says it gives the file to anyone, and then the public copy isn't there.
  let asked = 0;
  await b.context().route(/com\.atproto\.sync\.getBlob/, (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '' }));
  await b.context().route('https://cdn.coffeencode.cc/**', (route) => { asked += 1; return route.fulfill({ status: 404, body: '' }); });
  await a.locator('.ProseMirror > p').last().click();
  await a.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))], 'dot.png', { type: 'image/png' }));
    document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  });
  await until(() => b.evaluate(() => { const img = document.querySelector('.ProseMirror figure img'); return Boolean(img?.src && img.naturalWidth); }), 'one added on one device shows on the other');
  ok(asked > 0, 'read from the account once the public copy turned out to be missing', asked);
  await until(() => body('3lpicturepic').includes('blocks.image'), 'and is saved');
  await done(a, b);
});

await step('a picture that can\'t be read', async () => {
  const kept = stored(DOCUMENT, '3lpicturepic');
  put(DOCUMENT, { title: kept.title, document: kept.document }, '3lpicturegone');
  const page = await open(ALICE);
  let gone = true;
  await page.context().route(/getBlob/, (route) => (gone ? route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, json: { error: 'BlobNotFound' } }) : route.fallback()));
  await page.goto(origin + at('3lpicturegone'));
  const block = page.locator('.doc-atom--image');
  await block.getByText('This image couldn\'t be loaded.').waitFor({ timeout: 15000 });
  ok(true, 'says so in its place');
  await shot(page, 'image-unavailable');
  gone = false;
  await block.getByRole('button', { name: 'Try again' }).click();
  await until(() => block.locator('figure img').evaluate((img) => img.naturalWidth > 0), 'and shows after trying again');
  ok(!await block.getByText('This image couldn\'t be loaded.').count(), 'with nothing over it');
  await done(page);
});

await step('an SVG added before, which the host keeps as XML', async () => {
  const bytes = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>');
  const kept = structuredClone(stored(DOCUMENT, '3lpicturepic'));
  const { block } = kept.document.pages[0].blocks.find((b) => b.block.image);
  block.image = { ...block.image, ref: { $link: cidOf(bytes) }, mimeType: 'application/xml', size: bytes.length };
  db.blobs.set(cidOf(bytes), bytes);
  put(DOCUMENT, { title: kept.title, document: kept.document }, '3lsvgsvgsvgsv');
  const page = await device(at('3lsvgsvgsvgsv'));
  await until(() => page.locator('.doc-atom--image figure img').evaluate((img) => img.naturalWidth === 40), 'shows too');
  await done(page);
});

await step('shared with someone from one of them', async () => {
  const [a, b] = await pair('3lsharesharesh');
  for (const page of [a, b]) await page.context().route('https://public.api.bsky.app/**resolveHandle**', (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { did: BOB } }));
  await typeAtEnd(b, ' Last words.');
  await until(() => has(a, 'Last words.'), 'typed on the other first');
  await a.click('.doc-bar__share');
  await a.waitForSelector('[data-share-add]');
  await a.locator('[data-share-handle]').fill('bob.test');
  await a.locator('[data-share-add] select').selectOption('editor');
  await a.locator('[data-share-add] button').click();
  await a.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  await b.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  await shown(a); await shown(b);
  ok(await has(a, 'Last words.') && await has(b, 'Last words.'), 'both go where it is now, with everything in it');
  ok(!stored(DOCUMENT, '3lsharesharesh'), 'and nothing is left behind');
  await done(a, b);
});

await step('it closes before anything is saved', async () => {
  const [a, b] = await pair('3lcrashcrashc');
  db.fail.add(`com.atproto.space.putRecord ${DOCUMENT}`);
  await typeAtEnd(a, ' Never saved.');
  await until(() => has(b, 'Never saved.'), 'typed, and passed on');
  // Gone without a word, as when a battery dies.
  await a.context().close(); await b.context().close();
  db.fail.clear();
  ok(!body('3lcrashcrashc').includes('Never saved.'), 'it isn’t in the saved copy');
  const c = await device(at('3lcrashcrashc'));
  await shown(c);
  await until(async () => await has(c, 'Never saved.') && body('3lcrashcrashc').includes('Never saved.'), 'a third device still gets it, and saves it');
  await done(c);
});

await step('the server goes away', async () => {
  const [a, b] = await pair('3lserverserve');
  const loads = [counted(a), counted(b)];
  live.down = true;
  for (const s of [...live.sockets]) s.cut();
  await typeAtEnd(a, ' Without it.');
  await until(() => loads[0].loads >= 1 && loads[1].loads >= 1, 'each goes back to its own');
  await shown(a); await shown(b);
  await until(() => body('3lserverserve').includes('Without it.'), 'what was typed is saved');
  await typeAtEnd(b, ' Over it?');
  await b.keyboard.press('Control+s');
  await wait(1200);
  ok(body('3lserverserve').includes('Without it.'), 'and never saved over');
  live.down = false;
  await until(async () => (await together(a)) && (await together(b)) || (await b.getByText('has changed').count()) > 0, 'once it’s back they find each other, or ask', 20000);
  ok(loads[0].loads < 5 && loads[1].loads < 5, 'without going round in circles', loads);
  await done(a, b);
});

await step('no hours left', async () => {
  await hours(7);
  make('3lhourshours');
  const a = await device(at('3lhourshours')); await shown(a);
  const b = await device(at('3lhourshours')); await shown(b);
  const loads = [counted(a), counted(b)];
  await wait(1500);
  ok(!await together(a) && !await together(b) && !loads[0].loads && !loads[1].loads, 'each has it on its own, and stays put', loads);
  await typeAtEnd(a, ' First.');
  await a.keyboard.press('Control+s');
  await until(() => body('3lhourshours').includes('First.'), 'one saves');
  await typeAtEnd(b, ' Second.');
  await b.keyboard.press('Control+s');
  await b.getByRole('heading', { name: 'This document has changed' }).waitFor();
  ok(body('3lhourshours').includes('First.'), 'and the other is asked, as before');
  await done(a, b);
  await hours(0);
  // Used up while they're in it.
  const [c, d] = await pair('3lcapcapcapca');
  await typeAtEnd(c, ' Before the end.');
  await live.worker.call(ALICE, 'PUT', `/api/live-admin/people/${ALICE}`, { hours: 0 });
  await hours(7);
  await typeAtEnd(d, ' And this.');
  await until(() => body('3lcapcapcapca').includes('Before the end.'), 'running out in the middle, it’s still saved');
  await live.worker.call(ALICE, 'PUT', `/api/live-admin/people/${ALICE}`, { hours: null });
  await hours(0);
  await done(c, d);
});

await step('a sign-in from before live editing', async () => {
  db.fail.add('liveEditing');
  make('3loldoldoldol');
  const a = await device(at('3loldoldoldol')); await shown(a);
  const b = await device(at('3loldoldoldol')); await shown(b);
  await typeAtEnd(a, ' Works.');
  await a.keyboard.press('Control+s');
  await until(() => body('3loldoldoldol').includes('Works.'), 'opens and saves as ever, with nothing said');
  ok(!await a.locator('.app-toast').count(), 'and no message');
  db.fail.clear();
  await done(a, b);
});
await live.worker.stop();
await finish();
