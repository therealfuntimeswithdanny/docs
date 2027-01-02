import { inkItem, newInkLayer, type Point, startInk, touches, type Ink } from './drawing.ts';
import { strokePath } from './geom.ts';
import { colorIn, type Deck, type DrawItem, pointsOf, slideTitle } from './model.ts';
import type { Showing } from './live.ts';
import { createPlayer, type Place } from './player.ts';
import { type FileUrl, fitText, renderSlide, scaleTo } from './render.ts';
import { onPage } from '../pageLife.ts';

// Presenting: the player with its controls, keys, laser pointer and pens. It
// carries its own styles and icons, as a downloaded web page has nothing else.

const icon = (d: string) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  back: icon('<path d="M15 5l-7 7 7 7"/>'), next: icon('<path d="M9 5l7 7-7 7"/>'),
  laser: icon('<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>'),
  pen: icon('<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>'), marker: icon('<path d="M9 15l-3-3 9-9 4 4-9 9z"/><path d="M6 12l-2 5 2 2 4-3M4 22h16"/>'),
  eraser: icon('<path d="M8 20l-5-5 10-11 7 7-8 9z"/><path d="M8 20h13M8 9l7 7"/>'), grid: icon('<path d="M4 5h6v5H4zM14 5h6v5h-6zM4 14h6v5H4zM14 14h6v5h-6z"/>'),
  presenter: icon('<path d="M3 4h18v11H3zM12 15v4M8 20h8"/><path d="M7 8h6M7 11h4"/>'), full: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), close: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
};
export const SHOW_CSS = `
.deck-show{position:absolute;inset:0;background:#000;overflow:hidden;font:14px/1.4 system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none;touch-action:manipulation;outline:none}
.deck-show--full{position:fixed;z-index:10000}
.deck-show__mount{position:absolute;inset:0}
.deck-show.is-idle{cursor:none}
.deck-show[data-tool="laser"] .deck-show__mount{cursor:none}
.deck-show[data-tool="pen"] .deck-show__mount,.deck-show[data-tool="marker"] .deck-show__mount,.deck-show[data-tool="eraser"] .deck-show__mount{cursor:crosshair;touch-action:none}
.deck-show__bar{position:absolute;left:16px;bottom:16px;z-index:20;display:flex;align-items:center;gap:2px;padding:4px;border-radius:12px;background:rgba(24,26,31,.88);box-shadow:0 2px 14px rgba(0,0,0,.35);transition:opacity .2s;max-width:calc(100% - 32px)}
.deck-show--bar-below .deck-show__mount{bottom:52px}
.deck-show--bar-below .deck-show__bar{left:50%;transform:translateX(-50%);bottom:5px;box-shadow:none}
.deck-show.is-idle:not(.deck-show--bar-below) .deck-show__bar:not(:focus-within){opacity:0}
.deck-show__bar button{display:grid;place-items:center;min-width:40px;height:36px;padding:0 8px;border:0;border-radius:8px;background:none;color:#fff;font:inherit;cursor:pointer}
.deck-show__who{padding:0 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:40vw}
.deck-show__bar .deck-show__stop{background:#fff;color:#16181d;font-weight:600;padding:0 14px;white-space:nowrap}
.deck-show__bar .deck-show__stop:hover{background:#dfe3ea}
.deck-show.is-following .deck-show__bar [data-do]:not(.deck-show__stop,[data-do="full"]){display:none}
.deck-show__bar button:hover{background:rgba(255,255,255,.14)}
.deck-show__bar button[aria-pressed="true"]{background:#fff;color:#16181d}
.deck-show__bar button:focus-visible,.deck-show__grid button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.deck-show__bar button:disabled{opacity:.35;cursor:default;background:none}
.deck-show__count{min-width:64px;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.deck-show__colors{display:flex;gap:2px;padding:0 4px}
.deck-show__colors[hidden]{display:none}
.deck-show__colors button{min-width:28px;padding:0}
.deck-show__colors button::before{content:"";width:18px;height:18px;border-radius:50%;background:var(--ink-color);border:2px solid rgba(255,255,255,.7);box-sizing:border-box}
.deck-show__blank{position:absolute;inset:0;z-index:10}
.deck-show__blank[hidden],.deck-show__grid[hidden],.deck-show__end[hidden]{display:none}
.deck-show__laser{position:absolute;inset:0;z-index:9;pointer-events:none}
.deck-show__end{position:absolute;inset:0;z-index:11;display:grid;place-items:center;background:#000;color:#cfd3da;font-size:18px}
.deck-show__grid{position:absolute;inset:0;z-index:15;overflow:auto;padding:28px 28px 90px;background:rgba(12,13,16,.96);display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:20px;align-content:start}
.deck-show__grid button{padding:0;border:0;background:none;color:#cfd3da;font:inherit;text-align:left;cursor:pointer;border-radius:4px}
.deck-show__grid button[aria-current="true"] .ds-frame{outline:3px solid #7fb2ff;outline-offset:3px}
.deck-show__grid span{display:block;margin-top:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.deck-show__grid .is-hidden{opacity:.5}
@media (max-width:640px){.deck-show__bar [data-do="laser"],.deck-show__bar [data-do="pen"],.deck-show__bar [data-do="marker"],.deck-show__bar [data-do="eraser"]{display:none}}
@media (prefers-reduced-motion:reduce){.deck-show__bar{transition:none}}
`;
let styled = false;
export function showStyles() {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = SHOW_CSS;
  document.head.append(style);
}

const COLORS = ['#e5383b', '#ffb703', '#2dc653', '#3a86ff', '#ffffff', '#16181d'];
export type ShowTool = 'none' | 'laser' | 'pen' | 'marker' | 'eraser';
export type Show = ReturnType<typeof createShow>;

export function createShow({ mount, deck, url, at = 0, embedded = false, following, presenter, onClose, onPlace }: {
  mount: HTMLElement; deck: Deck; url: FileUrl; at?: number;
  // Part of a page, rather than over all of it.
  embedded?: boolean;
  // Someone else's, on their own screen: `follow` says where they are, and this
  // page only looks on.
  following?: string;
  // Opens the presenter's own window, where there is one.
  presenter?: (show: Show) => void;
  onClose?: (ink: Map<string, DrawItem[]>) => void; onPlace?: (place: Place) => void;
}) {
  showStyles();
  const root = document.createElement('div');
  root.className = `deck-show ${embedded ? 'deck-show--bar-below' : 'deck-show--full'}`;
  root.tabIndex = -1;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Slide show');
  const control = (name: keyof typeof ICONS, label: string, key = '') => `<button type="button" data-do="${name}" title="${label}${key ? ` (${key})` : ''}" aria-label="${label}">${ICONS[name]}</button>`;
  root.innerHTML = `<div class="deck-show__mount"></div><canvas class="deck-show__laser"></canvas><div class="deck-show__blank" hidden></div><div class="deck-show__end" hidden>End of the presentation. Click to leave.</div><div class="deck-show__grid" hidden></div>
    <div class="deck-show__bar" role="toolbar" aria-label="Slide show">${following !== undefined ? '<span class="deck-show__who"></span><button type="button" data-do="close" class="deck-show__stop">Stop following</button>' : ''}${control('back', 'Back', '←')}<span class="deck-show__count" aria-live="polite"></span>${control('next', 'Next', '→')}${control('grid', 'All slides', 'G')}${control('laser', 'Laser pointer', 'L')}${control('pen', 'Pen', 'D')}${control('marker', 'Highlighter', 'H')}<span class="deck-show__colors" role="group" aria-label="Pen color" hidden></span>${control('eraser', 'Eraser', 'E')}${presenter ? control('presenter', 'Presenter view', 'S') : ''}${control('full', 'Full screen', 'F')}${embedded ? '' : control('close', 'Leave', 'Esc')}</div>`;
  if (following !== undefined) {
    root.classList.add('is-following');
    root.querySelector('.deck-show__who')!.textContent = `Following ${following}`;
  }
  mount.append(root);
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const button = (name: string) => root.querySelector<HTMLButtonElement>(`[data-do="${name}"]`);
  const [holder, blank, grid, end, count, laser, colors] = [$('.deck-show__mount'), $('.deck-show__blank'), $('.deck-show__grid'), $('.deck-show__end'), $('.deck-show__count'), $<HTMLCanvasElement>('.deck-show__laser'), $('.deck-show__colors')];

  const listeners = new Set<() => void>();
  // The laser moves far more often than anything else does.
  const beamListeners = new Set<() => void>();
  const tell = () => { for (const listener of listeners) listener(); };
  const ink = new Map<string, DrawItem[]>();
  let tool: ShowTool = 'none';
  let color = COLORS[0];
  let blanked: '' | 'black' | 'white' = '';
  let ended = false;
  let closed = false;
  let drawing = false;

  const player = createPlayer({
    mount: holder, deck, url, hold: (): boolean => following !== undefined || blanked !== '' || drawing || !grid.hidden,
    onChange: (place) => { ended = false; end.hidden = true; drawInk(); label(); onPlace?.(place); tell(); },
    onEnd: () => { if (embedded) return; ended = true; end.hidden = false; tell(); },
  });
  const layer = newInkLayer(deck.size.w, deck.size.h);
  player.over.append(layer);

  const label = () => {
    const { length } = player.deck.slides;
    count.textContent = `${player.slide + 1} / ${length}`;
    button('back')!.disabled = player.slide === player.first() && player.step === 0;
    button('next')!.disabled = embedded && !player.coming();
  };

  // --- Ink ---
  const strokes = () => ink.get(player.deck.slides[player.slide]?.id ?? '') ?? [];
  const drawInk = () => {
    layer.innerHTML = strokes().map((item) => `<path transform="translate(${item.x} ${item.y})" d="${strokePath(pointsOf(item.pts), item.w / item.vw, item.h / item.vh)}" fill="none" stroke="${colorIn(player.deck.theme, item.line.color)}" stroke-width="${item.line.w}" stroke-linecap="round" stroke-linejoin="round"${item.marker ? ' stroke-opacity="0.42"' : ''}/>`).join('');
  };
  const setInk = (next: DrawItem[]) => { ink.set(player.deck.slides[player.slide].id, next); drawInk(); tell(); };
  const toUnits = (event: { clientX: number; clientY: number }): Point => { const box = player.stage.getBoundingClientRect(); return [(event.clientX - box.left) / player.scale, (event.clientY - box.top) / player.scale]; };
  const setTool = (next: ShowTool) => {
    tool = next === tool ? 'none' : next;
    root.dataset.tool = tool;
    for (const name of ['laser', 'pen', 'marker', 'eraser']) button(name)?.setAttribute('aria-pressed', String(tool === name));
    colors.hidden = tool !== 'pen' && tool !== 'marker';
    if (tool !== 'laser') { trail.length = 0; beam = undefined; }
    tell();
  };
  colors.append(...COLORS.map((value) => {
    const one = document.createElement('button');
    one.type = 'button';
    one.style.setProperty('--ink-color', value);
    one.setAttribute('aria-label', { '#e5383b': 'Red', '#ffb703': 'Yellow', '#2dc653': 'Green', '#3a86ff': 'Blue', '#ffffff': 'White', '#16181d': 'Black' }[value]!);
    one.setAttribute('aria-pressed', String(value === color));
    one.addEventListener('click', () => { color = value; for (const other of colors.children) other.setAttribute('aria-pressed', String(other === one)); });
    return one;
  }));

  // --- Laser: a dot with a tail that fades ---
  const trail: Array<{ x: number; y: number; at: number }> = [];
  let glowing = 0;
  const glow = () => {
    const pen = laser.getContext('2d')!;
    const ratio = window.devicePixelRatio || 1;
    const [w, h] = [root.clientWidth, root.clientHeight];
    if (laser.width !== Math.round(w * ratio) || laser.height !== Math.round(h * ratio)) { laser.width = Math.round(w * ratio); laser.height = Math.round(h * ratio); laser.style.width = `${w}px`; laser.style.height = `${h}px`; }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, w, h);
    const now = performance.now();
    while (trail.length > 1 && now - trail[0].at > 450) trail.shift();
    const tip = trail[trail.length - 1];
    if (!tip) { glowing = 0; return; }
    pen.lineCap = 'round';
    for (let i = 1; i < trail.length; i += 1) {
      const left = 1 - (now - trail[i].at) / 450;
      pen.strokeStyle = `rgba(255,40,40,${Math.max(0, left) * 0.7})`;
      pen.lineWidth = 2 + left * 6;
      pen.beginPath();
      pen.moveTo(trail[i - 1].x, trail[i - 1].y);
      pen.lineTo(trail[i].x, trail[i].y);
      pen.stroke();
    }
    pen.shadowColor = 'rgba(255,0,0,.9)';
    pen.shadowBlur = 14;
    pen.fillStyle = '#ff2b2b';
    pen.beginPath();
    pen.arc(tip.x, tip.y, 6, 0, 7);
    pen.fill();
    pen.shadowBlur = 0;
    glowing = requestAnimationFrame(glow);
  };
  // A place on the slide, in its units; undefined puts the pointer away.
  let beam: Point | undefined;
  const point = (at_?: Point) => {
    beam = at_;
    for (const listener of beamListeners) listener();
    if (!at_) { trail.length = 0; } else {
      const [stage, own] = [player.stage.getBoundingClientRect(), root.getBoundingClientRect()];
      trail.push({ x: stage.left - own.left + at_[0] * player.scale, y: stage.top - own.top + at_[1] * player.scale, at: performance.now() });
    }
    if (!glowing) glowing = requestAnimationFrame(glow);
  };

  // --- Blank, overview, leaving ---
  const setBlank = (next: '' | 'black' | 'white') => { blanked = blanked === next ? '' : next; blank.hidden = !blanked; blank.style.background = blanked; tell(); };
  const overview = (open: boolean) => {
    grid.hidden = !open;
    button('grid')!.setAttribute('aria-pressed', String(open));
    if (!open) { grid.replaceChildren(); root.focus({ preventScroll: true }); return; }
    const wide = 240;
    grid.replaceChildren(...player.deck.slides.map((slide, i) => {
      const one = document.createElement('button');
      one.type = 'button';
      one.setAttribute('aria-current', String(i === player.slide));
      if (slide.hidden) one.className = 'is-hidden';
      const frame = scaleTo(renderSlide({ deck: player.deck, url, mode: 'thumb', number: i + 1 }, slide), wide, player.deck.size);
      frame.style.width = '100%';
      frame.style.height = 'auto';
      frame.style.aspectRatio = `${player.deck.size.w} / ${player.deck.size.h}`;
      const name = document.createElement('span');
      name.textContent = `${i + 1}. ${slideTitle(slide) || 'Slide'}${slide.hidden ? ' (skipped)' : ''}`;
      one.append(frame, name);
      one.addEventListener('click', (event) => { event.stopPropagation(); overview(false); player.show(i); });
      return one;
    }));
    const fit = () => { for (const frame of grid.querySelectorAll<HTMLElement>('.ds-frame')) (frame.firstElementChild as HTMLElement).style.transform = `scale(${frame.clientWidth / player.deck.size.w})`; };
    fit();
    fitText(grid);
    (grid.querySelector<HTMLElement>('[aria-current="true"]') ?? grid.querySelector<HTMLElement>('button'))?.focus();
  };
  const fullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void root.requestFullscreen?.().catch(() => {}); };
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('fullscreenchange', onFull);
    cancelAnimationFrame(glowing);
    window.clearTimeout(idle);
    player.destroy();
    if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => {});
    root.remove();
    tell();
    onClose?.(ink);
  };

  const run = (name: string) => {
    if (following !== undefined && name !== 'full' && name !== 'close') return;
    if (name === 'next') { if (ended) close(); else if (blanked) setBlank(blanked); else player.next(); } else if (name === 'back') { if (ended) { ended = false; end.hidden = true; } else player.back(); } else if (name === 'grid') overview(Boolean(grid.hidden)); else if (name === 'presenter') presenter?.(show); else if (name === 'full') fullscreen(); else if (name === 'close') close(); else setTool(name as ShowTool);
    label();
  };

  // --- Keys ---
  let typed = '';
  const KEYS: Record<string, string> = { ArrowRight: 'next', ArrowDown: 'next', PageDown: 'next', ' ': 'next', n: 'next', ArrowLeft: 'back', ArrowUp: 'back', PageUp: 'back', Backspace: 'back', p: 'back', g: 'grid', l: 'laser', d: 'pen', h: 'marker', e: 'eraser', s: 'presenter', f: 'full' };
  const key = (event: KeyboardEvent): boolean => {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    if (following !== undefined) { if (event.key === 'Escape') close(); else if (event.key.toLowerCase() === 'f') fullscreen(); else return false; return true; }
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('input, textarea, select, video, audio')) return false;
    const name = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const onButton = Boolean(target?.closest?.('button'));
    if (/^\d$/.test(name)) { typed += name; return true; }
    if (name === 'Enter') { if (typed) { const n = Number(typed); typed = ''; if (player.deck.slides[n - 1]) player.show(n - 1); return true; } if (onButton) return false; run('next'); return true; }
    typed = '';
    if (name === 'Escape') {
      if (!grid.hidden) overview(false); else if (tool !== 'none') setTool(tool); else if (blanked) setBlank(blanked); else if (!embedded) close(); else return false;
      return true;
    }
    if (!grid.hidden && name.startsWith('Arrow')) {
      const all = [...grid.querySelectorAll<HTMLElement>('button')];
      all[Math.min(all.length - 1, Math.max(0, all.indexOf(document.activeElement as HTMLElement) + (name === 'ArrowRight' || name === 'ArrowDown' ? 1 : -1)))]?.focus();
      return true;
    }
    if (name === ' ' && onButton) return false;
    if (name === 'Home') { player.show(player.first()); return true; }
    if (name === 'End') { player.show(player.last()); return true; }
    if (name === 'b' || name === '.') { setBlank('black'); return true; }
    if (name === 'w' || name === ',') { setBlank('white'); return true; }
    if (name === 's' && !presenter) return false;
    if (!KEYS[name]) return false;
    run(KEYS[name]);
    return true;
  };
  const onKey = (event: KeyboardEvent) => {
    // Part of a page, it only listens once it's been clicked into.
    if (embedded && !root.contains(document.activeElement)) return;
    if (key(event)) { event.preventDefault(); event.stopPropagation(); }
  };
  onPage(window, 'keydown', onKey, true);

  // --- Pointer ---
  let idle: number | undefined;
  const stir = () => { root.classList.remove('is-idle'); window.clearTimeout(idle); idle = window.setTimeout(() => { if (grid.hidden) root.classList.add('is-idle'); }, 2500); };
  root.addEventListener('pointermove', (event) => { stir(); if (tool === 'laser' && event.pointerType !== 'touch') point(toUnits(event)); });
  root.addEventListener('pointerleave', () => { if (tool === 'laser') point(); });
  let swipe: { x: number; y: number } | undefined;
  let skip = false;
  holder.addEventListener('pointerdown', (event) => {
    if (event.button || following !== undefined) return;
    skip = false;
    if (event.pointerType === 'touch') swipe = { x: event.clientX, y: event.clientY };
    if (tool === 'laser' && event.pointerType === 'touch') point(toUnits(event));
    if (tool === 'pen' || tool === 'marker') {
      event.preventDefault();
      const pen: Ink = { color, w: tool === 'marker' ? 34 : 7, ...(tool === 'marker' ? { marker: true } : {}) };
      drawing = true;
      window.addEventListener('pointercancel', () => { drawing = false; }, { once: true });
      startInk(event, { layer, toUnits, scale: player.scale, ink: pen, color, onDone: (points) => { drawing = false; setInk([...strokes(), inkItem(points, pen)]); } });
    } else if (tool === 'eraser') {
      event.preventDefault();
      const rub = (e: PointerEvent) => { const [x, y] = toUnits(e); const left = strokes().filter((item) => !touches(item, x, y, 12 / player.scale)); if (left.length !== strokes().length) setInk(left); };
      rub(event);
      const up = () => { window.removeEventListener('pointermove', rub); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', rub);
      window.addEventListener('pointerup', up);
    }
  });
  holder.addEventListener('pointerup', (event) => {
    if (!swipe || tool !== 'none') { swipe = undefined; return; }
    const [dx, dy] = [event.clientX - swipe.x, event.clientY - swipe.y];
    swipe = undefined;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { skip = true; run(dx < 0 ? 'next' : 'back'); }
  });
  holder.addEventListener('click', (event) => {
    root.focus({ preventScroll: true });
    if (skip) { skip = false; return; }
    if (following !== undefined) return;
    if (tool === 'pen' || tool === 'marker' || tool === 'eraser') return;
    if (player.pressed(event)) return;
    // The left edge goes back on a touch screen.
    if ((event as PointerEvent).pointerType === 'touch' && event.clientX - root.getBoundingClientRect().left < root.clientWidth * 0.25) run('back'); else run('next');
  });
  blank.addEventListener('click', () => { if (following === undefined) setBlank(blanked); });
  end.addEventListener('click', close);
  $('.deck-show__bar').addEventListener('click', (event) => { const name = (event.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do; if (name) run(name); });
  // Leaving full screen with Escape leaves the show, as Escape doesn't reach the page then.
  let wasFull = false;
  const onFull = () => { const full = document.fullscreenElement === root; if (wasFull && !full && !embedded) close(); wasFull = full; };
  onPage(document, 'fullscreenchange', onFull);

  // Where the person presenting is now.
  const follow = (slide: string, showing: Showing) => {
    const to = player.deck.slides.findIndex((s) => s.id === slide);
    // One made since this page opened it.
    if (to < 0) return;
    if (to !== player.slide) player.show(to, { at: showing.step });
    else if (showing.step === player.step + 1) { if (player.busy) player.next(); player.next(); } else if (showing.step === player.step - 1) player.back();
    else if (showing.step !== player.step) player.show(to, { at: showing.step, still: true });
    if ((showing.blank ?? '') !== blanked) setBlank(showing.blank ?? blanked);
    if (showing.ink) { ink.set(slide, showing.ink); drawInk(); }
    if (showing.laser) point([showing.laser.x, showing.laser.y]); else if (beam) point();
  };

  const show = {
    follow,
    get laser() { return beam; },
    watchBeam: (listener: () => void) => { beamListeners.add(listener); },
    root, player, run, key, setTool, setBlank, point, overview, close, setInk, strokes, toUnits, drawInk,
    get tool() { return tool; }, get color() { return color; }, get blanked() { return blanked; }, get ended() { return ended; }, get closed() { return closed; },
    ink,
    listen: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
  };
  stir();
  player.show(at);
  label();
  root.focus({ preventScroll: true });
  return show;
}
