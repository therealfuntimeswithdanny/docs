// Draws a chart as SVG markup, in pixels, from numbers that were already read.
// No DOM and nothing about where they came from, so any app can use it. Colors
// are whatever `look` says, CSS variables included.

export type DrawnKind = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter';
export type Drawn = {
  kind: DrawnKind;
  title?: string;
  // What each value is for, and its place along the bottom of a scatter chart.
  cats: string[];
  xs?: Array<number | undefined>;
  series: Array<{ name: string; values: Array<number | undefined>; color?: string }>;
  key: boolean;
  labels: boolean;
  stacked: boolean;
  smooth: boolean;
  // Numbers as they're written along the axes and on the chart.
  write: (value: number) => string;
  writeX?: (value: number) => string;
  // Said instead, when there's nothing to draw.
  empty?: string;
};
// `on`: what's readable written over each of the colors.
export type Look = { surface: string; text: string; muted: string; grid: string; axis: string; colors: string[]; on: string[] };

export const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const n = (value: number) => String(Math.round(value * 10) / 10);

const SIZE = 12;
const TITLE = 15;
const PAD = 16;
// Marks: bars no thicker than this, or this with numbers on them, their data
// end rounded this much.
const THICK = 24, WIDE = 44;
const ROUND = 4;

// Round numbers for an axis that covers these values. It starts at zero, unless
// they're all so far from it that they'd take up less than this part of it.
export function ticksFor(low: number, high: number, count = 5, part = 0): number[] {
  const spread = low > 0 ? (high - low) / high : high < 0 ? (high - low) / -low : 1;
  // Closer together than that, they'd all be written the same.
  const far = spread < part && spread > 1e-9;
  const [from, to] = far ? [low, high] : [Math.min(0, low), Math.max(0, high)];
  if (from === to) return [0, 1];
  const rough = (to - from) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough - power * 1e-9) ?? power * 10;
  const start = Math.floor(from / step + 1e-9);
  const end = Math.ceil(to / step - 1e-9);
  return Array.from({ length: end - start + 1 }, (_, i) => Number(((start + i) * step).toPrecision(12)));
}

// Roughly how wide text is, without a page to measure it on.
export const widthOf = (text: string, size = SIZE) => [...text].reduce((sum, c) => sum + (/[ilI.,:;|!' ]/.test(c) ? 0.3 : /[mwMW]/.test(c) ? 0.88 : /[A-Z0-9]/.test(c) ? 0.6 : c.charCodeAt(0) > 0x2e80 ? 1 : 0.53), 0) * size;
export function cut(text: string, room: number, size = SIZE): string {
  if (widthOf(text, size) <= room) return text;
  const letters = [...text];
  while (letters.length > 1 && widthOf(`${letters.join('')}…`, size) > room) letters.pop();
  return `${letters.join('').trimEnd()}…`;
}

// A line through the points: straight, or smooth without ever rising or
// falling past them.
export function linePath(p: Array<[number, number]>, smooth = false): string {
  if (!smooth || p.length < 3) return `M${p.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`;
  const slope = p.slice(1).map(([x, y], i) => (y - p[i][1]) / ((x - p[i][0]) || 1));
  const m = p.map((_, i) => {
    if (!i) return slope[0];
    if (i === p.length - 1) return slope[i - 1];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return p.slice(1).reduce((d, [x, y], i) => {
    const [px, py] = p[i];
    const third = (x - px) / 3;
    return `${d}C${n(px + third)} ${n(py + m[i] * third)} ${n(x - third)} ${n(y - m[i + 1] * third)} ${n(x)} ${n(y)}`;
  }, `M${n(p[0][0])} ${n(p[0][1])}`);
}

type Side = 'top' | 'bottom' | 'left' | 'right';
// A bar: square on the axis, its data end rounded.
function bar(x: number, y: number, w: number, h: number, fill: string, end: Side | undefined): string {
  const r = Math.min(ROUND, end === 'top' || end === 'bottom' ? Math.min(w / 2, h) : Math.min(w, h / 2));
  const q = (dx: number, dy: number, ex: number, ey: number) => `q${n(dx)} ${n(dy)} ${n(ex)} ${n(ey)}`;
  const d = !end || r < 0.5 ? `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`
    : end === 'top' ? `M${n(x)} ${n(y + h)}V${n(y + r)}${q(0, -r, r, -r)}h${n(w - 2 * r)}${q(r, 0, r, r)}V${n(y + h)}Z`
      : end === 'bottom' ? `M${n(x)} ${n(y)}V${n(y + h - r)}${q(0, r, r, r)}h${n(w - 2 * r)}${q(r, 0, r, -r)}V${n(y)}Z`
        : end === 'right' ? `M${n(x)} ${n(y)}H${n(x + w - r)}${q(r, 0, r, r)}v${n(h - 2 * r)}${q(0, r, -r, r)}H${n(x)}Z`
          : `M${n(x + w)} ${n(y)}H${n(x + r)}${q(-r, 0, -r, r)}v${n(h - 2 * r)}${q(0, r, r, r)}H${n(x + w)}Z`;
  return `<path d="${d}" fill="${fill}"/>`;
}

// Points of a scatter chart differ in shape too: any two series can end up
// side by side there.
const SHAPES = ['circle', 'square', 'diamond', 'triangle'] as const;
export const shapeOf = (index: number) => SHAPES[index % SHAPES.length];
function dot(x: number, y: number, r: number, fill: string, ring: string, shape: typeof SHAPES[number] = 'circle'): string {
  const more = `fill="${fill}" stroke="${ring}" stroke-width="2" paint-order="stroke"`;
  if (shape === 'circle') return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${more}/>`;
  if (shape === 'square') return `<path d="M${n(x - r * 0.9)} ${n(y - r * 0.9)}h${n(r * 1.8)}v${n(r * 1.8)}h${n(-r * 1.8)}Z" ${more}/>`;
  if (shape === 'diamond') return `<path d="M${n(x)} ${n(y - r * 1.25)}L${n(x + r * 1.25)} ${n(y)}L${n(x)} ${n(y + r * 1.25)}L${n(x - r * 1.25)} ${n(y)}Z" ${more}/>`;
  return `<path d="M${n(x)} ${n(y - r * 1.15)}L${n(x + r * 1.15)} ${n(y + r * 0.9)}H${n(x - r * 1.15)}Z" ${more}/>`;
}

// What's readable over a color someone picked.
export function readableOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#1f1f1f' : '#ffffff';
}

export type Slice = { name: string; value: number; color: number; from: number[] };
// The parts of a pie. Colors run out, so the smallest past them go together.
export function slicesOf(data: Drawn, most: number): Slice[] {
  const all = data.cats.map((name, i): Slice => ({ name, value: Math.max(0, data.series[0]?.values[i] ?? 0), color: 0, from: [i] })).filter((s) => s.value > 0);
  if (all.length <= most) return all.map((s, i) => ({ ...s, color: i }));
  const kept = new Set([...all].sort((a, b) => b.value - a.value).slice(0, most - 1));
  const rest = all.filter((s) => !kept.has(s));
  return [...all.filter((s) => kept.has(s)), { name: `Other (${rest.length})`, value: rest.reduce((sum, s) => sum + s.value, 0), color: 0, from: rest.flatMap((s) => s.from) }].map((s, i) => ({ ...s, color: i }));
}

// What's hovered is marked data-cat, and data-series where that's one value.
// data-x is where the line that goes with it is.
export function drawChart(data: Drawn, w: number, h: number, look: Look): string {
  const { kind, cats, series, write } = data;
  const out: string[] = [];
  const text = (value: string, x: number, y: number, more = '', fill = look.muted, size = SIZE) => { out.push(`<text pointer-events="none" x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}"${more ? ` ${more}` : ''}>${escapeXml(value)}</text>`); };
  const rule = (d: string, stroke: string) => { out.push(`<path d="${d}" stroke="${stroke}" stroke-width="1" fill="none" shape-rendering="crispEdges"/>`); };
  const color = (i: number) => series[i]?.color || look.colors[i % look.colors.length];
  const over = (i: number) => (series[i]?.color ? readableOn(series[i].color) : look.on[i % look.on.length]);
  let top = PAD;
  if (data.title) {
    text(cut(data.title, w - 2 * PAD, TITLE), PAD, top + TITLE - 3, 'font-weight="700"', look.text, TITLE);
    top += TITLE + 10;
  }
  const values = series.map((s) => cats.map((_, i) => s.values[i]));
  const flat = values.flat().filter((v): v is number => v !== undefined);
  const round = kind === 'pie' || kind === 'donut';
  if (data.empty || !flat.length || (round && !flat.some((v) => v > 0))) {
    const said = data.empty ?? (flat.length ? 'A pie needs numbers above zero' : 'There are no numbers to show yet');
    text(cut(said, w - 2 * PAD), w / 2, (top + h) / 2, 'text-anchor="middle"');
    return out.join('');
  }
  const right = w - PAD;
  const foot = h - PAD;

  if (round) {
    const slices = slicesOf(data, look.colors.length);
    const total = slices.reduce((sum, s) => sum + s.value, 0);
    const own = data.series[0]?.color;
    const fills = slices.map((s) => (slices.length === 1 && own ? own : look.colors[s.color]));
    const beside = data.key && w > h * 1.15;
    const wide = data.key ? Math.min(w * 0.42, Math.max(...slices.map((s) => widthOf(s.name))) + 26) : 0;
    const under = data.key && !beside ? Math.min((h - top) * 0.45, slices.length * 18 + 8) : 0;
    const r = Math.max(8, Math.min(right - PAD - (beside ? wide + PAD : 0), foot - top - under) / 2);
    const cx = beside ? PAD + (right - PAD - wide - PAD) / 2 : w / 2;
    const cy = top + (foot - top - under) / 2;
    const hole = kind === 'donut' ? r * 0.6 : 0;
    let at = -Math.PI / 2;
    const p = (a: number, radius: number) => `${n(cx + radius * Math.cos(a))} ${n(cy + radius * Math.sin(a))}`;
    slices.forEach((s, i) => {
      const turn = (s.value / total) * Math.PI * 2;
      const big = turn > Math.PI ? 1 : 0;
      const ring = (radius: number, way: number) => `M${n(cx - radius)} ${n(cy)}A${n(radius)} ${n(radius)} 0 1 ${way} ${n(cx + radius)} ${n(cy)}A${n(radius)} ${n(radius)} 0 1 ${way} ${n(cx - radius)} ${n(cy)}Z`;
      const d = slices.length === 1 ? `${ring(r, 1)}${hole ? ring(hole, 0) : ''}`
        : hole ? `M${p(at, r)}A${n(r)} ${n(r)} 0 ${big} 1 ${p(at + turn, r)}L${p(at + turn, hole)}A${n(hole)} ${n(hole)} 0 ${big} 0 ${p(at, hole)}Z`
          : `M${n(cx)} ${n(cy)}L${p(at, r)}A${n(r)} ${n(r)} 0 ${big} 1 ${p(at + turn, r)}Z`;
      out.push(`<path class="chart-hit" d="${d}" fill="${fills[i]}" stroke="${look.surface}" stroke-width="${slices.length === 1 ? 0 : 2}" stroke-linejoin="round" data-slice="${i}"/>`);
      if (data.labels) {
        const share = `${Math.round((s.value / total) * 1000) / 10}%`;
        const middle = at + turn / 2;
        const where = hole ? (r + hole) / 2 : r * 0.68;
        // Only where there's room for it: hovering says the rest.
        if (turn * where > widthOf(share) * 1.2 && (hole ? r - hole : r * 0.6) > SIZE * 1.6) text(share, cx + where * Math.cos(middle), cy + where * Math.sin(middle) + 4, 'text-anchor="middle" font-weight="700"', slices.length === 1 && own ? readableOn(own) : look.on[s.color]);
      }
      at += turn;
    });
    if (data.key) {
      const left = beside ? right - wide : Math.max(PAD, w / 2 - wide / 2);
      const line = beside ? Math.min(20, (foot - top) / slices.length) : (under - 8) / slices.length;
      const first = beside ? cy - ((slices.length - 1) * line) / 2 : foot - under + 8 + line / 2;
      slices.forEach((s, i) => {
        out.push(`<rect x="${n(left)}" y="${n(first + i * line - 5)}" width="10" height="10" rx="3" fill="${fills[i]}"/>`);
        text(cut(s.name, right - left - 18), left + 18, first + i * line + 4, '', look.text);
      });
    }
    return out.join('');
  }

  // The key goes over the chart, where the eye already is. One series is named
  // by the title.
  if (data.key && h >= 160 && (series.length > 1 || !data.title)) {
    let x = PAD;
    let y = top + 9;
    for (const [i, { name }] of series.entries()) {
      const shown = cut(name, (right - PAD) * 0.6);
      const wide = 16 + widthOf(shown) + 16;
      if (x > PAD && x + wide - 16 > right) { x = PAD; y += 18; }
      if (kind === 'line' || kind === 'area') out.push(`<rect x="${n(x)}" y="${n(y - 5)}" width="11" height="3" rx="1.5" fill="${color(i)}"/>`);
      else if (kind === 'scatter') out.push(dot(x + 5, y - 4, 4, color(i), look.surface, shapeOf(i)));
      else out.push(`<rect x="${n(x)}" y="${n(y - 9)}" width="10" height="10" rx="3" fill="${color(i)}"/>`);
      text(shown, x + 16, y, '', look.text);
      x += wide;
    }
    top = y + 14;
  }

  const stacked = data.stacked && (kind === 'column' || kind === 'bar' || kind === 'area');
  const totals = cats.map((_, i) => {
    let [up, down] = [0, 0];
    for (const row of values) { const v = row[i] ?? 0; if (v > 0) up += v; else down += v; }
    return { up, down };
  });
  const least = (list: number[]) => list.reduce((a, b) => Math.min(a, b), Infinity);
  const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b), -Infinity);
  // Stacked areas add up as they come, whatever their signs.
  const sums = kind === 'area' && stacked ? cats.flatMap((_, i) => { let sum = 0; return values.map((row) => { sum += row[i] ?? 0; return sum; }); }) : [];
  const [low, high] = sums.length ? [least(sums), most(sums)] : stacked ? [least(totals.map((t) => t.down)), most(totals.map((t) => t.up))] : [least(flat), most(flat)];
  const sideways = kind === 'bar';
  const bottom = foot - 20;
  const ticks = ticksFor(low, high, sideways ? Math.max(2, Math.min(6, Math.floor(w / 90))) : Math.max(1, Math.min(6, Math.floor((bottom - top) / 40))), kind === 'line' ? 1 / 6 : kind === 'scatter' ? 1 / 2 : 0);
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const gutter = Math.min(w * 0.3, Math.max(...ticks.map((t) => widthOf(write(t)))) + 8);

  if (sideways) {
    const left = PAD + Math.min((w - 2 * PAD) * 0.36, Math.max(0, ...cats.map((c) => widthOf(c))) + 8);
    const end = right - Math.max(data.labels && !stacked ? 34 : 6, widthOf(write(max)) / 2 - 8);
    const at = (v: number) => left + ((v - min) / (max - min)) * (end - left);
    for (const t of ticks) {
      rule(`M${n(at(t))} ${n(top)}V${n(bottom)}`, t === 0 ? look.axis : look.grid);
      text(write(t), at(t), foot - 2, 'text-anchor="middle"');
    }
    const band = (bottom - top) / cats.length;
    const every = Math.max(1, Math.ceil(15 / band));
    const rows = stacked ? 1 : series.length;
    const gap = Math.min(2, band * 0.04);
    const thick = Math.max(0.5, Math.min(data.labels ? WIDE : THICK, (band * 0.76 - (rows - 1) * gap) / rows));
    cats.forEach((c, i) => {
      const middle = top + band * (i + 0.5);
      if (i % every === 0) text(cut(c, left - PAD - 6), left - 8, middle + 4, 'text-anchor="end"');
      let [plus, minus] = [0, 0];
      series.forEach((_, si) => {
        const v = values[si][i];
        if (v === undefined || (!v && stacked)) return;
        const from = stacked ? (v >= 0 ? plus : minus) : 0;
        if (v >= 0) plus = from + v; else minus = from + v;
        const [a, b] = [at(from), at(from + v)];
        const y = stacked ? middle - thick / 2 : middle - (rows * thick + (rows - 1) * gap) / 2 + si * (thick + gap);
        const last = !stacked || (v >= 0 ? plus === totals[i].up : minus === totals[i].down);
        const full = Math.abs(b - a);
        const spare = last || full < 5 ? 0 : 2;
        out.push(bar(Math.min(a, b) + (v < 0 ? spare : 0), y, Math.max(0.5, full - spare), thick, color(si), last ? (v >= 0 ? 'right' : 'left') : undefined));
        const said = write(v);
        if (data.labels && !stacked && thick > 9) text(said, v >= 0 ? b + 4 : b - 4, y + thick / 2 + 4, v >= 0 ? '' : 'text-anchor="end"', look.text, 11);
        if (data.labels && stacked && full > widthOf(said, 11) + 8 && thick > 13) text(said, (a + b) / 2, y + thick / 2 + 4, 'text-anchor="middle"', over(si), 11);
      });
      out.push(`<rect class="chart-hit" x="${n(PAD)}" y="${n(top + band * i)}" width="${n(right - PAD)}" height="${n(band)}" fill="transparent" data-cat="${i}"/>`);
    });
    return out.join('');
  }

  const left = PAD + gutter;
  const ceiling = top + (data.labels ? 14 : 4);
  const py = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - ceiling);
  for (const t of ticks) {
    rule(`M${n(left)} ${n(py(t))}H${n(right)}`, t === 0 ? look.axis : look.grid);
    text(cut(write(t), gutter - 6), left - 8, py(t) + 4, 'text-anchor="end"');
  }

  if (kind === 'scatter') {
    const xs = cats.map((_, i) => data.xs?.[i]);
    const given = xs.filter((v): v is number => v !== undefined);
    const writeX = data.writeX ?? write;
    const across = given.length ? ticksFor(least(given), most(given), Math.max(2, Math.min(7, Math.floor(w / 80))), 1 / 2) : [0, 1];
    const px = (v: number) => left + 6 + ((v - across[0]) / (across[across.length - 1] - across[0])) * (right - left - 12);
    if (!given.length) { text('The first column has no numbers to place points by', (left + right) / 2, (top + bottom) / 2, 'text-anchor="middle"'); return out.join(''); }
    for (const t of across) text(writeX(t), px(t), foot - 2, 'text-anchor="middle"');
    const marks: string[] = [];
    series.forEach((_, si) => xs.forEach((x, i) => {
      const v = values[si][i];
      if (x === undefined || v === undefined) return;
      out.push(dot(px(x), py(v), 4.5, color(si), look.surface, shapeOf(si)));
      marks.push(`<circle class="chart-hit" cx="${n(px(x))}" cy="${n(py(v))}" r="11" fill="transparent" data-cat="${i}" data-series="${si}"/>`);
    }));
    out.push(...marks);
    return out.join('');
  }

  const lines = kind === 'line' || kind === 'area';
  const band = (right - left) / cats.length;
  const step = lines && cats.length > 1 ? (right - left - 12) / (cats.length - 1) : band;
  const px = (i: number) => (lines && cats.length > 1 ? left + 6 + i * step : left + band * (i + 0.5));
  // As many names along the bottom as fit side by side.
  const widest = Math.max(...cats.map((c) => widthOf(c)), 1);
  const every = widest + 10 <= step ? 1 : Math.max(1, Math.ceil((Math.min(widest, Math.max(step, 90)) + 10) / step));
  let written = -Infinity;
  cats.forEach((c, i) => {
    if (i % every) return;
    const shown = cut(c, Math.max(8, step * every - 8));
    const half = widthOf(shown) / 2;
    const x = Math.max(6 + half, Math.min(w - 6 - half, px(i)));
    // The last one, moved in from the edge, may no longer fit.
    if (x - half < written + 4) return;
    written = x + half;
    text(shown, x, foot - 2, 'text-anchor="middle"');
  });

  // Written over whatever is behind, but not over each other: hovering says it.
  const labels: Array<[string, number, number]> = [];
  const label = (said: string, x: number, y: number) => {
    const wide = widthOf(said, 11);
    const middle = Math.max(left + wide / 2, Math.min(right - wide / 2, x));
    if (!labels.some(([other, ox, oy]) => Math.abs(ox - middle) < (widthOf(other, 11) + wide) / 2 + 3 && Math.abs(oy - y) < 12)) labels.push([said, middle, y]);
  };
  const writeLabels = () => { for (const [said, x, y] of labels) text(said, x, y, `text-anchor="middle" stroke="${look.surface}" stroke-width="3" paint-order="stroke" stroke-linejoin="round"`, look.text, 11); };

  if (kind === 'column') {
    const rows = stacked ? 1 : series.length;
    const gap = Math.min(2, band * 0.04);
    const thick = Math.max(0.5, Math.min(data.labels ? WIDE : THICK, (band * 0.76 - (rows - 1) * gap) / rows));
    cats.forEach((_, i) => {
      const middle = px(i);
      let [plus, minus] = [0, 0];
      series.forEach((_s, si) => {
        const v = values[si][i];
        if (v === undefined || (!v && stacked)) return;
        const from = stacked ? (v >= 0 ? plus : minus) : 0;
        if (v >= 0) plus = from + v; else minus = from + v;
        const [a, b] = [py(from), py(from + v)];
        const x = stacked ? middle - thick / 2 : middle - (rows * thick + (rows - 1) * gap) / 2 + si * (thick + gap);
        const last = !stacked || (v >= 0 ? plus === totals[i].up : minus === totals[i].down);
        const full = Math.abs(b - a);
        const spare = last || full < 5 ? 0 : 2;
        out.push(bar(x, Math.min(a, b) + (v >= 0 ? spare : 0), thick, Math.max(0.5, full - spare), color(si), last ? (v >= 0 ? 'top' : 'bottom') : undefined));
        const said = write(v);
        if (data.labels && !stacked && widthOf(said, 11) < band) label(said, x + thick / 2, v >= 0 ? b - 5 : b + 12);
        if (data.labels && stacked && full > 17 && widthOf(said, 11) < thick) text(said, x + thick / 2, (a + b) / 2 + 4, 'text-anchor="middle"', over(si), 11);
      });
      out.push(`<rect class="chart-hit" x="${n(left + band * i)}" y="${n(top)}" width="${n(band)}" height="${n(bottom - top)}" fill="transparent" data-cat="${i}"/>`);
    });
    writeLabels();
    return out.join('');
  }

  const base = cats.map(() => 0);
  const few = cats.length <= 24;
  const drawn = series.map((_, si) => {
    const floor = [...base];
    const tops = cats.map((_c, i) => {
      const v = values[si][i];
      if (!stacked) return v;
      base[i] += v ?? 0;
      return base[i];
    });
    // A gap in the numbers is a gap in the line.
    const runs: number[][] = [];
    tops.forEach((v, i) => { if (v === undefined) return; if (!i || tops[i - 1] === undefined) runs.push([]); runs[runs.length - 1].push(i); });
    const point = (i: number): [number, number] => [px(i), py(tops[i]!)];
    const zero = Math.max(min, Math.min(max, 0));
    const under = kind !== 'area' ? '' : runs.map((run) => {
      const back = [...run].reverse().map((i): [number, number] => [px(i), py(stacked ? floor[i] : zero)]);
      return `<path d="${linePath(run.map(point), data.smooth)}${linePath(back, data.smooth && stacked).replace('M', 'L')}Z" fill="${color(si)}" fill-opacity="${stacked ? 0.35 : 0.12}"/>`;
    }).join('');
    const line = runs.map((run) => `<path d="${linePath(run.map(point), data.smooth)}" fill="none" stroke="${color(si)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    // Points of their own only while they can be told apart, or have no line.
    const dots = runs.map((run) => run.filter(() => few || run.length === 1).map((i) => dot(...point(i), 4, color(si), look.surface)).join('')).join('');
    if (data.labels) {
      runs.flat().filter((i, k, all) => cats.length <= 12 || k === 0 || k === all.length - 1).forEach((i) => {
        const said = write(values[si][i] ?? 0);
        const [x, y] = point(i);
        label(said, x, y - 9);
      });
    }
    return { under, line, dots };
  });
  out.push(...drawn.map((d) => d.under), ...drawn.map((d) => d.line), ...drawn.map((d) => d.dots));
  writeLabels();
  cats.forEach((_, i) => {
    const from = cats.length > 1 ? Math.max(left, px(i) - step / 2) : left;
    const to = cats.length > 1 ? Math.min(right, px(i) + step / 2) : right;
    out.push(`<rect class="chart-hit" x="${n(from)}" y="${n(top)}" width="${n(to - from)}" height="${n(bottom - top)}" fill="transparent" data-cat="${i}" data-x="${n(px(i))}" data-y1="${n(top)}" data-y2="${n(bottom)}"/>`);
  });
  return out.join('');
}
