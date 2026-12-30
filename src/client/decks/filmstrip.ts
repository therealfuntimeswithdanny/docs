import { h } from './controls.ts';
import { type Deck, type Layout, layoutOf, type Slide, slideTitle } from './model.ts';
import { type FileUrl, fitText, renderLayout, renderSlide, scaleTo } from './render.ts';

// The slides down the left side: click to go to one, drag to move it. While the
// master is being edited, it lists the master and the layouts instead.

export type FilmHost = {
  deck: () => Deck;
  url: FileUrl;
  // 'master', or the id of a layout, while those are being edited.
  layout: () => string | undefined;
  current: () => string;
  picked: () => Set<string>;
  go: (id: string, how: 'one' | 'toggle' | 'range') => void;
  move: (before: string | undefined) => void;
  menu: (event: MouseEvent, id: string) => void;
  // Other people who have this one open.
  here?: (id: string) => Array<{ name: string; color: string }>;
  // How many comments are on this one.
  comments?: (id: string) => number;
};

type Card = { element: HTMLElement; view: HTMLElement; key: unknown[]; seen: boolean; draw: () => void };
export const FILM_WIDTH = 168;

export function createFilm(root: HTMLElement, host: FilmHost) {
  const cards = new Map<string, Card>();
  let dropAt: string | undefined | null = null;
  const near = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const card = cards.get((entry.target as HTMLElement).dataset.id!);
      if (!card) continue;
      card.seen = entry.isIntersecting;
      if (card.seen && !card.view.firstChild) card.draw();
    }
  }, { root, rootMargin: '600px 0px' });

  const draw = (card: Card, element: HTMLElement) => {
    card.view.replaceChildren(scaleTo(element, FILM_WIDTH, host.deck().size));
    fitText(card.view);
  };
  const cardFor = (id: string) => {
    let card = cards.get(id);
    if (!card) {
      const view = h('span', { class: 'deck-film__view' });
      const element = h('div', { class: 'deck-film__card', role: 'option', 'data-id': id }, h('span', { class: 'deck-film__side' }), view);
      card = { element, view, key: [], seen: false, draw: () => {} };
      cards.set(id, card);
      near.observe(element);
    }
    return card;
  };
  const refresh = (card: Card, key: unknown[], render: () => HTMLElement) => {
    card.draw = () => draw(card, render());
    card.view.style.aspectRatio = `${host.deck().size.w} / ${host.deck().size.h}`;
    if (key.length === card.key.length && key.every((part, i) => part === card.key[i])) return;
    card.key = key;
    if (card.seen) card.draw(); else card.view.replaceChildren();
  };

  // Who's there comes and goes more often than the slides change.
  const people = () => {
    for (const [id, { element }] of cards) {
      const there = host.here?.(id === 'master' ? 'layout:' : host.layout() ? `layout:${id}` : id) ?? [];
      const box = element.querySelector('.deck-film__people');
      if (!there.length) { box?.remove(); continue; }
      const title = there.map((one) => one.name).filter(Boolean).join(', ');
      const dots = there.map(({ color }) => h('i', { style: `background:${color}` }));
      if (box) { box.replaceChildren(...dots); (box as HTMLElement).title = title; } else element.firstElementChild!.append(h('span', { class: 'deck-film__people', title }, ...dots));
    }
  };

  const update = () => {
    const deck = host.deck();
    const editing = host.layout();
    const current = host.current();
    const picked = host.picked();
    const ids: string[] = [];
    const order: HTMLElement[] = [];
    const add = (id: string, label: string, side: Array<Node | string>, classes: string, key: unknown[], render: () => HTMLElement) => {
      const card = cardFor(id);
      const { element } = card;
      element.className = `deck-film__card${classes}${id === current ? ' is-current' : ''}${picked.has(id) ? ' is-picked' : ''}`;
      element.setAttribute('aria-selected', String(picked.has(id) || id === current));
      element.setAttribute('aria-label', label);
      element.draggable = !editing;
      element.firstElementChild!.replaceChildren(...side);
      refresh(card, key, render);
      ids.push(id);
      order.push(element);
    };
    if (editing) {
      add('master', 'Master', ['M'], '', [deck.master, deck.theme, deck.size], () => renderLayout({ deck: host.deck(), url: host.url, mode: 'thumb' }, undefined));
      for (const layout of deck.layouts) add(layout.id, layout.name, [], ' deck-film__card--layout', [layout, deck.master, deck.theme, deck.size], () => renderLayout({ deck: host.deck(), url: host.url, mode: 'thumb' }, host.deck().layouts.find((l) => l.id === layout.id) ?? layout));
      for (const [id, { element }] of cards) if (ids.includes(id)) element.title = id === 'master' ? 'Master' : deck.layouts.find((l) => l.id === id)!.name;
    } else {
      deck.slides.forEach((slide: Slide, i) => {
        const layout: Layout | undefined = layoutOf(deck, slide);
        const icon = (name: string, title: string) => h('i', { class: `fa-solid ${name}`, title, 'aria-hidden': 'true' });
        const comments = host.comments?.(slide.id) ?? 0;
        const moves = (slide.transition && slide.transition.type !== 'none') || slide.anims?.length;
        add(slide.id, `Slide ${i + 1}${slideTitle(slide) ? `: ${slideTitle(slide)}` : ''}${slide.hidden ? ', skipped' : ''}${comments ? `, ${comments === 1 ? '1 comment' : `${comments} comments`}` : ''}`, [String(i + 1), ...(moves ? [icon('fa-wand-magic-sparkles', 'Has a transition or animations')] : []), ...(slide.hidden ? [icon('fa-eye-slash', 'Skipped')] : []), ...(comments ? [icon('fa-comment', comments === 1 ? '1 comment' : `${comments} comments`)] : [])],
          slide.hidden ? ' is-skipped' : '', [slide.items, slide.bg, slide.layout, slide.hideMaster, layout, deck.theme, deck.master, deck.size, deck.footer, deck.footer?.num ? i : 0],
          () => { const now = host.deck(); const at = now.slides.findIndex((s) => s.id === slide.id); return renderSlide({ deck: now, url: host.url, mode: 'thumb', number: at + 1 }, now.slides[at] ?? slide); });
      });
    }
    for (const [id, { element }] of cards) if (!ids.includes(id)) { near.unobserve(element); element.remove(); cards.delete(id); }
    order.forEach((element, i) => { if (root.children[i] !== element) root.insertBefore(element, root.children[i] ?? null); });
  };

  const all = () => { update(); people(); };
  const idOf = (event: Event) => (event.target as Element).closest<HTMLElement>('.deck-film__card')?.dataset.id;
  // Which slide something dropped here would go before; undefined is the end.
  const gapAt = (event: DragEvent): string | undefined => {
    for (const element of root.children) { const box = element.getBoundingClientRect(); if (event.clientY < box.top + box.height / 2) return (element as HTMLElement).dataset.id; }
    return undefined;
  };
  const showGap = (before: string | undefined | null) => {
    dropAt = before;
    for (const element of root.children as unknown as HTMLElement[]) element.classList.remove('is-before', 'is-after');
    if (before === null) return;
    if (before) cards.get(before)?.element.classList.add('is-before'); else root.lastElementChild?.classList.add('is-after');
  };
  root.addEventListener('mousedown', (event) => {
    const id = idOf(event);
    if (!id || event.button) return;
    // One of several that are chosen may be the start of dragging them all.
    if (host.picked().size > 1 && host.picked().has(id) && !event.shiftKey && !event.metaKey && !event.ctrlKey) return;
    host.go(id, event.shiftKey ? 'range' : event.metaKey || event.ctrlKey ? 'toggle' : 'one');
  });
  root.addEventListener('click', (event) => { const id = idOf(event); if (id && !event.shiftKey && !event.metaKey && !event.ctrlKey) host.go(id, 'one'); });
  root.addEventListener('contextmenu', (event) => { const id = idOf(event); if (!id) return; event.preventDefault(); if (!host.picked().has(id)) host.go(id, 'one'); host.menu(event, id); });
  root.addEventListener('dragstart', (event) => { const id = idOf(event); if (!id || host.layout()) { event.preventDefault(); return; } event.dataTransfer!.setData('application/x-deck-slide', id); event.dataTransfer!.effectAllowed = 'move'; });
  root.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('application/x-deck-slide')) return;
    event.preventDefault();
    showGap(gapAt(event));
    const box = root.getBoundingClientRect();
    if (event.clientY < box.top + 40) root.scrollTop -= 12; else if (event.clientY > box.bottom - 40) root.scrollTop += 12;
  });
  root.addEventListener('dragleave', (event) => { if (!root.contains(event.relatedTarget as Node | null)) showGap(null); });
  root.addEventListener('drop', (event) => { if (dropAt === null) return; event.preventDefault(); const before = dropAt; showGap(null); host.move(before); });
  root.addEventListener('dragend', () => showGap(null));

  return {
    update: all, people,
    // Everything drawn again, once a font or a picture has come in.
    redraw: () => { for (const card of cards.values()) { card.key = []; } all(); },
    reveal: () => cards.get(host.current())?.element.scrollIntoView({ block: 'nearest' }),
  };
}
