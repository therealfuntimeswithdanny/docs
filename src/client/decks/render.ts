import { fontStack } from '../../shared/fonts.ts';
import { chartSummary, chartSvg, escapeXml } from './charts.ts';
import { diagramParts } from './diagrams.ts';
import { dashOf, endPath, geomOf, lineShape, segmentsOf, shapePath, strokePath, textBox } from './geom.ts';
import {
  type Align, type Blob, type ChartItem, type Color, colorIn, type Deck, type DiagramItem, type DrawItem, type Fill, type ImageItem, isEmptyText, type Item, type Layout, layoutOf,
  type LineItem, luminance, type MediaItem, mixed, para, type Para, pointsOf, PROMPTS, readableOn, resolved, type Run, type RunStyle, samePlaceholder, type ShapeItem, type Slide, type Stroke,
  type TableItem, type TextBody, type Theme,
} from './model.ts';

// Draws slides as ordinary elements at full size, in slide units; whoever shows
// one scales it (see `scaleTo`). The editor, the thumbnails, the player, the
// shared page, PDFs, pictures and web pages all use this, so they look alike.
// Every style is on the element itself, so a slide needs no stylesheet.
//
// A deck can be someone else's: it's read through deckFrom first, and text only
// ever goes in as text.

export type FileUrl = (blob: Blob, kind: 'image' | 'file') => Promise<string | undefined>;
export type RenderContext = {
  deck: Deck;
  url: FileUrl;
  // edit: empty placeholders say what goes there. play: media can be played.
  mode: 'edit' | 'thumb' | 'play' | 'still';
  // Shows where a template's pictures go, too.
  spaces?: boolean;
  // For the slide number, counting from 1.
  number?: number;
  // Told about pictures that are still loading.
  wait?: (loading: Promise<unknown>) => void;
  today?: string;
};

const DEFAULT_SIZE = 36;
const DEFAULT_LH = 120;
let ids = 0;
const css = (style: Record<string, string | number | undefined>) => Object.entries(style).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}:${v}`).join(';');
export const fontName = (theme: Theme, font?: string) => (!font || font === '+body' ? theme.body : font === '+heading' ? theme.heading : font);

function el(tag: string, style: Record<string, string | number | undefined> = {}, className = ''): HTMLElement {
  const element = document.createElement(tag);
  element.style.cssText = css(style);
  if (className) element.className = className;
  return element;
}

// --- Fills ---
// The paint for an SVG shape, and the definitions it needs.
export function paint(fill: Fill | undefined, theme: Theme): { attrs: string; defs: string; image?: { id: string; blob: Blob } } {
  if (!fill) return { attrs: 'fill="none"', defs: '' };
  if (fill.type === 'solid') return { attrs: `fill="${colorIn(theme, fill.color)}"${fill.alpha === undefined ? '' : ` fill-opacity="${fill.alpha / 100}"`}`, defs: '' };
  ids += 1;
  const id = `ds-p${ids}`;
  if (fill.type === 'gradient') {
    const stops = `<stop offset="0" stop-color="${colorIn(theme, fill.from)}"/><stop offset="1" stop-color="${colorIn(theme, fill.to)}"/>`;
    const defs = fill.radial
      ? `<radialGradient id="${id}">${stops}</radialGradient>`
      : `<linearGradient id="${id}" gradientTransform="rotate(${fill.angle} 0.5 0.5)">${stops}</linearGradient>`;
    return { attrs: `fill="url(#${id})"`, defs };
  }
  if (fill.type === 'pattern') {
    const c = colorIn(theme, fill.color);
    const art = {
      dots: `<circle cx="8" cy="8" r="4" fill="${c}"/><circle cx="24" cy="24" r="4" fill="${c}"/>`,
      grid: `<path d="M0 0H32M0 0V32" stroke="${c}" stroke-width="3" fill="none"/>`,
      lines: `<path d="M0 8H32M0 24H32" stroke="${c}" stroke-width="4" fill="none"/>`,
      diagonal: `<path d="M-8 24L24 -8M0 48L48 0M-8 8L8 -8M8 40L40 8" stroke="${c}" stroke-width="5" fill="none"/>`,
      cross: `<path d="M16 8V24M8 16H24" stroke="${c}" stroke-width="4" fill="none"/>`,
      waves: `<path d="M0 16C8 4 8 4 16 16S24 28 32 16" stroke="${c}" stroke-width="4" fill="none"/>`,
      checks: `<path d="M0 0H16V16H0ZM16 16H32V32H16Z" fill="${c}"/>`,
    }[fill.pattern];
    return { attrs: `fill="url(#${id})"`, defs: `<pattern id="${id}" width="32" height="32" patternUnits="userSpaceOnUse"><rect width="32" height="32" fill="${colorIn(theme, fill.back)}"/>${art}</pattern>` };
  }
  return { attrs: `fill="url(#${id})"`, defs: `<pattern id="${id}" width="1" height="1" patternContentUnits="objectBoundingBox"><image data-img="${id}" width="1" height="1" preserveAspectRatio="xMidYMid slice"/></pattern>`, image: { id, blob: fill.blob } };
}
// The CSS of a fill, for swatches in the editor's menus.
export function fillCss(fill: Fill | undefined, theme: Theme): string {
  if (!fill) return 'transparent';
  if (fill.type === 'solid') return colorIn(theme, fill.color);
  if (fill.type === 'gradient') return fill.radial ? `radial-gradient(${colorIn(theme, fill.from)}, ${colorIn(theme, fill.to)})` : `linear-gradient(${fill.angle + 90}deg, ${colorIn(theme, fill.from)}, ${colorIn(theme, fill.to)})`;
  return fill.type === 'pattern' ? colorIn(theme, fill.back) : '#888888';
}
const strokeAttrs = (line: Stroke | undefined, theme: Theme, round = false) => {
  if (!line) return '';
  const dash = dashOf(line.dash, line.w);
  return `stroke="${colorIn(theme, line.color)}" stroke-width="${line.w}"${dash ? ` stroke-dasharray="${dash}" stroke-linecap="round"` : round ? ' stroke-linecap="round"' : ''} stroke-linejoin="${round ? 'round' : 'miter'}"`;
};

function svg(w: number, h: number, inside: string, style: Record<string, string | number | undefined> = {}): SVGSVGElement {
  const holder = document.createElement('div');
  holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, w)}" height="${Math.max(1, h)}" viewBox="0 0 ${Math.max(1, w)} ${Math.max(1, h)}" style="${css({ position: 'absolute', left: 0, top: 0, overflow: 'visible', 'pointer-events': 'none', ...style })}">${inside}</svg>`;
  return holder.firstElementChild as SVGSVGElement;
}
function loadInto(ctx: RenderContext, blob: Blob, set: (url: string) => void, failed?: () => void) {
  const loading = ctx.url(blob, 'image').then((url) => { if (url) set(url); else failed?.(); }, () => failed?.());
  ctx.wait?.(loading);
}
const setImage = (ctx: RenderContext, root: Element, painted: ReturnType<typeof paint>) => {
  if (painted.image) loadInto(ctx, painted.image.blob, (url) => root.querySelector(`[data-img="${painted.image!.id}"]`)?.setAttribute('href', url));
};

// --- Text ---
export const sizeCss = (size: number) => `calc(${size}px * var(--fit, 1))`;
export function runCss(run: RunStyle, theme: Theme, base = false): Record<string, string | undefined> {
  const lines = [run.u || run.link ? 'underline' : '', run.s ? 'line-through' : ''].filter(Boolean).join(' ');
  return {
    'font-weight': run.b === undefined ? undefined : run.b ? '700' : '400',
    'font-style': run.i ? 'italic' : undefined,
    'text-decoration': lines || undefined,
    'font-size': run.pos ? `calc(${run.size ? sizeCss(run.size) : '1em'} * 0.62)` : run.size ? sizeCss(run.size) : base ? sizeCss(DEFAULT_SIZE) : undefined,
    'font-family': run.font || base ? fontStack(fontName(theme, run.font)).replace(/"/g, "'") : undefined,
    color: run.color ? colorIn(theme, run.color) : run.link ? theme.colors.link : base ? theme.colors.text : undefined,
    'background-color': run.hl ? colorIn(theme, run.hl) : undefined,
    'vertical-align': run.pos === 'sup' ? '0.42em' : run.pos === 'sub' ? '-0.18em' : undefined,
    'line-height': run.pos ? '0' : undefined,
  };
}
// What a list's entry starts with. `numbers` counts each level so far.
const BULLETS = ['•', '◦', '▪', '•', '◦', '▪', '•', '◦', '▪'];
export function markerOf(p: { list?: string; level?: number }, numbers: number[]): string {
  const level = p.level ?? 0;
  if (p.list !== 'number') { numbers.length = Math.min(numbers.length, p.list ? level + 1 : 0); if (p.list) numbers[level] = 0; return p.list === 'bullet' ? BULLETS[level] : ''; }
  numbers.length = level + 1;
  const value = (numbers[level] ?? 0) + 1;
  numbers[level] = value;
  if (level % 3 === 1) return `${letters(value)}.`;
  if (level % 3 === 2) return `${roman(value)}.`;
  return `${value}.`;
}
const letters = (value: number): string => (value > 26 ? letters(Math.floor((value - 1) / 26)) : '') + String.fromCharCode(97 + ((value - 1) % 26));
const roman = (value: number) => ([[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as Array<[number, string]>)
  .reduce((state, [n, sign]) => { while (state.left >= n) { state.text += sign; state.left -= n; } return state; }, { left: Math.min(value, 3999), text: '' }).text;

export type TextLook = NonNullable<TextBody['style']>;
// A paragraph's own styles, with the ones it takes from its box.
export function paraLook(p: Omit<Para, 'runs'>, box: TextLook): { align: Align; lh: number; before: number; after: number; list?: string; level: number } {
  const list = p.list ?? box.list;
  return { align: p.align ?? box.align ?? 'left', lh: p.lh ?? box.lh ?? DEFAULT_LH, before: p.before ?? box.before ?? 0, after: p.after ?? box.after ?? 0, list: list === 'none' ? undefined : list, level: p.level ?? 0 };
}
export const paraCss = (look: ReturnType<typeof paraLook>, size?: number): Record<string, string | number | undefined> => ({
  margin: 0, position: 'relative', 'text-align': look.align, 'line-height': look.lh / 100, 'font-size': size ? sizeCss(size) : undefined,
  'padding-top': look.before ? sizeCss(look.before) : undefined, 'padding-bottom': look.after ? sizeCss(look.after) : undefined,
  'padding-left': look.list || look.level ? `${(look.level + (look.list ? 1 : 0)) * 1.25}em` : undefined, 'min-height': `${look.lh / 100}em`,
});
export function markerElement(marker: string, level: number): HTMLElement {
  const mark = el('span', { position: 'absolute', left: `${level * 1.25}em`, width: '1.25em', 'text-align': 'left', 'white-space': 'nowrap', 'font-weight': 'inherit', 'user-select': 'none', '-webkit-user-select': 'none', 'pointer-events': 'none' });
  mark.textContent = marker;
  mark.setAttribute('aria-hidden', 'true');
  mark.contentEditable = 'false';
  return mark;
}

function runElement(run: Run, theme: Theme): Node {
  const { t, ...style } = run;
  const span = el(run.link ? 'a' : 'span', { ...runCss(style, theme) });
  span.textContent = t;
  if (run.link) { span.dataset.link = run.link; if (!run.link.startsWith('#')) { span.setAttribute('href', run.link); span.setAttribute('target', '_blank'); span.setAttribute('rel', 'noopener noreferrer'); } }
  return span;
}

export function textElement(body: TextBody, theme: Theme, box: { x: number; y: number; w: number; h: number }, prompt = ''): HTMLElement {
  const style = body.style ?? {};
  const inset = body.inset ?? 12;
  const holder = el('div', {
    position: 'absolute', left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`, 'box-sizing': 'border-box', padding: `${Math.round(inset * 0.6)}px ${inset}px`,
    display: 'flex', 'flex-direction': 'column', 'justify-content': body.valign === 'middle' ? 'center' : body.valign === 'bottom' ? 'flex-end' : 'flex-start', opacity: prompt ? 0.45 : undefined,
  }, 'ds-text');
  const flow = el('div', { width: '100%', 'white-space': 'pre-wrap', 'overflow-wrap': 'break-word', ...runCss({ ...style, link: undefined }, theme, true) }, 'ds-flow');
  if (body.fit === 'shrink') holder.dataset.fit = '';
  const numbers: number[] = [];
  const paras = prompt ? [para(prompt)] : body.paras;
  paras.forEach((p, i) => {
    const look = paraLook(p, style);
    // The room around a list's marker follows the size of its words.
    const line = el('p', paraCss({ ...look, before: i ? look.before : 0, after: i === paras.length - 1 ? 0 : look.after }, p.runs[0]?.size), 'ds-para');
    const marker = markerOf(look, numbers);
    if (marker && (p.runs.length || prompt)) {
      const mark = markerElement(marker, look.level);
      if (p.runs[0]?.color) mark.style.color = colorIn(theme, p.runs[0].color);
      line.append(mark);
    }
    if (p.runs.length) line.append(...p.runs.map((run) => runElement(run, theme))); else line.append(document.createElement('br'));
    flow.append(line);
  });
  holder.append(flow);
  return holder;
}

// Makes text that's too long, or has a word too wide, for its box smaller. The slide has to be on the
// page for its text to have a size; how much is remembered, as thumbnails and
// the canvas draw the same text again and again.
const fits = new Map<string, number>();
export const forgetFits = () => fits.clear();
export function fitText(root: ParentNode) {
  for (const holder of root.querySelectorAll<HTMLElement>('.ds-text[data-fit]')) fitOne(holder);
}
export function fitOne(holder: HTMLElement, remember = true) {
  const flow = holder.querySelector<HTMLElement>(':scope > .ds-flow, :scope > .ProseMirror');
  if (!flow || !holder.offsetParent && !holder.isConnected) return;
  const room = holder.clientHeight - parseFloat(getComputedStyle(holder).paddingTop) * 2 + 1;
  if (room <= 1) return;
  const key = remember ? `${holder.clientWidth}x${holder.clientHeight}|${flow.innerHTML}|${flow.style.fontFamily}${flow.style.fontWeight}` : '';
  const known = remember ? fits.get(key) : undefined;
  if (known !== undefined) { flow.style.setProperty('--fit', String(known)); return; }
  flow.style.setProperty('--fit', '1');
  let scale = 1;
  // A long word gets smaller rather than breaking in the middle.
  flow.style.overflowWrap = 'normal';
  const over = () => flow.offsetHeight > room || flow.scrollWidth > flow.clientWidth + 1;
  if (over()) {
    let [low, high] = [0.2, 1];
    for (let i = 0; i < 7; i += 1) {
      const middle = (low + high) / 2;
      flow.style.setProperty('--fit', String(middle));
      if (over()) high = middle; else low = middle;
    }
    scale = Math.round(low * 1000) / 1000;
    flow.style.setProperty('--fit', String(scale));
  }
  flow.style.overflowWrap = '';
  // Only sizes in this page are kept: in another window the fonts may still be on their way.
  if (!remember || holder.ownerDocument !== document) return;
  if (fits.size > 3000) fits.clear();
  fits.set(key, scale);
}

// --- Items ---
const mirrored = (item: { flipH?: boolean; flipV?: boolean }) => (item.flipH || item.flipV ? { transform: `scale(${item.flipH ? -1 : 1},${item.flipV ? -1 : 1})`, 'transform-origin': 'center' } : {});
const shadowCss = (item: Item, theme: Theme) => {
  if (!item.shadow) return undefined;
  const { x, y, blur, color, alpha } = item.shadow;
  return `drop-shadow(${x}px ${y}px ${blur / 2}px ${colorIn(theme, color)}${Math.round(alpha * 2.55).toString(16).padStart(2, '0')})`;
};

function shapeInto(root: HTMLElement, ctx: RenderContext, item: ShapeItem) {
  const { theme } = ctx.deck;
  if (item.fill || item.line) {
    const fill = paint(item.fill, theme);
    const picture = svg(item.w, item.h, `<defs>${fill.defs}</defs><path d="${shapePath(item)}" ${fill.attrs} ${strokeAttrs(item.line, theme)}${geomOf(item.geom).hole ? ' fill-rule="evenodd"' : ''}/>`, { ...mirrored(item), filter: shadowCss(item, theme) });
    setImage(ctx, picture, fill);
    root.append(picture);
  } else if (item.shadow) root.style.filter = shadowCss(item, theme)!;
  const box = textBox(item);
  if (item.flipH) box.x = item.w - box.x - box.w;
  if (item.flipV) box.y = item.h - box.y - box.h;
  const space = ctx.spaces && item.ph?.type === 'picture';
  const prompt = (ctx.mode === 'edit' || space) && item.ph && isEmptyText(item.text) ? (space ? 'A picture goes here' : PROMPTS[item.ph.type] ?? '') : '';
  if (prompt && !item.fill && !item.line) root.append(el('div', { position: 'absolute', inset: 0, outline: `2px dashed ${mixed(theme.colors.bg, theme.colors.text, 0.35)}`, 'outline-offset': '-1px', 'pointer-events': 'none' }, 'ds-hint'));
  if (item.text && (prompt || !isEmptyText(item.text))) root.append(textElement(item.text, theme, box, prompt));
}

function imageInto(root: HTMLElement, ctx: RenderContext, item: ImageItem) {
  const { theme } = ctx.deck;
  const crop = item.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const [kw, kh] = [1000 / (1000 - crop.l - crop.r), 1000 / (1000 - crop.t - crop.b)];
  const path = item.geom ? shapePath({ geom: item.geom, w: item.w, h: item.h }) : '';
  const frame = el('div', { position: 'absolute', inset: 0, overflow: 'hidden', ...(path ? { 'clip-path': `path('${path}')` } : {}) });
  const picture = document.createElement('img');
  picture.alt = item.alt ?? '';
  picture.draggable = false;
  const tint = item.tint === 'gray' ? ' grayscale(1)' : item.tint === 'sepia' ? ' sepia(0.85)' : '';
  const filter = `${item.bright ? `brightness(${(100 + item.bright) / 100}) ` : ''}${item.contrast ? `contrast(${(100 + item.contrast) / 100})` : ''}${tint}`.trim();
  picture.style.cssText = css({ position: 'absolute', display: 'block', 'max-width': 'none', width: `${kw * 100}%`, height: `${kh * 100}%`, left: `${(-crop.l / 10) * kw}%`, top: `${(-crop.t / 10) * kh}%`, filter: filter || undefined });
  loadInto(ctx, item.blob, (url) => {
    picture.src = url;
    if (ctx.wait) ctx.wait(picture.decode().catch(() => {}));
  }, () => { frame.style.background = mixed(theme.colors.bg, theme.colors.text, 0.12); });
  frame.append(picture);
  const flip = el('div', { position: 'absolute', inset: 0, ...mirrored(item), filter: shadowCss(item, theme) });
  flip.append(frame);
  if (item.line) flip.append(svg(item.w, item.h, `<path d="${path || `M0 0H${item.w}V${item.h}H0Z`}" fill="none" ${strokeAttrs(item.line, theme)}/>`));
  root.append(flip);
}

// Lines and drawings are caught along their stroke, not all over their box.
const grab = (d: string, w: number) => `<path class="ds-grab" d="${d}" fill="none" stroke="transparent" stroke-width="${Math.max(28, w + 16)}" stroke-linecap="round" style="pointer-events:stroke"/>`;

export function lineMarkup(item: LineItem, theme: Theme): string {
  const shape = lineShape(item);
  const color = colorIn(theme, item.line.color);
  const { w } = item.line;
  const heads = ([['start', item.start], ['end', item.end]] as const).map(([at, kind]) => {
    const p = shape[at];
    const head = kind && endPath(kind, p.x, p.y, p.angle, w);
    return head ? `<path d="${head.d}" fill="${head.open ? 'none' : color}" stroke="${color}" stroke-width="${head.open ? w : Math.min(w, 4)}" stroke-linecap="round" stroke-linejoin="round"/>` : '';
  }).join('');
  return `${grab(shape.d, w)}<path d="${shape.d}" fill="none" ${strokeAttrs(item.line, theme, true)}/>${heads}`;
}
function drawInto(root: HTMLElement, ctx: RenderContext, item: DrawItem) {
  const d = strokePath(pointsOf(item.pts), item.w / item.vw, item.h / item.vh);
  root.append(svg(item.w, item.h, `${grab(d, item.line.w)}<path class="ds-ink" d="${d}" fill="none" ${strokeAttrs(item.line, ctx.deck.theme, true)}${item.marker ? ' stroke-opacity="0.42"' : ''}/>`, { ...mirrored(item), 'mix-blend-mode': item.marker ? 'var(--marker, multiply)' : undefined, filter: shadowCss(item, ctx.deck.theme) }));
}

// How a cell looks before anything of its own: also what PowerPoint files get.
export function cellLook(item: TableItem, r: number, theme: Theme): { fill?: string; color: string; bold: boolean; line?: string; under?: string } {
  const tone = colorIn(theme, item.tone ?? 'a1');
  const { bg, text } = theme.colors;
  const head = Boolean(item.header) && r === 0;
  const look = item.look ?? 'banded';
  const line = mixed(bg, text, 0.22);
  if (look === 'minimal') return { color: text, bold: head, under: head ? tone : line };
  if (look === 'plain') return { color: text, bold: head, line };
  if (head) return { fill: tone, color: readableOn(theme, tone), bold: true, ...(look === 'grid' ? { line } : {}) };
  if (look === 'grid') return { color: text, bold: false, line };
  return { fill: mixed(bg, tone, (r - (item.header ? 1 : 0)) % 2 ? 0.05 : 0.14), color: text, bold: false };
}
export const CELL_INSET = 14;
function tableInto(root: HTMLElement, ctx: RenderContext, item: TableItem) {
  const { theme } = ctx.deck;
  const table = el('table', { 'border-collapse': 'collapse', 'table-layout': 'fixed', width: `${item.w}px`, height: `${item.h}px`, 'border-spacing': 0 }, 'ds-table');
  const cols = document.createElement('colgroup');
  cols.append(...item.cols.map((w) => el('col', { width: `${w}px` })));
  const rows = document.createElement('tbody');
  item.cells.forEach((row, r) => {
    const tr = el('tr', { height: `${item.rows[r]}px` });
    row.forEach((cell, c) => {
      if (cell.hidden) return;
      const look = cellLook(item, r, theme);
      const td = el('td', {
        padding: `${CELL_INSET * 0.6}px ${CELL_INSET}px`, 'vertical-align': cell.text.valign ?? 'middle', background: cell.fill ? fillCss(cell.fill, theme) : look.fill,
        border: look.line ? `2px solid ${look.line}` : undefined, 'border-bottom': look.under ? `${item.header && r === 0 ? 5 : 2}px solid ${look.under}` : undefined, overflow: 'hidden',
      });
      if (cell.cs) td.setAttribute('colspan', String(cell.cs));
      if (cell.rs) td.setAttribute('rowspan', String(cell.rs));
      td.dataset.cell = `${r}:${c}`;
      td.append(cellFlow(cell.text, theme, look));
      tr.append(td);
    });
    rows.append(tr);
  });
  table.append(cols, rows);
  root.append(table);
  if (item.shadow) root.style.filter = shadowCss(item, theme)!;
}
export const cellText = (text: TextBody, look: ReturnType<typeof cellLook>): TextBody => ({ ...text, style: { size: 28, color: look.color, lh: 115, ...(look.bold ? { b: true } : {}), ...text.style } });
function cellFlow(text: TextBody, theme: Theme, look: ReturnType<typeof cellLook>): HTMLElement {
  const flow = textElement(cellText(text, look), theme, { x: 0, y: 0, w: 0, h: 0 }).firstElementChild as HTMLElement;
  return flow;
}

const PLAY = '<path d="M-26 -34L38 0L-26 34Z" fill="#ffffff"/>';
function mediaInto(root: HTMLElement, ctx: RenderContext, item: MediaItem) {
  const { w, h } = item;
  const name = item.name || { video: 'Video', audio: 'Audio', youtube: 'YouTube video' }[item.kind];
  const card = () => {
    const scale = Math.min(2.4, Math.min(w, h) / 220);
    root.append(svg(w, h, `<rect width="${w}" height="${h}" rx="${item.kind === 'audio' ? Math.min(h / 2, 40) : 0}" fill="#20242c"/>${item.poster ? '' : `<text x="${w / 2}" y="${h - Math.max(18, h * 0.08)}" text-anchor="middle" fill="#ffffff" opacity="0.8" font-family="sans-serif" font-size="${Math.max(16, Math.min(30, w / 24))}">${h > 160 ? escapeXml(name.slice(0, 60)) : ''}</text>`}`));
    if (item.poster) {
      const image = el('img', { position: 'absolute', inset: 0, width: '100%', height: '100%', 'object-fit': 'cover' }) as HTMLImageElement;
      image.alt = '';
      loadInto(ctx, item.poster, (url) => { image.src = url; if (ctx.wait) ctx.wait(image.decode().catch(() => {})); });
      root.append(image);
    }
    root.append(svg(w, h, `<g transform="translate(${w / 2} ${h / 2}) scale(${scale})"><circle r="60" fill="#000000" opacity="0.55"/>${PLAY}</g>`));
  };
  root.setAttribute('aria-label', item.alt || name);
  if (ctx.mode !== 'play') { card(); return; }
  if (item.kind === 'youtube') {
    // Nothing is asked of YouTube until someone presses play.
    card();
    root.dataset.youtube = item.video!;
    root.style.cursor = 'pointer';
    root.setAttribute('role', 'button');
    root.tabIndex = 0;
    return;
  }
  const media = document.createElement(item.kind);
  media.controls = true;
  media.preload = 'metadata';
  media.loop = Boolean(item.loop);
  media.muted = Boolean(item.mute);
  if (media instanceof HTMLVideoElement) { media.playsInline = true; if (item.poster) loadInto(ctx, item.poster, (url) => { media.poster = url; }); }
  media.style.cssText = css({ position: 'absolute', inset: 0, width: '100%', height: '100%', background: item.kind === 'video' ? '#000000' : undefined });
  media.dataset.media = '';
  const [from, to] = [(item.from ?? 0) / 1000, item.to ? item.to / 1000 : undefined];
  void ctx.url(item.blob!, 'file').then((url) => { if (url) media.src = from || to ? `${url}#t=${from}${to ? `,${to}` : ''}` : url; });
  if (item.auto) media.dataset.auto = '';
  root.append(media);
}

const chartInto = (root: HTMLElement, ctx: RenderContext, item: ChartItem) => {
  const { theme } = ctx.deck;
  const picture = svg(item.w, item.h, chartSvg(item, theme), { 'font-family': fontStack(theme.body), 'pointer-events': ctx.mode === 'play' ? 'auto' : 'none', filter: shadowCss(item, theme) });
  picture.setAttribute('role', 'img');
  picture.setAttribute('aria-label', chartSummary(item));
  root.append(picture);
};
const diagramInto = (root: HTMLElement, ctx: RenderContext, item: DiagramItem) => {
  for (const part of diagramParts(item, ctx.deck.theme)) {
    const element = renderItem(ctx, part);
    delete element.dataset.id;
    element.classList.replace('ds-item', 'ds-part');
    root.append(element);
  }
};

export function renderItem(ctx: RenderContext, given: Item, layout?: Layout): HTMLElement {
  const item = given.ph ? resolved(ctx.deck, layout, given) : given;
  const root = el('div', {
    position: 'absolute', left: `${item.x}px`, top: `${item.y}px`, width: `${item.w}px`, height: `${item.h}px`,
    transform: item.rot && item.type !== 'line' ? `rotate(${item.rot}deg)` : undefined, opacity: item.alpha === undefined ? undefined : item.alpha / 100,
  }, 'ds-item');
  root.dataset.id = item.id;
  root.dataset.type = item.type;
  if (item.link) root.dataset.link = item.link;
  if (item.alt && item.type !== 'image') { root.setAttribute('role', 'img'); root.setAttribute('aria-label', item.alt); }
  switch (item.type) {
    case 'shape': shapeInto(root, ctx, item); break;
    case 'image': imageInto(root, ctx, item); break;
    case 'line': root.append(svg(item.w, item.h, lineMarkup(item, ctx.deck.theme), { filter: shadowCss(item, ctx.deck.theme) })); root.style.pointerEvents = 'none'; break;
    case 'draw': drawInto(root, ctx, item); root.style.pointerEvents = 'none'; break;
    case 'table': tableInto(root, ctx, item); break;
    case 'chart': chartInto(root, ctx, item); break;
    case 'diagram': diagramInto(root, ctx, item); break;
    case 'media': mediaInto(root, ctx, item); break;
    default:
  }
  return root;
}

// --- Slides ---
const FIXED = ['num', 'date', 'footer'] as const;
export const longDate = (now = new Date()) => now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
// What's behind a slide's own things: the master's, the layout's, and the
// number, date and footer.
export function backItems(deck: Deck, slide: Pick<Slide, 'layout' | 'hideMaster'>, number?: number, today = longDate()): Item[] {
  const layout = layoutOf(deck, slide);
  const hidden = slide.hideMaster || layout?.hideMaster;
  const items = [...(hidden ? [] : deck.master.items), ...(layout?.items ?? [])].filter((item) => !item.ph);
  const { footer } = deck;
  if (!footer || hidden || (footer.skipTitle && ['title', 'section'].includes(layout?.id ?? ''))) return items;
  const words = { num: footer.num && number ? String(number) : '', date: footer.date ? today : '', footer: footer.text ?? '' };
  for (const type of FIXED) {
    if (!words[type]) continue;
    const holder = [...(layout?.items ?? []), ...deck.master.items].find((item): item is ShapeItem => item.type === 'shape' && item.ph?.type === type);
    if (!holder) continue;
    const { ph: _ph, ...plain } = resolved(deck, layout, holder);
    items.push({ ...plain, id: `foot-${type}`, text: { ...plain.text, paras: [para(words[type])] } });
  }
  return items;
}
export const slideFill = (deck: Deck, slide: Pick<Slide, 'layout' | 'bg'>): Fill => slide.bg ?? layoutOf(deck, slide)?.bg ?? deck.master.bg;

// A highlighter darkens what's under it, which on a dark slide would hide it.
function onDark(theme: Theme, fill: Fill): boolean {
  if (fill.type === 'image') return false;
  const back = fill.type === 'solid' ? colorIn(theme, fill.color) : fill.type === 'pattern' ? colorIn(theme, fill.back) : mixed(colorIn(theme, fill.from), colorIn(theme, fill.to), 0.5);
  return luminance(back) < 0.18;
}

function stage(ctx: RenderContext, fill: Fill): HTMLElement {
  const { size, theme } = ctx.deck;
  const root = el('div', { position: 'relative', width: `${size.w}px`, height: `${size.h}px`, overflow: 'hidden', background: theme.colors.bg, color: theme.colors.text, 'text-align': 'left', 'font-kerning': 'normal' }, 'ds-slide');
  root.style.setProperty('--marker', onDark(theme, fill) ? 'screen' : 'multiply');
  const painted = paint(fill, theme);
  const back = svg(size.w, size.h, `<defs>${painted.defs}</defs><rect width="${size.w}" height="${size.h}" ${painted.attrs}/>`);
  back.classList.add('ds-back');
  setImage(ctx, back, painted);
  root.append(back);
  return root;
}
const layer = (name: string) => el('div', { position: 'absolute', inset: 0 }, `ds-layer ds-layer--${name}`);

export function renderSlide(ctx: RenderContext, slide: Slide): HTMLElement {
  const root = stage(ctx, slideFill(ctx.deck, slide));
  root.dataset.slide = slide.id;
  const layout = layoutOf(ctx.deck, slide);
  const back = layer('back');
  back.append(...backItems(ctx.deck, slide, ctx.number, ctx.today).map((item) => { const element = renderItem(ctx, item); delete element.dataset.id; element.classList.replace('ds-item', 'ds-fixed'); element.style.pointerEvents = 'none'; return element; }));
  const own = layer('own');
  own.append(...slide.items.filter((item) => ctx.mode === 'edit' || !isBlankHolder(item) || (ctx.spaces && item.ph?.type === 'picture')).map((item) => renderItem(ctx, item, layout)));
  root.append(back, own);
  return root;
}
const isBlankHolder = (item: Item) => item.type === 'shape' && Boolean(item.ph) && isEmptyText(item.text) && !item.fill && !item.line;

// A layout or the master, with its placeholders showing what they're for.
export function renderLayout(ctx: RenderContext, layout: Layout | undefined): HTMLElement {
  const { deck } = ctx;
  const root = stage(ctx, layout?.bg ?? deck.master.bg);
  const names: Record<string, string> = { title: 'Title', subtitle: 'Subtitle', body: 'Text', picture: 'Picture', num: '#', date: 'Date', footer: 'Footer' };
  if (layout && !layout.hideMaster) {
    const back = layer('back');
    back.append(...deck.master.items.filter((item) => !item.ph).map((item) => { const element = renderItem(ctx, item); delete element.dataset.id; element.classList.replace('ds-item', 'ds-fixed'); element.style.pointerEvents = 'none'; return element; }));
    root.append(back);
  }
  const own = layer('own');
  own.append(...(layout ?? deck.master).items.map((item) => {
    if (item.type !== 'shape' || !item.ph) return renderItem(ctx, item);
    // Too small to read, they're blocks: the title's darker.
    if (ctx.mode === 'thumb') return el('div', { position: 'absolute', left: `${item.x}px`, top: `${item.y}px`, width: `${item.w}px`, height: `${item.h}px`, 'border-radius': '8px', background: mixed(deck.theme.colors.bg, deck.theme.colors.text, item.ph.type === 'title' ? 0.32 : 0.14) }, 'ds-hint');
    const named = isEmptyText(item.text) ? { ...item, text: { ...item.text, paras: [para(names[item.ph.type])] } } : item;
    // Follows the master's, as it will on a slide.
    const element = renderItem(ctx, named, undefined);
    if (!item.line && !item.fill) element.append(el('div', { position: 'absolute', inset: 0, outline: `2px dashed ${mixed(deck.theme.colors.bg, deck.theme.colors.text, 0.4)}`, 'pointer-events': 'none' }, 'ds-hint'));
    return element;
  }));
  root.append(own);
  return root;
}

// Puts a slide in a box of a given width: the box has the size it's seen at.
export function scaleTo(slide: HTMLElement, width: number, size: { w: number; h: number }): HTMLElement {
  const box = el('div', { position: 'relative', width: `${width}px`, height: `${(width * size.h) / size.w}px`, overflow: 'hidden' }, 'ds-frame');
  slide.style.transformOrigin = '0 0';
  slide.style.transform = `scale(${width / size.w})`;
  slide.style.position = 'absolute';
  slide.style.left = '0';
  slide.style.top = '0';
  box.append(slide);
  return box;
}

export const colorCss = (theme: Theme, color: Color | undefined) => (color ? colorIn(theme, color) : '');
export { samePlaceholder, segmentsOf };
