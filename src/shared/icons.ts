// An icon from Font Awesome, or a custom emoji from Blue Emoji (Bluemoji, moji.blue).
// In a line of text (AT Docs) it is stored as the text ":name:" with
// a facet saying how to draw it, so anything that doesn't know the facet still
// shows which icon was meant. Records can come from anyone (shared documents),
// so every value is checked before it reaches a class or a style.

export const ICON_FEATURE = 'cc.coffeencode.docs.icon';

// An emoji is stored with Blue Emoji's own facet, so other apps that know it show
// it too. Its spec: https://github.com/aendra-rininsland/bluemoji. What ours adds
// (size, turn and flip) is in ICON_FEATURE beside it, and only when there is any.
export const MOJI_FEATURE = 'blue.moji.richtext.facet';
export const MOJI_STYLE = 'bluemoji';

export const ICON_STYLES = ['solid', 'regular', 'brands'] as const;
export type FontAwesomeStyle = typeof ICON_STYLES[number];
export type IconStyle = FontAwesomeStyle | typeof MOJI_STYLE;
// Percentages of the text size: records can't hold decimals.
export const ICON_SIZES = [100, 150, 200, 300] as const;
export const ICON_TURNS = [0, 90, 180, 270] as const;
export const ICON_FLIPS = ['', 'horizontal', 'vertical', 'both'] as const;

export type IconAttrs = {
  name: string;
  style: IconStyle;
  color: string;
  size: number;
  rotate: number;
  flip: typeof ICON_FLIPS[number];
  // Of an emoji: the account it belongs to, what it shows in words, and its
  // pictures as "png_128:cid gif_128:cid", to write in the facet. They are what
  // the record says: client/icons/moji.ts asks Blue Emoji which picture to draw.
  did?: string;
  alt?: string;
  formats?: string;
};

const DID = /^did:(?:plc:[a-z2-7]{24}|web:[a-z0-9.-]{1,200})$/;
// An emoji's name, without its colons. Blue Emoji allows more than letters,
// numbers and . _ - but those couldn't be told from the text around them.
export const MOJI_NAME = '[\\p{L}\\p{N}](?:[\\p{L}\\p{M}\\p{N}._-]*[\\p{L}\\p{M}\\p{N}])?';
const ALIAS = new RegExp(`^${MOJI_NAME}$`, 'u');
export const mojiName = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || value.length > 200) return undefined;
  const name = value.replace(/^:|:$/g, '');
  return ALIAS.test(name) && [...name].length <= 64 && name === name.normalize('NFC').toLowerCase() ? name : undefined;
};
export const MOJI_FORMATS = ['apng_128', 'gif_128', 'webp_128', 'png_128', 'lottie'] as const;
export const mojiFormats = (value: unknown): Partial<Record<typeof MOJI_FORMATS[number], string>> => Object.fromEntries(
  (typeof value === 'string' ? value : '').split(' ').map((part) => part.split(':'))
    .filter(([slot, cid]) => (MOJI_FORMATS as readonly string[]).includes(slot) && /^[a-zA-Z0-9]{10,100}$/.test(cid ?? '')),
);
const formatsText = (formats: Record<string, unknown>) => Object.entries(mojiFormats(MOJI_FORMATS.map((slot) => `${slot}:${formats[slot]}`).join(' '))).map((pair) => pair.join(':')).join(' ');

const oneOf = <T>(list: readonly T[], value: unknown, otherwise: T): T => (list.includes(value as T) ? value as T : otherwise);

export function iconFrom(value: unknown): IconAttrs | undefined {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const { name, style, color } = raw;
  const look = {
    size: oneOf<number>(ICON_SIZES, raw.size, 100),
    rotate: oneOf<number>(ICON_TURNS, raw.rotate, 0),
    flip: oneOf<IconAttrs['flip']>(ICON_FLIPS, raw.flip, ''),
  };
  if (style === MOJI_STYLE) {
    const alias = mojiName(name);
    if (!alias || typeof raw.did !== 'string' || !DID.test(raw.did)) return undefined;
    const alt = typeof raw.alt === 'string' ? raw.alt.slice(0, 300) : '';
    const formats = formatsText(mojiFormats(raw.formats));
    return { name: alias, style, color: '', ...look, did: raw.did, ...(alt ? { alt } : {}), ...(formats ? { formats } : {}) };
  }
  if (typeof name !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) return undefined;
  if (!ICON_STYLES.includes(style as FontAwesomeStyle)) return undefined;
  return {
    name,
    style: style as IconStyle,
    color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '',
    ...look,
  };
}

// Which icon a facet's features are, if they are one.
export function iconIn(features: unknown): IconAttrs | undefined {
  if (!Array.isArray(features)) return undefined;
  const one = (type: string) => features.find((feature) => feature?.$type === type) as Record<string, unknown> | undefined;
  const own = one(ICON_FEATURE);
  const moji = one(MOJI_FEATURE);
  if (!moji) return own && own.style !== MOJI_STYLE ? iconFrom(own) : undefined;
  const formats = (moji.formats && typeof moji.formats === 'object' ? moji.formats : {}) as Record<string, unknown>;
  return iconFrom({ ...own, style: MOJI_STYLE, name: moji.name, did: moji.did, alt: moji.alt, formats: formatsText(formats) });
}

// An icon beside a form's titles or in a cell has a color at most.
export type PlainIcon = { name: string; style: IconStyle; color?: string; did?: string };
export const plainIcon = (value: unknown): PlainIcon | undefined => {
  const icon = iconFrom(value);
  return icon && { name: icon.name, style: icon.style, ...(icon.color ? { color: icon.color } : {}), ...(icon.did ? { did: icon.did } : {}) };
};
// An icon in a cell's formatting: "solid/star", or "bluemoji/{did}/{name}".
export const cellIconText = (icon: { name: string; style: IconStyle; did?: string }) => [icon.style, ...(icon.did ? [icon.did] : []), icon.name].join('/');
export function cellIconFrom(text: string, color?: unknown): IconAttrs | undefined {
  const [style, ...rest] = text.split('/');
  const [did, name] = rest.length === 2 ? rest : [undefined, rest[0]];
  return rest.length > 2 ? undefined : iconFrom({ style, name, did, color });
}
export const isMoji = (icon: { style: IconStyle } | undefined) => icon?.style === MOJI_STYLE;

export const iconText = (icon: { name: string }) => `:${icon.name}:`;
export const iconLabel = (icon: { name: string; style: IconStyle; alt?: string }) => (isMoji(icon) ? icon.alt || `${icon.name.replace(/[-_]/g, ' ')} emoji` : `${icon.name.replace(/-/g, ' ')} icon`);

// The facet's features: only what differs from a plain icon is written.
export const iconFeatures = (icon: IconAttrs) => {
  const own = ownFeature(icon);
  if (!isMoji(icon)) return [own];
  return [{
    $type: MOJI_FEATURE,
    did: icon.did!,
    name: iconText(icon),
    ...(icon.alt ? { alt: icon.alt } : {}),
    formats: { $type: `${MOJI_FEATURE}#formats_v1`, ...mojiFormats(icon.formats) },
  }, ...(Object.keys(own).length > 3 ? [own] : [])];
};
const ownFeature = (icon: IconAttrs) => ({
  $type: ICON_FEATURE,
  name: icon.name,
  style: icon.style,
  ...(icon.color ? { color: icon.color } : {}),
  ...(icon.size !== 100 ? { size: icon.size } : {}),
  ...(icon.rotate ? { rotate: icon.rotate } : {}),
  ...(icon.flip ? { flip: icon.flip } : {}),
});

export const iconCss = (icon: IconAttrs) => [
  icon.color ? `color:${icon.color}` : '',
  icon.size !== 100 ? `font-size:${icon.size}%` : '',
].filter(Boolean).join(';');

export const iconTransform = (icon: IconAttrs) => [
  icon.rotate ? `rotate(${icon.rotate}deg)` : '',
  icon.flip ? `scale(${icon.flip === 'vertical' ? 1 : -1}, ${icon.flip === 'horizontal' ? 1 : -1})` : '',
].filter(Boolean).join(' ');

// The element for an icon, on the page and on the clipboard. It has no text of
// its own (comments are anchored to the page's text); kit.ts draws into it.
export function iconElementAttrs(icon: IconAttrs): Record<string, string> {
  const css = iconCss(icon);
  return {
    class: 'doc-icon',
    role: 'img',
    'aria-label': iconLabel(icon),
    title: iconLabel(icon),
    'data-icon': JSON.stringify(icon),
    ...(css ? { style: css } : {}),
  };
}

export function iconFromElement(element: Element): IconAttrs | undefined {
  try { return iconFrom(JSON.parse(element.getAttribute('data-icon') || '')); } catch { return undefined; }
}
