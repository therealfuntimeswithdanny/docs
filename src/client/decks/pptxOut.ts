import { strToU8, zipSync } from 'fflate';
import { escapeXml } from '../sheets/xml.ts';
import { workbookToXlsx } from '../sheets/xlsx.ts';
import { addr } from '../sheets/model.ts';
import { numberIn, seriesColor, signsOf } from './charts.ts';
import { diagramToItems } from './diagrams.ts';
import { adjOf, geomOf, lineShape, type Segment, segmentsOf, shapePath, strokePath, textBox } from './geom.ts';
import {
  type Blob, type ChartItem, type Color, colorIn, type Deck, EMU_PER_UNIT, type Fill, type Item, isEmptyText, type Layout, layoutOf, lineEnds, type LineItem, type MediaItem, newId, type Placeholder,
  pointsOf, resolved, type RunStyle, type ShapeItem, type Slide, type Stroke, type TableItem, type TextBody, THEME_COLORS, turned, unionOf,
} from './model.ts';
import { animationsXml, transitionXml } from './pptxMotion.ts';
import { backItems, CELL_INSET, cellLook, cellText } from './render.ts';

// Writes a presentation as a PowerPoint file. What PowerPoint has is written as
// that, so it can be edited there: placeholders, themes, layouts, native charts
// with their data, tables, connectors, transitions and animations. A diagram is
// a group of shapes, and a shape PowerPoint doesn't know is a freeform.

export type FileBytes = { bytes: Uint8Array; ext: string; type: string };
export type OutOptions = {
  title: string;
  // A file's contents, in a format PowerPoint can show.
  file: (blob: Blob) => Promise<FileBytes | undefined>;
  // How much smaller text was made to fit its box, by slide and item.
  fit?: (slide: string, item: string) => number | undefined;
};

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument';
const emu = (units: number) => Math.round(units * EMU_PER_UNIT);
const attrs = (list: Record<string, string | number | boolean | undefined>) => Object.entries(list).map(([key, value]) => (value === undefined || value === false ? '' : ` ${key}="${escapeXml(String(value === true ? 1 : value))}"`)).join('');

// Which of PowerPoint's connection points is each side's, for the shapes whose
// points are known. Others are joined to by place only.
const FOUR = [0, 3, 2, 1];
const SITES: Record<string, number[]> = { rect: FOUR, roundRect: FOUR, pill: FOUR, diamond: FOUR, flowProcess: FOUR, flowDecision: FOUR, note: FOUR, ellipse: [0, 6, 4, 2], flowLink: [0, 6, 4, 2] };

const IDX: Record<string, number> = { subtitle: 30, body: 10, picture: 50, date: 100, footer: 101, num: 102 };
const PH_TYPE: Record<string, string> = { title: 'title', subtitle: 'subTitle', picture: 'pic', date: 'dt', footer: 'ftr', num: 'sldNum' };
const phXml = (ph: Placeholder) => `<p:ph${attrs({ type: PH_TYPE[ph.type], sz: ['date', 'footer', 'num'].includes(ph.type) ? 'quarter' : undefined, idx: ph.type === 'title' ? undefined : IDX[ph.type] + (ph.i ?? 0) })}/>`;

// One part of the file with what it links to.
class Part {
  path: string;
  rels: string[] = [];
  constructor(path: string) { this.path = path; }
  link(type: string, target: string, external = false): string {
    const known = this.rels.findIndex((rel) => rel.includes(` Type="${type}" Target="${escapeXml(target)}"`));
    if (known >= 0) return `rId${known + 1}`;
    this.rels.push(`<Relationship Id="rId${this.rels.length + 1}" Type="${type}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ''}/>`);
    return `rId${this.rels.length}`;
  }
}

const SCHEME: Record<string, string> = { bg: 'bg1', text: 'tx1', bg2: 'bg2', text2: 'tx2', a1: 'accent1', a2: 'accent2', a3: 'accent3', a4: 'accent4', a5: 'accent5', a6: 'accent6', link: 'hlink' };
function colorXml(color: Color, alpha = 100): string {
  const more = alpha < 100 ? `<a:alpha val="${Math.round(alpha * 1000)}"/>` : '';
  return color.startsWith('#') ? `<a:srgbClr val="${color.slice(1).toUpperCase()}">${more}</a:srgbClr>` : `<a:schemeClr val="${SCHEME[color] ?? 'tx1'}">${more}</a:schemeClr>`;
}
const solid = (color: Color, alpha = 100) => `<a:solidFill>${colorXml(color, alpha)}</a:solidFill>`;
const PATTERN = { dots: 'pct20', grid: 'lgGrid', lines: 'dkHorz', diagonal: 'wdUpDiag', cross: 'cross', waves: 'wave', checks: 'lgCheck' };
const DASH = { solid: 'solid', dash: 'dash', dot: 'sysDot', dashdot: 'dashDot' };
const HEADS: Record<string, string> = { arrow: 'arrow', triangle: 'triangle', circle: 'oval', diamond: 'diamond' };

// A path in whole numbers, a hundredth of a unit each.
const FINE = 100;
function pathXml(segments: Segment[], w: number, h: number, more = ''): string {
  const pt = (x: number, y: number) => `<a:pt x="${Math.round(x * FINE)}" y="${Math.round(y * FINE)}"/>`;
  const steps = segments.map(({ c, p }) => {
    if (c === 'Z') return '<a:close/>';
    const points = Array.from({ length: p.length / 2 }, (_, i) => pt(p[i * 2], p[i * 2 + 1])).join('');
    return { M: `<a:moveTo>${points}</a:moveTo>`, L: `<a:lnTo>${points}</a:lnTo>`, C: `<a:cubicBezTo>${points}</a:cubicBezTo>`, Q: `<a:quadBezTo>${points}</a:quadBezTo>` }[c];
  }).join('');
  return `<a:pathLst><a:path w="${Math.max(1, Math.round(w * FINE))}" h="${Math.max(1, Math.round(h * FINE))}"${more}>${steps}</a:path></a:pathLst>`;
}
const customXml = (segments: Segment[], w: number, h: number, text?: { x: number; y: number; w: number; h: number }, more = '') => {
  const part = (value: number, of: number) => Math.round((value / Math.max(1, of)) * 1000);
  const guides = text ? `<a:gdLst><a:gd name="tl" fmla="*/ w ${part(text.x, w)} 1000"/><a:gd name="tt" fmla="*/ h ${part(text.y, h)} 1000"/><a:gd name="tr" fmla="*/ w ${part(text.x + text.w, w)} 1000"/><a:gd name="tb" fmla="*/ h ${part(text.y + text.h, h)} 1000"/></a:gdLst>` : '<a:gdLst/>';
  return `<a:custGeom><a:avLst/>${guides}<a:ahLst/><a:cxnLst/><a:rect ${text ? 'l="tl" t="tt" r="tr" b="tb"' : 'l="0" t="0" r="r" b="b"'}/>${pathXml(segments, w, h, more)}</a:custGeom>`;
};

const PNG_DOT = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAFklEQVR4nGNUUNFhIAUwkaR6VMPQ0QAAI/wAZfm6IsEAAAAASUVORK5CYII=';
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function deckToPptx(deck: Deck, options: OutOptions): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const types: string[] = [];
  const exts = new Map<string, string>([['rels', 'application/vnd.openxmlformats-package.relationships+xml'], ['xml', 'application/xml']]);
  const { theme } = deck;
  const save = (part: Part, xml: string, type?: string) => {
    files[part.path] = strToU8(HEAD + xml);
    if (type) types.push(`<Override PartName="/${part.path}" ContentType="${type}"/>`);
    if (part.rels.length) {
      const at = part.path.lastIndexOf('/');
      files[`${part.path.slice(0, at)}/_rels/${part.path.slice(at + 1)}.rels`] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${part.rels.join('')}</Relationships>`);
    }
  };

  // --- Pictures, videos and sounds ---
  const media = new Map<string, Promise<string | undefined>>();
  let mediaCount = 0;
  const mediaPath = (blob: Blob): Promise<string | undefined> => {
    const key = blob.ref.$link;
    if (!media.has(key)) {
      media.set(key, options.file(blob).then((file) => {
        if (!file) return undefined;
        const path = `media/file${mediaCount += 1}.${file.ext}`;
        files[`ppt/${path}`] = file.bytes;
        exts.set(file.ext, file.type);
        return `../${path}`;
      }, () => undefined));
    }
    return media.get(key)!;
  };
  const posterPath = () => { files['ppt/media/poster.png'] ??= fromBase64(PNG_DOT); exts.set('png', 'image/png'); return '../media/poster.png'; };

  // --- Slides' names, for links between them ---
  const slideFile = (id: string) => { const i = deck.slides.findIndex((s) => s.id === id); return i < 0 ? undefined : `slide${i + 1}.xml`; };
  const JUMPS: Record<string, string> = { '#next': 'nextslide', '#prev': 'previousslide', '#first': 'firstslide', '#last': 'lastslide', '#end': 'endshow' };
  const linkXml = (part: Part, link: string | undefined, ownColor = false): string => {
    if (!link) return '';
    if (JUMPS[link]) return `<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=${JUMPS[link]}"/>`;
    if (link.startsWith('#')) {
      const file = slideFile(link.slice('#slide:'.length));
      return file ? `<a:hlinkClick r:id="${part.link(`${REL}/slide`, file)}" action="ppaction://hlinksldjump"/>` : '';
    }
    const id = part.link(`${REL}/hyperlink`, link, true);
    return ownColor ? `<a:hlinkClick r:id="${id}"><a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst></a:hlinkClick>` : `<a:hlinkClick r:id="${id}"/>`;
  };

  // --- Fills and lines ---
  const fillXml = async (part: Part, fill: Fill | undefined, alpha = 100): Promise<string> => {
    if (!fill) return '<a:noFill/>';
    if (fill.type === 'solid') return solid(fill.color, ((fill.alpha ?? 100) * alpha) / 100);
    if (fill.type === 'gradient') {
      const stops = `<a:gsLst><a:gs pos="0">${colorXml(fill.from, alpha)}</a:gs><a:gs pos="100000">${colorXml(fill.to, alpha)}</a:gs></a:gsLst>`;
      return `<a:gradFill rotWithShape="1">${stops}${fill.radial ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${fill.angle * 60000}" scaled="0"/>`}</a:gradFill>`;
    }
    if (fill.type === 'pattern') return `<a:pattFill prst="${PATTERN[fill.pattern]}"><a:fgClr>${colorXml(fill.color, alpha)}</a:fgClr><a:bgClr>${colorXml(fill.back, alpha)}</a:bgClr></a:pattFill>`;
    const path = await mediaPath(fill.blob);
    return path ? `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${part.link(`${REL}/image`, path)}"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>` : solid('bg2');
  };
  const strokeXml = (line: Stroke | undefined, alpha = 100, ends?: { start?: string; end?: string }, round = false): string => {
    if (!line) return '<a:ln><a:noFill/></a:ln>';
    const head = (tag: string, kind?: string) => (kind && HEADS[kind] ? `<a:${tag} type="${HEADS[kind]}" w="med" len="med"/>` : '');
    return `<a:ln w="${emu(line.w)}"${round ? ' cap="rnd"' : ''}>${solid(line.color, alpha)}${line.dash ? `<a:prstDash val="${DASH[line.dash]}"/>` : ''}${round ? '<a:round/>' : '<a:miter lim="800000"/>'}${head('headEnd', ends?.start)}${head('tailEnd', ends?.end)}</a:ln>`;
  };
  const shadowXml = (item: Item): string => {
    if (!item.shadow) return '';
    const { x, y, blur, color, alpha } = item.shadow;
    const angle = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    return `<a:effectLst><a:outerShdw blurRad="${emu(blur)}" dist="${emu(Math.hypot(x, y))}" dir="${Math.round(angle * 60000)}" algn="ctr" rotWithShape="0">${colorXml(color, alpha)}</a:outerShdw></a:effectLst>`;
  };
  const xfrm = (box: { x: number; y: number; w: number; h: number; rot?: number; flipH?: boolean; flipV?: boolean }, tag = 'a:xfrm') => (
    `<${tag}${attrs({ rot: box.rot ? Math.round(box.rot * 60000) : undefined, flipH: box.flipH, flipV: box.flipV })}><a:off x="${emu(box.x)}" y="${emu(box.y)}"/><a:ext cx="${emu(Math.max(0, box.w))}" cy="${emu(Math.max(0, box.h))}"/></${tag}>`);

  // --- Text ---
  const typeface = (font: string) => (font === '+heading' ? '+mj-lt' : font === '+body' ? '+mn-lt' : escapeXml(font));
  const runProps = (tag: string, run: RunStyle, part: Part | undefined, alpha = 100, inherit?: RunStyle): string => {
    const size = run.size === undefined ? undefined : Math.max(100, Math.round(run.size * 50));
    const color = run.color ?? (alpha < 100 ? inherit?.color ?? 'text' : undefined);
    const font = run.font === undefined ? '' : `<a:latin typeface="${typeface(run.font)}"/><a:cs typeface="${typeface(run.font).replace('-lt', '-cs')}"/>`;
    return `<a:${tag}${attrs({ lang: tag === 'defRPr' ? undefined : 'en-US', sz: size, b: run.b === undefined ? undefined : run.b ? '1' : '0', i: run.i ? '1' : undefined, u: run.u ? 'sng' : undefined, strike: run.s ? 'sngStrike' : undefined, baseline: run.pos === 'sup' ? 30000 : run.pos === 'sub' ? -25000 : undefined, dirty: tag === 'defRPr' ? undefined : '0' })}>${color ? solid(color, alpha) : ''}${run.hl ? `<a:highlight>${colorXml(run.hl)}</a:highlight>` : ''}${font}${part ? linkXml(part, run.link, Boolean(run.color)) : ''}</a:${tag}>`;
  };
  const NUMBERS = ['arabicPeriod', 'alphaLcPeriod', 'romanLcPeriod'];
  const MARKS = ['•', '◦', '▪'];
  type ParaLook = NonNullable<TextBody['style']> & { level?: number };
  // `look` is what's said here; `whole` that with what comes from the layout.
  const paraProps = (tag: string, look: ParaLook, whole: ParaLook, size: number): string => {
    const level = whole.level ?? 0;
    const list = whole.list === 'none' ? undefined : whole.list;
    const room = Math.round(1.25 * size * EMU_PER_UNIT);
    const listed = look.list !== undefined || tag !== 'pPr';
    const place = listed || (look.level && !whole.list);
    const spacing = (name: string, value: number | undefined) => (value === undefined ? '' : `<a:${name}><a:spcPts val="${Math.round(value * 50)}"/></a:${name}>`);
    const bullet = !listed ? '' : list === 'bullet' ? `<a:buFont typeface="Arial"/><a:buChar char="${MARKS[level % 3]}"/>` : list === 'number' ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="${NUMBERS[level % 3]}"/>` : '<a:buNone/>';
    return `<a:${tag}${attrs({ marL: place ? (level + (list ? 1 : 0)) * room : undefined, lvl: tag === 'pPr' && level ? level : undefined, indent: place ? (list ? -room : 0) : undefined, algn: look.align && { left: 'l', center: 'ctr', right: 'r', justify: 'just' }[look.align] })}>${look.lh === undefined ? '' : `<a:lnSpc><a:spcPct val="${Math.round((look.lh / 1.2) * 1000)}"/></a:lnSpc>`}${spacing('spcBef', look.before)}${spacing('spcAft', look.after)}${bullet}`;
  };
  const BASE: ParaLook = { size: 36, font: '+body', color: 'text', lh: 120, before: 0, after: 0, align: 'left', list: 'none' };
  const RUN_KEYS = ['b', 'i', 'u', 's', 'size', 'font', 'color', 'hl', 'link', 'pos'] as const;
  const PARA_KEYS = ['align', 'lh', 'before', 'after', 'list', 'level'] as const;
  const take = <K extends string>(from: object, keys: readonly K[]) => Object.fromEntries(keys.flatMap((key) => ((from as Record<string, unknown>)[key] === undefined ? [] : [[key, (from as Record<string, unknown>)[key]]]))) as Record<K, never>;
  // A list style: nine levels of the same look.
  const levels = (style: ParaLook, count = 9) => Array.from({ length: count }, (_, level) => `${paraProps(`lvl${level + 1}pPr`, style, { ...style, level }, style.size ?? 36)}${runProps('defRPr', take(style, RUN_KEYS), undefined)}</a:lvl${level + 1}pPr>`).join('');

  // `from`: what a placeholder gets by itself, so it isn't said again.
  const paragraphs = (part: Part, body: TextBody, { from, alpha = 100, field }: { from?: ParaLook; alpha?: number; field?: string } = {}): string => {
    const own: ParaLook = from ? body.style ?? {} : { ...BASE, ...body.style };
    const whole: ParaLook = { ...BASE, ...from, ...body.style };
    return body.paras.map((p) => {
      const look = { ...take(own, PARA_KEYS), ...take(p, PARA_KEYS) } as ParaLook;
      const size = p.runs[0]?.size ?? whole.size ?? 36;
      // The room beside a list follows the size of its words.
      if (!look.list && whole.list && whole.list !== 'none' && (p.runs[0]?.size || own.size)) look.list = (p.list ?? whole.list);
      const box = take(own, RUN_KEYS) as RunStyle;
      const props = `${paraProps('pPr', look, { ...whole, ...take(p, PARA_KEYS) } as ParaLook, size)}</a:pPr>`;
      const runs = p.runs.map(({ t, ...style }) => {
        const rPr = runProps('rPr', { ...box, ...style }, part, alpha, whole);
        if (field) return `<a:fld id="{${field === 'slidenum' ? 'B6F15528-21DE-4FAA-801E-634DDDAF4B2B' : '5BCAD085-E8A6-8845-BD4E-CB4CCA059FC4'}}" type="${field}">${rPr}<a:t>${escapeXml(t)}</a:t></a:fld>`;
        return t.split('\n').map((words, i) => `${i ? `<a:br>${rPr}</a:br>` : ''}${words ? `<a:r>${rPr}<a:t>${escapeXml(words)}</a:t></a:r>` : ''}`).join('');
      }).join('');
      return `<a:p>${props}${runs}${runProps('endParaRPr', p.runs.length ? take({ ...box, ...p.runs[p.runs.length - 1], link: undefined }, ['size', 'b', 'i', 'font']) as RunStyle : { ...box, link: undefined }, undefined)}</a:p>`;
    }).join('');
  };
  const bodyPr = (body: TextBody | undefined, fit: number | undefined, all: boolean, shape?: ShapeItem): string => {
    const inset = body?.inset ?? (all ? 12 : undefined);
    // PowerPoint keeps text out of a rounded rectangle's corners by itself.
    const corner = shape && ['roundRect', 'pill'].includes(shape.geom) ? Math.min(shape.w, shape.h) * 0.293 * (shape.geom === 'pill' ? 0.5 : adjOf(shape)) : 0;
    const kept = (value: number) => emu(Math.max(0, value - corner));
    const room = inset === undefined ? {} : { lIns: kept(inset), tIns: kept(inset * 0.6), rIns: kept(inset), bIns: kept(inset * 0.6) };
    const anchor = body?.valign ?? (all ? 'top' : undefined);
    const shrink = body?.fit === 'shrink' ? (fit && fit < 0.995 ? `<a:normAutofit fontScale="${Math.round(fit * 100000)}"/>` : '<a:normAutofit/>') : body?.fit === 'grow' ? '<a:spAutoFit/>' : all ? '<a:noAutofit/>' : fit && fit < 0.995 ? `<a:normAutofit fontScale="${Math.round(fit * 100000)}"/>` : '';
    // A shape upside down has its text that way too, unless that's turned back.
    return `<a:bodyPr${attrs({ rot: shape?.flipV ? 10800000 : undefined, vert: all ? 'horz' : undefined, wrap: all ? 'square' : undefined, ...room, rtlCol: all ? '0' : undefined, anchor: anchor && { top: 't', middle: 'ctr', bottom: 'b' }[anchor] })}>${shrink}</a:bodyPr>`;
  };

  // --- One slide, layout or master's things ---
  type Page = { part: Part; ids: Map<string, number>; count: number; slide?: Slide; layout?: Layout; kind: 'slide' | 'layout' | 'master' };
  const idFor = (page: Page, item: Item) => { const id = page.count += 1; page.ids.set(item.id, id); return id; };
  const LABEL: Record<string, string> = { shape: 'Shape', image: 'Picture', line: 'Line', draw: 'Drawing', table: 'Table', chart: 'Chart', diagram: 'Diagram', media: 'Video' };
  const nvPr = (page: Page, item: Item, named = '') => {
    const id = idFor(page, item);
    const link = linkXml(page.part, item.link);
    return `<p:cNvPr${attrs({ id, name: item.name || named || `${LABEL[item.type]} ${id}`, descr: item.alt })}${link ? `>${link}</p:cNvPr>` : '/>'}`;
  };
  const locks = (item: Item, tag: string, always = '') => (item.locked ? `<a:${tag}${always} noGrp="1" noMove="1" noResize="1"/>` : always ? `<a:${tag}${always}/>` : '');

  const geomXml = (item: ShapeItem | { type: 'image'; geom?: string; w: number; h: number; adj?: number }): string => {
    const geom = geomOf(item.geom);
    if (item.geom === 'custom' || (!geom.ppt && item.geom)) return customXml(segmentsOf(shapePath(item)), item.w, item.h, textBox(item));
    const values = geom.pptAdj?.to(adjOf(item), item.w, item.h) ?? [];
    return `<a:prstGeom prst="${geom.ppt ?? 'rect'}">${values.length ? `<a:avLst>${values.map(([name, value]) => `<a:gd name="${name}" fmla="val ${value}"/>`).join('')}</a:avLst>` : '<a:avLst/>'}</a:prstGeom>`;
  };
  // PowerPoint's box around a speech bubble leaves out its tail.
  const bubbleBox = (item: ShapeItem): ShapeItem => {
    if (!['speech', 'speechRound', 'speechOval'].includes(item.geom)) return item;
    const h = item.h / (1 + adjOf(item));
    const [cx, cy] = turned(item.x + item.w / 2, item.y + h / 2, item.x + item.w / 2, item.y + item.h / 2, item.rot ?? 0);
    return { ...item, x: cx - item.w / 2, y: cy - h / 2, h };
  };

  const shapeXml = async (page: Page, given: ShapeItem, field?: string): Promise<string> => {
    const { part, layout } = page;
    const whole = given.ph && page.kind !== 'master' ? resolved(deck, layout, given) : given;
    // On a slide a placeholder only says what it changes.
    const holder = given.ph;
    const alpha = given.alpha ?? 100;
    const text = given.text;
    const fromLayout = holder ? resolved(deck, page.kind === 'slide' ? layout : undefined, { ...given, text: { paras: [] } as TextBody }).text?.style : undefined;
    const box = bubbleBox(whole);
    const place = holder && given.inherit && page.kind === 'slide' ? '' : xfrm(box);
    const shape = holder && page.kind === 'slide' && !given.fill && !given.line && given.geom === 'rect' ? '' : `${geomXml(whole)}${holder && !whole.fill ? '' : await fillXml(part, whole.fill, alpha)}${holder && !whole.line ? '' : strokeXml(whole.line, alpha)}`;
    const style = holder && page.kind !== 'slide' ? { ...(page.kind === 'layout' ? {} : BASE), ...given.text?.style } as ParaLook : undefined;
    const list = style && (page.kind === 'layout' || Object.keys(style).length) ? `<a:lstStyle>${levels({ ...(page.kind === 'layout' ? take({ ...BASE, ...fromLayout, ...style }, [...PARA_KEYS, ...RUN_KEYS]) : style) } as ParaLook)}</a:lstStyle>` : '<a:lstStyle/>';
    const names: Record<string, string> = { title: 'Title', subtitle: 'Subtitle', body: 'Text', picture: 'Picture', date: 'Date', footer: 'Footer', num: 'Slide number' };
    const words = holder && page.kind !== 'slide' && isEmptyText(text) ? { ...text, style: undefined, paras: [{ runs: [{ t: { title: 'Click to add a title', subtitle: 'Click to add a subtitle', picture: 'Click the icon to add a picture', body: 'Click to add text', num: '‹#›', date: '', footer: '' }[holder.type] }] }] } : text ?? { paras: [{ runs: [] }] };
    const scale = page.slide && options.fit?.(page.slide.id, given.id);
    return `<p:sp><p:nvSpPr>${nvPr(page, given, holder ? names[holder.type] : '')}<p:cNvSpPr${!holder && text && !given.fill && !given.line && given.geom === 'rect' ? ' txBox="1"' : ''}>${locks(given, 'spLocks', holder ? ' noGrp="1"' : '').replace(' noGrp="1" noGrp="1"', ' noGrp="1"')}</p:cNvSpPr><p:nvPr>${holder ? phXml(holder) : ''}</p:nvPr></p:nvSpPr><p:spPr>${place}${shape}${shadowXml(given)}</p:spPr><p:txBody>${bodyPr(text, scale, !holder, whole)}${list}${paragraphs(part, words, { from: holder ? { ...fromLayout } : undefined, alpha, field: field ?? (holder?.type === 'num' && page.kind !== 'slide' ? 'slidenum' : undefined) })}</p:txBody></p:sp>`;
  };

  const pictureXml = async (page: Page, given: Extract<Item, { type: 'image' }>): Promise<string> => {
    const item = given.ph ? resolved(deck, page.layout, given) : given;
    const path = await mediaPath(item.blob);
    if (!path) return '';
    const effects = [
      item.alpha === undefined ? '' : `<a:alphaModFix amt="${item.alpha * 1000}"/>`,
      item.tint === 'sepia' ? '<a:duotone><a:srgbClr val="2B1D0E"/><a:srgbClr val="F4E3C6"/></a:duotone>' : '', item.tint === 'gray' ? '<a:grayscl/>' : '',
      item.bright || item.contrast ? `<a:lum${attrs({ bright: item.bright ? item.bright * 1000 : undefined, contrast: item.contrast ? item.contrast * 1000 : undefined })}/>` : '',
    ].join('');
    const { l, t, r, b } = item.crop ?? { l: 0, t: 0, r: 0, b: 0 };
    return `<p:pic><p:nvPicPr>${nvPr(page, given)}<p:cNvPicPr>${locks(item, 'picLocks', ' noChangeAspect="1"')}</p:cNvPicPr><p:nvPr>${item.ph ? phXml(item.ph) : ''}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${page.part.link(`${REL}/image`, path)}">${effects}</a:blip><a:srcRect${attrs({ l: l * 100 || undefined, t: t * 100 || undefined, r: r * 100 || undefined, b: b * 100 || undefined })}/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(item)}${geomXml({ type: 'image', geom: item.geom, w: item.w, h: item.h })}${item.line ? strokeXml(item.line) : ''}${shadowXml(item)}</p:spPr></p:pic>`;
  };

  const lineXml = (page: Page, item: LineItem, all: Item[], loose = false): string => {
    const [a, b] = lineEnds(item);
    const box = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
    const [right, down] = [b[0] >= a[0], b[1] >= a[1]];
    let place: Parameters<typeof xfrm>[0] = { ...box, flipH: !right, flipV: !down };
    // In a diagram a bent line is a drawing: other apps route those in groups differently.
    if (loose && item.kind === 'elbow') {
      const points = elbow(item);
      const path = points.map((p, i): Segment => ({ c: i ? 'L' : 'M', p: [...p] }));
      return `<p:sp><p:nvSpPr>${nvPr(page, item)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(box)}${customXml(path, box.w, box.h, undefined, ' fill="none"')}<a:noFill/>${strokeXml(item.line, item.alpha, item, true)}</p:spPr></p:sp>`;
    }
    let geom = '<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>';
    if (item.kind !== 'straight') {
      const upright = (side?: number) => (side === undefined ? undefined : side % 2 === 0);
      const first = upright(item.from?.side) ?? (upright(item.to?.side) ?? box.h > box.w);
      const last = upright(item.to?.side) ?? first;
      const { w, h } = box;
      // One that starts up or down is PowerPoint's own, turned a quarter.
      if (first) place = { x: box.x + (w - h) / 2, y: box.y + (h - w) / 2, w: h, h: w, rot: 90, flipH: !down, flipV: right };
      const name = item.kind === 'elbow' ? 'bentConnector' : 'curvedConnector';
      const points = item.kind === 'elbow' ? elbow(item) : [];
      // How far along the long way, and across, each bend is.
      const part = (value: number, from: number, to: number) => (Math.abs(to - from) < 0.5 ? 50000 : Math.round(((value - from) / (to - from)) * 100000));
      const [u, v] = first ? [1, 0] : [0, 1];
      const adj = points.length === 4 ? [part(points[1][u], a[u] - box[u ? 'y' : 'x'], b[u] - box[u ? 'y' : 'x'])]
        : points.length === 6 ? [part(points[1][u], points[0][u], points[5][u]), part(points[2][v], points[0][v], points[5][v]), part(points[4][u], points[0][u], points[5][u])] : [];
      const count = first !== last ? 2 : points.length === 6 ? 5 : 3;
      geom = `<a:prstGeom prst="${name}${count}">${adj.length ? `<a:avLst>${adj.map((value, i) => `<a:gd name="adj${i + 1}" fmla="val ${value}"/>`).join('')}</a:avLst>` : '<a:avLst/>'}</a:prstGeom>`;
    }
    const joined = (tag: string, anchor?: LineItem['from']) => {
      const target = anchor && all.find((one) => one.id === anchor.item);
      const id = target && page.ids.get(target.id);
      const sites = target?.type === 'image' || target?.type === 'media' ? FOUR : target?.type === 'shape' ? SITES[target.geom] : undefined;
      return id && sites ? `<a:${tag} id="${id}" idx="${sites[anchor!.side]}"/>` : '';
    };
    return `<p:cxnSp><p:nvCxnSpPr>${nvPr(page, item)}<p:cNvCxnSpPr>${item.locked ? '<a:cxnSpLocks noMove="1" noResize="1"/>' : ''}${joined('stCxn', item.from)}${joined('endCxn', item.to)}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(place)}${geom}${strokeXml(item.line, item.alpha, item, true)}${shadowXml(item)}</p:spPr></p:cxnSp>`;
  };

  const drawXml = (page: Page, item: Extract<Item, { type: 'draw' }>): string => {
    const segments = segmentsOf(strokePath(pointsOf(item.pts), item.w / item.vw, item.h / item.vh));
    return `<p:sp><p:nvSpPr>${nvPr(page, item)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(item)}${customXml(segments, item.w, item.h, undefined, ' fill="none"')}<a:noFill/>${strokeXml(item.line, ((item.alpha ?? 100) * (item.marker ? 42 : 100)) / 100, undefined, true)}${shadowXml(item)}</p:spPr></p:sp>`;
  };

  const frameXml = (page: Page, item: Item, uri: string, inside: string) => `<p:graphicFrame><p:nvGraphicFramePr>${nvPr(page, item)}<p:cNvGraphicFramePr>${locks(item, 'graphicFrameLocks', ' noGrp="1"').replace(' noGrp="1" noGrp="1"', ' noGrp="1"')}</p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrm({ x: item.x, y: item.y, w: item.w, h: item.h }, 'p:xfrm')}<a:graphic><a:graphicData uri="${uri}">${inside}</a:graphicData></a:graphic></p:graphicFrame>`;

  const tableXml = async (page: Page, item: TableItem): Promise<string> => {
    const rows: string[] = [];
    for (const [r, line] of item.cells.entries()) {
      const cells: string[] = [];
      for (const [c, cell] of line.entries()) {
        const look = cellLook(item, r, theme);
        // The cell that hides this one, for which way it was merged.
        const up = cell.hidden && item.cells.slice(0, r).some((above, y) => (above[c].rs ?? 1) > r - y || above.slice(0, c).some((one, x) => (one.rs ?? 1) > r - y && (one.cs ?? 1) > c - x));
        const left = cell.hidden && !line[c].cs && line.slice(0, c).some((one, x) => (one.cs ?? 1) > c - x) || (up && item.cells.slice(0, r).some((above, y) => above.slice(0, c).some((one, x) => (one.rs ?? 1) > r - y && (one.cs ?? 1) > c - x)));
        const edge = (tag: string, color: string | undefined, w = 2) => `<a:${tag} w="${color ? emu(w) : 0}">${color ? solid(color) : '<a:noFill/>'}</a:${tag}>`;
        const under = look.under ?? look.line;
        const edges = `${edge('lnL', look.line)}${edge('lnR', look.line)}${edge('lnT', look.line ?? (r ? cellLook(item, r - 1, theme).under : undefined))}${edge('lnB', under, look.under && item.header && r === 0 ? 5 : 2)}`;
        const fill = cell.fill ? await fillXml(page.part, cell.fill) : look.fill ? solid(look.fill) : '<a:noFill/>';
        const text = cell.hidden ? { paras: [{ runs: [] }] } : cell.text;
        cells.push(`<a:tc${attrs({ rowSpan: cell.rs, gridSpan: cell.cs, hMerge: left || undefined, vMerge: up || undefined })}><a:txBody><a:bodyPr/><a:lstStyle/>${paragraphs(page.part, cellText(text, look))}</a:txBody><a:tcPr${attrs({ marL: emu(CELL_INSET), marR: emu(CELL_INSET), marT: emu(CELL_INSET * 0.6), marB: emu(CELL_INSET * 0.6), anchor: { top: 't', middle: 'ctr', bottom: 'b' }[cell.text.valign ?? 'middle'] })}>${edges}${fill}</a:tcPr></a:tc>`);
      }
      rows.push(`<a:tr h="${emu(item.rows[r])}">${cells.join('')}</a:tr>`);
    }
    return frameXml(page, item, 'http://schemas.openxmlformats.org/drawingml/2006/table', `<a:tbl><a:tblPr${attrs({ firstRow: item.header, bandRow: (item.look ?? 'banded') === 'banded' })}><a:tableStyleId>{2D5ABB26-0587-4C30-8999-92F81FD0307C}</a:tableStyleId></a:tblPr><a:tblGrid>${item.cols.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>${rows.join('')}</a:tbl>`);
  };

  let charts = 0;
  const chartXml = (page: Page, item: ChartItem): string => {
    const n = charts += 1;
    const part = new Part(`ppt/charts/chart${n}.xml`);
    files[`ppt/embeddings/data${n}.xlsx`] = workbookToXlsx({ tabs: [{ id: 'data', name: 'Data', cells: Object.fromEntries([
      ...item.series.map((s, c) => [addr(0, c + 1), { v: s.name || `Series ${c + 1}` }]), ...item.cats.map((cat, r) => [addr(r + 1, 0), { v: cat }]),
      ...item.series.flatMap((s, c) => item.cats.map((_, r) => [addr(r + 1, c + 1), { v: numberIn(s.values[r] ?? '') === undefined ? '' : String(numberIn(s.values[r]!)) }])),
    ].filter(([, cell]) => (cell as { v: string }).v !== '')) }] }, 'Data');
    exts.set('xlsx', `${CT}.spreadsheetml.sheet`);
    const book = part.link(`${REL}/package`, `../embeddings/data${n}.xlsx`);
    save(part, chartPart(item, deck, book), `${CT}.drawingml.chart+xml`);
    return frameXml(page, item, 'http://schemas.openxmlformats.org/drawingml/2006/chart', `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${page.part.link(`${REL}/chart`, `../charts/chart${n}.xml`)}"/>`);
  };

  const mediaXml = async (page: Page, item: MediaItem): Promise<string> => {
    const poster = (item.poster && await mediaPath(item.poster)) || posterPath();
    const image = page.part.link(`${REL}/image`, poster);
    const path = item.blob && await mediaPath(item.blob);
    const shape = `<p:blipFill><a:blip r:embed="${image}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(item)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    if (item.kind === 'youtube' || !path) {
      // Its picture opens the video.
      const link = item.video ? `https://www.youtube.com/watch?v=${item.video}` : item.link;
      return `<p:pic><p:nvPicPr>${nvPr(page, { ...item, link, name: item.name || 'YouTube video' })}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>${shape}`;
    }
    const linked = page.part.link(`${REL}/${item.kind}`, path);
    const embedded = page.part.link('http://schemas.microsoft.com/office/2007/relationships/media', path);
    const trim = item.from || item.to ? `<p14:trim${attrs({ st: item.from })}/>` : '';
    return `<p:pic><p:nvPicPr>${nvPr(page, item).replace(/\/>$/, '><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr>')}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr><a:${item.kind}File r:link="${linked}"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${embedded}">${trim}</p14:media></p:ext></p:extLst></p:nvPr></p:nvPicPr>${shape}`;
  };

  const itemXml = async (page: Page, item: Item, all: Item[]): Promise<string> => {
    switch (item.type) {
      case 'shape': return shapeXml(page, item);
      case 'image': return pictureXml(page, item);
      case 'line': return lineXml(page, item, all);
      case 'draw': return drawXml(page, item);
      case 'table': return tableXml(page, item);
      case 'chart': return chartXml(page, item);
      case 'media': return mediaXml(page, item);
      case 'diagram': {
        const parts = diagramToItems(item, theme, newId).map((one) => ({ ...one, group: undefined }));
        const id = idFor(page, item);
        return groupXml(id, item.name || 'Diagram', item, await Promise.all(parts.map((one) => (one.type === 'line' ? Promise.resolve(lineXml(page, one, parts, true)) : itemXml(page, one, parts)))), item.alt);
      }
      default: return '';
    }
  };
  const groupXml = (id: number, name: string, box: { x: number; y: number; w: number; h: number; rot?: number }, inside: string[], alt?: string) => {
    const [x, y, cx, cy] = [emu(box.x), emu(box.y), emu(box.w), emu(box.h)];
    return `<p:grpSp><p:nvGrpSpPr><p:cNvPr${attrs({ id, name, descr: alt })}/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm${box.rot ? ` rot="${box.rot * 60000}"` : ''}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/><a:chOff x="${x}" y="${y}"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm></p:grpSpPr>${inside.join('')}</p:grpSp>`;
  };
  // Lines go in last, when what they hold on to has its number, but stay where they are.
  const itemsXml = async (page: Page, items: Item[]): Promise<string> => {
    const out = new Map<string, string>();
    for (const pass of [false, true]) for (const item of items) if ((item.type === 'line') === pass) out.set(item.id, await itemXml(page, item, items));
    // PowerPoint can't animate one thing in a group, so such a group is left apart.
    const moving = new Set((page.slide?.anims ?? []).map((anim) => items.find((item) => item.id === anim.item)?.group));
    const top = new Map(items.flatMap((item, i) => (item.group && !moving.has(item.group) ? [[item.group, i] as const] : [])));
    return items.map((item, i) => {
      if (!item.group || !top.has(item.group)) return out.get(item.id)!;
      if (top.get(item.group) !== i) return '';
      const members = items.filter((one) => one.group === item.group);
      return members.length < 2 ? out.get(item.id)! : groupXml(page.count += 1, `Group ${page.count}`, unionOf(members), members.map((one) => out.get(one.id)!));
    }).join('');
  };
  const treeXml = (inside: string) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inside}</p:spTree>`;
  const backXml = async (part: Part, fill: Fill | undefined) => (fill ? `<p:bg><p:bgPr>${(await fillXml(part, fill)).replace(' rotWithShape="1"', '')}<a:effectLst/></p:bgPr></p:bg>` : '');
  const page = (path: string, kind: Page['kind'], more: Partial<Page> = {}): Page => ({ part: new Part(path), ids: new Map(), count: 1, kind, ...more });

  // --- Master and layouts ---
  const master = page('ppt/slideMasters/slideMaster1.xml', 'master');
  const layoutIds = deck.layouts.map((_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${master.part.link(`${REL}/slideLayout`, `../slideLayouts/slideLayout${i + 1}.xml`)}"/>`).join('');
  master.part.link(`${REL}/theme`, '../theme/theme1.xml');
  const holders = deck.master.items.filter((item): item is ShapeItem => item.type === 'shape' && Boolean(item.ph));
  const masterHas = holders.filter((item) => ['title', 'body', 'date', 'footer', 'num'].includes(item.ph!.type));
  const styleOf = (type: string): ParaLook => ({ ...BASE, ...holders.find((item) => item.ph!.type === type)?.text?.style });
  const masterItems = await itemsXml(master, [...deck.master.items.filter((item) => !item.ph), ...masterHas]);
  save(master.part, `<p:sldMaster ${NS}><p:cSld>${await backXml(master.part, deck.master.bg)}${treeXml(masterItems.replace(/<p:ph idx="10"\/>/, '<p:ph type="body" idx="1"/>').replace(/<p:ph type="(dt|ftr|sldNum)" sz="quarter" idx="10(\d)"\/>/g, (_, type: string, n: string) => `<p:ph type="${type}" sz="quarter" idx="${Number(n) + 2}"/>`))}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${layoutIds}</p:sldLayoutIdLst><p:txStyles><p:titleStyle>${levels(styleOf('title'), 1)}</p:titleStyle><p:bodyStyle>${levels(styleOf('body'))}</p:bodyStyle><p:otherStyle>${levels(BASE)}</p:otherStyle></p:txStyles></p:sldMaster>`, `${CT}.presentationml.slideMaster+xml`);

  const LAYOUT_TYPES: Record<string, string> = { title: 'title', section: 'secHead', content: 'obj', two: 'twoObj', compare: 'twoTxTwoObj', heading: 'titleOnly', picture: 'picTx', blank: 'blank' };
  for (const [i, layout] of deck.layouts.entries()) {
    const one = page(`ppt/slideLayouts/slideLayout${i + 1}.xml`, 'layout', { layout });
    one.part.link(`${REL}/slideMaster`, '../slideMasters/slideMaster1.xml');
    const fixed = masterHas.filter((item) => ['date', 'footer', 'num'].includes(item.ph!.type) && !layout.items.some((own) => own.ph?.type === item.ph!.type));
    const inside = await itemsXml(one, [...layout.items, ...fixed]);
    save(one.part, `<p:sldLayout ${NS}${attrs({ type: LAYOUT_TYPES[layout.id], preserve: '1', userDrawn: LAYOUT_TYPES[layout.id] ? undefined : '1', showMasterSp: layout.hideMaster ? '0' : undefined })}><p:cSld name="${escapeXml(layout.name)}">${await backXml(one.part, layout.bg)}${treeXml(inside)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, `${CT}.presentationml.slideLayout+xml`);
  }

  // --- Slides ---
  const pres = new Part('ppt/presentation.xml');
  const masterRel = pres.link(`${REL}/slideMaster`, 'slideMasters/slideMaster1.xml');
  const withNotes = deck.slides.some((slide) => slide.notes);
  const slideIds: string[] = [];
  for (const [i, slide] of deck.slides.entries()) {
    const at = Math.max(0, deck.layouts.findIndex((l) => l.id === slide.layout));
    const layout = layoutOf(deck, slide);
    const one = page(`ppt/slides/slide${i + 1}.xml`, 'slide', { slide, layout });
    one.part.link(`${REL}/slideLayout`, `../slideLayouts/slideLayout${at + 1}.xml`);
    // The number, date and footer are the slide's own in PowerPoint.
    const feet = backItems(deck, slide, i + 1).filter((item): item is ShapeItem => item.type === 'shape' && item.id.startsWith('foot-'));
    const inside = await itemsXml(one, slide.items);
    const fixed = (await Promise.all(feet.map((item) => {
      const type = item.id.slice(5) as 'num' | 'date' | 'footer';
      return shapeXml(one, { ...item, text: { paras: item.text!.paras }, fill: undefined, line: undefined, geom: 'rect', ph: { type }, inherit: true }, type === 'num' ? 'slidenum' : type === 'date' ? 'datetime4' : undefined);
    }))).join('');
    const hidden = slide.hideMaster && !layout?.hideMaster;
    if (slide.notes) one.part.link(`${REL}/notesSlide`, `../notesSlides/notesSlide${i + 1}.xml`);
    const xml = `<p:sld ${NS}${attrs({ show: slide.hidden ? '0' : undefined, showMasterSp: hidden ? '0' : undefined })}><p:cSld>${await backXml(one.part, slide.bg)}${treeXml(inside + fixed)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transitionXml(slide)}${animationsXml(slide, one.ids, deck.size)}</p:sld>`;
    save(one.part, xml, `${CT}.presentationml.slide+xml`);
    slideIds.push(`<p:sldId id="${256 + i}" r:id="${pres.link(`${REL}/slide`, `slides/slide${i + 1}.xml`)}"/>`);
    if (slide.notes) {
      const notes = new Part(`ppt/notesSlides/notesSlide${i + 1}.xml`);
      notes.link(`${REL}/notesMaster`, '../notesMasters/notesMaster1.xml');
      notes.link(`${REL}/slide`, `../slides/slide${i + 1}.xml`);
      save(notes, `<p:notes ${NS}><p:cSld>${treeXml(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${slide.notes.split('\n').map((line) => `<a:p>${line ? `<a:r><a:rPr lang="en-US"/><a:t>${escapeXml(line)}</a:t></a:r>` : ''}</a:p>`).join('')}</p:txBody></p:sp>`)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`, `${CT}.presentationml.notesSlide+xml`);
    }
  }

  // --- What holds it all together ---
  const themeXml = (name: string) => {
    const color = (tag: string, key: string) => `<a:${tag}><a:srgbClr val="${colorIn(theme, key).slice(1).toUpperCase()}"/></a:${tag}>`;
    const font = (tag: string, face: string) => `<a:${tag}><a:latin typeface="${escapeXml(face)}"/><a:ea typeface=""/><a:cs typeface=""/></a:${tag}>`;
    const plain = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
    return `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${escapeXml(name)}"><a:themeElements><a:clrScheme name="${escapeXml(name)}">${color('dk1', 'text')}${color('lt1', 'bg')}${color('dk2', 'text2')}${color('lt2', 'bg2')}${THEME_COLORS.filter((key) => /^a\d$/.test(key)).map((key, i) => color(`accent${i + 1}`, key)).join('')}${color('hlink', 'link')}${color('folHlink', 'link')}</a:clrScheme><a:fontScheme name="${escapeXml(name)}">${font('majorFont', theme.heading)}${font('minorFont', theme.body)}</a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${plain.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map((w) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${plain}<a:prstDash val="solid"/></a:ln>`).join('')}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${plain.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
  };
  save(new Part('ppt/theme/theme1.xml'), themeXml(theme.name), `${CT}.theme+xml`);
  let notesList = '';
  if (withNotes) {
    const notes = new Part('ppt/notesMasters/notesMaster1.xml');
    notes.link(`${REL}/theme`, '../theme/theme2.xml');
    save(notes, `<p:notesMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${treeXml('<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Notes</a:t></a:r></a:p></p:txBody></p:sp>')}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`, `${CT}.presentationml.notesMaster+xml`);
    save(new Part('ppt/theme/theme2.xml'), themeXml('Notes'), `${CT}.theme+xml`);
    notesList = `<p:notesMasterIdLst><p:notesMasterId r:id="${pres.link(`${REL}/notesMaster`, 'notesMasters/notesMaster1.xml')}"/></p:notesMasterIdLst>`;
  }
  save(new Part('ppt/presProps.xml'), `<p:presentationPr ${NS}>${deck.loop ? '<p:showPr loop="1" showNarration="1"><p:present/><p:sldAll/></p:showPr>' : ''}</p:presentationPr>`, `${CT}.presentationml.presProps+xml`);
  save(new Part('ppt/tableStyles.xml'), '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{2D5ABB26-0587-4C30-8999-92F81FD0307C}"/>', `${CT}.presentationml.tableStyles+xml`);
  pres.link(`${REL}/presProps`, 'presProps.xml');
  pres.link(`${REL}/tableStyles`, 'tableStyles.xml');
  pres.link(`${REL}/theme`, 'theme/theme1.xml');
  save(pres, `<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${masterRel}"/></p:sldMasterIdLst>${notesList}<p:sldIdLst>${slideIds.join('')}</p:sldIdLst><p:sldSz cx="${emu(deck.size.w)}" cy="${emu(deck.size.h)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, `${CT}.presentationml.presentation.main+xml`);
  save(new Part('docProps/core.xml'), `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(options.title || 'Untitled presentation')}</dc:title></cp:coreProperties>`, 'application/vnd.openxmlformats-package.core-properties+xml');
  files['_rels/.rels'] = strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  files['[Content_Types].xml'] = strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${[...exts].map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`).join('')}${types.join('')}</Types>`);
  // PowerPoint looks for the list of types first. Pictures and videos are packed already.
  const { '[Content_Types].xml': first, ...rest } = files;
  return zipSync(Object.fromEntries([['[Content_Types].xml', first], ...Object.entries(rest).map(([path, bytes]) => [path, /\/media\//.test(path) ? [bytes, { level: 0 }] : bytes] as const)]) as Parameters<typeof zipSync>[0], { level: 6 });
}

const elbow = (item: LineItem) => lineShape(item).points;

// A chart PowerPoint can edit, with its data in a spreadsheet beside it.
function chartPart(item: ChartItem, deck: Deck, book: string): string {
  const { theme } = deck;
  const { kind, cats, series } = item;
  const { before, after } = signsOf(item);
  const numberFormat = before || after ? escapeXml(`${before ? `"${before}"` : ''}#,##0.##${after ? `"${after}"` : ''}`) : 'General';
  const text = (size: number, color = 'text2', bold = false) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}">${solid(color)}<a:latin typeface="+mn-lt"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const count = cats.length;
  const cells = (col: number, from = 2, to = count + 1) => { const letter = String.fromCharCode(65 + col); return `Data!$${letter}$${from}${to > from ? `:$${letter}$${to}` : ''}`; };
  const numbers = (values: Array<number | undefined>, ref: string) => `<c:numRef><c:f>${ref}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${values.length}"/>${values.map((v, i) => (v === undefined ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('')}</c:numCache></c:numRef>`;
  const words = (values: string[], ref: string) => `<c:strRef><c:f>${ref}</c:f><c:strCache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${escapeXml(v)}</c:v></c:pt>`).join('')}</c:strCache></c:strRef>`;
  const scheme = (i: number, own?: string) => own ?? (i < 6 ? `a${i + 1}` : seriesColor(theme, i));
  const round = kind === 'pie' || kind === 'donut';
  const lined = kind === 'line' || kind === 'scatter';
  const labels = item.labels ? `<c:dLbls>${`${round ? '' : `<c:numFmt formatCode="${numberFormat}" sourceLinked="0"/>`}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${text(1000, round ? 'bg' : 'text')}`}<c:showLegendKey val="0"/><c:showVal val="${round ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${round ? 1 : 0}"/><c:showBubbleSize val="0"/></c:dLbls>` : '';
  const each = (round ? series.slice(0, 1) : series).map((s, i) => {
    const values = cats.map((_, r) => numberIn(s.values[r] ?? ''));
    const color = scheme(i, s.color);
    const name = `<c:idx val="${i}"/><c:order val="${i}"/><c:tx>${words([s.name || `Series ${i + 1}`], cells(i + 1, 1, 1))}</c:tx>`;
    const look = kind === 'scatter' ? '<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr>' : lined ? `<c:spPr><a:ln w="${6 * EMU_PER_UNIT}" cap="rnd">${solid(color)}<a:round/></a:ln></c:spPr>` : round ? '' : `<c:spPr>${solid(color, kind === 'area' && !item.stacked ? 45 : 100)}</c:spPr>`;
    const mark = lined ? `<c:marker><c:symbol val="circle"/><c:size val="${kind === 'scatter' ? 9 : 7}"/><c:spPr>${solid(color)}<a:ln w="9525">${solid('bg')}</a:ln></c:spPr></c:marker>` : '';
    const slices = round ? cats.map((_, n) => `<c:dPt><c:idx val="${n}"/><c:bubble3D val="0"/><c:spPr>${solid(scheme(n))}<a:ln w="19050">${solid('bg')}</a:ln></c:spPr></c:dPt>`).join('') : '';
    if (kind === 'scatter') {
      const xs = cats.map((cat) => numberIn(cat));
      return `<c:ser>${name}${look}${mark}${labels}<c:xVal>${xs.every((x) => x !== undefined) ? numbers(xs, cells(0)) : words(cats, cells(0))}</c:xVal><c:yVal>${numbers(values, cells(i + 1))}</c:yVal><c:smooth val="0"/></c:ser>`;
    }
    const bar = kind === 'column' || kind === 'bar' ? '<c:invertIfNegative val="0"/>' : '';
    return `<c:ser>${name}${look}${bar}${mark}${slices}${labels}<c:cat>${words(cats, cells(0))}</c:cat><c:val>${numbers(values, cells(i + 1))}</c:val>${kind === 'line' ? `<c:smooth val="${item.smooth ? 1 : 0}"/>` : ''}</c:ser>`;
  }).join('');
  const axes = '<c:axId val="111111111"/><c:axId val="222222222"/>';
  const group = item.stacked ? 'stacked' : 'clustered';
  const plot = {
    column: `<c:barChart><c:barDir val="col"/><c:grouping val="${group}"/><c:varyColors val="0"/>${each}<c:gapWidth val="60"/>${item.stacked ? '<c:overlap val="100"/>' : ''}${axes}</c:barChart>`,
    bar: `<c:barChart><c:barDir val="bar"/><c:grouping val="${group}"/><c:varyColors val="0"/>${each}<c:gapWidth val="60"/>${item.stacked ? '<c:overlap val="100"/>' : ''}${axes}</c:barChart>`,
    line: `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${each}<c:marker val="1"/>${axes}</c:lineChart>`,
    area: `<c:areaChart><c:grouping val="${item.stacked ? 'stacked' : 'standard'}"/><c:varyColors val="0"/>${each}${axes}</c:areaChart>`,
    scatter: `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${each}${axes}</c:scatterChart>`,
    pie: `<c:pieChart><c:varyColors val="1"/>${each}<c:firstSliceAng val="0"/></c:pieChart>`,
    donut: `<c:doughnutChart><c:varyColors val="1"/>${each}<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`,
  }[kind];
  const rule = `<c:spPr><a:ln w="9525">${`<a:solidFill><a:schemeClr val="tx1"><a:alpha val="20000"/></a:schemeClr></a:solidFill>`}</a:ln></c:spPr>`;
  const flat = kind === 'bar';
  const catAxis = kind === 'scatter'
    ? `<c:valAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${rule}${text(1100)}<c:crossAx val="222222222"/><c:crosses val="autoZero"/></c:valAx>`
    : `<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="${flat ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${flat ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${rule}${text(1100)}<c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
  const valAxis = `<c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${flat ? 'b' : 'l'}"/><c:majorGridlines>${rule}</c:majorGridlines><c:numFmt formatCode="${numberFormat}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${text(1100)}<c:crossAx val="111111111"/><c:crosses val="${flat ? 'max' : 'autoZero'}"/>${kind === 'column' || kind === 'bar' ? '<c:crossBetween val="between"/>' : '<c:crossBetween val="midCat"/>'}</c:valAx>`;
  const title = item.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1500" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1500" b="1">${solid('text')}<a:latin typeface="+mn-lt"/></a:rPr><a:t>${escapeXml(item.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : '';
  return `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${title}<c:autoTitleDeleted val="${item.title ? 0 : 1}"/><c:plotArea><c:layout/>${plot}${round ? '' : `${catAxis}${valAxis}`}</c:plotArea>${item.legend ? `<c:legend><c:legendPos val="${round ? 'r' : 't'}"/><c:overlay val="0"/>${text(1200, 'text')}</c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:externalData r:id="${book}"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`;
}
