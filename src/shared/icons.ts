// A Font Awesome icon. In a line of text (AT Docs) it is stored as the text ":name:" with
// a facet saying how to draw it, so anything that doesn't know the facet still
// shows which icon was meant. Records can come from anyone (shared documents),
// so every value is checked before it reaches a class or a style.

export const ICON_FEATURE = 'cc.coffeencode.docs.icon';

export const ICON_STYLES = ['solid', 'regular', 'brands'] as const;
export type IconStyle = typeof ICON_STYLES[number];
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
};

const oneOf = <T>(list: readonly T[], value: unknown, otherwise: T): T => (list.includes(value as T) ? value as T : otherwise);

export function iconFrom(value: unknown): IconAttrs | undefined {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const { name, style, color } = raw;
  if (typeof name !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) return undefined;
  if (!ICON_STYLES.includes(style as IconStyle)) return undefined;
  return {
    name,
    style: style as IconStyle,
    color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '',
    size: oneOf<number>(ICON_SIZES, raw.size, 100),
    rotate: oneOf<number>(ICON_TURNS, raw.rotate, 0),
    flip: oneOf<IconAttrs['flip']>(ICON_FLIPS, raw.flip, ''),
  };
}

// An icon beside a form's titles or in a cell has a color at most.
export type PlainIcon = { name: string; style: IconStyle; color?: string };
export const plainIcon = (value: unknown): PlainIcon | undefined => {
  const icon = iconFrom(value);
  return icon && { name: icon.name, style: icon.style, ...(icon.color ? { color: icon.color } : {}) };
};

export const iconText = (icon: { name: string }) => `:${icon.name}:`;
export const iconLabel = (icon: { name: string }) => `${icon.name.replace(/-/g, ' ')} icon`;

// The facet feature: only what differs from a plain icon is written.
export const iconFeature = (icon: IconAttrs) => ({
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
