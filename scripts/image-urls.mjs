import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Points the site pages' screenshots at IMRS (imrs.coffeencode.cc), which
// serves a smaller AVIF copy of any public image. Each <picture> keeps its
// local PNG for browsers without AVIF, so this only adds
//   <source type="image/avif" srcset="https://imrs.coffeencode.cc/?url=…">
// in front of each PNG source. IMRS caches an image for a year, so the URL it
// is given carries ?v= and a hash of the PNG: a retaken screenshot gets a new
// URL. Run it after changing a screenshot (npm run screenshots runs it); it
// replaces the sources it added last time.
//
// It also puts a new ?v= on the pages' own videos (/videos/…), which browsers
// keep for a year too.
//
//   npm run image-urls

const root = fileURLToPath(new URL('../', import.meta.url));
const { origin } = JSON.parse(await readFile(join(root, 'app.config.json'), 'utf8'));
const IMRS = 'https://imrs.coffeencode.cc/?url=';

const hashes = new Map();
const versionOf = async (path) => {
  if (!hashes.has(path)) hashes.set(path, createHash('sha256').update(await readFile(join(root, 'public', path))).digest('hex').slice(0, 10));
  return hashes.get(path);
};
const imrsUrl = async (path) => `${IMRS}${encodeURIComponent(`${origin}${path}?v=${await versionOf(path)}`)}`;

const pages = ['landing/index.html', 'landing/docs.html', 'landing/sheets.html', 'landing/forms.html', 'landing/decks.html', 'legal/privacy.html', '404.html'];
let changed = 0;
for (const page of pages) {
  const file = join(root, 'public', page);
  const before = await readFile(file, 'utf8');
  // Drop the IMRS sources from the last run, then add fresh ones.
  let html = before.replace(/^[ \t]*<source type="image\/avif" srcset="https:\/\/imrs\.coffeencode\.cc\/[^"]*"[^>]*>\n/gm, '');
  const lines = [];
  let inPicture = false; // <source> is only allowed inside a <picture>
  for (const line of html.split('\n')) {
    if (line.includes('<picture')) inPicture = true;
    const indent = line.match(/^\s*/)[0];
    const source = inPicture && line.match(/<source srcset="(\/screenshots\/[^"]+\.png)"( media="[^"]*")?>/);
    const img = inPicture && line.match(/<img src="(\/screenshots\/[^"]+\.png)"/);
    if (source) lines.push(`${indent}<source type="image/avif" srcset="${await imrsUrl(source[1])}"${source[2] || ''}>`);
    else if (img) lines.push(`${indent}<source type="image/avif" srcset="${await imrsUrl(img[1])}">`);
    lines.push(line);
    if (line.includes('</picture>')) inPicture = false;
  }
  html = lines.join('\n');
  for (const [, path] of html.matchAll(/"(\/videos\/[\w-]+\.mp4)(?:\?v=\w+)?"/g)) {
    html = html.replaceAll(new RegExp(`"${path}(\\?v=\\w+)?"`, 'g'), `"${path}?v=${await versionOf(path)}"`);
  }
  if (html !== before) { await writeFile(file, html); changed++; console.log(`updated public/${page}`); }
}
console.log(changed ? `${changed} page(s) updated` : 'image URLs already up to date');
