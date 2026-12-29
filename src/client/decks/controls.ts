import { type Color, colorIn, contrast, type Theme, THEME_COLORS, type ThemeColor } from './model.ts';

// The fields of the side panel and the color menu, as small functions that make
// elements: a panel is written as a list of them.

export type Child = Node | string | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') element.addEventListener(key.slice(2), value as EventListener);
    else if (key === 'value') (element as unknown as HTMLInputElement).value = String(value);
    else element.setAttribute(key, value === true ? '' : String(value));
  }
  element.append(...children.filter((child): child is Node | string => child !== undefined && child !== false));
  return element;
}
export const faIcon = (name: string) => h('i', { class: name.includes(' ') ? name : `fa-solid ${name}`, 'aria-hidden': 'true' });

let labels = 0;
export const section = (title: string, ...children: Child[]) => h('section', { class: 'deck-section' }, title ? h('h3', {}, title) : undefined, ...children);
export const row = (label: string, ...controls: Child[]) => {
  const id = `deck-field-${labels += 1}`;
  const field = controls.find((c): c is HTMLElement => c instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(c.tagName));
  if (field) field.id = id;
  return h('div', { class: 'deck-row' }, field ? h('label', { for: id }, label) : h('span', { class: 'deck-row__label' }, label), h('span', { class: 'deck-row__controls' }, ...controls));
};
export const button = (label: string, run: () => void, { icon, primary, danger, title, disabled }: { icon?: string; primary?: boolean; danger?: boolean; title?: string; disabled?: boolean } = {}) =>
  h('button', { type: 'button', class: `button deck-button${primary ? ' button--primary' : ''}${danger ? ' button--danger' : ''}`, onclick: run, title, disabled }, icon ? faIcon(icon) : undefined, label);
export const iconButton = (label: string, icon: string, run: (event: MouseEvent) => void, { pressed, disabled }: { pressed?: boolean; disabled?: boolean } = {}) =>
  h('button', { type: 'button', class: 'deck-icon', title: label, 'aria-label': label, 'aria-pressed': pressed === undefined ? undefined : String(pressed), disabled, onclick: run }, faIcon(icon));

// A number as someone sees it. `scale` is how many of ours make one of theirs.
export function number(value: number | undefined, change: (value: number) => void, { min = -100000, max = 100000, step = 1, scale = 1, unit = '', label, places = 0 }: { min?: number; max?: number; step?: number; scale?: number; unit?: string; label?: string; places?: number } = {}) {
  const shown = (v: number | undefined) => (v === undefined ? '' : String(Number((v / scale).toFixed(places))));
  const input = h('input', { type: 'number', class: 'deck-number', value: shown(value), min, max, step, 'aria-label': label, title: unit || undefined });
  input.addEventListener('change', () => {
    const n = Number(input.value);
    if (input.value === '' || !Number.isFinite(n)) { input.value = shown(value); return; }
    change(Math.round(Math.min(max, Math.max(min, n)) * scale));
  });
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') input.blur(); });
  return unit ? h('span', { class: 'deck-unit' }, input, h('span', { 'aria-hidden': 'true' }, unit)) : input;
}
export const select = <T extends string>(value: T | undefined, options: ReadonlyArray<readonly [T, string]>, change: (value: T) => void, label?: string) => {
  const element = h('select', { class: 'deck-select', 'aria-label': label }, value === undefined ? h('option', { value: '', selected: true }, '') : undefined, ...options.map(([id, name]) => h('option', { value: id, selected: id === value }, name)));
  element.addEventListener('change', () => { if (element.value) change(element.value as T); });
  return element;
};
export const check = (label: string, value: boolean, change: (value: boolean) => void) => h('label', { class: 'deck-check' }, h('input', { type: 'checkbox', checked: value, onchange: (event: Event) => change((event.target as HTMLInputElement).checked) }), label);
export const text = (value: string, change: (value: string) => void, { placeholder, label, lines }: { placeholder?: string; label?: string; lines?: number } = {}) => {
  const element = lines ? h('textarea', { class: 'deck-text', rows: lines, placeholder, 'aria-label': label }) : h('input', { type: 'text', class: 'deck-text', placeholder, 'aria-label': label });
  element.value = value;
  element.addEventListener('change', () => change(element.value));
  return element;
};
export const slider = (value: number, change: (value: number) => void, { min = 0, max = 100, label }: { min?: number; max?: number; label?: string } = {}) => {
  const element = h('input', { type: 'range', class: 'deck-slider', min, max, value, 'aria-label': label });
  element.addEventListener('input', () => change(Number(element.value)));
  return element;
};
export const segments = <T extends string>(label: string, value: T | undefined, options: ReadonlyArray<readonly [T, string, string]>, change: (value: T) => void) =>
  h('span', { class: 'deck-segments', role: 'group', 'aria-label': label }, ...options.map(([id, name, icon]) => iconButton(name, icon, () => change(id), { pressed: id === value })));

// --- Menus that open under a button ---
let closeOpen: (() => void) | undefined;
export const closePopover = () => closeOpen?.();
export function popover(anchor: HTMLElement | DOMRect, content: HTMLElement, { label, onClose }: { label: string; onClose?: () => void }): () => void {
  closeOpen?.();
  const panel = h('div', { class: 'deck-popover', role: 'dialog', 'aria-label': label }, content);
  document.body.append(panel);
  const at = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor;
  panel.style.left = `${Math.max(6, Math.min(at.left, window.innerWidth - panel.offsetWidth - 6))}px`;
  const below = window.innerHeight - at.bottom - 8;
  panel.style.top = below >= panel.offsetHeight || below > at.top ? `${at.bottom + 4}px` : `${Math.max(6, at.top - panel.offsetHeight - 4)}px`;
  panel.style.maxHeight = `${Math.max(180, below >= panel.offsetHeight || below > at.top ? below : at.top - 10)}px`;
  const close = () => {
    if (closeOpen !== close) return;
    closeOpen = undefined;
    panel.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
    if (anchor instanceof HTMLElement) anchor.setAttribute('aria-expanded', 'false');
    onClose?.();
  };
  const outside = (event: Event) => { const target = event.target as Node; if (!panel.contains(target) && !(anchor instanceof HTMLElement && anchor.contains(target))) close(); };
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); if (anchor instanceof HTMLElement) anchor.focus(); return; }
    if (!panel.contains(document.activeElement) || !event.key.startsWith('Arrow') || (document.activeElement as HTMLElement).matches('input, select, textarea')) return;
    const all = [...panel.querySelectorAll<HTMLElement>('button:not([disabled])')];
    const now = all.indexOf(document.activeElement as HTMLElement);
    const wide = Math.max(1, all.filter((b) => b.offsetTop === all[now]?.offsetTop).length);
    const to = now + { ArrowRight: 1, ArrowLeft: -1, ArrowDown: wide, ArrowUp: -wide }[event.key]!;
    event.preventDefault();
    all[Math.min(all.length - 1, Math.max(0, to))]?.focus();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', key, true);
  if (anchor instanceof HTMLElement) anchor.setAttribute('aria-expanded', 'true');
  closeOpen = close;
  panel.querySelector<HTMLElement>('[aria-pressed="true"], button, input')?.focus({ preventScroll: true });
  return close;
}

export const COLOR_NAMES: Record<ThemeColor, string> = { bg: 'Background', text: 'Text', bg2: 'Soft background', text2: 'Soft text', a1: 'Accent 1', a2: 'Accent 2', a3: 'Accent 3', a4: 'Accent 4', a5: 'Accent 5', a6: 'Accent 6', link: 'Link' };
const PLAIN = ['#000000', '#434343', '#666666', '#999999', '#cccccc', '#efefef', '#ffffff', '#b3261e', '#e5383b', '#f3722c', '#ffb703', '#ffe066', '#90be6d', '#2a9d5c', '#0a7d8c', '#4cc9f0', '#3a86ff', '#1d3a8a', '#7b4fc9', '#c77dff', '#e0569b', '#8d5a3b'];

export function openColors(anchor: HTMLElement, theme: Theme, value: Color | undefined, pick: (color: Color | undefined) => void, { none, label = 'Color' }: { none?: string; label?: string } = {}) {
  let close = () => {};
  const swatch = (color: Color, name: string) => h('button', {
    type: 'button', class: 'deck-swatch', style: `--swatch:${colorIn(theme, color)}`, title: name, 'aria-label': name, 'aria-pressed': String(color === value), onclick: () => { close(); pick(color); },
  });
  const own = h('input', { type: 'color', value: value ? colorIn(theme, value) : '#000000', 'aria-label': 'Custom color' });
  // Chosen once the color window is done, not at every step.
  own.addEventListener('change', () => { close(); pick(own.value); });
  const body = h('div', { class: 'deck-colors' },
    none ? h('button', { type: 'button', class: 'deck-colors__none', 'aria-pressed': String(value === undefined), onclick: () => { close(); pick(undefined); } }, faIcon('fa-ban'), none) : undefined,
    h('p', {}, 'Theme'), h('div', { class: 'deck-colors__grid', role: 'group', 'aria-label': 'Theme colors' }, ...THEME_COLORS.map((color) => swatch(color, COLOR_NAMES[color]))),
    h('p', {}, 'Other'), h('div', { class: 'deck-colors__grid', role: 'group', 'aria-label': 'Other colors' }, ...PLAIN.map((color) => swatch(color, color))),
    h('label', { class: 'deck-colors__own' }, own, 'Custom…'));
  close = popover(anchor, body, { label });
}
export const color = (theme: Theme, value: Color | undefined, pick: (color: Color | undefined) => void, { none, label }: { none?: string; label: string }) => {
  const shown = value ? colorIn(theme, value) : undefined;
  const element = h('button', { type: 'button', class: `deck-color${shown ? '' : ' is-none'}`, style: shown ? `--swatch:${shown}` : undefined, title: label, 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, h('span', {}), faIcon('fa-caret-down'));
  element.addEventListener('click', () => { if (element.getAttribute('aria-expanded') === 'true') closePopover(); else openColors(element, theme, value, pick, { none, label }); });
  return element;
};
// Whether text this color can be read there.
export const poorContrast = (theme: Theme, ink: Color, ground: Color) => contrast(colorIn(theme, ink), colorIn(theme, ground)) < 3;
