import { type Anchor, type LineItem, turned } from './model.ts';

// The shapes a slide can have, each as an SVG path for a box of any size, and
// the paths of lines and connectors. No DOM: the PowerPoint files use these too.

export type GeomGroup = 'basic' | 'arrows' | 'callouts' | 'stars' | 'flow' | 'math' | 'art';
export type Geom = {
  id: string; name: string; group: GeomGroup;
  // `k` is the shape's one adjustment, 0 to 1.
  path: (w: number, h: number, k: number) => string;
  // The adjustment it starts with, in thousandths, and where its handle is.
  adj?: number;
  handle?: { at: (w: number, h: number, k: number) => [number, number]; to: (x: number, y: number, w: number, h: number) => number };
  // Where text goes, as parts of the box: left, top, right, bottom.
  text?: [number, number, number, number] | ((w: number, h: number, k: number) => [number, number, number, number]);
  // PowerPoint's name for it, and its adjustments. Without one it's saved as a drawing.
  ppt?: string;
  pptAdj?: { to: (k: number, w: number, h: number) => Array<[string, number]>; from: (values: Record<string, number>, w: number, h: number) => number };
  hole?: boolean;
};

const n = (value: number) => String(Math.round(value * 100) / 100);
const poly = (points: Array<[number, number]>) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
const scaled = (points: Array<[number, number]>) => (w: number, h: number) => poly(points.map(([x, y]) => [x * w, y * h]));
const ellipse = (x: number, y: number, w: number, h: number, back = false) => {
  const [rx, ry, cy] = [w / 2, h / 2, y + h / 2];
  const turn = back ? 0 : 1;
  return `M${n(x)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 ${turn} ${n(x + w)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 ${turn} ${n(x)} ${n(cy)}Z`;
};
const round = (x: number, y: number, w: number, h: number, r: number) => {
  const c = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M${n(x + c)} ${n(y)}H${n(x + w - c)}A${n(c)} ${n(c)} 0 0 1 ${n(x + w)} ${n(y + c)}V${n(y + h - c)}A${n(c)} ${n(c)} 0 0 1 ${n(x + w - c)} ${n(y + h)}H${n(x + c)}A${n(c)} ${n(c)} 0 0 1 ${n(x)} ${n(y + h - c)}V${n(y + c)}A${n(c)} ${n(c)} 0 0 1 ${n(x + c)} ${n(y)}Z`;
};
const star = (count: number, inner: number) => (w: number, h: number, k = inner) => poly(Array.from({ length: count * 2 }, (_, i) => {
  const a = (i * Math.PI) / count - Math.PI / 2;
  const r = i % 2 ? k : 1;
  return [w / 2 + (w / 2) * r * Math.cos(a), h / 2 + (h / 2) * r * Math.sin(a)];
}));
const regular = (count: number, start = -90) => (w: number, h: number) => poly(Array.from({ length: count }, (_, i) => {
  const a = ((i * 360) / count + start) * (Math.PI / 180);
  return [w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)];
}));
const within = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

// A block arrow: `k` is the length of its head as a part of its short side.
const arrow = (w: number, h: number, k: number) => {
  const head = Math.min(w, k * h);
  return poly([[0, h * 0.25], [w - head, h * 0.25], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h * 0.75], [0, h * 0.75]]);
};
const turnPath = (path: string, map: (x: number, y: number) => [number, number]) => path.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x: string, y: string) => map(Number(x), Number(y)).map(n).join(' '));
const pptArrow: Geom['pptAdj'] = {
  to: (k) => [['adj1', 50000], ['adj2', Math.round(k * 100000)]],
  from: (v) => within((v.adj2 ?? 50000) / 100000, 0.1, 3),
};
const cornerAdj = (name = 'adj'): NonNullable<Geom['pptAdj']> => ({ to: (k) => [[name, Math.round(k * 100000)]], from: (v) => within((v[name] ?? 16667) / 100000, 0, 0.5) });
const alongTop = (high = 0.5): Geom['handle'] => ({ at: (w, h, k) => [Math.min(w, h) * k, 0], to: (x, _y, w, h) => within(x / Math.min(w, h), 0, high) });

// A speech bubble's tail comes out of its bottom left; `k` is how far.
const bubble = (corner: (w: number, h: number) => number) => (w: number, h: number, k: number) => {
  const body = h / (1 + k);
  const r = Math.min(corner(w, body), w / 2, body / 2);
  const c = (x: number, y: number) => (r ? `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}` : '');
  return `M${n(r)} 0H${n(w - r)}${c(w, r)}V${n(body - r)}${c(w - r, body)}H${n(w * 0.42)}L${n(w * 0.16)} ${n(h)}L${n(w * 0.18)} ${n(body)}H${n(r)}${c(0, body - r)}V${n(r)}${c(r, 0)}Z`;
};
const bubbleHandle: Geom['handle'] = { at: (w, h) => [w * 0.16, h], to: (_x, y, _w, h) => within((y - h * 0.78) / (h * 0.78), 0.05, 1) };
const bubbleText: Geom['text'] = (_w, _h, k) => [0.03, 0.02, 0.97, 1 / (1 + k)];
// PowerPoint's box leaves the tail out, and says where its tip is from the middle.
const pptBubble: Geom['pptAdj'] = { to: (k) => [['adj1', -34000], ['adj2', Math.round((0.5 + k) * 100000)]], from: (v) => within(((v.adj2 ?? 62500) / 100000) - 0.5, 0.05, 1) };

const cloud = (w: number, h: number) => {
  const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`;
  return `M${p(0.2, 0.86)}C${p(0.06, 0.88)} ${p(-0.02, 0.72)} ${p(0.06, 0.6)}C${p(-0.04, 0.46)} ${p(0.03, 0.29)} ${p(0.16, 0.29)}C${p(0.18, 0.1)} ${p(0.36, 0.03)} ${p(0.46, 0.13)}C${p(0.55, -0.03)} ${p(0.77, 0.0)} ${p(0.8, 0.17)}C${p(0.95, 0.17)} ${p(1.02, 0.34)} ${p(0.95, 0.46)}C${p(1.04, 0.6)} ${p(0.98, 0.78)} ${p(0.84, 0.79)}C${p(0.78, 0.94)} ${p(0.6, 0.97)} ${p(0.51, 0.87)}C${p(0.42, 1.01)} ${p(0.25, 1.0)} ${p(0.2, 0.86)}Z`;
};
const gear = (w: number, h: number) => {
  const teeth = 9;
  const points: Array<[number, number]> = [];
  for (let i = 0; i < teeth; i += 1) {
    for (const [part, r] of [[-0.32, 0.76], [-0.2, 1], [0.2, 1], [0.32, 0.76]]) {
      const a = ((i + part) * 2 * Math.PI) / teeth - Math.PI / 2;
      points.push([w / 2 + (w / 2) * r * Math.cos(a), h / 2 + (h / 2) * r * Math.sin(a)]);
    }
  }
  return `${poly(points)}${ellipse(w * 0.34, h * 0.34, w * 0.32, h * 0.32, true)}`;
};

export const GEOMS: Geom[] = [
  // --- Basic ---
  { id: 'rect', name: 'Rectangle', group: 'basic', path: (w, h) => `M0 0H${n(w)}V${n(h)}H0Z`, ppt: 'rect' },
  { id: 'roundRect', name: 'Rounded rectangle', group: 'basic', adj: 167, path: (w, h, k) => round(0, 0, w, h, Math.min(w, h) * k), handle: alongTop(), ppt: 'roundRect', pptAdj: cornerAdj() },
  { id: 'pill', name: 'Pill', group: 'basic', path: (w, h) => round(0, 0, w, h, Math.min(w, h) / 2), text: [0.08, 0, 0.92, 1], ppt: 'roundRect', pptAdj: { to: () => [['adj', 50000]], from: () => 0.5 } },
  { id: 'ellipse', name: 'Oval', group: 'basic', path: (w, h) => ellipse(0, 0, w, h), text: [0.146, 0.146, 0.854, 0.854], ppt: 'ellipse' },
  { id: 'triangle', name: 'Triangle', group: 'basic', adj: 500, path: (w, h, k) => poly([[w * k, 0], [w, h], [0, h]]), handle: { at: (w, _h, k) => [w * k, 0], to: (x, _y, w) => within(x / w) }, text: [0.25, 0.5, 0.75, 1], ppt: 'triangle', pptAdj: { to: (k) => [['adj', Math.round(k * 100000)]], from: (v) => within((v.adj ?? 50000) / 100000) } },
  { id: 'rightTriangle', name: 'Right triangle', group: 'basic', path: scaled([[0, 0], [1, 1], [0, 1]]), text: [0.06, 0.55, 0.6, 0.95], ppt: 'rtTriangle' },
  { id: 'diamond', name: 'Diamond', group: 'basic', path: scaled([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]), text: [0.25, 0.25, 0.75, 0.75], ppt: 'diamond' },
  { id: 'parallelogram', name: 'Parallelogram', group: 'basic', adj: 250, path: (w, h, k) => { const s = Math.min(w, h * k); return poly([[s, 0], [w, 0], [w - s, h], [0, h]]); }, handle: alongTop(1), text: [0.14, 0.05, 0.86, 0.95], ppt: 'parallelogram', pptAdj: { to: (k, w, h) => [['adj', Math.round((k * h * 100000) / Math.min(w, h))]], from: (v, w, h) => within(((v.adj ?? 25000) / 100000) * (Math.min(w, h) / h)) } },
  { id: 'trapezoid', name: 'Trapezoid', group: 'basic', adj: 250, path: (w, h, k) => { const s = Math.min(w / 2, Math.min(w, h) * k); return poly([[s, 0], [w - s, 0], [w, h], [0, h]]); }, handle: alongTop(1), text: [0.14, 0.2, 0.86, 1], ppt: 'trapezoid', pptAdj: { to: (k) => [['adj', Math.round(k * 100000)]], from: (v) => within((v.adj ?? 25000) / 100000) } },
  { id: 'pentagon', name: 'Pentagon', group: 'basic', path: scaled([[0.5, 0], [1, 0.382], [0.809, 1], [0.191, 1], [0, 0.382]]), text: [0.18, 0.2, 0.82, 1], ppt: 'pentagon' },
  { id: 'hexagon', name: 'Hexagon', group: 'basic', adj: 250, path: (w, h, k) => { const s = Math.min(w / 2, Math.min(w, h) * k); return poly([[s, 0], [w - s, 0], [w, h / 2], [w - s, h], [s, h], [0, h / 2]]); }, handle: alongTop(0.5), text: [0.12, 0.1, 0.88, 0.9], ppt: 'hexagon', pptAdj: { to: (k) => [['adj', Math.round(k * 100000)], ['vf', 115470]], from: (v) => within((v.adj ?? 25000) / 100000, 0, 0.5) } },
  { id: 'octagon', name: 'Octagon', group: 'basic', adj: 293, path: (w, h, k) => { const s = Math.min(w, h) * k; return poly([[s, 0], [w - s, 0], [w, s], [w, h - s], [w - s, h], [s, h], [0, h - s], [0, s]]); }, handle: alongTop(), text: [0.1, 0.1, 0.9, 0.9], ppt: 'octagon', pptAdj: { to: (k) => [['adj', Math.round(k * 100000)]], from: (v) => within((v.adj ?? 29289) / 100000, 0, 0.5) } },
  { id: 'cutRect', name: 'Cut corner', group: 'basic', adj: 200, path: (w, h, k) => { const s = Math.min(w, h) * k; return poly([[0, 0], [w - s, 0], [w, s], [w, h], [0, h]]); }, handle: { at: (w, h, k) => [w - Math.min(w, h) * k, 0], to: (x, _y, w, h) => within((w - x) / Math.min(w, h), 0, 0.5) }, ppt: 'snip1Rect', pptAdj: cornerAdj() },
  { id: 'tabRect', name: 'Rounded top', group: 'basic', adj: 200, path: (w, h, k) => { const r = Math.min(w, h) * k; return `M0 ${n(h)}V${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h)}Z`; }, handle: alongTop(), ppt: 'round2SameRect', pptAdj: { to: (k) => [['adj1', Math.round(k * 100000)], ['adj2', 0]], from: (v) => within((v.adj1 ?? 16667) / 100000, 0, 0.5) } },
  { id: 'plus', name: 'Cross', group: 'basic', adj: 330, path: (w, h, k) => { const s = Math.min(w, h) * k; return poly([[s, 0], [w - s, 0], [w - s, s], [w, s], [w, h - s], [w - s, h - s], [w - s, h], [s, h], [s, h - s], [0, h - s], [0, s], [s, s]]); }, handle: alongTop(0.49), text: [0.1, 0.33, 0.9, 0.67], ppt: 'plus', pptAdj: { to: (k) => [['adj', Math.round(k * 100000)]], from: (v) => within((v.adj ?? 25000) / 100000, 0, 0.5) } },
  { id: 'ring', name: 'Ring', group: 'basic', adj: 200, hole: true, path: (w, h, k) => { const s = Math.min(w, h) * k; return `${ellipse(0, 0, w, h)}${ellipse(s, s, w - 2 * s, h - 2 * s, true)}`; }, handle: { at: (w, h, k) => [Math.min(w, h) * k, h / 2], to: (x, _y, w, h) => within(x / Math.min(w, h), 0.01, 0.5) }, text: [0.25, 0.25, 0.75, 0.75], ppt: 'donut', pptAdj: { to: (k) => [['adj', Math.round(k * 100000)]], from: (v) => within((v.adj ?? 25000) / 100000, 0.01, 0.5) } },
  { id: 'frame', name: 'Frame', group: 'basic', adj: 120, hole: true, path: (w, h, k) => { const s = Math.min(w, h) * k; return `M0 0H${n(w)}V${n(h)}H0ZM${n(s)} ${n(s)}V${n(h - s)}H${n(w - s)}V${n(s)}Z`; }, handle: alongTop(), text: [0.15, 0.15, 0.85, 0.85], ppt: 'frame', pptAdj: { to: (k) => [['adj1', Math.round(k * 100000)]], from: (v) => within((v.adj1 ?? 12500) / 100000, 0, 0.5) } },
  { id: 'halfCircle', name: 'Half circle', group: 'basic', path: (w, h) => `M0 ${n(h)}A${n(w / 2)} ${n(h)} 0 0 1 ${n(w)} ${n(h)}Z`, text: [0.18, 0.4, 0.82, 1] },
  { id: 'quarter', name: 'Quarter circle', group: 'basic', path: (w, h) => `M0 ${n(h)}V0A${n(w)} ${n(h)} 0 0 1 ${n(w)} ${n(h)}Z`, text: [0.05, 0.35, 0.68, 0.95] },
  { id: 'heart', name: 'Heart', group: 'basic', path: (w, h) => { const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`; return `M${p(0.5, 1)}C${p(0.1, 0.7)} ${p(0, 0.5)} ${p(0, 0.28)}C${p(0, -0.05)} ${p(0.4, -0.12)} ${p(0.5, 0.22)}C${p(0.6, -0.12)} ${p(1, -0.05)} ${p(1, 0.28)}C${p(1, 0.5)} ${p(0.9, 0.7)} ${p(0.5, 1)}Z`; }, text: [0.17, 0.2, 0.83, 0.65], ppt: 'heart' },
  { id: 'cloud', name: 'Cloud', group: 'basic', path: cloud, text: [0.16, 0.25, 0.84, 0.78], ppt: 'cloud' },
  { id: 'drop', name: 'Drop', group: 'basic', path: (w, h) => `M${n(w / 2)} 0C${n(w * 0.72)} ${n(h * 0.3)} ${n(w)} ${n(h * 0.45)} ${n(w)} ${n(h * 0.66)}A${n(w / 2)} ${n(h * 0.34)} 0 0 1 0 ${n(h * 0.66)}C0 ${n(h * 0.45)} ${n(w * 0.28)} ${n(h * 0.3)} ${n(w / 2)} 0Z`, text: [0.15, 0.45, 0.85, 0.9] },
  { id: 'bolt', name: 'Bolt', group: 'basic', path: scaled([[0.62, 0], [0.12, 0.56], [0.46, 0.56], [0.34, 1], [0.88, 0.4], [0.54, 0.4]]) },
  { id: 'moon', name: 'Moon', group: 'basic', path: (w, h) => `M${n(w)} 0A${n(w)} ${n(h / 2)} 0 0 0 ${n(w)} ${n(h)}A${n(w * 0.62)} ${n(h * 0.52)} 0 0 1 ${n(w)} 0Z`, ppt: 'moon' },
  { id: 'gear', name: 'Gear', group: 'basic', path: gear, hole: true },
  // --- Arrows ---
  { id: 'arrowRight', name: 'Right arrow', group: 'arrows', adj: 500, path: arrow, handle: { at: (w, h, k) => [w - Math.min(w, k * h), 0], to: (x, _y, w, h) => within((w - x) / h, 0.1, 1) }, text: [0, 0.25, 0.85, 0.75], ppt: 'rightArrow', pptAdj: pptArrow },
  { id: 'arrowLeft', name: 'Left arrow', group: 'arrows', adj: 500, path: (w, h, k) => turnPath(arrow(w, h, k), (x, y) => [w - x, y]), handle: { at: (w, h, k) => [Math.min(w, k * h), 0], to: (x, _y, _w, h) => within(x / h, 0.1, 1) }, text: [0.15, 0.25, 1, 0.75], ppt: 'leftArrow', pptAdj: pptArrow },
  { id: 'arrowUp', name: 'Up arrow', group: 'arrows', adj: 500, path: (w, h, k) => turnPath(arrow(h, w, k), (x, y) => [y, h - x]), handle: { at: (w, h, k) => [0, Math.min(h, k * w)], to: (_x, y, w) => within(y / w, 0.1, 1) }, text: [0.25, 0.2, 0.75, 1], ppt: 'upArrow', pptAdj: pptArrow },
  { id: 'arrowDown', name: 'Down arrow', group: 'arrows', adj: 500, path: (w, h, k) => turnPath(arrow(h, w, k), (x, y) => [y, x]), handle: { at: (w, h, k) => [0, h - Math.min(h, k * w)], to: (_x, y, w, h) => within((h - y) / w, 0.1, 1) }, text: [0.25, 0, 0.75, 0.8], ppt: 'downArrow', pptAdj: pptArrow },
  { id: 'arrowBoth', name: 'Two-way arrow', group: 'arrows', adj: 500, path: (w, h, k) => { const s = Math.min(w / 2, k * h); return poly([[0, h / 2], [s, 0], [s, h * 0.25], [w - s, h * 0.25], [w - s, 0], [w, h / 2], [w - s, h], [w - s, h * 0.75], [s, h * 0.75], [s, h]]); }, handle: { at: (w, h, k) => [Math.min(w / 2, k * h), 0], to: (x, _y, _w, h) => within(x / h, 0.1, 1) }, text: [0.12, 0.25, 0.88, 0.75], ppt: 'leftRightArrow', pptAdj: pptArrow },
  { id: 'chevron', name: 'Chevron', group: 'arrows', adj: 400, path: (w, h, k) => { const s = Math.min(w, h * k); return poly([[0, 0], [w - s, 0], [w, h / 2], [w - s, h], [0, h], [s, h / 2]]); }, handle: { at: (w, h, k) => [w - Math.min(w, h * k), 0], to: (x, _y, w, h) => within((w - x) / h) }, text: [0.18, 0, 0.82, 1], ppt: 'chevron', pptAdj: { to: (k, w, h) => [['adj', Math.round((k * h * 100000) / Math.min(w, h))]], from: (v, w, h) => within(((v.adj ?? 50000) / 100000) * (Math.min(w, h) / h)) } },
  { id: 'pointer', name: 'Pointer', group: 'arrows', adj: 400, path: (w, h, k) => { const s = Math.min(w, h * k); return poly([[0, 0], [w - s, 0], [w, h / 2], [w - s, h], [0, h]]); }, handle: { at: (w, h, k) => [w - Math.min(w, h * k), 0], to: (x, _y, w, h) => within((w - x) / h) }, text: [0, 0, 0.85, 1], ppt: 'homePlate', pptAdj: { to: (k, w, h) => [['adj', Math.round((k * h * 100000) / Math.min(w, h))]], from: (v, w, h) => within(((v.adj ?? 50000) / 100000) * (Math.min(w, h) / h)) } },
  { id: 'arrowBend', name: 'Bent arrow', group: 'arrows', path: scaled([[0, 1], [0, 0.22], [0.7, 0.22], [0.7, 0], [1, 0.33], [0.7, 0.66], [0.7, 0.44], [0.22, 0.44], [0.22, 1]]) },
  { id: 'arrowTurn', name: 'Curved arrow', group: 'arrows', path: (w, h) => { const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`; return `M${p(0, 1)}C${p(0, 0.4)} ${p(0.25, 0.2)} ${p(0.68, 0.2)}L${p(0.68, 0)}L${p(1, 0.32)}L${p(0.68, 0.64)}L${p(0.68, 0.44)}C${p(0.36, 0.44)} ${p(0.2, 0.6)} ${p(0.2, 1)}Z`; } },
  // --- Callouts ---
  { id: 'speech', name: 'Speech bubble', group: 'callouts', adj: 280, path: bubble(() => 0), handle: bubbleHandle, text: bubbleText, ppt: 'wedgeRectCallout', pptAdj: pptBubble },
  { id: 'speechRound', name: 'Rounded speech bubble', group: 'callouts', adj: 280, path: bubble((w, h) => Math.min(w, h) * 0.2), handle: bubbleHandle, text: bubbleText, ppt: 'wedgeRoundRectCallout', pptAdj: { to: (k) => [...pptBubble.to(k, 0, 0), ['adj3', 16667]], from: pptBubble.from } },
  { id: 'speechOval', name: 'Oval speech bubble', group: 'callouts', adj: 280, path: (w, h, k) => { const b = h / (1 + k); const at = (deg: number) => { const a = (deg * Math.PI) / 180; return `${n(w / 2 + (w / 2) * Math.cos(a))} ${n(b / 2 + (b / 2) * Math.sin(a))}`; }; return `M${at(140)}A${n(w / 2)} ${n(b / 2)} 0 1 1 ${at(108)}L${n(w * 0.16)} ${n(h)}Z`; }, handle: bubbleHandle, text: (_w, _h, k) => [0.14, 0.13 / (1 + k), 0.86, 0.87 / (1 + k)], ppt: 'wedgeEllipseCallout', pptAdj: pptBubble },
  { id: 'thought', name: 'Thought bubble', group: 'callouts', path: (w, h) => `${cloud(w, h * 0.78)}${ellipse(w * 0.2, h * 0.8, w * 0.11, h * 0.1)}${ellipse(w * 0.12, h * 0.92, w * 0.06, h * 0.06)}`, text: [0.16, 0.2, 0.84, 0.6] },
  { id: 'note', name: 'Sticky note', group: 'callouts', path: (w, h) => { const s = Math.min(w, h) * 0.18; return `M0 0H${n(w)}V${n(h - s)}L${n(w - s)} ${n(h)}H0ZM${n(w)} ${n(h - s)}H${n(w - s)}V${n(h)}`; }, text: [0.04, 0.04, 0.96, 0.86], ppt: 'foldedCorner' },
  // --- Stars and banners ---
  { id: 'star4', name: '4-point star', group: 'stars', adj: 380, path: star(4, 0.38), handle: { at: (w, h, k) => [w / 2 + (w / 2) * k * Math.SQRT1_2, h / 2 - (h / 2) * k * Math.SQRT1_2], to: (x, _y, w) => within((x - w / 2) / ((w / 2) * Math.SQRT1_2), 0.05, 1) }, text: [0.3, 0.3, 0.7, 0.7], ppt: 'star4', pptAdj: { to: (k) => [['adj', Math.round(k * 50000)]], from: (v) => within((v.adj ?? 12500) / 50000) } },
  { id: 'star5', name: '5-point star', group: 'stars', path: (w, h) => poly(Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5 - Math.PI / 2; const r = i % 2 ? 0.382 : 1; return [w / 2 + (w / 2) * r * Math.cos(a) * 1.0515, h * 0.5528 + h * 0.5528 * r * Math.sin(a)]; })), text: [0.3, 0.36, 0.7, 0.74], ppt: 'star5' },
  { id: 'star6', name: '6-point star', group: 'stars', adj: 580, path: star(6, 0.58), text: [0.24, 0.26, 0.76, 0.74], ppt: 'star6' },
  { id: 'star8', name: '8-point star', group: 'stars', adj: 750, path: star(8, 0.75), text: [0.2, 0.2, 0.8, 0.8], ppt: 'star8', pptAdj: { to: (k) => [['adj', Math.round(k * 50000)]], from: (v) => within((v.adj ?? 37500) / 50000) } },
  { id: 'burst', name: 'Burst', group: 'stars', adj: 800, path: star(16, 0.8), text: [0.18, 0.18, 0.82, 0.82], ppt: 'star16', pptAdj: { to: (k) => [['adj', Math.round(k * 50000)]], from: (v) => within((v.adj ?? 37500) / 50000) } },
  { id: 'ribbon', name: 'Ribbon', group: 'stars', path: (w, h) => `${poly([[0, h * 0.2], [w * 0.2, h * 0.2], [w * 0.2, h], [0, h], [w * 0.07, h * 0.6]])}${poly([[w * 0.8, h * 0.2], [w, h * 0.2], [w * 0.93, h * 0.6], [w, h], [w * 0.8, h]])}${poly([[w * 0.13, 0], [w * 0.87, 0], [w * 0.87, h * 0.8], [w * 0.13, h * 0.8]])}`, text: [0.15, 0.02, 0.85, 0.78] },
  { id: 'flag', name: 'Wavy flag', group: 'stars', path: (w, h) => `M0 ${n(h * 0.12)}C${n(w * 0.3)} ${n(-h * 0.12)} ${n(w * 0.6)} ${n(h * 0.36)} ${n(w)} ${n(h * 0.12)}V${n(h * 0.88)}C${n(w * 0.6)} ${n(h * 1.12)} ${n(w * 0.3)} ${n(h * 0.64)} 0 ${n(h * 0.88)}Z`, text: [0.03, 0.2, 0.97, 0.8], ppt: 'wave' },
  // --- Flowchart ---
  { id: 'flowProcess', name: 'Process', group: 'flow', path: (w, h) => `M0 0H${n(w)}V${n(h)}H0Z`, ppt: 'flowChartProcess' },
  { id: 'flowDecision', name: 'Decision', group: 'flow', path: scaled([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]), text: [0.25, 0.25, 0.75, 0.75], ppt: 'flowChartDecision' },
  { id: 'flowData', name: 'Data', group: 'flow', path: scaled([[0.2, 0], [1, 0], [0.8, 1], [0, 1]]), text: [0.2, 0, 0.8, 1], ppt: 'flowChartInputOutput' },
  { id: 'flowDocument', name: 'Document', group: 'flow', path: (w, h) => `M0 0H${n(w)}V${n(h * 0.82)}C${n(w * 0.55)} ${n(h * 0.78)} ${n(w * 0.5)} ${n(h * 1.14)} 0 ${n(h * 0.93)}Z`, text: [0, 0, 1, 0.8], ppt: 'flowChartDocument' },
  { id: 'flowDatabase', name: 'Database', group: 'flow', path: (w, h) => { const r = h * 0.13; return `M0 ${n(r)}A${n(w / 2)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h - r)}A${n(w / 2)} ${n(r)} 0 0 1 0 ${n(h - r)}ZM${n(w)} ${n(r)}A${n(w / 2)} ${n(r)} 0 0 1 0 ${n(r)}`; }, text: [0.02, 0.28, 0.98, 0.88], ppt: 'can' },
  { id: 'flowInput', name: 'Manual input', group: 'flow', path: scaled([[0, 0.2], [1, 0], [1, 1], [0, 1]]), text: [0, 0.2, 1, 1], ppt: 'flowChartManualInput' },
  { id: 'flowPrep', name: 'Preparation', group: 'flow', path: scaled([[0.2, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0.2, 1], [0, 0.5]]), text: [0.2, 0, 0.8, 1], ppt: 'flowChartPreparation' },
  { id: 'flowStored', name: 'Predefined process', group: 'flow', path: (w, h) => `M0 0H${n(w)}V${n(h)}H0ZM${n(w * 0.125)} 0V${n(h)}M${n(w * 0.875)} 0V${n(h)}`, text: [0.13, 0, 0.87, 1], ppt: 'flowChartPredefinedProcess' },
  { id: 'flowLink', name: 'Connector', group: 'flow', path: (w, h) => ellipse(0, 0, w, h), text: [0.146, 0.146, 0.854, 0.854], ppt: 'flowChartConnector' },
  { id: 'flowOffpage', name: 'Off-page link', group: 'flow', path: scaled([[0, 0], [1, 0], [1, 0.8], [0.5, 1], [0, 0.8]]), text: [0, 0, 1, 0.8], ppt: 'flowChartOffpageConnector' },
  // --- Math ---
  { id: 'mathPlus', name: 'Plus sign', group: 'math', path: scaled([[0.38, 0.13], [0.62, 0.13], [0.62, 0.38], [0.87, 0.38], [0.87, 0.62], [0.62, 0.62], [0.62, 0.87], [0.38, 0.87], [0.38, 0.62], [0.13, 0.62], [0.13, 0.38], [0.38, 0.38]]), ppt: 'mathPlus' },
  { id: 'mathMinus', name: 'Minus sign', group: 'math', path: scaled([[0.13, 0.38], [0.87, 0.38], [0.87, 0.62], [0.13, 0.62]]), ppt: 'mathMinus' },
  { id: 'mathTimes', name: 'Times sign', group: 'math', path: scaled([[0.16, 0.3], [0.3, 0.16], [0.5, 0.36], [0.7, 0.16], [0.84, 0.3], [0.64, 0.5], [0.84, 0.7], [0.7, 0.84], [0.5, 0.64], [0.3, 0.84], [0.16, 0.7], [0.36, 0.5]]), ppt: 'mathMultiply' },
  { id: 'mathDivide', name: 'Division sign', group: 'math', path: (w, h) => `${scaled([[0.13, 0.4], [0.87, 0.4], [0.87, 0.6], [0.13, 0.6]])(w, h)}${ellipse(w * 0.4, h * 0.1, w * 0.2, h * 0.2)}${ellipse(w * 0.4, h * 0.7, w * 0.2, h * 0.2)}`, ppt: 'mathDivide' },
  { id: 'mathEqual', name: 'Equals sign', group: 'math', path: (w, h) => `${scaled([[0.13, 0.2], [0.87, 0.2], [0.87, 0.43], [0.13, 0.43]])(w, h)}${scaled([[0.13, 0.57], [0.87, 0.57], [0.87, 0.8], [0.13, 0.8]])(w, h)}`, ppt: 'mathEqual' },
  // --- Decorations, which AT Deck's themes use ---
  { id: 'waveBand', name: 'Wave', group: 'art', path: (w, h) => `M0 ${n(h * 0.35)}C${n(w * 0.17)} ${n(-h * 0.18)} ${n(w * 0.33)} ${n(-h * 0.02)} ${n(w * 0.5)} ${n(h * 0.3)}C${n(w * 0.67)} ${n(h * 0.62)} ${n(w * 0.83)} ${n(h * 0.42)} ${n(w)} ${n(h * 0.08)}V${n(h)}H0Z` },
  { id: 'leaf', name: 'Leaf', group: 'art', path: (w, h) => `M0 ${n(h)}V${n(h * 0.5)}C0 ${n(h * 0.2)} ${n(w * 0.2)} 0 ${n(w * 0.5)} 0H${n(w)}V${n(h * 0.5)}C${n(w)} ${n(h * 0.8)} ${n(w * 0.8)} ${n(h)} ${n(w * 0.5)} ${n(h)}Z` },
  { id: 'arch', name: 'Arch', group: 'art', path: (w, h) => { const r = Math.min(w / 2, h); return `M0 ${n(h)}V${n(r)}A${n(w / 2)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h)}Z`; } },
  { id: 'blob', name: 'Blob', group: 'art', path: (w, h) => { const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`; return `M${p(0.5, 0.02)}C${p(0.75, -0.04)} ${p(0.98, 0.12)} ${p(0.97, 0.4)}C${p(0.96, 0.62)} ${p(0.98, 0.86)} ${p(0.7, 0.96)}C${p(0.45, 1.05)} ${p(0.2, 0.97)} ${p(0.08, 0.76)}C${p(-0.06, 0.5)} ${p(0.02, 0.3)} ${p(0.18, 0.18)}C${p(0.28, 0.1)} ${p(0.38, 0.05)} ${p(0.5, 0.02)}Z`; }, text: [0.15, 0.15, 0.85, 0.85] },
  { id: 'brush', name: 'Brush stroke', group: 'art', path: (w, h) => { const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`; return `M${p(0.02, 0.4)}C${p(0.2, 0.1)} ${p(0.5, 0.16)} ${p(0.72, 0.1)}C${p(0.86, 0.06)} ${p(0.98, 0.14)} ${p(0.99, 0.3)}C${p(0.93, 0.34)} ${p(1, 0.5)} ${p(0.95, 0.62)}C${p(0.98, 0.8)} ${p(0.8, 0.86)} ${p(0.6, 0.86)}C${p(0.4, 0.88)} ${p(0.2, 0.98)} ${p(0.05, 0.86)}C${p(0.1, 0.74)} ${p(-0.02, 0.6)} ${p(0.02, 0.4)}Z`; }, text: [0.08, 0.2, 0.92, 0.8] },
];

const BY_ID = new Map(GEOMS.map((geom) => [geom.id, geom]));
// A shape from a newer version of the app, or a mistake, is shown as a rectangle.
export const geomOf = (id: string | undefined): Geom => BY_ID.get(id ?? 'rect') ?? GEOMS[0];
export const GEOM_GROUPS: Array<{ id: GeomGroup; name: string }> = [
  { id: 'basic', name: 'Shapes' }, { id: 'arrows', name: 'Arrows' }, { id: 'callouts', name: 'Callouts' }, { id: 'stars', name: 'Stars and banners' },
  { id: 'flow', name: 'Flowchart' }, { id: 'math', name: 'Math' }, { id: 'art', name: 'Decorations' },
];

type Shaped = { geom?: string; adj?: number; w: number; h: number; path?: { d: string; w: number; h: number } };
export const adjOf = (item: Pick<Shaped, 'geom' | 'adj'>) => (item.adj ?? geomOf(item.geom).adj ?? 0) / 1000;
export function shapePath(item: Shaped): string {
  if (item.geom === 'custom' && item.path) return stretched(item.path.d, item.w / item.path.w, item.h / item.path.h);
  return geomOf(item.geom).path(Math.max(1, item.w), Math.max(1, item.h), adjOf(item));
}
// Where a shape's text goes, in units from its corner.
export function textBox(item: Shaped): { x: number; y: number; w: number; h: number } {
  const { text } = geomOf(item.geom);
  const [l, t, r, b] = item.geom === 'custom' || !text ? [0, 0, 1, 1] : typeof text === 'function' ? text(item.w, item.h, adjOf(item)) : text;
  return { x: l * item.w, y: t * item.h, w: (r - l) * item.w, h: (b - t) * item.h };
}

// --- Paths ---
export type Segment = { c: 'M' | 'L' | 'C' | 'Q' | 'Z'; p: number[] };
const stretched = (d: string, kx: number, ky: number) => segmentsOf(d).map(({ c, p }) => `${c}${p.map((v, i) => n(v * (i % 2 ? ky : kx))).join(' ')}`).join('');

// Any of the paths here in simple steps: arcs become curves, and H and V lines.
export function segmentsOf(d: string): Segment[] {
  const out: Segment[] = [];
  let [x, y, sx, sy] = [0, 0, 0, 0];
  for (const [, c, rest] of d.matchAll(/([MLHVCQAZ])([^MLHVCQAZ]*)/g)) {
    const v = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (c === 'Z') { out.push({ c, p: [] }); [x, y] = [sx, sy]; continue; }
    const size = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, A: 7 }[c as 'M'] ?? 2;
    for (let i = 0; i + size <= v.length; i += size) {
      const s = v.slice(i, i + size);
      if (c === 'H') { [x] = s; out.push({ c: 'L', p: [x, y] }); } else if (c === 'V') { [y] = s; out.push({ c: 'L', p: [x, y] }); } else if (c === 'A') {
        for (const p of arcCurves(x, y, s[0], s[1], s[3], s[4], s[5], s[6])) out.push({ c: 'C', p });
        [x, y] = [s[5], s[6]];
      } else {
        out.push({ c: c === 'M' && i ? 'L' : c as 'M', p: s });
        [x, y] = s.slice(-2);
        if (c === 'M' && !i) [sx, sy] = [x, y];
      }
    }
  }
  return out;
}
// An arc of an upright ellipse as Bézier curves.
function arcCurves(x1: number, y1: number, rx0: number, ry0: number, large: number, sweep: number, x2: number, y2: number): number[][] {
  let [rx, ry] = [Math.abs(rx0), Math.abs(ry0)];
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const over = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (over > 1) { rx *= Math.sqrt(over); ry *= Math.sqrt(over); }
  const top = Math.max(0, rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx);
  const k = (large === sweep ? -1 : 1) * Math.sqrt(top / (rx * rx * dy * dy + ry * ry * dx * dx));
  const [ox, oy] = [(k * rx * dy) / ry, (-k * ry * dx) / rx];
  const [cx, cy] = [ox + (x1 + x2) / 2, oy + (y1 + y2) / 2];
  const start = Math.atan2((dy - oy) / ry, (dx - ox) / rx);
  let turn = Math.atan2((-dy - oy) / ry, (-dx - ox) / rx) - start;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 0.001));
  const step = turn / parts;
  const t = (4 / 3) * Math.tan(step / 4);
  return Array.from({ length: parts }, (_, i) => {
    const [a, b] = [start + i * step, start + (i + 1) * step];
    return [cx + rx * (Math.cos(a) - t * Math.sin(a)), cy + ry * (Math.sin(a) + t * Math.cos(a)), cx + rx * (Math.cos(b) + t * Math.sin(b)), cy + ry * (Math.sin(b) - t * Math.cos(b)), cx + rx * Math.cos(b), cy + ry * Math.sin(b)];
  });
}

// --- Lines ---
export type LineShape = { d: string; start: { x: number; y: number; angle: number }; end: { x: number; y: number; angle: number }; points: Array<[number, number]> };
const DIRECTION: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
// A line's path in its own box. An elbow or curve leaves the side it's stuck
// to straight on; a free one goes the longer way first.
export function lineShape(item: Pick<LineItem, 'w' | 'h' | 'flipH' | 'flipV' | 'kind' | 'from' | 'to'>): LineShape {
  const { w, h, flipH, flipV } = item;
  const a: [number, number] = [flipH ? w : 0, flipV ? h : 0];
  const b: [number, number] = [flipH ? 0 : w, flipV ? 0 : h];
  const angleOf = (from: [number, number], to: [number, number]) => (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
  const upright = (anchor?: Anchor) => (anchor ? anchor.side % 2 === 0 : undefined);
  const first = upright(item.from) ?? (upright(item.to) ?? h > w);
  const last = upright(item.to) ?? first;
  let points: Array<[number, number]>;
  let d: string;
  if (item.kind === 'straight') {
    points = [a, b];
    d = `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}`;
  } else if (item.kind === 'elbow') {
    // Out of a side the other end isn't in front of, a little way first.
    const out = 40;
    const [da, db] = [item.from && DIRECTION[item.from.side], item.to && DIRECTION[item.to.side]];
    const behind = (from: [number, number], to: [number, number], dir?: [number, number]) => dir && (to[0] - from[0]) * dir[0] + (to[1] - from[1]) * dir[1] < 0;
    if (first === last && da && db && (behind(a, b, da) || behind(b, a, db))) {
      const p: [number, number] = [a[0] + da[0] * out, a[1] + da[1] * out];
      const q: [number, number] = [b[0] + db[0] * out, b[1] + db[1] * out];
      points = da[0] === db[0] && da[1] === db[1]
        // Both the same way: around the farther one.
        ? first
          ? (() => { const y = da[1] > 0 ? Math.max(p[1], q[1]) : Math.min(p[1], q[1]); return [a, [a[0], y], [b[0], y], b] as Array<[number, number]>; })()
          : (() => { const x = da[0] > 0 ? Math.max(p[0], q[0]) : Math.min(p[0], q[0]); return [a, [x, a[1]], [x, b[1]], b] as Array<[number, number]>; })()
        : first
          ? [a, p, [(p[0] + q[0]) / 2, p[1]], [(p[0] + q[0]) / 2, q[1]], q, b]
          : [a, p, [p[0], (p[1] + q[1]) / 2], [q[0], (p[1] + q[1]) / 2], q, b];
    } else if (first === last) {
      points = first ? [a, [a[0], (a[1] + b[1]) / 2], [b[0], (a[1] + b[1]) / 2], b] : [a, [(a[0] + b[0]) / 2, a[1]], [(a[0] + b[0]) / 2, b[1]], b];
    } else points = first ? [a, [a[0], b[1]], b] : [a, [b[0], a[1]], b];
    points = points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
    d = `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`;
  } else {
    const reach = Math.max(40, (first ? h : w) / 2);
    const reachB = Math.max(40, (last ? h : w) / 2);
    const dirA = item.from ? DIRECTION[item.from.side] : first ? [0, Math.sign(b[1] - a[1]) || 1] : [Math.sign(b[0] - a[0]) || 1, 0];
    const dirB = item.to ? DIRECTION[item.to.side] : last ? [0, Math.sign(a[1] - b[1]) || -1] : [Math.sign(a[0] - b[0]) || -1, 0];
    const p: [number, number] = [a[0] + dirA[0] * reach, a[1] + dirA[1] * reach];
    const q: [number, number] = [b[0] + dirB[0] * reachB, b[1] + dirB[1] * reachB];
    points = [a, p, q, b];
    d = `M${n(a[0])} ${n(a[1])}C${[p, q, b].map(([x, y]) => `${n(x)} ${n(y)}`).join(' ')}`;
  }
  return {
    d, points,
    start: { x: a[0], y: a[1], angle: angleOf(points[1] ?? b, a) },
    end: { x: b[0], y: b[1], angle: angleOf(points[points.length - 2] ?? a, b) },
  };
}

// The head at one end of a line, as a path. `open` heads are drawn, not filled.
export function endPath(kind: string, x: number, y: number, angle: number, width: number): { d: string; open: boolean } | undefined {
  const s = Math.max(12, width * 3.4);
  const at = (px: number, py: number) => turned(x + px, y + py, x, y, angle).map(n).join(' ');
  switch (kind) {
    case 'arrow': return { d: `M${at(-s, -s * 0.62)}L${at(0, 0)}L${at(-s, s * 0.62)}`, open: true };
    case 'triangle': return { d: `M${at(0, 0)}L${at(-s * 1.1, -s * 0.55)}L${at(-s * 1.1, s * 0.55)}Z`, open: false };
    case 'diamond': return { d: `M${at(s * 0.5, 0)}L${at(0, -s * 0.5)}L${at(-s * 0.5, 0)}L${at(0, s * 0.5)}Z`, open: false };
    case 'circle': return { d: ellipse(x - s * 0.42, y - s * 0.42, s * 0.84, s * 0.84), open: false };
    case 'bar': return { d: `M${at(0, -s * 0.6)}L${at(0, s * 0.6)}`, open: true };
    default: return undefined;
  }
}

// A freehand line through its points, smoothed.
export function strokePath(points: Array<[number, number]>, kx = 1, ky = 1): string {
  const p = points.map(([x, y]) => [x * kx, y * ky]);
  if (!p.length) return '';
  if (p.length === 1) return `M${n(p[0][0])} ${n(p[0][1])}L${n(p[0][0] + 0.1)} ${n(p[0][1])}`;
  if (p.length === 2) return `M${n(p[0][0])} ${n(p[0][1])}L${n(p[1][0])} ${n(p[1][1])}`;
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i += 1) d += `Q${n(p[i][0])} ${n(p[i][1])} ${n((p[i][0] + p[i + 1][0]) / 2)} ${n((p[i][1] + p[i + 1][1]) / 2)}`;
  const end = p[p.length - 1];
  return `${d}L${n(end[0])} ${n(end[1])}`;
}
export const dashOf = (dash: string | undefined, w: number) => ({ dash: `${n(w * 3)} ${n(w * 2)}`, dot: `${n(w * 0.1)} ${n(w * 2)}`, dashdot: `${n(w * 3)} ${n(w * 2)} ${n(w * 0.1)} ${n(w * 2)}` })[dash ?? ''];
