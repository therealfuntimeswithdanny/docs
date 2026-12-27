// Everything in the videos that isn't AT Docs itself, drawn here: the pictures
// from the trip, the people, and the posts and video they embed. Nobody's
// real pictures, names or posts are used, and handles end in .example, which
// nobody can register.

const svg = (width, height, inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${inside}</svg>`;
const fade = (id, ...stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('')}</linearGradient>`;

export const PICTURES = {
  // The southern cove on Sunday evening.
  cove: svg(1200, 675, `
    <defs>${fade('sky', [0, '#3f6fb5'], [0.45, '#f2a785'], [1, '#ffd9a0'])}${fade('sea', [0, '#e9a27e'], [0.25, '#4f7fae'], [1, '#1d4a78'])}${fade('sand', [0, '#e8c48f'], [1, '#c79a66'])}</defs>
    <rect width="1200" height="360" fill="url(#sky)"/>
    <circle cx="742" cy="296" r="58" fill="#fff1c9"/><circle cx="742" cy="296" r="96" fill="#fff1c9" opacity=".22"/>
    <g fill="#fff" opacity=".35"><rect x="150" y="120" width="260" height="14" rx="7"/><rect x="230" y="146" width="330" height="12" rx="6"/><rect x="880" y="92" width="230" height="12" rx="6"/><rect x="820" y="116" width="180" height="10" rx="5"/></g>
    <rect y="340" width="1200" height="335" fill="url(#sea)"/>
    <g fill="#ffe7b8" opacity=".75"><rect x="672" y="352" width="140" height="6" rx="3"/><rect x="690" y="372" width="104" height="6" rx="3"/><rect x="655" y="394" width="172" height="7" rx="3"/><rect x="702" y="418" width="84" height="7" rx="3"/><rect x="678" y="444" width="126" height="8" rx="4"/></g>
    <path d="M1200 170C1110 176 1064 214 1016 226c-52 12-66 58-118 74-26 8-34 30-44 44h346Z" fill="#6f5a72"/>
    <path d="M1200 236c-70 4-104 44-150 58-34 10-44 34-56 52h206Z" fill="#4d4460"/>
    <path d="M0 96c104 6 176 40 236 62 74 26 82 82 150 104 44 14 58 50 72 86L486 520 0 520Z" fill="#54506e"/>
    <path d="M0 176c86 8 130 38 176 66 58 34 62 84 112 108 30 14 40 44 48 70L340 520 0 520Z" fill="#37385a"/>
    <path d="M0 116c70 2 120 18 172 40l-30 10C96 150 50 140 0 140Z" fill="#7f9a62"/>
    <path d="M0 470c180-34 320-26 470 6 190 40 400 58 730 20v179H0Z" fill="#a9d0dc" opacity=".5"/>
    <path d="M0 492c190-30 330-18 480 14 190 40 400 52 720 14v155H0Z" fill="#fdf6ea"/>
    <path d="M0 512c190-28 330-14 480 18 190 40 400 50 720 12v133H0Z" fill="url(#sand)"/>
    <g fill="#37385a"><ellipse cx="300" cy="560" rx="58" ry="22"/><ellipse cx="352" cy="574" rx="34" ry="15"/><ellipse cx="960" cy="592" rx="70" ry="24"/><ellipse cx="1026" cy="606" rx="36" ry="14"/></g>
    <g stroke="#37385a" stroke-width="5" fill="none" stroke-linecap="round"><path d="M520 150q14-16 28 0q14-16 28 0"/><path d="M604 190q10-12 20 0q10-12 20 0"/><path d="M468 204q9-10 18 0q9-10 18 0"/></g>`),
  // Saturday, before the fog lifted.
  fog: svg(1200, 675, `
    <defs>${fade('air', [0, '#aebfcc'], [1, '#dfe7ea'])}${fade('water', [0, '#b9c9d2'], [1, '#6f8b9c'])}</defs>
    <rect width="1200" height="675" fill="url(#air)"/>
    <circle cx="850" cy="170" r="54" fill="#fff" opacity=".6"/>
    <path d="M1200 150c-120 10-170 60-250 84-90 26-130 70-190 106h440Z" fill="#9fb2bf"/>
    <path d="M0 210c110 4 190 44 260 70 70 24 130 40 190 66H0Z" fill="#8ea4b3"/>
    <rect y="336" width="1200" height="339" fill="url(#water)"/>
    <g fill="#fff"><rect x="-40" y="262" width="720" height="46" rx="23" opacity=".5"/><rect x="420" y="306" width="860" height="52" rx="26" opacity=".55"/><rect x="-60" y="352" width="560" height="34" rx="17" opacity=".4"/></g>
    <g fill="#51697a"><path d="M250 520c60-46 170-60 260-44 74 12 150 14 210 44 30 16 20 40-20 44H280c-50-2-66-24-30-44Z"/><path d="M760 588c40-26 120-34 190-22 60 10 96 14 110 30H740Z"/></g>
    <g fill="#2f4352"><path d="M330 486c-6-34 14-58 40-58 22 0 32 18 30 34 40 2 98 12 128 34l-20 10H350Z"/><path d="M560 490c-2-24 14-40 32-40 16 0 24 12 22 24 26 2 62 10 82 24l-16 8H572Z"/></g>
    <g fill="#dfe7ea"><circle cx="362" cy="446" r="4"/><circle cx="586" cy="464" r="3.4"/></g>
    <g stroke="#fff" stroke-width="5" opacity=".55" stroke-linecap="round"><path d="M80 560h110M930 480h130M540 622h170M150 622h70"/></g>`),
};

export const face = (ground, skin, hair, top, style) => svg(96, 96, `<rect width="96" height="96" fill="${ground}"/>
  <path d="M12 100c2-24 16-34 36-34s34 10 36 34Z" fill="${top}"/><rect x="40" y="54" width="16" height="18" rx="8" fill="${skin}"/>
  ${style === 'long' ? `<path d="M24 44c0-20 10-30 24-30s24 10 24 30c0 14 2 24 4 30H20c2-6 4-16 4-30Z" fill="${hair}"/>` : ''}
  <ellipse cx="48" cy="42" rx="17" ry="20" fill="${skin}"/>
  <path d="${style === 'long' ? 'M30 40c0-16 8-22 18-22s18 6 18 22c-8-2-16-6-22-12-2 6-8 10-14 12Z' : 'M30 38c-2-16 8-24 19-24s20 8 17 24c-2-6-4-8-6-10-8 2-18 2-25-1-2 3-4 6-5 11Z'}" fill="${hair}"/>
  <circle cx="41" cy="43" r="2" fill="#2b2320"/><circle cx="55" cy="43" r="2" fill="#2b2320"/><path d="M42 51q6 5 12 0" stroke="#2b2320" stroke-width="2" fill="none" stroke-linecap="round"/>`);
const dataUrl = (picture) => `data:image/svg+xml,${encodeURIComponent(picture)}`;

export const MAYA = { handle: 'maya.example', displayName: 'Maya Reyes', avatar: dataUrl(face('#ffd8a8', '#c98d62', '#3a2620', '#1a73e8', 'long')) };
export const SAM = { handle: 'sam.example', displayName: 'Sam Okafor', avatar: dataUrl(face('#b9e3d0', '#8a5a3c', '#1f1a18', '#e8710a', 'short')) };
export const INES = { handle: 'ines.example', displayName: 'Ines Duarte', avatar: dataUrl(face('#f7c6c7', '#d9a07a', '#2b1d18', '#7b2cbf', 'long')) };
export const WARDEN = { handle: 'northsteps.example', displayName: 'Coast Watch', avatar: dataUrl(svg(96, 96, '<rect width="96" height="96" fill="#1d4a78"/><path d="M42 30h12l6 46H36Z" fill="#fff"/><path d="M39 50h18l1.4 10H37.6Z" fill="#e8504a"/><rect x="38" y="20" width="20" height="12" rx="3" fill="#ffd66b"/><path d="M60 24l26-8v16l-26-4ZM36 24L10 16v16l26-4Z" fill="#ffd66b" opacity=".5"/>')) };

export { dataUrl };

const page = (dark, body, script = '') => `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { background: transparent; color: ${dark ? '#f1f3f5' : '#0b0f14'}; font: 15px/1.4 -apple-system, system-ui, sans-serif; overflow: hidden; }
  .post { background: ${dark ? '#161e27' : '#fff'}; border: 1px solid ${dark ? '#2e4052' : '#d4dbe2'}; border-radius: 12px; padding: 14px 16px; }
  .who { align-items: center; display: flex; gap: 10px; } .who img { border-radius: 50%; height: 42px; width: 42px; }
  .who small, .foot { color: ${dark ? '#aebbc9' : '#42576c'}; } .who small { display: block; font-size: 13.5px; }
  .who svg { margin-left: auto; } p { font-size: 17px; margin: 12px 0; }
  .shot { border-radius: 10px; display: block; height: 190px; object-fit: cover; width: 100%; }
  .foot { border-top: 1px solid ${dark ? '#2e4052' : '#d4dbe2'}; display: flex; font-size: 13.5px; gap: 18px; margin-top: 12px; padding-top: 10px; }
</style>${body}${script}`;
const BUTTERFLY = '<svg width="24" height="22" viewBox="0 0 568 501" fill="#1185fe"><path d="M123.1 33.7C188.200 82.500 258.200 181.600 284 234.700c25.800-53.200 95.800-152.200 160.900-201C491.900-1.600 568-28.900 568 57.900c0 17.300-9.900 145.700-15.800 166.500-20.300 72.500-94.200 90.900-159.900 79.700 114.900 19.600 144.100 84.300 81 149.100-119.900 123-172.300-30.900-185.700-70.300-2.500-7.200-3.600-10.600-3.700-7.700 0-2.900-1.200.5-3.600 7.700-13.400 39.400-65.800 193.300-185.700 70.300-63.100-64.800-33.900-129.500 81-149.100-65.700 11.200-139.600-7.300-159.900-79.700C9.900 203.600 0 75.200 0 57.900 0-28.900 76.100-1.600 123.100 33.700Z"/></svg>';
const MASTODON = '<svg width="24" height="26" viewBox="0 0 448 512" fill="#6364ff"><path d="M433 179.100c0-97.200-63.700-125.700-63.700-125.700-62.500-28.700-228.600-28.400-290.500 0 0 0-63.700 28.500-63.700 125.700 0 115.700-6.600 259.400 105.600 289.100 40.500 10.700 75.300 13 103.300 11.400 50.800-2.800 79.300-18.100 79.300-18.100l-1.700-36.900s-36.300 11.400-77.100 10.100c-40.400-1.400-83-4.400-89.600-54a102.500 102.500 0 0 1-.9-13.900c85.600 20.900 158.700 9.100 178.700 6.700 56.100-6.700 105-41.300 111.200-72.900 9.800-49.800 9-121.500 9-121.500zm-75.100 125.200h-46.600V190.100c0-49.700-64-51.600-64 6.900v62.500H201V197c0-58.500-64-56.600-64-6.900v114.200H90.200c0-122.100-5.200-147.900 18.400-175 25.900-28.900 79.800-30.800 103.800 6.100l11.600 19.500 11.600-19.500c24.100-37.100 78.100-34.800 103.800-6.100 23.700 27.300 18.400 53 18.400 175z"/></svg>';
const post = (dark, author, text, picture, logo, foot) => `<div class="post"><div class="who"><img src="${author.avatar}" alt=""><div><strong>${author.displayName}</strong><small>@${author.handle}</small></div>${logo}</div><p>${text}</p>${picture ? `<img class="shot" src="${dataUrl(PICTURES[picture])}" alt="">` : ''}<div class="foot">${foot.map((part) => `<span>${part}</span>`).join('')}</div></div>`;
// Embeds tell the page how tall they are, as the real ones do.
const saysHeight = (message) => `<script>const say = () => parent.postMessage(${message}, '*'); addEventListener('load', say); addEventListener('message', say);</script>`;

export const blueskyPost = (dark) => page(dark, post(dark, WARDEN, 'Fog’s lifting off the point, and the seals are back. Low tide is 07:31, so bring boots.', 'fog', BUTTERFLY, ['7:04 AM · Saturday', '<b>48</b> reposts', '<b>312</b> likes']), saysHeight('{ height: document.querySelector(".post").offsetHeight + 2 }'));
export const mastodonPost = (dark) => page(dark, post(dark, SAM, 'Best cove of the whole coast, and we nearly drove straight past it.', 'cove', MASTODON, ['Sunday, 8:52 PM', '<b>16</b> boosts', '<b>94</b> favorites']), saysHeight('{ type: "setHeight", id: 1, height: document.querySelector(".post").offsetHeight + 2 }'));

// A video player, part way through a walk along the headland.
export const videoPlayer = () => `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; } html, body { height: 100%; } body { background: #000; color: #fff; font: 500 15px/1.3 Roboto, -apple-system, sans-serif; overflow: hidden; position: relative; }
  .view { inset: 0; overflow: hidden; position: absolute; } .view img { height: 112%; left: -6%; object-fit: cover; position: absolute; top: -6%; width: 112%; animation: drift 14s linear both; }
  @keyframes drift { to { transform: translate(5%, 1.5%); } }
  .top { background: linear-gradient(rgba(0, 0, 0, .6), transparent); left: 0; padding: 14px 16px 34px; position: absolute; right: 0; top: 0; font-size: 18px; display: flex; align-items: center; gap: 12px; } .top img { border-radius: 50%; width: 34px; height: 34px; }
  .bar { background: linear-gradient(transparent, rgba(0, 0, 0, .65)); bottom: 0; left: 0; padding: 30px 14px 12px; position: absolute; right: 0; }
  .line { background: rgba(255, 255, 255, .35); height: 4px; margin-bottom: 10px; } .line i { background: #f03; display: block; height: 100%; width: 0; animation: play 14s linear both; } @keyframes play { from { width: 21%; } to { width: 34%; } }
  .keys { align-items: center; display: flex; gap: 14px; } .pause { border: solid #fff; border-width: 0 5px; height: 16px; width: 15px; }
</style><div class="view"><img src="${dataUrl(PICTURES.cove)}" alt=""></div><div class="top"><img src="${SAM.avatar}" alt="">Headland to the southern cove, low tide</div><div class="bar"><div class="line"><i></i></div><div class="keys"><span class="pause"></span>1:12 / 5:40</div></div>`;

// An SVG as the PNG a phone or a camera would have made.
export async function png(browser, picture, scale = 1.5) {
  const [, width, height] = picture.match(/width="(\d+)" height="(\d+)"/).map(Number);
  const sheet = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await sheet.setContent(`<style>* { margin: 0; } svg { display: block; }</style>${picture}`);
  const bytes = await sheet.screenshot({ type: 'png' });
  await sheet.close();
  return bytes;
}
