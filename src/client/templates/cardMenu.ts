// The menu behind each card's "…" button. There is one menu for the whole row,
// kept outside it: the row scrolls sideways, which would cut off a menu inside
// a card. It opens beside the button that was pressed.

const EDGE = 8;
const GAP = 4;

export type CardMenu = {
  open: (button: HTMLButtonElement, run: (action: string) => void) => void;
  close: () => void;
  // Whether it's open for this button.
  isFor: (button: HTMLButtonElement) => boolean;
};

export function wireCardMenu(menu: HTMLElement): CardMenu {
  let from: HTMLButtonElement | undefined;
  let run: (action: string) => void = () => {};
  const items = () => [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter((item) => item.offsetParent !== null || item.getClientRects().length);

  const close = (refocus = false) => {
    if (!from) return;
    const button = from;
    from = undefined;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus({ preventScroll: true });
  };
  const place = () => {
    const at = from!.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu;
    const below = at.bottom + GAP;
    const top = below + height + EDGE <= window.innerHeight ? below : at.top - GAP - height;
    menu.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`;
    menu.style.left = `${Math.max(EDGE, Math.min(at.right - width, window.innerWidth - width - EDGE))}px`;
  };

  menu.addEventListener('click', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-card-action]');
    if (!item) return;
    // Back to the button first, so a dialog returns there when it closes.
    close(true);
    run(item.dataset.cardAction!);
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
    if (event.key === 'Tab') { close(true); return; }
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? -1 : undefined;
    if (to === undefined) return;
    event.preventDefault();
    list.at(to % list.length)?.focus();
  });
  document.addEventListener('mousedown', (event) => {
    if (from && !menu.contains(event.target as Node) && !from.contains(event.target as Node)) close();
  });
  // It stays put while the page moves under it, so it closes instead.
  window.addEventListener('scroll', () => close(), { capture: true, passive: true });
  window.addEventListener('resize', () => close());

  return {
    open: (button, onAction) => {
      close();
      from = button;
      run = onAction;
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      place();
      items()[0]?.focus({ preventScroll: true });
    },
    close: () => close(),
    isFor: (button) => from === button,
  };
}
