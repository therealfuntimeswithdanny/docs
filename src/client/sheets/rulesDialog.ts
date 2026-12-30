import { type Engine, isFormula, sheetPrefix } from './engine.ts';
import { CONDITIONS } from './filters.ts';
import { cleanRule, colIndex, colName, type ColorRule, type ListRule, MAX_COLS, MAX_ROWS, newChartId, parseRange, type Rect, rectAddr, type Rule, rulesOf, type Workbook } from './model.ts';
import type { Item } from './rules.ts';

// Where someone makes a list to pick from, or says which cells get a color, and
// what opens from a cell with a list.

// --- Ranges as people type them: "B2:B40", "B2:B" down to the end, "B:C", more than one with commas ---
export const rangesText = (cells: string[]) => cells.map((text) => {
  const { r1, r2, c1, c2 } = parseRange(text)!;
  if (r2 === MAX_ROWS - 1) return r1 === 0 ? `${colName(c1)}:${colName(c2)}` : `${colName(c1)}${r1 + 1}:${colName(c2)}`;
  return r1 === r2 && c1 === c2 ? `${colName(c1)}${r1 + 1}` : text;
}).join(', ');
export function rangesFrom(text: string): string[] | undefined {
  const parts = text.toUpperCase().replace(/\$/g, '').split(/[,;]/).map((part) => part.replace(/\s/g, '')).filter(Boolean);
  const rects = parts.map((part): Rect | undefined => {
    const open = /^([A-Z]{1,3})(\d{0,5}):([A-Z]{1,3})$/.exec(part);
    if (!open) return parseRange(part.includes(':') ? part : `${part}:${part}`);
    const [c1, c2] = [colIndex(open[1]), colIndex(open[3])].sort((a, b) => a - b);
    const r1 = Number(open[2] || 1) - 1;
    return c2 < MAX_COLS && r1 >= 0 && r1 < MAX_ROWS ? { r1, r2: MAX_ROWS - 1, c1, c2 } : undefined;
  });
  return rects.length && rects.every((rect) => rect) ? rects.map((rect) => rectAddr(rect!)) : undefined;
}
const fromText = (from: ListRule['from'], workbook: Workbook, here: string) => {
  const tab = workbook.tabs.find(({ id }) => id === from?.tab);
  return !tab || !from!.cells ? '' : `${tab.id === here ? '' : sheetPrefix(tab.name)}${rangesText([from!.cells])}`;
};
function fromCells(text: string, workbook: Workbook, here: string): ListRule['from'] | undefined {
  const mark = text.lastIndexOf('!');
  const name = text.slice(0, Math.max(0, mark)).trim().replace(/^'(.*)'$/, '$1').replace(/''/g, "'").toLowerCase();
  const tab = mark < 0 ? here : workbook.tabs.find((t) => t.name.toLowerCase() === name)?.id;
  const cells = rangesFrom(text.slice(mark + 1));
  return tab && cells?.length === 1 ? { tab, cells: cells[0] } : undefined;
}

export type RulesHost = {
  workbook: Workbook;
  engine: Engine;
  tabIndex: number;
  // The cells selected, and the first of them.
  picked: string;
  at: { row: number; col: number };
  // Null takes it away. Says whether it could.
  save: (id: string, rule: Rule | null) => boolean;
  typed: (text: string) => string;
  closed: () => void;
};

type Tag = 'div' | 'button' | 'select' | 'input' | 'textarea' | 'p' | 'label' | 'span' | 'h1' | 'ul' | 'li' | 'fieldset' | 'legend';
const el = <K extends Tag>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: Array<Node | string>): HTMLElementTagNameMap[K] => { const element = document.createElement(tag); Object.assign(element, props); element.append(...inside); return element; };
const button = (text: string, run: () => void, className = 'button') => { const made = el('button', { type: 'button', className, textContent: text }); made.addEventListener('click', run); return made; };
const field = (name: string, ...inside: HTMLElement[]) => el('label', { className: 'rules__field' }, el('span', { textContent: name }), ...inside);

function dialogFor(title: string, closed: () => void) {
  document.querySelector<HTMLDialogElement>('dialog[data-rules]')?.close();
  const heading = el('h1', { textContent: title, id: 'rules-title' });
  const body = el('div', { className: 'rules' });
  const problem = el('p', { className: 'rules__problem' });
  problem.setAttribute('role', 'alert');
  const dialog = document.createElement('dialog');
  dialog.className = 'doc-dialog';
  dialog.dataset.rules = '';
  dialog.setAttribute('aria-labelledby', 'rules-title');
  dialog.append(el('div', { className: 'doc-dialog__card' }, heading, body, problem));
  dialog.addEventListener('close', () => { dialog.remove(); closed(); });
  // The sheet's own shortcuts aren't for here.
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, body, say: (text: string) => { problem.textContent = text; } };
}
const CELLS_HINT = 'That isn\u2019t a range. Write cells like B2:B40, or B2:B for all the way down.';

// --- A list ---
export function openListDialog(host: RulesHost) {
  const { workbook, tabIndex, at } = host;
  const tab = workbook.tabs[tabIndex];
  const had = rulesOf(tab).reverse().find((entry): entry is [string, ListRule] => entry[1].t === 'list' && entry[1].cells.some((text) => { const r = parseRange(text)!; return at.row >= r.r1 && at.row <= r.r2 && at.col >= r.c1 && at.col <= r.c2; }));
  const { dialog, body, say } = dialogFor('Dropdown list', host.closed);
  const now = had?.[1];
  const cells = el('input', { type: 'text', value: now ? rangesText(now.cells) : host.picked, autocomplete: 'off', spellcheck: false });
  cells.dataset.rulesCells = '';
  const items = el('textarea', { rows: 6, value: now?.items?.join('\n') ?? '', placeholder: 'To do\nIn progress\nDone' });
  items.dataset.rulesItems = '';
  const from = el('input', { type: 'text', value: now?.from ? fromText(now.from, workbook, tab.id) : '', placeholder: 'D2:D, or Lists!A2:A', autocomplete: 'off', spellcheck: false });
  from.dataset.rulesFrom = '';
  const kind = el('select', {}, new Option('Type them here', 'items'), new Option('Take them from cells', 'from'));
  kind.dataset.rulesKind = '';
  kind.value = now?.from ? 'from' : 'items';
  const typed = field('One on each line', items), taken = field('Cells they\u2019re in', from);
  const fit = () => { typed.hidden = kind.value !== 'items'; taken.hidden = kind.value !== 'from'; };
  kind.addEventListener('change', fit);
  fit();
  const only = el('input', { type: 'checkbox', checked: now ? Boolean(now.only) : true });
  const save = () => {
    const range = rangesFrom(cells.value);
    if (!range) { say(CELLS_HINT); cells.focus(); return; }
    const source = kind.value === 'from' ? fromCells(from.value, workbook, tab.id) : undefined;
    if (kind.value === 'from' && !source) { say(CELLS_HINT); from.focus(); return; }
    const rule = cleanRule({ t: 'list', cells: range, ...(source ? { from: source } : { items: items.value.split('\n') }), only: only.checked });
    if (!rule) { say('Write at least one thing to pick.'); items.focus(); return; }
    if (host.save(had?.[0] ?? newChartId(), rule)) dialog.close(); else say('Those cells can\u2019t be changed.');
  };
  const actions = el('div', { className: 'doc-dialog__actions' }, button('Cancel', () => dialog.close()), button('Save', save, 'button button--primary'));
  if (had) actions.prepend(button('Remove', () => { if (host.save(had[0], null)) dialog.close(); }));
  body.append(field('Cells with the list', cells), field('What to pick from', kind), typed, taken, el('label', { className: 'rules__check' }, only, 'Only allow what\u2019s in the list'), actions);
  (now ? items : kind.value === 'items' ? items : from).focus();
}

// --- Colors ---
const LOOKS: Array<[string, NonNullable<ColorRule['look']>]> = [
  ['Red', { color: '#b3261e', fill: '#fce8e6' }], ['Amber', { color: '#7a4f01', fill: '#feefc3' }], ['Green', { color: '#137333', fill: '#e6f4ea' }], ['Blue', { color: '#174ea6', fill: '#e8f0fe' }], ['Gray, struck through', { color: '#5f6368', fill: '#f1f3f4', s: true }], ['Bold', { b: true }],
];
const SCALES: Array<[string, string[]]> = [['White to green', ['#ffffff', '#57bb8a']], ['White to red', ['#ffffff', '#e67c73']], ['Red, yellow, green', ['#e67c73', '#ffd666', '#57bb8a']], ['Green, yellow, red', ['#57bb8a', '#ffd666', '#e67c73']]];
const OPS: Array<[ColorRule['op'], string]> = [...CONDITIONS, ['dup', 'Is there more than once'], ['once', 'Is there only once'], ['formula', 'A formula is true'], ['scale', 'Color scale, lowest to highest']];
const sampleCss = (look: ColorRule['look'], colors?: string[]) => (colors ? `background:linear-gradient(90deg, ${colors.join(', ')})` : `${look?.fill ? `background:${look.fill};` : ''}${look?.color ? `color:${look.color};` : ''}${look?.b ? 'font-weight:700;' : ''}${look?.i ? 'font-style:italic;' : ''}${look?.s ? 'text-decoration:line-through;' : ''}`);
export const ruleText = (rule: ColorRule) => {
  const name = OPS.find(([op]) => op === rule.op)![1];
  const what = [rule.a, rule.b].filter((part) => part !== undefined).join(' and ');
  return `${rule.on ? `Column ${rule.on}: ${name.toLowerCase()}` : name}${what ? ` ${what}` : ''}`;
};

export function openColorsDialog(host: RulesHost) {
  const { dialog, body, say } = dialogFor('Conditional formatting', host.closed);
  // Read again each time: a save changes it.
  const list = () => rulesOf(host.workbook.tabs[host.tabIndex]).filter((entry): entry is [string, ColorRule] => entry[1].t === 'color');
  const showList = () => {
    say('');
    const rules = list();
    const rows = rules.map(([id, rule], i) => {
      const sample = el('span', { className: 'rules__sample', textContent: rule.colors ? '' : 'Abc' });
      sample.style.cssText = sampleCss(rule.look, rule.colors);
      const up = button('Move up', () => { const [other, before] = rules[i - 1]; if (host.save(id, { ...rule, n: before.n }) && host.save(other, { ...before, n: rule.n })) showList(); }, 'rules__link');
      return el('li', {}, sample, el('div', {}, el('span', { textContent: ruleText(rule) }), el('small' as 'span', { textContent: rangesText(rule.cells) })), ...(i ? [up] : []), button('Edit', () => showForm(id, rule), 'rules__link'), button('Delete', () => { if (host.save(id, null)) showList(); }, 'rules__link'));
    });
    body.replaceChildren(
      ...(rows.length ? [el('ul', { className: 'rules__list' }, ...rows), el('p', { className: 'rules__note', textContent: rows.length > 1 ? 'Where two of them fit a cell, the one higher up counts.' : '' })] : []),
      el('div', { className: 'doc-dialog__actions' }, button('Close', () => dialog.close()), button('Add a rule', () => showForm(), 'button button--primary')),
    );
  };
  const showForm = (id = newChartId(), rule?: ColorRule) => {
    say('');
    const cells = el('input', { type: 'text', value: rule ? rangesText(rule.cells) : host.picked, autocomplete: 'off', spellcheck: false });
    cells.dataset.rulesCells = '';
    const on = el('select', {}, new Option('Each cell by what\u2019s in it', ''));
    on.dataset.rulesOn = '';
    const columns = Math.min(MAX_COLS, Math.max(host.engine.extent(host.tabIndex).cols, host.at.col, rule?.on ? colIndex(rule.on) : 0) + 1);
    for (let c = 0; c < columns; c += 1) on.append(new Option(`Whole rows by what\u2019s in column ${colName(c)}`, colName(c)));
    on.value = rule?.on ?? '';
    const op = el('select', {}, ...OPS.map(([value, label]) => new Option(label, value)));
    op.dataset.rulesOp = '';
    op.value = rule?.op ?? 'has';
    const operand = (value: string | undefined, name: string) => { const input = el('input', { type: 'text', value: value ?? '', autocomplete: 'off', spellcheck: false }); input.dataset[name] = ''; return input; };
    const a = operand(rule?.a, 'rulesA'), b = operand(rule?.b, 'rulesB');
    const first = field('Value', a), second = field('And', b), where = field('Color', on);
    let look = { ...(rule?.look ?? LOOKS[0][1]) };
    let colors = rule?.colors ?? SCALES[0][1];
    const swatches = el('div', { className: 'rules__looks' });
    const own = el('div', { className: 'rules__own' });
    const paint = () => {
      const scale = op.value === 'scale';
      swatches.replaceChildren(...(scale ? SCALES.map(([name, stops]) => { const one = button('', () => { colors = stops; paint(); }, 'rules__look'); one.title = name; one.setAttribute('aria-label', name); one.style.cssText = sampleCss(undefined, stops); one.setAttribute('aria-pressed', String(colors.join() === stops.join())); return one; })
        : LOOKS.map(([name, one]) => { const made = button('Abc', () => { look = { ...one }; paint(); }, 'rules__look'); made.title = name; made.setAttribute('aria-label', name); made.style.cssText = sampleCss(one); made.setAttribute('aria-pressed', String(JSON.stringify(one) === JSON.stringify(look))); return made; })));
      const color = (label: string, key: 'fill' | 'color', plain: string) => { const input = el('input', { type: 'color', value: look[key] ?? plain }); input.addEventListener('input', () => { look = { ...look, [key]: input.value.toLowerCase() }; }); input.addEventListener('change', paint); return el('label', {}, input, label); };
      const toggle = (label: string, key: 'b' | 'i' | 's') => { const input = el('input', { type: 'checkbox', checked: Boolean(look[key]) }); input.addEventListener('change', () => { const { [key]: _was, ...rest } = look; look = input.checked ? { ...rest, [key]: true } : rest; paint(); }); return el('label', {}, input, label); };
      own.replaceChildren(...(scale ? [] : [color('Fill', 'fill', '#ffffff'), color('Text', 'color', '#000000'), toggle('Bold', 'b'), toggle('Italic', 'i'), toggle('Strikethrough', 's')]));
      first.hidden = scale || ['empty', 'filled', 'dup', 'once'].includes(op.value);
      first.querySelector('span')!.textContent = op.value === 'formula' ? 'Formula for the first cell, like =$C2>100' : 'Value, or a formula like =TODAY()';
      second.hidden = op.value !== 'between';
      where.hidden = scale || op.value === 'formula';
    };
    op.addEventListener('change', paint);
    const save = () => {
      const range = rangesFrom(cells.value);
      if (!range) { say(CELLS_HINT); cells.focus(); return; }
      const read = (input: HTMLInputElement) => { const text = input.value.trim(); return isFormula(text) ? text : host.typed(text); };
      if (!first.hidden && !a.value.trim()) { say('Say what to look for.'); a.focus(); return; }
      if (!second.hidden && !b.value.trim()) { say('Write both values.'); b.focus(); return; }
      const formulas = [first.hidden ? '' : a.value.trim(), second.hidden ? '' : b.value.trim()].filter(isFormula);
      if (op.value === 'formula' && !formulas.length) { say('A formula starts with =, like =$C2>100.'); a.focus(); return; }
      const wrong = formulas.map((formula) => host.engine.problem(formula)).find(Boolean);
      if (wrong) { say(`That formula can\u2019t be read: ${wrong}.`); a.focus(); return; }
      const next = cleanRule({ t: 'color', n: rule?.n ?? Math.max(0, ...list().map(([, one]) => one.n + 1)), cells: range, op: op.value, a: read(a), b: read(b), ...(!where.hidden && on.value ? { on: on.value } : {}), look, colors });
      if (!next) { say('Choose how the cells should look.'); return; }
      if (host.save(id, next)) showList(); else say('Those cells can\u2019t be changed.');
    };
    paint();
    body.replaceChildren(field('Cells to color', cells), where, field('When it', op), first, second, el('fieldset', { className: 'rules__part' }, el('legend', { textContent: 'How they look' }), swatches, own),
      el('div', { className: 'doc-dialog__actions' }, button(list().length ? 'Back' : 'Cancel', () => (list().length ? showList() : dialog.close())), button('Save', save, 'button button--primary')));
    (first.hidden ? op : a).focus();
  };
  if (list().length) showList(); else showForm();
}

// --- Picking ---
let close: (() => void) | undefined;
export const closePickMenu = () => close?.();
export function openPickMenu({ at, items, now, pick, edit, closed }: { at: DOMRect; items: Item[]; now: string; pick: (item: Item | undefined) => void; edit?: () => void; closed: () => void }) {
  close?.();
  const panel = el('div', { className: 'pick-menu' });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Pick from the list');
  const search = el('input', { type: 'search', className: 'filter-menu__input', placeholder: 'Search', autocomplete: 'off' });
  search.setAttribute('aria-label', 'Search the list');
  const options = el('ul', { className: 'pick-menu__list' });
  options.setAttribute('role', 'listbox');
  options.tabIndex = -1;
  let found = items;
  let on = Math.max(0, items.findIndex(({ text, v }) => text === now || v === now));
  const choose = (item: Item | undefined) => { close?.(); pick(item); };
  const mark = () => { [...options.children].forEach((row, i) => row.setAttribute('aria-selected', String(i === on))); options.children[on]?.scrollIntoView({ block: 'nearest' }); };
  const draw = () => {
    options.replaceChildren(...found.slice(0, 300).map((item, i) => { const row = el('li', { textContent: item.text, title: item.text }); row.setAttribute('role', 'option'); if (item.text === now || item.v === now) row.className = 'is-now'; row.addEventListener('click', () => choose(item)); row.addEventListener('pointermove', () => { if (on !== i) { on = i; mark(); } }); return row; }));
    if (!found.length) options.replaceChildren(el('li', { className: 'pick-menu__none', textContent: items.length ? 'Nothing matches that.' : 'There\u2019s nothing in this list yet.' }));
    mark();
  };
  search.addEventListener('input', () => { const q = search.value.trim().toLowerCase(); found = q ? items.filter(({ text }) => text.toLowerCase().includes(q)) : items; on = 0; draw(); });
  search.hidden = items.length <= 8;
  panel.append(search, options, el('div', { className: 'pick-menu__end' }, ...(now ? [button('Clear', () => choose(undefined), 'filter-menu__link')] : []), ...(edit ? [button('Edit list', () => { close?.(); edit(); }, 'filter-menu__link')] : [])));
  panel.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close?.(); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); const n = Math.min(300, found.length); if (n) { on = (on + (event.key === 'ArrowDown' ? 1 : -1) + n) % n; mark(); } }
    if (event.key === 'Enter' && !event.isComposing && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); if (found[on]) choose(found[on]); }
  });
  const outside = (event: Event) => { if (!panel.contains(event.target as Node)) close?.(); };
  close = () => { close = undefined; panel.remove(); document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', closePickMenu); closed(); };
  document.body.append(panel);
  draw();
  panel.style.minWidth = `${Math.max(160, Math.min(320, at.width))}px`;
  panel.style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - panel.offsetWidth - 4))}px`;
  panel.style.top = `${at.bottom + panel.offsetHeight > window.innerHeight - 4 ? Math.max(4, at.top - panel.offsetHeight) : at.bottom}px`;
  window.setTimeout(() => document.addEventListener('pointerdown', outside, true));
  window.addEventListener('resize', closePickMenu);
  (search.hidden ? options : search).focus({ preventScroll: true });
}
