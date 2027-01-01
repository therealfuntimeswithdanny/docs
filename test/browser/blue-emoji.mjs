// Blue Emoji wherever icons can be picked: found, put in, kept, and shown to
// whoever opens the file. moji.blue is a stand-in with three emoji, one of them
// for adults, and Font Awesome has one icon.
import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';

const N = 'cc.coffeencode.docs.', D = 'cc.coffeencode.drive.', ID = '3laaaaaaaaaaa', now = '2026-12-20T10:00:00.000Z';
const OWNER = `did:plc:${'m'.repeat(24)}`, FACET = 'blue.moji.richtext.facet';
db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, theme: 'light', features: ['sheets', 'forms', 'decks', 'groups', 'templates'], updatedAt: now });
db.space.set(key(ALICE, `${N}document`, ID), { $type: `${N}document`, createdAt: now, updatedAt: now, title: 'Notes', document: { $type: 'pub.leaflet.document', author: ALICE, title: 'Notes', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [] }] } });
db.space.set(key(ALICE, `${N}sheet`, ID), { $type: `${N}sheet`, createdAt: now, updatedAt: now, title: 'Costs', workbook: { tabs: [{ id: 'one', name: 'Costs', cells: { A1: { v: 'Coffee' } } }] } });
db.space.set(key(ALICE, `${D}form`, ID), { $type: `${D}form`, createdAt: now, updatedAt: now, title: 'Trip', items: [{ id: 'a', type: 'short', title: 'Your name' }], settings: {} });

// A round orange face, as an SVG, which a picture's address can be here.
const FACE = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><circle cx="64" cy="64" r="60" fill="#f58a1f"/><circle cx="44" cy="52" r="9"/><circle cx="84" cy="52" r="9"/><path d="M36 82q28 26 56 0" fill="none" stroke="#000" stroke-width="7"/></svg>';
const blob = (cid) => ({ $type: 'blob', ref: { $link: cid }, mimeType: 'image/png', size: 900 });
const moji = (name, extra = {}) => ({ uri: `at://${OWNER}/blue.moji.collection.item/${name}`, did: OWNER, name: `:${name}:`, alt: `${name} face`, formats: { $type: 'blue.moji.collection.item#formats_v1', png_128: blob(`bafkrei${name.replace('_', '')}face`) }, ...extra });
const ITEMS = [moji('star_struck'), moji('happy'), moji('star_adult', { adultOnly: true })];
let down = false;
let gone = false;
const contacted = [];
const direct = [];
const visit = async (did, options) => {
  const page = await open(did, options);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.context().route(/^https:\/\/(kit|api)\.fontawesome\.com/, (route) => {
    if (route.request().url().includes('api.')) return route.fulfill({ headers: cors, json: { data: { search: [{ id: 'star', label: 'Star', familyStylesByLicense: { free: [{ style: 'solid' }] } }].filter((icon) => icon.id.includes(route.request().postDataJSON()?.variables.query)) } } });
    return route.fulfill({ headers: { ...cors, 'content-type': 'text/javascript' }, body: 'window.FontAwesome = { findIconDefinition: ({ prefix, iconName }) => (prefix === "fas" && iconName === "star" ? { icon: [512, 512, [], "f005", "M0 0l512 0 0 512-512 0z"] } : undefined) };' });
  });
  // The proxy gets pictures from moji.blue itself: a browser asking for one there is wrong.
  await page.context().route('https://imrs.coffeencode.cc/**', (route) => {
    const from = new URL(route.request().url()).searchParams.get('url') ?? '';
    contacted.push(`proxy ${from}`);
    if (down || !from.startsWith(`https://moji.blue/img/${encodeURIComponent(OWNER)}/bafkrei`)) return route.abort();
    return route.fulfill({ headers: { ...cors, 'content-type': 'image/svg+xml' }, body: FACE });
  });
  await page.context().route('https://moji.blue/**', (route) => {
    const url = new URL(route.request().url());
    contacted.push(url.pathname);
    if (down) return route.abort();
    if (url.pathname.startsWith('/img/')) { direct.push(url.href); return route.abort(); }
    if (url.pathname.endsWith('searchItems')) return route.fulfill({ headers: cors, json: { items: ITEMS.filter((item) => item.name.includes(url.searchParams.get('q'))) } });
    const item = gone ? undefined : ITEMS.find((one) => one.did === url.searchParams.get('repo') && one.name === `:${url.searchParams.get('name')}:`);
    return item ? route.fulfill({ headers: cors, json: { uri: item.uri, item } }) : route.fulfill({ status: 404, headers: cors, json: { error: 'NotFound' } });
  });
  return page;
};
const until = async (test) => { for (let i = 0; i < 80; i += 1) { if (await test()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const p = await visit(ALICE, { viewport: { width: 1440, height: 900 } });
const EMOJI = '.icon-picker section[aria-label="Blue Emoji"] button';
const find = async (query, page = p) => {
  await page.fill('.icon-picker__search', query);
  await page.locator(EMOJI).first().click();
  await page.waitForSelector('.icon-picker', { state: 'detached' });
};
const kept = (collection) => db.space.get(key(ALICE, collection, ID));
const drawn = (locator) => until(async () => await locator.count() > 0 && locator.first().evaluate((img) => img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().height > 5));

await step('AT Docs', async () => {
  await p.goto(`${origin}/app/document/${ID}`);
  await p.click('.ProseMirror p');
  await p.keyboard.type('Hello ');
  ok(!contacted.length, 'a document without emoji doesn’t contact moji.blue', contacted.join());
  await p.click('.doc-toolbar [data-action="icon"]');
  await p.fill('.icon-picker__search', 'star');
  await until(async () => await p.locator('.icon-picker section').count() === 2);
  ok(await p.locator('.icon-picker section').count() === 2 && await p.locator(EMOJI).count() === 1, 'icons and emoji are listed together, without the one for adults', await p.locator('.icon-picker').innerText());
  await drawn(p.locator(`${EMOJI} img`));
  await shot(p, 'emoji-picker');
  await find('star');
  ok(await drawn(p.locator('.ProseMirror .doc-icon img')), 'an emoji goes in the text');
  await p.keyboard.type(' and :happ');
  await p.locator('.icon-suggest__item', { hasText: ':happy:' }).click();
  ok(await until(async () => await p.locator('.ProseMirror .doc-icon img').count() === 2), 'and one suggested while typing');
  await p.locator('.ProseMirror .doc-icon').first().click();
  await p.click('.icon-controls [data-size="200"]');
  ok(!await p.locator('[data-icon-color]').isVisible() && await p.locator('.icon-controls [data-do="rotate"]').isVisible(), 'it can be made bigger, but not colored');
  await shot(p, 'emoji-document');
  await p.keyboard.press('Control+s');
  const facets = () => kept(`${N}document`).document.pages[0].blocks[0]?.block.facets;
  ok(await until(() => facets()?.length === 2 && facets()[0].features.length === 2), 'both are saved', JSON.stringify(facets()));
  const [{ features: [first, size] }, { features: second }] = facets();
  ok(first.$type === FACET && first.did === OWNER && first.name === ':star_struck:' && first.formats.$type === `${FACET}#formats_v1` && first.formats.png_128 === 'bafkreistarstruckface', 'as Blue Emoji’s own facet', JSON.stringify(first));
  ok(size.style === 'bluemoji' && size.size === 200 && second.length === 1, 'with the size beside it', JSON.stringify([size, second]));
  await p.reload();
  ok(await drawn(p.locator('.ProseMirror .doc-icon img')), 'opened again, they’re drawn');
  gone = true;
  await p.reload();
  await p.waitForSelector('.ProseMirror .doc-icon');
  await until(() => contacted.at(-1)?.endsWith('getItem'));
  ok(await p.locator('.ProseMirror .doc-icon img').count() === 0, 'one that was taken down isn’t');
  gone = false;
});

await step('AT Sheets', async () => {
  await p.goto(`${origin}/app/sheets/${ID}`);
  await p.locator('td:has-text("Coffee")').click();
  await p.click('.doc-toolbar [data-action="icon"]');
  await find('happy');
  ok(await drawn(p.locator('.sheet-grid td:has-text("Coffee") .doc-icon img')), 'an emoji goes before the words in the cell');
  await p.click('.doc-toolbar [data-action="icon"]');
  ok(await p.locator('.icon-picker input[type="color"]').count() === 0 && await p.locator('.icon-picker >> text=Remove icon').isVisible(), 'it has no color to choose');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+s');
  ok(await until(() => kept(`${N}sheet`).workbook.tabs[0].cells.A1.s?.icon === `bluemoji/${OWNER}/happy`), 'and is saved', JSON.stringify(kept(`${N}sheet`).workbook));
  await p.reload();
  ok(await drawn(p.locator('.sheet-grid td .doc-icon img')), 'opened again, it’s drawn');
  await shot(p, 'emoji-sheet');
});

await step('AT Forms', async () => {
  await p.goto(`${origin}/app/forms/${ID}`);
  await p.waitForSelector('.form-item');
  await p.click('[data-form-icon]');
  await find('happy');
  await p.click('[data-item="a"] [data-item-icon]');
  await find('star');
  ok(await until(() => kept(`${D}form`).settings.icon?.did === OWNER && kept(`${D}form`).items[0].icon?.name === 'star_struck'), 'beside the title and a question', JSON.stringify(kept(`${D}form`)));
  await p.getByRole('button', { name: 'Preview' }).first().click();
  ok(await drawn(p.locator('.form-fill__title .doc-icon img')) && await drawn(p.locator('.form-fill__question .doc-icon img')), 'people see them on the form');
  await shot(p, 'emoji-form');
});

await step('AT Deck', async () => {
  await p.goto(`${origin}/app/decks`);
  await p.locator('.template-card').first().waitFor();
  await p.getByRole('button', { name: 'New presentation' }).click();
  await p.waitForSelector('[data-doc-workspace]:not([hidden])');
  const items = () => [...db.space].find(([k]) => k.includes(`${D}deck|`))?.[1].deck.slides[0].items ?? [];
  await p.click('.doc-toolbar [data-action="icon"]');
  await find('happy');
  const picture = () => items().find((item) => item.type === 'image');
  await until(async () => { await p.keyboard.press('Control+s'); return picture(); });
  ok(picture()?.name === 'happy emoji' && picture().alt === 'happy face' && picture().w === 240 && picture().blob.mimeType === 'image/png', 'an emoji is a picture on the slide', JSON.stringify(items()));
  // An icon swapped for one.
  await p.keyboard.press('Escape');
  await p.click('.doc-toolbar [data-action="icon"]');
  await p.fill('.icon-picker__search', 'star');
  await p.locator('.icon-picker section[aria-label="Font Awesome"] button').first().click();
  await until(async () => { await p.keyboard.press('Control+s'); return items().some((item) => item.geom === 'custom'); });
  await p.getByRole('button', { name: 'Change icon' }).click().catch(async () => {
    const on = await p.locator('.deck-canvas path[d^="M0 0"]').last().boundingBox();
    await p.mouse.click(on.x + on.width / 2, on.y + on.height / 2, { button: 'right' });
    await p.locator('.doc-menu--context').getByText('Change icon…', { exact: true }).click();
  });
  await find('star');
  await until(async () => { await p.keyboard.press('Control+s'); return items().filter((item) => item.type === 'image').length === 2; });
  const swapped = items().filter((item) => item.type === 'image')[1];
  ok(swapped?.name === 'star_struck emoji' && swapped.alt === 'star_struck face' && !('path' in swapped) && !items().some((item) => item.geom === 'custom'), 'and an icon can be changed for one', JSON.stringify(items()));
  await shot(p, 'emoji-deck');
  contacted.length = 0;
  await p.reload();
  await p.waitForSelector('[data-doc-workspace]:not([hidden])');
  await p.waitForSelector('.deck-canvas img, .deck-canvas image');
  ok(!contacted.length, 'and is drawn without moji.blue afterwards', contacted.join());
});

await step('comments', async () => {
  await p.goto(`${origin}/app/sheets/${ID}`);
  await p.click('.doc-bar [data-action="share"]');
  await p.selectOption('[data-share-access]', 'link');
  await p.click('[data-share-confirm-button]');
  await p.locator('[data-share-role]').waitFor();
  await p.selectOption('[data-share-role]', 'commenter');
  await until(() => [...db.repo].some(([k, v]) => k.includes('sheetShare') && v.allowComments));
  const b = await visit(BOB, { viewport: { width: 1280, height: 860 }, colorScheme: 'dark' });
  await b.goto(`${origin}/app/sheets/${ALICE}/${ID}`);
  await b.waitForSelector('[data-shared-ready]');
  ok(await drawn(b.locator('.sheet-grid td .doc-icon img')), 'the cell’s is there for someone with the link');
  await b.locator('.sheet-grid td:has-text("Coffee")').click();
  await b.click('[data-shared-comment]');
  await b.click('[data-composer-text]');
  await b.keyboard.type('Nice');
  await b.click('.comment-composer__icon');
  await find('happy', b);
  await b.keyboard.type(' :star: :star_struck:');
  ok(await until(async () => await b.locator('.comment-composer__preview .doc-icon').count() === 2), 'one picked and an icon typed by name are shown as they’ll look');
  await shot(b, 'emoji-comment');
  await b.click('[data-composer-submit]');
  await b.locator('[data-comment-composer]').waitFor({ state: 'hidden' });
  const { value } = pub(BOB, `${N}comment`).at(-1);
  ok(value.text === 'Nice :happy: :star: :star_struck:' && value.facets.length === 2 && value.facets[0].features[0].$type === FACET && value.facets[0].features[0].did === OWNER, 'the record says which', JSON.stringify(value));
  await p.reload();
  await p.locator('[data-doc-comments-button]').click();
  ok(await drawn(p.locator('.comment-card__text .doc-icon img')), 'and the owner sees it');
  await b.close();
});

await step('a group', async () => {
  await p.goto(`${origin}/app/groups`);
  await p.getByText('not in any groups yet').waitFor();
  await p.click('[data-group-new]');
  await p.locator('dialog[open] input').fill('Coast crew');
  await p.locator('dialog[open]').getByRole('button', { name: 'Create' }).click();
  await p.waitForURL(/\/app\/groups\/did:/);
  await p.click('[data-group-logo] button');
  await find('happy');
  const record = () => [...db.group].find(([k]) => k.includes(`|${D}group|`))?.[1];
  ok(await until(() => record()?.icon?.did === OWNER) && !('color' in record().icon), 'its icon can be an emoji', JSON.stringify(record()));
  await p.goto(`${origin}/app/groups`);
  ok(await drawn(p.locator('[data-groups] .doc-icon img')), 'which is in the list of groups too');
  ok(priv(ALICE, `${D}groupRef`)[0]?.value.icon?.did === OWNER, 'kept with whose it is');
});

await step('without moji.blue', async () => {
  down = true;
  const c = await visit(ALICE, { viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
  await c.goto(`${origin}/app/sheets/${ID}`);
  await c.locator('td:has-text("Coffee")').click();
  ok((await c.locator('.sheet-grid td:has-text("Coffee") .doc-icon').evaluate((one) => getComputedStyle(one, '::before').content)).includes('happy'), 'an emoji says its name');
  await c.evaluate(() => document.querySelector('.doc-toolbar [data-action="icon"]').click());
  await c.fill('.icon-picker__search', 'star');
  await c.getByText('Couldn\'t reach Blue Emoji').waitFor();
  ok(await c.locator('.icon-picker section[aria-label="Font Awesome"] button').count() === 1, 'and icons can still be found');
  await shot(c, 'emoji-down-phone');
  ok(!c.errors.length, 'no errors', c.errors.join(' | '));
  await c.close();
});

ok(!direct.length, 'no picture was asked of moji.blue itself', direct.join());
ok(!p.errors.length, 'no errors', p.errors.join(' | '));
await finish();
