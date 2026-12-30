import type { SlideAnchor } from '../../shared/slideAnchor.ts';
import { type Deck, type Item, isUnused, layoutOf, lineEnds, resolved, type Slide, turned } from './model.ts';

// Where the comments on a presentation are now, and what a new one can be on.
// No DOM here.

// `gone`: the thing it was on isn't on the slide any more.
export type CommentPlace = { index: number; slide: Slide; item?: Item; gone?: boolean };

export function placeOf(deck: Deck, anchor: SlideAnchor): CommentPlace | undefined {
  const index = deck.slides.findIndex((slide) => slide.id === anchor.id);
  if (index < 0) return undefined;
  const slide = deck.slides[index];
  if (!anchor.item) return { index, slide };
  const item = slide.items.find(({ id }) => id === anchor.item);
  return item ? { index, slide, item } : { index, slide, gone: true };
}

// Whether a comment is about a slide people with the link don't get. A skipped
// slide isn't in the public copy, and what someone wrote about it could say what
// was on it, so the shared page leaves the comment out too. Deleted slides look
// the same from there.
export const isWithheld = (deck: Deck, anchor: SlideAnchor | undefined): boolean => {
  const place = anchor && placeOf(deck, anchor);
  return Boolean(anchor) && (!place || Boolean(place.slide.hidden));
};

// Everything on a slide that can be seen, where it is with what its layout gives it.
export function commentable(deck: Deck, slide: Slide): Item[] {
  const layout = layoutOf(deck, slide);
  return slide.items.map((item) => resolved(deck, layout, item)).filter((item) => !isUnused(item));
}

const toSegment = (px: number, py: number, [ax, ay]: [number, number], [bx, by]: [number, number]) => {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

// The topmost thing at a place on the slide. `near`: how far off still counts,
// for things too thin to press.
export function itemAt(items: Item[], x: number, y: number, near = 0): Item | undefined {
  return [...items].reverse().find((item) => {
    const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
    const [px, py] = item.rot ? turned(x, y, cx, cy, -item.rot) : [x, y];
    if (item.type === 'line') return toSegment(px, py, ...lineEnds(item)) <= Math.max(near, item.line.w / 2);
    return Math.abs(px - cx) <= Math.max(item.w / 2, near) && Math.abs(py - cy) <= Math.max(item.h / 2, near);
  });
}
