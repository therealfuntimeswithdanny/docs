import { FONTS, fontStack } from '../../shared/fonts.ts';
import { loadFont } from '../sheets/webFonts.ts';
import { blobCid } from './blobRef.ts';
import { artColors, type BrandLink, type CoverArt, type FormLook, linkText, type Logo, lookFonts, MODES, paletteOf, type Surface } from './look.ts';

// Puts a form's look on a page. A look is set on the element behind the form
// (the whole page when answering; the preview, a template or the Questions tab
// inside the app), so the app's own bars and dialogs keep their colors.

export type ImageUrl = (blob: unknown) => Promise<string | undefined>;

// Loads the fonts a look uses. Text shows in a similar font until then.
export const loadLookFonts = (look: FormLook | undefined) =>
  Promise.all(lookFonts(look).filter((font) => !FONTS.includes(font)).map(loadFont)).then(() => {});

// The choices the stylesheet has rules for, as data-look-… on the element.
const CHOICES = ['pattern', 'textSize', 'align', 'corners', 'cards', 'buttons', 'width', 'strip'] as const;
const attribute = (choice: string) => `data-look-${choice.toLowerCase()}`;

// Sets a look on an element, replacing the one it had. Both the light and the
// dark colors are set, and the stylesheet uses the ones that apply. Pictures
// behind the form are only shown when `imageUrl` says where they are.
export function applyLook(element: HTMLElement, look: FormLook | undefined, imageUrl?: ImageUrl) {
  element.classList.toggle('has-look', Boolean(look));
  for (const name of [...element.style]) if (name.startsWith('--look-')) element.style.removeProperty(name);
  for (const choice of CHOICES) {
    if (look?.[choice]) element.setAttribute(attribute(choice), look[choice]); else element.removeAttribute(attribute(choice));
  }
  setBehind(element, look, imageUrl);
  if (!look) return;
  const set = (name: string, value: string) => element.style.setProperty(`--look-${name}`, value);
  for (const mode of MODES) {
    const { canvas, pattern, card, page } = paletteOf(look, mode);
    set(`${mode}-canvas`, canvas);
    set(`${mode}-pattern`, pattern);
    // Which logo to show, by what it's shown on rather than the person's theme.
    set(`${mode}-logo`, card.scheme === 'dark' ? 'none' : 'block');
    set(`${mode}-logo-dark`, card.scheme === 'dark' ? 'block' : 'none');
    for (const [where, surface] of [['card', card], ['page', page]] as const) {
      for (const [name, value] of Object.entries(surface satisfies Surface)) set(`${mode}-${where}-${name}`, value);
    }
  }
  setArtColors(element, look);
  if (look.headingFont) set('heading-font', fontStack(look.headingFont));
  if (look.bodyFont) set('body-font', fontStack(look.bodyFont));
  void loadLookFonts(look);
}

// An emoji as a picture.
export const emojiUrl = (emoji: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="52" font-size="82" text-anchor="middle" dominant-baseline="central">${emoji.replace(/[<&]/g, '')}</text></svg>`)}`;
export const logoUrl = async (logo: Logo | undefined, imageUrl: ImageUrl): Promise<string | undefined> =>
  (logo?.image ? imageUrl(logo.image).catch(() => undefined) : logo?.emoji ? emojiUrl(logo.emoji) : undefined);

// The background picture and the watermark, kept while they stay the same so
// they don't flicker as other things change.
const behind = new WeakMap<HTMLElement, { key: string; values: Record<string, string> }>();
function setBehind(element: HTMLElement, look: FormLook | undefined, imageUrl?: ImageUrl) {
  const backdrop = imageUrl ? look?.backdrop : undefined;
  const mark = imageUrl && look?.logo?.watermark ? look.logo : undefined;
  element.classList.toggle('has-backdrop', Boolean(backdrop));
  element.classList.toggle('has-watermark', Boolean(mark));
  element.toggleAttribute('data-look-tile', backdrop?.fit === 'tile');
  const key = JSON.stringify([backdrop && (blobCid(backdrop.image) ?? ''), mark && (blobCid(mark.image) ?? mark.emoji)]);
  const old = behind.get(element);
  if (old?.key === key) {
    for (const [name, value] of Object.entries(old.values)) element.style.setProperty(name, value);
    return;
  }
  const now = { key, values: {} as Record<string, string> };
  behind.set(element, now);
  const show = async (name: string, url: Promise<string | undefined>) => {
    const address = await url.catch(() => undefined);
    if (!address || behind.get(element) !== now) return;
    now.values[name] = `url(${JSON.stringify(address)})`;
    element.style.setProperty(name, now.values[name]);
  };
  if (backdrop) void show('--look-backdrop', imageUrl!(backdrop.image));
  if (mark) void show('--look-watermark', logoUrl(mark, imageUrl!));
}

export function setArtColors(element: HTMLElement, look: FormLook | undefined) {
  artColors(look).forEach((color, index) => element.style.setProperty(`--look-art-${index + 1}`, color));
}

// --- Banner and logo ---
const svg = (shapes: string) => `<svg viewBox="0 0 1200 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${shapes}</svg>`;
const [A, B, C] = [1, 2, 3].map((n) => `var(--look-art-${n})`);
const fill = (color: string, opacity = 1) => `style="fill:${color}"${opacity < 1 ? ` opacity="${opacity}"` : ''}`;
const ground = (color: string) => `<rect width="1200" height="300" ${fill(color)}/>`;

// The same scatter every time.
function scatter(count: number, draw: (next: () => number, index: number) => string): string {
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  return Array.from({ length: count }, (_, index) => draw(next, index)).join('');
}

const ARTS: Record<CoverArt, () => string> = {
  // Drawn in the stylesheet, since SVG gradients need ids.
  glow: () => '',
  waves: () => svg(`${ground(A)}
    <path d="M0 150C200 60 340 60 560 140S960 240 1200 120V300H0Z" ${fill(C, 0.45)}/>
    <path d="M0 210C180 140 380 130 600 200S1000 270 1200 180V300H0Z" ${fill(B, 0.7)}/>
    <path d="M0 260C240 200 420 220 640 256S1040 280 1200 236V300H0Z" ${fill(C, 0.85)}/>`),
  hills: () => svg(`${ground(C)}
    <circle cx="880" cy="120" r="62" ${fill('#ffffff', 0.85)}/>
    <path d="M0 210Q220 90 460 200T900 170T1200 190V300H0Z" ${fill(B, 0.55)}/>
    <path d="M0 250Q260 150 560 240T1200 220V300H0Z" ${fill(A, 0.75)}/>
    <path d="M0 290Q300 220 700 280T1200 262V300H0Z" ${fill(A)}/>`),
  bubbles: () => svg(ground(A) + scatter(26, (next, i) =>
    `<circle cx="${Math.round(next() * 1200)}" cy="${Math.round(next() * 300)}" r="${Math.round(14 + next() * 70)}" ${fill([B, C, '#ffffff'][i % 3], i % 3 === 2 ? 0.14 : 0.38)}/>`)),
  blocks: () => svg(ground(C) + scatter(36, (next, i) => {
    const x = (i % 12) * 100, y = Math.floor(i / 12) * 100;
    const color = fill([A, B, '#ffffff'][Math.floor(next() * 3)], 0.4 + next() * 0.6);
    const shape = Math.floor(next() * 4);
    if (shape === 0) return `<rect x="${x}" y="${y}" width="100" height="100" ${color}/>`;
    if (shape === 1) return `<path d="M${x} ${y}h100a100 100 0 0 1-100 100Z" ${color}/>`;
    if (shape === 2) return `<circle cx="${x + 50}" cy="${y + 50}" r="50" ${color}/>`;
    return `<path d="M${x} ${y + 100}h100v-100Z" ${color}/>`;
  })),
  confetti: () => svg(ground(C) + scatter(110, (next, i) => {
    const x = Math.round(next() * 1200), y = Math.round(next() * 300), color = fill([A, B, '#ffffff'][i % 3]);
    return i % 4 === 0 ? `<circle cx="${x}" cy="${y}" r="7" ${color}/>`
      : `<rect x="${x}" y="${y}" width="20" height="8" rx="2" transform="rotate(${Math.round(next() * 180)} ${x} ${y})" ${color}/>`;
  })),
};

export function artElement(art: CoverArt): HTMLElement {
  const box = document.createElement('span');
  box.className = `form-art form-art--${art}`;
  box.innerHTML = ARTS[art]();
  return box;
}

// An image that's shown once its address is known. If it can't be loaded,
// `holder` goes away.
function blobImage(blob: unknown, alt: string | undefined, imageUrl: ImageUrl, holder: HTMLElement) {
  const image = document.createElement('img');
  image.alt = alt ?? '';
  image.addEventListener('error', () => holder.remove());
  void imageUrl(blob).catch(() => undefined).then((url) => { if (url) image.src = url; else image.dispatchEvent(new Event('error')); });
  return image;
}

// The name of who the form is from, linked to their site. `links` is off where
// the form is itself inside a link (a template's card).
function anchor(url: string, content: string, className: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = className;
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer nofollow';
  link.textContent = content;
  return link;
}
const piece = (className: string, content = '') => {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = content;
  return element;
};

function logoElement(logo: Logo, imageUrl: ImageUrl): HTMLElement {
  const box = document.createElement('div');
  box.className = `form-logo${logo.image ? '' : ' form-logo--emoji'}${logo.size ? ` form-logo--${logo.size}` : ''}${logo.side ? ` form-logo--${logo.side}` : ''}`;
  if (!logo.image) {
    box.textContent = logo.emoji ?? '';
    box.setAttribute('aria-hidden', 'true');
    return box;
  }
  const image = blobImage(logo.image, logo.alt, imageUrl, box);
  box.append(image);
  if (logo.dark) {
    image.className = 'form-logo__light';
    const dark = piece('form-logo__dark');
    dark.append(blobImage(logo.dark, logo.alt, imageUrl, dark));
    // Without its dark version, the logo itself shows on dark cards too.
    dark.querySelector('img')!.addEventListener('error', () => { image.className = ''; });
    box.append(dark);
  }
  return box;
}

// Whether the form has a brand header, which then holds the logo.
const hasHeader = (look: FormLook | undefined) => Boolean(look?.brand?.name || look?.brand?.tagline);

const shown = new WeakMap<HTMLElement, string>();
type HeaderParts = { brand?: Element; cover?: Element };
const parts = new WeakMap<HTMLElement, HeaderParts>();

// Shows a look's brand header and banner above the card with the form's title,
// and its logo in the brand header or at the top of that card. Asked again, it
// only redraws what changed.
export function showHeader(head: HTMLElement, look: FormLook | undefined, imageUrl: ImageUrl, links = true) {
  const { cover, logo } = look ?? {};
  const inHeader = hasHeader(look) && logo?.place !== 'title';
  const brand = hasHeader(look) ? { name: look!.brand!.name, tagline: look!.brand!.tagline, url: look!.brand!.url } : undefined;
  const old = parts.get(head) ?? {};
  const { alt: coverAlt, ...coverRest } = cover ?? {};
  const { alt: logoAlt, watermark: _watermark, ...logoRest } = logo ?? {};
  const key = JSON.stringify([coverRest, logoRest, brand]);
  if (shown.get(head) === key) {
    // Only the words for people who can't see them may have changed.
    const coverImage = old.cover?.querySelector('img');
    if (coverImage) coverImage.alt = coverAlt ?? '';
    for (const holder of [head, old.brand]) holder?.querySelectorAll<HTMLImageElement>('.form-logo img').forEach((image) => { image.alt = logoAlt ?? ''; });
    return;
  }
  shown.set(head, key);
  old.brand?.remove();
  old.cover?.remove();
  head.querySelector(':scope > .form-logo')?.remove();
  const next: HeaderParts = {};
  const mark = logo ? logoElement(logo, imageUrl) : undefined;
  if (brand) {
    const box = document.createElement('div');
    box.className = `form-card form-brand${inHeader && logo?.side ? ` form-brand--${logo.side}` : ''}`;
    if (mark && inHeader) box.append(mark);
    const words = piece('form-brand__text');
    if (brand.name) words.append(brand.url && links ? anchor(brand.url, brand.name, 'form-brand__name') : piece('form-brand__name', brand.name));
    if (brand.tagline) words.append(piece('form-brand__tagline', brand.tagline));
    box.append(words);
    head.before(box);
    next.brand = box;
  }
  if (cover) {
    const box = document.createElement('div');
    box.className = `form-cover${cover.height ? ` form-cover--${cover.height}` : ''}${cover.focus ? ` form-cover--${cover.focus}` : ''}`;
    if (cover.image) box.append(blobImage(cover.image, coverAlt, imageUrl, box)); else if (cover.art) box.append(artElement(cover.art));
    head.before(box);
    next.cover = box;
  }
  if (mark && !inHeader) head.prepend(mark);
  parts.set(head, next);
}

const ICONS: Array<[RegExp, string]> = [
  [/(^|\.)bsky\.(app|social)$/, 'fa-brands fa-bluesky'], [/(^|\.)instagram\.com$/, 'fa-brands fa-instagram'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'fa-brands fa-youtube'],
  [/(^|\.)(x|twitter)\.com$/, 'fa-brands fa-x-twitter'], [/(^|\.)facebook\.com$/, 'fa-brands fa-facebook'], [/(^|\.)linkedin\.com$/, 'fa-brands fa-linkedin'],
  [/(^|\.)github\.com$/, 'fa-brands fa-github'], [/(^|\.)tiktok\.com$/, 'fa-brands fa-tiktok'], [/(^|\.)threads\.(net|com)$/, 'fa-brands fa-threads'],
  [/(^|\.)discord\.(gg|com)$/, 'fa-brands fa-discord'], [/(^|\.)twitch\.tv$/, 'fa-brands fa-twitch'],
];
const linkIcon = ({ url }: BrandLink) => {
  const { protocol, hostname } = new URL(url);
  return protocol === 'mailto:' ? 'fa-solid fa-envelope' : ICONS.find(([host]) => host.test(hostname))?.[1] ?? 'fa-solid fa-link';
};

// Shows a look's own footer (its text and links) in `box`, or empties it. The
// "Built using AT Forms" line is the page's own and isn't part of a look.
export function showFooter(box: HTMLElement, look: FormLook | undefined) {
  const { footer, links = [] } = look?.brand ?? {};
  box.className = 'form-brand-foot';
  box.hidden = !footer && !links.length;
  box.replaceChildren();
  if (footer) {
    const words = document.createElement('p');
    words.textContent = footer;
    box.append(words);
  }
  if (links.length) {
    const list = document.createElement('ul');
    for (const link of links) {
      const item = document.createElement('li');
      const a = anchor(link.url, ` ${linkText(link)}`, '');
      const icon = document.createElement('i');
      icon.className = linkIcon(link);
      icon.setAttribute('aria-hidden', 'true');
      a.prepend(icon);
      item.append(a);
      list.append(item);
    }
    box.append(list);
  }
}

// The logo as the browser tab's icon.
export async function showTabIcon(look: FormLook | undefined, imageUrl: ImageUrl) {
  const url = await logoUrl(look?.logo, imageUrl);
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!url || !icon) return;
  icon.removeAttribute('type');
  icon.href = url;
}

// Paper falling over the page for a moment, after sending a form whose owner
// asked for it. Not for people who prefer less motion.
export function celebrate(look: FormLook | undefined) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'form-confetti';
  layer.setAttribute('aria-hidden', 'true');
  const colors = artColors(look);
  const falls = Array.from({ length: 90 }, (_, index) => {
    const piece = document.createElement('i');
    piece.style.background = colors[index % colors.length];
    piece.style.left = `${Math.random() * 100}%`;
    layer.append(piece);
    const drift = (Math.random() - 0.5) * 30, turns = 360 + Math.random() * 720;
    return piece.animate([
      { transform: 'translate(0, -5vh) rotate(0deg)', opacity: 1 },
      { transform: `translate(${drift * 0.8}vw, 80vh) rotate(${turns * 0.8}deg)`, opacity: 1, offset: 0.8 },
      { transform: `translate(${drift}vw, 105vh) rotate(${turns}deg)`, opacity: 0 },
    ], { duration: 1800 + Math.random() * 1600, delay: Math.random() * 500, easing: 'cubic-bezier(.2,.5,.6,1)', fill: 'both' }).finished;
  });
  document.body.append(layer);
  void Promise.allSettled(falls).then(() => layer.remove());
}
