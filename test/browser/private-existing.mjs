// Encrypting what's already in AT Drive: that all of it goes in and comes back,
// that nothing readable is left, and that the original outlives any trouble.
import { ALICE, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const [D, V, S, SV, X, FORM, IMAGE, P, F, SHARE, SET] = ['docs.document', 'docs.version', 'docs.sheet', 'docs.sheetVersion', 'drive.deck', 'drive.form', 'drive.image', 'drive.privateFile', 'docs.folder', 'docs.share', 'docs.settings'].map((name) => `cc.coffeencode.${name}`);
const now = '2026-12-20T10:00:00.000Z', PASSWORD = 'otter lamp river';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
db.blobs = new Map();
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['privateFiles', 'images', 'sheets', 'decks'], updatedAt: now });
const folder = (rkey, name, parent) => db.space.set(key(ALICE, F, rkey), { $type: F, name, createdAt: now, ...(parent ? { parent } : {}) });
folder('3lfoldera2222', 'Secret');
folder('3lfolderb2222', 'Inside', '3lfoldera2222');

const p = await open(ALICE);
await p.goto(origin + '/app');
await p.waitForSelector('.folder-card');
// A picture as the app uploads one.
const picture = await p.evaluate(async (bytes) => (await (await fetch('/fake/xrpc/com.atproto.repo.uploadBlob', { method: 'POST', headers: { 'content-type': 'image/png' }, body: new Uint8Array(bytes) })).json()).blob, [...PNG]).catch(() => undefined);
const body = (text, image) => ({ $type: 'pub.leaflet.document', title: 'Diary', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
  { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: text } },
  ...(image ? [{ $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.image', image, aspectRatio: { width: 1, height: 1 } } }] : []),
] }] });
const doc = (rkey, title, more = {}) => db.space.set(key(ALICE, D, rkey), { $type: D, createdAt: now, updatedAt: now, title, document: { ...body('a secret diary', more.picture), title }, ...(more.folder ? { folder: more.folder } : {}) });
ok(Boolean(picture?.ref), 'a picture is there to use');
doc('3ldiary222222', 'Diary', { picture, folder: '3lfoldera2222' });
db.space.set(key(ALICE, V, '3lversion2222'), { $type: V, document: '3ldiary222222', createdAt: now, kind: 'manual', name: 'First', content: body('an older secret') });
doc('3lother222222', 'Other');
db.space.set(key(ALICE, V, '3lversion3333'), { $type: V, document: '3lother222222', createdAt: now, kind: 'auto', content: body('not this one') });
doc('3lshared22222', 'Public', { folder: '3lfoldera2222' });
db.repo.set(key(ALICE, SHARE, '3lshared22222'), { $type: SHARE, title: 'Public', document: body('public'), createdAt: now, updatedAt: now });
const sheet = (rkey, title, more) => db.space.set(key(ALICE, S, rkey), { $type: S, createdAt: now, updatedAt: now, title, workbook: { tabs: [{ id: 'a', name: 'Sheet1', rows: 10, cols: 5, cells: { A1: { v: 'salary' } } }] }, ...more });
sheet('3lbudget22222', 'Budget', { folder: '3lfolderb2222', tags: ['3ltag22222222'] });
db.space.set(key(ALICE, SV, '3lversion4444'), { $type: SV, sheet: '3lbudget22222', createdAt: now, kind: 'auto', content: { tabs: [] } });
sheet('3lanswers2222', 'Answers', { form: '3lform2222222', folder: '3lfoldera2222' });
db.space.set(key(ALICE, FORM, '3lform2222222'), { $type: FORM, createdAt: now, updatedAt: now, title: 'Survey', items: [], settings: {}, sheet: { rkey: '3lanswers2222', tab: 'a', columns: [], rows: [] }, folder: '3lfoldera2222' });
db.space.set(key(ALICE, X, '3ldeck2222222'), { $type: X, createdAt: now, updatedAt: now, title: 'Pitch', deck: { slides: [] }, folder: '3lfoldera2222' });

const item = (title) => p.locator('.doc-list__item', { hasText: title });
const at = (collection, rkey) => db.space.get(key(ALICE, collection, rkey));
const locked = (name) => priv(ALICE, P).map(({ value }) => value).find((value) => value.name === name);
const choose = async () => { await p.fill('.private-lock [data-password]', PASSWORD); await p.fill('.private-lock [data-again]', PASSWORD); };
const ended = () => p.waitForFunction(() => document.querySelector('.private-lock [data-cancel]')?.textContent === 'Close');
const unlock = async (title, press = '[data-go]') => {
  await item(title).locator('.doc-list__link').click();
  await p.fill('.private-unlock [data-password]', PASSWORD);
  await p.click(`.private-unlock ${press}`);
  await p.waitForSelector('.private-unlock', { state: 'detached' });
};
const before = new Map([[D, '3ldiary222222'], [V, '3lversion2222'], [S, '3lbudget22222'], [SV, '3lversion4444'], [X, '3ldeck2222222']].map(([c, rkey]) => [key(ALICE, c, rkey), JSON.stringify(at(c, rkey))]));

await step('trouble leaves the original', async () => {
  await p.goto(origin + '/app');
  await item('Diary').locator('[data-lock]').click();
  await choose();
  await shot(p, 'existing-1-lock');
  db.fail.add(`com.atproto.space.putRecord ${P}`);
  await p.click('.private-lock [data-go]');
  await ended();
  ok((await p.innerText('.private-lock [data-status]')).startsWith('0 of 1 file encrypted.') && at(D, '3ldiary222222') && at(V, '3lversion2222') && !priv(ALICE, P).length, 'nothing is lost', await p.innerText('.private-lock [data-status]'));
  db.fail.clear();
  await p.click('.private-lock [data-cancel]');
});

await step('a document', async () => {
  await item('Diary').locator('[data-lock]').click();
  await choose();
  await p.click('.private-lock [data-go]');
  await p.waitForSelector('.private-lock', { state: 'detached' });
  await p.waitForSelector('.doc-list__item:has-text("Encrypted document")');
  ok(!at(D, '3ldiary222222') && !at(V, '3lversion2222') && at(V, '3lversion3333'), 'the original goes, with its versions and no one else\'s');
  ok(!JSON.stringify([...db.space.values()].filter((value) => value.$type === P)).includes('secret') && ![...db.blobs.values()].some((blob) => blob.includes('secret') || blob.includes('IHDR')), 'nothing readable is left');
  ok(locked('Diary').holds === 'document' && locked('Diary').folder === '3lfoldera2222' && locked('Diary').createdAt === now, 'it stays in its folder');
  await unlock('Diary');
  await p.waitForSelector('.app-toast:has-text("ordinary document")');
  for (const [c, rkey] of [[D, '3ldiary222222'], [V, '3lversion2222']]) ok(JSON.stringify(Object.entries(at(c, rkey)).sort()) === JSON.stringify(Object.entries(JSON.parse(before.get(key(ALICE, c, rkey)))).sort()), `${c} comes back the same`);
  ok(db.blobs.get(picture.ref.$link)?.equals(PNG) && !priv(ALICE, P).length, 'with its picture, and the encrypted copy goes');
});

await step('a folder', async () => {
  await p.goto(origin + '/app');
  await p.locator('.folder-card:has-text("Secret")').hover();
  await p.locator('.folder-card:has-text("Secret") [data-lock]').click();
  const about = await p.innerText('.private-lock [data-about]');
  ok(about.includes('2 documents, 2 spreadsheets and 1 presentation') && about.includes('1 form can\'t be encrypted'), 'it says what will be', about);
  await choose();
  await p.selectOption('.private-lock [data-method]', 'xchacha20-poly1305');
  await p.click('.private-lock [data-go]');
  await ended();
  const said = await p.innerText('.private-lock [data-progress]');
  ok(said.includes('3 of 5 files encrypted.') && said.includes('Public: It has a public link.') && said.includes('Answers: A form puts its responses in it.'), 'and what wasn\'t, and why', said);
  await shot(p, 'existing-2-folder');
  await p.click('.private-lock [data-cancel]');
  ok(at(D, '3lshared22222') && at(S, '3lanswers2222') && pub(ALICE, SHARE).length === 1, 'those are left alone');
  ok(!at(D, '3ldiary222222') && !at(S, '3lbudget22222') && !at(SV, '3lversion4444') && !at(X, '3ldeck2222222') && at(D, '3lother222222'), 'the rest are gone, and nothing outside the folder is');
  ok(locked('Budget').folder === '3lfolderb2222' && locked('Budget').method === 'xchacha20-poly1305', 'one in a folder inside stays there');
});

await step('renamed while locked', async () => {
  await item('Diary').locator('[data-rename]').click();
  await p.fill('.app-dialog input', 'Journal');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('.doc-list__item:has-text("Journal")');
  await unlock('Journal');
  ok(at(D, '3ldiary222222').title === 'Journal' && at(D, '3ldiary222222').document.title === 'Journal', 'the new name is kept');
  await unlock('Budget');
  await unlock('Pitch');
  for (const [c, rkey] of [[S, '3lbudget22222'], [SV, '3lversion4444'], [X, '3ldeck2222222']]) ok(JSON.stringify(Object.entries(at(c, rkey)).sort()) === JSON.stringify(Object.entries(JSON.parse(before.get(key(ALICE, c, rkey)))).sort()), `${c} comes back the same`);
});

await step('an image', async () => {
  await p.click('[data-menu-button="upload"]');
  await p.click('[data-home-upload]');
  await p.selectOption('.image-upload [data-where]', { label: 'No folder' });
  await p.setInputFiles('[data-files-input]', [{ name: 'dot.png', mimeType: 'image/png', buffer: PNG }]);
  await p.click('.image-upload [data-go]');
  await p.waitForFunction(() => document.querySelector('.image-upload [data-cancel]')?.textContent === 'Close');
  await p.click('.image-upload [data-cancel]');
  await item('dot.png').locator('[data-lock]').click();
  await choose();
  await p.click('.private-lock [data-go]');
  await p.waitForSelector('.doc-list__item:has-text("Encrypted image")');
  ok(!priv(ALICE, IMAGE).length, 'the image goes');
  await item('dot.png').locator('.doc-list__link').click();
  await p.fill('.private-unlock [data-password]', PASSWORD);
  const [saved] = await Promise.all([p.waitForEvent('download'), p.click('.private-unlock [data-go]')]);
  const { readFile } = await import('node:fs/promises');
  ok((await readFile(await saved.path())).equals(PNG) && locked('dot.png'), 'it can be downloaded as it was, and stays locked');
  await p.waitForSelector('.private-unlock', { state: 'detached' });
  await unlock('dot.png', '[data-back]');
  ok(priv(ALICE, IMAGE)[0]?.value.mimeType === 'image/png' && !locked('dot.png'), 'or be an image again');
  await item('dot.png').locator('.doc-list__link').click();
  await p.waitForFunction(() => document.querySelector('.image-viewer__stage img')?.naturalWidth === 1);
  ok(true, 'which opens');
  await p.keyboard.press('Escape');
});

ok(!p.errors.length, 'no page errors', p.errors.join(' | '));
await step('a phone', async () => {
  const q = await open(ALICE, { viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
  await q.goto(origin + '/app');
  await q.waitForSelector('.doc-list__item');
  ok(!(await q.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'nothing spills over');
  await shot(q, 'existing-3-phone');
});
await finish();
