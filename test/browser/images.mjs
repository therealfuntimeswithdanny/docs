// Uploading images and folders of them: that what's sent can't be read without
// the record, and that they can be seen, found, moved, renamed and deleted.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ALICE, browser, db, external, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const I = 'cc.coffeencode.drive.image', F = 'cc.coffeencode.docs.folder', SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z';
db.blobs = new Map();
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['images'], updatedAt: now });
db.space.set(key(ALICE, 'cc.coffeencode.docs.document', '3laaaaaaaaaaa'), { createdAt: now, updatedAt: now, title: 'Report', document: { pages: [] } });

// Real pictures, drawn by the browser: a small graph and a large noisy photo.
const artist = await browser.newPage();
const draw = async (hue, noise = 0) => Buffer.from(await artist.evaluate(([h, n]) => {
  const c = document.createElement('canvas');
  Object.assign(c, n ? { width: n, height: n } : { width: 640, height: 400 });
  const x = c.getContext('2d');
  if (n) {
    const d = x.createImageData(n, n);
    for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, i + 65536));
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
    x.putImageData(d, 0, 0);
  } else {
    x.fillStyle = '#fff'; x.fillRect(0, 0, 640, 400);
    x.fillStyle = `hsl(${h} 70% 50%)`;
    [120, 220, 160, 300].forEach((height, i) => x.fillRect(60 + i * 140, 380 - height, 90, height));
  }
  return c.toDataURL('image/png').split(',')[1];
}, [hue, noise]), 'base64');
const dir = join(tmpdir(), `images-${process.pid}`, 'Science fair');
await mkdir(join(dir, 'Trial 1'), { recursive: true });
const graph = await draw(210), photo = await draw(0, 1400);
await writeFile(join(dir, 'graph 1.png'), graph);
await writeFile(join(dir, 'graph 2.png'), await draw(20));
await writeFile(join(dir, 'Trial 1', 'photo.png'), photo);
await writeFile(join(dir, 'Trial 1', 'drawing.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><script>window.hacked=1</script><rect width="200" height="100" fill="teal"/></svg>');
await writeFile(join(dir, 'data.csv'), 'a,b');

const p = await open(ALICE);
const item = (title) => p.locator('.doc-list__item', { hasText: title });
const images = () => priv(ALICE, I).map(({ value }) => value);
const named = (name) => images().find((image) => image.name === name);
const status = () => p.locator('.image-upload [data-status]').innerText();
const uploaded = () => p.waitForFunction(() => document.querySelector('.image-upload [data-cancel]')?.textContent === 'Close');

await step('a folder', async () => {
  await p.goto(origin + '/app');
  await p.waitForSelector('.doc-list__item');
  await p.click('[data-menu-button="upload"]');
  await p.click('[data-home-upload]');
  ok(await p.locator('.image-upload [data-go]').isDisabled(), 'nothing to upload yet');
  await p.setInputFiles('[data-directory-input]', dir);
  await p.waitForSelector('.image-upload [data-chosen]:has-text("4 images")');
  ok((await p.innerText('[data-chosen]')).includes('1 other file isn\'t an image'), 'what isn\'t an image is counted');
  ok((await p.inputValue('.image-upload [data-name]')) === 'Science fair', 'the folder keeps its name');
  await shot(p, 'images-1-upload');
  await p.click('.image-upload [data-go]');
  await uploaded();
  ok((await status()) === '4 images uploaded to Science fair.', 'all four are uploaded', await status());
  await p.click('.image-upload [data-cancel]');
  await p.waitForSelector('[data-home-heading]:has-text("Science fair")');
  const folders = priv(ALICE, F), fair = folders.find(({ value }) => value.name === 'Science fair'), trial = folders.find(({ value }) => value.name === 'Trial 1');
  ok(folders.length === 2 && trial.value.parent === fair.rkey, 'both folders are made, one in the other');
  ok(named('graph 1.png').folder === fair.rkey && named('photo.png').folder === trial.rkey, 'each image is in its folder');
});

await step('what was sent', async () => {
  // Whole signatures: a few letters can turn up by chance in megabytes of encrypted bytes.
  const blobs = [...db.blobs.values()];
  ok(photo.length > 5 * 1024 * 1024 && named('photo.png').parts.length === 2, 'a large photo goes in parts', String(photo.length));
  ok(blobs.every((blob) => blob.length <= 5 * 1024 * 1024), 'no part is over the limit');
  ok(named('photo.png').thumb && !named('graph 1.png').thumb, 'only the large one has a small picture of its own');
  ok(blobs.every((blob) => !blob.includes(graph.subarray(0, 16)) && !blob.includes(Buffer.from('JFIF\0\x01')) && !blob.includes('<svg xmlns')), 'nothing uploaded is a readable picture');
  ok(blobs.every((blob) => !blob.includes(graph.subarray(60, 100))), 'nor holds a piece of one');
});

await step('seeing them', async () => {
  await p.waitForFunction(() => [...document.querySelectorAll('.image-thumb img')].filter((img) => img.naturalWidth).length === 2);
  ok(true, 'the list has small pictures');
  await p.click('[data-home-layout="grid"]');
  await p.waitForFunction(() => document.querySelectorAll('.doc-list--grid .image-thumb img').length === 2);
  await shot(p, 'images-2-folder');
  await item('graph 1.png').locator('.doc-list__link').click();
  await p.waitForFunction(() => document.querySelector('.image-viewer__stage img')?.naturalWidth === 640);
  await shot(p, 'images-3-viewer');
  const first = await p.innerText('.image-viewer [data-count]');
  await p.keyboard.press(first.startsWith('1') ? 'ArrowRight' : 'ArrowLeft');
  await p.waitForFunction(() => document.querySelector('.image-viewer [data-name]').textContent === 'graph 2.png');
  ok(true, 'arrow keys go to the next');
  await p.keyboard.press('Escape');
  await p.waitForSelector('.image-viewer', { state: 'detached' });
  ok(true, 'Escape closes it');
  await p.click('.folder-card__link');
  await p.waitForSelector('.doc-list__item:has-text("photo.png")');
  await item('photo.png').locator('.doc-list__link').click();
  await p.waitForFunction(() => document.querySelector('.image-viewer__stage img')?.naturalWidth === 1400);
  const [saved] = await Promise.all([p.waitForEvent('download'), p.click('.image-viewer [data-save]')]);
  ok(saved.suggestedFilename() === 'photo.png' && (await readFile(await saved.path())).equals(photo), 'a photo in parts comes back exactly as it was');
  await p.keyboard.press('Escape');
  await item('drawing.svg').locator('.doc-list__link').click();
  await p.waitForSelector('.image-viewer__stage img');
  ok((await p.getAttribute('.image-viewer__stage img', 'src')).startsWith('data:') && !(await p.evaluate(() => window.hacked)), 'an SVG\'s script can\'t run');
  await p.keyboard.press('Escape');
});

await step('doing it again', async () => {
  await p.goto(origin + '/app');
  await p.waitForSelector('.folder-card');
  ok((await item('.png').count()) === 0 && (await item('Report').count()) === 1, 'All files leaves out images in folders');
  ok((await p.innerText('.folder-card')).includes('4 images'), 'the folder says how many it has');
  await p.fill('[data-home-search]', 'graph');
  ok((await item('graph').count()) === 2, 'and search finds them');
  await p.fill('[data-home-search]', '');
  const uploads = db.uploads;
  await p.click('[data-menu-button="upload"]');
  await p.click('[data-home-upload]');
  await p.setInputFiles('[data-directory-input]', dir);
  await p.click('.image-upload [data-go]');
  await uploaded();
  ok((await status()) === '4 images were already there.' && db.uploads === uploads && priv(ALICE, F).length === 2, 'nothing is uploaded twice', await status());
  await p.click('.image-upload [data-cancel]');
});

await step('trouble', async () => {
  await p.goto(origin + '/app');
  await p.waitForSelector('.doc-list__item');
  await p.click('[data-menu-button="upload"]');
  await p.click('[data-home-upload]');
  await p.selectOption('.image-upload [data-where]', { label: 'Science fair' });
  await p.setInputFiles('[data-files-input]', [{ name: 'late.png', mimeType: 'image/png', buffer: graph }]);
  db.fail.add(`com.atproto.space.putRecord ${I}`);
  await p.click('.image-upload [data-go]');
  await uploaded();
  ok((await status()).includes('Sign out, then sign in again'), 'a sign-in from before says what to do', await status());
  db.fail.clear();
  await p.click('.image-upload [data-go]');
  await p.waitForFunction(() => document.querySelector('.image-upload [data-status]').textContent === '1 image uploaded to Science fair.');
  ok(images().filter(({ name }) => name === 'late.png').length === 1, 'trying again works');
  await p.click('.image-upload [data-cancel]');
});

await step('looking after them', async () => {
  await p.waitForSelector('.doc-list__item:has-text("late.png")');
  await item('late.png').locator('[data-rename]').click();
  await p.fill('.app-dialog input', 'final.png');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('.doc-list__item:has-text("final.png")');
  await item('final.png').locator('[data-move]').click();
  await p.click('.org-pop__item:has-text("No folder")');
  await p.waitForFunction(() => ![...document.querySelectorAll('.doc-list__item')].some((row) => row.textContent.includes('final.png')));
  await p.waitForTimeout(300);
  ok(named('final.png') && !named('final.png').folder && named('final.png').key, 'renamed, and moved out of the folder');
  await p.goto(origin + '/app');
  const [blob] = named('final.png').parts;
  await item('final.png').locator('[data-delete]').click();
  await p.click('.app-dialog__danger');
  await p.waitForFunction(() => !document.body.textContent.includes('final.png'));
  ok(!named('final.png') && !db.blobs.has(blob.ref.$link), 'deleting one deletes its file too');
});

await step('dropping', async () => {
  const data = await p.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))], 'dropped.png', { type: 'image/png' }));
    return transfer;
  }, graph.toString('base64'));
  await p.dispatchEvent('.doc-list', 'drop', { dataTransfer: data });
  await p.waitForSelector('.image-upload [data-chosen]:has-text("1 image")');
  ok(true, 'images dropped on the page are taken');
  await p.keyboard.press('Escape');
});

ok(!external.some((url) => /cdn\.coffeencode|getBlob|uploadBlob/.test(url)), 'no image went through the image cache', external.join(' '));
ok(!p.errors.length, 'no page errors', p.errors.join(' | '));

await step('a phone, in the dark', async () => {
  db.space.get(key(ALICE, SET, 'self')).theme = 'dark';
  const q = await open(ALICE, { viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
  await q.goto(origin + '/app');
  await q.click('.folder-card__link');
  await q.waitForSelector('.image-thumb img');
  ok(!(await q.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'nothing spills over');
  await shot(q, 'images-4-phone');
  await q.click('[data-menu-button="upload"]');
  await q.click('[data-home-upload]');
  await q.waitForSelector('.image-upload[open]');
  await shot(q, 'images-5-phone-upload');
  ok(await q.locator('.image-upload [data-go]').isVisible(), 'the dialog fits');
});
await step('turned off', async () => {
  db.space.get(key(ALICE, SET, 'self')).features = [];
  const q = await open(ALICE);
  await q.goto(origin + '/app');
  await q.waitForSelector('.doc-list__item');
  await q.click('[data-menu-button="upload"]');
  ok(!(await q.locator('[data-home-upload]').isVisible()) && images().length === 4, 'the button goes and the images stay');
});
await rm(join(dir, '..'), { recursive: true, force: true });
await finish();
