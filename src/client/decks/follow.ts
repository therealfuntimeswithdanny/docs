import { Arrows } from '../live/cursors.ts';
import { followLive, type Following } from '../live/follow.ts';
import type { Cursor } from '../live/session.ts';
import { h } from './controls.ts';
import { createFollowing } from './following.ts';
import { decks, type Place, placeFrom } from './live.ts';
import { type Deck, deckFrom } from './model.ts';
import type { FileUrl } from './render.ts';
import { createShow } from './show.ts';
import { deckView } from './viewer.ts';

// A presentation someone can only read, as others change it: every slide under
// the other, with their mouse pointers over them.

export type DeckViewer = { update: (contents: unknown) => void; show: (cursor: Cursor<Place>) => void; keep: (ids: string[]) => void };

// Over the page, and full screen where that's allowed.
export function showOverPage(show: () => void) {
  show();
  document.body.classList.add('is-presenting');
  void document.documentElement.requestFullscreen?.().catch(() => { /* shown over the page instead */ });
}
export function showOver() {
  document.body.classList.remove('is-presenting');
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

export function mountDeckViewer(root: HTMLElement, url: FileUrl): DeckViewer {
  const [slides, layer] = [h('div', {}), h('div', { class: 'live-pointers', 'aria-hidden': 'true' })];
  root.replaceChildren(slides, layer);
  root.style.position = 'relative';
  let deck: Deck | undefined;
  let view: ReturnType<typeof deckView> | undefined;
  const following = createFollowing({ mount: root, deck: () => deck!, url });
  const places = new Map<string, { did: string; at: Place }>();
  const arrows = new Arrows(layer, () => place());
  const place = () => {
    const origin = layer.getBoundingClientRect();
    for (const [id, { did, at }] of places) {
      const box = at.mouse && view?.slideOf(at.slide)?.getBoundingClientRect();
      arrows.put(id, did, box && deck && at.mouse ? {
        x: Math.min(origin.width, Math.max(0, box.left - origin.left + (at.mouse.x / deck.size.w) * box.width)), y: box.top - origin.top + (at.mouse.y / deck.size.h) * box.height,
      } : undefined);
    }
  };
  new ResizeObserver(place).observe(slides);
  return {
    update: (contents) => {
      deck = deckFrom(contents);
      if (view) view.update(deck); else view = deckView(slides, deck, url, { open: (at) => showOverPage(() => { createShow({ mount: document.body, deck: deck!, url, at, onClose: showOver }); }) });
      place();
    },
    show: ({ id, did, ...rest }) => { places.set(id, { did, at: placeFrom(rest) }); place(); arrows.stir(id); if (deck) following.moved({ id, did, ...rest }); },
    keep: (ids) => { following.keep(ids); for (const id of [...places.keys()]) if (!ids.includes(id)) places.delete(id); arrows.keep(ids); },
  };
}

export function followDeck({ show, viewer, ...following }: Following & { show: (title: string, who: string, deck: Deck) => void; viewer: () => DeckViewer | undefined }) {
  followLive({
    ...following, kind: decks, noun: 'presentation',
    begin: (live, changed) => {
      const side = live.makeDoc();
      return {
        view: { show: changed, selected: () => undefined },
        draw: (who) => { const { title, deck } = side.contents; show(title, who, deck); },
        cursor: (cursor) => viewer()?.show(cursor),
        people: (ids) => viewer()?.keep(ids),
      };
    },
  });
}
