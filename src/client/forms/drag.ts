// Moving a form's blocks by dragging them: with a mouse, a pen or a finger, by
// the handle at the top of each card. What's dragged stays in its place, faded,
// with its name by the pointer and a line where it would land. The arrow
// buttons do the same from the keyboard.

export type DragOptions = {
  // The cards are its [data-item] children, in order, each with a [data-drag].
  list: HTMLElement;
  // What scrolls when the pointer gets near the top or bottom.
  scroller: HTMLElement;
  label: (id: string) => string;
  // Its new place, counted without it.
  drop: (id: string, to: number) => void;
  // What's being dragged, or nothing any more: after it's dropped.
  dragging?: (id: string | undefined) => void;
};

// Moving less than this is a click.
const STARTS_PX = 4;
const EDGE_PX = 80;
const EDGE_SPEED = 14;

export function mountDrag({ list, scroller, label, drop, dragging }: DragOptions) {
  const line = document.createElement('div');
  line.className = 'form-drop';
  const chip = document.createElement('div');
  chip.className = 'form-dragging';
  chip.setAttribute('aria-hidden', 'true');

  list.addEventListener('pointerdown', (down) => {
    const handle = (down.target as Element).closest<HTMLElement>('[data-drag]');
    const card = handle?.closest<HTMLElement>('[data-item]');
    if (!handle || !card || down.button !== 0) return;
    // Not the start of a selection, or of a scroll.
    down.preventDefault();
    const id = card.dataset.item!;
    let started = false;
    let at = { x: down.clientX, y: down.clientY };
    let to = -1;
    let frame = 0;
    const over = new AbortController();
    const { signal } = over;

    const others = () => [...list.querySelectorAll<HTMLElement>('[data-item]')].filter((other) => other.dataset.item !== id);
    const place = () => {
      chip.style.transform = `translate(${at.x + 14}px, ${at.y + 10}px)`;
      const cards = others();
      const boxes = cards.map((other) => other.getBoundingClientRect());
      to = boxes.filter((box) => box.top + box.height / 2 < at.y).length;
      const box = list.getBoundingClientRect();
      const gap = to === 0 ? (boxes[0]?.top ?? box.top) - 6 : to === boxes.length ? boxes[to - 1].bottom + 6 : (boxes[to - 1].bottom + boxes[to].top) / 2;
      line.style.top = `${gap - box.top}px`;
    };
    // Near an edge, the page moves on by itself.
    const roll = () => {
      frame = requestAnimationFrame(roll);
      const past = at.y < EDGE_PX ? at.y - EDGE_PX : at.y > window.innerHeight - EDGE_PX ? at.y - window.innerHeight + EDGE_PX : 0;
      if (!past) return;
      const before = scroller.scrollTop;
      scroller.scrollTop += (past / EDGE_PX) * EDGE_SPEED;
      if (scroller.scrollTop !== before) place();
    };
    const finish = (drops: boolean) => {
      over.abort();
      cancelAnimationFrame(frame);
      line.remove();
      chip.remove();
      card.classList.remove('is-dragged');
      document.body.classList.remove('is-dragging');
      if (!started) return;
      // Someone else may have deleted it meanwhile.
      if (drops && card.isConnected) drop(id, to);
      dragging?.(undefined);
    };

    handle.setPointerCapture(down.pointerId);
    handle.addEventListener('pointermove', (move) => {
      at = { x: move.clientX, y: move.clientY };
      if (!started) {
        if (Math.hypot(at.x - down.clientX, at.y - down.clientY) < STARTS_PX) return;
        started = true;
        chip.textContent = label(id);
        document.body.append(chip);
        list.append(line);
        card.classList.add('is-dragged');
        document.body.classList.add('is-dragging');
        dragging?.(id);
        roll();
      }
      place();
    }, { signal });
    handle.addEventListener('pointerup', () => finish(true), { signal });
    handle.addEventListener('pointercancel', () => finish(false), { signal });
    handle.addEventListener('lostpointercapture', () => finish(false), { signal });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && started) { event.preventDefault(); event.stopPropagation(); finish(false); } }, { signal, capture: true });
  });
}
