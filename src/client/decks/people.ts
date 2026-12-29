import type { Person } from '../../shared/live.ts';
import { Arrows } from '../live/cursors.ts';
import { colorOf, faceOf } from '../live/presence.ts';
import type { Cursor } from '../live/session.ts';
import type { Canvas } from './canvas.ts';
import { type Place, placeFrom } from './live.ts';
import type { Item } from './model.ts';

// Where everyone else is in a presentation: an outline around what they have
// selected, their text cursor in what they're writing, their mouse pointer, and
// a dot beside the slide they have open.

const NAME_MS = 3000;
type Shown = { did: string; name: string; at: Place; since: number };

export function createPeople({ canvas, here, items, redraw }: {
  canvas: Canvas;
  // The slide on screen, or the layout being edited, as places name them.
  here: () => string;
  // What's on it, with everything its layout gives it.
  items: () => Item[];
  // Something about who is on which slide changed.
  redraw: () => void;
}) {
  const shown = new Map<string, Shown>();
  // Outlines and text cursors are drawn again each time; pointers move.
  const marks = document.createElement('div');
  const pointers = document.createElement('div');
  pointers.className = 'live-pointers';
  canvas.people.append(marks, pointers);
  const arrows = new Arrows(pointers, () => draw());

  let timer = 0;
  const draw = () => {
    const [scale, slide, now] = [canvas.scale(), here(), Date.now()];
    const origin = canvas.people.getBoundingClientRect();
    const out: HTMLElement[] = [];
    const part = (className: string, did: string, style: Partial<CSSStyleDeclaration>, name = '') => {
      const element = document.createElement('div');
      element.className = className;
      element.style.setProperty('--live', colorOf(did));
      Object.assign(element.style, style);
      if (name) { const tag = document.createElement('span'); tag.textContent = name; element.append(tag); }
      out.push(element);
      return element;
    };
    const known = new Map(items().map((item) => [item.id, item]));
    let named = false;
    for (const [id, { did, at, name, since }] of shown) {
      const on = at.slide === slide;
      arrows.put(id, did, on && at.mouse ? { x: at.mouse.x * scale, y: at.mouse.y * scale } : undefined);
      if (!on) continue;
      // A name goes once it has been read. It's there again when they move on.
      const tag = now - since < NAME_MS ? name : '';
      named ||= Boolean(tag);
      const writing = at.text && canvas.spotIn(at.text.item, at.text.cell, at.text.from, at.text.to);
      at.items.flatMap((item) => known.get(item) ?? []).forEach((item, i) => {
        const outline = part('deck-person', did, {
          left: `${item.x * scale}px`, top: `${item.y * scale}px`, width: `${item.w * scale}px`, height: `${item.h * scale}px`, ...(item.rot ? { transform: `rotate(${item.rot}deg)` } : {}),
        }, i || writing ? '' : tag);
        outline.dataset.person = did;
      });
      if (!writing) continue;
      for (const box of writing.marks) part('deck-person__marked', did, { left: `${box.left - origin.left}px`, top: `${box.top - origin.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      const { caret } = writing;
      part('deck-person__caret', did, { left: `${caret.left - origin.left}px`, top: `${caret.top - origin.top}px`, height: `${caret.height}px` }, tag).dataset.personCaret = did;
    }
    marks.replaceChildren(...out);
    window.clearTimeout(timer);
    if (named) timer = window.setTimeout(draw, 500);
  };
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
  const latest = (did: string) => [...shown.values()].filter((one) => one.did === did).sort((a, b) => b.since - a.since)[0];

  return {
    draw: later,
    moved({ id, did, ...rest }: Cursor<Place>) {
      const at = placeFrom(rest);
      const before = shown.get(id);
      const same = before && before.at.slide === at.slide && before.at.items.join() === at.items.join() && before.at.text?.item === at.text?.item;
      const one: Shown = { did, name: before?.name ?? '', at, since: same ? before.since : Date.now() };
      shown.set(id, one);
      if (!before) void faceOf(did).then(({ name }) => { const now = shown.get(id); if (now) { now.name = name; now.since = Date.now(); redraw(); later(); } });
      if (at.mouse && JSON.stringify(at.mouse) !== JSON.stringify(before?.at.mouse)) { draw(); arrows.stir(id); } else later();
      if (before?.at.slide !== at.slide) redraw();
    },
    // Someone else's change moved what these are on.
    carry(how: (at: Place) => Place) { for (const one of shown.values()) one.at = how(one.at); },
    // Those of people who left go.
    keep(people: Person[]) {
      const ids = people.map((p) => p.id);
      for (const id of [...shown.keys()]) if (!ids.includes(id)) shown.delete(id);
      arrows.keep(ids);
      later();
      redraw();
    },
    // The latest place of someone, who can have it open more than once.
    where: (did: string) => latest(did)?.at,
    point(did: string) { for (const one of shown.values()) if (one.did === did) one.since = Date.now(); later(); },
    // Who has this slide open.
    on: (slide: string) => [...new Map([...shown.values()].filter((one) => one.at.slide === slide).map((one) => [one.did, { name: one.name, color: colorOf(one.did) }])).values()],
  };
}
export type People = ReturnType<typeof createPeople>;
