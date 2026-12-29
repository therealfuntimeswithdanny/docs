// What the tests of a file open on two of your own devices share. Each `device`
// is a browser of its own, signed in as Alice; `tab` is another tab of one.
process.env.LIVE_TIMES = JSON.stringify({ CLAIM_MS: 4000, PING_MS: 1000, AUTOSAVE_MS: 1500, OWN_ALONE_MS: 2500, OWN_IDLE_MS: 2000, OWN_CLEAR_MS: 5000, OWN_LOST_MS: 3000 });
const { ALICE, db, key, ok, open, origin, startLive } = await import('./harness.mjs');
await startLive(ALICE);
db.blobs = new Map();

const N = 'cc.coffeencode.docs.', V = 'cc.coffeencode.drive.';
export const SET = `${N}settings`, FORM = `${V}form`, SHEET = `${N}sheet`, DOCUMENT = `${N}document`, DECK = `${V}deck`;
export const old = '2026-12-20T10:00:00.000Z';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['sheets', 'decks', 'templates'], updatedAt: old });
export const F = '3laaaaaaaaaaa';
export const line = (words) => ({ block: { $type: 'pub.leaflet.blocks.text', plaintext: words } });
export const documentOf = (title, ...lines) => ({ title, document: { $type: 'pub.leaflet.document', title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: lines.map(line) }] } });
export const stored = (collection, rkey = F) => db.space.get(key(ALICE, collection, rkey));
export const put = (collection, value, rkey = F) => { db.space.set(key(ALICE, collection, rkey), { $type: collection, createdAt: old, updatedAt: old, ...value }); };
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
export const until = async (check, what, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    let found;
    try { found = await check(); } catch { /* the page is loading */ }
    if (found) { ok(true, what); return found; }
    if (Date.now() > end) { ok(false, what, 'timed out'); return undefined; }
    await wait(60);
  }
};
const ready = async (page) => { page.on('dialog', (d) => { void d.accept(); }); return page; };
export const device = async (path, options) => { const page = await ready(await open(ALICE, options)); await page.goto(`${origin}${path}`); return page; };
export const tab = async (page, path) => { const other = await ready(await page.context().newPage()); await other.goto(`${origin}${path}`); return other; };
// Whether it's being edited together with another device.
export const together = (page) => page.evaluate(() => { const mark = document.querySelector('.live-face--device'); return Boolean(mark && !mark.closest('[hidden]')); }).catch(() => false);
export const bothTogether = (...pages) => until(async () => (await Promise.all(pages.map(together))).every(Boolean), 'both are in it together');
