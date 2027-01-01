// The real app, opened for the videos: the browser tests' pretend PDS filled
// with Maya's trip, and stand-ins for the other services her document uses.

import { ALICE, BOB, CAROL, db, key, live, open, origin, startLive } from '../../test/browser/harness.mjs';
import { blueskyPost, INES, mastodonPost, MAYA, PICTURES, png, SAM, videoPlayer, WARDEN } from './coast.mjs';
import { filmClock } from './clock.mjs';
import { WINDOW } from './film.mjs';

export { ALICE, BOB, CAROL, db, key, origin };
const N = 'cc.coffeencode.docs.';
export const COLLECTIONS = { document: `${N}document`, folder: `${N}folder`, tag: `${N}tag`, version: `${N}version`, template: `${N}template`, share: `${N}share`, comment: `${N}comment`, settings: `${N}settings` };
export const PEOPLE = { [ALICE]: { did: ALICE, ...MAYA }, [BOB]: { did: BOB, ...SAM } };
export const TEAM = { ...PEOPLE, [CAROL]: { did: CAROL, ...INES } };
const COAST = 'did:plc:northstepsnorthstepsnorth';
export const LINKS = {
  bluesky: `https://bsky.app/profile/${WARDEN.handle}/post/3lcoastwatch2k`,
  mastodon: 'https://coast.example/@sam/113650000000000001',
  youtube: 'https://www.youtube.com/watch?v=c0astwalk01',
};

// --- What's in the documents, as they're stored ---
const bytes = (text) => new TextEncoder().encode(text).length;
// **bold**, _italic_ and :name: icons.
const rich = (source) => {
  let plaintext = '';
  const facets = [];
  for (const part of source.split(/(\*\*[^*]+\*\*|_[^_]+_|:[a-z-]+:)/).filter(Boolean)) {
    const [mark, text] = part.startsWith('**') ? ['bold', part.slice(2, -2)] : part.startsWith('_') ? ['italic', part.slice(1, -1)] : [part.startsWith(':') && 'icon', part];
    const byteStart = bytes(plaintext);
    plaintext += text;
    if (!mark) continue;
    const feature = mark === 'icon' ? { $type: `${N}icon`, name: text.slice(1, -1), style: 'solid', color: ICON_COLORS[text.slice(1, -1)] } : { $type: `pub.leaflet.richtext.facet#${mark}` };
    facets.push({ index: { byteStart, byteEnd: bytes(plaintext) }, features: [feature] });
  }
  return { plaintext, ...(facets.length ? { facets } : {}) };
};
const ICON_COLORS = { 'mug-hot': '#b45309', 'shoe-prints': '#1a73e8', map: '#188038' };
export const p = (source) => ({ block: { $type: 'pub.leaflet.blocks.text', ...rich(source) } });
export const h = (plaintext, level = 2) => ({ block: { $type: 'pub.leaflet.blocks.header', level, plaintext } });
export const ul = (...sources) => ({ block: { $type: 'pub.leaflet.blocks.unorderedList', children: sources.map((source) => ({ content: { $type: 'pub.leaflet.blocks.text', ...rich(source) } })) } });
export const table = (...rows) => ({ block: { $type: 'pub.leaflet.blocks.table', rows: rows.map((cells) => ({ cells: cells.map(rich) })), headerRow: true, borders: true, style: 'default' } });
export const picture = (blob, alt) => ({ block: { $type: 'pub.leaflet.blocks.image', image: blob, alt, aspectRatio: { width: 1200, height: 675 } } });
export const leaflet = (title, ...blocks) => ({ $type: 'pub.leaflet.document', author: ALICE, title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks }] });

export const TIDES = table(['Day', 'Low tide', 'Notes'], ['Friday', '06:42', 'Rock pools by the north steps'], ['Saturday', '07:31', 'Fog until ten, seals at the point'], ['Sunday', '08:15', 'Southern cove, best of the trip']);
export const BRING = ['Waterproof boots, not the trail runners', 'A paper map of the headland paths', 'Twice as much coffee as seems reasonable'];
export const INTRO = 'Three days on the coast, written up while they’re still fresh. The tide tables were _wrong twice_, which turned out to be the best part.';
export const fieldNotes = (extra = {}) => leaflet('Field notes',
  p(INTRO),
  ...(extra.picture ? [picture(extra.picture, 'The southern cove at sunset')] : []),
  h('What to bring next time'), ul(...(extra.bring ?? BRING)),
  h('Tide log'), TIDES,
  h('Next time'), p('Start at the north steps and finish at the southern cove. Leave by six, and stay for the sunset.'));

// Pastes as someone would, from the clipboard.
export const paste = async (page, text) => {
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
  await page.keyboard.press('Meta+V');
};
export const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
export const NOTES = '3lfieldnotesa';

// One of the drawings, kept on the pretend PDS as a picture.
export async function upload(browser, drawing, scale = 1.25) {
  const sent = await fetch(`${origin}/fake/xrpc/com.atproto.repo.uploadBlob`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-as': ALICE }, body: await png(browser, drawing, scale) });
  return (await sent.json()).blob;
}
// Empties the pretend PDS and puts back what every video starts from.
export async function begin(browser, scheme, features = ['docSharing', 'templates']) {
  db.blobs = new Map();
  for (const records of [db.space, db.repo, db.questions, db.group, db.members, db.uploadedBy]) records.clear();
  for (const did of [ALICE, BOB, CAROL]) db.space.set(key(did, COLLECTIONS.settings, 'self'), { $type: COLLECTIONS.settings, theme: scheme, features, updatedAt: minutesAgo(0) });
  const blobs = {};
  for (const name of Object.keys(PICTURES)) blobs[name] = await upload(browser, PICTURES[name]);
  return blobs;
}
export const put = (kind, rkey, record, did = ALICE) => db.space.set(key(did, COLLECTIONS[kind], rkey), { $type: COLLECTIONS[kind], createdAt: minutesAgo(3000), updatedAt: minutesAgo(5), ...record });
// Runs `work` with live editing on: the real server. `more` is the features
// everyone has turned on.
export async function withLive(work, more) {
  await startLive(ALICE);
  try {
    if (more) for (const did of [ALICE, BOB, CAROL]) db.space.get(key(did, COLLECTIONS.settings, 'self')).features = more;
    return await work();
  } finally {
    await live.worker.stop();
    live.worker = undefined;
  }
}
// These stories have someone else in them too.
export const withOthers = (stories, names) => {
  for (const name of names) { const story = stories[name]; stories[name] = (scheme) => withLive(() => story(scheme)); }
};
export const putDocument = (rkey, document, more = {}) => put('document', rkey, { title: document.title, document, ...more });

const json = (route, body) => route.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: body });
const html = (route, body) => route.fulfill({ contentType: 'text/html', body });

// The list of icons to pick from.
export const PICKER = '.icon-picker:not([hidden])';
export const ICON = `${PICKER} .icon-picker__grid .icon-picker__icon svg`;
// The icons of the search before stay until the new ones are here.
export const found = (page) => page.waitForFunction((picker) => { const open = document.querySelector(picker); return open?.querySelector('.icon-picker__grid .icon-picker__icon svg') && !open.querySelector('.icon-picker__status').textContent; }, PICKER, { timeout: 20000 });

// A steady cursor in the text, thick enough to see, and nothing that depends on
// when it was photographed. Needed again after going to another page.
export async function steady(page, caret = '#1a73e8') {
  await page.addStyleTag({ content: `* { caret-animation: manual; } .ProseMirror, input, textarea { caret-color: ${caret}; } ::-webkit-scrollbar { display: none; }` });
  await page.evaluate(() => document.fonts.ready);
}
// Where the app really is, for pages that show their own address.
export const ADDRESS = 'https://docs.coffeencode.cc';

// One person's browser, on one page of the app.
export async function visit(did, path, scheme, { spelling = false, sharp = 3, size = WINDOW, people = PEOPLE, caret, address = origin } = {}) {
  const page = await open(did, { viewport: size, deviceScaleFactor: sharp, colorScheme: scheme, spelling, timezoneId: 'UTC', locale: 'en-US' });
  await page.addInitScript((people) => localStorage.setItem('fake-people', people), JSON.stringify(people));
  // For the windows it opens too.
  await page.context().addInitScript(filmClock);
  const dark = scheme === 'dark';
  await page.route(/https:\/\/(kit|ka-f|api)\.fontawesome\.com\//, (route) => route.continue());
  await page.route('https://public.api.bsky.app/**', (route) => {
    const url = new URL(route.request().url());
    // Pictures come the way Bluesky gives them, and load through atCDN below.
    const profiles = [...Object.values(people), { did: COAST, ...WARDEN }].map((one) => ({ ...one, avatar: `https://cdn.bsky.app/img/avatar/plain/${one.did}/face@jpeg` }));
    if (url.pathname.endsWith('searchActorsTypeahead')) {
      const typed = url.searchParams.get('q').toLowerCase();
      return json(route, { actors: profiles.filter(({ handle, displayName }) => `${handle} ${displayName}`.toLowerCase().split(/[\s.]/).some((word) => word.startsWith(typed))) });
    }
    if (url.pathname.endsWith('resolveHandle')) return json(route, { did: profiles.find(({ handle }) => handle === url.searchParams.get('handle'))?.did });
    if (url.pathname.endsWith('getProfiles')) return json(route, { profiles: profiles.filter((one) => url.searchParams.getAll('actors').includes(one.did)) });
    if (url.pathname.endsWith('getProfile')) return json(route, profiles.find((one) => [one.did, one.handle].includes(url.searchParams.get('actor'))));
    return json(route, { posts: url.searchParams.getAll('uris').map((uri) => ({ uri, cid: 'bafyreicoastwatch' })) });
  });
  // The pretend PDS calls every file a picture. A real one says what it was given.
  await page.route('**/fake/xrpc/*getBlob*', async (route) => {
    const response = await route.fetch();
    const body = await response.body();
    return route.fulfill({ response, body, ...(body.toString('latin1', 4, 8) === 'ftyp' ? { headers: { ...response.headers(), 'content-type': 'video/mp4' } } : {}) });
  });
  // The accounts suggested when signing in.
  await page.route('https://typeahead.waow.tech/**', (route) => {
    const typed = new URL(route.request().url()).searchParams.get('q').toLowerCase();
    return json(route, { actors: Object.values(people).filter(({ handle }) => handle.startsWith(typed)).map((one) => ({ ...one, avatar: `https://cdn.bsky.app/img/avatar/plain/${one.did}/face@jpeg` })) });
  });
  await page.route('https://cdn.coffeencode.cc/img/avatar*/**', (route) => {
    const { avatar } = [...Object.values(people), { did: COAST, ...WARDEN }].find((one) => route.request().url().includes(one.did));
    return route.fulfill({ contentType: 'image/svg+xml', body: decodeURIComponent(avatar.slice(avatar.indexOf(',') + 1)) });
  });
  await page.route('https://embed.bsky.app/**', (route) => html(route, blueskyPost(dark)));
  await page.route('https://coast.example/**', (route) => (route.request().url().includes('oembed') ? json(route, { type: 'rich', html: '<iframe class="mastodon-embed"></iframe>' }) : html(route, mastodonPost(dark))));
  await page.route(/https:\/\/www\.youtube(-nocookie)?\.com\//, (route) => html(route, videoPlayer()));
  await page.route('https://constellation.microcosm.blue/**', (route) => json(route, { records: [] }));
  await page.route('**/fake/xrpc/com.atproto.repo.createRecord', (route) => {
    const { collection, record } = route.request().postDataJSON();
    db.repo.set(key(did, collection, '3lcommentaaaa'), record);
    return json(route, { uri: `at://${did}/${collection}/3lcommentaaaa`, cid: 'bafyreicomment' });
  });
  // A page at a public address needs leave to reach a server on this computer,
  // and what isn't named here is refused.
  if (address !== origin) await page.context().grantPermissions(['local-network-access', 'clipboard-read', 'clipboard-write'], { origin: address });
  // Live editing goes to the server itself: a route can't pass a socket on.
  if (address !== origin) await page.addInitScript(([there, here]) => {
    const Socket = window.WebSocket;
    window.WebSocket = class extends Socket { constructor(url, protocols) { super(String(url).replace(/^wss?:\/\/[^/]+/, (host) => (host.endsWith(there) ? here : host)), protocols); } };
  }, [new URL(address).host, origin.replace('http', 'ws')]);
  if (address !== origin) await page.route(`${address}/**`, async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(address, origin) }) }));
  await page.goto(address + path);
  await steady(page, caret);
  return page;
}
export const openDocument = async (scheme, rkey = NOTES, options) => {
  const page = await visit(ALICE, `/app/document/${rkey}`, scheme, options);
  await page.waitForSelector('.doc-page__editor');
  await page.waitForTimeout(700);
  return page;
};
