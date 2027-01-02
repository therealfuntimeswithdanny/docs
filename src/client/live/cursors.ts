import type { HideCursors } from '../../shared/features.ts';
import { toast } from '../dialog.ts';
import { changeSettings, currentSettings } from '../features.ts';
import { popover } from '../organize.ts';
import type { DocsStore } from '../store.ts';
import { colorOf, faceOf } from './presence.ts';
import { onPage, pageLife } from '../pageLife.ts';

// Everyone's mouse pointers, over a file that's edited together, and the button
// that hides them. Where a pointer is in the file, whatever the size of the
// window, is up to each editor (forms/pointers.ts, docPointers.ts and so on);
// drawing it, and whether to, is the same everywhere.
//
// Only pointers are hidden: text cursors and selected cells stay, or two
// people would write over each other.

// What's been switched here, which holds even if it can't be saved.
let here: Partial<Record<HideCursors, boolean>> = {};
const hidden = (key: HideCursors) => here[key] ?? currentSettings()[key];
export const othersShown = () => !hidden('hideCursors');
export const mineShown = () => !hidden('hideMyCursor');
const listeners = new Set<() => void>();
export const onCursorsChanged = (listener: () => void) => { listeners.add(listener); pageLife().onEnd(() => listeners.delete(listener)); };

const hide = (store: DocsStore, key: HideCursors, on: boolean) => {
  here = { ...here, [key]: on };
  for (const listener of listeners) listener();
  return changeSettings(store, (settings) => ({ ...settings, [key]: on }));
};

// AT Forms kept this in the browser before.
const OLD_KEY = 'docs:hide-my-pointer';
function adoptOld(store: DocsStore) {
  try {
    if (localStorage.getItem(OLD_KEY) !== '1') return;
    void hide(store, 'hideMyCursor', true).then(() => localStorage.removeItem(OLD_KEY)).catch(() => { /* next time */ });
  } catch { /* nothing kept, then */ }
}

export type ViewersSwitch = { on: () => boolean; set: (on: boolean) => Promise<void>; inGroup: boolean };

// The button beside everyone's faces. `mine`: you edit too, so others can see
// yours. `viewers`: it's your file, so you say what people who only read it see.
export function cursorsButton({ store, mine, viewers }: { store: DocsStore; mine: boolean; viewers?: ViewersSwitch }): HTMLButtonElement {
  if (mine) adoptOld(store);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'live-cursors-button';
  button.dataset.cursors = '';
  button.title = 'Mouse pointers';
  button.setAttribute('aria-label', 'Mouse pointers');
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = '<i class="fa-solid fa-arrow-pointer" aria-hidden="true"></i>';
  const look = () => { button.classList.toggle('is-off', !othersShown() || (mine && !mineShown())); };
  onCursorsChanged(look);
  look();
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-expanded') === 'true') { popover(button, '').close(); return; }
    const { panel } = popover(button, 'Mouse pointers');
    panel.classList.add('live-cursors');
    const add = (name: string, label: string, hint: string, on: () => boolean, set: (next: boolean) => Promise<unknown>) => {
      const row = document.createElement('label');
      row.className = 'form-switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.dataset.cursorsSwitch = name;
      input.checked = on();
      const text = document.createElement('span');
      text.className = 'form-switch__text';
      const title = document.createElement('strong');
      title.textContent = label;
      const small = document.createElement('small');
      small.textContent = hint;
      text.append(title, small);
      row.append(input, text);
      input.addEventListener('change', () => { void set(input.checked).catch(() => { input.checked = on(); toast('That couldn’t be saved, so it only counts until you leave this page.'); }); });
      panel.append(row);
      return input;
    };
    const first = add('others', 'Show other people’s pointers', 'Where their mouse is, as they move it.', othersShown, (on) => hide(store, 'hideCursors', !on));
    if (mine) add('mine', 'Show my pointer to others', 'When this is off, they still see where you write.', mineShown, (on) => hide(store, 'hideMyCursor', !on));
    if (viewers) add('viewers', 'Let viewers see pointers', viewers.inGroup ? 'For people who can only read. In every file of this group.' : 'For people who can only read this file.', viewers.on, viewers.set);
    first.focus({ preventScroll: true });
  });
  return button;
}

// --- Drawing them ---
type Arrow = { did: string; element: HTMLElement; name: string; tag: HTMLElement; words: string; there: boolean; timer?: number };
// `left`: there's no room for the name on the other side.
export type Spot = { x: number; y: number; left?: boolean };

export class Arrows {
  private readonly arrows = new Map<string, Arrow>();
  readonly layer: HTMLElement;
  // `redraw`: puts all of them where they are again.
  constructor(layer: HTMLElement, redraw: () => void) {
    this.layer = layer;
    onCursorsChanged(redraw);
  }

  // Where someone's is in the layer, in pixels, or nowhere. `words`: what it
  // says after their name.
  put(id: string, did: string, at: Spot | undefined, words = '') {
    let arrow = this.arrows.get(id);
    if (!arrow) {
      if (!at) return;
      const element = document.createElement('div');
      element.className = 'live-pointer';
      element.dataset.pointer = did;
      element.style.setProperty('--live', colorOf(did));
      element.innerHTML = '<svg width="18" height="20" viewBox="0 0 18 20"><path d="M2 2l5.4 15.2 2.5-6.3 6.3-2.4z"/></svg><span class="live-pointer__name"></span>';
      this.layer.append(element);
      const made: Arrow = { did, element, name: '', tag: element.querySelector('span')!, words, there: false };
      this.arrows.set(id, made);
      void faceOf(did).then(({ name }) => { made.name = name; this.label(made); });
      arrow = made;
    }
    const { element } = arrow;
    const shown = at && othersShown() ? at : undefined;
    arrow.words = words;
    this.label(arrow);
    // Coming back, it appears where it is, and doesn't fly in from where it was.
    element.classList.toggle('is-new', !arrow.there);
    arrow.there = Boolean(shown);
    element.hidden = !shown;
    if (!shown) return;
    const wide = this.layer.clientWidth;
    element.style.transform = `translate(${shown.x}px, ${shown.y}px)`;
    // Names near the edge go to the other side, so they can be read.
    element.classList.toggle('is-left', shown.left ?? shown.x > wide - 140);
  }
  private label({ tag, name, words }: Arrow) { tag.textContent = name && words ? `${name} ${words}` : name; }

  // It moved: its name shows, until it has stayed still for a while.
  stir(id: string) {
    const arrow = this.arrows.get(id);
    if (!arrow) return;
    arrow.element.classList.remove('is-still');
    window.clearTimeout(arrow.timer);
    arrow.timer = window.setTimeout(() => arrow.element.classList.add('is-still'), 4000);
  }
  keep(ids: string[]) {
    for (const [id, arrow] of this.arrows) if (!ids.includes(id)) { window.clearTimeout(arrow.timer); arrow.element.remove(); this.arrows.delete(id); }
  }
}

// Your own mouse: where it is on the screen, or nowhere when it's on something
// that isn't the file. `inside` says whether that's so.
export function watchMouse(inside: (over: Element) => boolean, moved: () => void): () => { x: number; y: number } | undefined {
  let mouse: { x: number; y: number } | undefined;
  const leave = () => { if (mouse) { mouse = undefined; moved(); } };
  onPage(document, 'pointermove', (event) => {
    // A finger is only there while it touches, and is mostly scrolling.
    if (event.pointerType === 'touch' || !(event.target instanceof Element) || !(event.buttons || inside(event.target))) { leave(); return; }
    mouse = { x: event.clientX, y: event.clientY };
    moved();
  }, true);
  onPage(document.documentElement, 'pointerleave', leave);
  onPage(document, 'visibilitychange', () => { if (document.hidden) leave(); });
  // The file moves under a mouse that doesn't.
  onPage(document, 'scroll', () => { if (mouse) moved(); }, { passive: true, capture: true });
  onCursorsChanged(moved);
  return () => (mineShown() ? mouse : undefined);
}

// Numbers from someone else's page.
export const within = (value: unknown, least: number, most: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : 0);
export const round = (value: number) => Math.round(value * 1000) / 1000;
