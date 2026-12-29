import { type ChartItem, colorIn, mixed, readableOn, type Theme } from './model.ts';

// Charts on slides, drawn as SVG markup in slide units. No DOM. Hovering a mark
// names it and its value (a <title>), and the chart's data is in the editor.

export const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (value: number) => String(Math.round(value * 10) / 10);

// "1,234", "$5.20" and "12%" are numbers; anything else isn't a value.
export function numberIn(text: string): number | undefined {
  const clean = text.replace(/[\s,$€£¥%]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!clean || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(clean)) return undefined;
  const value = Number(clean);
  return Number.isFinite(value) ? value : undefined;
}
// How the numbers are written: with the sign the first of them has.
export function signsOf(item: ChartItem): { before: string; after: string } {
  const sample = item.series.flatMap((s) => s.values).find((v) => /[$€£¥%]/.test(v)) ?? '';
  return { before: /^[-(\s]*([$€£¥])/.exec(sample)?.[1] ?? '', after: /%\s*$/.test(sample) ? '%' : '' };
}
function signOf(item: ChartItem): (value: number, short?: boolean) => string {
  const { before, after } = signsOf(item);
  return (value, short) => {
    const size = Math.abs(value);
    const text = short && size >= 10_000
      ? size >= 1e9 ? `${trim(size / 1e9)}B` : size >= 1e6 ? `${trim(size / 1e6)}M` : `${trim(size / 1e3)}K`
      : size.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return `${value < 0 ? '−' : ''}${before}${text}${after}`;
  };
}
const trim = (value: number) => String(Math.round(value * 10) / 10);

export const seriesColor = (theme: Theme, index: number, own?: string): string => {
  if (own) return colorIn(theme, own);
  const base = colorIn(theme, `a${(index % 6) + 1}`);
  // Past six the theme has no more, so these are the same ones darker: the
  // editor suggests fewer long before.
  return index < 6 ? base : mixed(base, theme.colors.text, 0.45);
};

// Round numbers for an axis that covers these values, and zero.
export function ticksFor(low: number, high: number, count = 5): number[] {
  const [from, to] = [Math.min(0, low), Math.max(0, high)];
  if (from === to) return [0, 1];
  const rough = (to - from) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough - power * 1e-9) ?? power * 10;
  const start = Math.floor(from / step + 1e-9);
  const end = Math.ceil(to / step - 1e-9);
  return Array.from({ length: end - start + 1 }, (_, i) => Number(((start + i) * step).toPrecision(12)));
}

// Roughly how wide text is, without a page to measure it on.
const widthOf = (text: string, size: number) => [...text].reduce((sum, c) => sum + (/[ilI.,:;|!' ]/.test(c) ? 0.3 : /[mwMW]/.test(c) ? 0.88 : /[A-Z0-9]/.test(c) ? 0.62 : 0.53), 0) * size;
const cut = (text: string, size: number, room: number) => {
  if (widthOf(text, size) <= room) return text;
  let short = text;
  while (short.length > 1 && widthOf(`${short}…`, size) > room) short = short.slice(0, -1);
  return `${short.trimEnd()}…`;
};

type Mark = { x: number; y: number; w: number; h: number; value: number; fill: string; name: string; round: 'top' | 'bottom' | 'left' | 'right' | undefined };
// A bar with its data end rounded and its other end square on the axis.
function bar({ x, y, w, h, fill, name, round }: Mark): string {
  const r = Math.min(8, w / 2, h / 2);
  const d = !round || r <= 0 ? `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`
    : round === 'top' ? `M${n(x)} ${n(y + h)}V${n(y + r)}q0 ${n(-r)} ${n(r)} ${n(-r)}h${n(w - 2 * r)}q${n(r)} 0 ${n(r)} ${n(r)}V${n(y + h)}Z`
      : round === 'bottom' ? `M${n(x)} ${n(y)}V${n(y + h - r)}q0 ${n(r)} ${n(r)} ${n(r)}h${n(w - 2 * r)}q${n(r)} 0 ${n(r)} ${n(-r)}V${n(y)}Z`
        : round === 'right' ? `M${n(x)} ${n(y)}H${n(x + w - r)}q${n(r)} 0 ${n(r)} ${n(r)}v${n(h - 2 * r)}q0 ${n(r)} ${n(-r)} ${n(r)}H${n(x)}Z`
          : `M${n(x + w)} ${n(y)}H${n(x + r)}q${n(-r)} 0 ${n(-r)} ${n(r)}v${n(h - 2 * r)}q0 ${n(r)} ${n(r)} ${n(r)}H${n(x + w)}Z`;
  return `<path d="${d}" fill="${fill}"><title>${escapeXml(name)}</title></path>`;
}

// A smooth line that never rises or falls past its own points.
export function smoothPath(p: Array<[number, number]>): string {
  if (p.length < 3) return `M${p.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`;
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

export function chartSvg(item: ChartItem, theme: Theme): string {
  const { w, h, kind, cats, series } = item;
  const { text, text2, bg } = theme.colors;
  const size = Math.round(Math.min(30, Math.max(14, Math.min(w, h * 1.6) / 34)));
  const grid = mixed(bg, text, 0.14);
  const format = signOf(item);
  const out: string[] = [];
  const label = (value: string, x: number, y: number, more = '', fill = text2, px = size) => `<text x="${n(x)}" y="${n(y)}" font-size="${px}" fill="${fill}" ${more}>${escapeXml(value)}</text>`;
  let top = 0;
  if (item.title) {
    const px = Math.round(size * 1.35);
    out.push(label(cut(item.title, px, w), 0, px, 'font-weight="700"', text, px));
    top = px * 1.9;
  }
  const values = series.map((s) => cats.map((_, i) => numberIn(s.values[i] ?? '')));
  const any = values.some((row) => row.some((v) => v !== undefined));
  if (!any) {
    out.push(label('This chart has no numbers yet', w / 2, h / 2, 'text-anchor="middle"'));
    return out.join('');
  }
  const round = kind === 'pie' || kind === 'donut';
  // The key: one entry a series, or a slice.
  const keys = round ? cats.map((c, i) => ({ name: c, color: seriesColor(theme, i, undefined) })) : series.map((s, i) => ({ name: s.name || `Series ${i + 1}`, color: seriesColor(theme, i, s.color) }));
  if (item.legend && keys.length && !round) {
    let x = 0;
    let y = top + size;
    for (const { name, color } of keys) {
      const shown = cut(name, size, w * 0.45);
      const wide = size * 1.35 + widthOf(shown, size) + size * 1.2;
      if (x && x + wide > w) { x = 0; y += size * 1.5; }
      const swatch = kind === 'line' || kind === 'area' ? `<rect x="${n(x)}" y="${n(y - size * 0.45)}" width="${n(size)}" height="6" rx="3" fill="${color}"/>` : `<rect x="${n(x)}" y="${n(y - size * 0.8)}" width="${n(size * 0.85)}" height="${n(size * 0.85)}" rx="4" fill="${color}"/>`;
      out.push(swatch, label(shown, x + size * 1.35, y, '', text));
      x += wide;
    }
    top = y + size * 1.1;
  }

  if (round) {
    const slices = cats.map((c, i) => ({ name: c, value: Math.max(0, values[0]?.[i] ?? 0), color: seriesColor(theme, i) })).filter((s) => s.value > 0);
    const total = slices.reduce((sum, s) => sum + s.value, 0) || 1;
    const legendWide = item.legend ? Math.min(w * 0.45, Math.max(...slices.map((s) => widthOf(s.name, size)), 0) + size * 3) : 0;
    const beside = item.legend && w > h * 1.15;
    const under = item.legend && !beside ? slices.length * size * 1.55 : 0;
    const r = Math.max(10, Math.min(w - (beside ? legendWide : 0), h - top - under) / 2 - 4);
    const cx = beside ? r + 4 + Math.max(0, (w - legendWide - 2 * r) / 3) : w / 2;
    const cy = top + (h - top - under) / 2;
    const hole = kind === 'donut' ? r * 0.58 : 0;
    let at = -Math.PI / 2;
    for (const s of slices) {
      const turn = (s.value / total) * Math.PI * 2;
      const share = `${trim((s.value / total) * 100)}%`;
      const p = (a: number, radius: number) => `${n(cx + radius * Math.cos(a))} ${n(cy + radius * Math.sin(a))}`;
      const large = turn > Math.PI ? 1 : 0;
      const full = turn > Math.PI * 2 - 1e-6;
      const d = full
        ? `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx - r)} ${n(cy)}Z${hole ? `M${n(cx - hole)} ${n(cy)}A${n(hole)} ${n(hole)} 0 1 0 ${n(cx + hole)} ${n(cy)}A${n(hole)} ${n(hole)} 0 1 0 ${n(cx - hole)} ${n(cy)}Z` : ''}`
        : hole ? `M${p(at, r)}A${n(r)} ${n(r)} 0 ${large} 1 ${p(at + turn, r)}L${p(at + turn, hole)}A${n(hole)} ${n(hole)} 0 ${large} 0 ${p(at, hole)}Z` : `M${n(cx)} ${n(cy)}L${p(at, r)}A${n(r)} ${n(r)} 0 ${large} 1 ${p(at + turn, r)}Z`;
      out.push(`<path d="${d}" fill="${s.color}" stroke="${bg}" stroke-width="${full ? 0 : 5}" stroke-linejoin="round"><title>${escapeXml(`${s.name}: ${format(s.value)} (${share})`)}</title></path>`);
      if (item.labels) {
        const middle = at + turn / 2;
        const where = hole ? (r + hole) / 2 : r * 0.68;
        // Only where the slice has room for it.
        if (turn * where > widthOf(share, size) * 1.15 && (hole ? r - hole : r * 0.6) > size * 1.3) out.push(label(share, cx + where * Math.cos(middle), cy + where * Math.sin(middle) + size * 0.35, 'text-anchor="middle" font-weight="700"', readableOn(theme, s.color)));
      }
      at += turn;
    }
    if (item.legend) {
      const left = beside ? cx + r + size * 1.6 : w / 2 - legendWide / 2;
      const first = beside ? cy - ((slices.length - 1) * size * 1.6) / 2 : h - under + size;
      slices.forEach((s, i) => {
        const y = first + i * size * 1.6;
        out.push(`<rect x="${n(left)}" y="${n(y - size * 0.45)}" width="${n(size * 0.85)}" height="${n(size * 0.85)}" rx="4" fill="${s.color}"/>`, label(cut(s.name, size, w - left - size * 1.5), left + size * 1.35, y + size * 0.32, '', text));
      });
    }
    return out.join('');
  }

  const stacked = Boolean(item.stacked) && (kind === 'column' || kind === 'bar' || kind === 'area');
  const totals = cats.map((_, i) => {
    const row = values.map((v) => v[i] ?? 0);
    return { up: row.filter((v) => v > 0).reduce((a, b) => a + b, 0), down: row.filter((v) => v < 0).reduce((a, b) => a + b, 0) };
  });
  const flat = values.flat().filter((v): v is number => v !== undefined);
  // Lines may start anywhere; whatever is measured from the axis starts at zero.
  const [low, high] = stacked ? [Math.min(...totals.map((t) => t.down)), Math.max(...totals.map((t) => t.up))] : [Math.min(...flat), Math.max(...flat)];
  const sideways = kind === 'bar';
  const ticks = ticksFor(low, high, sideways ? 5 : Math.max(3, Math.min(6, Math.round((h - top) / (size * 4)))));
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];

  if (kind === 'scatter') {
    // The names are the numbers along the bottom.
    const xs = cats.map((c) => numberIn(c));
    const given = xs.filter((v): v is number => v !== undefined);
    const across = given.length ? ticksFor(Math.min(...given), Math.max(...given)) : [0, 1];
    const left = Math.max(...ticks.map((t) => widthOf(format(t, true), size))) + size * 0.8;
    const bottom = h - size * 1.9;
    const px = (v: number) => left + ((v - across[0]) / (across[across.length - 1] - across[0])) * (w - left - size);
    const py = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - top - size * 0.6);
    for (const t of ticks) out.push(`<path d="M${n(left)} ${n(py(t))}H${n(w)}" stroke="${grid}" stroke-width="2"/>`, label(format(t, true), left - size * 0.6, py(t) + size * 0.35, 'text-anchor="end"'));
    for (const t of across) out.push(label(t.toLocaleString('en-US'), px(t), h - size * 0.4, 'text-anchor="middle"'));
    series.forEach((s, si) => xs.forEach((x, i) => {
      const v = values[si][i];
      if (x === undefined || v === undefined) return;
      out.push(`<circle cx="${n(px(x))}" cy="${n(py(v))}" r="11" fill="${seriesColor(theme, si, s.color)}" stroke="${bg}" stroke-width="4"><title>${escapeXml(`${s.name}: ${x}, ${format(v)}`)}</title></circle>`);
    }));
    return out.join('');
  }

  if (sideways) {
    const left = Math.min(w * 0.34, Math.max(0, ...cats.map((c) => widthOf(c, size))) + size * 0.9);
    const right = w - (item.labels ? size * 3 : size * 0.8);
    const bottom = h - size * 1.9;
    const at = (v: number) => left + ((v - min) / (max - min)) * (right - left);
    for (const t of ticks) out.push(`<path d="M${n(at(t))} ${n(top)}V${n(bottom)}" stroke="${t === 0 ? mixed(bg, text, 0.4) : grid}" stroke-width="2"/>`, label(format(t, true), at(t), h - size * 0.4, 'text-anchor="middle"'));
    const band = (bottom - top) / Math.max(1, cats.length);
    const rows = stacked ? 1 : Math.max(1, series.length);
    const thick = Math.min(h * 0.12, (band * 0.72 - (rows - 1) * 4) / rows);
    cats.forEach((c, i) => {
      const middle = top + band * (i + 0.5);
      out.push(label(cut(c, size, left - size * 0.7), left - size * 0.6, middle + size * 0.35, 'text-anchor="end"', text));
      let [plus, minus] = [0, 0];
      series.forEach((s, si) => {
        const v = values[si][i];
        if (v === undefined || (!v && stacked)) return;
        const from = stacked ? (v >= 0 ? plus : minus) : 0;
        if (v >= 0) plus = from + v; else minus = from + v;
        const [a, b] = [at(from), at(from + v)];
        const y = stacked ? middle - thick / 2 : middle - (rows * thick + (rows - 1) * 4) / 2 + si * (thick + 4);
        const last = !stacked || (v >= 0 ? plus === totals[i].up : minus === totals[i].down);
        const wide = Math.abs(b - a) - (last ? 0 : 4);
        const fill = seriesColor(theme, si, s.color);
        out.push(bar({ x: Math.min(a, b) + (v < 0 && !last ? 4 : 0), y, w: Math.max(1, wide), h: thick, value: v, fill, name: `${c}, ${s.name}: ${format(v)}`, round: last ? (v >= 0 ? 'right' : 'left') : undefined }));
        if (item.labels && !stacked && thick > size * 0.75) out.push(label(format(v, true), v >= 0 ? b + size * 0.4 : b - size * 0.4, y + thick / 2 + size * 0.35, v >= 0 ? '' : 'text-anchor="end"', text));
        if (item.labels && stacked && wide > widthOf(format(v, true), size) + size && thick > size * 1.2) out.push(label(format(v, true), (a + b) / 2, y + thick / 2 + size * 0.35, 'text-anchor="middle"', readableOn(theme, fill)));
      });
    });
    return out.join('');
  }

  const left = Math.max(...ticks.map((t) => widthOf(format(t, true), size))) + size * 0.8;
  const bottom = h - size * 1.9;
  const ceiling = top + (item.labels ? size * 1.4 : size * 0.6);
  const py = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - ceiling);
  for (const t of ticks) out.push(`<path d="M${n(left)} ${n(py(t))}H${n(w)}" stroke="${t === 0 ? mixed(bg, text, 0.4) : grid}" stroke-width="2"/>`, label(format(t, true), left - size * 0.6, py(t) + size * 0.35, 'text-anchor="end"'));
  const band = (w - left) / Math.max(1, cats.length);
  // As many names along the bottom as fit side by side.
  const widest = Math.max(...cats.map((c) => widthOf(c, size)), 1);
  const every = widest + size * 0.6 <= band ? 1 : Math.max(1, Math.ceil((Math.min(widest, band * 3) + size * 0.6) / band));
  const lines = kind === 'line' || kind === 'area';
  const px = (i: number) => (lines && cats.length > 1 ? left + size * 0.5 + (i * (w - left - size)) / (cats.length - 1) : left + band * (i + 0.5));
  cats.forEach((c, i) => {
    if (i % every) return;
    const edge = lines && cats.length > 1 ? (i === 0 ? 'start' : i === cats.length - 1 ? 'end' : 'middle') : 'middle';
    out.push(label(cut(c, size, band * every - size * 0.4), px(i), h - size * 0.4, `text-anchor="${edge}"`));
  });
  if (kind === 'column') {
    const rows = stacked ? 1 : Math.max(1, series.length);
    const thick = Math.min(w * 0.09, (band * 0.72 - (rows - 1) * 4) / rows);
    cats.forEach((c, i) => {
      const middle = px(i);
      let [plus, minus] = [0, 0];
      series.forEach((s, si) => {
        const v = values[si][i];
        if (v === undefined || (!v && stacked)) return;
        const from = stacked ? (v >= 0 ? plus : minus) : 0;
        if (v >= 0) plus = from + v; else minus = from + v;
        const [a, b] = [py(from), py(from + v)];
        const x = stacked ? middle - thick / 2 : middle - (rows * thick + (rows - 1) * 4) / 2 + si * (thick + 4);
        const last = !stacked || (v >= 0 ? plus === totals[i].up : minus === totals[i].down);
        const tall = Math.abs(b - a) - (last ? 0 : 4);
        const fill = seriesColor(theme, si, s.color);
        out.push(bar({ x, y: Math.min(a, b) + (v >= 0 && !last ? 4 : 0), w: thick, h: Math.max(1, tall), value: v, fill, name: `${c}, ${s.name}: ${format(v)}`, round: last ? (v >= 0 ? 'top' : 'bottom') : undefined }));
        const shown = format(v, true);
        if (item.labels && !stacked && widthOf(shown, size) < thick + 4 + (rows > 1 ? 0 : band * 0.28)) out.push(label(shown, x + thick / 2, v >= 0 ? b - size * 0.45 : b + size * 1.1, 'text-anchor="middle"', text));
        if (item.labels && stacked && tall > size * 1.5 && widthOf(shown, size) < thick - 4) out.push(label(shown, x + thick / 2, (a + b) / 2 + size * 0.35, 'text-anchor="middle"', readableOn(theme, fill)));
      });
    });
    return out.join('');
  }
  const base = cats.map(() => 0);
  // A value that would sit on another is left out: hovering its point says it.
  const taken: Array<[number, number, number]> = [];
  const free = (x: number, y: number, wide: number) => {
    if (taken.some(([tx, ty, tw]) => Math.abs(tx - x) < (tw + wide) / 2 + size * 0.3 && Math.abs(ty - y) < size * 1.1)) return false;
    taken.push([x, y, wide]);
    return true;
  };
  const drawn = series.map((s, si) => {
    const color = seriesColor(theme, si, s.color);
    const tops = cats.map((_, i) => {
      const v = values[si][i];
      if (stacked) { base[i] += v ?? 0; return base[i]; }
      return v;
    });
    const floor = stacked ? cats.map((_, i) => base[i] - (values[si][i] ?? 0)) : cats.map(() => 0);
    // A gap in the numbers is a gap in the line.
    const runs: number[][] = [];
    tops.forEach((v, i) => { if (v === undefined) return; if (tops[i - 1] === undefined || !i) runs.push([]); runs[runs.length - 1].push(i); });
    const point = (i: number): [number, number] => [px(i), py(tops[i]!)];
    const pathOf = (points: Array<[number, number]>) => (item.smooth ? smoothPath(points) : `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`);
    const under = kind !== 'area' ? '' : runs.map((run) => {
      const back = [...run].reverse().map((i): [number, number] => [px(i), py(floor[i])]);
      return `<path d="${pathOf(run.map(point))}${pathOf(back).replace('M', 'L')}Z" fill="${color}" fill-opacity="${stacked ? 0.55 : 0.14}"/>`;
    }).join('');
    const line = runs.map((run) => `<path d="${pathOf(run.map(point))}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    const few = cats.length <= 16;
    const dots = runs.flat().map((i) => `<circle cx="${n(point(i)[0])}" cy="${n(point(i)[1])}" r="${few || i === cats.length - 1 ? 9 : 14}" fill="${color}" stroke="${bg}" stroke-width="4"${few || i === cats.length - 1 ? '' : ' opacity="0"'}><title>${escapeXml(`${cats[i]}, ${s.name}: ${format(values[si][i] ?? 0)}`)}</title></circle>`).join('');
    // Values where the line turns or ends, not on every point.
    const marks = !item.labels ? '' : runs.flat().filter((i, at, all) => at === 0 || at === all.length - 1 || cats.length <= 8).map((i) => {
      const wide = widthOf(format(values[si][i] ?? 0, true), size);
      const [x, y] = point(i);
      return free(i === 0 ? x + wide / 2 : i === cats.length - 1 ? x - wide / 2 : x, y - size * 0.8, wide) ? label(format(values[si][i] ?? 0, true), x, y - size * 0.8, `text-anchor="${i === 0 ? 'start' : i === cats.length - 1 ? 'end' : 'middle'}"`, text) : '';
    }).join('');
    return { under, line, dots, marks };
  });
  out.push(...drawn.map((d) => d.under).reverse(), ...drawn.map((d) => d.line), ...drawn.map((d) => d.dots), ...drawn.map((d) => d.marks));
  return out.join('');
}

// What a chart shows, for people who can't see it.
export const chartSummary = (item: ChartItem) => item.alt || `${item.title ? `${item.title}. ` : ''}${{ column: 'Column', bar: 'Bar', line: 'Line', area: 'Area', pie: 'Pie', donut: 'Donut', scatter: 'Scatter' }[item.kind]} chart of ${item.series.map((s) => s.name).filter(Boolean).join(', ') || 'values'} for ${item.cats.length} ${item.cats.length === 1 ? 'entry' : 'entries'}.`;
