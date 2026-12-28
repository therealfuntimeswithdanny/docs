import { Arrows, round, watchMouse, within } from '../live/cursors.ts';
import type { Cursor } from '../live/session.ts';
import type { Op } from './changes.ts';
import type { Grid } from './grid.ts';
import { carrySelected, type Selected } from './live.ts';

// Everyone's mouse pointer over a spreadsheet. Each scrolls on their own, so a
// pointer is in a cell, and how far across and down it.

export function mountSheetPointers(grid: Grid, tab: () => string) {
  const layer = document.createElement('div');
  layer.className = 'live-pointers live-pointers--grid';
  layer.setAttribute('aria-hidden', 'true');
  grid.container.append(layer);
  const places = new Map<string, Selected & { did: string }>();
  const arrows = new Arrows(layer, () => place());
  const place = () => {
    const { container } = grid;
    const origin = container.getBoundingClientRect();
    for (const [id, { did, tab: on, mouse }] of places) {
      const cell = mouse && on === tab() ? { row: mouse.row, col: mouse.col } : undefined;
      const box = cell && grid.visibleRect(cell) && grid.cellElement(cell)?.getBoundingClientRect();
      const x = box ? box.left - origin.left + within(mouse!.x, 0, 1) * box.width : 0;
      arrows.put(id, did, box && x < container.clientWidth ? {
        x: x + container.scrollLeft, y: box.top - origin.top + container.scrollTop + within(mouse!.y, 0, 1) * box.height, left: x > container.clientWidth - 140,
      } : undefined);
    }
  };
  let queued = false;
  const later = () => { if (places.size && !queued) { queued = true; requestAnimationFrame(() => { queued = false; place(); }); } };
  grid.container.addEventListener('scroll', later, { passive: true });
  return {
    place: later,
    show({ id, did, ...at }: Cursor<Selected>) {
      if (at.mouse === undefined) return;
      places.set(id, { ...at, did });
      place();
      if (at.mouse) arrows.stir(id);
    },
    // Rows and columns come and go under them.
    carry(ops: Op[]) { for (const [id, one] of places) { const at = carrySelected(ops, one); if (at) places.set(id, { ...at, did: one.did }); else places.delete(id); } later(); },
    keep(ids: string[]) { for (const id of [...places.keys()]) if (!ids.includes(id)) places.delete(id); arrows.keep(ids); },
  };
}
export type SheetPointers = ReturnType<typeof mountSheetPointers>;

// Your own.
export function sheetMouse(grid: Grid, moved: () => void): () => Selected['mouse'] {
  const at = watchMouse((over) => grid.container.contains(over), moved);
  return () => {
    const mouse = at();
    const cell = mouse && document.elementFromPoint(mouse.x, mouse.y)?.closest<HTMLElement>('td[data-r]');
    if (!mouse || !cell || !grid.container.contains(cell)) return null;
    const box = cell.getBoundingClientRect();
    return { row: Number(cell.dataset.r), col: Number(cell.dataset.c), x: round((mouse.x - box.left) / box.width), y: round((mouse.y - box.top) / box.height) };
  };
}
