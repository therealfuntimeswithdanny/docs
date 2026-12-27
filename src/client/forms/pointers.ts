import { colorOf, faceOf } from '../live/presence.ts';
import type { Cursor } from '../live/session.ts';
import { fieldAt, fieldKey } from './fields.ts';
import type { Pointer } from './live.ts';

// Where the mouse of everyone building a form is, on the form. People have
// windows of different sizes and scroll to different places, so what's sent is
// the block it's over and how far across and down that: it points at the same
// thing for everyone. Someone typing has their field outlined as well, which is
// all there is of them on a phone.

export type PointersOptions = {
  // Holds the blocks, and the layer the pointers are drawn in.
  main: HTMLElement;
  tab: () => string;
  // Something about yours may be different.
  moved: () => void;
  label: (block: string) => string;
};
export type Pointers = {
  mine: () => Pointer | undefined;
  show: (cursor: Cursor<Pointer>) => void;
  keep: (ids: string[]) => void;
  // The page changed under them.
  place: () => void;
  dragging: (id: string | undefined) => void;
  // Where someone is, to go there.
  where: (did: string) => Pointer | undefined;
  goTo: (did: string) => boolean;
};

// Each of these is a block, by what it's called on every page.
const KINDS = [['item', 'data-item'], ['ending', 'data-ending'], ['end', 'data-page-end'], ['block', 'data-block']] as const;
const BLOCKS = KINDS.map(([, attribute]) => `[${attribute}]`).join();
const nameOf = (block: Element) => { const [kind, attribute] = KINDS.find(([, name]) => block.hasAttribute(name))!; return `${kind}:${block.getAttribute(attribute)}`; };

const HIDDEN_KEY = 'docs:hide-my-pointer';
export const pointerHidden = () => { try { return localStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; } };
export function hidePointer(hide: boolean) {
  try { if (hide) localStorage.setItem(HIDDEN_KEY, '1'); else localStorage.removeItem(HIDDEN_KEY); } catch { /* shown, then */ }
}

// Off to the side of the form is still somewhere, up to a point.
const within = (value: unknown, least: number, most: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : 0);
const round = (value: number) => Math.round(value * 1000) / 1000;
const words = (value: unknown, max = 300) => (typeof value === 'string' && value.length <= max ? value : undefined);

export function mountPointers({ main, tab, moved, label }: PointersOptions): Pointers {
  const layer = document.createElement('div');
  layer.className = 'form-pointers';
  layer.setAttribute('aria-hidden', 'true');
  main.append(layer);
  // Someone's pointer can be over any of them, but only in the tab that's open.
  const blocks = () => [...main.querySelectorAll<HTMLElement>(BLOCKS)].filter((block) => block.offsetParent !== null);

  // --- Yours ---
  let mouse: { x: number; y: number } | undefined;
  let dragged: string | undefined;
  const leave = () => { if (mouse) { mouse = undefined; moved(); } };
  document.addEventListener('pointermove', (event) => {
    // A finger is only there while it touches, and is mostly scrolling.
    if (event.pointerType === 'touch') { leave(); return; }
    const over = event.target instanceof Element ? event.target : undefined;
    // On something in front of the form, or beside it.
    if (!dragged && over?.closest('dialog, .doc-side, .doc-bar, .form-preview')) { leave(); return; }
    mouse = { x: event.clientX, y: event.clientY };
    moved();
  });
  document.documentElement.addEventListener('pointerleave', leave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  // The form moves under a mouse that doesn't.
  document.addEventListener('scroll', () => { if (mouse) moved(); }, { passive: true });
  main.addEventListener('focusin', moved);
  main.addEventListener('focusout', moved);

  const mine = (): Pointer | undefined => {
    const active = document.activeElement;
    const field = active?.matches('input:not([type="checkbox"], [type="file"]), textarea, select') ? words(fieldKey(active, main)) : undefined;
    const at = { tab: tab(), ...(field ? { field } : {}) };
    const nowhere: Pointer = { ...at, x: 0, y: 0, gone: true };
    if (!mouse || pointerHidden()) return nowhere;
    const { x, y } = mouse;
    let nearest: { name: string; box: DOMRect; off: number } | undefined;
    for (const block of blocks()) {
      const box = block.getBoundingClientRect();
      const off = Math.max(box.top - y, y - box.bottom, 0);
      if (!nearest || off < nearest.off) nearest = { name: nameOf(block), box, off };
    }
    if (!nearest || !nearest.box.width || !nearest.box.height) return nowhere;
    const { name, box } = nearest;
    return {
      ...at, block: name, x: round(within((x - box.left) / box.width, -0.6, 1.6)), y: round(within((y - box.top) / box.height, -0.5, 1.5)),
      ...(dragged ? { drag: dragged } : {}),
    };
  };

  // --- Everyone else's ---
  type Shown = { did: string; name: string; at: Pointer; arrow: HTMLElement; tag: HTMLElement; ring: HTMLElement; timer?: number; there: boolean };
  const shown = new Map<string, Shown>();
  const draw = (one: Shown) => {
    const { at, arrow, ring, tag, name } = one;
    const here = at.tab === tab();
    const origin = layer.getBoundingClientRect();
    const block = here && !at.gone && at.block ? blocks().find((candidate) => nameOf(candidate) === at.block) : undefined;
    const moving = at.drag ? label(at.drag) : '';
    tag.textContent = moving ? `${name} is moving “${moving}”` : name;
    // Coming back, it appears where it is, and doesn't fly in from where it was.
    arrow.classList.toggle('is-new', !one.there);
    one.there = Boolean(block);
    arrow.hidden = !block;
    if (block) {
      const box = block.getBoundingClientRect();
      const x = Math.min(origin.width - 12, Math.max(0, box.left - origin.left + at.x * box.width));
      arrow.style.transform = `translate(${x}px, ${box.top - origin.top + at.y * box.height}px)`;
      // Names near the edge go to the other side, so they can be read.
      arrow.classList.toggle('is-left', x > origin.width - 140);
    }
    const field = here && at.field ? fieldAt(main, at.field) : undefined;
    const seen = field && field.offsetParent !== null ? field : undefined;
    ring.hidden = !seen;
    if (seen) {
      const box = seen.getBoundingClientRect();
      Object.assign(ring.style, { left: `${box.left - origin.left - 3}px`, top: `${box.top - origin.top - 3}px`, width: `${box.width + 6}px`, height: `${box.height + 6}px` });
    }
  };
  const part = (className: string, did: string) => {
    const element = document.createElement('div');
    element.className = className;
    element.style.setProperty('--live', colorOf(did));
    element.hidden = true;
    layer.append(element);
    return element;
  };
  const add = (id: string, did: string, at: Pointer): Shown => {
    const arrow = part('form-pointer', did);
    arrow.dataset.pointer = did;
    arrow.innerHTML = '<svg width="18" height="20" viewBox="0 0 18 20"><path d="M2 2l5.4 15.2 2.5-6.3 6.3-2.4z"/></svg><span class="form-pointer__name"></span>';
    const ring = part('form-pointer-field', did);
    ring.dataset.pointerField = did;
    ring.append(document.createElement('span'));
    const one: Shown = { did, name: '', at, arrow, ring, tag: arrow.querySelector('span')!, there: false };
    shown.set(id, one);
    void faceOf(did).then(({ name }) => { one.name = name; ring.firstElementChild!.textContent = name; if (shown.get(id) === one) draw(one); });
    return one;
  };

  let frame = 0;
  const place = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; for (const one of shown.values()) draw(one); }); };
  new ResizeObserver(place).observe(main);
  // Panels opening beside the form, fonts arriving, a card growing as it's typed in.
  const grown = new ResizeObserver(place);
  for (const child of main.children) if (child !== layer) grown.observe(child);

  return {
    mine, place,
    show: ({ id, did, ...raw }) => {
      const at: Pointer = {
        tab: words(raw.tab) ?? '', x: within(raw.x, -0.6, 1.6), y: within(raw.y, -0.5, 1.5),
        block: words(raw.block), field: words(raw.field), drag: words(raw.drag), ...(raw.gone ? { gone: true } : {}),
      };
      const one = shown.get(id) ?? add(id, did, at);
      one.at = at;
      draw(one);
      // The name goes once it stays still, as it can be in the way.
      one.arrow.classList.remove('is-still');
      window.clearTimeout(one.timer);
      one.timer = window.setTimeout(() => one.arrow.classList.add('is-still'), 4000);
    },
    keep: (ids) => {
      for (const [id, one] of shown) if (!ids.includes(id)) { window.clearTimeout(one.timer); one.arrow.remove(); one.ring.remove(); shown.delete(id); }
    },
    dragging: (id) => { dragged = id; moved(); },
    where: (did) => [...shown.values()].filter((one) => one.did === did).sort((a, b) => Number(Boolean(a.at.gone)) - Number(Boolean(b.at.gone)))[0]?.at,
    goTo: (did) => {
      const at = [...shown.values()].filter((one) => one.did === did && one.at.tab === tab()).sort((a, b) => Number(Boolean(a.at.gone)) - Number(Boolean(b.at.gone)))[0]?.at;
      const target = at && ((!at.gone && at.block && blocks().find((block) => nameOf(block) === at.block)) || (at.field && fieldAt(main, at.field)));
      if (!target) return false;
      target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      const flash = target.closest<HTMLElement>(BLOCKS) ?? target;
      flash.style.setProperty('--live', colorOf(did));
      flash.classList.remove('is-pointed');
      void flash.offsetWidth;
      flash.classList.add('is-pointed');
      flash.addEventListener('animationend', () => flash.classList.remove('is-pointed'), { once: true });
      return true;
    },
  };
}
