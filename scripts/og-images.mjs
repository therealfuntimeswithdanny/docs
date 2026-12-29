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
// screenshot from public/screenshots/. It needs the network for Lora and the
// Font Awesome icons, the same two the site itself loads.

const root = fileURLToPath(new URL('../', import.meta.url));
const shot = async (name) => `data:image/png;base64,${(await readFile(join(root, 'public/screenshots', `${name}-light.png`))).toString('base64')}`;

const cards = [
  { file: 'home', title: 'The productivity suite for the open web', line: 'Docs, sheets, slides and forms. Free, with no ads.', url: 'docs.coffeencode.cc', shots: ['editor', 'sheets-editor', 'forms-editor'] },
  { file: 'docs', title: 'AT Docs', line: 'The advanced word processor with all the tools.', url: 'docs.coffeencode.cc/docs', shots: ['editor'] },
  { file: 'sheets', title: 'AT Sheets', stage: 'Alpha', line: 'Build data sets and design beautiful graphs.', url: 'docs.coffeencode.cc/sheets', shots: ['sheets-editor'] },
  { file: 'forms', title: 'AT Forms', stage: 'Beta', line: 'Design forms with advanced logic and functionality.', url: 'docs.coffeencode.cc/forms', shots: ['forms-editor'] },
  { file: 'decks', title: 'AT Deck', stage: 'Alpha', line: 'Build presentations with advanced transitions.', url: 'docs.coffeencode.cc/decks', shots: ['decks-editor'] },
];

const html = async (card) => {
  const images = await Promise.all(card.shots.map(shot));
  const stack = images.length > 1;
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@600;700&family=Source+Sans+3:wght@400;600;700&display=swap">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css">
<style>
  * { box-sizing: border-box; }
  html, body { height: 630px; margin: 0; width: 1200px; }
  body { background: #f3ece0; color: #2b1d12; font-family: 'Source Sans 3', sans-serif; overflow: hidden; position: relative; }
  body::before { background: radial-gradient(900px 600px at 82% 30%, #fffdf8, rgba(255, 253, 248, 0) 70%); content: ''; inset: 0; position: absolute; }
  .copy { display: flex; flex-direction: column; height: 100%; justify-content: space-between; left: 72px; padding: 64px 0 56px; position: absolute; top: 0; width: ${stack ? 430 : 510}px; }
  .brand { align-items: center; color: #6f6335; display: flex; font: 700 30px Lora, serif; gap: 12px; }
  .brand i { font-size: 26px; }
  h1 { font: 700 ${card.file === 'home' ? 62 : 84}px/1.04 Lora, serif; letter-spacing: -.02em; margin: 0 0 22px; }
  .beta { background: #fffdf8; border: 2px solid #8a7d4d; border-radius: 999px; color: #6f6335; display: inline-block; font: 700 17px/1 'Source Sans 3', sans-serif; letter-spacing: .08em; margin-left: 12px; padding: 6px 12px; position: relative; top: -22px; vertical-align: middle; }
  .line { color: #6d675a; font-size: 30px; line-height: 1.35; margin: 0; }
  .url { color: #6f6335; font-size: 24px; font-weight: 700; }
  .frame { background: #fffdf8; border: 2px solid rgba(111, 99, 53, .35); border-radius: 18px; box-shadow: 0 30px 70px rgba(43, 29, 18, .28); overflow: hidden; position: absolute; }
  .frame img { display: block; height: 100%; object-fit: cover; object-position: top left; width: 100%; }
  ${stack ? `
  .frame { height: 390px; width: 600px; }
  .f0 { left: 560px; top: 28px; transform: rotate(-3deg); }
  .f1 { left: 600px; top: 200px; transform: rotate(1.5deg); }
  .f2 { left: 570px; top: 340px; transform: rotate(-1deg); }` : `
  .frame { height: 470px; left: 600px; top: 80px; transform: rotate(-1.5deg); width: 760px; }`}
</style></head><body>
  <div class="copy">
    <div class="brand"><i class="fa-solid fa-hard-drive"></i> AT Drive</div>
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
