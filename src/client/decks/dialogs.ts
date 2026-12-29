import { type ChartItem, type ChartKind, type Deck, type DiagramKind, type LineItem, MAX_POINTS, MAX_SIDE, MIN_SIDE, type Series, type Theme } from './model.ts';
import { chartSvg } from './charts.ts';
import { button, check, type Child, faIcon, h, popover, row, select, slider } from './controls.ts';
import { DIAGRAMS, diagramNodes } from './diagrams.ts';
import type { Ink } from './drawing.ts';
import { GEOM_GROUPS, GEOMS, shapePath } from './geom.ts';
import { layoutPicture } from './panels.ts';
import { type FileUrl, fitText, renderItem } from './render.ts';
import { chartFromCells, rangeFrom, rangeText, usedRange } from './sheetChart.ts';
import { sheetPath, SHEETS_PATH } from '../routes.ts';
import { workbookFrom } from '../sheets/model.ts';
import { errorMessage, type DocsStore } from '../store.ts';

// The presentation editor's pickers and dialogs.

let titles = 0;
export function openDialog(title: string, body: Child[], actions: (close: () => void) => Child[], { wide = false, onClose }: { wide?: boolean; onClose?: () => void } = {}) {
  const id = `deck-dialog-${titles += 1}`;
  const element = h('dialog', { class: `doc-dialog deck-dialog${wide ? ' deck-dialog--wide' : ''}`, 'aria-labelledby': id });
  const close = () => element.close();
  element.append(h('div', { class: 'doc-dialog__card' }, h('h1', { id }, title), ...body, h('div', { class: 'doc-dialog__actions' }, ...actions(close))));
  element.addEventListener('click', (event) => { if (event.target === element) close(); });
  element.addEventListener('close', () => { element.remove(); onClose?.(); });
  // The page's own shortcuts aren't for what's typed here.
  element.addEventListener('keydown', (event) => event.stopPropagation());
  document.body.append(element);
  element.showModal();
  return { element, close };
}

// --- Pickers under toolbar buttons ---
export function pickShape(anchor: HTMLElement, theme: Theme, pick: (geom: string) => void) {
  let close = () => {};
  const body = h('div', { class: 'deck-shapes' }, ...GEOM_GROUPS.flatMap(({ id, name }) => [h('p', {}, name), h('div', { class: 'deck-shapes__grid', role: 'group', 'aria-label': name }, ...GEOMS.filter((g) => g.group === id).map((g) => {
    const one = h('button', { type: 'button', title: g.name, 'aria-label': g.name, onclick: () => { close(); pick(g.id); } });
    one.innerHTML = `<svg viewBox="-1 -1 34 28" aria-hidden="true"><path fill-rule="evenodd" d="${shapePath({ geom: g.id, w: 32, h: 26 })}"/></svg>`;
    return one;
  }))]));
  void theme;
  close = popover(anchor, body, { label: 'Shapes' });
}

export type LinePick = { kind: LineItem['kind']; end?: LineItem['end']; start?: LineItem['start'] };
const LINES: Array<[string, string, LinePick]> = [
  ['Line', 'M4 22L28 6', { kind: 'straight' }], ['Arrow', 'M4 22L27 7M27 7L18.5 8M27 7L23 14.6', { kind: 'straight', end: 'arrow' }], ['Arrow both ways', 'M5 21L27 7M27 7L18.5 8M27 7L23 14.6M5 21L13.5 20M5 21L9 13.4', { kind: 'straight', start: 'arrow', end: 'arrow' }],
  ['Connector with corners', 'M4 22H16V6H28', { kind: 'elbow' }], ['Connector with corners and an arrow', 'M4 22H16V6H27M27 6L20.5 2M27 6L20.5 10', { kind: 'elbow', end: 'arrow' }],
  ['Curved connector', 'M4 22C20 22 12 6 28 6', { kind: 'curve' }], ['Curved connector with an arrow', 'M4 22C20 22 12 6 27 6M27 6L20.5 2M27 6L20.5 10', { kind: 'curve', end: 'arrow' }],
];
export function pickLine(anchor: HTMLElement, pick: (line: LinePick) => void, freehand: (what: 'polygon' | 'pen') => void) {
  let close = () => {};
  const icon = (label: string, d: string, run: () => void) => { const one = h('button', { type: 'button', title: label, 'aria-label': label, onclick: () => { close(); run(); } }); one.innerHTML = `<svg class="is-line" viewBox="0 0 32 28" aria-hidden="true"><path d="${d}"/></svg>`; return one; };
  close = popover(anchor, h('div', { class: 'deck-shapes' }, h('p', {}, 'Lines and connectors'), h('div', { class: 'deck-shapes__grid' }, ...LINES.map(([label, d, line]) => icon(label, d, () => pick(line)))),
    h('p', {}, 'Your own'), h('div', { class: 'deck-shapes__grid' }, icon('Shape from corners', 'M6 22L4 8L18 4L28 14L20 23Z', () => freehand('polygon')), icon('Freehand', 'M4 20C8 2 14 28 18 12S26 8 28 18', () => freehand('pen')))), { label: 'Lines' });
}

export function pickInk(anchor: HTMLElement, theme: Theme, now: { tool: 'pen' | 'marker' | 'eraser' | undefined; pen: Ink; marker: Ink }, change: (tool: 'pen' | 'marker' | 'eraser', ink?: Ink) => void, done: () => void) {
  let close = () => {};
  const body = h('div', { class: 'deck-ink' });
  const draw = () => {
    const tool = now.tool ?? 'pen';
    const ink = tool === 'marker' ? now.marker : now.pen;
    const set = (patch: Partial<Ink>) => { const next = { ...ink, ...patch }; if (tool === 'marker') now.marker = next; else now.pen = next; change(tool, next); };
    const choose = (id: 'pen' | 'marker' | 'eraser', label: string, icon: string) => h('button', { type: 'button', class: 'button deck-button', 'aria-pressed': String(tool === id), onclick: () => { now.tool = id; change(id, id === 'marker' ? now.marker : now.pen); draw(); } }, faIcon(icon), label);
    body.replaceChildren(
      h('div', { class: 'deck-buttons' }, choose('pen', 'Pen', 'fa-pen'), choose('marker', 'Highlighter', 'fa-highlighter'), choose('eraser', 'Eraser', 'fa-eraser')),
      ...(tool === 'eraser' ? [h('p', { class: 'deck-hint' }, 'Drag over drawings to remove them.')] : [
        h('div', { class: 'deck-colors__grid', role: 'group', 'aria-label': 'Ink color' }, ...(tool === 'marker' ? ['#ffe066', '#90f1a9', '#8ecae6', '#ffafcc', '#ffb703'] : ['text', 'a1', 'a2', 'a3', 'a4', 'a5', '#e5383b', '#3a86ff', '#2dc653', '#16181d', '#ffffff']).map((c) => h('button', { type: 'button', class: 'deck-swatch', style: `--swatch:${c.startsWith('#') ? c : theme.colors[c as 'a1']}`, 'aria-label': c, 'aria-pressed': String(ink.color === c), onclick: () => { set({ color: c }); draw(); } }))),
        row('Thickness', slider(ink.w, (w) => set({ w }), { min: 2, max: tool === 'marker' ? 80 : 40, label: 'Thickness' })),
      ]),
      h('div', { class: 'deck-buttons' }, button('Done drawing', () => { close(); done(); })));
  };
  draw();
  close = popover(anchor, body, { label: 'Drawing' });
}

export function pickLayout(anchor: HTMLElement | DOMRect, deck: Deck, url: FileUrl, current: string | undefined, pick: (id: string) => void, label: string) {
  let close = () => {};
  const body = h('div', { class: 'deck-layouts', role: 'group', 'aria-label': label }, ...deck.layouts.map((layout) => h('button', { type: 'button', 'aria-pressed': String(layout.id === current), onclick: () => { close(); pick(layout.id); } }, layoutPicture(deck, layout, url, 132), h('span', {}, layout.name))));
  close = popover(anchor, body, { label });
  fitText(body);
}

const CHARTS: Array<[ChartKind, string, Partial<ChartItem>?]> = [['column', 'Columns'], ['column', 'Stacked columns', { stacked: true }], ['bar', 'Bars'], ['line', 'Lines'], ['area', 'Areas', { stacked: true }], ['pie', 'Pie'], ['donut', 'Donut'], ['scatter', 'Scatter']];
export function sampleChart(kind: ChartKind, more: Partial<ChartItem> = {}): Pick<ChartItem, 'type' | 'kind' | 'cats' | 'series' | 'stacked' | 'legend' | 'labels'> {
  const round = kind === 'pie' || kind === 'donut';
  if (kind === 'scatter') return { type: 'chart', kind, cats: ['1', '2', '3', '4', '5', '6'], series: [{ name: 'Series 1', values: ['2', '3.5', '3', '5', '4.5', '7'] }], ...more };
  return {
    type: 'chart', kind, cats: ['Spring', 'Summer', 'Autumn', 'Winter'], series: round ? [{ name: 'Share', values: ['38', '27', '21', '14'] }] : [{ name: 'Series 1', values: ['24', '38', '31', '46'] }, { name: 'Series 2', values: ['18', '22', '35', '29'] }],
    legend: true, ...(round ? { labels: true } : {}), ...more,
  };
}
export function pickChart(anchor: HTMLElement, theme: Theme, pick: (chart: ReturnType<typeof sampleChart>) => void, fromSheet: () => void) {
  let close = () => {};
  close = popover(anchor, h('div', { class: 'deck-cards' }, ...CHARTS.map(([kind, name, more]) => {
    const one = h('button', { type: 'button', onclick: () => { close(); pick(sampleChart(kind, more)); } }, h('span', { class: 'deck-cards__view' }), h('span', {}, name));
    one.firstElementChild!.innerHTML = `<svg viewBox="0 0 480 300" aria-hidden="true">${chartSvg({ id: 'x', x: 0, y: 0, w: 480, h: 300, ...sampleChart(kind, more), legend: false, labels: false } as ChartItem, theme)}</svg>`;
    return one;
  }), h('button', { type: 'button', class: 'deck-cards__wide', onclick: () => { close(); fromSheet(); } }, faIcon('fa-table-list'), 'From a spreadsheet in AT Sheets…')), { label: 'Charts' });
}
export function pickDiagram(anchor: HTMLElement, deck: Deck, url: FileUrl, pick: (kind: DiagramKind) => void) {
  let close = () => {};
  const body = h('div', { class: 'deck-cards' }, ...DIAGRAMS.map((d) => {
    const one = h('button', { type: 'button', title: d.hint, onclick: () => { close(); pick(d.id); } }, h('span', { class: 'deck-cards__view' }), h('span', {}, d.name));
    const item = renderItem({ deck, url, mode: 'thumb' }, { id: 'x', type: 'diagram', kind: d.id, x: 0, y: 0, w: 900, h: 560, nodes: diagramNodes(d.id) });
    item.style.transform = 'scale(.142)';
    item.style.transformOrigin = '0 0';
    one.firstElementChild!.append(item);
    return one;
  }));
  close = popover(anchor, body, { label: 'Diagrams' });
  fitText(body);
}

// --- Chart data ---
export function editChartData(chart: ChartItem, done: (data: Pick<ChartItem, 'cats' | 'series'>) => void) {
  let cats = [...chart.cats];
  let series: Series[] = chart.series.map((s) => ({ ...s, values: [...s.values] }));
  const grid = h('div', { class: 'deck-data' });
  const read = () => {
    const cell = (r: number, c: number) => grid.querySelector<HTMLInputElement>(`[data-cell="${r}:${c}"]`)?.value ?? '';
    cats = cats.map((_, r) => cell(r + 1, 0));
    series = series.map((s, c) => ({ ...s, name: cell(0, c + 1), values: cats.map((_, r) => cell(r + 1, c + 1).trim()) }));
  };
  const field = (r: number, c: number, value: string) => h('td', {}, h('input', { type: 'text', value, 'data-cell': `${r}:${c}`, 'aria-label': r === 0 ? `Name of series ${c}` : c === 0 ? `Label ${r}` : `${series[c - 1]?.name || `Series ${c}`}, ${cats[r - 1] || r}`, inputmode: r && c ? 'decimal' : undefined }));
  const change = (update: () => void) => { read(); update(); draw(); };
  const draw = () => {
    const remove = (label: string, run: () => void, disabled: boolean) => h('td', { class: 'deck-data__remove' }, h('button', { type: 'button', class: 'deck-icon', title: label, 'aria-label': label, disabled, onclick: () => change(run) }, faIcon('fa-xmark')));
    grid.replaceChildren(h('table', {}, h('tbody', {},
      h('tr', {}, h('td', {}), ...series.map((s, c) => field(0, c + 1, s.name))),
      ...cats.map((cat, r) => h('tr', {}, field(r + 1, 0, cat), ...series.map((s, c) => field(r + 1, c + 1, s.values[r] ?? '')), remove(`Remove row ${r + 1}`, () => { cats.splice(r, 1); series.forEach((s) => s.values.splice(r, 1)); }, cats.length < 2))),
      h('tr', {}, h('td', {}), ...series.map((s, c) => remove(`Remove ${s.name || `series ${c + 1}`}`, () => { series.splice(c, 1); }, series.length < 2))))));
  };
  grid.addEventListener('keydown', (event) => {
    const at = (event.target as HTMLElement).dataset.cell?.split(':').map(Number);
    if (!at) return;
    const step = { Enter: event.shiftKey ? -1 : 1, ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = grid.querySelector<HTMLInputElement>(`[data-cell="${at[0] + step}:${at[1]}"]`);
    if (next) next.select(); else if (event.key === 'Enter' && step > 0 && cats.length < MAX_POINTS) { change(() => { cats.push(''); series.forEach((s) => s.values.push('')); }); grid.querySelector<HTMLInputElement>(`[data-cell="${cats.length}:${at[1]}"]`)?.focus(); }
  });
  // Cells copied from a spreadsheet fill in from where they're pasted.
  grid.addEventListener('paste', (event) => {
    const at = (event.target as HTMLElement).dataset.cell?.split(':').map(Number);
    const text = event.clipboardData?.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '') ?? '';
    if (!at || !/[\t\n]/.test(text)) return;
    event.preventDefault();
    const rows = text.split('\n').map((line) => line.split('\t'));
    read();
    const [r0, c0] = at;
    while (cats.length < Math.min(MAX_POINTS, r0 + rows.length - 1)) { cats.push(''); series.forEach((s) => s.values.push('')); }
    while (series.length < Math.min(12, c0 + Math.max(...rows.map((line) => line.length)) - 1)) series.push({ name: '', values: cats.map(() => '') });
    rows.forEach((line, y) => line.forEach((value, x) => {
      const [r, c] = [r0 + y, c0 + x];
      if (r > cats.length || c > series.length) return;
      if (r === 0) { if (c) series[c - 1].name = value.slice(0, 200); } else if (c === 0) cats[r - 1] = value.slice(0, 200); else series[c - 1].values[r - 1] = value.trim().slice(0, 40);
    }));
    draw();
  });
  draw();
  openDialog('Chart data', [h('p', { class: 'deck-hint' }, 'Type the values, or paste cells copied from a spreadsheet.'), grid, h('div', { class: 'deck-buttons' }, button('Add row', () => change(() => { if (cats.length < MAX_POINTS) { cats.push(''); series.forEach((s) => s.values.push('')); } }), { icon: 'fa-plus' }), button('Add series', () => change(() => { if (series.length < 12) series.push({ name: `Series ${series.length + 1}`, values: cats.map(() => '') }); }), { icon: 'fa-plus' }))],
    (close) => [button('Cancel', close), button('Save', () => { read(); close(); done({ cats, series }); }, { primary: true })], { wide: true });
}

// --- A chart from AT Sheets ---
export async function chartFromSheet(store: DocsStore, theme: Theme, done: (chart: ReturnType<typeof sampleChart> & Pick<ChartItem, 'sheet' | 'title'>) => void) {
  const list = h('div', { class: 'deck-hint', role: 'status' }, 'Loading your spreadsheets…');
  const insert = button('Insert chart', () => {}, { primary: true, disabled: true });
  const { close } = openDialog('Chart from AT Sheets', [list], (shut) => [button('Cancel', shut), insert], { wide: true });
  let sheets;
  try { sheets = (await store.listSheets()).sort((a, b) => String(b.value.updatedAt ?? '').localeCompare(String(a.value.updatedAt ?? ''))); } catch (error) { list.textContent = `Your spreadsheets couldn’t load: ${errorMessage(error)}`; return; }
  if (!sheets.length) { list.replaceChildren('You don’t have any spreadsheets yet. ', h('a', { href: SHEETS_PATH }, 'Open AT Sheets')); return; }
  const nameOf = (value: Record<string, unknown>) => (typeof value.title === 'string' && value.title.trim()) || 'Untitled spreadsheet';
  let at = 0;
  let workbook = workbookFrom(sheets[0].value.workbook);
  let tab = workbook.tabs[0];
  let range = rangeText(usedRange(tab));
  let kind: ChartKind = 'column';
  const view = h('div', { class: 'deck-sheet-chart' });
  const problem = h('p', { class: 'deck-hint', role: 'status' });
  const data = () => { const cells = rangeFrom(range); return cells && chartFromCells(workbook, tab.id, cells); };
  const show = () => {
    const found = data();
    const good = found && found.series.some((s) => s.values.some((v) => v !== '' && Number.isFinite(Number(v))));
    insert.disabled = !good;
    problem.textContent = good ? 'The first row and column are used as names when they hold words.' : rangeFrom(range) ? 'There are no numbers in those cells.' : 'Type a range such as A1:C10.';
    view.innerHTML = good ? `<svg viewBox="0 0 960 480" role="img" aria-label="Preview">${chartSvg({ id: 'preview', x: 0, y: 0, w: 960, h: 480, type: 'chart', kind, legend: true, ...found }, theme)}</svg>` : '';
  };
  const draw = () => {
    const cells = h('input', { type: 'text', class: 'deck-text', value: range, spellcheck: 'false', autocomplete: 'off' });
    cells.addEventListener('input', () => { range = cells.value; show(); });
    list.className = 'deck-sheet-fields';
    list.replaceChildren(
      row('Spreadsheet', select(String(at), sheets.map((s, i) => [String(i), nameOf(s.value)] as const), (value) => { at = Number(value); workbook = workbookFrom(sheets[at].value.workbook); tab = workbook.tabs[0]; range = rangeText(usedRange(tab)); draw(); })),
      ...(workbook.tabs.length > 1 ? [row('Sheet', select(tab.id, workbook.tabs.map((t) => [t.id, t.name] as const), (value) => { tab = workbook.tabs.find((t) => t.id === value)!; range = rangeText(usedRange(tab)); draw(); }))] : []),
      row('Cells', cells), row('Type', select(kind, [['column', 'Columns'], ['bar', 'Bars'], ['line', 'Lines'], ['area', 'Areas'], ['pie', 'Pie'], ['donut', 'Donut'], ['scatter', 'Scatter']], (value) => { kind = value; show(); })), problem, view,
      h('p', { class: 'deck-hint' }, 'The chart keeps a copy of these values. When the spreadsheet changes, press Update to bring them in. ', h('a', { href: sheetPath(sheets[at].rkey), target: '_blank', rel: 'noopener' }, 'Open the spreadsheet')));
    show();
  };
  draw();
  insert.addEventListener('click', () => {
    const found = data();
    if (!found) return;
    close();
    const { rkey, value } = sheets[at];
    done({ ...sampleChart(kind), ...found, legend: found.series.length > 1 || kind === 'pie' || kind === 'donut', sheet: { rkey, tab: tab.id, range: rangeText(rangeFrom(range)!), title: nameOf(value), at: new Date().toISOString() } });
  });
}

// --- Page size ---
export const SIZES: Array<[string, string, number, number]> = [['wide', 'Widescreen (16:9)', 1920, 1080], ['ten', 'Widescreen (16:10)', 1728, 1080], ['standard', 'Standard (4:3)', 1440, 1080], ['square', 'Square', 1080, 1080], ['tall', 'Vertical (9:16)', 1080, 1920]];
export function editPageSize(deck: Deck, done: (size: { w: number; h: number }, fit: boolean) => void) {
  const known = SIZES.find(([, , w, hh]) => w === deck.size.w && hh === deck.size.h)?.[0] ?? 'own';
  let id = known;
  let fit = true;
  const inch = (n: number) => String(Number((n / 144).toFixed(2)));
  const wide = h('input', { type: 'number', class: 'deck-number', value: inch(deck.size.w), step: 0.1, 'aria-label': 'Width' });
  const high = h('input', { type: 'number', class: 'deck-number', value: inch(deck.size.h), step: 0.1, 'aria-label': 'Height' });
  const own = row('Width and height', wide, high, 'in');
  own.hidden = known !== 'own';
  openDialog('Page size', [
    row('Size', select(id, [...SIZES.map(([value, name]) => [value, name] as const), ['own', 'Custom'] as const], (value) => { id = value; own.hidden = value !== 'own'; })), own,
    deck.slides.some((s) => s.items.length) ? row('What’s on the slides', select('fit', [['fit', 'Keep its shape'], ['stretch', 'Stretch to fill']], (value) => { fit = value === 'fit'; })) : undefined,
  ], (close) => [button('Cancel', close), button('Apply', () => {
    const found = SIZES.find(([value]) => value === id);
    const side = (input: HTMLInputElement, was: number) => { const n = Math.round(Number(input.value) * 144); return Number.isFinite(n) && n > 0 ? Math.min(MAX_SIDE, Math.max(MIN_SIDE, n)) : was; };
    close();
    done(found ? { w: found[2], h: found[3] } : { w: side(wide, deck.size.w), h: side(high, deck.size.h) }, fit);
  }, { primary: true })]);
}

// --- Links ---
export function editLink(current: string | undefined, deck: Deck, nameOf: (index: number) => string, done: (link: string | undefined) => void) {
  const inside = current?.startsWith('#');
  let kind: 'web' | 'slide' = inside ? 'slide' : 'web';
  const web = h('input', { type: 'url', class: 'deck-text', value: inside ? '' : current ?? '', placeholder: 'https://', 'aria-label': 'Web address' });
  const slides = select(inside ? current : '#next', [['#next', 'Next slide'], ['#prev', 'Previous slide'], ['#first', 'First slide'], ['#last', 'Last slide'], ['#end', 'End the show'], ...deck.slides.map((s, i) => [`#slide:${s.id}`, nameOf(i)] as const)], () => {}, 'Slide');
  const swap = () => { web.hidden = kind !== 'web'; slides.hidden = kind !== 'slide'; };
  const save = () => {
    const value = kind === 'slide' ? slides.value : web.value.trim();
    close();
    done(!value ? undefined : value.startsWith('#') || /^(https?:|mailto:)/i.test(value) ? value : /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(value) ? `mailto:${value}` : `https://${value}`);
  };
  const { close } = openDialog(current ? 'Edit link' : 'Add link', [row('Goes to', select(kind, [['web', 'A web page'], ['slide', 'A slide']], (value) => { kind = value; swap(); (kind === 'web' ? web : slides).focus(); })), web, slides],
    (shut) => [current ? button('Remove link', () => { shut(); done(undefined); }, { danger: true }) : undefined, button('Cancel', shut), button('Save', save, { primary: true })]);
  web.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); save(); } });
  swap();
  if (!inside) web.focus();
}

// --- Downloads ---
export type DownloadPick = { kind: 'pptx' | 'pdf' | 'png' | 'svg' | 'html'; notes: boolean; hidden: boolean; layout: 'slides' | 'notes' | 'handout' };
export function pickDownload(done: (pick: DownloadPick) => void, start: DownloadPick['kind'] = 'pptx') {
  const pick: DownloadPick = { kind: start, notes: start === 'pptx', hidden: false, layout: 'slides' };
  const KINDS: Array<[DownloadPick['kind'], string, string, string]> = [
    ['pptx', 'PowerPoint (.pptx)', 'Opens in PowerPoint, Keynote and others, and can be changed there', 'fa-file-powerpoint'], ['pdf', 'PDF', 'Opens the print window, where you save it as a PDF', 'fa-file-pdf'],
    ['html', 'Web page (.html)', 'One file that plays anywhere, also offline, with its transitions and animations', 'fa-globe'], ['png', 'This slide as a picture (.png)', 'Twice the size of the slide on screen', 'fa-file-image'], ['svg', 'This slide as a drawing (.svg)', 'Stays sharp at any size', 'fa-bezier-curve'],
  ];
  const more = h('div', { class: 'deck-download__more' });
  const draw = () => more.replaceChildren(...[
    pick.kind === 'pdf' ? row('Pages', select(pick.layout, [['slides', 'One slide on each'], ['notes', 'A slide with its notes'], ['handout', 'Six slides on each']], (value) => { pick.layout = value; })) : undefined,
    pick.kind === 'html' || pick.kind === 'pptx' ? check('Include speaker notes', pick.notes, (value) => { pick.notes = value; }) : undefined,
    pick.kind === 'pdf' ? check('Include skipped slides', pick.hidden, (value) => { pick.hidden = value; }) : undefined,
  ].flatMap((part) => part ?? []));
  openDialog('Download', [h('div', { class: 'deck-download', role: 'radiogroup', 'aria-label': 'Kind of file' }, ...KINDS.map(([kind, name, hint, icon]) => h('label', {}, h('input', { type: 'radio', name: 'deck-download', value: kind, checked: kind === pick.kind, onchange: () => { pick.kind = kind; pick.notes = kind === 'pptx'; draw(); } }), faIcon(icon), h('span', {}, h('strong', {}, name), h('span', {}, hint))))), more],
    (close) => [button('Cancel', close), button('Download', () => { close(); done(pick); }, { primary: true })]);
  draw();
}

