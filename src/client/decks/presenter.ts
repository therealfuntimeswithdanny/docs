import { inkItem, newInkLayer, type Point, startInk } from './drawing.ts';
import { strokePath } from './geom.ts';
import { colorIn, pointsOf } from './model.ts';
import { createPlayer } from './player.ts';
import type { FileUrl } from './render.ts';
import type { Show, ShowTool } from './show.ts';
import { pageLife } from '../pageLife.ts';

// Presenter view: a second window with the slide being shown, what comes next,
// the speaker notes, a timer, and the pointer and pens. The page that opened
// it does all the work, since a window like this has no script of its own.

const CSS = `
*{box-sizing:border-box}
body{margin:0;height:100vh;display:grid;grid-template:auto minmax(0,1fr) auto/minmax(0,1.6fr) minmax(280px,1fr);gap:16px;padding:16px;background:#16181d;color:#f1f3f6;font:15px/1.5 system-ui,sans-serif}
header{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px}
.clock{font-size:26px;font-variant-numeric:tabular-nums;font-weight:600}
.now{margin-left:auto;color:#aab1bd;font-variant-numeric:tabular-nums}
button{font:inherit;color:inherit;background:#2a2e37;border:1px solid #3a404c;border-radius:8px;padding:6px 12px;min-height:36px;cursor:pointer}
button:hover{background:#353b46}
button[aria-pressed=true]{background:#f1f3f6;color:#16181d}
button:focus-visible{outline:2px solid #7fb2ff;outline-offset:2px}
.view{position:relative;background:#000;border-radius:6px;overflow:hidden;min-height:0}
.side{display:grid;grid-template-rows:minmax(0,2fr) auto minmax(0,3fr);gap:10px;min-height:0}
h2{margin:0;font-size:13px;font-weight:600;color:#aab1bd}
.head{display:flex;align-items:center;gap:8px}
.head h2{flex:1}
.head button{padding:0 10px;min-height:28px}
.notes{overflow:auto;white-space:pre-wrap;overflow-wrap:break-word;font-size:18px}
.notes.is-empty{color:#8b93a1}
footer{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.count{min-width:84px;text-align:center;font-variant-numeric:tabular-nums}
.end{position:absolute;inset:0;display:grid;place-items:center;color:#aab1bd}
.end[hidden]{display:none}
.tip{margin-left:auto;color:#8b93a1;font-size:13px}
@media (max-width:760px){body{grid-template:auto minmax(0,1fr) minmax(0,1fr) auto/1fr}.tip{display:none}}
`;

// False when the browser didn't let it open.
export function openPresenter(show: Show, url: FileUrl): boolean {
  const popup = window.open('', 'at-deck-presenter', 'popup,width=1100,height=720');
  if (!popup) return false;
  const doc = popup.document;
  // Without this it would lay out pages as the oldest browsers did.
  doc.open();
  doc.write('<!DOCTYPE html><html><head></head><body></body></html>');
  doc.close();
  doc.title = 'Presenter view – AT Deck';
  doc.documentElement.lang = 'en';
  doc.head.replaceChildren();
  const style = doc.createElement('style');
  style.textContent = CSS;
  // The slides' own fonts.
  doc.head.append(style, ...[...document.querySelectorAll('link[rel="stylesheet"][href*="fonts.googleapis.com"], style[data-fonts]')].map((link) => doc.importNode(link, true)));
  const TOOLS: Array<[ShowTool, string]> = [['laser', 'Laser'], ['pen', 'Pen'], ['marker', 'Highlighter'], ['eraser', 'Eraser']];
  doc.body.innerHTML = `<header><span class="clock" role="timer" data-clock>0:00</span><button data-do="pause">Pause</button><button data-do="reset">Reset</button><span class="now" data-now></span></header>
    <div class="view" data-current></div>
    <div class="side"><div style="display:grid;grid-template-rows:auto minmax(0,1fr);gap:8px;min-height:0"><h2>Next</h2><div class="view" data-next><div class="end" data-end hidden>End of the presentation</div></div></div>
      <div class="head"><h2>Notes</h2><button data-do="smaller" aria-label="Smaller notes">A−</button><button data-do="larger" aria-label="Larger notes">A+</button></div>
      <div class="notes" data-notes tabindex="0"></div></div>
    <footer><button data-do="back">← Back</button><span class="count" data-count></span><button data-do="next">Next →</button>${TOOLS.map(([id, name]) => `<button data-tool="${id}" aria-pressed="false">${name}</button>`).join('')}<button data-do="black" aria-pressed="false">Black</button><button data-do="end">End show</button><span class="tip">Put the slide show on the big screen, then press F there.</span></footer>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => doc.querySelector<T>(selector)!;
  const { player } = show;
  const current = createPlayer({ mount: $('[data-current]'), deck: player.deck, url, hold: () => true });
  const next = createPlayer({ mount: $('[data-next]'), deck: player.deck, url, hold: () => true });
  $('[data-next]').append($('[data-end]'));
  // Only looked at here: videos play in the show.
  for (const view of [current, next]) view.stage.style.pointerEvents = 'none';
  const layer = newInkLayer(player.deck.size.w, player.deck.size.h);
  current.over.append(layer);

  let shown = '';
  const follow = () => {
    if (popup.closed) return;
    if (show.closed) { popup.close(); return; }
    const here = `${player.slide}:${player.step}`;
    if (here !== shown) {
      shown = here;
      current.show(player.slide, { at: player.step, still: true });
      const to = player.coming();
      $('[data-end]').hidden = Boolean(to);
      next.stage.style.visibility = to ? 'visible' : 'hidden';
      if (to) next.show(to.slide, { at: to.step, still: true });
      for (const media of doc.querySelectorAll<HTMLMediaElement>('[data-media]')) { media.muted = true; media.pause(); media.removeAttribute('data-auto'); }
      const notes = $('[data-notes]');
      const text = player.deck.slides[player.slide]?.notes ?? '';
      notes.textContent = text || 'No notes for this slide.';
      notes.classList.toggle('is-empty', !text);
      notes.scrollTop = 0;
      $('[data-count]').textContent = `Slide ${player.slide + 1} of ${player.deck.slides.length}`;
    }
    layer.innerHTML = show.strokes().map((item) => `<path transform="translate(${item.x} ${item.y})" d="${strokePath(pointsOf(item.pts), item.w / item.vw, item.h / item.vh)}" fill="none" stroke="${colorIn(player.deck.theme, item.line.color)}" stroke-width="${item.line.w}" stroke-linecap="round"${item.marker ? ' stroke-opacity="0.42"' : ''}/>`).join('');
    for (const button of doc.querySelectorAll<HTMLElement>('[data-tool]')) button.setAttribute('aria-pressed', String(button.dataset.tool === show.tool));
    $('[data-do="black"]').setAttribute('aria-pressed', String(show.blanked === 'black'));
  };

  // Words that are made to fit are measured again once their fonts are here.
  void Promise.all([...doc.querySelectorAll<HTMLLinkElement>('link')].map((link) => (link.sheet ? undefined : new Promise((done) => { link.onload = done; link.onerror = done; })))).then(() => doc.fonts.ready).then(() => { if (!popup.closed) { shown = ''; follow(); } });

  // --- Time ---
  let spent = 0;
  let since: number | undefined = Date.now();
  const clock = () => {
    const seconds = Math.floor((spent + (since ? Date.now() - since : 0)) / 1000);
    $('[data-clock]').textContent = `${seconds >= 3600 ? `${Math.floor(seconds / 3600)}:` : ''}${seconds >= 3600 ? String(Math.floor(seconds / 60) % 60).padStart(2, '0') : Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    $('[data-now]').textContent = new Date().toLocaleTimeString(undefined, { timeStyle: 'short' });
  };
  let words = 18;
  const act: Record<string, () => void> = {
    pause: () => { if (since) { spent += Date.now() - since; since = undefined; } else since = Date.now(); $('[data-do="pause"]').textContent = since ? 'Pause' : 'Resume'; clock(); },
    reset: () => { spent = 0; if (since) since = Date.now(); clock(); },
    smaller: () => { words = Math.max(12, words - 2); $('[data-notes]').style.fontSize = `${words}px`; }, larger: () => { words = Math.min(48, words + 2); $('[data-notes]').style.fontSize = `${words}px`; },
    back: () => show.run('back'), next: () => show.run('next'), black: () => show.setBlank('black'), end: () => show.close(),
  };
  doc.body.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('button');
    if (button?.dataset.do) act[button.dataset.do](); else if (button?.dataset.tool) show.setTool(button.dataset.tool as ShowTool);
  });
  popup.addEventListener('keydown', (event) => { if ((event.target as Element).closest?.('[data-notes]') && /^(Arrow(Up|Down)|Page|Home|End)/.test(event.key)) return; if (show.key(event)) event.preventDefault(); });

  // --- Pointing and drawing on the slide here shows on the big one ---
  const view = $('[data-current]');
  const toUnits = (event: { clientX: number; clientY: number }): Point => { const box = current.stage.getBoundingClientRect(); return [(event.clientX - box.left) / current.scale, (event.clientY - box.top) / current.scale]; };
  view.style.touchAction = 'none';
  view.addEventListener('pointermove', (event) => { if (show.tool === 'laser') show.point(toUnits(event)); });
  view.addEventListener('pointerleave', () => show.point());
  view.addEventListener('pointerdown', (event) => {
    const { tool, color } = show;
    if (tool === 'none') { show.run('next'); return; }
    if (tool === 'eraser') { const [x, y] = toUnits(event); const last = [...show.strokes()].reverse().find((item) => x >= item.x - 20 && x <= item.x + item.w + 20 && y >= item.y - 20 && y <= item.y + item.h + 20); if (last) show.setInk(show.strokes().filter((item) => item !== last)); return; }
    if (tool === 'laser') return;
    event.preventDefault();
    const pen = { color, w: tool === 'marker' ? 34 : 7, ...(tool === 'marker' ? { marker: true } : {}) };
    startInk(event, { layer, toUnits, scale: current.scale, ink: pen, color, onDone: (points) => show.setInk([...show.strokes(), inkItem(points, pen)]) });
  });

  const resize = () => { current.resize(); next.resize(); };
  popup.addEventListener('resize', resize);
  const stop = show.listen(follow);
  const timer = window.setInterval(() => { if (popup.closed || show.closed) { window.clearInterval(timer); stop(); current.destroy(); next.destroy(); if (!popup.closed) popup.close(); return; } clock(); }, 500);
  pageLife().onEnd(() => popup.close());
  clock();
  resize();
  follow();
  popup.focus();
  return true;
}
