import { CONDITIONS, type Listed } from './filters.ts';
import { type ColumnFilter, type FilterOp, MAX_FILTER_VALUES } from './model.ts';

// What opens from the button on a heading: sorting, a condition, and the values
// in the column to tick.

const SHOWN = 300;
export type FilterMenuHost = {
  at: DOMRect;
  heading: string;
  now: ColumnFilter;
  values: Listed[];
  sort: (ascending: boolean) => void;
  // Undefined asks nothing of the column any more.
  apply: (filter: ColumnFilter | undefined) => void;
  // As the person means it: a date in the order they type them.
  typed: (text: string) => string;
  closed: () => void;
};

let close: (() => void) | undefined;
export const closeFilterMenu = () => close?.();

const el = <K extends 'div' | 'button' | 'select' | 'option' | 'input' | 'p' | 'label' | 'span' | 'small'>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: Array<Node | string>): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  Object.assign(element, props);
  element.append(...inside);
  return element;
};

export function openFilterMenu({ at, heading, now, values, sort, apply, typed, closed }: FilterMenuHost) {
  close?.();
  const listed = new Set(values.map(({ text }) => text));
  const [hide, show] = [now.hide && new Set(now.hide), now.show && new Set(now.show)];
  const ticked = new Set(values.filter(({ text }) => !hide?.has(text) && (!show || show.has(text))).map(({ text }) => text));
  // Picking a few from none means those and nothing else, also of what's added
  // later. Taking some away leaves the rest, and what's added.
  let only = Boolean(now.show);

  const panel = el('div', { className: 'filter-menu' });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', `Filter ${heading}`);
  const button = (text: string, run: () => void, className = 'filter-menu__item') => { const made = el('button', { type: 'button', className, textContent: text }); made.addEventListener('click', run); return made; };

  const op = el('select', { className: 'filter-menu__input' }, el('option', { value: '', textContent: 'Any value' }), ...CONDITIONS.map(([value, label]) => el('option', { value, textContent: label })));
  op.setAttribute('aria-label', 'Condition');
  op.value = now.op ?? '';
  const operand = (value: string | undefined, label: string) => { const input = el('input', { type: 'text', className: 'filter-menu__input', value: value ?? '', placeholder: label, autocomplete: 'off', maxLength: 500 }); input.setAttribute('aria-label', label); return input; };
  const [a, b] = [operand(now.a, 'Value'), operand(now.b, 'And')];
  const fit = () => { a.hidden = !op.value || op.value === 'empty' || op.value === 'filled'; b.hidden = op.value !== 'between'; };
  op.addEventListener('change', () => { fit(); if (!a.hidden) a.focus(); });
  fit();

  const search = el('input', { type: 'search', className: 'filter-menu__input', placeholder: 'Search the values', autocomplete: 'off' });
  search.setAttribute('aria-label', 'Search the values');
  const list = el('div', { className: 'filter-menu__list' });
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Values to show');
  const note = el('p', { className: 'filter-menu__note' });
  note.setAttribute('role', 'status');
  const matching = () => { const q = search.value.trim().toLowerCase(); return q ? values.filter(({ text }) => text.toLowerCase().includes(q)) : values; };
  const draw = () => {
    const found = matching();
    list.replaceChildren(...found.slice(0, SHOWN).map(({ text, count }) => {
      const box = el('input', { type: 'checkbox', checked: ticked.has(text) });
      box.addEventListener('change', () => { if (box.checked) ticked.add(text); else ticked.delete(text); say(); });
      return el('label', { className: 'filter-menu__value' }, box, el('span', { textContent: text || '(Empty)', title: text }), el('small', { textContent: String(count) }));
    }));
    say();
  };
  const say = () => {
    const found = matching().length;
    note.textContent = !ticked.size ? 'Tick at least one value.' : !found ? 'Nothing matches that.' : found > SHOWN ? `The first ${SHOWN} of ${found.toLocaleString()}. Search to see others.` : '';
    done.disabled = !ticked.size && values.length > 0;
  };
  search.addEventListener('input', draw);
  const all = (on: boolean) => { const found = matching(); for (const { text } of found) if (on) ticked.add(text); else ticked.delete(text); if (found.length === values.length) only = !on; draw(); };

  const finish = () => {
    const rest = values.filter(({ text }) => !ticked.has(text)).map(({ text }) => text);
    // What isn't listed is in rows another column hides, and stays as it was.
    const hidden = [...rest, ...(now.hide ?? []).filter((text) => !listed.has(text))];
    const shown = [...ticked, ...(now.show ?? []).filter((text) => !listed.has(text))];
    const everything = !rest.length && !hidden.length && !(now.show && shown.length > ticked.size);
    const next: ColumnFilter = {};
    if (!everything) {
      const pick = only ? shown.length <= MAX_FILTER_VALUES || hidden.length > shown.length : hidden.length > MAX_FILTER_VALUES;
      if ((pick ? shown : hidden).length > MAX_FILTER_VALUES) { note.textContent = 'That\u2019s too many values to list. Use a condition instead.'; return; }
      if (pick) next.show = shown; else next.hide = hidden;
    }
    if (op.value) {
      if (!a.hidden && !a.value.trim()) { a.focus(); note.textContent = 'Type a value for the condition.'; return; }
      if (!b.hidden && !b.value.trim()) { b.focus(); note.textContent = 'Type both values.'; return; }
      next.op = op.value as FilterOp;
      if (!a.hidden) next.a = typed(a.value.trim());
      if (!b.hidden) next.b = typed(b.value.trim());
    }
    close?.();
    apply(Object.keys(next).length ? next : undefined);
  };
  const done = button('Apply', finish, 'button');
  panel.append(
    button('Sort A \u2192 Z', () => { close?.(); sort(true); }), button('Sort Z \u2192 A', () => { close?.(); sort(false); }),
    el('div', { className: 'filter-menu__part' }, op, a, b),
    el('div', { className: 'filter-menu__part' }, search, el('div', { className: 'filter-menu__all' }, button('Select all', () => all(true), 'filter-menu__link'), button('Clear', () => all(false), 'filter-menu__link')), list, note),
    el('div', { className: 'filter-menu__end' }, button('Show everything', () => { close?.(); apply(undefined); }, 'filter-menu__link'), done),
  );
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close?.(); }
    if (event.key === 'Enter' && !event.isComposing && event.target instanceof HTMLInputElement && !done.disabled) { event.preventDefault(); finish(); }
    // The sheet's own shortcuts aren't for here.
    event.stopPropagation();
  });
  const outside = (event: Event) => { if (!panel.contains(event.target as Node)) close?.(); };
  close = () => {
    close = undefined;
    panel.remove();
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', closeFilterMenu);
    closed();
  };
  document.body.append(panel);
  draw();
  const { offsetWidth: wide, offsetHeight: tall } = panel;
  panel.style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - wide - 4))}px`;
  panel.style.top = `${Math.max(4, Math.min(at.bottom + 2, window.innerHeight - tall - 4))}px`;
  window.setTimeout(() => document.addEventListener('pointerdown', outside, true));
  window.addEventListener('resize', closeFilterMenu);
  search.focus({ preventScroll: true });
}
