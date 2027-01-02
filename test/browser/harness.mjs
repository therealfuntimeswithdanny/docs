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
// What a PDS does for someone reading another account's space: it proves each
// record with a key shared with whoever asked (see @atproto/space).
import { P256Keypair } from '@atproto/crypto';
import { cidForLex } from '@atproto/lex-cbor';
import { jsonToLex } from '@atproto/lex-json';
import { createRecordMacHeaders, decapsulate, parseMacRequest, RECORD_MAC_PROFILE } from '@atproto/space';
import { PAGES, pageAsset, pageFor } from '../../src/shared/pages.ts';
import { connect } from 'node:net';
import { itemsFrom, settingsFrom, takesAnonymous } from '../../src/client/forms/model.ts';
import { ANONYMOUS_PATH } from '../../src/shared/anonymousForm.ts';
import { LOG_MANAGE } from '../../src/shared/formLog.ts';
import { LIVE_METHOD } from '../../src/shared/live.ts';
import { responseTo } from '../../src/worker/anonymousForm.ts';
import { themeCssPlugin } from '../../scripts/theme-css.mjs';
import { shorten, startWorker } from '../liveWorker.mjs';
const HERE = import.meta.dirname,
  ROOT = join(HERE, '../..');
const WORK = join(HERE, '.out'),
  OUT = join(WORK, `site-${process.pid}`),
  SHOTS = join(WORK, 'screenshots');
// Where the pages' code is, for a test that adds to it.
export const site = OUT;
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
    // Waits in live editing, cut short for a test that sets them (live.mjs).
    ...(process.env.LIVE_TIMES ? [shorten(JSON.parse(process.env.LIVE_TIMES))] : []),
  ],
});
// What a presentation downloaded as a web page plays with.
await build({ entryPoints: { 'deck-player': `${ROOT}/src/client/decks/standalone.ts` }, outdir: join(OUT, 'assets'), bundle: true, format: 'iife', platform: 'browser', target: 'es2022', minify: true, logLevel: 'error' });
export const ALICE = 'did:plc:alicealicealicealicealic',
  BOB = 'did:plc:bobbobbobbobbobbobbobbob',
  CAROL = 'did:plc:carolcarolcarolcarolcaro';
const CID = 'bafyreigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
const IMG = 'bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy',
  IMG2 = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
// The address of some bytes, as a PDS gives it. The client checks what it reads
// from a space against it.
export const cidOf = (bytes) => {
  const cid = Buffer.concat([Buffer.from([1, 0x55, 0x12, 0x20]), createHash('sha256').update(bytes).digest()]);
  const bits = [...cid].map((byte) => byte.toString(2).padStart(8, '0')).join('');
  return `b${bits.match(/.{1,5}/g).map((five) => 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(five.padEnd(5, '0'), 2)]).join('')}`;
};
// What a PDS takes a file for when it goes by how it begins, as @atproto/pds does.
const sniffed = (bytes) => (String(bytes.subarray(0, 6)) === '<?xml ' ? 'application/xml' : undefined);
const uploadedTypes = new Map();
const typeOf = (cid) => uploadedTypes.get(cid) ?? sniffed(db.blobs?.get(cid) ?? PNG) ?? 'image/png';
// Set db.blobs to a Map to keep what is uploaded and serve it back, and to have
// images go the way they do on a PDS: deleted once no record uses them, with
// records that name a missing one refused. Without it, every upload is IMG2
// and every image the same dot.
const blobsIn = (record) => [...JSON.stringify(record ?? null).matchAll(/"\$link":"([^"]+)"/g)].map(([, cid]) => cid);
const dropUnused = (old) => {
  const used = db.blobs && new Set([...db.space.values(), ...db.repo.values(), ...db.questions.values(), ...db.group.values()].flatMap(blobsIn));
  if (used) for (const cid of old) if (!used.has(cid)) db.blobs.delete(cid);
};
const remove = (records, k) => {
  const old = blobsIn(records.get(k));
  records.delete(k);
  dropUnused(old);
};
const putWithBlobs = (records, k, record) => {
  if (db.blobs && blobsIn(record).some((cid) => !db.blobs.has(cid))) return false;
  const old = blobsIn(records.get(k));
  records.set(k, record);
  dropUnused(old);
  return true;
};
// Each published form's questions are also kept by the form's key, in db.questions.
const QUESTIONS = 'cc.coffeencode.drive.formQuestions';
const formOf = (space) => String(space ?? '').split('/').pop();
// A form's answers can be read by the account that made it, and by the members
// it added to their space, in db.members: its reviewers. What it tells those
// is kept by the form's key. Nothing says what a host calls turning someone
// away, so this one has words of its own.
const RESPONSES = 'cc.coffeencode.drive.formResponseSpace', REVIEW = 'cc.coffeencode.drive.formReview';
const spaceOwner = (space) => String(space ?? '').split('/')[1];
export const db = { blobs: undefined, space: new Map(), questions: new Map(), repo: new Map(), fail: new Set(), uploads: 0, log: [], sent: [], blobGone: false, mail: false, email: undefined, mails: [], guests: undefined, posts: [], group: new Map(), members: new Map(), uploadedBy: new Map() };
const RESPONSE = 'cc.coffeencode.drive.formResponse';
const key = (did, c, r) => `${did}|${c}|${r}`;
export const priv = (did, c) => [...db.space].filter(([k]) => k.startsWith(`${did}|${c}|`)).map(([k, v]) => ({ rkey: k.split('|')[2], value: v }));
export const pub = (did, c) => [...db.repo].filter(([k]) => k.startsWith(`${did}|${c}|`)).map(([k, v]) => ({ rkey: k.split('|')[2], value: v }));
// Groups are kept apart, by space, repo, collection and key, with each space's
// members in db.members. Members who aren't allowed are turned away, as a PDS does.
const groupXrpc = (as, nsid, q, body, space, c, r) => {
  const owner = spaceOwner(space);
  const members = db.members.get(space) ?? new Map();
  const repo = q.get('repo') || body?.repo || as;
  const at = (who) => `${space}|${who}|${c}|${r}`;
  const may = (what) => as === owner || members.get(as)?.[what];
  const denied = [403, { error: 'NotAuthorized', message: 'not a member' }];
  switch (nsid) {
    case 'com.atproto.space.createSpace':
      db.members.set(space, new Map());
      return [200, { space }];
    case 'com.atproto.space.deleteSpace':
      if (as !== owner) return denied;
      db.members.delete(space);
      for (const k of [...db.group.keys()]) if (k.startsWith(`${space}|`)) db.group.delete(k);
      return [200, {}];
    case 'com.atproto.space.getSpace':
      return [200, { space, policy: { $type: 'com.atproto.memberspace.policy', publicRead: false, publicWrite: false } }];
    case 'com.atproto.memberspace.putMembers':
      for (const member of body.members) members.set(member.did, member);
      db.members.set(space, members);
      return [200, {}];
    case 'com.atproto.memberspace.removeMembers':
      for (const did of body.dids) members.delete(did);
      return [200, {}];
    case 'com.atproto.space.listWriters': {
      // Only the creator and members who can write are tracked.
      const dids = new Set([...db.group.keys()].filter((k) => k.startsWith(`${space}|`)).map((k) => k.split('|')[1]).filter((did) => did === owner || members.get(did)?.write));
      const rev = '3laaaaaaaaaaa';
      return [200, { repos: [...dids].map((did) => ({ $type: 'com.atproto.space.defs#repoWrite', repo: did, repoRev: rev, data: { $bytes: 'AAAA' }, spaceRev: rev })) }];
    }
    case 'com.atproto.space.listRecords': {
      const prefix = `${space}|${repo}|${c}|`;
      return [200, { records: [...db.group].filter(([k]) => k.startsWith(prefix)).map(([k, value]) => ({ collection: c, rkey: k.slice(prefix.length), cid: CID, value })) }];
    }
    case 'com.atproto.space.getRecord': {
      const value = db.group.get(at(repo));
      return value ? [200, { uri: `at://${repo}/${c}/${r}`, cid: CID, value }] : [400, { error: 'RecordNotFound', message: 'not found' }];
    }
    case 'com.atproto.space.putRecord':
      if (!may('write')) return denied;
      // As on a PDS, a record can only name files its writer's account holds.
      if (db.blobs && blobsIn(body.record).some((cid) => !db.uploadedBy.get(cid)?.has(as))) return [400, { error: 'InvalidRequest', message: 'Could not find blob' }];
      db.group.set(at(as), body.record);
      return [200, { uri: `at://${as}/${c}/${r}`, cid: CID }];
    case 'com.atproto.space.deleteRecord':
      db.group.delete(at(as));
      return [200, {}];
    default:
      return undefined;
  }
};
const xrpc = (as, nsid, q, body, raw, type) => {
  const c = q.get('collection') || body?.collection,
    r = q.get('rkey') || body?.rkey;
  db.log.push(`${nsid} ${c || ''} ${r || ''}`);
  if (db.fail.has(`${nsid} ${c}`)) return [403, { error: 'InsufficientScope', message: 'missing scope' }];
  const space = q.get('space') || body?.space || (body?.spaceType && `at:space/${as}/${body.spaceType}/${body.skey}`);
  const uri = `at://${as}/${c}/${r}`;
  if (/cc\.coffeencode\.drive\.groupSpace|org\.atgrp\.members/.test(space)) {
    const answer = groupXrpc(as, nsid, q, body, space, c, r);
    if (answer) return answer;
  }
  switch (nsid) {
    // Not signed: the pretend log below takes its word for who is asking.
    case 'com.atproto.server.getServiceAuth':
      return [200, { token: `${as}|${q.get('lxm')}` }];
    // db.email: the address, where the sign-in was allowed to read it.
    case 'com.atproto.server.getSession':
      return [200, { did: as, ...(db.email ? { email: db.email, emailConfirmed: false } : {}) }];
    case 'com.atproto.space.listSpaces':
      return [200, { spaces: [{ space: `at:space/${as}/cc.coffeencode.docs.space/self` }] }];
    // A form's own spaces. Everyone's records are kept together here, whatever
    // the space, and a form can only be answered by the account that made it.
    case 'com.atproto.space.createSpace':
      return [200, { space: `at:space/${as}/${body.spaceType}/${body.skey}` }];
    case 'com.atproto.space.deleteSpace':
      if (as !== spaceOwner(space)) return [403, { error: 'NotAuthorized', message: 'not yours' }];
      db.members.delete(space);
      if (!space.includes(RESPONSES)) db.questions.delete(formOf(space));
      return [200, {}];
    case 'com.atproto.space.getSpace':
      return [200, { space, policy: { $type: 'com.atproto.memberspace.policy', publicRead: !space.includes(RESPONSES), publicWrite: space.includes(RESPONSES) } }];
    case 'com.atproto.memberspace.putMembers':
      db.members.set(space, new Map([...(db.members.get(space) ?? []), ...body.members.map((member) => [member.did, member])]));
      return [200, {}];
    case 'com.atproto.memberspace.removeMembers':
      for (const did of body.dids) db.members.get(space)?.delete(did);
      return [200, {}];
    // Reading a space as others do takes a credential from the account it belongs
    // to. This one isn't signed: the client leaves checking that to a PDS.
    case 'com.atproto.space.getDelegationToken':
      return [200, { token: `delegated|${as}` }];
    case 'com.atproto.space.authorizeSpaceSync': {
      const who = String(body.delegationToken).split('|')[1];
      if (body.space.includes(RESPONSES) && who !== spaceOwner(body.space) && !db.members.get(body.space)?.get(who)?.read) return [403, { error: 'NoSuchReader', message: 'ask whoever made it' }];
      const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const iat = Math.floor(Date.now() / 1000);
      const claims = { iss: spaceOwner(body.space), sub: body.space, cnf: { kid: body.credentialKey }, iat, exp: iat + 600, jti: 'x' };
      return [200, { credential: `${part({ alg: 'ES256', typ: 'atproto-space-credential+jwt', kid: '#atproto' })}.${part(claims)}.${part('unsigned')}` }];
    }
    // Who has answered a form: everyone with a response, whichever form it's to.
    case 'com.atproto.space.listWriters': {
      const dids = new Set([...db.space.keys()].map((k) => k.split('|')).filter(([, collection]) => collection === 'cc.coffeencode.drive.formResponse').map(([did]) => did));
      const rev = '3laaaaaaaaaaa';
      return [200, { repos: [...dids].map((repo) => ({ $type: 'com.atproto.space.defs#repoWrite', repo, repoRev: rev, data: { $bytes: 'AAAA' }, spaceRev: rev })) }];
    }
    case 'com.atproto.space.listRecords': {
      // db.unreadable: accounts whose repo can't be read just now.
      // db.missing: accounts with no repo in the space, as before a first response.
      if (db.missing?.has(as)) return [400, { error: 'RepoNotFound', message: 'no repo' }];
      if (db.unreadable?.has(as)) return [500, { error: 'InternalServerError', message: 'try later' }];
      const all = priv(as, c).sort((x, y) => (x.rkey < y.rkey ? 1 : -1)),
        n = Math.min(Number(q.get('limit') || 50), 100),
        at = Number(q.get('cursor') || 0),
        records = all.slice(at, at + n).map(({ rkey, value }) => ({ collection: c, rkey, cid: CID, value }));
      return [200, { records, ...(at + n < all.length ? { cursor: String(at + n) } : {}) }];
    }
    case 'com.atproto.space.getRecord': {
      const v = c === REVIEW ? db.space.get(key(as, c, formOf(space))) : (c === QUESTIONS && db.questions.get(formOf(q.get('space')))) || db.space.get(key(as, c, r));
      return v ? [200, { uri, cid: CID, value: v }] : [400, { error: 'RecordNotFound', message: 'not found' }];
    }
    case 'com.atproto.space.putRecord':
      if (c === REVIEW) { db.space.set(key(as, c, formOf(space)), body.record); return [200, { uri, cid: CID }]; }
      if (c === QUESTIONS && db.blobs && blobsIn(body.record).some((cid) => db.uploadedBy.has(cid) && !db.uploadedBy.get(cid).has(as))) return [400, { error: 'InvalidRequest', message: 'Could not find blob' }];
      if (!putWithBlobs(db.space, key(as, c, r), body.record)) return [400, { error: 'InvalidRequest', message: 'Could not find blob' }];
      if (c === QUESTIONS) putWithBlobs(db.questions, formOf(body.space), body.record);
      return [200, { uri, cid: CID }];
    case 'com.atproto.space.createRecord':
      if (db.space.has(key(as, c, r))) return [400, { error: 'RecordAlreadyExists', message: 'it exists' }];
      if (!putWithBlobs(db.space, key(as, c, r), body.record)) return [400, { error: 'InvalidRequest', message: 'Could not find blob' }];
      return [200, { uri, cid: CID }];
    case 'com.atproto.space.deleteRecord':
      remove(db.space, key(as, c, r));
      return [200, {}];
    case 'com.atproto.repo.getRecord': {
      const v = db.repo.get(key(q.get('repo'), c, r));
      return v ? [200, { uri, cid: CID, value: v }] : [400, { error: 'RecordNotFound', message: 'x' }];
    }
    case 'com.atproto.repo.listRecords':
      return [200, { records: pub(q.get('repo'), c).map(({ rkey, value }) => ({ uri: `at://${as}/${c}/${rkey}`, cid: CID, value })) }];
    case 'com.atproto.repo.createRecord': {
      const rkey = `3lcreated${String(db.repo.size).padStart(4, '0').replace(/\d/g, (d) => 'bcdefghijk'[d])}`;
      db.repo.set(key(as, c, rkey), body.record);
      return [200, { uri: `at://${as}/${c}/${rkey}`, cid: CID }];
    }
    case 'com.atproto.repo.putRecord':
      if (JSON.stringify(body.record).includes('{"/":')) return [400, { error: 'InvalidRequest', message: 'bad blob' }];
      if (!putWithBlobs(db.repo, key(as, c, r), body.record)) return [400, { error: 'InvalidRequest', message: 'Could not find blob' }];
      return [200, { uri, cid: CID }];
    case 'com.atproto.repo.deleteRecord':
      remove(db.repo, key(as, c, r));
      return [200, {}];
    case 'com.atproto.repo.uploadBlob':
      db.uploads++;
      if (db.blobs) {
        const cid = cidOf(raw);
        db.blobs.set(cid, raw);
        db.uploadedBy.set(cid, (db.uploadedBy.get(cid) ?? new Set()).add(as));
        uploadedTypes.set(cid, sniffed(raw) ?? type);
        return [200, { blob: { $type: 'blob', ref: { $link: cid }, mimeType: typeOf(cid), size: raw.length } }];
      }
      return [200, { blob: { $type: 'blob', ref: { $link: IMG2 }, mimeType: 'image/png', size: 70 } }];
    default:
      return [400, { error: 'Unknown', message: nsid }];
  }
};
// In a group's space an account has only the files it uploaded.
const holds = (params, as) => !db.blobs || !(String(params.get('space')).includes('groupSpace') || (String(params.get('space')).includes('drive.formSpace') && db.uploadedBy.has(params.get('cid')))) || Boolean(db.uploadedBy.get(params.get('cid'))?.has(params.get('repo') ?? as));
const kemKeys = new Map([ALICE, BOB, CAROL, 'did:plc:crewcrewcrewcrewcrewcrew'].map((did) => [did, P256Keypair.create()]));
const didDocument = async (did) => {
  const key = await kemKeys.get(did);
  return {
    id: did,
    service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }],
    ...(key ? { verificationMethod: [{ id: `${did}#atproto_kem`, type: 'Multikey', controller: did, publicKeyMultibase: key.did().slice('did:key:'.length) }] } : {}),
  };
};
// A record read by someone else comes with its address, its real CID and the
// headers that prove both.
const proved = async (url, accept, out) => {
  const repo = url.searchParams.get('repo');
  const request = parseMacRequest(accept, RECORD_MAC_PROFILE);
  const uri = `${url.searchParams.get('space')}/${repo}/${url.searchParams.get('collection')}/${url.searchParams.get('rkey')}`;
  const cid = await cidForLex(jsonToLex(out.value));
  const sharedSecret = decapsulate(await kemKeys.get(repo), request.keyShare);
  const { headers } = createRecordMacHeaders(uri, cid, { ...request, sharedSecret });
  return { headers: { ...headers, 'access-control-expose-headers': Object.keys(headers).join(', ') }, body: { ...out, uri, cid: cid.toString() } };
};
// Live editing runs the real Worker, for tests that ask for it. Its WebSockets
// pass through here, where they can be cut.
export const live = { worker: undefined, sockets: new Set(), down: false };
export async function startLive(admin, more = {}) {
  live.worker = await startWorker({ ...more, admin, dids: [ALICE, BOB, CAROL], times: JSON.parse(process.env.LIVE_TIMES || '{}') });
}
const passOn = (req, socket, head) => {
  const to = new URL(live.worker?.url ?? 'http://127.0.0.1:1');
  if (!live.worker || live.down) { socket.destroy(); return; }
  const upstream = connect(Number(to.port), to.hostname, () => {
    const headers = req.rawHeaders.reduce((out, part, i, all) => (i % 2 ? out : `${out}${part}: ${part.toLowerCase() === 'host' ? to.host : all[i + 1]}\r\n`), '');
    upstream.write(`GET ${req.url} HTTP/1.1\r\n${headers}\r\n`);
    if (head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  // The token says whose it is.
  const who = JSON.parse(Buffer.from(String(req.headers['sec-websocket-protocol']).split(',')[1].split('.')[1], 'base64url')).iss;
  const pair = { who, cut: () => { socket.destroy(); upstream.destroy(); } };
  live.sockets.add(pair);
  for (const s of [socket, upstream]) s.on('error', pair.cut).on('close', () => { pair.cut(); live.sockets.delete(pair); });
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
      if (!holds(url.searchParams, req.headers['x-as'])) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end('{"error":"BlobNotFound"}');
        return;
      }
      res.writeHead(200, { 'content-type': typeOf(url.searchParams.get('cid')) });
      res.end(db.blobs?.get(url.searchParams.get('cid')) ?? PNG);
      return;
    }
    let body;
    try {
      body = JSON.parse(raw.toString() || 'null');
    } catch {}
    const slow = db.slow?.[`${nsid} ${url.searchParams.get('collection') || body?.collection || ''}`];
    if (slow) await new Promise((r) => setTimeout(r, slow));
    if (live.worker && nsid.endsWith('getServiceAuth') && url.searchParams.get('lxm') === LIVE_METHOD) {
      const refused = db.fail.has('liveEditing');
      res.writeHead(refused ? 403 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(refused ? { error: 'InsufficientScope', message: 'missing scope' } : { token: await live.worker.token(req.headers['x-as']) }));
      return;
    }
    // What an account's host takes: more for a record, or a file.
    if (body && raw.length > (/\.(put|create)Record$|\.applyWrites$/.test(nsid) ? db.most ?? 1_000_000 : 150 * 1024) && !nsid.endsWith('uploadBlob')) {
      res.writeHead(413, { 'content-type': 'application/json' });
      res.end('{"error":"PayloadTooLarge","message":"request entity too large"}');
      return;
    }
    const [status, out] = xrpc(req.headers['x-as'], nsid, url.searchParams, body, raw, req.headers['content-type']);
    // It was done, and the page never hears.
    if (db.fail.delete(`after ${nsid} ${body?.collection ?? body?.record?.$type ?? ''}`)) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end('{"error":"UpstreamFailure","message":"no answer"}');
      return;
    }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out));
    return;
  }
  if (url.pathname.startsWith('/api/live') || url.pathname.startsWith('/api/notices') || url.pathname.startsWith('/api/market')) {
    if (!live.worker || live.down) { res.writeHead(503).end('{}'); return; }
    // Pages go on asking while a test ends and the Worker stops.
    const answer = await fetch(new URL(req.url, live.worker.url), { method: req.method, headers: { authorization: req.headers.authorization ?? '' }, ...(raw.length ? { body: raw } : {}) }).catch(() => undefined);
    if (!answer) { res.writeHead(503).end('{}'); return; }
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(await answer.text());
    return;
  }
  // The Worker's log of responses to forms that hide their scores, in db.sent.
  if (url.pathname.startsWith('/api/form-log/')) {
    const [owner, form] = url.pathname.split('/').slice(3).map(decodeURIComponent);
    const [who] = String(req.headers.authorization).replace('Bearer ', '').split('|');
    const json = (status, out) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    };
    if (db.fail.has('log')) return json(500, {});
    if (req.method === 'POST') {
      const { response, record } = JSON.parse(raw.toString());
      const cid = String(await cidForLex(jsonToLex(record)));
      const last = db.sent.filter((e) => e.owner === owner && e.form === form && e.respondent === who && e.response === response).at(-1);
      if (last?.cid !== cid) db.sent.push({ id: db.sent.length + 1, owner, form, respondent: who, response, cid, record: JSON.stringify(record), at: Date.now() });
      return json(200, { cid });
    }
    if (who !== owner) return json(401, {});
    return json(200, { entries: db.sent.filter((e) => e.owner === owner && e.form === form && e.id > Number(url.searchParams.get('after') || 0)) });
  }
  // The Worker's part in answering without signing in, checking answers as it
  // does. Off unless db.guests is set, to the account they're saved on.
  if (url.pathname.startsWith(ANONYMOUS_PATH)) {
    const json = (status, out) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    };
    const [owner, form, image] = url.pathname.slice(ANONYMOUS_PATH.length + 1).split('/').map(decodeURIComponent);
    if (db.fail.has('guests')) return json(502, { error: 'Unreachable' });
    if (!owner) return json(200, { available: Boolean(db.guests), account: db.guests });
    if (!db.guests) return json(503, { error: 'NotConfigured' });
    if (req.method === 'DELETE') {
      if (String(req.headers.authorization) !== `Bearer ${owner}|${LOG_MANAGE}`) return json(401, { error: 'Unauthorized' });
      for (const { rkey } of priv(db.guests, RESPONSE)) db.space.delete(key(db.guests, RESPONSE, rkey));
      db.erased = form;
      return json(200, { ok: true });
    }
    const record = db.questions.get(form);
    if (!record) return json(404, { error: 'NotFound' });
    const items = itemsFrom(record.items), settings = settingsFrom(record.settings);
    if (!takesAnonymous(settings, items)) return json(403, { error: 'SignInRequired' });
    if (image) {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(PNG);
      return;
    }
    if (req.method === 'GET') return json(200, { siteKey: 'site-key', form: record });
    const sent = JSON.parse(raw.toString());
    db.posts.push(sent);
    if (db.fail.has('guest-limit')) return json(429, { error: 'TooMany' });
    const response = responseTo({ items, settings }, sent);
    if (!response) return json(409, { error: 'Changed' });
    if (!db.space.has(key(db.guests, RESPONSE, sent.key))) db.space.set(key(db.guests, RESPONSE, sent.key), response);
    // It was saved, and the page never hears.
    if (db.fail.delete('guest-reply')) return json(502, { error: 'NotSaved' });
    return json(200, { ok: true });
  }
  // The Worker's emailed copies, in db.mails. Off unless db.mail is set.
  if (url.pathname.startsWith('/api/form-copy')) {
    const post = req.method === 'POST';
    res.writeHead(post && db.fail.has('mail') ? 502 : 200, { 'content-type': 'application/json' });
    if (post && !db.fail.has('mail')) db.mails.push({ path: url.pathname, ...JSON.parse(raw.toString()), to: db.email });
    res.end(JSON.stringify(post ? {} : { available: db.mail }));
    return;
  }
  const page = pageFor(decodeURIComponent(url.pathname));
  const file = page ? pageAsset(page) + '.html' : url.pathname.replace('/assets/harper_', '/harper_');
  for (const base of [OUT, ROOT + '/public', ROOT + '/dist', ROOT + '/node_modules/harper.js/dist']) {
    try {
      const b = await readFile(join(base, file));
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
      res.end(b);
      return;
    } catch {}
  }
  res.writeHead(404).end();
});
server.on('upgrade', passOn);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
export const origin = `http://127.0.0.1:${server.address().port}`;
export const browser = await chromium.launch();
export const external = [];
const CACHE = join(WORK, 'cache');
await mkdir(CACHE, { recursive: true });
export const asset = async (href) => {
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
// Spell check is off unless `spelling` is set: it's slow to load, and its card
// can cover what a test clicks.
export async function open(as, { spelling = false, ...opts } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'], ...opts });
  await ctx.addInitScript(
    ([v, checked]) => {
      if (localStorage.getItem('as') === null) localStorage.setItem('as', v);
      if (!checked) localStorage.setItem('docs:spellcheck', 'off');
    },
    [as, spelling],
  );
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
      // Turnstile, which nobody has to answer.
      if (u.host === 'challenges.cloudflare.com') return db.fail.has('turnstile') ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: 'window.turnstile = { render: (_, { callback }) => { setTimeout(() => callback("human"), 50); return "1"; }, remove() {} };' });
      // The index of what points at a record, which finds a shared file's comments.
      if (u.host === 'constellation.microcosm.blue') {
        const [collection] = u.searchParams.get('source').split(':');
        const records = [...db.repo].filter(([k, value]) => k.split('|')[1] === collection && value.subject?.uri === u.searchParams.get('subject')).map(([k]) => ({ did: k.split('|')[0], collection, rkey: k.split('|')[2] }));
        return route.fulfill({ headers: cors, json: { total: records.length, records, cursor: null } });
      }
      if (u.host === 'plc.directory') return route.fulfill({ headers: cors, json: await didDocument(decodeURIComponent(u.pathname.slice(1))) });
      if (u.host === 'pds.example') {
        if (u.pathname.endsWith('getBlob'))
          return db.blobGone || !holds(u.searchParams, '')
            ? route.fulfill({ status: 404, headers: cors, body: '' })
            : route.fulfill({ headers: { ...cors, 'content-type': typeOf(u.searchParams.get('cid')) }, body: db.blobs?.get(u.searchParams.get('cid')) ?? PNG });
        // Someone else's repo in a space, by its owner's name.
        const [status, out] = xrpc(u.searchParams.get('repo') ?? '', u.pathname.slice(6), u.searchParams, route.request().postDataJSON());
        // The browser asks first whether it may send the header.
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
        const accept = route.request().headers()['accept-signature'];
        if (status === 200 && accept && u.pathname.endsWith('space.getRecord')) {
          const { headers, body } = await proved(u, accept, out);
          return route.fulfill({ status, headers: { ...cors, ...headers }, json: body });
        }
        return route.fulfill({ status, headers: cors, json: out });
      }
      const kept = u.host === 'cdn.coffeencode.cc' && [...(db.blobs ?? [])].find(([cid]) => u.pathname.includes(cid));
      if (kept) return route.fulfill({ headers: { 'content-type': 'image/png' }, body: kept[1] });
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
// Something from the New or Move in menu of a group's page.
export const fromMenu = async (page, menu, kind) => {
  await page.click(`[data-group-menus] [data-menu-button="${menu}"]`);
  await page.click(`[data-group-menus] [data-${menu}-kind="${kind}"]`);
};
export const shot = async (page, name) => {
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
export const finish = async () => {
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
  await close();
  process.exitCode = failed ? 1 : 0;
};
