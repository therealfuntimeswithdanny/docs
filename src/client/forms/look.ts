import { cleanFont } from '../../shared/fonts.ts';

// How a form looks: its colors, background, banner, logo, fonts and shapes, and
// its branding (a name, links and footer).
// It's stored in the form's settings (settings.look), so it goes wherever they
// do: the questions people see, copies and templates. Pure functions only, no
// DOM (the Worker reads templates through the same model); lookView.ts puts a
// look on a page.
//
// A look can come from someone else's form, so everything is read through
// lookFrom: colors must be #rrggbb, fonts plain names, and the rest one of the
// choices below. Only what differs from the usual look is stored.

export type Rgb = [number, number, number];

export const MODES = ['light', 'dark'] as const;
export const PATTERNS = ['dots', 'grid', 'lines', 'diagonal', 'checks'] as const;
export const COVER_ARTS = ['glow', 'waves', 'hills', 'bubbles', 'blocks', 'confetti'] as const;
export const COVER_HEIGHTS = ['short', 'tall'] as const;
export const COVER_FOCUS = ['top', 'bottom'] as const;
export const TEXT_SIZES = ['small', 'large'] as const;
export const CORNERS = ['square', 'round'] as const;
export const CARDS = ['shadow', 'plain'] as const;
export const BUTTONS = ['rounded', 'square'] as const;
export const WIDTHS = ['narrow', 'wide'] as const;

export const LOGO_SIZES = ['small', 'large'] as const;
export const LOGO_SIDES = ['left', 'center', 'right'] as const;

export type LookMode = (typeof MODES)[number];
export type Pattern = (typeof PATTERNS)[number];
export type CoverArt = (typeof COVER_ARTS)[number];

// A banner is a drawing (in the form's colors) or a picture (a blob ref in the
// owner's repo). focus is the part of a picture to keep when it's cropped.
export type Cover = {
  art?: CoverArt;
  image?: unknown;
  alt?: string;
  height?: (typeof COVER_HEIGHTS)[number];
  focus?: (typeof COVER_FOCUS)[number];
};
// A picture, or an emoji. It's shown in the brand header when there is one,
// unless its place is with the title.
export type Logo = {
  image?: unknown;
  alt?: string;
  // Used instead of `image` on dark cards.
  dark?: unknown;
  emoji?: string;
  size?: (typeof LOGO_SIZES)[number];
  side?: (typeof LOGO_SIDES)[number];
  place?: 'title';
  // Also shown large and faint behind the form.
  watermark?: true;
};
// A picture behind the whole form, filling the page or repeated.
export type Backdrop = { image: unknown; fit?: 'tile' };
export type BrandLink = { label?: string; url: string };
// Who the form is from: a header above it, and a footer under it.
export type Brand = { name?: string; tagline?: string; url?: string; footer?: string; links?: BrandLink[] };

export type FormLook = {
  accent?: string;
  background?: string;
  pattern?: Pattern;
  // Without one, the form follows each person's own light or dark setting.
  mode?: LookMode;
  headingFont?: string;
  bodyFont?: string;
  textSize?: (typeof TEXT_SIZES)[number];
  align?: 'center';
  corners?: (typeof CORNERS)[number];
  cards?: (typeof CARDS)[number];
  buttons?: (typeof BUTTONS)[number];
  width?: (typeof WIDTHS)[number];
  // No colored strip along the top of the title and sections.
  strip?: 'none';
  cover?: Cover;
  logo?: Logo;
  backdrop?: Backdrop;
  brand?: Brand;
};

// Every picture a look can have, as [part, field].
export const PICTURES = [['cover', 'image'], ['logo', 'image'], ['logo', 'dark'], ['backdrop', 'image']] as const;
export const pictureIn = (look: FormLook | undefined, [part, field]: (typeof PICTURES)[number]): unknown =>
  (look?.[part] as Record<string, unknown> | undefined)?.[field];

export const BRAND_MAX = { name: 100, tagline: 200, footer: 1000, label: 60, links: 6 };

export const DEFAULT_ACCENT = '#7248b9';
const DEFAULT_DARK_ACCENT = '#c58af9';
const ALT_MAX = 2000;

// --- Reading a stored look defensively ---
export const cleanColor = (value: unknown): string | undefined =>
  (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined);

// The first emoji in some text, or undefined when there is none.
export function cleanEmoji(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value.slice(0, 200))) {
    if (segment.length <= 40 && /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|\u20e3/u.test(segment)) return segment;
  }
  return undefined;
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const oneOf = <T extends string>(choices: readonly T[], value: unknown) => (choices.includes(value as T) ? value as T : undefined);
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.slice(0, ALT_MAX) : undefined);
// An object without its undefined fields, or undefined if that leaves nothing.
function tidy<T extends object>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return entries.length ? Object.fromEntries(entries) as T : undefined;
}

function coverFrom(value: unknown): Cover | undefined {
  if (!isObject(value)) return undefined;
  const image = isObject(value.image) ? value.image : undefined;
  const art = image ? undefined : oneOf(COVER_ARTS, value.art);
  if (!image && !art) return undefined;
  return tidy<Cover>({
    art, image, height: oneOf(COVER_HEIGHTS, value.height),
    ...(image ? { alt: text(value.alt), focus: oneOf(COVER_FOCUS, value.focus) } : {}),
  });
}

function logoFrom(value: unknown): Logo | undefined {
  if (!isObject(value)) return undefined;
  const image = isObject(value.image) ? value.image : undefined;
  const emoji = image ? undefined : cleanEmoji(value.emoji);
  if (!image && !emoji) return undefined;
  return tidy<Logo>({
    image, emoji,
    ...(image ? { alt: text(value.alt), dark: isObject(value.dark) ? value.dark : undefined } : {}),
    size: oneOf(LOGO_SIZES, value.size),
    side: oneOf(LOGO_SIDES, value.side),
    place: value.place === 'title' ? 'title' : undefined,
    watermark: value.watermark === true ? true : undefined,
  });
}

// An address a form may link to, or undefined. The form opens where people are
// signed in, and can be anyone's, so only web and email addresses are let through.
export function cleanLink(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000) return undefined;
  let url: URL;
  try { url = new URL(value); } catch { return undefined; }
  if (url.protocol === 'mailto:') return /^[^\s@?]+@[^\s@?]+$/.test(url.pathname) ? url.href : undefined;
  // A name before the host (https://bank.example@evil.example) only misleads.
  return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : undefined;
}

// The same, for what someone types: example.com, or an email address.
export function typedLink(value: string): string | undefined {
  const typed = value.trim();
  if (!typed || /\s/.test(typed)) return undefined;
  if (/^[a-z][a-z\d+.-]*:(?!\d)/i.test(typed)) return cleanLink(typed);
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(typed)) return cleanLink(`mailto:${typed}`);
  return /^[^\s/@]+\.[^\s/@.]{2,}/.test(typed) ? cleanLink(`https://${typed}`) : undefined;
}

// What a link says when it has no label: its host, or the email address.
export function linkText({ label, url }: BrandLink): string {
  if (label) return label;
  const { protocol, pathname, host } = new URL(url);
  return protocol === 'mailto:' ? decodeSafely(pathname) : host.replace(/^www\./, '');
}
const decodeSafely = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

const short = (value: unknown, max: number) => text(value)?.slice(0, max);
function brandFrom(value: unknown): Brand | undefined {
  if (!isObject(value)) return undefined;
  const links = (Array.isArray(value.links) ? value.links : []).flatMap((link): BrandLink[] => {
    const url = isObject(link) ? cleanLink(link.url) : undefined;
    return url ? [tidy<BrandLink>({ label: short((link as BrandLink).label, BRAND_MAX.label), url })!] : [];
  }).slice(0, BRAND_MAX.links);
  return tidy<Brand>({
    name: short(value.name, BRAND_MAX.name),
    tagline: short(value.tagline, BRAND_MAX.tagline),
    url: cleanLink(value.url),
    footer: short(value.footer, BRAND_MAX.footer),
    links: links.length ? links : undefined,
  });
}

const backdropFrom = (value: unknown): Backdrop | undefined => (isObject(value) && isObject(value.image)
  ? tidy<Backdrop>({ image: value.image, fit: value.fit === 'tile' ? 'tile' : undefined }) : undefined);

export function lookFrom(value: unknown): FormLook | undefined {
  if (!isObject(value)) return undefined;
  return tidy<FormLook>({
    accent: cleanColor(value.accent),
    background: cleanColor(value.background),
    pattern: oneOf(PATTERNS, value.pattern),
    mode: oneOf(MODES, value.mode),
    headingFont: cleanFont(value.headingFont),
    bodyFont: cleanFont(value.bodyFont),
    textSize: oneOf(TEXT_SIZES, value.textSize),
    align: value.align === 'center' ? 'center' : undefined,
    corners: oneOf(CORNERS, value.corners),
    cards: oneOf(CARDS, value.cards),
    buttons: oneOf(BUTTONS, value.buttons),
    width: oneOf(WIDTHS, value.width),
    strip: value.strip === 'none' ? 'none' : undefined,
    cover: coverFrom(value.cover),
    logo: logoFrom(value.logo),
    backdrop: backdropFrom(value.backdrop),
    brand: brandFrom(value.brand),
  });
}

export const lookFonts = (look: FormLook | undefined) =>
  [...new Set([look?.headingFont, look?.bodyFont].filter((font): font is string => Boolean(font)))];

// --- Colors and themes on offer ---
export const ACCENTS: Array<[string, string]> = [
  ['Purple', DEFAULT_ACCENT], ['Blue', '#1967d2'], ['Teal', '#00796b'], ['Green', '#2e7d32'], ['Gold', '#8a5a00'], ['Orange', '#c2410c'],
  ['Red', '#c5221f'], ['Pink', '#c2185b'], ['Brown', '#795548'], ['Slate', '#455a64'], ['Black', '#1f1f1f'],
];
export const BACKGROUNDS: Array<[string, string]> = [
  ['White', '#ffffff'], ['Gray', '#eceff1'], ['Cream', '#fbf3e4'], ['Mint', '#e3f4ea'], ['Sky', '#e1effc'], ['Rose', '#fde8ec'], ['Navy', '#14213d'], ['Charcoal', '#202124'],
];

// A theme sets these and leaves the rest (banner, logo, sizes) alone.
export const THEME_FIELDS = ['accent', 'background', 'pattern', 'mode', 'headingFont', 'bodyFont', 'corners', 'cards', 'buttons', 'strip'] as const;
export type ThemeLook = Pick<FormLook, (typeof THEME_FIELDS)[number]>;
export type LookTheme = { id: string; name: string; look: ThemeLook };

export const THEMES: LookTheme[] = [
  { id: 'standard', name: 'Standard', look: {} },
  { id: 'ocean', name: 'Ocean', look: { accent: '#0b6e99', headingFont: 'DM Sans', bodyFont: 'DM Sans' } },
  { id: 'forest', name: 'Forest', look: { accent: '#2f6b3c', background: '#eef3e8', headingFont: 'Bricolage Grotesque', bodyFont: 'Work Sans' } },
  { id: 'cafe', name: 'Café', look: { accent: '#8a4b1f', background: '#f6ecdd', headingFont: 'Lora', bodyFont: 'Lora' } },
  { id: 'sunset', name: 'Sunset', look: { accent: '#c2410c', background: '#ffe9d6', headingFont: 'Poppins', bodyFont: 'Poppins', corners: 'round', cards: 'shadow', strip: 'none' } },
  { id: 'party', name: 'Party', look: { accent: '#c0267e', background: '#fde7f3', pattern: 'dots', headingFont: 'Fredoka', bodyFont: 'Nunito', corners: 'round', cards: 'shadow' } },
  { id: 'notebook', name: 'Notebook', look: { accent: '#1d4ed8', background: '#fbf8ee', pattern: 'lines', headingFont: 'Caveat', bodyFont: 'Nunito', cards: 'shadow', strip: 'none', buttons: 'rounded' } },
  { id: 'press', name: 'Press', look: { accent: '#1f1f1f', background: '#ffffff', headingFont: 'Playfair Display', bodyFont: 'Source Serif 4', corners: 'square', cards: 'plain', buttons: 'square' } },
  { id: 'studio', name: 'Studio', look: { accent: '#111827', background: '#e5e7eb', headingFont: 'Space Grotesk', bodyFont: 'Inter', corners: 'square', cards: 'shadow', buttons: 'square', strip: 'none' } },
  { id: 'bold', name: 'Bold', look: { accent: '#1d4ed8', background: '#1d4ed8', headingFont: 'Archivo Black', bodyFont: 'Archivo', cards: 'shadow', buttons: 'rounded', strip: 'none' } },
  { id: 'midnight', name: 'Midnight', look: { accent: '#7c9cff', background: '#0d1330', mode: 'dark', headingFont: 'Outfit', bodyFont: 'Outfit', corners: 'round', buttons: 'rounded' } },
  { id: 'terminal', name: 'Terminal', look: { accent: '#3ddc84', background: '#0b0f0c', pattern: 'grid', mode: 'dark', headingFont: 'JetBrains Mono', bodyFont: 'JetBrains Mono', corners: 'square', buttons: 'square' } },
];

export function withTheme(look: FormLook | undefined, theme: LookTheme): FormLook | undefined {
  const next: FormLook = { ...look };
  for (const field of THEME_FIELDS) delete next[field];
  return lookFrom({ ...next, ...theme.look });
}

// The theme a look still matches, if nothing it sets was changed since.
export const themeOf = (look: FormLook | undefined): LookTheme | undefined =>
  THEMES.find((theme) => THEME_FIELDS.every((field) => look?.[field] === theme.look[field]));

// --- Colors ---
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
export const hexOf = (color: Rgb) => `#${color.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('')}`;
// `amount` of b over a, from 0 to 1.
export const mix = (a: string, b: string, amount: number) => {
  const [from, to] = [rgb(a), rgb(b)];
  return hexOf(from.map((c, i) => c + (to[i] - c) * amount) as Rgb);
};
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// The WCAG contrast ratio of two colors, from 1 to 21.
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const WHITE = '#ffffff', BLACK = '#000000';
// What small text needs to be readable.
export const READABLE = 4.5;
const readableOn = (color: string, grounds: string[], least = READABLE) => grounds.every((ground) => contrast(color, ground) >= least);
// Whichever of black and white stands out more: always enough to read.
const farthest = (ground: string) => (contrast(BLACK, ground) >= contrast(WHITE, ground) ? BLACK : WHITE);

// The color itself if it can be read on `ground`, or else the nearest shade of
// it that can, toward black or white.
function readable(color: string, ground: string, least = READABLE): string {
  const end = farthest(ground);
  for (let step = 0; step < 20; step += 1) {
    const shade = mix(color, end, step / 20);
    if (readableOn(shade, [ground], least)) return shade;
  }
  return end;
}

// The colors of one surface (a card, or the page behind the cards), named after
// the app's own variables. `paper` is also the color of the text on a button
// filled with the accent.
export type Surface = {
  scheme: LookMode;
  ink: string; muted: string; accent: string; paper: string; deep: string; line: string; strong: string; danger: string;
};
export type Palette = { canvas: string; pattern: string; card: Surface; page: Surface };

const DANGER = { light: '#b3261e', dark: '#f2b8b5' };

// Colors for text and controls on a ground of any color.
function surfaceOn(ground: string, picked: string): Surface {
  const end = farthest(ground);
  const scheme = end === BLACK ? 'light' : 'dark';
  const soft = scheme === 'light' ? '#1f1f1f' : '#e8e8e8';
  const ink = readableOn(soft, [ground], 7) ? soft : end;
  // On a dark ground a color needs to be a little lighter still to stand out.
  const accent = readable(picked, ground, scheme === 'dark' && contrast(end, ground) > 12 ? 6 : READABLE);
  return {
    scheme,
    ink,
    accent,
    muted: readable(mix(ink, ground, 0.22), ground),
    // White on a filled button when that can be read, or else the ground.
    paper: readableOn(WHITE, [accent]) && readableOn(WHITE, [ink]) ? WHITE : ground,
    // Away from the ink when there's little contrast to spare.
    deep: contrast(ink, ground) > 9 ? mix(ground, end, 0.06) : mix(ground, end === BLACK ? WHITE : BLACK, 0.12),
    line: mix(ground, end, 0.16),
    strong: mix(ground, end, 0.55),
    danger: readable(DANGER[scheme], ground),
  };
}

// The same hue, dark enough to sit behind a dark theme.
function darkened(color: string): string {
  let shade = color;
  for (let step = 1; luminance(shade) > 0.012 && step <= 40; step += 1) shade = mix(color, BLACK, step / 40);
  return shade;
}

// Every color of a look, for people using a light or a dark theme. Whatever
// was picked, text stays readable on the cards and on the page behind them.
export function paletteOf(look: FormLook, mode: LookMode): Palette {
  const shown = look.mode ?? mode;
  const accent = look.accent ?? (shown === 'dark' ? DEFAULT_DARK_ACCENT : DEFAULT_ACCENT);
  const canvas = shown === 'light'
    ? look.background ?? mix(WHITE, accent, 0.11)
    : look.background ? darkened(look.background) : mix('#131314', accent, 0.06);
  const paper = shown === 'light' ? WHITE : mix(canvas, WHITE, 0.07);
  const page = surfaceOn(canvas, accent);
  return {
    canvas,
    pattern: contrast(page.ink, canvas) > 9 ? mix(canvas, page.ink, 0.09) : page.deep,
    page,
    // With plain cards there is no paper: the questions sit on the page.
    card: look.cards === 'plain' ? page : { ...surfaceOn(paper, accent), ...(shown === 'light' ? { deep: mix(WHITE, accent, 0.07) } : {}) },
  };
}

// Three colors for drawings: the accent, a neighbor of it, and a light tint.
export function artColors(look: FormLook | undefined): [string, string, string] {
  const accent = look?.accent ?? DEFAULT_ACCENT;
  const base = luminance(accent) < 0.02 ? mix(accent, WHITE, 0.25) : accent;
  return [base, turned(base, 38), mix(turned(base, -24), WHITE, 0.55)];
}

// The same color with its hue turned by some degrees.
export function turned(hex: string, degrees: number): string {
  const [r, g, b] = rgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return hex;
  const hue = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const l = (max + min) / 2, s = d / (1 - Math.abs(2 * l - 1));
  const h = (hue + degrees + 360) % 360;
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return hexOf([f(0) * 255, f(8) * 255, f(4) * 255]);
}

// Up to `count` colors that stand out in a picture, given its pixels (RGBA), to
// suggest for the form. Greys, near-black and near-white don't count.
export function dominantColors(pixels: ArrayLike<number>, count = 4): string[] {
  const buckets = new Map<number, { weight: number; sum: Rgb }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (a < 200 || d < 36 || max < 50) continue;
    const hue = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
    const slot = Math.floor(hue / 24) % 15;
    const bucket = buckets.get(slot) ?? { weight: 0, sum: [0, 0, 0] as Rgb };
    // Vivid colors count for more.
    const weight = d / 255;
    bucket.weight += weight;
    bucket.sum = [bucket.sum[0] + r * weight, bucket.sum[1] + g * weight, bucket.sum[2] + b * weight];
    buckets.set(slot, bucket);
  }
  const found = [...buckets.values()].sort((x, y) => y.weight - x.weight);
  return found.filter(({ weight }) => weight >= found[0].weight * 0.05).slice(0, count)
    .map(({ weight, sum }) => hexOf(sum.map((c) => c / weight) as Rgb));
}
