import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { browser, close } from '../test/browser/harness.mjs';
import { make, pace } from './videos/film.mjs';

// Makes the videos on /docs, /forms, /sheets and /decks, one for each feature, in
// light and dark, from the real app, and the one about all of them on the
// homepage. videos/docs.mjs, forms.mjs, sheets.mjs, decks.mjs and suite.mjs say
// what happens in each one, videos/film.mjs how they look, and videos/coast.mjs
// draws the trip and the people they're all about.
//
//   npm run docs-videos                          all of the ones on /docs
//   npm run forms-videos -- logic sending dark   some of the ones on /forms
//   npm run sheets-videos -- formulas            one of the ones on /sheets
//   npm run decks-videos -- live light           one of the ones on /decks
//   npm run suite-video                          the one on the homepage
//   npm run docs-videos -- icons light --stills 2,8    only those seconds, as
//       PNGs in test/browser/.out/videos (or --stills all, every 0.75 s)
//   npm run docs-videos -- icons --stills poster    only the still for the page
//
// Writes public/videos/<docs, forms, sheets, decks or suite>-<name>-<scheme>.mp4 and a still of each
// to public/screenshots. Rerun one after changing how what it shows looks. Add
// --later when running two at once, then run `npm run video-urls` after both.

const [set, ...given] = process.argv.slice(2);
const { STORIES } = await import(`./videos/${set}.mjs`);
const later = given.includes('--later');
const args = given.filter((arg) => arg !== '--later');
const at = args.indexOf('--stills');
const stills = at < 0 ? undefined : ['all', 'poster'].includes(args[at + 1]) ? args[at + 1] : args[at + 1].split(',').map(Number);
pace.rough = Boolean(stills) && stills !== 'poster';
const picked = (all) => { const some = all.filter((one) => args.includes(one)); return some.length ? some : all; };
const unknown = args.filter((arg, index) => !(at >= 0 && index >= at) && !['light', 'dark', ...Object.keys(STORIES)].includes(arg));
if (unknown.length) throw new Error(`Not a video: ${unknown.join(', ')}. There are ${Object.keys(STORIES).join(', ')}.`);

try {
  for (const name of picked(Object.keys(STORIES))) {
    for (const scheme of picked(['light', 'dark'])) await make(set, name, scheme, await STORIES[name](scheme), stills);
  }
} finally {
  await close();
}
// The pages ask for the videos by version.
if (!later && (!stills || stills === 'poster')) execFileSync('node', ['scripts/video-urls.mjs'], { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' });
