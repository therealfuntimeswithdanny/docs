// Publishing a document as a post: making a publication, publishing, reading it
// signed out, updating it, and taking it down.
import { ALICE, BOB, IMG, db, finish, key, ok, open, origin, pub, shot, step } from './harness.mjs';
import { publicationAddress, publicationUri } from '../../src/shared/publishing.ts';
const D = 'cc.coffeencode.docs.document', SET = 'cc.coffeencode.docs.settings', POST = 'site.standard.document', PUB = 'site.standard.publication';
const now = '2026-12-20T10:00:00.000Z', K = '3laaaaaaaaaaa';
const t = (plaintext) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext } });
for (const did of [ALICE, BOB]) db.space.set(key(did, SET, 'self'), { $type: SET, theme: 'light', features: did === ALICE ? ['publishing'] : [], updatedAt: now });
const doc = (title) => ({
  $type: D, createdAt: now, updatedAt: now, title, folder: 'secret-folder',
  document: { $type: 'pub.leaflet.document', author: ALICE, title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
    t('We left before sunrise and took the coast road north.'),
    { block: { $type: 'pub.leaflet.blocks.image', image: { $type: 'blob', ref: { $link: IMG }, mimeType: 'image/png', size: 70 }, aspectRatio: { width: 1, height: 1 } } },
    { block: { $type: 'pub.leaflet.blocks.header', level: 2, plaintext: 'The first day' } },
    t('It rained until noon.'),
  ] }] },
});
db.space.set(key(ALICE, D, K), doc('A week on the coast'));
db.space.set(key(BOB, D, K), doc('Bob'));
const posts = () => pub(ALICE, POST);
const until = async (check) => { for (let i = 0; i < 80; i += 1) { if (await check()) return true; await new Promise((r) => { setTimeout(r, 50); }); } return false; };
const p = await open(ALICE);
const fromFile = async (page, name) => { await page.click('.doc-menubar button:has-text("File")'); await page.click(`[role="menuitem"]:has-text("${name}")`); };
const go = '.publish .button--primary';
const says = (text) => until(async () => (await p.locator('.publish .share-dialog__status').innerText()).includes(text));
let site;

await step('making a publication and publishing', async () => {
  await p.goto(`${origin}/app/document/${K}`);
  await p.waitForSelector('.ProseMirror');
  await fromFile(p, 'Publish');
  await p.waitForSelector('.publish button:has-text("New publication")');
  ok(await until(async () => (await p.locator('.publish__lede').innerText()).includes('Make one')) && await p.locator(go).isDisabled(), 'nothing to publish to yet');
  await p.click('.publish button:has-text("New publication")');
  await p.fill('.app-dialog:not(.publish) input', 'Alice by the sea');
  await p.fill('.app-dialog:not(.publish) textarea', 'Trips, mostly wet ones.');
  await p.click('button:has-text("Create publication")');
  ok(await says('is ready'), 'the publication is made');
  const [made] = pub(ALICE, PUB);
  ok(made.value.url === publicationAddress(ALICE, made.rkey) && made.value.name === 'Alice by the sea', 'its record', JSON.stringify(made));
  site = made.rkey;
  ok(!posts().length, 'and nothing is public yet');
  await p.fill('.publish input[type="text"]', 'travel, #coast');
  await shot(p, 'publish');
  await p.click(go);
  ok(await says('Published.'), 'published');
  const [post] = posts();
  ok(post.rkey === K && post.value.site === publicationUri(ALICE, site) && post.value.path === `/${K}`, 'the post\'s record', JSON.stringify(post));
  ok(post.value.tags.join() === 'travel,coast' && post.value.content.pages[0].blocks.length === 4 && !JSON.stringify(post).includes('secret-folder'), 'has the text and tags, not the folder');
  await shot(p, 'publish-done');
});

await step('reading it, signed out', async () => {
  const href = await p.locator('.publish a').getAttribute('href');
  const q = await open('');
  await q.goto(`${origin}${href}`);
  await q.waitForSelector('[data-post-body] h1');
  ok((await q.locator('h1:visible').innerText()) === 'A week on the coast' && await q.locator('[data-post-body]').getByText('It rained').isVisible(), 'the post shows');
  ok(await until(async () => (await q.locator('[data-post-body] img[data-blob-cid]').getAttribute('src'))?.includes('cdn.coffeencode.cc')), 'its picture loads through atCDN');
  await q.waitForTimeout(300);
  await shot(q, 'post');
  await q.click('[data-publication-link]');
  await q.waitForSelector('.publication__post');
  ok((await q.locator('.publication__post').innerText()).includes('We left before sunrise'), 'the publication lists it with a summary');
  await shot(q, 'publication');
  await q.goto(`${origin}/p/${ALICE}/${site}/3lnothing`);
  ok(await q.getByText('This post isn\'t here').isVisible({ timeout: 4000 }).catch(() => false) || await until(() => q.getByText('This post isn\'t here').isVisible()), 'a wrong link says so');
  ok(!q.errors.length, 'no errors', q.errors.join());
});

await step('edits wait until the post is updated', async () => {
  await p.click('.publish button:has-text("Close")');
  await p.click('.ProseMirror p:has-text("It rained until noon.")');
  await p.keyboard.press('End');
  await p.keyboard.type(' Then the sun came out.');
  await p.keyboard.press('ControlOrMeta+s');
  ok(await until(() => JSON.stringify(db.space.get(key(ALICE, D, K))).includes('sun came out')), 'the document is saved');
  ok(!JSON.stringify(posts()).includes('sun came out'), 'the post isn\'t changed');
  await fromFile(p, 'Publish');
  ok(await until(async () => (await p.locator('.publish__lede').innerText()).includes('changed the document since')), 'the window says it changed');
  ok(await p.locator('.publish textarea').inputValue() === '' && await p.locator('.publish input[type="text"]').inputValue() === 'travel, coast', 'its details are filled in');
  const at = posts()[0].value.publishedAt;
  await p.click(go);
  ok(await says('up to date'), 'updated');
  const { value } = posts()[0];
  ok(JSON.stringify(value).includes('sun came out') && value.publishedAt === at && value.updatedAt, 'the post has it, and when it was first published');
  ok((await p.locator('.publish__lede').innerText()).includes('matches'), 'and the window says they match');
});

await step('a refused permission offers signing in again', async () => {
  db.fail.add(`com.atproto.repo.putRecord ${POST}`);
  await p.click(go);
  ok(await until(() => p.locator('.publish button:has-text("Sign in again")').isVisible()), 'the button shows');
  db.fail.clear();
  await p.click('.publish button:has-text("Close")');
});

await step('taking it down, and deleting', async () => {
  await fromFile(p, 'Publish');
  await p.click('.publish button:has-text("Unpublish")');
  ok(await says('The post is down') && !posts().length, 'unpublished');
  await p.click(go);
  ok(await says('Published.') && posts().length === 1, 'published again');
  const s = await open(ALICE);
  db.repo.set(key(ALICE, PUB, '3lleaf'), { $type: PUB, name: 'On Leaflet', url: 'https://alice.leaflet.pub' });
  await s.goto(`${origin}/app/settings`);
  await s.waitForSelector('[data-publications-list] li');
  ok(await s.locator('[data-publications-list] li').count() === 2 && await s.locator('[data-publication-edit]:visible').count() === 1, 'Settings lists both, and edits only AT Drive\'s');
  await s.locator('[data-settings-publications]').scrollIntoViewIfNeeded();
  await shot(s, 'publications-settings');
  await s.click('[data-publication-edit]:visible');
  await s.fill('.app-dialog input', 'Alice ashore');
  await s.click('.app-dialog .button--primary');
  ok(await until(() => db.repo.get(key(ALICE, PUB, site)).name === 'Alice ashore'), 'renamed');
  await s.click('[data-publication-delete]:visible');
  ok((await s.locator('.app-dialog').innerText()).includes('its post'), 'it says the post goes too');
  await s.click('button:has-text("Delete publication")');
  ok(await until(() => !posts().length && pub(ALICE, PUB).length === 1), 'the publication and its post are gone');
  ok(db.space.has(key(ALICE, D, K)), 'the document stays');
  ok(!s.errors.length && !p.errors.length, 'no errors', [...s.errors, ...p.errors].join());
});

await step('deleting the document takes its post down', async () => {
  await p.reload();
  await p.waitForSelector('.ProseMirror');
  await fromFile(p, 'Publish');
  ok(await until(async () => (await p.locator('.publish__note:visible').first().innerText()).includes('Leaflet')), 'a Leaflet publication is offered, with where it shows');
  await p.click(go);
  await says('Published.');
  ok((await p.locator('.publish a').getAttribute('href')) === `https://alice.leaflet.pub/${K}`, 'its link is on Leaflet');
  await p.click('.publish button:has-text("Close")');
  await fromFile(p, 'Delete document');
  await p.click('.app-dialog__danger');
  ok(await until(() => !posts().length && !db.space.has(key(ALICE, D, K))), 'both are gone');
});

await step('off until it\'s turned on', async () => {
  const b = await open(BOB);
  await b.goto(`${origin}/app/document/${K}`);
  await b.waitForSelector('.ProseMirror');
  await b.click('.doc-menubar button:has-text("File")');
  ok(!await b.locator('[role="menuitem"]:has-text("Publish")').count(), 'no Publish in the menu');
});
await finish();
