import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { browser, close } from '../test/browser/harness.mjs';
import { make } from './videos/film.mjs';
import { STORIES } from './videos/stories.mjs';

// Makes the videos on /docs, one for each feature, in light and dark, from the
// real app. videos/stories.mjs says what happens in each one, videos/film.mjs
// how they look, and videos/coast.mjs draws the trip they're all about.
//
//   npm run docs-videos                          all of them
//   npm run docs-videos -- icons sharing dark    some of them
//   npm run docs-videos -- icons light --stills 2,8    only those seconds, as
//       PNGs in test/browser/.out/videos (or --stills all, every 0.75 s)
//   npm run docs-videos -- icons --stills poster    only the still for the page
//
// Writes public/videos/docs-<name>-<scheme>.mp4 and a still of each to
// public/screenshots/docs-<name>-<scheme>.png. Rerun one after changing how
// what it shows looks.

const args = process.argv.slice(2);
const at = args.indexOf('--stills');
const stills = at < 0 ? undefined : ['all', 'poster'].includes(args[at + 1]) ? args[at + 1] : args[at + 1].split(',').map(Number);
const picked = (all) => { const some = all.filter((one) => args.includes(one)); return some.length ? some : all; };
const unknown = args.filter((arg, index) => !(at >= 0 && index >= at) && !['light', 'dark', ...Object.keys(STORIES)].includes(arg));
if (unknown.length) throw new Error(`Not a video: ${unknown.join(', ')}. There are ${Object.keys(STORIES).join(', ')}.`);

try {
  for (const name of picked(Object.keys(STORIES))) {
    for (const scheme of picked(['light', 'dark'])) await make(name, scheme, await STORIES[name](scheme), stills);
  }
} finally {
  await close();
}
// /docs asks for the videos and stills by version.
if (!stills || stills === 'poster') execFileSync('node', ['scripts/image-urls.mjs'], { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' });
