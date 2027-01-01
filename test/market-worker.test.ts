import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { Response as WorkerResponse, WebSocketPair } from 'miniflare';
import { LIKE_COLLECTION, likeKey, MARKET_API, type MarketHidden, type MarketList } from '../src/shared/market.ts';
import { TEMPLATE_KINDS, type TemplateKind, templateShareUri } from '../src/shared/templates.ts';
// @ts-ignore: plain JavaScript, shared with the browser tests.
import { startWorker } from './liveWorker.mjs';

// The marketplace's index, with a made-up export, live feed and account hosts.

const did = (name: string) => `did:plc:${name.repeat(24).slice(0, 24)}`;
const [ADMIN, ANN, BOB, EVE] = ['admin', 'ann', 'bob', 'eve'].map(did);
const HOUR = 3_600_000;
const START = Date.now();
type Rec = Record<string, unknown>;
const template = (title: string, more: Rec = {}): Rec => ({ title, description: '', createdAt: new Date(START - HOUR).toISOString(), updatedAt: new Date(START - HOUR).toISOString(), document: { pages: [] }, ...more });
const docs = TEMPLATE_KINDS.document.shareCollection;
const uriOf = (who: string, rkey: string, kind: TemplateKind = 'document') => templateShareUri(kind, who, rkey);

// What the outside has. `feed`: events the live feed gives, then one about
// nobody in particular, as there always is.
const outside = { records: new Map<string, unknown>(), exported: [] as unknown[], feed: [] as Rec[], cursors: [] as number[], exports: 0, exportDown: false, cut: false, pdsDown: false, silent: false };
const answer = async (request: Request): Promise<unknown> => {
  const url = new URL(request.url);
  if (url.hostname === 'backfill.atmo.tools') {
    outside.exports += 1;
    if (outside.exportDown) return new WorkerResponse('busy', { status: 503 });
    assert.deepEqual(url.searchParams.getAll('collection').length, 5);
    const end = { end: true, cursor: 5, time_us: (START - 2 * HOUR) * 1000, records: outside.exported.length };
    return new WorkerResponse([...outside.exported, ...(outside.cut ? [] : [end])].map((line) => `${JSON.stringify(line)}\n`).join(''));
  }
  if (url.hostname.startsWith('jetstream.')) {
    assert.equal(url.searchParams.getAll('wantedCollections').length, 5);
    outside.cursors.push(Number(url.searchParams.get('cursor')));
    const { 0: theirs, 1: ours } = new WebSocketPair();
    ours.accept();
    setTimeout(() => {
      if (outside.silent) { ours.close(1011, 'down'); return; }
      for (const event of outside.feed) ours.send(JSON.stringify(event));
      ours.send(JSON.stringify({ did: did('zed'), time_us: (Date.now() + 1000) * 1000, kind: 'identity', identity: {} }));
    }, 20);
    return new WorkerResponse(null, { status: 101, webSocket: theirs });
  }
  if (url.hostname === 'pds.example') {
    if (outside.pdsDown) return new WorkerResponse('{}', { status: 500 });
    const { repo, collection, rkey } = Object.fromEntries(url.searchParams);
    const value = outside.records.get(`at://${repo}/${collection}/${rkey}`);
    return value ? WorkerResponse.json({ value }) : WorkerResponse.json({ error: 'RecordNotFound' }, { status: 400 });
  }
  return undefined;
};
const worker = await startWorker({ admin: ADMIN, dids: [ADMIN, ANN, BOB, EVE], outside: answer, pds: 'https://pds.example' });
after(() => worker.stop());
const sync = async () => (await worker.mf.getWorker()).scheduled({ cron: '*/5 * * * *' });
const settled = async (check: () => Promise<boolean>) => { for (let i = 0; i < 100 && !await check(); i += 1) await new Promise((resolve) => { setTimeout(resolve, 50); }); };
const state = () => worker.market.prepare('SELECT * FROM market_state').first() as Promise<{ cursor: number; filled_at: number; tried_at: number } | null>;
const synced = async () => {
  const connections = outside.cursors.length, before = (await state())?.cursor ?? 0;
  await sync();
  await settled(async () => outside.cursors.length > connections && ((await state())?.cursor ?? 0) > before);
};
const list = async (query = '') => await (await fetch(new URL(`${MARKET_API}/templates?${query}`, worker.url))).json() as MarketList;
const titles = async (query = '') => (await list(query)).templates.map(({ title }) => title);
const tell = async (uri: string) => (await fetch(new URL(`${MARKET_API}/refresh`, worker.url), { method: 'POST', body: JSON.stringify({ uri }) })).status;
const signed = async (who: string, method: string, path: string, body?: unknown) => (await worker.call(who, method, `${MARKET_API}/${path}`, body)).status as number;
const commit = (who: string, collection: string, rkey: string, record: unknown, at = Date.now()) => ({ did: who, time_us: at * 1000, kind: 'commit', commit: { operation: record ? 'create' : 'delete', collection, rkey, ...(record ? { record } : {}) } });
const like = (uri: string) => ({ subject: { uri, cid: 'x' }, createdAt: new Date().toISOString() });
const line = (who: string, collection: string, rkey: string, record: unknown) => ({ uri: `at://${who}/${collection}/${rkey}`, cid: 'x', rev: 'x', time_us: (START - 3 * HOUR) * 1000, record });

test('loading what there is, then following what changed since', async () => {
  outside.exported = [
    line(ANN, docs, 'one', template('Weekly report', { category: 'work', tags: ['Status', 'team'] })),
    line(ANN, docs, 'deleted', template('Deleted since')),
    line(BOB, TEMPLATE_KINDS.sheet.shareCollection, 'two', { ...template('Budget'), document: undefined, workbook: {} }),
    line(BOB, docs, 'quiet', template('By link only', { unlisted: true })),
    line(BOB, docs, 'broken', { title: 'No contents' }),
    line(EVE, LIKE_COLLECTION, 'a', like(uriOf(ANN, 'one'))),
    line(EVE, LIKE_COLLECTION, 'b', like(uriOf(ANN, 'one'))),
    line(ANN, LIKE_COLLECTION, 'a', like(uriOf(ANN, 'one'))),
  ];
  outside.feed = [commit(ANN, docs, 'deleted', undefined, START - HOUR), commit(BOB, TEMPLATE_KINDS.form.shareCollection, 'three', { ...template('Sign-up'), form: {} }, START - HOUR)];
  await synced();
  assert.deepEqual((await titles()).sort(), ['Budget', 'Sign-up', 'Weekly report']);
  const [report] = (await list('q=weekly')).templates;
  assert.deepEqual([report.kind, report.category, report.tags, report.likes, report.uses], ['document', 'work', ['status', 'team'], 1, 0], 'each account counts once, and not its own');
  assert.equal(outside.cursors[0], (START - 2 * HOUR - 5 * 60_000) * 1000 - 5_000_000, 'from a little before the copies were made');
  await synced();
  assert.equal(outside.exports, 1, 'only once');
  assert.ok(outside.cursors[1] > START * 1000 - 10_000_000, 'from where it stopped');
});

test('searching, filtering and sorting', async () => {
  assert.deepEqual(await titles('q=report+STATUS'), ['Weekly report']);
  assert.deepEqual(await titles('q=report+nothing'), []);
  assert.deepEqual(await titles('kind=sheet'), ['Budget']);
  assert.deepEqual(await titles('category=work'), ['Weekly report']);
  assert.deepEqual(await titles('tag=team'), ['Weekly report']);
  assert.deepEqual((await titles(`by=${BOB}`)).sort(), ['Budget', 'Sign-up']);
  assert.equal((await titles('sort=liked'))[0], 'Weekly report');
  assert.equal((await titles('sort=popular'))[0], 'Weekly report');
  assert.equal((await titles('sort=nonsense&kind=x&offset=-4')).length, 3);
  assert.deepEqual((await list()).tags, ['status', 'team']);
  assert.equal((await titles("q=%25'")).length, 0);
});

test('a page at a time', async () => {
  outside.feed = Array.from({ length: 30 }, (_, i) => commit(EVE, docs, `many${i}`, template(`Many ${i}`, { tags: ['many'] })));
  await synced();
  const first = await list('tag=many'), second = await list('tag=many&offset=24');
  assert.deepEqual([first.templates.length, first.more, second.templates.length, second.more, second.tags], [24, true, 6, false, undefined]);
  assert.equal(new Set([...first.templates, ...second.templates].map(({ uri }) => uri)).size, 30);
  outside.feed = Array.from({ length: 30 }, (_, i) => commit(EVE, docs, `many${i}`, undefined));
  await synced();
  assert.equal((await titles('tag=many')).length, 0);
});

test('one record, as soon as it changes', async () => {
  const uri = uriOf(ANN, 'new');
  outside.records.set(uri, template('Brand new', { createdAt: '2999-01-01T00:00:00Z' }));
  assert.equal(await tell(uri), 200);
  const [found] = (await list('q=brand')).templates;
  assert.ok(found.createdAt <= Date.now(), 'never from the future');
  // The feed catching up with something older changes nothing.
  outside.feed = [commit(ANN, docs, 'new', template('Older name'), Date.now() - 60_000), commit(ANN, docs, 'new', undefined, Date.now() - 50_000)];
  await synced();
  assert.deepEqual(await titles('q=brand'), ['Brand new']);
  const key = await likeKey(uri), likeUri = `at://${BOB}/${LIKE_COLLECTION}/${key}`;
  outside.records.set(likeUri, like(uri));
  assert.equal(await tell(likeUri), 200);
  assert.equal((await list('q=brand')).templates[0].likes, 1);
  outside.records.delete(likeUri);
  await tell(likeUri);
  assert.equal((await list('q=brand')).templates[0].likes, 0, 'unliked');
  outside.pdsDown = true;
  outside.records.delete(uri);
  assert.equal(await tell(uri), 502);
  assert.equal((await titles('q=brand')).length, 1, 'not gone just because its host is down');
  outside.pdsDown = false;
  assert.equal(await tell(uri), 200);
  assert.equal((await titles('q=brand')).length, 0);
  for (const bad of ['', 'at://x/y/z', `at://${ANN}/app.bsky.feed.post/a`]) assert.equal(await tell(bad), 400);
});

test('counting who used one', async () => {
  const uri = uriOf(ANN, 'one');
  assert.equal((await fetch(new URL(`${MARKET_API}/uses`, worker.url), { method: 'PUT', body: JSON.stringify({ uri }) })).status, 401);
  for (const who of [BOB, BOB, EVE, ANN]) assert.equal(await signed(who, 'PUT', 'uses', { uri }), 200);
  assert.equal((await list('q=weekly')).templates[0].uses, 2, 'each account once, and not its author');
  assert.equal(await signed(BOB, 'PUT', 'uses', { uri: uriOf(ANN, 'nowhere') }), 200);
  const { results } = await worker.market.prepare('SELECT * FROM market_uses').all();
  assert.equal(results.length, 2);
  assert.ok(!JSON.stringify(results).includes(BOB), 'it doesn\'t say who');
  const one = await (await fetch(new URL(`${MARKET_API}/template?uri=${encodeURIComponent(uriOf(BOB, 'quiet'))}`, worker.url))).json() as { title: string };
  assert.equal(one.title, 'By link only', 'an unlisted one still has its numbers');
});

test('hiding a template or an author', async () => {
  const uri = uriOf(ANN, 'one');
  assert.equal(await signed(BOB, 'PUT', 'hidden', { target: uri }), 404);
  assert.equal(await signed(BOB, 'GET', 'hidden'), 404);
  assert.equal(await signed(ADMIN, 'PUT', 'hidden', { target: 'x' }), 400);
  assert.equal(await signed(ADMIN, 'PUT', 'hidden', { target: uri }), 200);
  assert.equal(await signed(ADMIN, 'PUT', 'hidden', { target: BOB }), 200);
  assert.deepEqual(await titles(), []);
  assert.deepEqual((await list()).tags, []);
  const hidden = await (await worker.call(ADMIN, 'GET', `${MARKET_API}/hidden`)).json() as MarketHidden;
  assert.deepEqual([hidden.templates.map(({ title }) => title), hidden.authors], [['Weekly report'], [BOB]]);
  // Publishing it again doesn't bring it back.
  outside.records.set(uri, template('Weekly report'));
  await tell(uri);
  assert.deepEqual(await titles(), []);
  await signed(ADMIN, 'DELETE', 'hidden', { target: uri });
  await signed(ADMIN, 'DELETE', 'hidden', { target: BOB });
  assert.equal((await titles()).length, 3);
});

test('accounts that are deactivated, and come back', async () => {
  const account = (who: string, active: boolean) => ({ did: who, time_us: Date.now() * 1000, kind: 'account', account: { active } });
  outside.feed = [account(BOB, false), account(EVE, false)];
  await synced();
  assert.deepEqual(await titles(), ['Weekly report']);
  assert.equal((await list()).templates[0].likes, 0);
  outside.feed = [account(BOB, true), account(EVE, true)];
  await synced();
  assert.equal((await titles()).length, 3);
  assert.equal((await list('q=weekly')).templates[0].likes, 1);
});

test('when the services it reads are down', async () => {
  outside.feed = [];
  outside.silent = true;
  const before = await state(), connections = outside.cursors.length;
  await sync().catch(() => undefined);
  await settled(async () => outside.cursors.length >= connections + 2);
  assert.equal(outside.cursors.length, connections + 2, 'the other server is tried');
  assert.deepEqual(await state(), before, 'it starts from the same place next time');
  outside.silent = false;
  // Away for too long: what there is has to be loaded again.
  const exports = outside.exports;
  await worker.market.prepare('UPDATE market_state SET cursor = ?, tried_at = 0').bind((START - 50 * HOUR) * 1000).run();
  outside.cut = true;
  await synced();
  assert.deepEqual([outside.exports, (await state())!.filled_at], [exports + 1, 0], 'one that was cut short doesn\'t count');
  assert.ok((await state())!.cursor > START * 1000, 'the live feed is followed all the same');
  outside.cut = false;
  await synced();
  assert.equal(outside.exports, exports + 1, 'not asked again right away');
  await worker.market.prepare('UPDATE market_state SET tried_at = 0').run();
  await synced();
  await settled(async () => ((await state())!.filled_at) > 0);
  assert.equal(outside.exports, exports + 2);
  assert.equal((await titles()).filter((title) => title === 'Weekly report').length, 1);
});
