import { strokePath } from './geom.ts';
import { type Color, type DrawItem, newId, pointsOf, type ShapeItem } from './model.ts';

// Drawing by hand: a pen that follows the pointer over any element, thinned
// into few points, and rubbing out. On its own so that the editor, presenting,
// and anything else that wants ink can all use it.

export type Point = [number, number];
export type Ink = { color: Color; w: number; marker?: boolean };

// The points that matter: a line drawn through the rest passes within `slack`.
export function thinned(points: Point[], slack: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const spans: Array<[number, number]> = [[0, points.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    const [[x1, y1], [x2, y2]] = [points[a], points[b]];
    const long = Math.hypot(x2 - x1, y2 - y1);
    let [far, at] = [slack, -1];
    for (let i = a + 1; i < b; i += 1) {
      const [x, y] = points[i];
      const off = long ? Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / long : Math.hypot(x - x1, y - y1);
      if (off > far) { far = off; at = i; }
    }
    if (at > 0) { keep[at] = 1; spans.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

// Ink over an element, in the units of whoever asks: `toUnits` turns a place on
// the screen into theirs. Returns a way to stop it.
export function startInk(event: PointerEvent, { layer, toUnits, scale, ink, color, shape = false, onDone }: {
  // An SVG in slide units to draw on meanwhile, and the ink's color as CSS.
  layer: SVGSVGElement; toUnits: (event: PointerEvent) => Point; scale: number; ink: Ink; color: string;
  // Held straight with Shift.
  shape?: boolean; onDone: (points: Point[]) => void;
}) {
  const target = event.target as Element;
  // The presenter's own window has its own.
  const view = event.view ?? window;
  const points: Point[] = [toUnits(event)];
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', color);
  path.setAttribute('stroke-width', String(ink.w));
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  if (ink.marker) path.setAttribute('stroke-opacity', '0.42');
  layer.append(path);
  const draw = () => path.setAttribute('d', strokePath(points));
  draw();
  try { target.setPointerCapture(event.pointerId); } catch { /* it still works while over the page */ }
  const move = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return;
    e.preventDefault();
    if (e.shiftKey || shape) { points.splice(1, points.length - 1, toUnits(e)); draw(); return; }
    // Everything between two frames too, so fast strokes stay smooth.
    const all = e.getCoalescedEvents?.() ?? [];
    for (const one of all.length ? all : [e]) {
      const [x, y] = toUnits(one);
      const [px, py] = points[points.length - 1];
      if (Math.hypot(x - px, y - py) * scale >= 1) points.push([x, y]);
    }
    draw();
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return;
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', finish);
    view.removeEventListener('pointercancel', finish);
    path.remove();
    if (e.type === 'pointerup') onDone(thinned(points, 0.7 / scale));
  };
  view.addEventListener('pointermove', move, { passive: false });
  view.addEventListener('pointerup', finish);
  view.addEventListener('pointercancel', finish);
}

export const newInkLayer = (w: number, h: number): SVGSVGElement => {
  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  layer.setAttribute('viewBox', `0 0 ${w} ${h}`);
  layer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none';
  return layer;
};

// A finished stroke as something on the slide.
export function inkItem(points: Point[], ink: Ink): DrawItem {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x, y] = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys))];
  const w = Math.max(1, Math.ceil(Math.max(...xs)) - x);
  const h = Math.max(1, Math.ceil(Math.max(...ys)) - y);
  // Ten to a unit, as records hold no decimals.
  const pts = points.map(([px, py]) => `${Math.round((px - x) * 10)},${Math.round((py - y) * 10)}`).join(' ');
  return { id: newId(), type: 'draw', x, y, w, h, pts, vw: w * 10, vh: h * 10, line: { color: ink.color, w: ink.w }, ...(ink.marker ? { marker: true } : {}) };
}

// Corners clicked one by one, as a shape of its own or an open line.
export function polygonItem(points: Point[], closed: boolean, look: Pick<ShapeItem, 'fill' | 'line'>): ShapeItem {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x, y] = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys))];
  const w = Math.max(1, Math.ceil(Math.max(...xs)) - x);
  const h = Math.max(1, Math.ceil(Math.max(...ys)) - y);
  const d = points.map(([px, py], i) => `${i ? 'L' : 'M'}${Math.round(px - x)} ${Math.round(py - y)}`).join('') + (closed ? 'Z' : '');
  return { id: newId(), type: 'shape', geom: 'custom', x, y, w, h, path: { d, w, h }, ...(closed ? { fill: look.fill } : {}), line: look.line };
}

const segmentGap = (px: number, py: number, [x1, y1]: Point, [x2, y2]: Point) => {
  const [dx, dy] = [x2 - x1, y2 - y1];
  const t = dx || dy ? Math.min(1, Math.max(0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
};
// Whether a rubber this wide touches a stroke.
export function touches(item: DrawItem, x: number, y: number, reach: number): boolean {
  const points = pointsOf(item.pts).map(([px, py]): Point => [item.x + ((item.flipH ? item.vw - px : px) * item.w) / item.vw, item.y + ((item.flipV ? item.vh - py : py) * item.h) / item.vh]);
  const near = reach + item.line.w / 2;
  return points.length === 1 ? Math.hypot(points[0][0] - x, points[0][1] - y) <= near : points.some((point, i) => i > 0 && segmentGap(x, y, points[i - 1], point) <= near);
}
