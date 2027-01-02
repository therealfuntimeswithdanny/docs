import { pageLife } from '../pageLife.ts';
import type { Node as PMNode } from 'prosemirror-model';
import type { Mappable } from 'prosemirror-transform';
import { Arrows, round, watchMouse, within } from './cursors.ts';
import type { Selected } from './doc.ts';
import type { Cursor } from './session.ts';

// Everyone's mouse pointer over a document. A page is wider for one person than
// for another, and its text breaks elsewhere, so a pointer is at a block, and
// how far across and down that block it is.

type Page = {
  // What the layer goes in, and how the blocks are found: the text as it's
  // edited, or as it's drawn for someone who only reads it.
  root: HTMLElement;
  doc: () => PMNode;
  element: (index: number, at: number) => HTMLElement | undefined;
};
export type DocPointers = ReturnType<typeof mountDocPointers>;

export function mountDocPointers({ root, doc, element }: Page) {
  root.style.position = 'relative';
  const layer = document.createElement('div');
  layer.className = 'live-pointers';
  layer.setAttribute('aria-hidden', 'true');
  root.append(layer);

  type Mouse = NonNullable<Selected['mouse']>;
  const places = new Map<string, { did: string; mouse: Mouse | undefined }>();
  const arrows = new Arrows(layer, () => place());
  const life = pageLife();
  const place = () => {
    if (!places.size) return;
    const origin = layer.getBoundingClientRect();
    const now = doc();
    for (const [id, { did, mouse }] of places) {
      if (!mouse) { arrows.put(id, did, undefined); continue; }
      const index = now.resolve(within(mouse.at, 0, Math.max(0, now.content.size - 1))).index(0);
      const box = element(index, mouse.at)?.getBoundingClientRect();
      arrows.put(id, did, box && {
        x: Math.min(origin.width - 12, Math.max(0, box.left - origin.left + within(mouse.x, -1, 2) * box.width)), y: Math.max(0, box.top - origin.top + within(mouse.y, -5, 5) * box.height),
      });
    }
  };
  let queued = false;
  const later = () => { if (places.size && !queued) { queued = true; requestAnimationFrame(() => { queued = false; if (!life.over) place(); }); } };
  new ResizeObserver(later).observe(root);
  // Pictures come in, and what's below them moves down.
  root.addEventListener('load', later, true);

  return {
    place: later,
    show({ id, did, mouse }: Cursor<Selected>) {
      // Said with every place, except by a page from before there were any.
      if (mouse === undefined) return;
      places.set(id, { did, mouse: mouse ?? undefined });
      place();
      if (mouse) arrows.stir(id);
    },
    // The text changed under them.
    carry(mapping: Mappable) { for (const one of places.values()) if (one.mouse) one.mouse = { ...one.mouse, at: mapping.map(one.mouse.at) }; later(); },
    keep(ids: string[]) { for (const id of [...places.keys()]) if (!ids.includes(id)) places.delete(id); arrows.keep(ids); },
  };
}

// Your own, over the page being edited.
export function docMouse({ root, doc, element, moved }: Page & { moved: () => void }): () => Selected['mouse'] {
  const at = watchMouse((over) => root.contains(over), moved);
  return () => {
    const mouse = at();
    if (!mouse) return null;
    const now = doc();
    const starts: number[] = [];
    now.forEach((_node, offset) => { starts.push(offset); });
    const boxOf = (i: number) => element(i, starts[i])?.getBoundingClientRect();
    // The last block that begins above it.
    let [low, high] = [0, starts.length - 1];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      const box = boxOf(middle);
      if (box && box.top <= mouse.y) low = middle; else high = middle - 1;
    }
    const box = boxOf(low);
    if (!box?.width || !box.height) return null;
    return { at: starts[low], x: round(within((mouse.x - box.left) / box.width, -1, 2)), y: round(within((mouse.y - box.top) / box.height, -5, 5)) };
  };
}
