import { toast } from '../dialog.ts';
import { faceOf } from '../live/presence.ts';
import type { Cursor } from '../live/session.ts';
import { showOver, showOverPage } from './follow.ts';
import { type Place, placeFrom, type Showing } from './live.ts';
import { h } from './controls.ts';
import type { Deck } from './model.ts';
import type { FileUrl } from './render.ts';
import { createShow, type Show } from './show.ts';

// Someone presents, and everyone else who has it open can follow along: the
// same slide and click, with their laser pointer and what they draw.

// They may only have lost their connection for a moment.
const GONE_MS = 8000;

// What this page's own show says about itself.
export function showingOf(show: Show, inkAt: number): Showing {
  // What's drawn can be a lot more than the laser's place, which goes out many
  // times a second. With the laser on it's only sent now and then.
  const whole = !show.laser || Date.now() - inkAt < 1500 || Date.now() % 3000 < 400;
  return {
    step: show.player.step, ...(show.blanked ? { blank: show.blanked } : {}),
    ...(show.laser ? { laser: { x: Math.round(show.laser[0]), y: Math.round(show.laser[1]) } } : {}),
    ...(whole ? { ink: show.strokes().slice(-300) } : {}),
  };
}

type Presenting = { did: string; name: string; slide: string; showing: Showing; gone?: number; hidden?: boolean };

export function createFollowing({ mount, deck, url }: {
  // The buttons go in here, at its foot.
  mount: HTMLElement; deck: () => Deck; url: FileUrl;
}) {
  const all = new Map<string, Presenting>();
  const list = h('div', { class: 'deck-follow', role: 'status' });
  mount.append(list);
  let open: { id: string; show: Show } | undefined;

  const render = () => {
    list.replaceChildren(...[...all].filter(([id, one]) => one.name && !one.hidden && open?.id !== id).map(([id, one]) => h('div', { class: 'deck-follow__one', 'data-presenting': one.did },
      h('i', { class: 'fa-solid fa-display', 'aria-hidden': 'true' }), h('span', {}, `${one.name} is presenting`),
      h('button', { type: 'button', class: 'button button--primary', onclick: () => follow(id) }, 'Follow'),
      h('button', { type: 'button', class: 'deck-follow__close', 'aria-label': 'Not now', title: 'Not now', onclick: () => { one.hidden = true; render(); } }, h('i', { class: 'fa-solid fa-xmark', 'aria-hidden': 'true' })))));
  };
  const follow = (id: string) => {
    const one = all.get(id);
    if (!one || open) return;
    showOverPage(() => {
      const show = createShow({
        mount: document.body, deck: deck(), url, at: Math.max(0, deck().slides.findIndex((s) => s.id === one.slide)), following: one.name,
        onClose: () => { open = undefined; showOver(); render(); },
      });
      open = { id, show };
      show.follow(one.slide, one.showing);
    });
    render();
  };
  const end = (id: string) => {
    const one = all.get(id);
    if (!one) return;
    window.clearTimeout(one.gone);
    all.delete(id);
    if (open?.id === id) { open.show.close(); toast(`${one.name || 'They'} stopped presenting.`); }
    render();
  };

  return {
    moved({ id, did, ...rest }: Cursor<Place>) {
      const { slide, show } = placeFrom(rest);
      if (!show) { end(id); return; }
      const before = all.get(id);
      window.clearTimeout(before?.gone);
      const ink = show.ink ?? (before?.slide === slide ? before.showing.ink : undefined);
      const one: Presenting = { did, name: before?.name ?? '', hidden: before?.hidden, slide, showing: { ...show, ...(ink ? { ink } : {}) } };
      all.set(id, one);
      if (open?.id === id) open.show.follow(slide, one.showing);
      if (!before) void faceOf(did).then(({ name }) => { const now = all.get(id); if (now) { now.name = name; render(); } });
    },
    keep(ids: string[]) {
      for (const [id, one] of all) {
        if (ids.includes(id)) { window.clearTimeout(one.gone); one.gone = undefined; } else one.gone ??= window.setTimeout(() => end(id), GONE_MS);
      }
    },
  };
}
export type FollowingShow = ReturnType<typeof createFollowing>;
