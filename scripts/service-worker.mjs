import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'esbuild';
import { KEPT_PAGES, pageFile } from '../src/shared/pages.ts';

// Writes sw.js (src/client/serviceWorker.ts) for the app built in `out`, with what
// it keeps: `code`, the addresses of the scripts its pages need, and the files
// they all share. Its version changes when any of that does, which is what has
// browsers fetch it all again.
const SHARED = ['/assets/app.css', '/theme.js', '/app.webmanifest', '/favicons/drive.svg', '/favicons/docs.svg', '/favicons/sheets.svg', '/favicons/forms.svg', '/favicons/decks.svg'];

export async function writeServiceWorker(out, code, version) {
  const files = [...SHARED, ...[...code].sort()];
  if (!version) {
    const sum = createHash('sha256');
    for (const file of [...KEPT_PAGES.map((id) => `/${pageFile(id)}`), ...files]) sum.update(file).update(await readFile(join(out, file)));
    // The pages are kept with the headers they came with, which are set there.
    sum.update(await readFile(fileURLToPath(new URL('../src/worker/index.ts', import.meta.url))));
    version = sum.digest('hex').slice(0, 12);
  }
  await build({
    entryPoints: [fileURLToPath(new URL('../src/client/serviceWorker.ts', import.meta.url))],
    outfile: join(out, 'sw.js'),
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    logLevel: 'error',
    define: { VERSION: JSON.stringify(version), FILES: JSON.stringify(files) },
  });
}
