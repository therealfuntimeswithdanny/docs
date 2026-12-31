// Runs in every page of the videos, before the app does. `filmClock` can hold
// the page's own time still and move it on by hand, for what the app animates
// (see `play` in film.mjs), and `filmSeen` counts changes to the page, to know
// that something from someone else has arrived (mates.mjs).
export function filmClock() {
  if (window.filmClock) return;
  const [frame, cancel, now] = [window.requestAnimationFrame.bind(window), window.cancelAnimationFrame.bind(window), performance.now.bind(performance)];
  let held = false;
  let time = 0;
  // How far the page's time is from the real one, after being held.
  let behind = 0;
  let last = 1e9;
  const waiting = new Map();
  const mine = new WeakSet();
  window.requestAnimationFrame = (run) => { if (!held) return frame(run); last += 1; waiting.set(last, run); return last; };
  window.cancelAnimationFrame = (id) => { if (!waiting.delete(id)) cancel(id); };
  performance.now = () => (held ? time : now() - behind);
  const moving = () => document.getAnimations().filter(({ playState }) => playState === 'running' || playState === 'paused');
  const take = (one, at) => { one.pause(); if (at !== undefined) one.currentTime = at; mine.add(one); };
  const { animate } = Element.prototype;
  Element.prototype.animate = function (...given) {
    const one = animate.apply(this, given);
    if (held) take(one, 0);
    return one;
  };
  window.filmClock = {
    hold() {
      if (held) return;
      time = now() - behind;
      held = true;
      for (const one of moving()) if (one.playState === 'running') take(one);
    },
    step(ms) {
      time += ms;
      for (const one of moving()) {
        // Styles start some by themselves, since the last step.
        if (!mine.has(one)) take(one, 0);
        const end = one.effect.getComputedTiming().endTime;
        const next = Number(one.currentTime) + ms;
        if (next >= end) one.finish(); else one.currentTime = next;
      }
      const due = [...waiting.values()];
      waiting.clear();
      for (const run of due) run(time);
    },
    release() {
      if (!held) return;
      behind = now() - time;
      held = false;
      for (const one of moving()) if (mine.has(one)) one.play();
      for (const run of waiting.values()) frame(run);
      waiting.clear();
    },
  };
  window.filmSeen = 0;
  new MutationObserver(() => { window.filmSeen += 1; }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
}
