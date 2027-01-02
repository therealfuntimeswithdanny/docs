// Files locked with a password: that what's sent can't be read, that only the
// password opens one, and that they can be renamed, moved and deleted.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ALICE, browser, db, external, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const P = 'cc.coffeencode.drive.privateFile', F = 'cc.coffeencode.docs.folder', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z', PASSWORD = 'otter lamp river café';
db.blobs = new Map();
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['privateFiles'], updatedAt: now });
db.space.set(key(ALICE, 'cc.coffeencode.docs.document', '3laaaaaaaaaaa'), { createdAt: now, updatedAt: now, title: 'Report', document: { pages: [] } });

const dir = join(tmpdir(), `private-${process.pid}`, 'Taxes');
await mkdir(join(dir, '2026'), { recursive: true });
const line = 'account 12345678 owes nothing\n';
// Over the 5 MB limit, so it goes in parts.
const big = Buffer.from(line.repeat(Math.ceil((6 * 1024 * 1024) / line.length)));
await writeFile(join(dir, 'ledger.csv'), big);
await writeFile(join(dir, '2026', 'notes.html'), '<script>window.hacked=1</script>');

const p = await open(ALICE);
const item = (title) => p.locator('.doc-list__item', { hasText: title });
const files = () => priv(ALICE, P).map(({ value }) => value);
const named = (name) => files().filter((file) => file.name === name);
const status = () => p.locator('.image-upload [data-status]').innerText();
const uploaded = () => p.waitForFunction(() => document.querySelector('.image-upload [data-cancel]')?.textContent === 'Close');
const passwords = async (first, again = first) => { await p.fill('.image-upload [data-password]', first); await p.fill('.image-upload [data-again]', again); };

await step('choosing a password', async () => {
  await p.goto(origin + '/app');
  await p.waitForSelector('.doc-list__item');
  await p.click('[data-menu-button="upload"]');
  ok(!(await p.locator('[data-home-upload]').isVisible()), 'images have a switch of their own');
  await p.click('[data-home-upload-private]');
  await p.setInputFiles('[data-directory-input]', dir);
  await p.waitForSelector('.image-upload [data-chosen]:has-text("2 files")');
  const go = async () => { await p.click('.image-upload [data-go]'); return p.locator('.image-upload [data-setup]').isVisible(); };
  ok(await go(), 'there has to be one');
  await p.locator('.image-upload [data-password]').pressSequentially('short');
  await p.fill('.image-upload [data-again]', 'short');
  ok(await go(), 'a short one is refused');
  await passwords(PASSWORD, `${PASSWORD}s`);
  ok(await go() && !db.uploads, 'and two that differ');
  await p.check('.image-upload [data-show]');
  ok((await p.getAttribute('.image-upload [data-password]', 'type')) === 'text', 'it can be shown');
  await p.uncheck('.image-upload [data-show]');
  ok((await p.innerText('.image-upload')).includes('Nobody can reset it or recover it'), 'it says a lost password can\'t be recovered');
  await passwords(PASSWORD);
  await shot(p, 'private-1-upload');
  await p.click('.image-upload [data-go]');
  await uploaded();
  ok((await status()) === '2 files uploaded to Taxes.', 'both are uploaded', await status());
  await p.click('.image-upload [data-cancel]');
  await p.waitForSelector('[data-home-heading]:has-text("Taxes")');
});

await step('what was sent', async () => {
  const [ledger] = named('ledger.csv');
  ok(ledger.method === 'aes-256-gcm' && ledger.cost === 17 && ledger.parts.length === 2, 'locked with AES, in parts', `${ledger.method} ${ledger.cost} ${ledger.parts.length}`);
  ok([...db.blobs.values()].every((blob) => blob.length <= 5 * 1024 * 1024 && !blob.includes('account 12345678') && !blob.includes('<script>')), 'nothing uploaded can be read');
  ok(!JSON.stringify([...db.space.values()]).includes('otter'), 'the password isn\'t saved');
  ok(priv(ALICE, F).length === 2, 'folders are kept');
});

const unlock = async (title, password) => {
  await item(title).locator('.doc-list__link').click();
  await p.fill('.private-unlock [data-password]', password);
  await p.click('.private-unlock [data-go]');
};
await step('opening one', async () => {
  await unlock('ledger.csv', 'otter lamp river');
  await p.waitForSelector('.private-unlock [data-status]:has-text("isn\'t right")');
  ok(true, 'a wrong password opens nothing');
  await shot(p, 'private-2-wrong');
  await p.fill('.private-unlock [data-password]', PASSWORD);
  const [saved] = await Promise.all([p.waitForEvent('download'), p.click('.private-unlock [data-go]')]);
  ok(saved.suggestedFilename() === 'ledger.csv' && (await readFile(await saved.path())).equals(big), 'the right one gives back exactly the file');
  await p.waitForSelector('.private-unlock', { state: 'detached' });
  ok(true, 'and the window closes');
});

await step('the other method, and trouble', async () => {
  await p.click('[data-menu-button="upload"]');
  await p.click('[data-home-upload-private]');
  await p.setInputFiles('[data-files-input]', [{ name: '.env', mimeType: '', buffer: Buffer.from('KEY=1') }]);
  await passwords('another password');
  await p.selectOption('.image-upload [data-method]', 'xchacha20-poly1305');
  db.fail.add(`com.atproto.space.putRecord ${P}`);
  await p.click('.image-upload [data-go]');
  await uploaded();
  ok((await status()).includes('Sign out, then sign in again'), 'a sign-in from before says what to do', await status());
  db.fail.clear();
  await p.click('.image-upload [data-go]');
  await p.waitForFunction(() => document.querySelector('.image-upload [data-status]').textContent === '1 file uploaded to Taxes.');
  await p.click('.image-upload [data-cancel]');
  ok(named('.env').length === 1 && named('.env')[0].method === 'xchacha20-poly1305', 'trying again works, with the method picked');
  await p.waitForSelector('.image-upload', { state: 'detached' });
  await item('.env').locator('[data-download]').click();
  await p.fill('.private-unlock [data-password]', 'another password');
  const [saved] = await Promise.all([p.waitForEvent('download'), p.click('.private-unlock [data-go]')]);
  ok((await readFile(await saved.path())).toString() === 'KEY=1', 'and it opens');
  // A changed file is never handed over as if it were whole.
  const cid = named('ledger.csv')[0].parts[1].ref.$link, kept = db.blobs.get(cid);
  const changed = Buffer.from(kept);
  changed[100] ^= 1;
  db.blobs.set(cid, changed);
  await p.goto(p.url());
  await unlock('ledger.csv', PASSWORD);
  await p.waitForFunction(() => /damaged|couldn't be downloaded/.test(document.querySelector('.private-unlock [data-status]')?.textContent));
  ok(true, 'a file that was tampered with is refused');
  db.blobs.set(cid, kept);
  await p.keyboard.press('Escape');
});

await step('looking after them', async () => {
  await item('ledger.csv').locator('[data-rename]').click();
  await p.fill('.app-dialog input', 'renamed.csv');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('.doc-list__item:has-text("renamed.csv")');
  await item('renamed.csv').locator('[data-move]').click();
  await p.click('.org-pop__item:has-text("No folder")');
  await p.waitForFunction(() => ![...document.querySelectorAll('.doc-list__item')].some((row) => row.textContent.includes('renamed.csv')));
  await p.waitForTimeout(300);
  ok(named('renamed.csv')[0]?.key && !named('renamed.csv')[0].folder, 'renamed, and moved out of the folder');
  await p.goto(origin + '/app');
  await p.waitForSelector('.doc-list__item:has-text("renamed.csv")');
  await p.click('[data-home-layout="grid"]');
  await shot(p, 'private-3-grid');
  const [blob] = named('renamed.csv')[0].parts;
  await item('renamed.csv').locator('[data-delete]').click();
  await p.click('.app-dialog__danger');
  await p.waitForFunction(() => !document.body.textContent.includes('renamed.csv'));
  ok(!named('renamed.csv').length && !db.blobs.has(blob.ref.$link), 'deleting one deletes its file too');
});

await step('dropping', async () => {
  const drop = async () => {
    const data = await p.evaluateHandle(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['x'], 'dropped.pdf', { type: 'application/pdf' }));
      return transfer;
    });
    await p.dispatchEvent('.doc-list', 'drop', { dataTransfer: data });
    await p.waitForSelector('.image-upload [data-chosen]:has-text("1 file")');
  };
  await drop();
  ok(await p.locator('.image-upload [data-password]').isVisible(), 'files dropped on the page are locked');
  await p.keyboard.press('Escape');
});

ok(!external.some((url) => /cdn\.coffeencode|getBlob|uploadBlob/.test(url)), 'no file went anywhere else', external.join(' '));
ok(!p.errors.length, 'no page errors', p.errors.join(' | '));

await step('a phone, in the dark', async () => {
  Object.assign(db.space.get(key(ALICE, SET, 'self')), { theme: 'dark', features: ['privateFiles', 'images'] });
  const q = await open(ALICE, { viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
  await q.goto(origin + '/app');
  await q.waitForSelector('.doc-list__item');
  ok(!(await q.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'nothing spills over');
  await shot(q, 'private-4-phone');
  await q.click('[data-menu-button="upload"]');
  await q.click('[data-home-upload-private]');
  await q.waitForSelector('.image-upload[open]');
  await q.locator('.image-upload [data-go]').scrollIntoViewIfNeeded();
  ok(await q.locator('.image-upload [data-go]').isVisible(), 'the dialog can be scrolled to its end');
  await shot(q, 'private-5-phone-upload');
});
await rm(join(dir, '..'), { recursive: true, force: true });
await finish();
