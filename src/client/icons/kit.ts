import config from '../../../app.config.json' with { type: 'json' };
import { iconElementAttrs, iconFromElement, iconTransform, isMoji, type FontAwesomeStyle, type IconAttrs } from '../../shared/icons.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { mojiImage, mojiKnown, mojiReady, mojiUrl } from './moji.ts';

// Icons people add come from the Font Awesome kit in app.config.json. It is only
// loaded when something needs an icon. The rest of the app's icons are a
// stylesheet of their own, so the kit is told to leave the page alone and is
// used just for the icons' shapes. Blue Emoji, in moji.ts, are pictures instead.

type Definition = { icon: [number, number, unknown, string, string | string[]] };
type FontAwesome = { findIconDefinition: (query: { prefix: string; iconName: string }) => Definition | undefined };
declare global {
  interface Window { FontAwesome?: FontAwesome; FontAwesomeConfig?: Record<string, unknown> }
}

const PREFIX: Record<FontAwesomeStyle, string> = { solid: 'fas', regular: 'far', brands: 'fab' };
const LOAD_TIMEOUT_MS = 10_000;

let loading: Promise<FontAwesome> | undefined;
// Once it's there, icons can be drawn without waiting.
let kit: FontAwesome | undefined;
export function loadKit(): Promise<FontAwesome> {
  loading ??= new Promise<FontAwesome>((resolve, reject) => {
    window.FontAwesomeConfig = { autoReplaceSvg: false, observeMutations: false, autoAddCss: false };
    const script = document.createElement('script');
    script.src = config.fontAwesome.kit;
    script.crossOrigin = 'anonymous';
    const started = Date.now();
    const fail = () => {
      window.clearInterval(poll);
      script.remove();
      loading = undefined;
      reject(new Error('Font Awesome couldn\'t be loaded.'));
    };
    // The kit's own script finishes before the code it goes on to fetch.
    const poll = window.setInterval(() => {
      if (window.FontAwesome?.findIconDefinition) { window.clearInterval(poll); kit = window.FontAwesome; resolve(kit); } else if (Date.now() - started > LOAD_TIMEOUT_MS) fail();
    }, 50);
    script.addEventListener('error', fail);
    document.head.append(script);
  });
  return loading;
}

export type IconShape = { width: number; height: number; paths: string[] };
function shapeIn(from: FontAwesome, name: string, style: FontAwesomeStyle): IconShape | undefined {
  const definition = from.findIconDefinition({ prefix: PREFIX[style], iconName: name });
  if (!definition) return undefined;
  const [width, height, , , path] = definition.icon;
  return { width, height, paths: ([] as string[]).concat(path) };
}
// An icon's size and outline, or undefined if the kit doesn't have it.
export const iconShape = async (name: string, style: FontAwesomeStyle) => shapeIn(await loadKit(), name, style);

const SVG = 'http://www.w3.org/2000/svg';

function draw(icon: IconAttrs, shape: IconShape): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${shape.width} ${shape.height}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.style.width = `${shape.width / shape.height}em`;
  const transform = iconTransform(icon);
  if (transform) svg.style.transform = transform;
  for (const d of shape.paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'currentColor');
    svg.append(path);
  }
  return svg;
}
// What an icon is drawn with: an outline, or an emoji's picture.
export async function iconArt(icon: IconAttrs): Promise<SVGSVGElement | HTMLImageElement | undefined> {
  if (isMoji(icon)) {
    const image = await mojiImage(icon);
    if (image) image.style.transform = iconTransform(icon);
    return image;
  }
  const shape = await iconShape(icon.name, icon.style as FontAwesomeStyle);
  return shape && draw(icon, shape);
}

// An icon in markup: drawn if the kit is there, and left for hydrateIcons if it
// isn't. `quiet` is for one that only decorates the words beside it.
export function iconHtml(icon: IconAttrs, quiet = false): string {
  const { role, 'aria-label': label, title, ...rest } = iconElementAttrs(icon);
  const attrs = { ...rest, ...(quiet ? { 'aria-hidden': 'true' } : { role, 'aria-label': label, title }) };
  return `<span ${Object.entries(attrs).map(([key, value]) => `${key}="${esc(value)}"`).join(' ')}>${artHtml(icon)}</span>`;
}
function artHtml(icon: IconAttrs): string {
  if (isMoji(icon)) {
    const url = mojiKnown(icon);
    return url ? `<img src="${esc(url)}" alt="" crossorigin="anonymous" referrerpolicy="no-referrer" draggable="false" style="transform:${esc(iconTransform(icon) || 'none')}">` : '';
  }
  const shape = kit && shapeIn(kit, icon.name, icon.style as FontAwesomeStyle);
  return shape ? draw(icon, shape).outerHTML : '';
}
// Whether iconHtml can draw it yet, and getting what it needs to.
export const iconReady = (icon: IconAttrs) => (isMoji(icon) ? mojiReady(icon) : Boolean(kit));
export const readyIcon = async (icon: IconAttrs): Promise<void> => { await (isMoji(icon) ? mojiUrl(icon) : loadKit()); };

// Draws the icons in rendered HTML. A page without any never contacts Font Awesome or Blue Emoji. An
// icon that can't be drawn keeps its ":name:" placeholder (see app.css).
export async function hydrateIcons(root: Element): Promise<void> {
  await Promise.all([...root.querySelectorAll<HTMLElement>('.doc-icon[data-icon]')].map(async (element) => {
    const icon = iconFromElement(element);
    if (!icon) return;
    try {
      const art = await iconArt(icon);
      // It can have been changed for another meanwhile.
      const now = iconFromElement(element);
      if (art && now?.name === icon.name && now.did === icon.did) element.replaceChildren(art);
    } catch { /* the placeholder stays */ }
  }));
}

export type IconImage = { dataUrl: string; data: Uint8Array; width: number; height: number };

// An icon as a PNG, for downloads: they can't run the kit. The color, turn and
// flip are drawn in; the size is up to whoever places the picture.
const PNG_HEIGHT = 192;
export async function iconPng(icon: IconAttrs, textColor = '#1f1f1f'): Promise<IconImage | undefined> {
  const picture = isMoji(icon) ? await mojiImage(icon).catch(() => undefined) : undefined;
  const shape = picture ? { width: picture.naturalWidth, height: picture.naturalHeight, paths: [] }
    : isMoji(icon) ? undefined : await iconShape(icon.name, icon.style as FontAwesomeStyle).catch(() => undefined);
  if (!shape?.width || !shape.height) return undefined;
  const scale = PNG_HEIGHT / shape.height;
  const wide = Math.ceil(shape.width * scale);
  const sideways = icon.rotate === 90 || icon.rotate === 270;
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? PNG_HEIGHT : wide;
  canvas.height = sideways ? wide : PNG_HEIGHT;
  const context = canvas.getContext('2d')!;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(icon.rotate * Math.PI / 180);
  context.scale(
    scale * (icon.flip === 'horizontal' || icon.flip === 'both' ? -1 : 1),
    scale * (icon.flip === 'vertical' || icon.flip === 'both' ? -1 : 1),
  );
  context.translate(-shape.width / 2, -shape.height / 2);
  if (picture) context.drawImage(picture, 0, 0);
  context.fillStyle = icon.color || textColor;
  for (const d of shape.paths) context.fill(new Path2D(d));
  const dataUrl = canvas.toDataURL('image/png');
  const data = Uint8Array.from(atob(dataUrl.split(',')[1]), (char) => char.charCodeAt(0));
  return { dataUrl, data, width: canvas.width, height: canvas.height };
}
