// What the tests of sharing a document with people share: Alice, who has live
// editing, has a document in a folder. Nobody uses groups.
import { alice, dialog, DOCS, png, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, key, origin } from './harness.mjs';

export const SETTINGS = 'cc.coffeencode.docs.settings', REF = 'cc.coffeencode.drive.groupRef', SHARE = 'cc.coffeencode.docs.share', VERSION = 'cc.coffeencode.docs.version';
// Alice also uses public links.
db.space.set(key(ALICE, SETTINGS, 'self'), { features: ['docSharing', 'sharedEditing'], updatedAt: '2026-12-20T10:00:00.000Z' });
for (const did of [BOB, CAROL]) db.space.set(key(did, SETTINGS, 'self'), { features: [], updatedAt: '2026-12-20T10:00:00.000Z' });
export const DOC = '3lplanplanpla';
export const at = { own: `${origin}/app/document/${DOC}`, shared: '' };
export const line = (words) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: words } });
export const old = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, 'cc.coffeencode.docs.folder', '3lfolderfolde'), { name: 'Coast', createdAt: old });
// Her document, as it was at first.
export const reset = () => {
  db.space.set(key(ALICE, DOCS, DOC), {
    createdAt: old, updatedAt: old, title: 'Beach plan', folder: '3lfolderfolde', editorHistory: { v: 1, secret: 'TAKEN OUT' },
    document: { $type: 'pub.leaflet.document', title: 'Beach plan', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [line('Bring gloves.')] }] },
  });
  for (const n of ['a', 'b', 'c']) db.space.set(key(ALICE, VERSION, `3lversionver${n}`), { document: DOC, createdAt: old, kind: 'auto', title: 'Beach plan', content: { title: 'Beach plan', pages: [] } });
};
reset();

export const all = () => [...db.group].filter(([k]) => k.endsWith(`|${DOCS}|${DOC}`)).map(([k, v]) => ({ who: k.split('|')[1], ...v })).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
export const newest = () => JSON.stringify(all()[0] ?? null);
export const spaces = () => [...db.group.keys()].filter((k) => k.includes('|cc.coffeencode.drive.group|')).length;
export const share = async (page) => { await page.click('.doc-bar__share'); await page.waitForSelector('[data-share-dialog][open]'); };
export const add = async (page, handle, role) => {
  await page.locator('[data-share-handle]').fill(handle);
  await page.locator('[data-share-add] select').selectOption(role);
  await page.locator('[data-share-add] button').click();
};
export const status = (page) => page.locator('dialog[open] .share-dialog__status').first().textContent();
export const editorOn = (page) => page.waitForSelector('.ProseMirror', { timeout: 20000 });
export const setRole = async (page, who, role) => {
  await page.getByLabel(`What @${who} can do`).selectOption(role);
  if (role === 'remove') await dialog(page).getByRole('button', { name: 'Remove' }).click();
};

// Shared with Bob, both in it.
export const shareWithBob = async () => {
  await alice.goto(at.own);
  await editorOn(alice);
  await share(alice);
  await alice.waitForSelector('[data-share-add]');
  await add(alice, 'bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  at.shared = alice.url().split('?')[0];
  await editorOn(alice);
  await until(async () => await alice.locator('[data-share-dialog][open] .share-people .share-person').count() === 1, 'it is shared');
};
// An image pasted at the end, different for each `n`.
export const pasteImage = async (page, n = 0) => {
  await page.locator('.ProseMirror > p').last().click();
  await page.keyboard.press('End');
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], 'dot.png', { type: 'image/png' }));
    document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, [...Buffer.from(png, 'base64'), ...Array(n).fill(0)]);
};
// Uploads from this page take a while. Says when one has begun.
export const slowUploads = async (page, ms = 1500) => {
  let begun;
  const started = new Promise((resolve) => { begun = resolve; });
  await page.route('**/com.atproto.repo.uploadBlob**', async (route) => { begun(); await new Promise((r) => { setTimeout(r, ms); }); await route.continue().catch(() => {}); });
  return { started, stop: () => page.unroute('**/com.atproto.repo.uploadBlob**') };
};
