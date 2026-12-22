// What the browser tests share: the real pages and client code, built here and
// opened in Chromium, with a pretend PDS (`db`, in memory) and a stand-in for
// signing in (fakeAuth.ts). No account is used and nothing is written to one.
// Fonts and icons are fetched once and kept in .out/cache.
import { createServer } from 'node:http';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { PAGES, pageAsset, pageFor } from '../../src/shared/pages.ts';
import { themeCssPlugin } from '../../scripts/theme-css.mjs';
const HERE = import.meta.dirname,
  ROOT = join(HERE, '../..');
const WORK = join(HERE, '.out'),
  OUT = join(WORK, `site-${process.pid}`),
  SHOTS = join(WORK, 'screenshots');
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await build({
  entryPoints: { ...Object.fromEntries(PAGES.map(({ id }) => [`pages/${id}`, `page:${id}`])), app: `${ROOT}/src/client/app.css` },
  outdir: join(OUT, 'assets'),
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  external: ['fs'],
  logLevel: 'error',
  chunkNames: 'chunks/[name]-[hash]',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'page-scripts',
      setup(b) {
        b.onResolve({ filter: /^page:/ }, ({ path }) => ({ path: path.slice(5), namespace: 'page' }));
        b.onLoad({ filter: /.*/, namespace: 'page' }, ({ path }) => ({
          contents: `import { boot } from './boot.ts';\nvoid boot(${JSON.stringify(path)});`,
          resolveDir: `${ROOT}/src/client`,
          loader: 'ts',
        }));
      },
    },
    {
      name: 'auth',
      setup(b) {
        b.onResolve({ filter: /\/auth\.ts$/ }, () => ({ path: join(HERE, 'fakeAuth.ts') }));
      },
    },
    themeCssPlugin(`${ROOT}/src/client/app.css`),
  ],
});
export const ALICE = 'did:plc:alicealicealicealicealic',
  BOB = 'did:plc:bobbobbobbobbobbobbobbob';
const CID = 'bafyreigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
const IMG = 'bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy',
  IMG2 = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const db = { space: new Map(), repo: new Map(), fail: new Set(), uploads: 0, log: [], blobGone: false };
const key = (did, c, r) => `${did}|${c}|${r}`;
export const priv = (did, c) => [...db.space].filter(([k]) => k.startsWith(`${did}|${c}|`)).map(([k, v]) => ({ rkey: k.split('|')[2], value: v }));
export const pub = (did, c) => [...db.repo].filter(([k]) => k.startsWith(`${did}|${c}|`)).map(([k, v]) => ({ rkey: k.split('|')[2], value: v }));
const xrpc = (as, nsid, q, body) => {
  const c = q.get('collection') || body?.collection,
    r = q.get('rkey') || body?.rkey;
  db.log.push(`${nsid} ${c || ''} ${r || ''}`);
  if (db.fail.has(`${nsid} ${c}`)) return [403, { error: 'InsufficientScope', message: 'missing scope' }];
  const uri = `at://${as}/${c}/${r}`;
  switch (nsid) {
    case 'com.atproto.space.listSpaces':
      return [200, { spaces: [{ space: `at:space/${as}/cc.coffeencode.docs.space/self` }] }];
    case 'com.atproto.space.listRecords': {
      const all = priv(as, c).sort((x, y) => (x.rkey < y.rkey ? 1 : -1)),
        n = Math.min(Number(q.get('limit') || 50), 100),
        at = Number(q.get('cursor') || 0),
        records = all.slice(at, at + n).map(({ rkey, value }) => ({ collection: c, rkey, cid: CID, value }));
      return [200, { records, ...(at + n < all.length ? { cursor: String(at + n) } : {}) }];
    }
    case 'com.atproto.space.getRecord': {
      const v = db.space.get(key(as, c, r));
      return v ? [200, { uri, cid: CID, value: v }] : [400, { error: 'RecordNotFound', message: 'not found' }];
    }
    case 'com.atproto.space.putRecord':
      db.space.set(key(as, c, r), body.record);
      return [200, { uri, cid: CID }];
    case 'com.atproto.space.deleteRecord':
      db.space.delete(key(as, c, r));
      return [200, {}];
    case 'com.atproto.repo.getRecord': {
      const v = db.repo.get(key(q.get('repo'), c, r));
      return v ? [200, { uri, cid: CID, value: v }] : [400, { error: 'RecordNotFound', message: 'x' }];
    }
    case 'com.atproto.repo.listRecords':
      return [200, { records: pub(q.get('repo'), c).map(({ rkey, value }) => ({ uri: `at://${as}/${c}/${rkey}`, cid: CID, value })) }];
    case 'com.atproto.repo.putRecord':
      if (JSON.stringify(body.record).includes('{"/":')) return [400, { error: 'InvalidRequest', message: 'bad blob' }];
      db.repo.set(key(as, c, r), body.record);
      return [200, { uri, cid: CID }];
    case 'com.atproto.repo.deleteRecord':
      db.repo.delete(key(as, c, r));
      return [200, {}];
    case 'com.atproto.repo.uploadBlob':
      db.uploads++;
      return [200, { blob: { $type: 'blob', ref: { $link: IMG2 }, mimeType: 'image/png', size: 70 } }];
    default:
      return [400, { error: 'Unknown', message: nsid }];
  }
};
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const raw = Buffer.concat(chunks);
  if (url.pathname.startsWith('/fake/xrpc/')) {
    const nsid = url.pathname.slice(11);
    if (nsid.endsWith('getBlob')) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(PNG);
      return;
    }
    let body;
    try {
      body = JSON.parse(raw.toString() || 'null');
    } catch {}
    const slow = db.slow?.[`${nsid} ${url.searchParams.get('collection') || body?.collection || ''}`];
    if (slow) await new Promise((r) => setTimeout(r, slow));
    const [status, out] = xrpc(req.headers['x-as'], nsid, url.searchParams, body);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out));
    return;
  }
  const page = pageFor(decodeURIComponent(url.pathname));
  const file = page ? pageAsset(page) + '.html' : url.pathname;
  for (const base of [OUT, ROOT + '/public', ROOT + '/dist']) {
    try {
      const b = await readFile(join(base, file));
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
      res.end(b);
      return;
    } catch {}
  }
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
export const origin = `http://127.0.0.1:${server.address().port}`;
export const browser = await chromium.launch();
export const external = [];
const CACHE = join(WORK, 'cache');
await mkdir(CACHE, { recursive: true });
const asset = async (href) => {
  const f = join(CACHE, createHash('sha1').update(href).digest('hex'));
  const cors = { 'access-control-allow-origin': '*' };
  try {
    return { headers: { ...cors, 'content-type': await readFile(f + '.type', 'utf8') }, body: await readFile(f) };
  } catch {}
  try {
    const r = await fetch(href, {
      headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36' },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return undefined;
    const body = Buffer.from(await r.arrayBuffer()),
      type = r.headers.get('content-type') || '';
    await writeFile(f, body);
    await writeFile(f + '.type', type);
    return { headers: { ...cors, 'content-type': type }, body };
  } catch {
    console.log('     (slow or missing asset)', href.slice(0, 90));
    return undefined;
  }
};
export async function open(as, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'], ...opts });
  await ctx.addInitScript((v) => {
    if (localStorage.getItem('as') === null) localStorage.setItem('as', v);
    localStorage.setItem('docs:spellcheck', 'off');
  }, as);
  await ctx.route(
    (u) => !u.href.startsWith(origin) && !u.href.startsWith('blob:') && !u.href.startsWith('data:'),
    async (route) => {
      const u = new URL(route.request().url());
      const cors = { 'access-control-allow-origin': '*' };
      if (/fonts\.g|cdnjs/.test(u.host)) {
        const r = await asset(u.href);
        return r ? route.fulfill(r) : route.abort();
      }
      external.push(u.href);
      if (u.host === 'plc.directory')
        return route.fulfill({
          headers: cors,
          json: { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] },
        });
      if (u.host === 'pds.example') {
        if (u.pathname.endsWith('getBlob'))
          return db.blobGone
            ? route.fulfill({ status: 404, headers: cors, body: '' })
            : route.fulfill({ headers: { ...cors, 'content-type': 'image/png' }, body: PNG });
        const [status, out] = xrpc('', u.pathname.slice(6), u.searchParams);
        return route.fulfill({ status, headers: cors, json: out });
      }
      return route.fulfill({ status: 404, headers: cors, body: '' });
    },
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on('pageerror', (e) => {
    if (!e.message.includes('document is sandboxed')) page.errors.push(e.message);
  });
  return page;
}
export const close = async () => {
  await browser.close();
  server.close();
  await rm(OUT, { recursive: true, force: true });
};
export { IMG, IMG2, key };

// --- Checks ---
let failed = 0;
export const ok = (passed, what, details = '') => {
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${what}`, passed ? '' : details);
  if (!passed) failed += 1;
};
// A step that breaks counts as one failure, and the ones after it still run.
export const step = async (name, run) => {
  try {
    await run();
  } catch (error) {
    ok(
      false,
      name,
      `${error.message.split('\n').slice(0, 3).join(' ')} ${error.stack.split('\n').find((line) => line.includes('test/browser/') && !line.includes('harness.mjs')) ?? ''}`,
    );
  }
};
// Saved to test/browser/.out/screenshots, to look at. Nothing compares them.
export const shot = async (page, name) => {
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
export const finish = async () => {
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
  await close();
  process.exitCode = failed ? 1 : 0;
};
