// The real Worker with its Durable Object and database, run here by Miniflare
// for the live editing tests. Accounts sign their own tokens, as their hosts
// do; only the directory of their public keys is made up.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { P256Keypair } from '@atproto/crypto';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import config from '../app.config.json' with { type: 'json' };
import { logAudience } from '../src/shared/formLog.ts';
import { LIVE_METHOD } from '../src/shared/live.ts';

const ROOT = join(import.meta.dirname, '..');

// Waits that would take a test minutes are cut short in the code as it's built.
export const shorten = (times) => ({
  name: 'shorten',
  setup(b) {
    b.onLoad({ filter: /src\/shared\/live\.ts$/ }, ({ path }) => {
      let contents = readFileSync(path, 'utf8');
      for (const [name, ms] of Object.entries(times)) {
        const line = new RegExp(`export const ${name} = [^;]+;`);
        if (!line.test(contents)) throw new Error(`No ${name} in ${path}`);
        contents = contents.replace(line, `export const ${name} = ${ms};`);
      }
      return { contents, loader: 'ts' };
    });
  },
});

const b64 = (value) => Buffer.from(value).toString('base64url');

export async function startWorker({ admin, dids, times = {}, bindings = {}, outside, pds, assets }) {
  const keys = new Map(await Promise.all(dids.map(async (did) => [did, await P256Keypair.create()])));
  const { outputFiles } = await build({
    entryPoints: [`${ROOT}/src/worker/main.ts`], bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022',
    external: ['cloudflare:*', 'node:*'], conditions: ['workerd', 'worker', 'browser'], logLevel: 'error', plugins: [shorten(times)],
  });
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{
      name: 'docs', modules: true, script: outputFiles[0].text, compatibilityDate: '2026-12-01', compatibilityFlags: ['fetch_redirect_error'],
      bindings: { LIVE_ADMIN_DID: admin, ...bindings },
      ...(assets && { serviceBindings: { ASSETS: assets } }),
      durableObjects: { LIVE: { className: 'LiveGroup', useSQLite: true }, ANSWERS: { className: 'AnswerDesk', useSQLite: true } },
      d1Databases: ['LIVE_DB', 'MARKET'],
      outboundService: async (request) => {
        const answer = await outside?.(request, keys);
        if (answer) return answer;
        const did = decodeURIComponent(new URL(request.url).pathname.slice(1));
        const key = keys.get(did);
        return key
          ? Response.json({ id: did, verificationMethod: [{ id: `${did}#atproto`, type: 'Multikey', controller: did, publicKeyMultibase: key.did().slice('did:key:'.length) }], ...(pds && { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: pds }] }) })
          : new Response('not found', { status: 404 });
      },
    }],
  }));
  const url = await mf.ready;
  const db = await mf.getD1Database('LIVE_DB');
  const migrate = async (to, names) => {
    const sql = names.map((name) => readFileSync(`${ROOT}/migrations/${name}.sql`, 'utf8')).join('\n').replace(/^--.*$/gm, '');
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) await to.prepare(statement).run();
  };
  const market = await mf.getD1Database('MARKET');
  await migrate(db, ['0003_live', '0004_live_limits', '0005_notices', '0008_live_editors']);
  await migrate(market, ['0007_market']);

  // What an account's host gives the app to prove who it is.
  const token = async (did, { method = LIVE_METHOD, audience = logAudience(config.origin), by = did, life = 60 } = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const body = `${b64(JSON.stringify({ alg: 'ES256', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: did, aud: audience, lxm: method, iat: now, exp: now + life }))}`;
    return `${body}.${b64(await keys.get(by).sign(new TextEncoder().encode(body)))}`;
  };
  const call = async (did, method, path, body) => fetch(new URL(path, url), {
    method, headers: { Authorization: `Bearer ${await token(did)}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { url, db, market, token, call, mf, stop: () => mf.dispose() };
}
