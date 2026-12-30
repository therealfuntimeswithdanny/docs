import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright';

// Makes the link-preview images for the site pages: 1200x630 cards for the
// homepage and for /docs, /sheets, /forms and /decks, written to public/social/<page>.png.
// (Not /og/, which the Worker uses for the previews of shared documents.)
//
//   npm run og-images
//
// Each card is the page's name and one line about it beside the light-theme
// screenshot from public/screenshots/, in the page's colors from public/site.css
// with its icon from public/favicons/. It needs the network for the site's fonts.

const root = fileURLToPath(new URL('../', import.meta.url));
const shot = async (name) => `data:image/png;base64,${(await readFile(join(root, 'public/screenshots', `${name}-light.png`))).toString('base64')}`;

const icon = async (name) => `data:image/svg+xml;base64,${(await readFile(join(root, 'public/favicons', `${name}.svg`))).toString('base64')}`;

// The light accents in public/site.css. The homepage's yellow is too pale for
// text, so its text takes the darker shade the site uses, and it has no glow
// behind the screenshots, where yellow would look cream.
const colors = {
  home: { text: '#a35a00' },
  docs: { text: '#1a73e8', glow: '#1a73e8' },
  sheets: { text: '#188038', glow: '#188038' },
  forms: { text: '#7248b9', glow: '#7248b9' },
  decks: { text: '#b4306f', glow: '#b4306f' },
};

const cards = [
  { file: 'home', title: 'The productivity suite for the open web', line: 'Docs, sheets, slides and forms. Free, with no ads.', url: 'docs.coffeencode.cc', shots: ['editor', 'sheets-editor', 'forms-editor'] },
  { file: 'docs', title: 'AT Docs', line: 'The advanced word processor with all the tools.', url: 'docs.coffeencode.cc/docs', shots: ['editor'] },
  { file: 'sheets', title: 'AT Sheets', stage: 'Beta', line: 'Build data sets and design beautiful graphs.', url: 'docs.coffeencode.cc/sheets', shots: ['sheets-editor'] },
  { file: 'forms', title: 'AT Forms', stage: 'Beta', line: 'Design forms with advanced logic and functionality.', url: 'docs.coffeencode.cc/forms', shots: ['forms-editor'] },
  { file: 'decks', title: 'AT Deck', stage: 'Alpha', line: 'Build presentations with advanced transitions.', url: 'docs.coffeencode.cc/decks', shots: ['decks-editor'] },
];

const html = async (card) => {
  const images = await Promise.all(card.shots.map(shot));
  const stack = images.length > 1;
  const { text, glow } = colors[card.file];
  const mark = await icon(card.file === 'home' ? 'drive' : card.file);
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Merriweather+Sans:wght@700&display=swap">
<style>
  * { box-sizing: border-box; }
  html, body { height: 630px; margin: 0; width: 1200px; }
  body { background: #ffffff; color: #1f1f1f; font-family: Lato, sans-serif; overflow: hidden; position: relative; }
  ${glow ? `body::before { background: radial-gradient(800px 640px at 88% 50%, ${glow}38, ${glow}00 75%); content: ''; inset: 0; position: absolute; }` : ''}
  .copy { display: flex; flex-direction: column; height: 100%; justify-content: space-between; left: 72px; padding: 64px 0 56px; position: absolute; top: 0; width: ${stack ? 430 : 510}px; }
  .brand { align-items: center; display: flex; font: 700 30px Lato, sans-serif; gap: 12px; }
  .brand img { display: block; height: 40px; width: 40px; }
  h1 { font: 700 ${card.file === 'home' ? 54 : 76}px/1.12 'Merriweather Sans', sans-serif; letter-spacing: -.02em; margin: 0 0 22px; }
  .beta { background: #fff3bf; border: 2px solid #f9ab00; border-radius: 999px; color: #6b4600; display: inline-block; font: 700 17px/1 Lato, sans-serif; letter-spacing: .08em; margin-left: 12px; padding: 6px 12px; position: relative; top: -22px; vertical-align: middle; }
  .line { color: #444746; font-size: 30px; line-height: 1.35; margin: 0; }
  .url { color: ${text}; font-size: 24px; font-weight: 700; }
  .frame { background: #ffffff; border: 2px solid #e1e3e1; border-radius: 18px; box-shadow: 0 30px 70px rgba(31, 31, 31, .2); overflow: hidden; position: absolute; }
  .frame img { display: block; height: 100%; object-fit: cover; object-position: top left; width: 100%; }
  ${stack ? `
  .frame { height: 390px; width: 600px; }
  .f0 { left: 560px; top: 28px; transform: rotate(-3deg); }
  .f1 { left: 600px; top: 200px; transform: rotate(1.5deg); }
  .f2 { left: 570px; top: 340px; transform: rotate(-1deg); }` : `
  .frame { height: 470px; left: 600px; top: 80px; transform: rotate(-1.5deg); width: 760px; }`}
</style></head><body>
  <div class="copy">
    <div class="brand"><img src="${mark}" alt=""> AT Drive</div>
    <div>
      <h1>${card.title}${card.stage ? `<span class="beta">${card.stage.toUpperCase()}</span>` : ''}</h1>
      <p class="line">${card.line}</p>
    </div>
    <div class="url">${card.url}</div>
  </div>
  ${images.map((src, i) => `<div class="frame f${i}"><img src="${src}" alt=""></div>`).join('\n  ')}
</body></html>`;
};

await mkdir(join(root, 'public/social'), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const card of cards) {
  await page.setContent(await html(card), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const path = join(root, 'public/social', `${card.file}.png`);
  await page.screenshot({ path, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  console.log('wrote', path);
}
await browser.close();
