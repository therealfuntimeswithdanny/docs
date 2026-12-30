import { TextSelection } from 'prosemirror-state';
import type { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { flatOf, mergeStyled } from '../live/styled.ts';
import { carry, spliceOf } from '../live/tree.ts';
import { cellAfter } from './arrange.ts';
import { type Ink, inkItem, newInkLayer, type Point, startInk, touches } from './drawing.ts';
import { geomOf, adjOf, lineShape, strokePath } from './geom.ts';
import {
  type Anchor, type Anim, boundsOf, type Box, clamp, colorIn, type Deck, type DrawItem, type Guide, type ImageItem, type Item, type Layout, type LineItem, lineBetween, lineEnds, newId, type Para, pointsOf,
  reconnected, resolved, type ShapeItem, sideOf, type Slide, type TableItem, turned, unionOf,
} from './model.ts';
import { cellLook, cellText, type FileUrl, fitOne, fitText, renderItem, renderLayout, renderSlide, textElement } from './render.ts';
import { textBox } from './geom.ts';
import { caretAtEnd, createTextEditor, selectAllText, selectWords, type TextEditor } from './text.ts';

// The slide being worked on: drawing it, and everything done to it with a
// pointer. What the changes mean for the deck (undo, saving) is up to the host.

export type Tool =
  | { kind: 'select' }
  // A box or a line dragged out, or a click for the usual size.
  | { kind: 'insert'; line?: LineItem['kind']; done: (box: Box & { flipH?: boolean; flipV?: boolean; from?: Anchor; to?: Anchor }, clicked: boolean) => void; keep?: boolean }
  | { kind: 'ink'; ink: Ink }
  | { kind: 'eraser' }
  | { kind: 'polygon'; done: (points: Point[], closed: boolean) => void }
  | { kind: 'path'; done: (points: Point[]) => void };

export type CellRange = { item: string; r: number; c: number; r2: number; c2: number };
export type Host = {
  deck: () => Deck;
  // What's shown: a slide, or a layout or the master being edited.
  slide: () => Slide | undefined;
  layout: () => Layout | undefined;
  items: () => Item[];
  number: () => number;
  url: FileUrl;
  selection: () => string[];
  select: (ids: string[]) => void;
  // A change in progress (a drag, typing) is one step to undo.
  begin: () => void;
  live: (items: Item[]) => void;
  end: () => void;
  cancel: () => void;
  // Heights that come from the text, which aren't a change of their own.
  settle: (items: Item[]) => void;
  setGuides: (guides: Guide[]) => void;
  onState: () => void;
  onTool: (tool: Tool) => void;
  openItem: (item: Item) => void;
  contextMenu: (event: MouseEvent, item: Item | undefined) => void;
  drop: (event: DragEvent, at: Point) => void;
  editable: () => boolean;
  // Whether so many more things can go on it. Says so when they can't.
  room: (more: number) => boolean;
  // A text box holds no more.
  textFull: () => void;
  // For text while it's typed in: spelling.
  textPlugins?: () => Plugin[];
  // A key pressed while typing in it, before anything else gets it.
  typing?: (event: KeyboardEvent) => boolean;
  // Everything has just been drawn: for what's put over it.
  drawn?: () => void;
};

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type Handle = typeof HANDLES[number];
const CURSORS = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize'];
const MARGIN = 56;
const SNAP = 7;

export type Canvas = ReturnType<typeof createCanvas>;

export function createCanvas({ root, host }: { root: HTMLElement; host: Host }) {
  root.classList.add('deck-canvas');
  const board = document.createElement('div');
  board.className = 'deck-canvas__board';
  const overlay = document.createElement('div');
  overlay.className = 'deck-canvas__overlay';
  // Where other people are, over everything else.
  const people = document.createElement('div');
  people.className = 'deck-people';
  people.setAttribute('aria-hidden', 'true');
  root.append(board);

  let tool: Tool = { kind: 'select' };
  let zoom: number | 'fit' = 'fit';
  let scale = 1;
  let slideEl: HTMLElement | undefined;
  let own: HTMLElement;
  let ink: SVGSVGElement;
  // What's drawn now, to redraw only what changed.
  let drawn: { back: unknown[]; items: Map<string, { item: Item; element: HTMLElement }> } = { back: [], items: new Map() };
  // `given`: the text in the box as the presentation last heard of it. `frame`: everything
  // else about what it's in.
  let editing: { id: string; cell?: [number, number]; editor: TextEditor; holder: HTMLElement; given: Para[]; frame: string } | undefined;
  let cells: CellRange | undefined;
  let crop: string | undefined;
  let inGroup: string | undefined;
  let snapLines: Array<{ axis: 'x' | 'y'; at: number }> = [];
  let marquee: Box | undefined;
  let polygon: Point[] | undefined;
  let polygonAt: Point | undefined;
  let hoverAnchors: string | undefined;
  let showGuides = true;
  let showRulers = false;
  let showGrid = false;
  let paths: { anims: Anim[]; change: (id: string, path: string) => void } | undefined;
  let spot: string[] = [];

  const deck = () => host.deck();
  const at = (id: string) => host.items().find((item) => item.id === id);
  const full = <T extends Item>(item: T): T => (host.slide() ? resolved(deck(), host.layout(), item) : item);
  const picked = () => host.selection().flatMap((id) => at(id) ?? []);
  const context = () => ({ deck: deck(), url: host.url, mode: 'edit' as const, number: host.number() });

  // --- Size ---
  const measure = () => {
    const { size } = deck();
    const margin = root.clientWidth < 700 ? 16 : MARGIN;
    const room = Math.min((root.clientWidth - margin * 2) / size.w, (root.clientHeight - margin * 2) / size.h);
    scale = zoom === 'fit' ? Math.max(0.05, room) : zoom;
    const [w, h] = [size.w * scale, size.h * scale];
    const [bw, bh] = [Math.max(root.clientWidth, w + margin * 2), Math.max(root.clientHeight, h + margin * 2)];
    board.style.width = `${bw}px`;
    board.style.height = `${bh}px`;
    if (!slideEl) return;
    slideEl.style.left = `${(bw - w) / 2}px`;
    slideEl.style.top = `${(bh - h) / 2}px`;
    slideEl.style.transform = `scale(${scale})`;
    for (const layer of [overlay, people]) Object.assign(layer.style, { left: `${(bw - w) / 2}px`, top: `${(bh - h) / 2}px`, width: `${w}px`, height: `${h}px` });
  };
  const toUnits = (event: { clientX: number; clientY: number }): Point => {
    const box = overlay.getBoundingClientRect();
    return [(event.clientX - box.left) / scale, (event.clientY - box.top) / scale];
  };

  // --- Drawing the slide ---
  const place = () => {
    const slide = host.slide();
    const { theme, master, layouts, size, footer } = deck();
    const layout = host.layout();
    const back = [host.slide()?.id ?? layout?.id ?? 'master', theme, master, size.w, size.h, footer, slide ? layouts.find((l) => l.id === slide.layout) : layout?.bg, slide?.bg, slide?.hideMaster, layout?.hideMaster, host.number()];
    if (slideEl && back.length === drawn.back.length && back.every((part, i) => part === drawn.back[i])) return false;
    slideEl?.remove();
    slideEl = slide ? renderSlide(context(), { ...slide, items: [] }) : renderLayout(context(), layout ? { ...layout, items: [] } : undefined);
    if (!slide && !layout) slideEl.querySelector('.ds-layer--own')!.replaceChildren();
    slideEl.style.position = 'absolute';
    slideEl.style.transformOrigin = '0 0';
    slideEl.style.overflow = 'visible';
    // The slide's own edge hides its decorations, not what's being moved off it.
    slideEl.querySelectorAll<HTMLElement>('.ds-layer--back').forEach((layer) => { layer.style.overflow = 'hidden'; });
    slideEl.classList.add('deck-canvas__slide');
    own = slideEl.querySelector('.ds-layer--own')!;
    ink = newInkLayer(size.w, size.h);
    slideEl.append(ink);
    board.prepend(slideEl);
    if (!overlay.isConnected) board.append(overlay, people);
    drawn = { back, items: new Map() };
    return true;
  };

  const drawItem = (item: Item): HTMLElement => {
    if (host.slide()) return renderItem(context(), item, host.layout());
    const { layout } = { layout: host.layout() };
    const temp = renderLayout(context(), layout ? { ...layout, items: [item], hideMaster: true } : undefined);
    if (layout) return temp.querySelector<HTMLElement>('.ds-layer--own > .ds-item')!;
    return temp.querySelector<HTMLElement>(`.ds-layer--own > .ds-item[data-id="${item.id}"]`)!;
  };

  // A table's rows are as tall as their words need.
  const settleTables = () => {
    let changed = false;
    const items = host.items().map((item) => {
      if (item.type !== 'table') return item;
      const table = drawn.items.get(item.id)?.element.querySelector<HTMLTableElement>('table');
      if (!table || Math.abs(table.offsetHeight - item.h) < 2) return item;
      const rows = [...table.rows].map((row, r) => Math.max(20, Math.round(row.offsetHeight) || item.rows[r]));
      const h = rows.reduce((a, b) => a + b, 0);
      if (Math.abs(h - item.h) < 2) return item;
      changed = true;
      const next: TableItem = { ...item, rows, h };
      const known = drawn.items.get(item.id)!;
      known.item = next;
      known.element.style.height = `${h}px`;
      return next;
    });
    if (changed) host.settle(items);
  };

  const draw = () => {
    if (editing && !at(editing.id)) stopEditing();
    const fresh = place();
    if (fresh && editing) { editing.editor.close(); editing = undefined; }
    measure();
    const items = host.items();
    const keep = new Set(items.map((item) => item.id));
    for (const [id, { element }] of drawn.items) if (!keep.has(id)) { element.remove(); drawn.items.delete(id); }
    const added: HTMLElement[] = [];
    let last: Element | null = null;
    for (const item of items) {
      let known = drawn.items.get(item.id);
      if (!known || known.item !== item) {
        if (known && editing?.id === item.id) known.item = item;
        else {
          const element = drawItem(item);
          if (known) known.element.replaceWith(element);
          known = { item, element };
          drawn.items.set(item.id, known);
          added.push(element);
        }
      }
      const { element } = known;
      if ((last ? last.nextElementSibling : own.firstElementChild) !== element) { if (last) last.after(element); else own.prepend(element); }
      last = element;
    }
    for (const element of added) fitText(element);
    settleTables();
    drawOverlay();
  };
  // Everything again, once a font has come in or a picture has changed.
  const redraw = () => { if (editing) return; drawn = { back: [], items: new Map() }; draw(); };

  // --- What's over the slide ---
  const part = (className: string, box: Box, rot = 0, more: Record<string, string> = {}): HTMLElement => {
    const element = document.createElement('div');
    element.className = className;
    Object.assign(element.style, { left: `${box.x * scale}px`, top: `${box.y * scale}px`, width: `${box.w * scale}px`, height: `${box.h * scale}px`, ...(rot ? { transform: `rotate(${rot}deg)` } : {}), ...more });
    return element;
  };
  const dot = (className: string, x: number, y: number, data: Record<string, string>, cursor = ''): HTMLElement => {
    const element = document.createElement('div');
    element.className = `deck-handle ${className}`;
    element.style.left = `${x * scale}px`;
    element.style.top = `${y * scale}px`;
    if (cursor) element.style.cursor = cursor;
    Object.assign(element.dataset, data);
    return element;
  };
  const handlePoint = (box: Box & { rot?: number }, handle: Handle): Point => {
    const x = handle.includes('w') ? box.x : handle.includes('e') ? box.x + box.w : box.x + box.w / 2;
    const y = handle.includes('n') ? box.y : handle.includes('s') ? box.y + box.h : box.y + box.h / 2;
    return box.rot ? turned(x, y, box.x + box.w / 2, box.y + box.h / 2, box.rot) : [x, y];
  };
  const cursorOf = (handle: Handle, rot = 0) => CURSORS[(HANDLES.indexOf(handle) + Math.round(rot / 45)) % 4];

  const svgPart = (inside: string) => {
    const holder = document.createElement('div');
    holder.innerHTML = `<svg class="deck-canvas__lines" viewBox="0 0 ${deck().size.w} ${deck().size.h}">${inside}</svg>`;
    return holder.firstElementChild!;
  };

  const drawOverlay = () => {
    const out: Element[] = [];
    const { size } = deck();
    if (showGrid) out.push(part('deck-canvas__grid', { x: 0, y: 0, ...size }, 0, { backgroundSize: `${40 * scale}px ${40 * scale}px` }));
    if (showGuides) (deck().guides ?? []).forEach((guide, i) => {
      const line = part(`deck-guide deck-guide--${guide.axis}`, guide.axis === 'x' ? { x: guide.at, y: 0, w: 0, h: size.h } : { x: 0, y: guide.at, w: size.w, h: 0 });
      line.dataset.guide = String(i);
      out.push(line);
    });
    if (hoverAnchors) {
      const item = at(hoverAnchors);
      if (item) for (const side of [0, 1, 2, 3]) { const [x, y] = sideOf(full(item), side); out.push(dot('deck-handle--anchor', x, y, {})); }
    }
    const items = picked().map(full);
    const many = items.length > 1;
    for (const item of items) {
      const line = item.type === 'line';
      if (!line) out.push(part(`deck-frame${many ? ' deck-frame--thin' : ''}${item.locked ? ' is-locked' : ''}${editing?.id === item.id ? ' is-editing' : ''}`, item, item.rot));
      if (item.type === 'table' && cells?.item === item.id && !editing) {
        const box = cellsBox(item, cells);
        if (box) out.push(part('deck-frame deck-frame--cells', box));
      }
    }
    if (items.length && !items.some((item) => item.locked) && host.editable() && !crop) {
      if (!many && items[0].type === 'line') {
        const [a, b] = lineEnds(items[0]);
        out.push(dot(`deck-handle--end${items[0].from ? ' is-stuck' : ''}`, ...a, { end: '0' }, 'move'), dot(`deck-handle--end${items[0].to ? ' is-stuck' : ''}`, ...b, { end: '1' }, 'move'));
      } else {
        const [only] = items;
        const box = many ? unionOf(items.map(boundsOf)) : only;
        if (many) out.push(part('deck-frame', box));
        const rot = many ? 0 : only.rot ?? 0;
        const small = Math.min(box.w, box.h) * scale < 36;
        const table = !many && only.type === 'table';
        for (const handle of HANDLES) {
          if (small && handle.length === 1 && (box.w * scale < 36 ? 'ns' : 'ew').includes(handle)) continue;
          out.push(dot('', ...handlePoint({ ...box, rot }, handle), { handle }, cursorOf(handle, rot)));
        }
        if (table) {
          // The lines between columns and rows can be dragged.
          let x = only.x;
          only.cols.slice(0, -1).forEach((w, i) => { x += w; out.push(part('deck-divider deck-divider--col', { x, y: only.y, w: 0, h: only.h })); (out[out.length - 1] as HTMLElement).dataset.col = String(i); });
          let y = only.y;
          only.rows.slice(0, -1).forEach((h, i) => { y += h; out.push(part('deck-divider deck-divider--row', { x: only.x, y, w: only.w, h: 0 })); (out[out.length - 1] as HTMLElement).dataset.row = String(i); });
        } else {
          const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
          const [tx, ty] = turned(cx, box.y - 26 / scale, cx, cy, rot);
          out.push(dot('deck-handle--turn', tx, ty, { turn: '' }, 'grab'));
        }
        if (!many && only.type === 'shape' && geomOf(only.geom).handle) {
          const [hx, hy] = geomOf(only.geom).handle!.at(only.w, only.h, adjOf(only));
          const [x, y] = turned(only.x + (only.flipH ? only.w - hx : hx), only.y + (only.flipV ? only.h - hy : hy), cx(only), cy(only), rot);
          out.push(dot('deck-handle--adjust', x, y, { adjust: '' }, 'pointer'));
        }
      }
    }
    if (crop) {
      const item = at(crop);
      if (item?.type === 'image') {
        const whole = uncropped(full(item) as ImageItem);
        out.push(part('deck-frame deck-frame--thin', whole, item.rot));
        const [box, rot] = [full(item), item.rot ?? 0];
        out.push(part('deck-frame deck-frame--crop', box, rot));
        for (const handle of HANDLES) out.push(dot('deck-handle--crop', ...handlePoint(box, handle), { crop: handle }, cursorOf(handle, rot)));
      }
    }
    if (paths) {
      const lines = paths.anims.flatMap((anim) => {
        const item = at(anim.item);
        if (!item || !anim.path) return [];
        const box = full(item);
        const points = pointsOf(anim.path).map(([x, y]): Point => [box.x + box.w / 2 + x, box.y + box.h / 2 + y]);
        const end = points[points.length - 1];
        const active = spot.includes(anim.id);
        out.push(dot('deck-handle--path', ...end, { path: anim.id }, 'move'));
        return [`<path d="${anim.effect === 'zigzag' || anim.effect === 'line' ? `M${points.map((p) => p.join(' ')).join('L')}` : strokePath(points)}" class="deck-path${active ? ' is-active' : ''}" stroke-width="${2 / scale}" stroke-dasharray="${7 / scale} ${5 / scale}"/><circle cx="${points[0][0]}" cy="${points[0][1]}" r="${4 / scale}" class="deck-path__start"/>`];
      });
      if (lines.length) out.unshift(svgPart(lines.join('')));
    }
    if (polygon?.length) out.push(svgPart(`<path class="deck-path is-active" d="M${[...polygon, ...(polygonAt ? [polygonAt] : [])].map((p) => p.join(' ')).join('L')}" stroke-width="${2 / scale}"/>${polygon.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${(i ? 3 : 6) / scale}" class="deck-path__start"/>`).join('')}`));
    for (const { axis, at: value } of snapLines) out.push(part(`deck-snap deck-snap--${axis}`, axis === 'x' ? { x: value, y: 0, w: 0, h: size.h } : { x: 0, y: value, w: size.w, h: 0 }));
    if (marquee) out.push(part('deck-marquee', marquee));
    if (showRulers) out.push(ruler('x'), ruler('y'));
    overlay.replaceChildren(...out);
    host.drawn?.();
  };
  const cx = (box: Box) => box.x + box.w / 2;
  const cy = (box: Box) => box.y + box.h / 2;

  const ruler = (axis: 'x' | 'y') => {
    // In inches: 144 units each.
    const { size } = deck();
    const long = axis === 'x' ? size.w : size.h;
    const element = document.createElement('div');
    element.className = `deck-ruler deck-ruler--${axis}`;
    element.dataset.ruler = axis;
    element.style[axis === 'x' ? 'width' : 'height'] = `${long * scale}px`;
    const marks = [];
    for (let i = 0; i * 36 <= long; i += 1) {
      const p = i * 36 * scale;
      const size_ = i % 4 === 0 ? 10 : i % 2 === 0 ? 7 : 4;
      marks.push(axis === 'x' ? `<path d="M${p} 18v${-size_}"/>${i % 4 === 0 && i ? `<text x="${p + 3}" y="10">${i / 4}</text>` : ''}` : `<path d="M18 ${p}h${-size_}"/>${i % 4 === 0 && i ? `<text x="2" y="${p + 11}">${i / 4}</text>` : ''}`);
    }
    element.innerHTML = `<svg width="100%" height="100%">${marks.join('')}</svg>`;
    return element;
  };

  // --- Snapping ---
  // The lines something can line up with: the slide, guides and other things.
  const targets = (moving: Set<string>) => {
    const { size, guides = [] } = deck();
    const xs = [0, size.w / 2, size.w];
    const ys = [0, size.h / 2, size.h];
    if (showGuides) for (const guide of guides) (guide.axis === 'x' ? xs : ys).push(guide.at);
    for (const item of host.items()) {
      if (moving.has(item.id) || item.type === 'line' || item.type === 'draw') continue;
      const box = boundsOf(full(item));
      xs.push(box.x, box.x + box.w / 2, box.x + box.w);
      ys.push(box.y, box.y + box.h / 2, box.y + box.h);
    }
    return { xs, ys };
  };
  const nearest = (mine: number[], lines: number[]) => {
    let best: { by: number; at: number } | undefined;
    for (const m of mine) for (const line of lines) { const by = line - m; if (Math.abs(by) * scale <= SNAP && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, at: line }; }
    if (!best && showGrid) { const by = Math.round(mine[0] / 40) * 40 - mine[0]; if (Math.abs(by) * scale <= SNAP) best = { by, at: mine[0] + by }; }
    return best;
  };

  // --- Dragging ---
  // One drag, from the pointer going down to it coming up. Escape undoes it.
  let dragging = false;
  // What's dragged, as this drag last left it.
  let left = new Map<string, Item>();
  const drag = (event: PointerEvent, { move, done, threshold = 3 }: { move: (e: PointerEvent, dx: number, dy: number) => void; done?: (moved: boolean, e: PointerEvent) => void; threshold?: number }) => {
    const [sx, sy] = [event.clientX, event.clientY];
    let moved = false;
    try { root.setPointerCapture(event.pointerId); } catch { /* the window hears it too */ }
    const onMove = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < threshold) return;
      if (!moved) { moved = true; dragging = true; left = new Map(host.items().map((item) => [item.id, item])); host.begin(); }
      move(e, (e.clientX - sx) / scale, (e.clientY - sy) / scale);
      drawOverlay();
    };
    const stop = (e: PointerEvent, cancelled = false) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      dragging = false;
      snapLines = [];
      hoverAnchors = undefined;
      if (moved) { if (cancelled) host.cancel(); else host.end(); }
      if (!cancelled) done?.(moved, e);
      draw();
    };
    const onUp = (e: PointerEvent) => stop(e);
    const onCancel = (e: PointerEvent) => stop(e, true);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(event, true); } };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
  };
  const setItems = (changes: Map<string, Item>) => {
    host.live(host.items().map((item) => { const next = changes.get(item.id); return next ? onto(item, next) : item; }));
    draw();
  };
  // Only what the drag changes: someone else can be writing in the same box.
  const onto = (now: Item, next: Item): Item => {
    const [was, to] = [left.get(now.id), next] as unknown as Array<Record<string, unknown>>;
    left.set(now.id, next);
    if (!was || was === now as unknown) return next;
    const out = { ...now } as unknown as Record<string, unknown>;
    for (const key of new Set([...Object.keys(was), ...Object.keys(to)])) if (to[key] !== was[key]) { if (to[key] === undefined) delete out[key]; else out[key] = to[key]; }
    return out as unknown as Item;
  };
  const r = Math.round;
  // Somewhere of its own, no longer where its layout has it.
  const freed = <T extends Item>(item: T): T => {
    if (!item.inherit) return item;
    const { inherit: _inherit, ...rest } = full(item);
    const { type } = item;
    // Only the place is taken over; its look still comes from the layout.
    const own_ = { ...item, x: rest.x, y: rest.y, w: rest.w, h: rest.h, ...(rest.rot ? { rot: rest.rot } : {}) } as T;
    delete own_.inherit;
    return type ? own_ : own_;
  };

  const startMove = (event: PointerEvent, clicked: () => void) => {
    let start = picked().filter((item) => !item.locked).map(freed);
    let copied = false;
    const ids = new Set(start.map((item) => item.id));
    if (!start.length) { drag(event, { move: () => {}, done: (moved) => { if (!moved) clicked(); } }); return; }
    const origin = unionOf(start.map(boundsOf));
    const lines = targets(ids);
    drag(event, {
      move: (e, dx, dy) => {
        if (e.altKey && !copied && host.room(start.length)) {
          // The copy is what's carried off.
          copied = true;
          const map = new Map(start.map((item) => [item.id, newId()]));
          const groups = new Map<string, string>();
          const copies = start.map((item) => { const group = item.group && (groups.get(item.group) ?? groups.set(item.group, newId()).get(item.group)!); return { ...item, id: map.get(item.id)!, ...(group ? { group } : {}) }; });
          host.live([...host.items(), ...copies]);
          host.select(copies.map((item) => item.id));
          start = copies;
        }
        let [mx, my] = [dx, dy];
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) my = 0; else mx = 0; }
        snapLines = [];
        if (!e.ctrlKey && !e.metaKey) {
          const box = { ...origin, x: origin.x + mx, y: origin.y + my };
          const [sx, sy] = [nearest([box.x, cx(box), box.x + box.w], lines.xs), nearest([box.y, cy(box), box.y + box.h], lines.ys)];
          if (sx && (mx || !e.shiftKey)) { mx += sx.by; snapLines.push({ axis: 'x', at: sx.at }); }
          if (sy && (my || !e.shiftKey)) { my += sy.by; snapLines.push({ axis: 'y', at: sy.at }); }
        }
        setItems(new Map(start.map((item) => {
          const next = { ...item, x: r(item.x + mx), y: r(item.y + my) } as Item;
          // Dragged away from what it was stuck to.
          if (next.type === 'line') { if (next.from && !ids.has(next.from.item)) delete next.from; if (next.to && !ids.has(next.to.item)) delete next.to; }
          return [item.id, next];
        })));
      },
      done: (moved) => { if (!moved) clicked(); },
    });
  };

  const scaledItem = (item: Item, from: Box, to: Box): Item => {
    const [kx, ky] = [to.w / (from.w || 1), to.h / (from.h || 1)];
    // A thing on its side grows the other way.
    const sideways = Math.round(((item.rot ?? 0) % 180) / 90) === 1;
    const [mx, my] = [to.x + (cx(item) - from.x) * kx, to.y + (cy(item) - from.y) * ky];
    return sized(item, { x: mx - (item.w * (sideways ? ky : kx)) / 2, y: my - (item.h * (sideways ? kx : ky)) / 2, w: item.w * (sideways ? ky : kx), h: item.h * (sideways ? kx : ky) });
  };
  const sized = (item: Item, box: Box): Item => {
    const next = { ...item, x: r(box.x), y: r(box.y), w: Math.max(item.type === 'line' ? 0 : 1, r(box.w)), h: Math.max(item.type === 'line' ? 0 : 1, r(box.h)) } as Item;
    if (next.type === 'table' && item.type === 'table') {
      const spread = (sizes: number[], total: number, least: number) => { const sum = sizes.reduce((a, b) => a + b, 0); return sizes.map((size) => Math.max(least, r((size * total) / sum))); };
      next.cols = spread(item.cols, next.w, 40);
      next.rows = spread(item.rows, next.h, 20);
      next.w = next.cols.reduce((a, b) => a + b, 0);
      next.h = next.rows.reduce((a, b) => a + b, 0);
    }
    if (next.type === 'shape' && next.text?.fit === 'grow' && !next.ph && Math.abs(box.h - item.h) > 1) { const { fit: _fit, ...text } = next.text; next.text = text; }
    return next;
  };

  const startResize = (event: PointerEvent, handle: Handle) => {
    const start = picked().filter((item) => !item.locked).map((item) => ({ from: freed(item), look: full(item) }));
    const many = start.length > 1;
    const rot = many ? 0 : start[0].look.rot ?? 0;
    const box: Box = many ? unionOf(start.map(({ look }) => boundsOf(look))) : { x: start[0].look.x, y: start[0].look.y, w: start[0].look.w, h: start[0].look.h };
    const lines = targets(new Set(start.map(({ from }) => from.id)));
    const [left, top, right, bottom] = [handle.includes('w'), handle.includes('n'), handle.includes('e'), handle.includes('s')];
    const natural = !many && ['image', 'media', 'draw'].includes(start[0].from.type) || many;
    drag(event, {
      threshold: 1,
      move: (e, dx, dy) => {
        // The pointer's way in the thing's own directions.
        let [mx, my] = rot ? turned(dx, dy, 0, 0, -rot) : [dx, dy];
        snapLines = [];
        if (!rot && !e.ctrlKey && !e.metaKey) {
          if (left || right) { const s = nearest([left ? box.x + mx : box.x + box.w + mx], lines.xs); if (s) { mx += s.by; snapLines.push({ axis: 'x', at: s.at }); } }
          if (top || bottom) { const s = nearest([top ? box.y + my : box.y + box.h + my], lines.ys); if (s) { my += s.by; snapLines.push({ axis: 'y', at: s.at }); } }
        }
        const middle = e.altKey ? 2 : 1;
        let w = Math.max(8, box.w + (right ? mx : left ? -mx : 0) * middle);
        let h = Math.max(8, box.h + (bottom ? my : top ? -my : 0) * middle);
        const corner = handle.length === 2;
        if (corner && (natural ? !e.shiftKey : e.shiftKey)) {
          const k = Math.max(w / box.w, h / box.h);
          w = box.w * k;
          h = box.h * k;
        }
        // The other side stays where it is, turned or not.
        const fx = e.altKey ? 0 : left ? (box.w - w) / 2 : right ? (w - box.w) / 2 : 0;
        const fy = e.altKey ? 0 : top ? (box.h - h) / 2 : bottom ? (h - box.h) / 2 : 0;
        const [ox, oy] = rot ? turned(fx, fy, 0, 0, rot) : [fx, fy];
        const next = { x: cx(box) + ox - w / 2, y: cy(box) + oy - h / 2, w, h };
        setItems(new Map(start.map(({ from }) => [from.id, many ? scaledItem(from, box, next) : sized(from, next)])));
      },
    });
  };

  const startTurn = (event: PointerEvent) => {
    const start = picked().filter((item) => !item.locked).map(freed);
    const looks = start.map(full);
    const box = start.length > 1 ? unionOf(looks.map(boundsOf)) : looks[0];
    const [mx, my] = [cx(box), cy(box)];
    const [px, py] = toUnits(event);
    const first = Math.atan2(py - my, px - mx);
    drag(event, {
      threshold: 1,
      move: (e) => {
        const [x, y] = toUnits(e);
        let by = ((Math.atan2(y - my, x - mx) - first) * 180) / Math.PI;
        const now = (looks[0].rot ?? 0) + by;
        const step = e.shiftKey ? 15 : 45;
        const tidy = Math.round(now / step) * step;
        if (e.shiftKey || (start.length === 1 && Math.abs(now - tidy) < 3)) by += tidy - now;
        setItems(new Map(start.map((item) => {
          const [nx, ny] = turned(cx(item), cy(item), mx, my, by);
          if (item.type === 'line') { const [a, b] = lineEnds(item).map(([lx, ly]) => turned(lx, ly, mx, my, by)); return [item.id, { ...item, ...lineBetween(a, b) }]; }
          return [item.id, { ...item, x: r(nx - item.w / 2), y: r(ny - item.h / 2), rot: r((((item.rot ?? 0) + by) % 360 + 360) % 360) || undefined } as Item];
        })));
      },
    });
  };

  const startAdjust = (event: PointerEvent) => {
    const item = freed(picked()[0]) as ShapeItem;
    const look = full(item);
    const handle = geomOf(item.geom).handle!;
    drag(event, {
      threshold: 1,
      move: (e) => {
        const [x, y] = turned(...toUnits(e), cx(look), cy(look), -(look.rot ?? 0));
        const [px, py] = [look.flipH ? look.x + look.w - x : x - look.x, look.flipV ? look.y + look.h - y : y - look.y];
        setItems(new Map([[item.id, { ...item, adj: r(handle.to(px, py, look.w, look.h) * 1000) }]]));
      },
    });
  };

  // The side of something near a point, for a connector to hold on to.
  const anchorNear = ([x, y]: Point, not: string): { anchor: Anchor; at: Point } | undefined => {
    hoverAnchors = undefined;
    for (const item of [...host.items()].reverse()) {
      if (item.id === not || item.type === 'line' || item.type === 'draw') continue;
      const look = full(item);
      const box = boundsOf(look);
      const near = 22 / scale;
      if (x < box.x - near || y < box.y - near || x > box.x + box.w + near || y > box.y + box.h + near) continue;
      hoverAnchors = item.id;
      const sides = [0, 1, 2, 3].map((side) => ({ side, p: sideOf(look, side) })).map((s) => ({ ...s, far: Math.hypot(s.p[0] - x, s.p[1] - y) })).sort((a, b) => a.far - b.far);
      if (sides[0].far * scale < 20) return { anchor: { item: item.id, side: sides[0].side as Anchor['side'] }, at: sides[0].p };
      return undefined;
    }
    return undefined;
  };
  const straightened = ([x, y]: Point, [ox, oy]: Point): Point => {
    const a = Math.round(Math.atan2(y - oy, x - ox) / (Math.PI / 4)) * (Math.PI / 4);
    const long = Math.abs(Math.cos(a)) > 0.9 ? Math.abs(x - ox) : Math.abs(Math.sin(a)) > 0.9 ? Math.abs(y - oy) : Math.max(Math.abs(x - ox), Math.abs(y - oy)) * Math.SQRT2;
    return [ox + Math.cos(a) * long, oy + Math.sin(a) * long];
  };
  const startLineEnd = (event: PointerEvent, end: 0 | 1) => {
    const item = picked()[0] as LineItem;
    const ends = lineEnds(item);
    const key = end ? 'to' : 'from';
    drag(event, {
      threshold: 1,
      move: (e) => {
        let p = toUnits(e);
        const stuck = e.ctrlKey || e.metaKey ? undefined : anchorNear(p, item.id);
        if (stuck) p = stuck.at; else if (e.shiftKey) p = straightened(p, ends[1 - end]);
        const next: LineItem = { ...item, ...(end ? lineBetween(ends[0], p) : lineBetween(p, ends[1])) };
        if (stuck) next[key] = stuck.anchor; else delete next[key];
        setItems(new Map([[item.id, next]]));
      },
    });
  };

  const startDivider = (event: PointerEvent, axis: 'cols' | 'rows', index: number) => {
    const item = picked()[0] as TableItem;
    drag(event, {
      threshold: 1,
      move: (e, dx, dy) => {
        const sizes = [...item[axis]];
        if (axis === 'cols' && !e.shiftKey) {
          // The table stays as wide as it was.
          const by = clamp(dx, 40 - sizes[index], sizes[index + 1] - 40);
          sizes[index] = r(sizes[index] + by);
          sizes[index + 1] = item.cols[index] + item.cols[index + 1] - sizes[index];
        } else sizes[index] = Math.max(20, r(sizes[index] + (axis === 'cols' ? dx : dy)));
        const total = sizes.reduce((a, b) => a + b, 0);
        setItems(new Map([[item.id, { ...item, [axis]: sizes, ...(axis === 'cols' ? { w: total } : { h: total }) }]]));
      },
    });
  };

  // --- Cropping ---
  const uncropped = (item: ImageItem): Box => {
    const c = item.crop ?? { l: 0, t: 0, r: 0, b: 0 };
    const [w, h] = [(item.w * 1000) / (1000 - c.l - c.r), (item.h * 1000) / (1000 - c.t - c.b)];
    const [ox, oy] = [(-c.l / 1000) * w + w / 2 - item.w / 2, (-c.t / 1000) * h + h / 2 - item.h / 2];
    const [tx, ty] = item.rot ? turned(ox, oy, 0, 0, item.rot) : [ox, oy];
    return { x: cx(item) + tx - w / 2, y: cy(item) + ty - h / 2, w, h };
  };
  const cropped = (item: ImageItem, box: Box, whole: Box): ImageItem => {
    // Both in the picture's own directions, from its middle.
    const rot = item.rot ?? 0;
    const [ox, oy] = turned(cx(box) - cx(whole), cy(box) - cy(whole), 0, 0, -rot);
    const l = clamp(r(((ox - box.w / 2 + whole.w / 2) / whole.w) * 1000), 0, 950);
    const t = clamp(r(((oy - box.h / 2 + whole.h / 2) / whole.h) * 1000), 0, 950);
    const right = clamp(r(((whole.w / 2 - ox - box.w / 2) / whole.w) * 1000), 0, 950 - l);
    const b = clamp(r(((whole.h / 2 - oy - box.h / 2) / whole.h) * 1000), 0, 950 - t);
    const next: ImageItem = { ...item, x: r(box.x), y: r(box.y), w: Math.max(4, r(box.w)), h: Math.max(4, r(box.h)), crop: { l, t, r: right, b } };
    if (!l && !t && !right && !b) delete next.crop;
    return next;
  };
  const startCrop = (event: PointerEvent, handle?: Handle) => {
    const item = freed(at(crop!) as ImageItem);
    const look = full(item);
    const whole = uncropped(look);
    const rot = look.rot ?? 0;
    drag(event, {
      threshold: 1,
      move: (_e, dx, dy) => {
        const [mx, my] = rot ? turned(dx, dy, 0, 0, -rot) : [dx, dy];
        const [ox, oy] = turned(cx(look) - cx(whole), cy(look) - cy(whole), 0, 0, -rot);
        // The frame and the picture, seen from the picture's middle.
        let [x1, y1, x2, y2] = [ox - look.w / 2, oy - look.h / 2, ox + look.w / 2, oy + look.h / 2];
        const [hw, hh] = [whole.w / 2, whole.h / 2];
        if (!handle) {
          // The picture moves behind the frame.
          const bx = clamp(-mx, -hw - x1, hw - x2);
          const by = clamp(-my, -hh - y1, hh - y2);
          const moved = { ...whole };
          const [tx, ty] = turned(-bx, -by, 0, 0, rot);
          moved.x += tx;
          moved.y += ty;
          setItems(new Map([[item.id, cropped(item, look, moved)]]));
          return;
        }
        if (handle.includes('w')) x1 = clamp(x1 + mx, -hw, x2 - 10);
        if (handle.includes('e')) x2 = clamp(x2 + mx, x1 + 10, hw);
        if (handle.includes('n')) y1 = clamp(y1 + my, -hh, y2 - 10);
        if (handle.includes('s')) y2 = clamp(y2 + my, y1 + 10, hh);
        const [tx, ty] = turned((x1 + x2) / 2, (y1 + y2) / 2, 0, 0, rot);
        setItems(new Map([[item.id, cropped(item, { x: cx(whole) + tx - (x2 - x1) / 2, y: cy(whole) + ty - (y2 - y1) / 2, w: x2 - x1, h: y2 - y1 }, whole)]]));
      },
    });
  };
  const setCrop = (id: string | undefined) => { crop = id; if (id) host.select([id]); drawOverlay(); host.onState(); };

  // --- Table cells ---
  const cellsBox = (item: TableItem, range: CellRange): Box | undefined => {
    const [r1, r2] = [Math.min(range.r, range.r2), Math.max(range.r, range.r2)];
    const [c1, c2] = [Math.min(range.c, range.c2), Math.max(range.c, range.c2)];
    if (r2 >= item.rows.length || c2 >= item.cols.length) return undefined;
    const sum = (list: number[], to: number) => list.slice(0, to).reduce((a, b) => a + b, 0);
    const cell = item.cells[r1][c1];
    const [re, ce] = [Math.max(r2 + 1, r1 + (cell.rs ?? 1)), Math.max(c2 + 1, c1 + (cell.cs ?? 1))];
    return { x: item.x + sum(item.cols, c1), y: item.y + sum(item.rows, r1), w: sum(item.cols, ce) - sum(item.cols, c1), h: sum(item.rows, re) - sum(item.rows, r1) };
  };
  const cellAt = (event: { clientX: number; clientY: number }): { id: string; r: number; c: number } | undefined => {
    const td = document.elementsFromPoint(event.clientX, event.clientY).find((e): e is HTMLElement => e instanceof HTMLElement && Boolean(e.closest('.ds-item [data-cell]')))?.closest<HTMLElement>('[data-cell]');
    const id = td?.closest<HTMLElement>('.ds-item')?.dataset.id;
    if (!td || !id || !own.contains(td)) return undefined;
    const [row, col] = td.dataset.cell!.split(':').map(Number);
    return { id, r: row, c: col };
  };
  const nextCell = (by: number, down = false) => {
    if (!cells) return;
    const item = at(cells.item);
    if (item?.type !== 'table') return;
    const [rows, cols] = [item.rows.length, item.cols.length];
    let index = cells.r * cols + cells.c;
    do { index += down ? by * cols : by; } while (index >= 0 && index < rows * cols && item.cells[Math.floor(index / cols)][index % cols].hidden);
    if (index < 0 || index >= rows * cols) return;
    editText(item.id, { cell: [Math.floor(index / cols), index % cols], all: true });
  };

  // --- Typing ---
  const textIn = (item: Item | undefined, cell?: [number, number]): Para[] | undefined => (cell ? item?.type === 'table' ? item.cells[cell[0]]?.[cell[1]]?.text.paras : undefined : item?.type === 'shape' ? item.text?.paras ?? [] : undefined);
  // The rest of it, to tell whether it has to be drawn anew around the text.
  const frameOf = (item: Item | undefined, cell?: [number, number]) => {
    const look = full(item!);
    const words = <T extends { paras: Para[] }>(text: T) => ({ ...text, paras: [] });
    return JSON.stringify([deck().theme, look.type === 'shape' ? { ...look, text: look.text && words(look.text) }
      : look.type === 'table' && cell ? { ...look, cells: look.cells.map((line, y) => line.map((c, x) => (y === cell[0] && x === cell[1] ? { ...c, text: words(c.text) } : c))) } : look]);
  };
  const alike = (a: Para[], b: Para[]) => a === b || JSON.stringify(a) === JSON.stringify(b);

  // Someone else changed the presentation. The box being typed in stays open,
  // with their words in it as well.
  const receive = () => {
    if (crop && !at(crop)) crop = undefined;
    if (cells) {
      const [was, now] = [drawn.items.get(cells.item)?.item, at(cells.item)];
      if (now?.type !== 'table') cells = undefined; else if (was?.type === 'table' && was !== now) {
        const [r1, c1] = cellAfter(was, now, cells.r, cells.c);
        const [r2, c2] = cellAfter(was, now, cells.r2, cells.c2);
        cells = { item: now.id, r: r1, c: c1, r2, c2 };
      }
    }
    if (editing) {
      const { id, editor, frame, given } = editing;
      const now = at(id);
      const was = drawn.items.get(id)?.item;
      const cell = editing.cell && now?.type === 'table' && was?.type === 'table' ? cellAfter(was, now, ...editing.cell) : undefined;
      const paras = textIn(now, cell);
      if (!now || !paras || now.locked) stopEditing(); else if (cell?.join() !== editing.cell?.join() || frameOf(now, cell) !== frame) {
        const [place, there] = [editor.place(), editor.view.hasFocus()];
        const splice = spliceOf(flatOf(editor.paras() as never).text, flatOf(paras as never).text);
        const stays = (flat: number) => (splice ? carry(flat, splice, 'before') : flat);
        stopEditing();
        editText(id, { cell, quiet: !there });
        (editing as { editor: TextEditor } | undefined)?.editor.select({ from: stays(place.from), to: stays(place.to) });
      } else if (!alike(paras, given) && !editor.view.composing) { editor.receive(paras); editing.given = paras; if (now.type === 'shape' && full(now as ShapeItem).text?.fit === 'shrink') fitOne(editing.holder, false); }
    }
    draw();
  };

  const stopEditing = () => {
    if (!editing) return;
    const { editor, id, holder } = editing;
    editing = undefined;
    editor.close();
    holder.remove();
    host.end();
    drawn.items.delete(id);
    own.querySelector(`:scope > [data-id="${CSS.escape(id)}"]`)?.remove();
    draw();
    host.onState();
  };
  const editText = (id: string, { cell, point, all, text, blank, quiet }: { cell?: [number, number]; point?: { left: number; top: number }; all?: boolean; text?: string; blank?: { para: number; from: number; to: number }; quiet?: boolean } = {}) => {
    if (editing?.id === id && editing.cell?.join() === cell?.join()) { if (all) selectAllText(editing.editor); if (blank) selectWords(editing.editor, blank); editing.editor.view.focus(); return; }
    stopEditing();
    const item = at(id);
    if (!item || !host.editable() || (item.type !== 'shape' && item.type !== 'table') || item.locked) return;
    host.select([id]);
    crop = undefined;
    const element = drawn.items.get(id)!.element;
    const { theme } = deck();
    const look = full(item);
    let holder: HTMLElement;
    let body;
    if (look.type === 'table') {
      const [row, col] = cell ?? [0, 0];
      const td = element.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`);
      if (!td) return;
      body = cellText(look.cells[row][col].text, cellLook(look, row, theme));
      holder = document.createElement('div');
      holder.className = 'ds-cell-editor';
      td.replaceChildren(holder);
      cells = { item: id, r: row, c: col, r2: row, c2: col };
    } else {
      body = look.text ?? { paras: [{ runs: [] }], valign: 'middle' as const, style: { align: 'center' as const } };
      const box = textBox(look);
      if (look.flipH) box.x = look.w - box.x - box.w;
      if (look.flipV) box.y = look.h - box.y - box.h;
      holder = textElement(body, theme, box);
      holder.replaceChildren();
      element.querySelector(':scope > .ds-text')?.remove();
      element.querySelector(':scope > .ds-hint')?.remove();
      element.append(holder);
    }
    holder.classList.add('is-editing');
    const flow = document.createElement('div');
    holder.append(flow);
    host.begin();
    const editor = createTextEditor({
      mount: flow, body, theme, plugins: host.textPlugins?.(),
      onState: () => host.onState(),
      onFull: () => host.textFull(),
      onChange: (paras) => {
        const now = at(id);
        if (!now) return;
        // Someone else's words that aren't in the box yet.
        const held = textIn(now, cell);
        const own = paras;
        if (editing && held && !alike(held, editing.given)) paras = mergeStyled(editing.given as never, paras as never, held as never) as unknown as Para[];
        if (now.type === 'table' && cell) host.live(host.items().map((i) => (i.id === id ? { ...now, cells: now.cells.map((line, y) => (y === cell[0] ? line.map((c, x) => (x === cell[1] ? { ...c, text: { ...c.text, paras } } : c)) : line)) } : i)));
        else if (now.type === 'shape') {
          let next: ShapeItem = { ...now, text: { ...(now.text ?? { valign: 'middle', style: { align: 'center' } }), paras } };
          if (body.fit === 'grow') {
            const h = Math.max(20, r(flow.offsetHeight + 2 * parseFloat(getComputedStyle(holder).paddingTop)));
            if (Math.abs(h - full(now).h) > 1) { next = { ...freed(next), h }; element.style.height = `${h}px`; holder.style.height = `${h}px`; }
          }
          host.live(host.items().map((i) => (i.id === id ? next : i)));
        }
        const known = drawn.items.get(id);
        if (known) known.item = at(id)!;
        if (body.fit === 'shrink') fitOne(holder, false);
        if (now.type === 'table') settleTables();
        if (editing) { editing.given = own; editing.frame = frameOf(at(id), cell); }
        drawOverlay();
      },
      onKey: (event, view) => typingKey(event, view),
    });
    editing = { id, cell, editor, holder, given: textIn(item, cell) ?? body.paras, frame: frameOf(item, cell) };
    editor.view.dom.addEventListener('compositionend', () => window.setTimeout(() => { if (editing?.editor === editor) receive(); }));
    if (body.fit === 'shrink') fitOne(holder, false);
    drawOverlay();
    if (text !== undefined) { selectAllText(editor); editor.view.dispatch(editor.view.state.tr.insertText(text)); } else if (blank) selectWords(editor, blank); else if (all) selectAllText(editor); else {
      const pos = point && editor.view.posAtCoords(point);
      caretAtEnd(editor);
      if (pos) editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.near(editor.view.state.doc.resolve(pos.pos))));
    }
    if (!quiet) editor.view.focus();
    host.onState();
  };

  // Where some text is on the screen: a caret, and what's selected.
  const spotIn = (id: string, cell: [number, number] | undefined, from: number, to: number): { caret: DOMRect; marks: DOMRect[] } | undefined => {
    const element = drawn.items.get(id)?.element;
    const flow = (cell ? element?.querySelector(`[data-cell="${cell[0]}:${cell[1]}"]`) : element)?.querySelector('.ds-flow');
    if (!flow) return undefined;
    const lines = [...flow.children].filter((child) => child.tagName === 'P');
    const placeAt = (flat: number): { node: Node; offset: number; line: Element } | undefined => {
      let rest = flat;
      for (const line of lines) {
        const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => (node instanceof Element
          ? node.matches('[aria-hidden], .ProseMirror-trailingBreak') ? NodeFilter.FILTER_REJECT : node.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
          : NodeFilter.FILTER_ACCEPT));
        let last: { node: Node; offset: number } = { node: line, offset: line.childNodes.length };
        const empty = !line.textContent && !line.querySelector('br:not(.ProseMirror-trailingBreak)');
        for (let node = empty ? null : walk.nextNode(); node; node = walk.nextNode()) {
          const long = node instanceof Text ? node.length : 1;
          const index = node instanceof Text ? 0 : [...node.parentNode!.childNodes].indexOf(node as ChildNode);
          if (rest <= long) return node instanceof Text ? { node, offset: rest, line } : { node: node.parentNode!, offset: index + rest, line };
          rest -= long;
          last = node instanceof Text ? { node, offset: long } : { node: node.parentNode!, offset: index + 1 };
        }
        if (!rest) return { ...last, line };
        rest -= 1;
      }
      return undefined;
    };
    const [a, b] = [placeAt(from), placeAt(to)];
    if (!a || !b) return undefined;
    const range = document.createRange();
    range.setStart(b.node, b.offset);
    let caret = range.getClientRects()[0] ?? range.getBoundingClientRect();
    if (!caret.height) {
      const box = b.line.getBoundingClientRect();
      caret = new DOMRect(getComputedStyle(b.line).textAlign === 'center' ? box.left + box.width / 2 : box.left, box.top, 0, box.height);
    }
    if (from === to) return { caret, marks: [] };
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    return { caret, marks: [...range.getClientRects()].filter((box) => box.width) };
  };
  const typingKey = (event: KeyboardEvent, _view: EditorView): boolean => {
    if (host.typing?.(event)) return true;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); const { id } = editing!; stopEditing(); host.select([id]); drawOverlay(); root.focus({ preventScroll: true }); return true; }
    if (event.key === 'Tab' && editing?.cell) { event.preventDefault(); nextCell(event.shiftKey ? -1 : 1); return true; }
    return false;
  };

  // --- The pointer ---
  const idsWith = (item: Item) => (item.group && inGroup !== item.group ? host.items().filter((other) => other.group === item.group).map((other) => other.id) : [item.id]);
  const itemFor = (event: MouseEvent) => {
    // A press is captured, so a double click arrives at the whole canvas:
    // what's under the pointer is what counts.
    const target = event.target === root ? document.elementsFromPoint(event.clientX, event.clientY).find((e) => own?.contains(e) && e !== own) : event.target as Element | null;
    const id = target?.closest?.<HTMLElement>('.ds-item')?.dataset.id;
    return id && own?.contains(target!) ? at(id) : undefined;
  };

  const startInsert = (event: PointerEvent, insert: Extract<Tool, { kind: 'insert' }>) => {
    const start = toUnits(event);
    const stuck = insert.line ? anchorNear(start, '') : undefined;
    const from = stuck?.at ?? start;
    let box: (Box & { flipH?: boolean; flipV?: boolean; from?: Anchor; to?: Anchor }) | undefined;
    const lines = targets(new Set());
    const [sx, sy] = [event.clientX, event.clientY];
    const move = (e: PointerEvent) => {
      if (!box && Math.hypot(e.clientX - sx, e.clientY - sy) < 4) return;
      let [x, y] = toUnits(e);
      if (insert.line) {
        const other = anchorNear([x, y], '');
        if (other) [x, y] = other.at; else if (e.shiftKey) [x, y] = straightened([x, y], from);
        box = { ...lineBetween(from, [x, y]), ...(stuck ? { from: stuck.anchor } : {}), ...(other && other.anchor.item !== stuck?.anchor.item ? { to: other.anchor } : {}) };
        const shape = lineShape({ ...box, kind: insert.line });
        ink.innerHTML = `<path transform="translate(${box.x} ${box.y})" d="${shape.d}" fill="none" stroke="${colorIn(deck().theme, 'a1')}" stroke-width="${3 / scale}"/>`;
        drawOverlay();
        return;
      }
      snapLines = [];
      const [nx, ny] = [nearest([x], lines.xs), nearest([y], lines.ys)];
      if (nx) { x = nx.at; snapLines.push({ axis: 'x', at: x }); }
      if (ny) { y = ny.at; snapLines.push({ axis: 'y', at: y }); }
      let [w, h] = [x - from[0], y - from[1]];
      if (e.shiftKey) { const side = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * side; h = Math.sign(h || 1) * side; }
      box = { x: r(Math.min(from[0], from[0] + w)), y: r(Math.min(from[1], from[1] + h)), w: r(Math.abs(w)), h: r(Math.abs(h)) };
      marquee = box;
      drawOverlay();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      marquee = undefined;
      snapLines = [];
      hoverAnchors = undefined;
      ink.innerHTML = '';
      if (!insert.keep) setTool({ kind: 'select' });
      insert.done(box ?? { x: r(start[0]), y: r(start[1]), w: 0, h: 0 }, !box);
      drawOverlay();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const rubOut = (event: PointerEvent) => {
    host.begin();
    const reach = 10 / scale;
    let last = toUnits(event);
    const rub = (to: Point) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - last[0], to[1] - last[1]) / reach));
      const gone = new Set<string>();
      for (let i = 1; i <= steps; i += 1) {
        const p: Point = [last[0] + ((to[0] - last[0]) * i) / steps, last[1] + ((to[1] - last[1]) * i) / steps];
        for (const item of host.items()) if (item.type === 'draw' && !item.locked && touches(item as DrawItem, ...p, reach)) gone.add(item.id);
      }
      last = to;
      if (gone.size) { host.live(host.items().filter((item) => !gone.has(item.id))); draw(); }
    };
    rub(last);
    const move = (e: PointerEvent) => rub(toUnits(e));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); host.end(); draw(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const finishPolygon = (closed: boolean) => {
    const points = polygon;
    const current = tool;
    polygon = undefined;
    polygonAt = undefined;
    setTool({ kind: 'select' });
    if (points && points.length > 1 && current.kind === 'polygon') current.done(points, closed && points.length > 2);
    drawOverlay();
  };

  root.addEventListener('pointerdown', (event) => {
    if (event.button === 1) return;
    const target = event.target as HTMLElement;
    if (editing && editing.holder.contains(target)) return;
    if (!host.editable()) return;
    root.focus({ preventScroll: true });
    if (event.button !== 0) return;
    if (tool.kind === 'insert') { event.preventDefault(); stopEditing(); startInsert(event, tool); return; }
    if (tool.kind === 'ink') {
      event.preventDefault();
      stopEditing();
      const { ink: pen } = tool;
      startInk(event, { layer: ink, toUnits, scale, ink: pen, color: colorIn(deck().theme, pen.color), onDone: (points) => { if (!host.room(1)) return; host.begin(); host.live([...host.items(), inkItem(points, pen)]); host.end(); draw(); } });
      return;
    }
    if (tool.kind === 'eraser') { event.preventDefault(); rubOut(event); return; }
    if (tool.kind === 'path') { const { done } = tool; event.preventDefault(); startInk(event, { layer: ink, toUnits, scale, ink: { color: 'a1', w: 3 / scale }, color: colorIn(deck().theme, 'a1'), onDone: (points) => { setTool({ kind: 'select' }); done(points); } }); return; }
    if (tool.kind === 'polygon') {
      event.preventDefault();
      const p = toUnits(event);
      if (polygon && Math.hypot(polygon[0][0] - p[0], polygon[0][1] - p[1]) * scale < 12 && polygon.length > 2) finishPolygon(true);
      else { polygon = [...(polygon ?? []), p]; drawOverlay(); }
      return;
    }
    const { handle, end, adjust, turn, col, row, guide, crop: cropping, path, ruler: from } = target.dataset;
    if (overlay.contains(target) && (handle || end || adjust !== undefined || turn !== undefined || col || row || guide || cropping || path || from)) {
      event.preventDefault();
      if (!cropping) stopEditing();
      if (cropping) startCrop(event, cropping as Handle);
      else if (handle) startResize(event, handle as Handle);
      else if (end) startLineEnd(event, Number(end) as 0 | 1);
      else if (adjust !== undefined) startAdjust(event);
      else if (turn !== undefined) startTurn(event);
      else if (col) startDivider(event, 'cols', Number(col));
      else if (row) startDivider(event, 'rows', Number(row));
      else if (path) startPathEnd(event, path);
      else startGuide(event, guide === undefined ? undefined : Number(guide), from as 'x' | 'y' | undefined);
      return;
    }
    if (crop) { if (itemFor(event)?.id === crop) { event.preventDefault(); startCrop(event); return; } setCrop(undefined); }
    const item = itemFor(event);
    const extend = event.shiftKey || event.ctrlKey || event.metaKey;
    if (!item) {
      stopEditing();
      if (!extend) { inGroup = undefined; cells = undefined; host.select([]); }
      startMarquee(event, extend);
      return;
    }
    event.preventDefault();
    const already = host.selection().includes(item.id);
    if (item.type === 'table' && already && !extend) { startCells(event, item); return; }
    stopEditing();
    cells = undefined;
    if (inGroup && item.group !== inGroup) inGroup = undefined;
    const ids = idsWith(item);
    if (extend) { const now = host.selection(); host.select(already ? now.filter((id) => !ids.includes(id)) : [...now, ...ids]); } else if (!already) host.select(ids);
    drawOverlay();
    const overWords = Boolean((target.closest('.ds-flow')));
    startMove(event, () => {
      if (extend) return;
      if (already && host.selection().length > 1 && !item.group) host.select(ids);
      // A click on words, or on something already chosen, is to type there.
      if (item.type === 'shape' && host.selection().length === 1 && item.ph?.type !== 'picture' && (overWords || already || item.ph)) editText(item.id, { point: { left: event.clientX, top: event.clientY } });
      else if (item.type === 'shape' && item.ph?.type === 'picture' && already) host.openItem(item);
      else if (item.type === 'table' && host.selection().length === 1) { const cell = cellAt(event); if (cell) { cells = { item: item.id, r: cell.r, c: cell.c, r2: cell.r, c2: cell.c }; host.onState(); } }
    });
  });

  const startMarquee = (event: PointerEvent, extend: boolean) => {
    const [x, y] = toUnits(event);
    const before = extend ? host.selection() : [];
    const move = (e: PointerEvent) => {
      const [x2, y2] = toUnits(e);
      marquee = { x: Math.min(x, x2), y: Math.min(y, y2), w: Math.abs(x2 - x), h: Math.abs(y2 - y) };
      const inside = host.items().filter((item) => { const b = boundsOf(full(item)); return marquee && !item.locked && b.x < marquee.x + marquee.w && b.x + b.w > marquee.x && b.y < marquee.y + marquee.h && b.y + b.h > marquee.y; });
      const ids = new Set([...before, ...inside.flatMap(idsWith)]);
      if ([...ids].join() !== host.selection().join()) host.select([...ids]);
      drawOverlay();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); marquee = undefined; drawOverlay(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const startCells = (event: PointerEvent, item: TableItem) => {
    const first = cellAt(event);
    if (!first) return;
    const wasEditing = Boolean(editing);
    stopEditing();
    let dragged = false;
    cells = { item: item.id, r: first.r, c: first.c, r2: first.r, c2: first.c };
    const move = (e: PointerEvent) => {
      const now = cellAt(e);
      if (!now || now.id !== item.id || !cells || (now.r === cells.r2 && now.c === cells.c2)) return;
      dragged = true;
      cells = { ...cells, r2: now.r, c2: now.c };
      drawOverlay();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!dragged) editText(item.id, { cell: [first.r, first.c], point: { left: event.clientX, top: event.clientY } });
      host.onState();
      void wasEditing;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    drawOverlay();
  };
  const startGuide = (event: PointerEvent, index: number | undefined, axis?: 'x' | 'y') => {
    const guides = [...(deck().guides ?? [])];
    const i = index ?? guides.push({ axis: axis === 'x' ? 'y' : 'x', at: 0 }) - 1;
    const long = guides[i].axis === 'x' ? deck().size.w : deck().size.h;
    let off = false;
    const move = (e: PointerEvent) => {
      const [x, y] = toUnits(e);
      const value = r(guides[i].axis === 'x' ? x : y);
      off = value < 0 || value > long;
      guides[i] = { ...guides[i], at: clamp(value, 0, long) };
      host.setGuides([...guides]);
      drawOverlay();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      // Dragged off the slide, it's gone.
      if (off) host.setGuides(guides.filter((_, n) => n !== i));
      drawOverlay();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const startPathEnd = (event: PointerEvent, id: string) => {
    const anim = paths?.anims.find((a) => a.id === id);
    if (!anim?.path) return;
    const points = pointsOf(anim.path);
    const [ex, ey] = points[points.length - 1];
    drag(event, {
      threshold: 1,
      move: (_e, dx, dy) => {
        // The whole path stretches with its end.
        const [nx, ny] = [ex + dx, ey + dy];
        const [long, wide] = [Math.hypot(ex, ey) || 1, Math.atan2(ny, nx) - Math.atan2(ey, ex)];
        const k = Math.hypot(nx, ny) / long;
        const loop = Math.hypot(ex, ey) < 5;
        const next = loop ? points.map(([x, y]) => [x + dx * (Math.abs(y) / 200), y]) : points.map(([x, y]) => [(x * Math.cos(wide) - y * Math.sin(wide)) * k, (x * Math.sin(wide) + y * Math.cos(wide)) * k]);
        paths?.change(id, next.map(([x, y]) => `${r(x)},${r(y)}`).join(' '));
      },
    });
  };

  // Next to the words, but in their box, a press moves the caret there: by
  // itself it would take the focus out of them.
  root.addEventListener('mousedown', (event) => {
    if (!editing || event.button) return;
    const { view } = editing.editor;
    if (view.dom.contains(event.target as Node)) return;
    event.preventDefault();
    if (!editing.holder.contains(event.target as Node)) return;
    const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (found) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(found.pos)))); else caretAtEnd(editing.editor);
    view.focus();
  });
  root.addEventListener('dblclick', (event) => {
    if (tool.kind === 'polygon') { polygon?.pop(); finishPolygon(false); return; }
    if (!host.editable() || tool.kind !== 'select') return;
    const item = itemFor(event);
    if (!item) return;
    if (item.group && inGroup !== item.group) { inGroup = item.group; host.select([item.id]); drawOverlay(); }
    if (editing) return;
    if (item.type === 'image') setCrop(item.id);
    else if (item.type === 'shape' && item.ph?.type !== 'picture') editText(item.id, { point: { left: event.clientX, top: event.clientY } });
    else host.openItem(item);
  });
  root.addEventListener('pointermove', (event) => {
    if (tool.kind === 'polygon' && polygon) { polygonAt = toUnits(event); drawOverlay(); } else if (tool.kind === 'insert' && tool.line && !event.buttons) { const was = hoverAnchors; anchorNear(toUnits(event), ''); if (was !== hoverAnchors) drawOverlay(); }
  });
  root.addEventListener('contextmenu', (event) => {
    if (!host.editable() || (editing && editing.holder.contains(event.target as Node))) return;
    event.preventDefault();
    if (tool.kind !== 'select') { setTool({ kind: 'select' }); return; }
    const item = itemFor(event);
    stopEditing();
    if (item && !host.selection().includes(item.id)) host.select(idsWith(item));
    if (!item) host.select([]);
    if (item?.type === 'table') { const cell = cellAt(event); if (cell && !(cells && cells.item === item.id && cell.r >= Math.min(cells.r, cells.r2) && cell.r <= Math.max(cells.r, cells.r2) && cell.c >= Math.min(cells.c, cells.c2) && cell.c <= Math.max(cells.c, cells.c2))) cells = { item: item.id, r: cell.r, c: cell.c, r2: cell.r, c2: cell.c }; }
    drawOverlay();
    host.contextMenu(event, item);
  });
  root.addEventListener('dragover', (event) => { if (host.editable()) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; } });
  root.addEventListener('drop', (event) => { if (!host.editable()) return; event.preventDefault(); host.drop(event, toUnits(event)); });
  root.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const [x, y] = toUnits(event);
    setZoom(clamp(scale * Math.exp(-event.deltaY * 0.0025), 0.05, 4));
    // What's under the pointer stays there.
    const box = overlay.getBoundingClientRect();
    root.scrollLeft += box.left + x * scale - event.clientX;
    root.scrollTop += box.top + y * scale - event.clientY;
  }, { passive: false });

  const setTool = (next: Tool) => {
    if (next.kind !== 'select') { stopEditing(); if (crop) crop = undefined; host.select([]); }
    tool = next;
    polygon = undefined;
    polygonAt = undefined;
    root.dataset.tool = next.kind;
    host.onTool(next);
    drawOverlay();
  };
  const setZoom = (next: number | 'fit') => { zoom = next; measure(); drawOverlay(); host.onState(); };
  const resize = new ResizeObserver(() => { measure(); drawOverlay(); });
  resize.observe(root);

  return {
    root, people, draw, receive, redraw, drawOverlay, spotIn, setTool, setZoom, editText, stopEditing, toUnits, setCrop, freed, full,
    tool: () => tool, scale: () => scale, zoom: () => zoom, busy: () => dragging,
    editing: () => editing, cells: () => (cells && at(cells.item)?.type === 'table' ? cells : undefined), setCells: (next: CellRange | undefined) => { cells = next; drawOverlay(); },
    cropping: () => crop, leaveGroup: () => { inGroup = undefined; }, inGroup: () => inGroup,
    show: (what: { guides?: boolean; rulers?: boolean; grid?: boolean }) => { showGuides = what.guides ?? showGuides; showRulers = what.rulers ?? showRulers; showGrid = what.grid ?? showGrid; drawOverlay(); },
    shown: () => ({ guides: showGuides, rulers: showRulers, grid: showGrid }),
    setPaths: (next: typeof paths, active: string[] = []) => { paths = next; spot = active; drawOverlay(); },
    escape: () => {
      if (tool.kind === 'polygon' && polygon && polygon.length > 1) { finishPolygon(false); return true; }
      if (tool.kind !== 'select') { setTool({ kind: 'select' }); return true; }
      if (crop) { setCrop(undefined); return true; }
      if (inGroup) { const group = inGroup; inGroup = undefined; host.select(host.items().filter((item) => item.group === group).map((item) => item.id)); drawOverlay(); return true; }
      if (host.selection().length) { cells = undefined; host.select([]); drawOverlay(); return true; }
      return false;
    },
    enter: () => { if (tool.kind === 'polygon' && polygon) { finishPolygon(false); return true; } if (crop) { setCrop(undefined); return true; } return false; },
    slideElement: () => slideEl,
    itemElement: (id: string) => drawn.items.get(id)?.element,
    reconnect: (slide: Slide) => reconnected(deck(), slide),
    destroy: () => resize.disconnect(),
  };
}
