import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Puts a ?v= and a hash of the file on the site pages' own videos (/videos/…).
// Browsers keep a video for a year, so a remade one needs a new URL. The
// scripts that make the videos run it.
//
//   npm run video-urls

const root = fileURLToPath(new URL('../', import.meta.url));

const hashes = new Map();
const versionOf = async (path) => {
  if (!hashes.has(path)) hashes.set(path, createHash('sha256').update(await readFile(join(root, 'public', path))).digest('hex').slice(0, 10));
  return hashes.get(path);
};

const pages = ['landing/index.html', 'landing/docs.html', 'landing/sheets.html', 'landing/forms.html', 'landing/decks.html', 'legal/privacy.html', '404.html'];
let changed = 0;
for (const page of pages) {
  const file = join(root, 'public', page);
  const before = await readFile(file, 'utf8');
  let html = before;
  for (const [, path] of before.matchAll(/"(\/videos\/[\w-]+\.mp4)(?:\?v=\w+)?"/g)) {
    html = html.replaceAll(new RegExp(`"${path}(\\?v=\\w+)?"`, 'g'), `"${path}?v=${await versionOf(path)}"`);
  }
  if (html !== before) { await writeFile(file, html); changed++; console.log(`updated public/${page}`); }
}
console.log(changed ? `${changed} page(s) updated` : 'video URLs already up to date');
