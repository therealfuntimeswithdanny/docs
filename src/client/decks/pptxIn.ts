import { strFromU8, unzipSync } from 'fflate';
import { cleanFont } from '../../shared/fonts.ts';
import { allText, child, children, find, parseXml, type XmlNode } from '../sheets/xml.ts';
import {
  type Anchor, type Anim, type Blob, type Cell, type ChartItem, type ChartKind, clamp, type Deck, deckFrom, EMU_PER_UNIT, type Fill, type Footer, type Item, type Layout, type LineItem, MAX_ITEMS, MAX_LAYOUTS, MAX_POINTS, MAX_SIDE, MAX_SLIDES, MAX_TABLE, newId, type Para,
  type Pattern, type Placeholder, type PlaceholderType, resolved, type Run, type RunStyle, type ShapeItem, type Slide, type Stroke, type TableItem, type TextBody, turned, type VAlign, youtubeId,
} from './model.ts';
import { animationsFrom, transitionFrom } from './pptxMotion.ts';
import { readColor, type ReadColor, readGeom } from './pptxShapes.ts';

// Opens a PowerPoint file as a deck: its theme, master, layouts and slides,
// with their text, shapes, pictures, tables, charts, videos, transitions,
// animations and notes. What's simplified on the way is told in `notes`.

type Upload = (bytes: Uint8Array, type: string, name: string) => Promise<unknown>;
const MAX_BYTES = 700 * 1024 * 1024;
const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', weba: 'audio/webm', aac: 'audio/aac', flac: 'audio/flac',
};
const u = (emu: string | number | undefined) => (Number(emu) || 0) / EMU_PER_UNIT;
// An attribute with a prefix, whatever the prefix is.
const rel = (node: XmlNode | undefined, name: string) => (node ? Object.entries(node.attrs).find(([key]) => key.endsWith(`:${name}`))?.[1] : undefined);
const anywhere = (node: XmlNode | undefined, name: string): XmlNode | undefined => {
  if (!node) return undefined;
  for (const one of node.children) { if (one.name === name) return one; const deeper = anywhere(one, name); if (deeper) return deeper; }
  return undefined;
};

type Rel = { type: string; target: string; external: boolean };
type Box = { x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean };
type Group = Box & { cx: number; cy: number; cw: number; ch: number; fill?: Fill };
type Look = {
  align?: Para['align']; lh?: number; lhPts?: number; before?: number; beforePct?: number; after?: number; afterPct?: number; list?: Para['list']; marL?: number;
  b?: boolean; i?: boolean; u?: boolean; s?: boolean; size?: number; font?: string; color?: string; hl?: string; pos?: 'sup' | 'sub' | 'none'; caps?: boolean;
};
type Scheme = (name: string) => { color: string; hex: string } | undefined;
type Theme = { colors: Record<string, string>; heading: string; body: string; format?: XmlNode };
type Holder = { type: PlaceholderType; own: string; idx?: string; node: XmlNode; box?: Box; i: number };
type Page = {
  path: string; rels: Map<string, Rel>; theme: Theme; scheme: Scheme; main: boolean; number?: number;
  // Where a placeholder here gets its look from, nearest first.
  above: Holder[][]; styles?: XmlNode;
};

const BASE = { size: 36, font: '+body', color: 'text', lh: 120, before: 0, after: 0, align: 'left', list: 'none', b: false } as const;
const PH: Record<string, PlaceholderType> = { title: 'title', ctrTitle: 'title', subTitle: 'subtitle', pic: 'picture', dt: 'date', ftr: 'footer', sldNum: 'num' };
const FIXED = ['date', 'footer', 'num'];
const PATTERN = (name: string): Pattern => (/grid/i.test(name) ? 'grid' : /horz|narHorz/i.test(name) ? 'lines' : /diag|brick/i.test(name) ? 'diagonal' : /cross|trellis|plaid|weave/i.test(name) ? 'cross' : /wave|zigZag|sphere|shingle/i.test(name) ? 'waves' : /check|diamond/i.test(name) ? 'checks' : /vert/i.test(name) ? 'lines' : 'dots');
const DASH = (name: string): Stroke['dash'] => (/dashdot/i.test(name) ? 'dashdot' : /dot/i.test(name) ? 'dot' : /dash/i.test(name) ? 'dash' : undefined);
const END: Record<string, LineItem['end']> = { triangle: 'triangle', stealth: 'triangle', arrow: 'arrow', oval: 'circle', diamond: 'diamond' };
// Which side each of a shape's connection points is, where that's known.
const SIDE4 = [0, 3, 2, 1] as const;
const siteSide = (prst: string, idx: number): Anchor['side'] | undefined => {
  if (['rect', 'roundRect', 'diamond', 'flowChartProcess', 'flowChartDecision', 'flowChartAlternateProcess', 'flowChartTerminator', 'foldedCorner', 'plaque'].includes(prst)) return SIDE4[idx];
  if (['ellipse', 'flowChartConnector'].includes(prst)) return ({ 0: 0, 2: 3, 4: 2, 6: 1 } as Record<number, Anchor['side']>)[idx];
  return undefined;
};

const SAID = {
  transition: 'Some transitions became the nearest one here', animation: 'Some animations became a simpler one', trigger: 'Animations that start by pressing something were left out', shape: 'Some shapes became the nearest one here', art: 'SmartArt became ordinary shapes',
  chart: 'Some charts became a simpler kind', noChart: 'Some charts could not be read and were left out', chart3d: '3-D charts became flat ones', picture: 'Pictures over 20 MB, or in a format browsers can’t show (EMF, WMF or TIFF), are gray boxes', recolor: 'Some pictures lost their recoloring',
  media: 'Some videos or sounds could not be added', object: 'Embedded files became pictures of them', sideways: 'Text that ran down or up its box now runs across', equation: 'Equations became plain text', gradient: 'Gradients of many colors keep their first and last', many: `Some things were left out, as a slide holds ${MAX_ITEMS}`,
  slides: `Only the first ${MAX_SLIDES} slides were added, as a presentation holds no more`, table: `Tables keep their first ${MAX_TABLE} rows and columns`, points: `Charts keep their first ${MAX_POINTS} points and 12 series`,
} as const;
type Said = keyof typeof SAID;

const merged = <T extends object>(...list: Array<T | undefined>): T => {
  const out = {} as Record<string, unknown>;
  for (const one of list) if (one) for (const [key, value] of Object.entries(one)) if (value !== undefined) out[key] = value;
  return out as T;
};

export async function deckFromPptx(bytes: Uint8Array, upload: Upload, say: (text: string) => void = () => {}): Promise<{ deck: Deck; notes: string[] }> {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('it has a password, or is an older .ppt file. Open it in PowerPoint and save it as .pptx without a password first.');
  let files: Record<string, Uint8Array>;
  let total = 0;
  try {
    files = unzipSync(bytes, { filter: ({ originalSize }) => { total += originalSize; if (total > MAX_BYTES) throw new Error('large'); return true; } });
  } catch { throw new Error(total > MAX_BYTES ? 'it is too large.' : 'it is not a PowerPoint (.pptx) file.'); }

  // --- The file's parts ---
  const parsed = new Map<string, XmlNode | undefined>();
  const xml = (path: string | undefined): XmlNode | undefined => {
    if (!path) return undefined;
    if (!parsed.has(path)) parsed.set(path, files[path] ? parseXml(strFromU8(files[path])).children[0] : undefined);
    return parsed.get(path);
  };
  const relsOf = (path: string): Map<string, Rel> => {
    const cut = path.lastIndexOf('/');
    const list = xml(`${path.slice(0, cut + 1)}_rels/${path.slice(cut + 1)}.rels`);
    return new Map(children(list, 'Relationship').map(({ attrs }) => {
      const external = attrs.TargetMode === 'External';
      const parts = attrs.Target?.startsWith('/') ? [] : path.split('/').slice(0, -1);
      if (!external) for (const part of (attrs.Target ?? '').split('/')) if (part === '..') parts.pop(); else if (part && part !== '.') parts.push(part);
      return [attrs.Id, { type: attrs.Type?.split('/').pop() ?? '', target: external ? attrs.Target ?? '' : decodeURIComponent(parts.join('/')), external }];
    }));
  };
  const byType = (rels: Map<string, Rel>, type: string) => [...rels.values()].find((one) => one.type === type)?.target;
  const start = children(xml('_rels/.rels'), 'Relationship').find(({ attrs }) => attrs.Type?.endsWith('/officeDocument'))?.attrs.Target;
  const presPath = start?.replace(/^\//, '') ?? 'ppt/presentation.xml';
  const pres = xml(presPath);
  const presRels = relsOf(presPath);
  if (!pres || !child(pres, 'sldSz')) throw new Error('it is not a PowerPoint (.pptx) file.');

  const saidOn = new Map<Said, Set<number>>();
  const note = (what: Said, page?: Page) => { const on = saidOn.get(what) ?? new Set(); if (page?.number) on.add(page.number); saidOn.set(what, on); };

  // --- Pictures, videos and sounds ---
  const uploads = new Map<string, Promise<Blob | undefined>>();
  let sent = 0;
  let busy = Promise.resolve();
  const lanes: Array<Promise<unknown>> = [busy, busy, busy];
  const fileOf = (path: string | undefined): Promise<Blob | undefined> => {
    if (!path || !files[path]) return Promise.resolve(undefined);
    if (!uploads.has(path)) {
      const type = TYPES[path.split('.').pop()!.toLowerCase()];
      const lane = uploads.size % lanes.length;
      const job = type ? lanes[lane].then(async () => { sent += 1; say(`Adding file ${sent}…`); return await upload(files[path], type, path.split('/').pop()!) as Blob; }) : Promise.resolve(undefined);
      lanes[lane] = job.catch(() => undefined);
      uploads.set(path, job);
    }
    return uploads.get(path)!;
  };
  // The newer pictures of a file (SVG) are beside an older one, which every browser shows.
  const pictureOf = async (blip: XmlNode | undefined, page: Page): Promise<Blob | undefined> => {
    const target = (id: string | undefined) => { const found = id ? page.rels.get(id) : undefined; return found && !found.external ? found.target : undefined; };
    return await fileOf(target(rel(blip, 'embed'))) ?? await fileOf(target(rel(anywhere(blip, 'svgBlip'), 'embed')));
  };

  // --- Themes and colors ---
  const themeAt = (path: string | undefined): Theme => {
    const parts = child(xml(path), 'themeElements');
    const colors: Record<string, string> = {};
    for (const slot of child(parts, 'clrScheme')?.children ?? []) colors[slot.name] = readColor(slot, () => undefined)?.color ?? '#000000';
    const font = (name: string) => cleanFont(find(parts, 'fontScheme', name, 'latin')?.attrs.typeface) ?? 'Lato';
    return { colors, heading: font('majorFont'), body: font('minorFont'), format: child(parts, 'fmtScheme') };
  };
  const NAMES: Record<string, string> = { bg1: 'bg', tx1: 'text', bg2: 'bg2', tx2: 'text2', accent1: 'a1', accent2: 'a2', accent3: 'a3', accent4: 'a4', accent5: 'a5', accent6: 'a6', hlink: 'link' };
  const PLAIN_MAP: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };

  const masterPaths = children(child(pres, 'sldMasterIdLst'), 'sldMasterId').flatMap((one) => presRels.get(rel(one, 'id') ?? '')?.target ?? []);
  const mainPath = masterPaths[0];
  const mainMap = child(xml(mainPath), 'clrMap')?.attrs ?? PLAIN_MAP;
  const mainTheme = themeAt(mainPath && byType(relsOf(mainPath), 'theme'));
  // What each of the deck's own colors is.
  const own: Record<string, string> = {};
  for (const [name, key] of Object.entries(NAMES)) own[key] = mainTheme.colors[mainMap[name] ?? PLAIN_MAP[name] ?? name] ?? '';
  const schemeFor = (theme: Theme, map: Record<string, string>): Scheme => (name) => {
    const hex = theme.colors[map[name] ?? PLAIN_MAP[name] ?? name];
    if (!hex) return undefined;
    const key = NAMES[name] ?? (name === 'folHlink' ? 'link' : Object.entries(NAMES).find(([one]) => (map[one] ?? PLAIN_MAP[one] ?? one) === name)?.[1]);
    return { color: key && own[key] === hex ? key : '', hex };
  };
  const withPh = (scheme: Scheme, ph?: ReadColor): Scheme => (name) => (name === 'phClr' ? ph && { color: ph.color.startsWith('#') ? '' : ph.color, hex: ph.color.startsWith('#') ? ph.color : own[ph.color] } : scheme(name));

  // --- Fills and lines ---
  const FILLS = ['noFill', 'solidFill', 'gradFill', 'pattFill', 'blipFill', 'grpFill'];
  type ReadFill = { fill?: Fill };
  const fillOf = async (holder: XmlNode | undefined, page: Page, ph?: ReadColor, group?: Fill): Promise<ReadFill | undefined> => {
    const node = holder?.children.find((c) => FILLS.includes(c.name));
    if (!node || node.name === 'noFill') return node && {};
    const scheme = withPh(page.scheme, ph);
    const color = (from: XmlNode | undefined) => readColor(from, scheme);
    if (node.name === 'grpFill') return { fill: group };
    if (node.name === 'solidFill') { const c = color(node); return c ? { fill: { type: 'solid', color: c.color, ...(c.alpha < 100 ? { alpha: c.alpha } : {}) } } : {}; }
    if (node.name === 'pattFill') return { fill: { type: 'pattern', pattern: PATTERN(node.attrs.prst ?? ''), color: color(child(node, 'fgClr'))?.color ?? 'text', back: color(child(node, 'bgClr'))?.color ?? 'bg' } };
    if (node.name === 'blipFill') { const blob = await pictureOf(child(node, 'blip'), page); if (!blob) note('picture', page); return { fill: blob ? { type: 'image', blob } : { type: 'solid', color: 'bg2' } }; }
    const stops = children(child(node, 'gsLst'), 'gs').map((gs) => ({ at: Number(gs.attrs.pos) || 0, c: color(gs) })).filter((s): s is { at: number; c: ReadColor } => Boolean(s.c)).sort((a, b) => a.at - b.at);
    if (!stops.length) return {};
    const [first, last] = [stops[0].c, stops[stops.length - 1].c];
    if (stops.length > 2 && !ph) note('gradient', page);
    // One that fades away can't here, so it's a single color, half as strong.
    if (first.alpha + last.alpha < 190) { const strong = first.alpha >= last.alpha ? first : last; const alpha = Math.round((first.alpha + last.alpha) / 2); return alpha ? { fill: { type: 'solid', color: strong.color, alpha } } : {}; }
    return { fill: { type: 'gradient', from: first.color, to: last.color, angle: Math.round((Number(child(node, 'lin')?.attrs.ang) || 0) / 60_000) % 360, ...(child(node, 'path') ? { radial: true } : {}) } };
  };
  // Shapes can take their look from the theme, by number.
  const styleFill = async (style: XmlNode | undefined, page: Page): Promise<Fill | undefined> => {
    const ref = child(style, 'fillRef');
    const idx = Number(ref?.attrs.idx) || 0;
    if (!ref || !idx) return undefined;
    const ph = readColor(ref, page.scheme);
    const from = idx > 1000 ? child(page.theme.format, 'bgFillStyleLst')?.children[idx - 1001] : child(page.theme.format, 'fillStyleLst')?.children[idx - 1];
    return (from && (await fillOf({ name: 'x', attrs: {}, children: [from], text: '' }, page, ph))?.fill) || (ph && { type: 'solid', color: ph.color });
  };
  const strokeOf = (ln: XmlNode | undefined, style: XmlNode | undefined, page: Page, always = false): { line?: Stroke; alpha: number; start?: LineItem['start']; end?: LineItem['end'] } => {
    const ref = child(style, 'lnRef');
    const idx = Number(ref?.attrs.idx) || 0;
    const ph = readColor(ref, page.scheme);
    const from = idx ? child(page.theme.format, 'lnStyleLst')?.children[idx - 1] : undefined;
    if (child(ln, 'noFill') || (!ln && !idx && !always)) return { alpha: 100 };
    const paintOf = (node: XmlNode | undefined, color?: ReadColor) => { const fill = child(node, 'solidFill') ?? find(node, 'gradFill', 'gsLst', 'gs') ?? child(child(node, 'pattFill'), 'fgClr'); return fill && readColor(fill, withPh(page.scheme, color)); };
    const color = paintOf(ln) ?? ph ?? paintOf(from, ph);
    if (!color && !always) return { alpha: 100 };
    const ends = { start: END[child(ln, 'headEnd')?.attrs.type ?? ''], end: END[child(ln, 'tailEnd')?.attrs.type ?? ''] };
    const dash = DASH(child(ln, 'prstDash')?.attrs.val ?? '');
    return { line: { color: color?.color ?? 'text', w: Math.max(1, Math.round(u(ln?.attrs.w ?? from?.attrs.w ?? 9525))), ...(dash ? { dash } : {}) }, alpha: color?.alpha ?? 100, ...ends };
  };
  const shadowOf = (props: XmlNode | undefined, page: Page) => {
    const node = find(props, 'effectLst', 'outerShdw');
    if (!node) return {};
    const color = readColor(node, page.scheme) ?? { color: '#000000', alpha: 40 };
    const [dist, dir] = [u(node.attrs.dist), ((Number(node.attrs.dir) || 0) / 60_000) * (Math.PI / 180)];
    return { shadow: { x: Math.round(dist * Math.cos(dir)), y: Math.round(dist * Math.sin(dir)), blur: Math.round(u(node.attrs.blurRad)), color: color.color, alpha: color.alpha } };
  };

  // --- Text ---
  const fontOf = (name: string | undefined, page: Page): string | undefined => {
    if (!name) return undefined;
    if (/^\+m[jn]-/.test(name)) { const major = name.startsWith('+mj'); return page.main || page.theme[major ? 'heading' : 'body'] === mainTheme[major ? 'heading' : 'body'] ? (major ? '+heading' : '+body') : page.theme[major ? 'heading' : 'body']; }
    return cleanFont(name);
  };
  const runLook = (node: XmlNode | undefined, page: Page): Look => {
    if (!node) return {};
    const { attrs } = node;
    const flag = (value: string | undefined) => (value === undefined ? undefined : value === '1' || value === 'true');
    const paint = child(node, 'solidFill') ?? find(node, 'gradFill', 'gsLst', 'gs');
    return {
      b: flag(attrs.b), i: flag(attrs.i), u: attrs.u === undefined ? undefined : attrs.u !== 'none', s: attrs.strike === undefined ? undefined : attrs.strike !== 'noStrike',
      size: attrs.sz === undefined ? undefined : Math.round(Number(attrs.sz) / 50), font: fontOf(child(node, 'latin')?.attrs.typeface, page), color: paint && readColor(paint, page.scheme)?.color, hl: child(node, 'highlight') && readColor(child(node, 'highlight'), page.scheme)?.color,
      pos: attrs.baseline === undefined ? undefined : Number(attrs.baseline) > 0 ? 'sup' : Number(attrs.baseline) < 0 ? 'sub' : 'none', caps: attrs.cap === undefined ? undefined : attrs.cap === 'all',
    };
  };
  const paraLook = (node: XmlNode | undefined): Look => {
    if (!node) return {};
    const space = (name: string): { pts?: number; pct?: number } => { const at = child(node, name); const [pts, pct] = [child(at, 'spcPts')?.attrs.val, child(at, 'spcPct')?.attrs.val]; return { pts: pts === undefined ? undefined : Number(pts) / 50, pct: pct === undefined ? undefined : (pct.endsWith('%') ? parseFloat(pct) * 1000 : Number(pct)) / 100_000 }; };
    const [line, before, after] = [space('lnSpc'), space('spcBef'), space('spcAft')];
    return {
      align: ({ l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify' } as const)[node.attrs.algn as 'l'], marL: node.attrs.marL === undefined ? undefined : u(node.attrs.marL),
      ...(line.pct !== undefined ? { lh: Math.round(line.pct * 120), lhPts: 0 } : line.pts !== undefined ? { lhPts: line.pts } : {}),
      ...(before.pts !== undefined ? { before: Math.round(before.pts), beforePct: 0 } : before.pct !== undefined ? { before: 0, beforePct: before.pct } : {}),
      ...(after.pts !== undefined ? { after: Math.round(after.pts), afterPct: 0 } : after.pct !== undefined ? { after: 0, afterPct: after.pct } : {}),
      list: child(node, 'buNone') ? 'none' : child(node, 'buAutoNum') ? 'number' : child(node, 'buChar') || child(node, 'buBlip') ? 'bullet' : undefined,
    };
  };
  const levelLook = (list: XmlNode | undefined, level: number, page: Page): Look => { const node = child(list, `lvl${level + 1}pPr`); return node ? { ...paraLook(node), ...merged(runLook(child(node, 'defRPr'), page)) } : {}; };
  const linkOf = (node: XmlNode | undefined, page: Page): string | undefined => {
    if (!node) return undefined;
    const { action = '' } = node.attrs;
    const jump = ({ nextslide: '#next', previousslide: '#prev', firstslide: '#first', lastslide: '#last', endshow: '#end' } as Record<string, string>)[/jump=(\w+)/.exec(action)?.[1] ?? ''];
    if (jump) return jump;
    const found = page.rels.get(rel(node, 'id') ?? '');
    if (!found) return undefined;
    if (found.external) return /^(https?:\/\/|mailto:)/i.test(found.target) ? found.target : /^www\./i.test(found.target) ? `https://${found.target}` : undefined;
    const id = slideIds.get(found.target);
    return id && `#slide:${id}`;
  };

  // `look`: everything a level's text has before it says anything itself.
  // `given`: what the deck gives it there already, which needn't be said again.
  const textOf = (body: XmlNode, look: (level: number) => Look, given: Look, page: Page): TextBody => {
    const PARA = ['align', 'lh', 'before', 'after', 'list'] as const;
    const RUN = ['b', 'i', 'u', 's', 'size', 'font', 'color', 'hl', 'pos'] as const;
    type Full = { para: Record<string, unknown>; level?: number; runs: Array<{ t: string; link?: string; look: Record<string, unknown> }> };
    const all = children(body, 'p').map((p): Full => {
      const props = child(p, 'pPr');
      const level = clamp(Number(props?.attrs.lvl) || 0, 0, 8);
      const whole = merged<Look>(BASE as Look, look(level), paraLook(props));
      const runs: Full['runs'] = [];
      const add = (t: string, node: XmlNode | undefined) => {
        if (!t) return;
        const link = linkOf(child(node, 'hlinkClick'), page);
        const mine = merged<Look>(whole, runLook(node, page));
        // A link has the theme's color, unless it says it has its own.
        const words = Object.fromEntries(RUN.map((key) => [key, link && key === 'color' && !anywhere(child(node, 'hlinkClick'), 'hlinkClr') ? undefined : mine[key]]));
        runs.push({ t: mine.caps ? t.toUpperCase() : t, link, look: words });
      };
      for (const part of p.children) {
        if (part.name === 'r' || part.name === 'fld') add(allText(child(part, 't')), child(part, 'rPr'));
        else if (part.name === 'br') add('\n', child(part, 'rPr'));
        else if (part.name === 'AlternateContent' || part.name === 'm' || part.name === 'oMathPara') { const math = allText(anywhere(part, 'oMath')); if (math) { note('equation', page); add(math, undefined); } }
      }
      const size = Number(runs[0]?.look.size ?? whole.size);
      const share = (pct: number | undefined, points: number | undefined) => (pct ? Math.round(pct * size * 1.2) : points);
      const para = { align: whole.align, lh: whole.lhPts ? Math.round((whole.lhPts / size) * 100) : whole.lh, before: share(whole.beforePct, whole.before), after: share(whole.afterPct, whole.after), list: whole.list };
      return { para, level: whole.list === 'none' && !whole.marL ? undefined : level || undefined, runs };
    });
    const style: Record<string, unknown> = {};
    const start = merged<Record<string, unknown>>(BASE as never, given as never);
    const settle = (keys: readonly string[], list: Array<Record<string, unknown>>) => {
      for (const key of keys) {
        const values = list.map((one) => one[key]);
        // Said once for all of it, when it's the same everywhere.
        if (list.length && values[0] !== undefined && values.every((value) => value === values[0]) && values[0] !== start[key] && !(values[0] === false && key !== 'b')) style[key] = values[0];
        const base = key in style ? style[key] : start[key];
        for (const one of list) if (one[key] === undefined || one[key] === base || (one[key] === false && key !== 'b') || (one[key] === false && !base) || one[key] === 'none' && key === 'pos') delete one[key];
      }
    };
    settle(PARA, all.map(({ para }) => para));
    settle(RUN, all.flatMap(({ runs }) => runs.map((run) => run.look)));
    if (style.pos === 'none') delete style.pos;
    const paras = all.map(({ para, level, runs }): Para => ({ ...para as Partial<Para>, ...(level ? { level } : {}), runs: runs.reduce<Run[]>((out, { t, link, look: words }) => {
      const run = { t, ...words as RunStyle, ...(link ? { link } : {}) };
      const last = out[out.length - 1];
      const same = (one: Run) => JSON.stringify({ ...one, t: '' }, Object.keys(one).sort());
      if (last && (same(last) === same(run) || t === '\n')) last.t += t; else out.push(run);
      return out;
    }, []) }));
    return { paras: paras.length ? paras : [{ runs: [] }], ...(Object.keys(style).length ? { style: style as TextBody['style'] } : {}) };
  };

  // --- Placeholders ---
  const boxOf = (node: XmlNode | undefined): Box | undefined => {
    const [off, ext] = [child(node, 'off'), child(node, 'ext')];
    return off && ext ? { x: u(off.attrs.x), y: u(off.attrs.y), w: u(ext.attrs.cx), h: u(ext.attrs.cy), rot: (Number(node!.attrs.rot) || 0) / 60_000, flipH: node!.attrs.flipH === '1' || node!.attrs.flipH === 'true', flipV: node!.attrs.flipV === '1' || node!.attrs.flipV === 'true' } : undefined;
  };
  const phOf = (node: XmlNode) => find(node.children.find((c) => /^nv.*Pr$/.test(c.name)), 'nvPr', 'ph');
  const holdersIn = (tree: XmlNode | undefined): Holder[] => {
    const counts = new Map<string, number>();
    return (tree?.children ?? []).flatMap((node) => {
      const ph = phOf(node);
      if (!ph) return [];
      const type = PH[ph.attrs.type ?? ''] ?? 'body';
      const i = counts.get(type) ?? 0;
      counts.set(type, i + 1);
      return [{ type, own: ph.attrs.type ?? 'obj', idx: ph.attrs.idx, node, box: boxOf(find(node, 'spPr', 'xfrm') ?? child(node, 'xfrm')), i }];
    });
  };
  // The one a placeholder follows: the same number on a layout, the same kind on a master.
  const followed = (ph: XmlNode, page: Page): Holder[] => {
    const type = PH[ph.attrs.type ?? ''] ?? 'body';
    return page.above.flatMap((list, n) => {
      const master = n === page.above.length - 1;
      const found = (!master && ph.attrs.idx !== undefined && list.find((one) => one.idx === ph.attrs.idx)) || list.find((one) => one.type === type && (master || ph.attrs.idx === undefined || FIXED.includes(type) || type === 'title')) || (master && ['subtitle', 'picture'].includes(type) && list.find((one) => one.type === 'body'));
      return found ? [found] : [];
    });
  };

  // --- One thing on a page ---
  type Out = { item: Item; spid?: string; prst?: string; joins?: { from?: XmlNode; to?: XmlNode } };
  const placed = (given: Box, groups: Group[]): Box => {
    let box = given;
    for (const g of groups) {
      let [sx, sy] = [g.cw ? g.w / g.cw : 1, g.ch ? g.h / g.ch : 1];
      let [mx, my] = [g.x + (box.x + box.w / 2 - g.cx) * sx, g.y + (box.y + box.h / 2 - g.cy) * sy];
      const quarter = Math.abs(((box.rot % 180) + 180) % 180 - 90) < 45;
      if (quarter) [sx, sy] = [sy, sx];
      let { rot, flipH, flipV } = box;
      if (g.flipH) { mx = 2 * g.x + g.w - mx; rot = -rot; flipH = !flipH; }
      if (g.flipV) { my = 2 * g.y + g.h - my; rot = -rot; flipV = !flipV; }
      [mx, my] = turned(mx, my, g.x + g.w / 2, g.y + g.h / 2, g.rot);
      const [w, h] = [box.w * sx, box.h * sy];
      box = { x: mx - w / 2, y: my - h / 2, w, h, rot: rot + g.rot, flipH, flipV };
    }
    return box;
  };
  const common = (node: XmlNode, box: Box, page: Page, fallback = false) => {
    const nv = node.children.find((c) => /^nv.*Pr$/.test(c.name));
    const id = child(nv, 'cNvPr');
    const link = linkOf(child(id, 'hlinkClick'), page);
    const locked = nv?.children.some((c) => c.children.some((l) => /Locks$/.test(l.name) && l.attrs.noMove === '1'));
    // The names the program gave don't say anything.
    const name = id?.attrs.name && !/^(Title|Subtitle|Text|TextBox|Content|Shape|Picture|Image|Rectangle|Oval|Group|Table|Chart|Line|Connector|Straight|Google|Graphic|Freeform|Slide|Date|Footer|Drawing|Diagram|Video|Placeholder)\b/i.test(id.attrs.name) ? id.attrs.name : undefined;
    return {
      base: { id: newId(), x: Math.round(box.x), y: Math.round(box.y), w: Math.max(1, Math.round(box.w)), h: Math.max(1, Math.round(box.h)), ...(Math.round(box.rot) % 360 ? { rot: Math.round(box.rot) } : {}), ...(box.flipH ? { flipH: true } : {}), ...(box.flipV ? { flipV: true } : {}), ...(id?.attrs.descr ? { alt: id.attrs.descr } : {}), ...(name && !fallback ? { name } : {}), ...(link ? { link } : {}), ...(locked ? { locked: true } : {}) },
      spid: id?.attrs.id,
    };
  };
  const asLine = (node: XmlNode, box: Box, page: Page, props: XmlNode | undefined, prst: string): Out => {
    const { base, spid } = common(node, box, page);
    const stroke = strokeOf(child(props, 'ln'), child(node, 'style'), page, true);
    const mid: [number, number] = [box.x + box.w / 2, box.y + box.h / 2];
    const end = (right: boolean, down: boolean) => turned(right ? box.x + box.w : box.x, down ? box.y + box.h : box.y, ...mid, box.rot);
    const [a, b] = [end(box.flipH, box.flipV), end(!box.flipH, !box.flipV)].map((p) => p.map(Math.round));
    const { rot: _rot, flipH: _h, flipV: _v, ...rest } = base as typeof base & { rot?: number };
    const join = find(node, 'nvCxnSpPr', 'cNvCxnSpPr');
    return {
      item: { ...rest, type: 'line', kind: /^bent/.test(prst) ? 'elbow' : /^curved/.test(prst) ? 'curve' : 'straight', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]), ...(b[0] < a[0] ? { flipH: true } : {}), ...(b[1] < a[1] ? { flipV: true } : {}), line: stroke.line ?? { color: 'text', w: 2 }, ...(stroke.start ? { start: stroke.start } : {}), ...(stroke.end ? { end: stroke.end } : {}), ...(stroke.alpha < 100 ? { alpha: stroke.alpha } : {}), ...shadowOf(props, page) },
      spid, joins: { from: child(join, 'stCxn'), to: child(join, 'endCxn') },
    };
  };

  const shapeFrom = async (node: XmlNode, page: Page, groups: Group[], kind: 'slide' | 'layout' | 'master'): Promise<Out | undefined> => {
    const props = child(node, 'spPr');
    const ph = groups.length ? undefined : phOf(node);
    const above = ph ? followed(ph, page) : [];
    const mine = boxOf(child(props, 'xfrm'));
    const first = mine ?? above.find((one) => one.box)?.box;
    if (!first) return undefined;
    let box = placed(first, groups);
    const prst = child(props, 'prstGeom')?.attrs.prst ?? 'rect';
    if (node.name === 'cxnSp' || prst === 'line' || /Connector\d$/.test(prst)) return asLine(node, box, page, props, prst);
    const look = readGeom(props, box.w, box.h);
    if (look.near) note('shape', page);
    const style = child(node, 'style');
    const painted = await fillOf(props, page, undefined, groups[0]?.fill);
    const fill = painted ? painted.fill : ph ? undefined : await styleFill(style, page);
    const stroke = strokeOf(child(props, 'ln'), style, page);
    const type: PlaceholderType | undefined = ph && (PH[ph.attrs.type ?? ''] ?? 'body');
    const layoutOne = kind === 'slide' ? above.find((one) => page.above[0]?.includes(one)) : undefined;
    const i = kind === 'layout' && ph ? holdersIn(find(xml(page.path), 'cSld', 'spTree')).find((one) => one.node === node)?.i ?? 0 : layoutOne?.i ?? 0;
    // One whose layout has none for it is ordinary text.
    const holder: Placeholder | undefined = type && (kind !== 'slide' || layoutOne) ? { type, ...(i ? { i } : {}) } : undefined;
    // PowerPoint's box around a speech bubble leaves out its tail.
    if (['speech', 'speechRound', 'speechOval'].includes(look.geom)) {
      const h = box.h * (1 + (look.adj ?? 280) / 1000);
      const [cx, cy] = turned(box.x + box.w / 2, box.y + (box.flipV ? box.h - h / 2 : h / 2), box.x + box.w / 2, box.y + box.h / 2, box.rot);
      box = { ...box, x: cx - box.w / 2, y: cy - h / 2, h };
    }
    const body = child(node, 'txBody');
    const chain = [body, ...above.map((one) => child(one.node, 'txBody'))].map((one) => child(one, 'bodyPr'));
    const attr = (name: string) => chain.find((one) => one?.attrs[name] !== undefined)?.attrs[name];
    if (/vert|mongolian|wordArt/i.test(attr('vert') ?? '') && allText(body).trim()) note('sideways', page);
    const { base, spid } = common(node, box, page, Boolean(ph));
    const item: ShapeItem = { ...base, type: 'shape', geom: look.geom, ...(look.adj !== undefined ? { adj: look.adj } : {}), ...(look.path ? { path: look.path } : {}), ...(fill && !look.open ? { fill } : {}), ...(stroke.line ? { line: stroke.line } : {}), ...(stroke.alpha < 100 && !fill ? { alpha: stroke.alpha } : {}), ...shadowOf(props, page), ...(holder ? { ph: holder } : {}), ...(holder && !mine && kind === 'slide' ? { inherit: true } : {}) };
    if (!body && !holder) return { item, spid, prst };
    // The deck's own look for this placeholder, to say only what's different.
    const known = holder && deck.master ? resolved(deck as Deck, layoutNow, { ...item, ...(kind === 'master' ? { ph: undefined } : {}), text: { paras: [] } } as ShapeItem).text : undefined;
    const fontRef = child(style, 'fontRef');
    const lists = [...above.map((one) => find(one.node, 'txBody', 'lstStyle')).reverse(), child(body, 'lstStyle')];
    const txStyles = child(page.styles, type === 'title' ? 'titleStyle' : type && !FIXED.includes(type) ? 'bodyStyle' : 'otherStyle');
    const lookAt = (level: number): Look => merged(
      ph ? levelLook(txStyles, level, page) : levelLook(child(pres, 'defaultTextStyle'), level, page),
      fontRef && { color: readColor(fontRef, page.scheme)?.color, font: fontRef.attrs.idx === 'major' ? '+heading' : undefined }, ...lists.map((list) => levelLook(list, level, page)),
    );
    const text = kind === 'slide' || !holder ? body && textOf(body, lookAt, known?.style as Look ?? {}, page)
      // A layout's own words are only what to do there.
      : textOf({ name: 'txBody', attrs: {}, children: [{ name: 'p', attrs: {}, children: [{ name: 'r', attrs: {}, children: [{ name: 't', attrs: {}, children: [], text: 'x' }], text: '' }], text: '' }], text: '' }, lookAt, known?.style as Look ?? {}, page);
    if (!text) return { item, spid, prst };
    if (holder && kind !== 'slide') text.paras = [{ runs: [] }];
    const valign: VAlign = ({ ctr: 'middle', b: 'bottom' } as const)[attr('anchor') as 'b'] ?? 'top';
    const corner = ['roundRect', 'pill'].includes(look.geom) ? Math.min(box.w, box.h) * 0.293 * (look.geom === 'pill' ? 0.5 : (look.adj ?? 167) / 1000) : 0;
    const inset = Math.round((attr('lIns') === undefined ? 14.4 : u(attr('lIns'))) + corner);
    const fitted = chain.find((one) => one?.children.some((c) => /Autofit$|AutoFit$/.test(c.name)))?.children.find((c) => /Autofit$|AutoFit$/.test(c.name))?.name;
    const fit = fitted === 'normAutofit' ? 'shrink' : fitted === 'spAutoFit' ? 'grow' : undefined;
    if (valign !== (known?.valign ?? 'top') || !holder) text.valign = valign;
    if (inset !== known?.inset) text.inset = inset;
    if (fit && fit !== known?.fit) text.fit = fit;
    const words = text.paras.some((p) => p.runs.length);
    if (words || holder) item.text = text;
    // Text that doesn't wrap is as wide as its words, whatever its box says.
    if (words && !holder && attr('wrap') === 'none') {
      const size = (p: Para) => p.runs[0]?.size ?? text.style?.size ?? 36;
      const wide = Math.max(...text.paras.flatMap((p) => p.runs.map((r) => r.t).join('').split('\n').map((l) => l.length * size(p) * 0.6))) + inset * 2;
      if (wide > item.w) { const align = text.paras[0].align ?? text.style?.align; item.x = Math.round(item.x - (align === 'center' ? (wide - item.w) / 2 : align === 'right' ? wide - item.w : 0)); item.w = Math.round(wide); }
    }
    return { item, spid, prst };
  };

  const pictureFrom = async (node: XmlNode, page: Page, groups: Group[]): Promise<Out | undefined> => {
    const props = child(node, 'spPr');
    const ph = groups.length ? undefined : phOf(node);
    const above = ph ? followed(ph, page) : [];
    const first = boxOf(child(props, 'xfrm')) ?? above.find((one) => one.box)?.box;
    if (!first) return undefined;
    const box = placed(first, groups);
    const { base, spid } = common(node, box, page);
    const nv = find(node, 'nvPicPr', 'nvPr');
    const filling = child(node, 'blipFill');
    const blip = child(filling, 'blip');
    // --- A video or a sound ---
    const media = nv?.children.find((c) => ['videoFile', 'audioFile', 'quickTimeFile', 'wavAudioFile'].includes(c.name));
    const outside = [page.rels.get(rel(media, 'link') ?? ''), page.rels.get(rel(find(node, 'nvPicPr', 'cNvPr', 'hlinkClick'), 'id') ?? '')].find((one) => one?.external && youtubeId(one.target));
    if (media || (outside && /youtu/i.test(find(node, 'nvPicPr', 'cNvPr')?.attrs.name ?? ''))) {
      const { link: _link, ...plain } = base as typeof base & { link?: string };
      const poster = await pictureOf(blip, page).catch(() => undefined);
      const image = poster && !/poster\.png$/.test(page.rels.get(rel(blip, 'embed') ?? '')?.target ?? '') ? { poster } : {};
      if (outside) return { item: { ...plain, type: 'media', kind: 'youtube', video: youtubeId(outside.target)!, ...image }, spid };
      const at = page.rels.get(rel(anywhere(nv, 'media'), 'embed') ?? '') ?? page.rels.get(rel(media, 'link') ?? rel(media, 'embed') ?? '');
      const blob = at && !at.external ? await fileOf(at.target).catch(() => undefined) : undefined;
      const from = Number(rel(anywhere(nv, 'trim'), 'st') ?? anywhere(nv, 'trim')?.attrs.st);
      if (blob) return { item: { ...plain, type: 'media', kind: /audio/i.test(media!.name) || blob.mimeType?.startsWith('audio/') ? 'audio' : 'video', blob, ...image, ...(from ? { from: Math.round(from) } : {}) }, spid };
      note('media', page);
    }
    const blob = await pictureOf(blip, page);
    if (!blob) { note('picture', page); return { item: { ...base, type: 'shape', geom: 'rect', fill: { type: 'solid', color: 'bg2' } }, spid }; }
    const src = child(filling, 'srcRect')?.attrs ?? {};
    const cut = (key: string) => Math.max(0, Math.round((Number(src[key]) || 0) / 100));
    const crop = { l: cut('l'), t: cut('t'), r: cut('r'), b: cut('b') };
    const { geom } = readGeom(props, box.w, box.h);
    const stroke = strokeOf(child(props, 'ln'), child(node, 'style'), page);
    const lum = child(blip, 'lum')?.attrs;
    const faded = Number(child(blip, 'alphaModFix')?.attrs.amt);
    if (child(blip, 'duotone') || child(blip, 'clrChange') || child(blip, 'biLevel')) note('recolor', page);
    const layoutOne = ph && above.find((one) => page.above[0]?.includes(one));
    return {
      item: { ...base, type: 'image', blob, ...(Object.values(crop).some(Boolean) ? { crop } : {}), ...(geom !== 'rect' && geom !== 'custom' ? { geom } : {}), ...(stroke.line ? { line: stroke.line } : {}), ...(child(blip, 'grayscl') ? { tint: 'gray' as const } : {}), ...(lum?.bright ? { bright: Math.round(Number(lum.bright) / 1000) } : {}), ...(lum?.contrast ? { contrast: Math.round(Number(lum.contrast) / 1000) } : {}), ...(faded < 100_000 ? { alpha: Math.round(faded / 1000) } : {}), ...shadowOf(props, page), ...(layoutOne?.type === 'picture' ? { ph: { type: 'picture' as const, ...(layoutOne.i ? { i: layoutOne.i } : {}) } } : {}) },
      spid,
    };
  };

  const tableFrom = (tbl: XmlNode, base: ReturnType<typeof common>['base'], page: Page): TableItem => {
    const props = child(tbl, 'tblPr');
    const cols = children(child(tbl, 'tblGrid'), 'gridCol').map((col) => Math.max(20, Math.round(u(col.attrs.w))));
    const rows = children(tbl, 'tr');
    if (rows.length > MAX_TABLE || cols.length > MAX_TABLE) note('table', page);
    const header = props?.attrs.firstRow === '1' || props?.attrs.firstRow === 'true';
    const style = allText(child(props, 'tableStyleId')).toUpperCase();
    const tcs = rows.map((row) => children(row, 'tc'));
    const sides = tcs.some((row) => row.some((tc) => { const edge = find(tc, 'tcPr', 'lnL'); return edge && !child(edge, 'noFill') && Number(edge.attrs.w) !== 0; }));
    const plain = !style || style.startsWith('{2D5ABB26') || style.startsWith('{5940675A');
    const look: TableItem['look'] = plain ? (sides || style.startsWith('{5940675A') ? 'plain' : 'minimal') : props?.attrs.bandRow === '1' ? 'banded' : 'grid';
    // The accent is told by the style's own number, for the usual one (Medium 2).
    const accent = ['{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}', '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}', '{00A15C55-8517-42AA-B614-E9B94910E393}', '{7DF18680-E054-41AD-8BC1-D1AEF772440D}', '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}'].indexOf(style);
    const cells = tcs.map((row, r) => row.map((tc): Cell => {
      const at = child(tc, 'tcPr');
      const body = child(tc, 'txBody');
      const head = header && r === 0;
      const given: Look = { size: 28, lh: 115, color: 'text', ...(head ? { b: true } : {}) };
      const white = head && !plain;
      const own = body ? textOf(body, () => ({ ...given, size: 36, lh: 120, color: white ? 'bg' : 'text' }), { ...given, color: white ? 'none' : 'text' }, page) : { paras: [{ runs: [] }] };
      const fill = at?.children.find((c) => c.name === 'solidFill');
      const color = fill && readColor(fill, page.scheme);
      const valign = ({ ctr: 'middle', b: 'bottom' } as const)[at?.attrs.anchor as 'b'] ?? 'top';
      const [cs, rs] = [Number(tc.attrs.gridSpan) || 1, Number(tc.attrs.rowSpan) || 1];
      return { text: { ...own, valign }, ...(color ? { fill: { type: 'solid', color: color.color, ...(color.alpha < 100 ? { alpha: color.alpha } : {}) } } : {}), ...(cs > 1 ? { cs } : {}), ...(rs > 1 ? { rs } : {}) };
    }));
    return { ...base, type: 'table', cols, rows: rows.map((row) => Math.max(20, Math.round(u(row.attrs.h)))), cells, look, ...(header ? { header: true } : {}), ...(accent >= 0 ? { tone: `a${accent + 2}` } : {}) };
  };

  const chartFrom = (path: string, base: ReturnType<typeof common>['base'], page: Page): ChartItem | undefined => {
    const chart = child(xml(path), 'chart');
    const plots = (child(chart, 'plotArea')?.children ?? []).filter((c) => /Chart$/.test(c.name));
    const [plot] = plots;
    if (!plot) return undefined;
    const kinds: Record<string, ChartKind> = { barChart: 'column', lineChart: 'line', areaChart: 'area', pieChart: 'pie', doughnutChart: 'donut', scatterChart: 'scatter', ofPieChart: 'pie', radarChart: 'line', bubbleChart: 'scatter', stockChart: 'line', surfaceChart: 'area' };
    const flat = plot.name.replace('3D', '').replace('Line', 'line');
    const kind = flat === 'barChart' && child(plot, 'barDir')?.attrs.val === 'bar' ? 'bar' : kinds[flat] ?? 'column';
    if (/3D/.test(plot.name)) note('chart3d', page); else if (plots.length > 1 || ['ofPieChart', 'radarChart', 'bubbleChart', 'stockChart', 'surfaceChart'].includes(flat)) note('chart', page);
    const points = (node: XmlNode | undefined) => {
      const cache = anywhere(node, 'numCache') ?? anywhere(node, 'strCache') ?? child(node, 'numLit') ?? child(node, 'strLit') ?? anywhere(anywhere(node, 'multiLvlStrCache'), 'lvl');
      const list: string[] = Array.from({ length: Math.min(200, Number(child(cache, 'ptCount')?.attrs.val ?? child(anywhere(node, 'multiLvlStrCache'), 'ptCount')?.attrs.val) || 0) }, () => '');
      for (const pt of children(cache, 'pt')) { const i = Number(pt.attrs.idx); if (i >= 0 && i < 200) { while (list.length <= i) list.push(''); list[i] = allText(child(pt, 'v')); } }
      return { list, format: allText(child(cache, 'formatCode')) };
    };
    const lists = plots.flatMap((one) => children(one, 'ser'));
    if (lists.length > 12 || lists.some((ser) => ['cat', 'xVal', 'val', 'yVal'].some((key) => Number(anywhere(child(ser, key), 'ptCount')?.attrs.val) > MAX_POINTS))) note('points', page);
    const cats = points(child(lists[0], 'cat') ?? child(lists[0], 'xVal'));
    const values = lists.map((ser) => points(child(ser, 'val') ?? child(ser, 'yVal')));
    const count = Math.max(cats.list.length, ...values.map((v) => v.list.length));
    // How the numbers are written is told by a format; here by the numbers themselves.
    const format = [...values.map((v) => v.format), ...children(child(chart, 'plotArea'), 'valAx').map((axis) => child(axis, 'numFmt')?.attrs.formatCode ?? '')].find((one) => /[$€£¥%]/.test(one)) ?? '';
    const [before, percent] = [/[$€£¥]/.exec(format)?.[0] ?? '', format.includes('%')];
    const literal = /"%"/.test(format);
    const words = (value: string) => { const n = Number(value); if (value === '' || !Number.isFinite(n)) return value; const v = Math.round((percent && !literal ? n * 100 : n) * 1e6) / 1e6; return `${v < 0 ? '-' : ''}${before}${Math.abs(v)}${percent ? '%' : ''}`; };
    const day = /[dmy]{2,}/i.test(cats.format) && !/General/i.test(cats.format);
    const label = (value: string) => { const n = Number(value); return day && value && Number.isFinite(n) ? new Date(Date.UTC(1899, 11, 30) + n * 86_400_000).toISOString().slice(0, 10) : value; };
    const round = kind === 'pie' || kind === 'donut';
    const labels = [plot, ...lists].some((one) => { const d = child(one, 'dLbls'); return ['showVal', 'showPercent'].some((key) => child(d, key)?.attrs.val === '1'); });
    const title = child(chart, 'title');
    return {
      ...base, type: 'chart', kind, cats: Array.from({ length: count }, (_, i) => label(cats.list[i] ?? '') || String(i + 1)),
      series: lists.slice(0, 12).map((ser, i) => {
        const paint = child(ser, 'spPr');
        const color = !round && (readColor(child(paint, 'solidFill'), page.scheme) ?? readColor(find(paint, 'ln', 'solidFill'), page.scheme))?.color;
        return { name: points(child(ser, 'tx')).list[0] || allText(find(ser, 'tx', 'v')) || `Series ${i + 1}`, values: Array.from({ length: count }, (_, n) => words(values[i].list[n] ?? '')), ...(color && color !== `a${(i % 6) + 1}` ? { color } : {}) };
      }),
      ...(title && allText(anywhere(title, 'rich')).trim() ? { title: allText(anywhere(title, 'rich')).trim() } : {}), ...(child(chart, 'legend') ? { legend: true } : {}), ...(labels ? { labels: true } : {}), ...(['stacked', 'percentStacked'].includes(child(plot, 'grouping')?.attrs.val ?? '') ? { stacked: true } : {}), ...(lists.some((ser) => child(ser, 'smooth')?.attrs.val === '1') ? { smooth: true } : {}),
    };
  };

  const frameFrom = async (node: XmlNode, page: Page, groups: Group[]): Promise<Out[]> => {
    const ph = groups.length ? undefined : phOf(node);
    const first = boxOf(child(node, 'xfrm')) ?? (ph && followed(ph, page).find((one) => one.box)?.box);
    const data = find(node, 'graphic', 'graphicData');
    if (!first || !data) return [];
    const box = placed(first, groups);
    const { base, spid } = common(node, box, page);
    const table = child(data, 'tbl');
    if (table) return [{ item: tableFrom(table, base, page), spid }];
    const chart = child(data, 'chart');
    if (chart) {
      const found = page.rels.get(rel(chart, 'id') ?? '');
      const item = found && chartFrom(found.target, base, page);
      if (item) return [{ item, spid }];
      note('noChart', page);
      return [];
    }
    if (child(data, 'relIds')) {
      // SmartArt has its shapes drawn beside it, which is what's shown here.
      const drawing = [...page.rels.values()].filter((one) => one.type === 'diagramDrawing');
      const dataPart = page.rels.get(rel(child(data, 'relIds'), 'dm') ?? '');
      const named = anywhere(xml(dataPart?.target), 'dataModelExt')?.attrs.relId;
      const path = (named && page.rels.get(named)?.target) || drawing[0]?.target;
      const tree = child(xml(path), 'spTree');
      if (tree) {
        note('art', page);
        const inner: Page = { ...page, path: path!, rels: relsOf(path!), above: [] };
        const group: Group = { ...first, cx: 0, cy: 0, cw: first.w, ch: first.h };
        return grouped(await treeItems(tree, inner, [group, ...groups], 'slide'));
      }
    }
    const inside = anywhere(data, 'pic');
    if (inside) {
      note('object', page);
      const picture = await pictureFrom(inside, page, []);
      if (picture) return [{ ...picture, item: { ...picture.item, ...base }, spid }];
    }
    note('noChart', page);
    return [];
  };
  const grouped = (list: Out[]): Out[] => { if (list.length > 1) { const group = newId(); for (const one of list) one.item.group = group; } return list; };

  // The things on a page, bottom first. Groups are flat here, so what's in one
  // goes where the group puts it.
  const spids = new Map<Page, Map<string, Item[]>>();
  async function treeItems(tree: XmlNode | undefined, page: Page, groups: Group[], kind: 'slide' | 'layout' | 'master'): Promise<Out[]> {
    const out: Out[] = [];
    for (const node of tree?.children ?? []) {
      if (find(node.children.find((c) => /^nv.*Pr$/.test(c.name)), 'cNvPr')?.attrs.hidden === '1') continue;
      if (node.name === 'sp' || node.name === 'cxnSp') { const one = await shapeFrom(node, page, groups, kind); if (one) out.push(one); }
      else if (node.name === 'pic') { const one = await pictureFrom(node, page, groups); if (one) out.push(one); }
      else if (node.name === 'graphicFrame') out.push(...await frameFrom(node, page, groups));
      else if (node.name === 'grpSp') {
        const at = child(child(node, 'grpSpPr'), 'xfrm');
        const box = boxOf(at) ?? { x: 0, y: 0, w: 0, h: 0, rot: 0, flipH: false, flipV: false };
        const [from, size] = [child(at, 'chOff'), child(at, 'chExt')];
        const fill = (await fillOf(child(node, 'grpSpPr'), page, undefined, groups[0]?.fill))?.fill;
        const inside = await treeItems(node, page, [{ ...box, cx: u(from?.attrs.x), cy: u(from?.attrs.y), cw: u(size?.attrs.cx), ch: u(size?.attrs.cy), fill }, ...groups], kind);
        const id = find(node, 'nvGrpSpPr', 'cNvPr')?.attrs.id;
        if (id) spids.get(page)?.set(id, inside.map((one) => one.item));
        // The outermost group is the one that's kept.
        out.push(...(groups.length ? inside : grouped(inside)));
      } else if (node.name === 'AlternateContent') {
        // What only newer PowerPoints have comes with something for the others.
        const [choice, fallback] = [child(node, 'Choice'), child(node, 'Fallback')];
        const simple = choice?.children.some((c) => ['sp', 'pic', 'grpSp', 'cxnSp'].includes(c.name)) && !anywhere(choice, 'oMath') && !anywhere(choice, 'contentPart');
        const shown = anywhere(choice, 'oMath') && !anywhere(fallback, 'blip') ? choice : simple || !fallback?.children.length ? choice : fallback;
        if (/chartex/i.test(JSON.stringify(choice?.children.map((c) => find(c, 'graphic', 'graphicData')?.attrs.uri)) ?? '')) note('noChart', page); else out.push(...await treeItems(shown, page, groups, kind));
      }
    }
    for (const one of out) if (one.spid && !spids.get(page)?.has(one.spid)) spids.get(page)?.set(one.spid, [one.item]);
    if (groups.length) return out;
    // Connectors hold on to shapes that may come after them.
    const byId = new Map(out.flatMap((one) => (one.spid ? [[one.spid, one] as const] : [])));
    for (const { item, joins } of out) {
      if (item.type !== 'line' || !joins) continue;
      for (const key of ['from', 'to'] as const) {
        const target = byId.get(joins[key]?.attrs.id ?? '');
        const side = target && siteSide(target.item.type === 'image' ? 'rect' : target.prst ?? '', Number(joins[key]!.attrs.idx));
        if (target && side !== undefined) item[key] = { item: target.item.id, side };
      }
    }
    if (out.length > MAX_ITEMS) note('many', page);
    return out.slice(0, MAX_ITEMS);
  }
  const backOf = async (node: XmlNode | undefined, page: Page): Promise<Fill | undefined> => {
    const bg = find(node, 'cSld', 'bg');
    if (!bg) return undefined;
    if (child(bg, 'bgPr')) return (await fillOf(child(bg, 'bgPr'), page))?.fill;
    const ref = child(bg, 'bgRef');
    return styleFill({ name: 'style', attrs: {}, children: [{ ...ref!, name: 'fillRef' }], text: '' }, page);
  };

  // --- Master and layouts ---
  const slideList = children(child(pres, 'sldIdLst'), 'sldId').flatMap((one) => { const at = presRels.get(rel(one, 'id') ?? '')?.target; return at && files[at] ? [at] : []; });
  if (slideList.splice(MAX_SLIDES).length) note('slides');
  const slideIds = new Map(slideList.map((path) => [path, newId()]));
  const sizeNode = child(pres, 'sldSz')!;
  const size = { w: Math.round(u(sizeNode.attrs.cx)), h: Math.round(u(sizeNode.attrs.cy)) };
  if (Math.max(size.w, size.h) > MAX_SIDE) throw new Error('its slides are too large: 55 inches at most.');
  let layoutNow: Layout | undefined;
  const deck = {
    size, theme: { id: 'imported', name: (xml(mainPath && byType(relsOf(mainPath), 'theme'))?.attrs.name ?? 'Imported').slice(0, 80), colors: Object.fromEntries(Object.entries(own).filter(([, hex]) => hex)), heading: mainTheme.heading, body: mainTheme.body },
    layouts: [] as Layout[], slides: [] as Slide[],
  } as Omit<Deck, 'master'> & { master: Deck['master'] };

  type MasterPage = { page: Page; holders: Holder[]; items: Item[]; bg?: Fill };
  const masters = new Map<string, MasterPage>();
  const pageFor = (path: string, theme: Theme, map: Record<string, string>, more: Partial<Page>): Page => {
    const override = find(xml(path), 'clrMapOvr', 'overrideClrMapping')?.attrs;
    const page: Page = { path, rels: relsOf(path), theme, scheme: schemeFor(theme, override ?? map), main: false, above: [], ...more };
    spids.set(page, new Map());
    return page;
  };
  const layoutIds = new Map<string, Layout>();
  // With more layouts than there's room for, those the slides are on come first.
  const inUse = new Set(slideList.map((path) => byType(relsOf(path), 'slideLayout')));
  const crowded = masterPaths.reduce((sum, path) => sum + children(child(xml(path), 'sldLayoutIdLst'), 'sldLayoutId').length, 0) > MAX_LAYOUTS;
  const layoutPages = new Map<string, { holders: Holder[]; master: MasterPage; map: Record<string, string> }>();
  const LAYOUT_NAMES: Record<string, string> = { title: 'title', secHead: 'section', obj: 'content', twoObj: 'two', twoTxTwoObj: 'compare', titleOnly: 'heading', picTx: 'picture', blank: 'blank' };
  for (const path of masterPaths) {
    const node = xml(path);
    if (!node) continue;
    const main = path === mainPath;
    const theme = main ? mainTheme : themeAt(byType(relsOf(path), 'theme'));
    const map = child(node, 'clrMap')?.attrs ?? PLAIN_MAP;
    const page = pageFor(path, theme, map, { main, styles: child(node, 'txStyles') });
    const tree = find(node, 'cSld', 'spTree');
    const bg = await backOf(node, page);
    const items = (await treeItems(tree, page, [], 'master')).map((one) => one.item);
    const master: MasterPage = { page, holders: holdersIn(tree), items, bg };
    masters.set(path, master);
    if (main) {
      const subtitle = items.find((item) => item.ph?.type === 'body');
      // A subtitle looks like the text, unless a layout says otherwise.
      deck.master = { bg: bg ?? { type: 'solid', color: 'bg' }, items: [...items, ...(subtitle && !items.some((item) => item.ph?.type === 'subtitle') ? [{ ...subtitle, id: newId(), ph: { type: 'subtitle' as const } }] : [])] };
    }
    for (const id of children(child(node, 'sldLayoutIdLst'), 'sldLayoutId')) {
      const at = page.rels.get(rel(id, 'id') ?? '')?.target;
      const one = xml(at);
      if (!at || !one || deck.layouts.length >= MAX_LAYOUTS || (crowded && !inUse.has(at))) continue;
      const layoutPage = pageFor(at, theme, map, { main, above: [master.holders], styles: page.styles });
      const inside = find(one, 'cSld', 'spTree');
      const own = LAYOUT_NAMES[one.attrs.type ?? ''];
      layoutNow = undefined;
      const things = (await treeItems(inside, layoutPage, [], 'layout')).map((x) => x.item);
      // The number, date and footer stay with the master where they're the same.
      const kept = things.filter((item) => { if (!item.ph || !FIXED.includes(item.ph.type) || !main) return true; const top = deck.master.items.find((m) => m.ph?.type === item.ph!.type); return !top || ['x', 'y', 'w', 'h'].some((key) => Math.abs((top as never)[key] - (item as never)[key]) > 2) || Boolean((item as ShapeItem).text?.style); });
      const alone = one.attrs.showMasterSp === '0' || !main;
      const layout: Layout = {
        id: own && !deck.layouts.some((l) => l.id === own) ? own : newId(), name: child(one, 'cSld')?.attrs.name || 'Layout',
        // Another master's own things go in each of its layouts.
        items: [...(!main && one.attrs.showMasterSp !== '0' ? items.filter((item) => !item.ph).map((item) => ({ ...item, id: newId() })) : []), ...kept], ...(alone ? { hideMaster: true } : {}),
      };
      const back = await backOf(one, layoutPage) ?? (main ? undefined : bg);
      if (back) layout.bg = back;
      deck.layouts.push(layout);
      layoutIds.set(at, layout);
      layoutPages.set(at, { holders: holdersIn(inside), master, map: find(one, 'clrMapOvr', 'overrideClrMapping')?.attrs ?? map });
    }
  }
  deck.master ??= { bg: { type: 'solid', color: 'bg' }, items: [] };

  // --- Slides ---
  const feet: Array<{ num: boolean; date: boolean; text: string; title: boolean }> = [];
  for (const [n, path] of slideList.entries()) {
    if (n % 5 === 0) { say(`Reading slide ${n + 1} of ${slideList.length}…`); await new Promise((resolve) => { setTimeout(resolve, 0); }); }
    const node = xml(path)!;
    const rels = relsOf(path);
    const layoutPath = byType(rels, 'slideLayout') ?? '';
    const from = layoutPages.get(layoutPath);
    layoutNow = layoutIds.get(layoutPath);
    const master = from?.master ?? masters.get(mainPath);
    const page = pageFor(path, master?.page.theme ?? mainTheme, from?.map ?? mainMap, { main: master?.page.main ?? true, number: n + 1, above: [from?.holders ?? [], master?.holders ?? []], styles: master?.page.styles });
    const things = (await treeItems(find(node, 'cSld', 'spTree'), page, [], 'slide')).map((one) => one.item);
    // Those in the corners are the whole deck's here.
    const fixed = holdersIn(find(node, 'cSld', 'spTree')).filter((one) => FIXED.includes(one.type));
    const foot = (type: string) => fixed.find((one) => one.type === type);
    feet.push({ num: Boolean(foot('num')), date: Boolean(foot('date')), text: allText(find(foot('footer')?.node, 'txBody')).trim(), title: ['title', 'section'].includes(layoutNow?.id ?? '') });
    const items = things.filter((item) => !item.ph || !FIXED.includes(item.ph.type));
    const say1 = (what: string) => note(what === 'a transition' ? 'transition' : what.includes('pressing') ? 'trigger' : 'animation', page);
    const { anims, auto } = animationsFrom(node, (spid) => (spids.get(page)?.get(spid) ?? []).filter((item) => items.includes(item)), size, say1);
    for (const item of items) if (item.type === 'media' && auto.includes(item.id)) item.auto = true;
    for (const player of [...allOf(node, 'video'), ...allOf(node, 'audio')]) {
      const item = spids.get(page)?.get(anywhere(player, 'spTgt')?.attrs.spid ?? '')?.[0];
      if (item?.type !== 'media') continue;
      if (child(player, 'cMediaNode')?.attrs.mute === '1') item.mute = true;
      if (find(player, 'cMediaNode', 'cTn')?.attrs.repeatCount === 'indefinite') item.loop = true;
    }
    const transition = transitionFrom(node, say1);
    const notes = xml(byType(rels, 'notesSlide'));
    const spoken = (find(notes, 'cSld', 'spTree')?.children ?? []).filter((one) => phOf(one)?.attrs.type === 'body').map((one) => children(child(one, 'txBody'), 'p').map((p) => p.children.map((part) => (part.name === 'br' ? '\n' : part.name === 'pPr' || part.name === 'endParaRPr' ? '' : allText(child(part, 't')))).join('')).join('\n')).join('\n').trim();
    const bg = await backOf(node, page);
    deck.slides.push({
      id: slideIds.get(path)!, layout: layoutNow?.id ?? 'blank', items, ...(bg ? { bg } : {}), ...(spoken ? { notes: spoken } : {}), ...(node.attrs.show === '0' ? { hidden: true } : {}), ...(node.attrs.showMasterSp === '0' ? { hideMaster: true } : {}), ...(transition ? { transition } : {}), ...(anims.length ? { anims: anims as Anim[] } : {}),
    });
  }
  const usual = feet.filter((one) => !one.title);
  const most = (test: (one: typeof feet[number]) => boolean) => usual.length > 0 && usual.filter(test).length * 2 >= usual.length;
  const texts = usual.map((one) => one.text).filter(Boolean);
  const text = texts.sort((a, b) => texts.filter((t) => t === b).length - texts.filter((t) => t === a).length)[0];
  const footer: Footer = { ...(most((one) => one.num) ? { num: true } : {}), ...(most((one) => one.date) ? { date: true } : {}), ...(text && most((one) => Boolean(one.text)) ? { text } : {}) };
  if (Object.keys(footer).length) deck.footer = { ...footer, ...(feet.some((one) => one.title) && feet.filter((one) => one.title).every((one) => !one.num && !one.date && !one.text) ? { skipTitle: true } : {}) };
  if (find(xml(byType(presRels, 'presProps')), 'showPr')?.attrs.loop === '1') deck.loop = true;

  const clean = deckFrom(deck);
  const notes = [...saidOn].map(([what, on]) => { const list = [...on].sort((a, b) => a - b); return `${SAID[what]}${list.length ? ` (slide${list.length > 1 ? 's' : ''} ${list.slice(0, 8).join(', ')}${list.length > 8 ? ' and more' : ''})` : ''}.`; });
  if (Object.keys(files).some((path) => /^ppt\/comments\//.test(path))) notes.push('Comments were left out.');
  return { deck: clean, notes };
}

function allOf(node: XmlNode, name: string): XmlNode[] {
  return node.children.flatMap((one) => (one.name === name ? [one] : allOf(one, name)));
}
