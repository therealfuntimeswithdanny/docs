import type { Deck } from '../decks/model.ts';
import { fitText, renderSlide, scaleTo } from '../decks/render.ts';
import { loadDeckFonts } from '../decks/fonts.ts';
import { deckView as slides } from '../decks/viewer.ts';
import { whenReady } from '../whenReady.ts';
import { DECK_STARTERS } from './deckStarters.ts';
import { emptyThumb, type TemplateView } from './view.ts';

// How a presentation template looks: its slides one under the other, and the
// first of them on a card.

// How wide the slide on a card is (see .template-thumb--deck in app.css).
const THUMB_WIDTH = 440;

export const deckView: TemplateView = {
  starters: DECK_STARTERS,

  thumb: ({ body }, url) => {
    const thumb = emptyThumb('deck');
    // Bodies always come through deckFrom (see templateFrom).
    const deck = body as unknown as Deck;
    const first = deck.slides.find((slide) => !slide.hidden) ?? deck.slides[0];
    if (!first) return thumb;
    const place = document.createElement('span');
    place.className = 'template-thumb__slide';
    place.append(scaleTo(renderSlide({ deck, url: (blob, kind) => url(blob.ref.$link, kind), mode: 'thumb', number: 1 }, first), THUMB_WIDTH, deck.size));
    thumb.append(place);
    // Words that are made to fit can only be measured on the page, and in
    // their own fonts.
    requestAnimationFrame(() => fitText(place));
    void loadDeckFonts({ ...deck, master: { ...deck.master, items: [] }, layouts: [], slides: [first] }).then(() => fitText(place));
    return thumb;
  },

  show: async (container, { body }, url) => {
    const deck = body as unknown as Deck;
    slides(container, deck, (blob, kind) => url(blob.ref.$link, kind), { hidden: false, spaces: true });
    await loadDeckFonts(deck);
    await whenReady(container);
  },
};
