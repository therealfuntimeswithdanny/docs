import { type BorderPlace, lineCss } from './borders.ts';
import type { BorderKind } from './model.ts';

// The panel that draws borders: where, what kind of line and its color. It stays
// open, as a table often takes a few.

const KINDS: Array<[BorderKind, string]> = [['thin', 'Thin'], ['medium', 'Medium'], ['thick', 'Thick'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['double', 'Double']];
// Which lines each draws, on a square of two by two cells: the sides, and the
// two in the middle.
const PLACES: Array<[BorderPlace, string, string]> = [
  ['all', 'All borders', 'trblhv'], ['outer', 'Outside borders', 'trbl'], ['inner', 'Inside borders', 'hv'], ['none', 'No borders', ''],
  ['bt', 'Top border', 't'], ['bb', 'Bottom border', 'b'], ['bl', 'Left border', 'l'], ['br', 'Right border', 'r'],
];
const PATHS: Record<string, string> = { t: 'M2 2h14', r: 'M16 2v14', b: 'M2 16h14', l: 'M2 2v14', h: 'M2 9h14', v: 'M9 2v14' };

// What was picked last goes for the next cells too.
let kind: BorderKind = 'thin';
let color = '';
export const borderLine = () => `${kind}${color ? ` ${color}` : ''}`;

let close: (() => void) | undefined;
export const closeBorderMenu = () => close?.();

export function openBorderMenu({ at, apply, closed }: { at: DOMRect; apply: (place: BorderPlace, line: string) => void; closed: () => void }) {
  if (close) { close(); return; }
  const panel = document.createElement('div');
  panel.className = 'border-menu';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Borders');
  const places = document.createElement('div');
  places.className = 'border-menu__places';
  for (const [place, label, lines] of PLACES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.dataset.border = place;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<svg viewBox="0 0 18 18" aria-hidden="true">${Object.entries(PATHS).map(([name, path]) => `<path d="${path}"${lines.includes(name) ? ' class="is-on"' : ''}/>`).join('')}</svg>`;
    button.addEventListener('click', () => apply(place, borderLine()));
    places.append(button);
  }
  const row = document.createElement('div');
  row.className = 'border-menu__line';
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Kind of line');
  select.append(...KINDS.map(([value, label]) => new Option(label, value, false, value === kind)));
  const input = document.createElement('input');
  input.type = 'color';
  input.value = color || '#000000';
  input.setAttribute('aria-label', 'Color of the line');
  const plain = document.createElement('button');
  plain.type = 'button';
  plain.textContent = 'Automatic';
  plain.title = 'The color of the text: dark on a light page, light on a dark one';
  const sample = document.createElement('span');
  sample.className = 'border-menu__sample';
  const show = () => { sample.style.borderTop = lineCss(borderLine()); plain.setAttribute('aria-pressed', String(!color)); };
  select.addEventListener('change', () => { kind = select.value as BorderKind; show(); });
  input.addEventListener('input', () => { color = input.value.toLowerCase(); show(); });
  plain.addEventListener('click', () => { color = ''; show(); });
  row.append(select, input, plain);
  panel.append(places, row, sample);
  show();
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); close?.(); } event.stopPropagation(); });
  // The button that opened it closes it by itself.
  const outside = (event: Event) => { const target = event.target as Element; if (!panel.contains(target) && !target.closest?.('[data-action="borders"], [data-sheet-grid]')) close?.(); };
  close = () => {
    close = undefined;
    panel.remove();
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', closeBorderMenu);
    closed();
  };
  document.body.append(panel);
  panel.style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - panel.offsetWidth - 4))}px`;
  panel.style.top = `${Math.max(4, Math.min(at.bottom + 4, window.innerHeight - panel.offsetHeight - 4))}px`;
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', closeBorderMenu);
  places.querySelector('button')!.focus({ preventScroll: true });
}
