import { h } from './controls.ts';
import { type Deck, layoutOf, type Slide, slideTitle } from './model.ts';
import { deckFonts } from './model.ts';
import { type FileUrl, fitText, forgetFits, renderSlide, scaleTo } from './render.ts';
import { loadFont } from '../sheets/webFonts.ts';

// Every slide under the other, to look at: saved versions, templates, and a
// small screen. With `open`, pressing one does something. It can be given a
// newer presentation, and then only what changed is drawn again.

export function deckView(root: HTMLElement, first: Deck, url: FileUrl, { open, hidden = true, spaces = false }: { open?: (index: number) => void; hidden?: boolean; spaces?: boolean } = {}) {
  let deck = first;
  const list = h('ol', { class: 'deck-view' });
  root.append(list);
  type Card = { item: HTMLElement; inside: HTMLElement; holder: HTMLElement; slide: Slide; i: number; key: unknown[] };
  const cards = new Map<string, Card>();
  // What a slide's picture depends on.
  const keyOf = (slide: Slide, i: number, width: number) => [JSON.stringify([slide, layoutOf(deck, slide), deck.theme, deck.master, deck.size, deck.footer]), i, width];
  const draw = () => {
    if (!list.clientWidth) return;
    for (const card of cards.values()) {
      const { holder, slide, i } = card;
      const key = keyOf(slide, i, holder.clientWidth);
      if (key.length === card.key.length && key.every((part, at) => part === card.key[at])) continue;
      card.key = key;
      holder.replaceChildren(scaleTo(renderSlide({ deck, url, mode: 'still', spaces, number: i + 1 }, slide), holder.clientWidth, deck.size));
      fitText(holder);
    }
  };
  const lay = () => {
    const there = new Set<string>();
    let before: Element | null = list.firstElementChild;
    deck.slides.forEach((slide, i) => {
      if (slide.hidden && !hidden) return;
      there.add(slide.id);
      let card = cards.get(slide.id);
      if (!card) {
        const holder = h('span', { class: 'deck-view__slide' });
        const made: Card = { item: h('li', {}), holder, slide, i, key: [], inside: open ? h('button', { type: 'button', onclick: () => open(made.i) }, holder) : h('div', { role: 'img' }, holder) };
        made.item.append(made.inside);
        cards.set(slide.id, made);
        card = made;
      }
      Object.assign(card, { slide, i });
      card.holder.style.aspectRatio = `${deck.size.w}/${deck.size.h}`;
      card.item.className = slide.hidden ? 'is-skipped' : '';
      card.inside.setAttribute('aria-label', `Slide ${i + 1}${slideTitle(slide) ? `: ${slideTitle(slide)}` : ''}${slide.hidden ? ' (skipped)' : ''}`);
      if (card.item === before) before = before.nextElementSibling; else list.insertBefore(card.item, before);
    });
    for (const [id, card] of cards) if (!there.has(id)) { card.item.remove(); cards.delete(id); }
  };
  lay();
  let was = 0;
  const watch = new ResizeObserver(() => { if (!list.isConnected) { watch.disconnect(); return; } if (list.clientWidth !== was) { was = list.clientWidth; draw(); } });
  watch.observe(list);
  let known = '';
  const fonts = () => {
    const names = deckFonts(deck);
    if (names.join() === known) return;
    known = names.join();
    void Promise.all(names.map(loadFont)).then(() => document.fonts.ready).then(() => { forgetFits(); for (const card of cards.values()) card.key = []; draw(); });
  };
  fonts();
  return {
    update: (next: Deck) => { deck = next; lay(); draw(); fonts(); },
    slideOf: (id: string): HTMLElement | undefined => cards.get(id)?.holder,
  };
}
