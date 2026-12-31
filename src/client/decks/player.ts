import { clicksOf, lengthOf, type Play, startsHidden, tracksOf } from './animate.ts';
import type { Deck, Item, Slide } from './model.ts';
import { type FileUrl, fitText, renderSlide } from './render.ts';
import { runTransition } from './transitions.ts';

// Plays a presentation in an element: one slide at a time, with its transition,
// and its animations click by click. The full-screen show (show.ts), the
// editor's previews, the shared page and downloaded web pages are all this.

export type Place = { slide: number; step: number };
export type Player = ReturnType<typeof createPlayer>;

const calmly = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function createPlayer({ mount, deck: given, url, onChange, onEnd, onLink, hold = () => false }: {
  mount: HTMLElement; deck: Deck; url: FileUrl;
  onChange?: (place: Place) => void;
  // Past the last slide.
  onEnd?: () => void;
  // A link to somewhere outside the presentation.
  onLink?: (href: string) => void;
  // Whether going on by itself has to wait.
  hold?: () => boolean;
}) {
  let deck = given;
  const stage = document.createElement('div');
  stage.className = 'deck-stage';
  stage.style.cssText = 'position:absolute;transform-origin:0 0;overflow:hidden;contain:layout paint';
  mount.append(stage);
  // Drawings made while presenting stay over their slide (show.ts).
  const over = document.createElement('div');
  over.style.cssText = 'position:absolute;inset:0;z-index:5;pointer-events:none';

  let index = -1;
  let step = 0;
  let current: HTMLElement | undefined;
  let clicks: Play[][] = [];
  // What each click so far has set going, to be able to take it back.
  let running: Animation[][] = [];
  let moving: { finish: () => void } | undefined;
  let timer: number | undefined;
  let scale = 1;
  let gone = false;

  const slides = () => deck.slides;
  const slide = (): Slide | undefined => deck.slides[index];
  const context = (number: number) => ({ deck, url, mode: 'play' as const, number });

  const resize = () => {
    const { w, h } = deck.size;
    scale = Math.min(mount.clientWidth / w, mount.clientHeight / h) || 1;
    stage.style.width = `${w}px`;
    stage.style.height = `${h}px`;
    stage.style.left = `${(mount.clientWidth - w * scale) / 2}px`;
    stage.style.top = `${(mount.clientHeight - h * scale) / 2}px`;
    stage.style.transform = `scale(${scale})`;
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(mount);
  resize();

  // --- One slide's animations ---
  const targetOf = (root: HTMLElement, { anim, para }: { anim: { item: string }; para?: number }) => {
    const element = root.querySelector<HTMLElement>(`.ds-layer--own > [data-id="${CSS.escape(anim.item)}"]`);
    return para === undefined ? element : element?.querySelectorAll<HTMLElement>('.ds-para')[para] ?? null;
  };
  const start = (plays: Play[], root = current): Animation[] => {
    if (!root) return [];
    const items = new Map((slide()?.items ?? []).map((item) => [item.id, item]));
    const calm = calmly();
    return plays.flatMap((play) => {
      const element = targetOf(root, play);
      const item = items.get(play.anim.item);
      if (!element || !item || typeof element.animate !== 'function') return [];
      const { anim } = play;
      const instant = ['appear', 'disappear'].includes(anim.effect);
      const box = placed(element, item);
      return tracksOf(anim, { ...box, page: deck.size }, calm).map(({ frames, easing, composite }) => element.animate(frames, {
        duration: instant ? 1 : Math.max(1, anim.ms), delay: play.at, iterations: anim.repeat ?? 1, fill: anim.cls === 'in' ? 'both' : 'forwards', easing: easing ?? 'linear', ...(composite ? { composite } : {}),
      }));
    });
  };
  const placed = (element: HTMLElement, item: Item) => ({ x: element.offsetLeft || item.x, y: element.offsetTop || item.y, w: element.offsetWidth || item.w, h: element.offsetHeight || item.h });
  const finish = (animations: Animation[]) => { for (const animation of animations) { try { animation.finish(); } catch { animation.cancel(); } } };
  const cancel = (animations: Animation[]) => { for (const animation of animations) animation.cancel(); };

  // --- Going on by itself ---
  const schedule = () => {
    window.clearTimeout(timer);
    const after = slide()?.transition?.advance;
    if (after === undefined || step < clicks.length || gone) return;
    const plays = step ? clicks[step - 1] : clicksOf(slide()!).auto;
    const wait = () => { timer = window.setTimeout(() => { if (hold()) { wait(); return; } next(); }, lengthOf(plays) + after); };
    wait();
  };

  const media = (root: HTMLElement | undefined, play: boolean) => root?.querySelectorAll<HTMLMediaElement>('[data-media]').forEach((element) => {
    if (!play) { element.pause(); return; }
    // Blocked until the page has been clicked: then it's there to press.
    if (element.dataset.auto !== undefined) void element.play().catch(() => {});
  });

  // --- Slides ---
  const show = (to: number, { at = 0, still = false }: { at?: number; still?: boolean } = {}) => {
    const target = deck.slides[to];
    if (!target) return;
    moving?.finish();
    window.clearTimeout(timer);
    const before = current;
    const from = slide();
    media(before, false);
    index = to;
    const element = renderSlide(context(to + 1), target);
    element.style.position = 'absolute';
    element.style.inset = '0';
    element.style.zIndex = '1';
    stage.append(element);
    fitText(element);
    for (const { item, para } of startsHidden(target)) { const hidden = targetOf(element, { anim: { item }, para }); if (hidden) hidden.style.visibility = 'hidden'; }
    current = element;
    const { auto, clicks: all } = clicksOf(target);
    clicks = all;
    step = Math.min(at, clicks.length);
    running = [];
    const settle = () => {
      moving = undefined;
      before?.remove();
      element.style.zIndex = '';
      element.append(over);
      const first = start(auto);
      running = [first, ...clicks.slice(0, step).map((plays) => start(plays))];
      if (still || step) finish(running.flat());
      media(element, true);
      schedule();
    };
    if (before && from && !still) {
      const run = runTransition({ stage, from: before, to: element, ctx: context(to + 1), slides: { from, to: target }, transition: target.transition, calm: calmly(), done: settle });
      if (current === element && !element.contains(over)) moving = run;
    } else settle();
    onChange?.({ slide: index, step });
  };
  const shown = (from: number, by: 1 | -1) => { for (let i = from + by; i >= 0 && i < deck.slides.length; i += by) if (!deck.slides[i].hidden) return i; return undefined; };

  const next = () => {
    if (gone) return;
    if (moving) { moving.finish(); return; }
    if (step < clicks.length) {
      // Whatever is still running from the click before is done with first.
      finish(running[step] ?? []);
      step += 1;
      running[step] = start(clicks[step - 1]);
      schedule();
      onChange?.({ slide: index, step });
      return;
    }
    const to = shown(index, 1) ?? (deck.loop ? shown(-1, 1) : undefined);
    if (to === undefined) { window.clearTimeout(timer); onEnd?.(); } else show(to);
  };
  const back = () => {
    if (gone) return;
    if (moving) moving.finish();
    if (step) {
      cancel(running[step] ?? []);
      running.length = step;
      step -= 1;
      window.clearTimeout(timer);
      onChange?.({ slide: index, step });
      return;
    }
    const to = shown(index, -1);
    if (to !== undefined) show(to, { at: clicksOf(deck.slides[to]).clicks.length, still: true });
  };
  const follow = (href: string) => {
    if (!href.startsWith('#')) { if (onLink) onLink(href); else window.open(href, '_blank', 'noopener,noreferrer'); return; }
    const to = href.slice(1);
    if (to === 'next') { const n = shown(index, 1); if (n !== undefined) show(n); else onEnd?.(); } else if (to === 'prev') { const n = shown(index, -1); if (n !== undefined) show(n); } else if (to === 'first') show(shown(-1, 1) ?? 0); else if (to === 'last') show(shown(deck.slides.length, -1) ?? deck.slides.length - 1); else if (to === 'end') onEnd?.(); else {
      const n = deck.slides.findIndex((s) => `slide:${s.id}` === to);
      if (n >= 0) show(n);
    }
  };

  // A click on something with a link, or on a video, is for that.
  const pressed = (event: Event): boolean => {
    const target = event.target as Element | null;
    if (!target?.closest) return false;
    const link = target.closest<HTMLElement>('[data-link]')?.dataset.link;
    if (link) { event.preventDefault(); follow(link); return true; }
    const video = target.closest<HTMLElement>('[data-youtube]');
    if (video) {
      const id = video.dataset.youtube!;
      const item = slide()?.items.find((i) => i.id === video.dataset.id);
      const from = item?.type === 'media' ? Math.round((item.from ?? 0) / 1000) : 0;
      const frame = document.createElement('iframe');
      frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1${from ? `&start=${from}` : ''}`;
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.title = 'YouTube video';
      frame.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0';
      video.replaceChildren(frame);
      delete video.dataset.youtube;
      return true;
    }
    return Boolean(target.closest('[data-media], iframe'));
  };

  return {
    stage, over, show, next, back, follow, pressed,
    get slide() { return index; },
    get step() { return step; },
    get steps() { return clicks.length; },
    get scale() { return scale; },
    get busy() { return Boolean(moving); },
    // Between slides, or with something on this one still being animated.
    get playing() { return Boolean(moving) || running.flat().some(({ playState }) => playState === 'running' || playState === 'paused'); },
    get deck() { return deck; },
    // The next click's slide and step, for the presenter's preview.
    coming: (): Place | undefined => { if (step < clicks.length) return { slide: index, step: step + 1 }; const to = shown(index, 1) ?? (deck.loop ? shown(-1, 1) : undefined); return to === undefined ? undefined : { slide: to, step: 0 }; },
    first: () => shown(-1, 1) ?? 0,
    last: () => shown(slides().length, -1) ?? slides().length - 1,
    // Everything on this slide again, from its transition on.
    replay: () => { const was = index; const from = shown(was, -1); if (from !== undefined && current) { current.remove(); current = undefined; show(from, { still: true, at: 999 }); } show(was); },
    use: (next_: Deck) => { deck = next_; resize(); },
    resize,
    pause: () => { window.clearTimeout(timer); media(current, false); },
    destroy: () => { gone = true; window.clearTimeout(timer); moving?.finish(); cancel(running.flat()); media(current, false); watcher.disconnect(); stage.remove(); },
  };
}
