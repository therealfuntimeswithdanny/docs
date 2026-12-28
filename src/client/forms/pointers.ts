import { Arrows, round, watchMouse, within } from '../live/cursors.ts';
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

const words = (value: unknown, max = 300) => (typeof value === 'string' && value.length <= max ? value : undefined);

export function mountPointers({ main, tab, moved, label }: PointersOptions): Pointers {
  const layer = document.createElement('div');
  layer.className = 'live-pointers';
  layer.setAttribute('aria-hidden', 'true');
  main.append(layer);
  // Someone's pointer can be over any of them, but only in the tab that's open.
  const blocks = () => [...main.querySelectorAll<HTMLElement>(BLOCKS)].filter((block) => block.offsetParent !== null);

  // --- Yours ---
  let dragged: string | undefined;
  // Not when it's on something in front of the form, or beside it.
  const mouseAt = watchMouse((over) => !over.closest('dialog, .doc-side, .doc-bar, .form-preview, .org-pop'), moved);
  main.addEventListener('focusin', moved);
  main.addEventListener('focusout', moved);

  const mine = (): Pointer | undefined => {
    const active = document.activeElement;
    const field = active?.matches('input:not([type="checkbox"], [type="file"]), textarea, select') ? words(fieldKey(active, main)) : undefined;
    const at = { tab: tab(), ...(field ? { field } : {}) };
    const nowhere: Pointer = { ...at, x: 0, y: 0, gone: true };
    const mouse = mouseAt();
    if (!mouse) return nowhere;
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
  type Shown = { did: string; name: string; at: Pointer; ring: HTMLElement };
  const shown = new Map<string, Shown>();
  const arrows = new Arrows(layer, () => place());
  const draw = (id: string, one: Shown) => {
    const { at, ring, did } = one;
    const here = at.tab === tab();
    const origin = layer.getBoundingClientRect();
    const block = here && !at.gone && at.block ? blocks().find((candidate) => nameOf(candidate) === at.block) : undefined;
    const box = block?.getBoundingClientRect();
    const moving = at.drag ? label(at.drag) : '';
    arrows.put(id, did, box && {
      // Off to the side of the form is still somewhere, up to a point.
      x: Math.min(origin.width - 12, Math.max(0, box.left - origin.left + at.x * box.width)), y: box.top - origin.top + at.y * box.height,
    }, moving && `is moving “${moving}”`);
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
    const ring = part('form-pointer-field', did);
    ring.dataset.pointerField = did;
    ring.append(document.createElement('span'));
    const one: Shown = { did, name: '', at, ring };
    shown.set(id, one);
    void faceOf(did).then(({ name }) => { one.name = name; ring.firstElementChild!.textContent = name; });
    return one;
  };

  let frame = 0;
  const place = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; for (const [id, one] of shown) draw(id, one); }); };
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
      draw(id, one);
      arrows.stir(id);
    },
    keep: (ids) => {
      arrows.keep(ids);
      for (const [id, one] of shown) if (!ids.includes(id)) { one.ring.remove(); shown.delete(id); }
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
