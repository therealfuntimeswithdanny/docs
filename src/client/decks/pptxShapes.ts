import { child, children, find, type XmlNode } from '../sheets/xml.ts';
import { GEOMS, segmentsOf, type Segment } from './geom.ts';
import { clamp, type CustomPath, EMU_PER_UNIT } from './model.ts';

// Reading the outlines and colors of PowerPoint's shapes.

// --- Colors ---
const PRESETS: Record<string, string> = {
  black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', cyan: '00ffff', aqua: '00ffff', magenta: 'ff00ff', fuchsia: 'ff00ff', gray: '808080', grey: '808080', orange: 'ffa500', purple: '800080', brown: 'a52a2a', pink: 'ffc0cb', navy: '000080', teal: '008080', maroon: '800000', olive: '808000', lime: '00ff00', silver: 'c0c0c0', gold: 'ffd700', violet: 'ee82ee', indigo: '4b0082', beige: 'f5f5dc', ivory: 'fffff0', khaki: 'f0e68c', coral: 'ff7f50', salmon: 'fa8072', tomato: 'ff6347', crimson: 'dc143c', turquoise: '40e0d0', tan: 'd2b48c', orchid: 'da70d6', plum: 'dda0dd', lavender: 'e6e6fa',
  ltGray: 'd3d3d3', lightGray: 'd3d3d3', dkGray: 'a9a9a9', darkGray: 'a9a9a9', dkBlue: '00008b', darkBlue: '00008b', dkGreen: '006400', darkGreen: '006400', dkRed: '8b0000', darkRed: '8b0000', ltBlue: 'add8e6', lightBlue: 'add8e6', ltGreen: '90ee90', lightGreen: '90ee90', steelBlue: '4682b4', skyBlue: '87ceeb', royalBlue: '4169e1', slateGray: '708090', dimGray: '696969', whiteSmoke: 'f5f5f5', cornflowerBlue: '6495ed', dodgerBlue: '1e90ff', forestGreen: '228b22', seaGreen: '2e8b57', firebrick: 'b22222', chocolate: 'd2691e', goldenrod: 'daa520',
};
type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16) || 0) as Rgb;
const hexOf = (rgb: Rgb) => `#${rgb.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
function toHsl([r, g, b]: Rgb): Rgb {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const [top, low] = [Math.max(x, y, z), Math.min(x, y, z)];
  const l = (top + low) / 2;
  const d = top - low;
  if (!d) return [0, 0, l];
  const h = top === x ? ((y - z) / d + 6) % 6 : top === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl([h, s, l]: Rgb): Rgb {
  const at = (n: number) => { const k = (n + h * 12) % 12; return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
  return [at(0), at(8), at(4)];
}
const linear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const curved = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;

export type ReadColor = { color: string; alpha: number };
// `scheme` says what a theme color's name stands for: one of the deck's own
// colors, or a color written out. `phClr` is the color a style was asked for.
export function readColor(holder: XmlNode | undefined, scheme: (name: string) => { color: string; hex: string } | undefined): ReadColor | undefined {
  const node = holder?.children.find((c) => /Clr$/.test(c.name));
  if (!node) return undefined;
  const { val = '' } = node.attrs;
  let color = '';
  let hex = '';
  if (node.name === 'schemeClr') { const found = scheme(val); if (!found) return undefined; ({ color, hex } = found); } else if (node.name === 'srgbClr') hex = `#${val.padStart(6, '0').slice(0, 6)}`;
  else if (node.name === 'sysClr') hex = `#${node.attrs.lastClr ?? (val === 'window' ? 'ffffff' : '000000')}`;
  else if (node.name === 'prstClr') hex = `#${PRESETS[val] ?? '808080'}`;
  else if (node.name === 'hslClr') hex = hexOf(fromHsl([Number(node.attrs.hue) / 21_600_000, Number(node.attrs.sat) / 100_000, Number(node.attrs.lum) / 100_000]));
  else if (node.name === 'scrgbClr') hex = hexOf(['r', 'g', 'b'].map((key) => curved((Number(node.attrs[key]) || 0) / 100_000)) as Rgb);
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  let rgb = rgbOf(hex);
  let alpha = 100;
  let changed = false;
  for (const { name, attrs } of node.children) {
    const v = Number(attrs.val) / 100_000;
    if (name === 'alpha') { alpha = Math.round(clamp(v * 100, 0, 100)); continue; }
    if (!Number.isFinite(v) && !['gray', 'inv', 'comp'].includes(name)) continue;
    const hsl = () => toHsl(rgb);
    const next = ((): Rgb | undefined => {
      switch (name) {
        case 'lumMod': { const [h, s, l] = hsl(); return fromHsl([h, s, clamp(l * v, 0, 1)]); }
        case 'lumOff': { const [h, s, l] = hsl(); return fromHsl([h, s, clamp(l + v, 0, 1)]); }
        case 'lum': { const [h, s] = hsl(); return fromHsl([h, s, clamp(v, 0, 1)]); }
        case 'satMod': { const [h, s, l] = hsl(); return fromHsl([h, clamp(s * v, 0, 1), l]); }
        case 'satOff': { const [h, s, l] = hsl(); return fromHsl([h, clamp(s + v, 0, 1), l]); }
        case 'hueOff': { const [h, s, l] = hsl(); return fromHsl([(h + Number(attrs.val) / 21_600_000 + 1) % 1, s, l]); }
        case 'shade': return rgb.map((c) => curved(linear(c) * v)) as Rgb;
        case 'tint': return rgb.map((c) => curved(linear(c) * v + (1 - v))) as Rgb;
        case 'gray': { const g = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]; return [g, g, g]; }
        case 'inv': return rgb.map((c) => 255 - c) as Rgb;
        default: return undefined;
      }
    })();
    if (next) { rgb = next; changed = true; }
  }
  return { color: color && !changed ? color : hexOf(rgb), alpha };
}

// --- Guides: the small formulas a shape's points can be ---
type Guides = Map<string, number>;
function guidesFor(node: XmlNode, w: number, h: number): (value: string | undefined) => number {
  const known: Guides = new Map(Object.entries({
    w, h, l: 0, t: 0, r: w, b: h, hc: w / 2, vc: h / 2, ss: Math.min(w, h), ls: Math.max(w, h), cd2: 10_800_000, cd4: 5_400_000, cd8: 2_700_000, '3cd4': 16_200_000, '3cd8': 8_100_000, '5cd8': 13_500_000, '7cd8': 18_900_000,
    ...Object.fromEntries([2, 3, 4, 5, 6, 8, 10, 12, 32].flatMap((n) => [[`wd${n}`, w / n], [`hd${n}`, h / n], [`ssd${n}`, Math.min(w, h) / n]])),
  }));
  const get = (value: string | undefined) => (value === undefined ? 0 : known.get(value) ?? (Number(value) || 0));
  const RAD = Math.PI / 10_800_000;
  for (const gd of [...children(child(node, 'avLst'), 'gd'), ...children(child(node, 'gdLst'), 'gd')]) {
    const [op, ...rest] = (gd.attrs.fmla ?? '').trim().split(/\s+/);
    const [x, y, z] = rest.map(get);
    const value = ({
      val: () => x, '*/': () => (x * y) / z, '+-': () => x + y - z, '+/': () => (x + y) / z, '?:': () => (x > 0 ? y : z), abs: () => Math.abs(x), at2: () => Math.atan2(y, x) / RAD, cos: () => x * Math.cos(y * RAD), sin: () => x * Math.sin(y * RAD), tan: () => x * Math.tan(y * RAD),
      cat2: () => x * Math.cos(Math.atan2(z, y)), sat2: () => x * Math.sin(Math.atan2(z, y)), max: () => Math.max(x, y), min: () => Math.min(x, y), mod: () => Math.hypot(x, y, z), pin: () => Math.min(z, Math.max(x, y)), sqrt: () => Math.sqrt(x),
    } as Record<string, () => number>)[op]?.() ?? 0;
    if (gd.attrs.name) known.set(gd.attrs.name, Number.isFinite(value) ? value : 0);
  }
  return get;
}

// A freeform's outline as the deck keeps one: whole numbers, lines and curves.
export function customPath(node: XmlNode, w: number, h: number): CustomPath | undefined {
  const get = guidesFor(node, w * EMU_PER_UNIT, h * EMU_PER_UNIT);
  const steps: Segment[] = [];
  for (const path of children(child(node, 'pathLst'), 'path')) {
    const [kx, ky] = [Number(path.attrs.w) ? w / Number(path.attrs.w) : 1 / EMU_PER_UNIT, Number(path.attrs.h) ? h / Number(path.attrs.h) : 1 / EMU_PER_UNIT];
    let [x, y] = [0, 0];
    for (const step of path.children) {
      const points = children(step, 'pt').flatMap((pt) => [get(pt.attrs.x) * kx, get(pt.attrs.y) * ky]);
      const c = ({ moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q', close: 'Z' } as Record<string, Segment['c']>)[step.name];
      if (step.name === 'arcTo') {
        const [rx, ry, from, sweep] = [get(step.attrs.wR) * kx, get(step.attrs.hR) * ky, get(step.attrs.stAng), get(step.attrs.swAng)];
        for (const p of arc(x, y, rx, ry, (from / 60_000) * (Math.PI / 180), (sweep / 60_000) * (Math.PI / 180))) { steps.push({ c: 'C', p }); [x, y] = p.slice(-2); }
      } else if (c && points.length === { M: 2, L: 2, C: 6, Q: 4, Z: 0 }[c]) { steps.push({ c, p: points }); if (points.length) [x, y] = points.slice(-2); }
    }
  }
  return pathIn(steps, w, h);
}
function arc(x: number, y: number, rx: number, ry: number, start: number, sweep: number): number[][] {
  const [cx, cy] = [x - rx * Math.cos(start), y - ry * Math.sin(start)];
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 0.001));
  const t = (4 / 3) * Math.tan(sweep / count / 4);
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [start + (sweep * i) / count, start + (sweep * (i + 1)) / count];
    return [cx + rx * (Math.cos(a) - t * Math.sin(a)), cy + ry * (Math.sin(a) + t * Math.cos(a)), cx + rx * (Math.cos(b) + t * Math.sin(b)), cy + ry * (Math.sin(b) - t * Math.cos(b)), cx + rx * Math.cos(b), cy + ry * Math.sin(b)];
  });
}
const LONGEST = 40_000;
export function pathIn(steps: Segment[], w: number, h: number): CustomPath | undefined {
  if (!steps.length || steps[0].c !== 'M') return undefined;
  // As fine as fits: a tenth of a unit, or whole ones for a very long outline.
  for (const fine of [10, 1]) {
    const [bw, bh] = [clamp(Math.round(w * fine), 1, 60_000), clamp(Math.round(h * fine), 1, 60_000)];
    const [kx, ky] = [bw / Math.max(1, w), bh / Math.max(1, h)];
    let last = '';
    const d = steps.map(({ c, p }) => {
      const text = `${c}${p.map((v, i) => Math.round(v * (i % 2 ? ky : kx))).join(' ')}`;
      if (c === 'L' && text.slice(1) === last) return '';
      last = p.slice(-2).map((v, i) => Math.round(v * (i ? ky : kx))).join(' ');
      return text;
    }).join('');
    if (d.length <= LONGEST) return { d, w: bw, h: bh };
  }
  return undefined;
}

// --- Shapes with names ---
const BY_PPT = new Map(GEOMS.flatMap((geom) => (geom.ppt && geom.id !== 'pill' ? [[geom.ppt, geom] as const] : [])));
// Ones that are near enough to one the deck has.
const NEAR: Record<string, string> = {
  round1Rect: 'roundRect', round2DiagRect: 'roundRect', snip2SameRect: 'octagon', snip2DiagRect: 'cutRect', snipRoundRect: 'cutRect', plaque: 'roundRect', bevel: 'rect', flowChartAlternateProcess: 'roundRect', flowChartTerminator: 'pill', flowChartInternalStorage: 'flowStored', flowChartPunchedCard: 'cutRect', flowChartPunchedTape: 'flag', flowChartMultidocument: 'flowDocument', flowChartManualOperation: 'trapezoid', flowChartExtract: 'triangle', flowChartMerge: 'triangle', flowChartMagneticDisk: 'flowDatabase', flowChartOnlineStorage: 'flowData', flowChartOfflineStorage: 'triangle', flowChartMagneticTape: 'ellipse', flowChartMagneticDrum: 'flowDatabase', flowChartDisplay: 'pill', flowChartPreparation: 'flowPrep', flowChartSummingJunction: 'ellipse', flowChartOr: 'ellipse', flowChartCollate: 'diamond', flowChartSort: 'diamond', flowChartDelay: 'pill',
  lightningBolt: 'bolt', sun: 'burst', teardrop: 'drop', cube: 'rect', smileyFace: 'ellipse', noSmoking: 'ring', star7: 'star6', star10: 'star8', star12: 'burst', star24: 'burst', star32: 'burst', irregularSeal1: 'burst', irregularSeal2: 'burst', gear6: 'gear', gear9: 'gear', funnel: 'trapezoid', ellipseRibbon: 'ribbon', ellipseRibbon2: 'ribbon', ribbon: 'ribbon', ribbon2: 'ribbon', leftRightRibbon: 'arrowBoth', verticalScroll: 'note', horizontalScroll: 'note', doubleWave: 'flag',
  stripedRightArrow: 'arrowRight', notchedRightArrow: 'arrowRight', curvedRightArrow: 'arrowTurn', curvedLeftArrow: 'arrowTurn', curvedUpArrow: 'arrowTurn', curvedDownArrow: 'arrowTurn', bentArrow: 'arrowBend', bentUpArrow: 'arrowBend', uturnArrow: 'arrowBend', circularArrow: 'arrowTurn', swooshArrow: 'arrowTurn', rightArrowCallout: 'pointer', leftArrowCallout: 'arrowLeft', upArrowCallout: 'arrowUp', downArrowCallout: 'arrowDown', quadArrow: 'plus', leftRightArrowCallout: 'arrowBoth', cloudCallout: 'thought', borderCallout1: 'rect', borderCallout2: 'rect', borderCallout3: 'rect', callout1: 'rect', callout2: 'rect', callout3: 'rect', accentCallout1: 'rect', accentCallout2: 'rect', accentBorderCallout1: 'rect', mathNotEqual: 'mathEqual',
};
const turnOf = (a: number, w: number, h: number): [number, number] => { const r = (a / 60_000) * (Math.PI / 180); return [w / 2 + (w / 2) * Math.cos(r), h / 2 + (h / 2) * Math.sin(r)]; };
// Ones drawn here, with the same adjustments PowerPoint has.
const DRAWN: Record<string, (w: number, h: number, v: Record<string, number>) => string> = {
  pie: (w, h, v) => { const [a, b] = [v.adj1 ?? 0, v.adj2 ?? 16_200_000]; const [p, q] = [turnOf(a, w, h), turnOf(b, w, h)]; return `M${w / 2} ${h / 2}L${p.join(' ')}A${w / 2} ${h / 2} 0 ${((b - a + 21_600_000) % 21_600_000) > 10_800_000 ? 1 : 0} 1 ${q.join(' ')}Z`; },
  chord: (w, h, v) => { const [a, b] = [v.adj1 ?? 2_700_000, v.adj2 ?? 16_200_000]; const [p, q] = [turnOf(a, w, h), turnOf(b, w, h)]; return `M${p.join(' ')}A${w / 2} ${h / 2} 0 ${((b - a + 21_600_000) % 21_600_000) > 10_800_000 ? 1 : 0} 1 ${q.join(' ')}Z`; },
  arc: (w, h, v) => { const [a, b] = [v.adj1 ?? 16_200_000, v.adj2 ?? 0]; const [p, q] = [turnOf(a, w, h), turnOf(b, w, h)]; return `M${p.join(' ')}A${w / 2} ${h / 2} 0 ${((b - a + 21_600_000) % 21_600_000) > 10_800_000 ? 1 : 0} 1 ${q.join(' ')}`; },
  blockArc: (w, h, v) => {
    const [a, b, k] = [v.adj1 ?? 10_800_000, v.adj2 ?? 0, (Math.min(50_000, v.adj3 ?? 25_000) / 100_000) * Math.min(w, h)];
    const large = ((b - a + 21_600_000) % 21_600_000) > 10_800_000 ? 1 : 0;
    const inner = (angle: number) => { const [x, y] = turnOf(angle, w - 2 * k, h - 2 * k); return [x + k, y + k].join(' '); };
    return `M${turnOf(a, w, h).join(' ')}A${w / 2} ${h / 2} 0 ${large} 1 ${turnOf(b, w, h).join(' ')}L${inner(b)}A${w / 2 - k} ${h / 2 - k} 0 ${large} 0 ${inner(a)}Z`;
  },
  halfFrame: (w, h, v) => { const s = Math.min(w, h); const [a, b] = [((v.adj1 ?? 33_333) / 100_000) * s, ((v.adj2 ?? 33_333) / 100_000) * s]; return `M0 0L${w} 0L${w - (a * w) / h} ${a}L${b} ${a}L${b} ${h - (b * h) / w}L0 ${h}Z`; },
  corner: (w, h, v) => { const s = Math.min(w, h); const [a, b] = [((v.adj1 ?? 50_000) / 100_000) * s, ((v.adj2 ?? 50_000) / 100_000) * s]; return `M0 0L${b} 0L${b} ${h - a}L${w} ${h - a}L${w} ${h}L0 ${h}Z`; },
  diagStripe: (w, h, v) => { const k = (v.adj ?? 50_000) / 100_000; return `M0 ${h * k}L${w * k} 0L${w} 0L0 ${h}Z`; },
  heptagon: (w, h) => ring(7, w, h), decagon: (w, h) => ring(10, w, h), dodecagon: (w, h) => ring(12, w, h),
  upDownArrow: (w, h, v) => { const s = Math.min(h / 2, ((v.adj2 ?? 50_000) / 100_000) * w); const k = ((v.adj1 ?? 50_000) / 200_000) * w; const [l, r] = [w / 2 - k, w / 2 + k]; return `M${w / 2} 0L${w} ${s}L${r} ${s}L${r} ${h - s}L${w} ${h - s}L${w / 2} ${h}L0 ${h - s}L${l} ${h - s}L${l} ${s}L0 ${s}Z`; },
  leftBracket: (w, h) => { const r = Math.min(h / 2, w); return `M${w} 0C${w * 0.4} 0 0 ${r * 0.4} 0 ${r}L0 ${h - r}C0 ${h - r * 0.4} ${w * 0.4} ${h} ${w} ${h}`; },
  rightBracket: (w, h) => { const r = Math.min(h / 2, w); return `M0 0C${w * 0.6} 0 ${w} ${r * 0.4} ${w} ${r}L${w} ${h - r}C${w} ${h - r * 0.4} ${w * 0.6} ${h} 0 ${h}`; },
  leftBrace: (w, h) => brace(w, h, false), rightBrace: (w, h) => brace(w, h, true),
  bracketPair: (w, h) => { const r = Math.min(w, h) * 0.17; return `M${r} 0C${r * 0.4} 0 0 ${r * 0.4} 0 ${r}L0 ${h - r}C0 ${h - r * 0.4} ${r * 0.4} ${h} ${r} ${h}M${w - r} 0C${w - r * 0.4} 0 ${w} ${r * 0.4} ${w} ${r}L${w} ${h - r}C${w} ${h - r * 0.4} ${w - r * 0.4} ${h} ${w - r} ${h}`; },
};
const ring = (count: number, w: number, h: number) => `M${Array.from({ length: count }, (_, i) => turnOf(((i * 360) / count - 90) * 60_000, w, h).join(' ')).join('L')}Z`;
const brace = (w: number, h: number, right: boolean) => {
  const [x, m] = [(v: number) => (right ? w - v : v), h / 2];
  const r = Math.min(w / 2, h / 4);
  return `M${x(w)} 0C${x(w / 2)} 0 ${x(w / 2)} ${r * 0.4} ${x(w / 2)} ${r}L${x(w / 2)} ${m - r}C${x(w / 2)} ${m - r * 0.4} ${x(w / 4)} ${m} ${x(0)} ${m}C${x(w / 4)} ${m} ${x(w / 2)} ${m + r * 0.4} ${x(w / 2)} ${m + r}L${x(w / 2)} ${h - r}C${x(w / 2)} ${h - r * 0.4} ${x(w / 2)} ${h} ${x(w)} ${h}`;
};
const OPEN = new Set(['arc', 'leftBracket', 'rightBracket', 'leftBrace', 'rightBrace', 'bracketPair']);

export type ReadGeom = { geom: string; adj?: number; path?: CustomPath; near?: boolean; open?: boolean; flat?: boolean };
export function readGeom(properties: XmlNode | undefined, w: number, h: number): ReadGeom {
  const custom = child(properties, 'custGeom');
  if (custom) {
    const path = customPath(custom, w, h);
    const paths = children(child(custom, 'pathLst'), 'path');
    return path ? { geom: 'custom', path, open: paths.length > 0 && paths.every((p) => p.attrs.fill === 'none') } : { geom: 'rect', near: true };
  }
  const preset = child(properties, 'prstGeom');
  const name = preset?.attrs.prst ?? 'rect';
  const values = Object.fromEntries(children(child(preset, 'avLst'), 'gd').map((gd) => [gd.attrs.name ?? '', Number((gd.attrs.fmla ?? '').replace(/^val\s+/, ''))]));
  const known = BY_PPT.get(name);
  if (known) {
    const adj = known.pptAdj && Object.keys(values).length ? Math.round(clamp(known.pptAdj.from(values, w, h), 0, 1) * 1000) : undefined;
    return { geom: known.id, ...(adj !== undefined && adj !== known.adj ? { adj } : {}) };
  }
  if (DRAWN[name]) {
    const path = pathIn(segmentsOf(DRAWN[name](Math.max(1, w), Math.max(1, h), values)), w, h);
    if (path) return { geom: 'custom', path, open: OPEN.has(name) };
  }
  if (name.startsWith('actionButton')) return { geom: 'rect', near: true };
  return { geom: NEAR[name] ?? 'rect', near: name !== 'flowChartAlternateProcess' && name !== 'flowChartTerminator', flat: name === 'line' };
}
