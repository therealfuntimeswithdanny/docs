// The Font Awesome kit fetches its code and runs it as inline <script>s, which
// the Content-Security-Policy blocks. Rather than allow every inline script,
// the policy lists the fingerprint of each file the kit injects. They change
// when the kit's Font Awesome version does: run `npm run fontawesome-hashes`
// after changing the kit's settings, then deploy.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const path = new URL('../app.config.json', import.meta.url);
const config = JSON.parse(await readFile(path, 'utf8'));
const headers = { Referer: `${config.origin}/`, Origin: config.origin };

const get = async (url, extra = {}) => {
  const response = await fetch(url, { headers: { ...headers, ...extra } });
  if (!response.ok) throw new Error(`${response.status} from ${url}. Is ${config.origin} allowed in the kit's settings?`);
  return response;
};

const loader = await (await get(config.fontAwesome.kit)).text();
const kit = JSON.parse(loader.match(/window\.FontAwesomeKitConfig\s*=\s*(\{.*?\});/)[1]);
if (kit.method !== 'js' || kit.license !== 'free' || kit.version === 'latest') {
  throw new Error(`Expected a free SVG kit pinned to one version, got ${kit.method}/${kit.license}/${kit.version}.`);
}

const files = [...(kit.v4shim.enabled ? ['free-v4-shims.min.js'] : []), 'free.min.js'];
const hashes = [];
for (const file of files) {
  const url = `${kit.baseUrl}/releases/v${kit.version}/js/${file}`;
  const bytes = Buffer.from(await (await get(url, { 'fa-kit-token': kit.token })).arrayBuffer());
  hashes.push(`sha256-${createHash('sha256').update(bytes).digest('base64')}`);
}

config.fontAwesome = { ...config.fontAwesome, version: kit.version, scriptHashes: hashes };
await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
console.log(`Kit ${kit.token}, Font Awesome ${kit.version}: ${hashes.length} hashes written to app.config.json.`);
