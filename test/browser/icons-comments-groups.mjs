// Icons in comments, in each app that has them, and beside a group's name.
// Font Awesome is a stand-in with two icons.
import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
import { newDeck } from '../../src/client/decks/themes.ts';

const N = 'cc.coffeencode.docs.', D = 'cc.coffeencode.drive.', COMMENT = `${N}comment`, ID = '3laaaaaaaaaaa', now = '2026-12-20T10:00:00.000Z';
for (const did of [ALICE, BOB]) db.space.set(key(did, `${N}settings`, 'self'), { $type: `${N}settings`, theme: 'light', features: ['sheets', 'decks', 'groups'], updatedAt: now });
db.space.set(key(ALICE, `${N}document`, ID), { $type: `${N}document`, createdAt: now, updatedAt: now, title: 'Notes', document: { $type: 'pub.leaflet.document', author: ALICE, title: 'Notes', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Bring the coffee on Friday.' } }] }] } });
db.space.set(key(ALICE, `${N}sheet`, ID), { $type: `${N}sheet`, createdAt: now, updatedAt: now, title: 'Costs', workbook: { tabs: [{ id: 'one', name: 'Costs', cells: { A1: { v: 'Coffee' } } }] } });
const words = (t) => ({ paras: [{ runs: [{ t }] }] });
db.space.set(key(ALICE, `${D}deck`, ID), { $type: `${D}deck`, createdAt: now, updatedAt: now, title: 'Our year', deck: JSON.parse(JSON.stringify({ ...newDeck(), slides: [{ id: 'one', layout: 'blank', items: [{ id: 't', type: 'shape', geom: 'rect', x: 100, y: 100, w: 600, h: 200, text: words('Plans') }] }] })) });

const KIT = `window.FontAwesome = { findIconDefinition: ({ prefix, iconName }) => prefix === 'fas' && ({
  star: { icon: [512, 512, [], 'f005', 'M256 0L340 180 512 200 380 320 420 512 256 410 92 512 132 320 0 200 172 180z'] },
  'mug-saucer': { icon: [640, 512, [], 'f0f4', 'M320 0L640 512 0 512z'] },
})[iconName] || undefined };`;
const FOUND = [['star', 'Star'], ['mug-saucer', 'Mug saucer']].map(([id, label]) => ({ id, label, familyStylesByLicense: { free: [{ style: 'solid' }] } }));
let down = false;
const contacted = [];
const visit = async (did, options) => {
  const page = await open(did, options);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.context().route(/^https:\/\/(kit|api)\.fontawesome\.com/, (route) => {
    contacted.push(route.request().url());
    if (down) return route.abort();
    if (route.request().url().includes('api.')) return route.fulfill({ headers: cors, json: { data: { search: FOUND.filter((icon) => icon.id.includes(route.request().postDataJSON()?.variables.query)) } } });
    return route.fulfill({ headers: { ...cors, 'content-type': 'text/javascript' }, body: KIT });
  });
  return page;
};
const until = async (test) => { for (let i = 0; i < 100; i += 1) { if (await test()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const pick = async (page, query) => {
  await page.fill('.icon-picker__search', query);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.icon-picker', { state: 'detached' });
};
const a = await visit(ALICE, { viewport: { width: 1440, height: 900 } });
const b = await visit(BOB, { viewport: { width: 1440, height: 900 } });

const APPS = [
  { app: 'AT Docs', path: 'document', start: async () => {
    await b.waitForSelector('.comments__header');
    await b.getByText('Bring the coffee').dblclick({ position: { x: 20, y: 10 } });
    await b.click('button.comment-add');
  } },
  { app: 'AT Sheets', path: 'sheets', start: async () => { await b.waitForSelector('[data-shared-ready]'); await b.locator('.sheet-grid td:has-text("Coffee")').click(); await b.click('[data-shared-comment]'); } },
  { app: 'AT Deck', path: 'decks', start: async () => { await b.waitForSelector('[data-shared-ready]'); await b.click('[data-shared-comment]'); } },
];
for (const { app, path, start } of APPS) {
  await step(app, async () => {
    await a.goto(`${origin}/app/${path}/${ID}`);
    await a.click('.doc-bar [data-action="share"]');
    await a.selectOption('[data-share-access]', 'link');
    await a.click('[data-share-confirm-button]');
    await a.locator('[data-share-role]').waitFor();
    await a.selectOption('[data-share-role]', 'commenter');
    ok(await until(() => [...db.repo].some(([k, v]) => k.startsWith(ALICE) && k.toLowerCase().includes('share') && v.allowComments && k.includes(path === 'document' ? '.share|' : path.slice(0, -1)))), 'shared, with comments');
    const before = pub(BOB, COMMENT).length;
    contacted.length = 0;
    await b.goto(`${origin}/app/${path}/${ALICE}/${ID}`);
    await start();
    await b.waitForSelector('[data-comment-composer]:not([hidden])');
    ok(!contacted.length, 'without icons, Font Awesome isn’t contacted', contacted.join());
    await b.click('[data-composer-text]');
    await b.keyboard.type('Nice');
    await b.click('.comment-composer__icon');
    await pick(b, 'star');
    ok(await b.inputValue('[data-composer-text]') === 'Nice :star:', 'an icon goes where the cursor was', await b.inputValue('[data-composer-text]'));
    await b.keyboard.type(' <b>é</b> :mug-saucer: at 10:30:45 :nothing:');
    ok(await until(async () => await b.locator('.comment-composer__preview .doc-icon svg').count() === 2), 'and one typed by name, both shown as they will look');
    await shot(b, `icons-comment-${path}`);
    await b.click('[data-composer-submit]');
    await b.locator('[data-comment-composer]').waitFor({ state: 'hidden' });
    const made = pub(BOB, COMMENT);
    const { value } = made.at(-1);
    ok(made.length === before + 1 && value.text === 'Nice :star: <b>é</b> :mug-saucer: at 10:30:45 :nothing:', 'the record says them in words', value.text);
    ok(value.facets?.length === 2 && value.facets.every(({ index, features: [icon] }) => Buffer.from(value.text).subarray(index.byteStart, index.byteEnd).toString() === `:${icon.name}:` && icon.style === 'solid'), 'with where each is', JSON.stringify(value.facets));
    const looks = async (page) => await until(async () => await page.locator('.comment-card__text:visible .doc-icon svg').count() === 2) && (await page.locator('.comment-card__text:visible').innerText()).includes('<b>é</b>');
    ok(await looks(b), 'listed with its icons');
    ok(await b.locator('.comment-composer__preview').isHidden() && await b.inputValue('[data-composer-text]') === '', 'and the box is empty again');
    await a.reload();
    await a.locator('[data-doc-comments-button]').click();
    ok(await looks(a), 'the owner sees them in the editor');
    await shot(a, `icons-comment-${path}-owner`);
  });
}

await step('without Font Awesome', async () => {
  down = true;
  const c = await visit(BOB, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
  await c.goto(`${origin}/app/sheets/${ALICE}/${ID}`);
  await c.waitForSelector('[data-shared-ready]');
  await c.locator('.sheet-grid td:has-text("Coffee")').click();
  await c.click('[data-shared-comment]');
  await c.fill('[data-composer-text]', 'Still :star: here');
  await c.click('[data-composer-submit]');
  await c.locator('[data-comment-composer]').waitFor({ state: 'hidden' });
  const { value } = pub(BOB, COMMENT).at(-1);
  ok(value.text === 'Still :star: here' && !value.facets, 'a comment is posted all the same, as words', JSON.stringify(value));
  await c.close();
  down = false;
});

await step('a group', async () => {
  await a.goto(`${origin}/app/groups`);
  await a.getByText('not in any groups yet').waitFor();
  await a.click('[data-group-new]');
  await a.locator('dialog[open] input').fill('Coast crew');
  await a.locator('dialog[open]').getByRole('button', { name: 'Create' }).click();
  await a.waitForURL(/\/app\/groups\/did:/);
  const group = a.url();
  const record = () => [...db.group].find(([k]) => k.includes(`|${D}group|`))?.[1];
  await a.click('[data-group-logo] button');
  await pick(a, 'mug');
  await a.waitForSelector('[data-group-logo] .doc-icon svg');
  // The color right after it, while the icon is still being saved.
  await a.click('[data-group-logo] button');
  await a.locator('.icon-picker input[type="color"]').fill('#0a7d4f');
  await a.keyboard.press('Escape');
  ok(await until(() => record()?.icon?.color === '#0a7d4f' && record().icon.name === 'mug-saucer'), 'its maker picks an icon and a color', JSON.stringify(record()));
  await shot(a, 'icons-group');
  await a.route('https://public.api.bsky.app/**resolveHandle**', (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { did: BOB } }));
  await a.click('[data-group-tab="people"]');
  await a.getByRole('button', { name: 'Add a person' }).click();
  await a.locator('dialog[open] input').fill('@bob.test');
  await a.locator('dialog[open] button[type=submit]').click();
  await a.locator('dialog[open]').getByRole('button', { name: /^Viewer/ }).click();
  await a.getByText('Send them this link').waitFor();
  await a.keyboard.press('Escape');
  ok(record().icon?.name === 'mug-saucer' && record().members.length === 1, 'adding someone keeps it', JSON.stringify(record()));
  await b.goto(group);
  await b.waitForSelector('[data-group-logo] .doc-icon svg');
  ok(await b.locator('[data-group-logo] button').count() === 0, 'a member sees it, and can’t change it');
  ok(await until(() => priv(BOB, `${D}groupRef`)[0]?.value.icon?.name === 'mug-saucer'), 'and it’s kept in their list');
  await b.goto(`${origin}/app/groups`);
  await b.waitForSelector('[data-groups] .doc-icon svg');
  await shot(b, 'icons-groups-list');
  const phone = await visit(ALICE, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
  await phone.goto(group);
  await phone.waitForSelector('[data-group-logo] .doc-icon svg');
  await shot(phone, 'icons-group-phone');
  // Refused: what was there comes back.
  await phone.context().route('**/xrpc/com.atproto.space.putRecord', (route) => (route.request().postData()?.includes(`"${D}group"`) ? route.fulfill({ status: 500, json: { error: 'Nope' } }) : route.fallback()));
  await phone.click('[data-group-logo] button');
  await pick(phone, 'star');
  await phone.getByText('The icon couldn\'t be saved').waitFor();
  ok((await phone.locator('[data-group-logo] .doc-icon').getAttribute('data-icon')).includes('mug-saucer'), 'one that can’t be saved is taken back');
  await a.click('[data-group-logo] button');
  await a.click('.icon-picker >> text=Remove icon');
  ok(await until(() => record() && !record().icon), 'and it can be taken away');
});

ok(!a.errors.length && !b.errors.length, 'no errors', [...a.errors, ...b.errors].join(' | '));
await finish();
