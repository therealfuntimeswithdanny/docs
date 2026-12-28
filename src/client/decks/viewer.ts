import { h } from './controls.ts';
import { type Deck, slideTitle } from './model.ts';
import { deckFonts } from './model.ts';
import { type FileUrl, fitText, forgetFits, renderSlide, scaleTo } from './render.ts';
import { loadFont } from '../sheets/webFonts.ts';

// Every slide under the other, to look at: saved versions, templates, and a
// small screen. With `open`, pressing one does something.

export function deckView(root: HTMLElement, deck: Deck, url: FileUrl, { open, hidden = true, spaces = false }: { open?: (index: number) => void; hidden?: boolean; spaces?: boolean } = {}) {
  const list = h('ol', { class: 'deck-view' });
  root.append(list);
  const cards = deck.slides.flatMap((slide, i) => {
    if (slide.hidden && !hidden) return [];
    const holder = h('span', { class: 'deck-view__slide', style: `aspect-ratio:${deck.size.w}/${deck.size.h}` });
    const label = `Slide ${i + 1}${slideTitle(slide) ? `: ${slideTitle(slide)}` : ''}${slide.hidden ? ' (skipped)' : ''}`;
    const inside = open ? h('button', { type: 'button', 'aria-label': label, onclick: () => open(i) }, holder) : h('div', { role: 'img', 'aria-label': label }, holder);
    list.append(h('li', { class: slide.hidden ? 'is-skipped' : undefined }, inside));
    return [{ holder, slide, i }];
  });
  const draw = () => {
    const width = list.clientWidth;
    if (!width) return;
    for (const { holder, slide, i } of cards) { holder.replaceChildren(scaleTo(renderSlide({ deck, url, mode: 'still', spaces, number: i + 1 }, slide), holder.clientWidth, deck.size)); fitText(holder); }
  };
  let was = 0;
  const watch = new ResizeObserver(() => { if (!list.isConnected) { watch.disconnect(); return; } if (list.clientWidth !== was) { was = list.clientWidth; draw(); } });
  watch.observe(list);
  void Promise.all(deckFonts(deck).map(loadFont)).then(() => document.fonts.ready).then(() => { forgetFits(); draw(); });
}
