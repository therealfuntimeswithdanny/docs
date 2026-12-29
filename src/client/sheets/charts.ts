import { drawChart, type Look, slicesOf } from '../charts/draw.ts';
import { icon } from '../groups/ui.ts';
import { type ChartData, chartData, chartSummary } from './chartData.ts';
import type { Engine } from './engine.ts';
import type { Grid } from './grid.ts';
import { type Chart, CHART_MAX, CHART_MIN, chartsOf, type Workbook } from './model.ts';

// The charts over a sheet's cells: drawing them, what hovering says, and
// moving and resizing them. What a chart is comes from the panel beside
// (chartPanel.ts); this only asks for changes.

// Its colors are in app.css, for light and dark.
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];
export const LOOK: Look = {
  surface: 'var(--paper)', text: 'var(--ink)', muted: 'var(--chart-muted)', grid: 'var(--chart-grid)', axis: 'var(--chart-axis)',
  colors: SLOTS.map((i) => `var(--chart-${i})`), on: SLOTS.map((i) => `var(--chart-on-${i})`),
};

export type ChartHost = {
  workbook: () => Workbook;
  tabIndex: () => number;
  engine: () => Engine;
  // Left out where nothing can be changed.
  edit?: {
    allowed: () => boolean;
    change: (id: string, parts: Partial<Chart>) => void;
    remove: (id: string) => void;
    // The one it's about has changed; undefined for none.
    selected: (id: string | undefined) => void;
    open: (id: string) => void;
    menu: (event: MouseEvent, id: string) => void;
    leave: () => void;
    // Whether it took a key pressed on a chart.
    key: (event: KeyboardEvent, id: string) => boolean;
  };
};

type Box = { left: number; top: number; w: number; h: number };
type Frame = { element: HTMLElement; svg: SVGSVGElement; tip: HTMLElement; guide: HTMLElement; data?: ChartData; drawn: string };
const EDGES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
// How far the arrow keys take one.
const NUDGE = 8;

export class ChartLayer {
  private readonly frames = new Map<string, Frame>();
  private readonly grid: Grid;
  private readonly host: ChartHost;
  selected: string | undefined;
  // How one looks for now: while it's dragged, or something's being typed about it.
  private drag: { id: string; box: Box } | undefined;
  private draft: { id: string; parts: Partial<Chart> } | undefined;

  constructor(grid: Grid, host: ChartHost) {
    this.grid = grid;
    this.host = host;
  }

  private tab() { return this.host.workbook().tabs[this.host.tabIndex()]; }
  chart(id = this.selected): Chart | undefined { return id === undefined ? undefined : this.tab()?.charts?.[id]; }
  data(id = this.selected): ChartData | undefined { return id === undefined ? undefined : this.frames.get(id)?.data; }

  // Never under what's frozen, where part of it would always be hidden.
  private corner() {
    const { frozenRows = 0, frozenCols = 0 } = this.tab();
    return this.grid.cornerOf({ row: frozenRows, col: frozenCols });
  }
  private boxOf(id: string, chart: Chart): Box {
    if (this.drag?.id === id) return this.drag.box;
    const at = this.grid.cornerOf(chart);
    const least = this.corner();
    return { left: Math.max(least.left, at.left + chart.x), top: Math.max(least.top, at.top + chart.y), w: chart.w, h: chart.h };
  }

  // Shows one as it would be with these changes, or as it is.
  preview(parts?: Partial<Chart>) {
    this.draft = parts && this.selected ? { id: this.selected, parts } : undefined;
    this.draw();
  }

  select(id: string | undefined, focus = false) {
    if (id !== this.selected) {
      this.draft = undefined;
      this.selected = id;
      this.host.edit?.selected(id);
      this.draw();
    }
    if (id && focus) this.frames.get(id)?.element.focus({ preventScroll: true });
  }

  // After each time the cells are drawn.
  draw() {
    const charts = chartsOf(this.tab());
    for (const [id, frame] of this.frames) if (!charts.some(([other]) => other === id)) { frame.element.remove(); this.frames.delete(id); }
    if (this.drag && !this.frames.has(this.drag.id)) this.drag = undefined;
    if (this.selected && !this.tab().charts?.[this.selected]) { this.selected = undefined; this.draft = undefined; this.host.edit?.selected(undefined); }
    const engine = this.host.engine();
    let last: HTMLElement | undefined;
    for (const [id, stored] of charts) {
      const chart = this.draft?.id === id ? { ...stored, ...this.draft.parts } : stored;
      let frame = this.frames.get(id);
      if (!frame) { frame = this.make(id); this.frames.set(id, frame); }
      const box = this.boxOf(id, chart);
      const { element, svg } = frame;
      Object.assign(element.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.w}px`, height: `${box.h}px` });
      const { row: _r, col: _c, x: _x, y: _y, ...what } = chart;
      const key = `${engine.version} ${box.w}x${box.h} ${JSON.stringify(what)}`;
      if (frame.drawn !== key) {
        frame.drawn = key;
        frame.data = chartData(this.host.workbook(), engine, chart);
        svg.setAttribute('viewBox', `0 0 ${box.w} ${box.h}`);
        svg.innerHTML = drawChart(frame.data, box.w, box.h, LOOK);
        element.setAttribute('aria-label', chartSummary(chart, frame.data));
        this.hover(frame);
      }
      element.classList.toggle('is-selected', id === this.selected);
      // On top of those made before it, which come before it here too.
      if (last ? last.nextElementSibling !== element : !element.isConnected) { if (last) last.after(element); else this.grid.container.append(element); }
      last = element;
    }
  }

  private make(id: string): Frame {
    const element = document.createElement('div');
    element.className = 'sheet-chart';
    element.dataset.chart = id;
    element.tabIndex = 0;
    element.setAttribute('role', this.host.edit ? 'group' : 'img');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const guide = document.createElement('div');
    guide.className = 'sheet-chart__guide';
    guide.hidden = true;
    const tip = document.createElement('div');
    tip.className = 'sheet-chart__tip';
    tip.hidden = true;
    element.append(svg, guide, tip);
    const frame: Frame = { element, svg, tip, guide, drawn: '' };
    element.addEventListener('pointermove', (event) => { if (!this.drag) this.hover(frame, event); });
    element.addEventListener('pointerleave', () => this.hover(frame));
    if (this.host.edit) this.makeEditable(id, element);
    return frame;
  }

  // --- What's under the pointer ---
  private hover({ svg, tip, guide, data }: Frame, event?: PointerEvent) {
    const hit = event && (event.target as Element).closest?.<SVGElement>('.chart-hit');
    tip.hidden = guide.hidden = !hit || !data;
    if (!hit || !data || !event) return;
    const { cat, series: only, slice, x, y1, y2 } = hit.dataset;
    const rows: Array<{ color?: string; name: string; value: string }> = [];
    let heading: string;
    if (slice !== undefined) {
      const slices = slicesOf(data, SLOTS.length);
      const one = slices[Number(slice)];
      if (!one) { tip.hidden = true; return; }
      heading = one.name;
      const share = one.value / slices.reduce((sum, s) => sum + s.value, 0);
      rows.push({ color: hit.getAttribute('fill') ?? '', name: `${Math.round(share * 1000) / 10}%`, value: one.from.length === 1 ? data.written(0, one.from[0]) : data.write(one.value) });
    } else {
      const at = Number(cat);
      heading = data.cats[at] ?? '';
      data.series.forEach((s, i) => {
        if ((only !== undefined && Number(only) !== i) || s.values[at] === undefined) return;
        rows.push({ color: s.color || LOOK.colors[i], name: s.name, value: data.written(i, at) });
      });
      if (data.stacked && data.kind !== 'line' && rows.length > 1) rows.push({ name: 'Total', value: data.write(data.series.reduce((sum, s) => sum + (s.values[at] ?? 0), 0)) });
    }
    tip.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = heading;
    tip.append(strong);
    for (const { color, name, value } of rows) {
      const row = document.createElement('span');
      const swatch = document.createElement('i');
      swatch.style.background = color ?? 'transparent';
      const label = document.createElement('span');
      label.textContent = name;
      const number = document.createElement('b');
      number.textContent = value;
      row.append(swatch, label, number);
      tip.append(row);
    }
    if (!rows.length) { const row = document.createElement('span'); row.textContent = 'No number'; tip.append(row); }
    guide.hidden = x === undefined;
    if (x !== undefined) Object.assign(guide.style, { left: `${x}px`, top: `${y1}px`, height: `${Number(y2) - Number(y1)}px` });
    const box = svg.getBoundingClientRect();
    const [px, py] = [event.clientX - box.left, event.clientY - box.top];
    // Beside the pointer, on the side with room.
    const { offsetWidth: wide, offsetHeight: tall } = tip;
    const view = this.grid.container.getBoundingClientRect();
    const left = event.clientX + 14 + wide > view.right ? px - 14 - wide : px + 14;
    const top = Math.min(py + 10, view.bottom - box.top - tall - 6);
    Object.assign(tip.style, { left: `${left}px`, top: `${top}px` });
  }

  // --- Changing it ---
  private makeEditable(id: string, element: HTMLElement) {
    const edit = this.host.edit!;
    const tools = document.createElement('div');
    tools.className = 'sheet-chart__tools';
    const tool = (name: string, label: string, run: () => void) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.append(icon(name));
      button.addEventListener('click', run);
      tools.append(button);
    };
    tool('fa-pen', 'Edit this chart', () => edit.open(id));
    tool('fa-trash', 'Delete this chart', () => { edit.remove(id); edit.leave(); });
    element.append(tools, ...EDGES.map((edge) => { const handle = document.createElement('span'); handle.className = `sheet-chart__handle is-${edge}`; handle.dataset.edge = edge; return handle; }));
    element.addEventListener('dblclick', (event) => { if (!(event.target as Element).closest('button')) edit.open(id); });
    element.addEventListener('contextmenu', (event) => { event.preventDefault(); this.select(id, true); edit.menu(event, id); });
    element.addEventListener('focus', () => this.select(id));
    element.addEventListener('pointerdown', (event) => { if (event.button === 0 && !(event.target as Element).closest('button')) this.startDrag(event, id, element); });
    element.addEventListener('keydown', (event) => {
      if (event.target !== element) return;
      event.stopPropagation();
      const chart = this.chart(id);
      if (!chart) return;
      const mod = event.ctrlKey || event.metaKey;
      const step = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[event.key];
      if (step && !mod) {
        const box = this.boxOf(id, chart);
        const [dx, dy] = [step[0] * NUDGE, step[1] * NUDGE];
        this.place(id, event.shiftKey ? { ...box, w: box.w + dx, h: box.h + dy } : { ...box, left: box.left + dx, top: box.top + dy });
        this.reveal(id);
      } else if (event.key === 'Enter') edit.open(id);
      else if (event.key === 'Delete' || event.key === 'Backspace') { edit.remove(id); edit.leave(); } else if (event.key === 'Escape') { this.select(undefined); edit.leave(); } else if (!edit.key(event, id)) return;
      event.preventDefault();
    });
  }

  private startDrag(event: PointerEvent, id: string, element: HTMLElement) {
    event.preventDefault();
    const wasSelected = this.selected === id;
    this.select(id, true);
    const edge = (event.target as HTMLElement).dataset.edge ?? '';
    const chart = this.chart(id);
    // A finger scrolls the sheet until a chart is picked.
    if (!chart || !this.host.edit?.allowed() || (event.pointerType === 'touch' && !wasSelected)) return;
    const from = this.boxOf(id, chart);
    const { container } = this.grid;
    const start = { x: event.clientX + container.scrollLeft, y: event.clientY + container.scrollTop };
    let moved = false;
    const move = (e: PointerEvent) => {
      const [dx, dy] = [e.clientX + container.scrollLeft - start.x, e.clientY + container.scrollTop - start.y];
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      element.classList.add('is-moving');
      this.drag = { id, box: this.fitted(edge ? {
        w: from.w + (edge.includes('e') ? dx : edge.includes('w') ? -dx : 0),
        h: from.h + (edge.includes('s') ? dy : edge.includes('n') ? -dy : 0),
        left: from.left + (edge.includes('w') ? dx : 0), top: from.top + (edge.includes('n') ? dy : 0),
      } : { ...from, left: from.left + dx, top: from.top + dy }, edge, from) };
      this.draw();
    };
    const end = (e: PointerEvent) => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      element.classList.remove('is-moving');
      const { drag } = this;
      this.drag = undefined;
      if (drag && moved && e.type === 'pointerup') this.place(id, drag.box); else this.draw();
    };
    try { element.setPointerCapture(event.pointerId); } catch { /* it's gone already */ }
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  }

  // Kept to a size that can be read, its far side staying where it is, and clear
  // of the headings.
  private fitted(box: Box, edge = '', from = box): Box {
    const least = this.corner();
    const next = { ...box };
    if (edge.includes('w')) { next.left = Math.max(least.left, next.left); next.w = from.left + from.w - next.left; }
    if (edge.includes('n')) { next.top = Math.max(least.top, next.top); next.h = from.top + from.h - next.top; }
    next.w = Math.round(Math.max(CHART_MIN.w, Math.min(CHART_MAX.w, next.w)));
    next.h = Math.round(Math.max(CHART_MIN.h, Math.min(CHART_MAX.h, next.h)));
    if (edge.includes('w')) next.left = from.left + from.w - next.w;
    if (edge.includes('n')) next.top = from.top + from.h - next.h;
    next.left = Math.round(Math.max(least.left, next.left));
    next.top = Math.round(Math.max(least.top, next.top));
    return next;
  }
  private place(id: string, box: Box) {
    if (!this.host.edit?.allowed()) return;
    const { left, top, w, h } = this.fitted(box);
    this.host.edit.change(id, { ...this.grid.cellAt(left, top), w, h });
  }

  // Scrolls until it's in view, or its corner is when it's larger than that.
  reveal(id: string) {
    const chart = this.chart(id);
    if (!chart) return;
    const box = this.boxOf(id, chart);
    const least = this.corner();
    const view = this.grid.container;
    const along = (at: number, size: number, edge: number, scroll: number, room: number) => (at < scroll + edge ? at - edge : at + size > scroll + room ? Math.min(at - edge, at + size + 12 - room) : scroll);
    view.scrollTo(along(box.left, box.w, least.left, view.scrollLeft, view.clientWidth), along(box.top, box.h, least.top, view.scrollTop, view.clientHeight));
  }

  // A place for a new one: beside the cells it shows if there's room in view,
  // under them if not, or over them. Not right on top of another.
  spotFor(cells: { r1: number; c1: number; r2: number; c2: number }, size: { w: number; h: number }): Pick<Chart, 'row' | 'col' | 'x' | 'y'> {
    const view = this.grid.container;
    const least = this.corner();
    const seen = { left: view.scrollLeft + least.left, top: view.scrollTop + least.top, right: view.scrollLeft + view.clientWidth, bottom: view.scrollTop + view.clientHeight };
    const from = this.grid.cornerOf({ row: cells.r1, col: cells.c1 });
    const to = this.grid.cornerOf({ row: cells.r2 + 1, col: cells.c2 + 1 });
    const spot = to.left + 24 + size.w <= seen.right && to.left > seen.left ? { left: to.left + 24, top: Math.max(seen.top + 8, from.top) }
      : to.top + 24 + size.h <= seen.bottom ? { left: Math.max(seen.left + 8, from.left + 8), top: Math.max(seen.top + 8, to.top + 24) }
        : { left: Math.max(seen.left + 8, seen.right - size.w - 32), top: seen.top + 24 };
    const others = chartsOf(this.tab()).map(([id, chart]) => this.boxOf(id, chart));
    while (others.some((box) => Math.abs(box.left - spot.left) < 20 && Math.abs(box.top - spot.top) < 20)) { spot.left += 28; spot.top += 28; }
    return this.grid.cellAt(spot.left, spot.top);
  }
}
