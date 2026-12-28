import {
  type Box, channels, colorIn, type Deck, type Fill, type Item, layoutOf, type LineItem, lineBetween, lineEnds, resolved, type ShapeItem, type Slide, textOf, type Theme, toHex, type Transition,
} from './model.ts';
import { type RenderContext, renderItem } from './render.ts';

// Going from one slide to the next. Each transition is a function of how far
// along it is, from 0 to 1, that sets styles on the two slides.

type Frame = (t: number) => void;
type Pair = { from: HTMLElement; to: HTMLElement; stage: HTMLElement; w: number; h: number; dir: NonNullable<Transition['dir']> };

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const out = (t: number) => 1 - (1 - t) ** 3;
const WAY = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] } as const;
const shift = (element: HTMLElement, x: number, y: number) => { element.style.translate = `${x}% ${y}%`; };
// A clip made of boxes, in the slide's own units.
const boxes = (list: number[][]) => `path('${list.map(([x, y, w, h]) => `M${x.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}z`).join('') || 'M0 0'}')`;
// The same order each time, so a transition looks alike everywhere.
const shuffled = (n: number) => {
  const list = Array.from({ length: n }, (_, i) => i);
  let seed = 7;
  for (let i = n - 1; i > 0; i -= 1) { seed = (seed * 16807) % 2147483647; const j = seed % (i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
};

const MOVES: Record<string, (pair: Pair) => Frame> = {
  fade: ({ to }) => (t) => { to.style.opacity = String(t); },
  dissolve: ({ to, w, h }) => {
    const [cols, rows] = [32, 18];
    const order = shuffled(cols * rows);
    const [cw, ch] = [w / cols, h / rows];
    return (t) => { to.style.clipPath = boxes(order.slice(0, Math.round(t * order.length)).map((i) => [(i % cols) * cw - 0.5, Math.floor(i / cols) * ch - 0.5, cw + 1, ch + 1])); };
  },
  // `dir` is the way things move.
  push: ({ from, to, dir }) => { const [x, y] = WAY[dir]; return (t) => { const e = ease(t); shift(from, x * 100 * e, y * 100 * e); shift(to, x * 100 * (e - 1), y * 100 * (e - 1)); }; },
  cover: ({ to, dir }) => { const [x, y] = WAY[dir]; to.style.boxShadow = '0 0 60px rgba(0,0,0,.45)'; return (t) => { const e = out(t); shift(to, x * 100 * (e - 1), y * 100 * (e - 1)); }; },
  uncover: ({ from, to, dir }) => { const [x, y] = WAY[dir]; from.style.zIndex = '2'; to.style.zIndex = '1'; from.style.boxShadow = '0 0 60px rgba(0,0,0,.45)'; return (t) => { const e = ease(t); shift(from, x * 100 * e, y * 100 * e); }; },
  wipe: ({ to, dir }) => (t) => {
    const left = (1 - ease(t)) * 100;
    to.style.clipPath = { right: `inset(0 ${left}% 0 0)`, left: `inset(0 0 0 ${left}%)`, down: `inset(0 0 ${left}% 0)`, up: `inset(${left}% 0 0 0)` }[dir];
  },
  split: ({ to, dir }) => (t) => { const left = ((1 - ease(t)) * 100) / 2; to.style.clipPath = dir === 'up' || dir === 'down' ? `inset(${left}% 0)` : `inset(0 ${left}%)`; },
  zoom: ({ from, to }) => (t) => { const e = ease(t); from.style.scale = String(1 + e * 1.6); from.style.opacity = String(1 - e); to.style.scale = String(0.6 + e * 0.4); to.style.opacity = String(Math.min(1, e * 1.4)); },
  flip: ({ from, to, stage, w, dir }) => {
    stage.style.perspective = `${w * 1.6}px`;
    const [axis, way] = dir === 'up' || dir === 'down' ? ['x', dir === 'up' ? 1 : -1] : ['y', dir === 'left' ? -1 : 1];
    return (t) => { const a = ease(t) * 180; from.style.rotate = `${axis} ${way * Math.min(90, a)}deg`; to.style.rotate = `${axis} ${way * Math.min(0, a - 180 < -90 ? -90 : a - 180)}deg`; from.style.visibility = a < 90 ? 'visible' : 'hidden'; to.style.visibility = a < 90 ? 'hidden' : 'visible'; };
  },
  cube: ({ from, to, stage, w, h, dir }) => {
    const side = dir === 'left' || dir === 'right';
    const half = (side ? w : h) / 2;
    const way = dir === 'left' || dir === 'up' ? -1 : 1;
    stage.style.perspective = `${w * 1.4}px`;
    const turn = (element: HTMLElement, a: number) => { element.style.transform = `translateZ(${-half}px) rotate${side ? 'Y' : 'X'}(${side ? a : -a}deg) translateZ(${half}px)`; element.style.backfaceVisibility = 'hidden'; };
    return (t) => { const a = ease(t) * 90 * way; turn(from, a); turn(to, a - 90 * way); };
  },
  gallery: ({ from, to, dir }) => {
    const [x, y] = WAY[dir];
    return (t) => {
      const back = 1 - 0.22 * Math.sin(Math.PI * t);
      const e = ease(t);
      for (const [element, at] of [[from, e], [to, e - 1]] as const) { element.style.scale = String(back); shift(element, x * 108 * at, y * 108 * at); }
    };
  },
  iris: ({ to, w, h }) => { const far = Math.hypot(w, h) / 2; return (t) => { to.style.clipPath = `circle(${ease(t) * far}px at 50% 50%)`; }; },
  blinds: ({ to, w, h, dir }) => {
    const count = 10;
    return (t) => {
      const e = ease(t);
      to.style.clipPath = boxes(Array.from({ length: count }, (_, i) => (dir === 'up' || dir === 'down' ? [0, (i * h) / count - 0.5, w, (h / count) * e + 1] : [(i * w) / count - 0.5, 0, (w / count) * e + 1, h])));
    };
  },
  clock: ({ to, w, h }) => {
    const far = Math.hypot(w, h);
    return (t) => {
      const points = [`${w / 2}px ${h / 2}px`];
      const steps = Math.max(2, Math.ceil(t * 36));
      for (let i = 0; i <= steps; i += 1) { const a = (i / steps) * t * 2 * Math.PI - Math.PI / 2; points.push(`${(w / 2 + Math.cos(a) * far).toFixed(1)}px ${(h / 2 + Math.sin(a) * far).toFixed(1)}px`); }
      to.style.clipPath = t >= 1 ? 'none' : `polygon(${points.join(',')})`;
    };
  },
};

// --- Morph ---
// Which things on two slides are the same one. A shared name says so for sure;
// otherwise what they hold and what they are does.
const contents = (item: Item) => (item.type === 'shape' ? textOf(item.text).trim() : item.type === 'image' ? item.blob.ref.$link : item.type === 'media' ? item.video ?? item.blob?.ref.$link ?? '' : item.type === 'draw' ? item.pts : item.type === 'chart' ? item.title ?? '' : '');
export function matched(before: Item[], after: Item[]): Array<[Item, Item]> {
  const free = new Set(before);
  const pairs = new Map<Item, Item>();
  const rules: Array<(a: Item, b: Item) => boolean> = [
    (a, b) => a.id === b.id && a.type === b.type,
    (a, b) => Boolean(a.name) && a.name === b.name && a.type === b.type,
    (a, b) => a.type === b.type && Boolean(contents(a)) && contents(a) === contents(b),
    (a, b) => a.type === 'shape' && b.type === 'shape' && a.geom === b.geom && !a.ph && !b.ph && !contents(a) && !contents(b) && JSON.stringify(a.fill) === JSON.stringify(b.fill),
    (a, b) => a.type === b.type && !['shape', 'image', 'draw'].includes(a.type),
    (a, b) => a.type === 'shape' && b.type === 'shape' && a.geom === b.geom && !a.ph && !b.ph && !contents(a) && !contents(b),
  ];
  for (const rule of rules) for (const b of after) {
    if (pairs.has(b)) continue;
    const a = [...free].find((one) => rule(one, b));
    if (a) { pairs.set(b, a); free.delete(a); }
  }
  return after.flatMap((b) => { const a = pairs.get(b); return a ? [[a, b] as [Item, Item]] : []; });
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixColor = (theme: Theme, from: Theme, a: string, b: string, t: number) => { const [x, y] = [channels(colorIn(from, a)), channels(colorIn(theme, b))]; return toHex(x.map((n, i) => mix(n, y[i], t))); };
function mixFill(theme: Theme, from: Theme, a: Fill | undefined, b: Fill | undefined, t: number): Fill | undefined {
  if (a?.type === 'solid' && b?.type === 'solid') return { type: 'solid', color: mixColor(theme, from, a.color, b.color, t), alpha: Math.round(mix(a.alpha ?? 100, b.alpha ?? 100, t)) };
  if (a?.type === 'gradient' && b?.type === 'gradient') return { ...b, from: mixColor(theme, from, a.from, b.from, t), to: mixColor(theme, from, a.to, b.to, t), angle: mix(a.angle, b.angle, t) };
  return t < 0.5 ? a : b;
}
const nearestTurn = (a = 0, b = 0) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return a + d; };
// Partway from one shape to the other.
function between(a: ShapeItem, b: ShapeItem, t: number, theme: Theme, from: Theme): ShapeItem {
  const next: ShapeItem = { ...b, x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t), rot: mix(a.rot ?? 0, nearestTurn(a.rot, b.rot), t) || undefined };
  delete next.ph;
  delete next.inherit;
  if (a.alpha !== undefined || b.alpha !== undefined) next.alpha = mix(a.alpha ?? 100, b.alpha ?? 100, t);
  if (a.adj !== undefined && b.adj !== undefined) next.adj = mix(a.adj, b.adj, t);
  const fill = mixFill(theme, from, a.fill, b.fill, t);
  if (fill) next.fill = fill; else delete next.fill;
  if (a.line && b.line) next.line = { ...b.line, color: mixColor(theme, from, a.line.color, b.line.color, t), w: mix(a.line.w, b.line.w, t) };
  if (a.text && b.text) {
    const [sa, sb] = [a.text.style ?? {}, b.text.style ?? {}];
    next.text = {
      ...b.text, fit: undefined,
      inset: mix(a.text.inset ?? 12, b.text.inset ?? 12, t),
      style: { ...sb, size: mix(sa.size ?? 36, sb.size ?? 36, t), color: mixColor(theme, from, sa.color ?? 'text', sb.color ?? 'text', t) },
      paras: b.text.paras.map((p, i) => ({ ...p, runs: p.runs.map((run, j) => { const old = a.text!.paras[i]?.runs[j]; return { ...run, ...(run.size && old?.size ? { size: mix(old.size, run.size, t) } : {}), ...(run.color && old?.color ? { color: mixColor(theme, from, old.color, run.color, t) } : {}) }; }) })),
    };
  }
  return next;
}

function morph(ctx: RenderContext, slides: { from: Slide; to: Slide }, pair: Pair): Frame {
  const { deck } = ctx;
  const look = (slide: Slide, item: Item) => ({ ...resolved(deck, layoutOf(deck, slide), item) });
  const { from, to } = pair;
  const own = to.querySelector<HTMLElement>('.ds-layer--own')!;
  const oldOwn = from.querySelector<HTMLElement>('.ds-layer--own')!;
  const find = (layer: HTMLElement, id: string) => layer.querySelector<HTMLElement>(`:scope > [data-id="${CSS.escape(id)}"]`);
  const frames: Frame[] = [];
  const taken = new Set<string>();
  const kept = new Set<string>();
  // The new slide is on top without its ground, which comes in by itself.
  const backs = [...to.querySelectorAll<HTMLElement>('.ds-back, .ds-layer--back')];
  const grounds = [...from.querySelectorAll<HTMLElement>('.ds-back, .ds-layer--back')];
  to.style.background = 'none';
  const same = backs.length === grounds.length && backs.every((b, i) => b.innerHTML.replace(/ds-p\d+/g, '') === grounds[i].innerHTML.replace(/ds-p\d+/g, ''));
  frames.push((t) => { for (const back of backs) back.style.opacity = same && t < 1 ? '0' : String(t); });

  for (const [a, b] of matched(slides.from.items, slides.to.items)) {
    const [before, after] = [find(oldOwn, a.id), find(own, b.id)];
    if (!before || !after) continue;
    // Not there yet, or already gone: animations on its slide say so.
    const seen = getComputedStyle(before);
    if (after.style.visibility === 'hidden' || seen.visibility === 'hidden' || seen.opacity === '0') continue;
    taken.add(a.id);
    kept.add(b.id);
    before.style.visibility = 'hidden';
    const [x, y] = [look(slides.from, a), look(slides.to, b)];
    // From where a motion path left it.
    const moved = seen.transform && seen.transform !== 'none' ? new DOMMatrix(seen.transform) : undefined;
    if (moved && (moved.e || moved.f)) { x.x += moved.e; x.y += moved.f; }
    if (x.type === 'shape' && y.type === 'shape' && (textOf(x.text) === textOf(y.text)) && x.geom === y.geom) {
      const fit = (element: HTMLElement) => Number(element.querySelector<HTMLElement>('.ds-flow')?.style.getPropertyValue('--fit')) || 1;
      const [f1, f2] = [fit(before), fit(after)];
      const holder = document.createElement('div');
      holder.style.cssText = 'position:absolute;inset:0;pointer-events:none';
      after.before(holder);
      frames.push((t) => {
        after.style.visibility = t < 1 ? 'hidden' : '';
        if (t >= 1) { holder.remove(); return; }
        const element = renderItem({ ...ctx, mode: 'still' }, between(x, y, t, deck.theme, deck.theme));
        element.querySelector<HTMLElement>('.ds-flow')?.style.setProperty('--fit', String(mix(f1, f2, t)));
        holder.replaceChildren(element);
      });
      continue;
    }
    if (x.type === 'line' && y.type === 'line') {
      const [[a1, a2], [b1, b2]] = [lineEnds(x), lineEnds(y)];
      const holder = document.createElement('div');
      holder.style.cssText = 'position:absolute;inset:0;pointer-events:none';
      after.before(holder);
      frames.push((t) => {
        after.style.visibility = t < 1 ? 'hidden' : '';
        if (t >= 1) { holder.remove(); return; }
        const line: LineItem = { ...y, ...lineBetween([mix(a1[0], b1[0], t), mix(a1[1], b1[1], t)], [mix(a2[0], b2[0], t), mix(a2[1], b2[1], t)]), line: { ...y.line, color: mixColor(deck.theme, deck.theme, x.line.color, y.line.color, t), w: mix(x.line.w, y.line.w, t) } };
        holder.replaceChildren(renderItem({ ...ctx, mode: 'still' }, line));
      });
      continue;
    }
    // Anything else is carried from one place to the other, one look fading into the next.
    const [p, q]: Box[] = [x, y];
    const alike = after.innerHTML.replace(/ds-p\d+/g, '') === before.innerHTML.replace(/ds-p\d+/g, '') || x.type === 'image';
    if (!alike) before.style.visibility = '';
    const carry = (element: HTMLElement, mine: Box, t: number, turn: number, base: number) => {
      const [w, h] = [mix(p.w, q.w, t), mix(p.h, q.h, t)];
      element.style.translate = `${mix(p.x + p.w / 2, q.x + q.w / 2, t) - mine.x - mine.w / 2}px ${mix(p.y + p.h / 2, q.y + q.h / 2, t) - mine.y - mine.h / 2}px`;
      element.style.rotate = `${turn - base}deg`;
      element.style.scale = `${w / (mine.w || 1)} ${h / (mine.h || 1)}`;
    };
    const goal = nearestTurn(x.rot, y.rot);
    const full = [before.style.opacity || '1', after.style.opacity || '1'].map(Number);
    frames.push((t) => {
      const turn = mix(x.rot ?? 0, goal, t);
      carry(after, q, t, turn, y.rot ?? 0);
      if (alike) { after.style.opacity = String(mix(full[0], full[1], t)); return; }
      carry(before, p, t, turn, x.rot ?? 0);
      after.style.opacity = String(full[1] * t);
      before.style.opacity = String(full[0] * (1 - t));
    });
  }
  for (const item of slides.from.items) if (!taken.has(item.id)) { const element = find(oldOwn, item.id); if (element) { const full = Number(element.style.opacity || 1); frames.push((t) => { element.style.opacity = String(full * Math.max(0, 1 - t * 2)); }); } }
  for (const item of slides.to.items) if (!kept.has(item.id)) { const element = find(own, item.id); if (element) { const full = Number(element.style.opacity || 1); frames.push((t) => { element.style.opacity = String(full * Math.max(0, t * 2 - 1)); }); } }
  return (t) => { const e = ease(t); for (const frame of frames) frame(t >= 1 ? 1 : e); };
}

// Runs a transition between two slides that are already in the stage, the new
// one on top. `finish` ends it now. `done` once the new slide is as it should be.
export function runTransition({ stage, from, to, ctx, slides, transition, calm, done }: {
  stage: HTMLElement; from: HTMLElement; to: HTMLElement; ctx: RenderContext; slides: { from: Slide; to: Slide }; transition: Transition | undefined; calm: boolean; done: () => void;
}): { finish: () => void } {
  const type = !transition || transition.type === 'none' || !transition.ms ? undefined : calm && transition.type !== 'dissolve' ? 'fade' : transition.type;
  const { size }: Deck = ctx.deck;
  const pair: Pair = { stage, from, to, ...size, dir: transition?.dir ?? 'left' };
  const clean = () => {
    for (const name of ['opacity', 'clip-path', 'translate', 'scale', 'rotate', 'transform', 'box-shadow', 'visibility', 'z-index', 'backface-visibility']) to.style.removeProperty(name);
    to.style.background = ctx.deck.theme.colors.bg;
    stage.style.perspective = '';
  };
  let over = false;
  let timer = 0;
  const frame = !type ? undefined : type === 'morph' ? morph(ctx, slides, pair) : MOVES[type]?.(pair);
  const finish = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(timer);
    frame?.(1);
    clean();
    done();
  };
  if (!frame) { finish(); return { finish }; }
  const ms = transition!.ms;
  let start: number | undefined;
  frame(0);
  const tick = (now: number) => {
    if (over) return;
    start ??= now;
    const t = (now - start) / ms;
    if (t >= 1) { finish(); return; }
    frame(t);
    timer = requestAnimationFrame(tick);
  };
  timer = requestAnimationFrame(tick);
  return { finish };
}
