import { type ChartData, KIND_NAMES, MAX_POINTS, readingOf } from './chartData.ts';
import { type Engine, sheetPrefix } from './engine.ts';
import { type Chart, CHART_KINDS, chartRect, colIndex, MAX_CHART_TITLE, MAX_COLS, MAX_ROWS, MAX_SERIES, parseRange, type Rect, rectAddr, type Workbook } from './model.ts';

// The panel beside the cells that says what a chart shows and how. Each change
// is made as soon as it's there.

// A chart's cells as someone would type them, with the sheet they're on when
// it's another one.
export function cellsText(chart: Chart, workbook: Workbook, here: string): string {
  const source = workbook.tabs.find((tab) => tab.id === chart.tab);
  if (!source || !chart.cells) return '';
  const [a, b] = chart.cells.split(':');
  return `${source.id === here ? '' : sheetPrefix(source.name)}${a === b ? a : chart.cells}`;
}
// "A1:C9", "Costs!A1:C9", "B2" or whole columns, "A:C".
export function cellsFrom(text: string, workbook: Workbook, here: string): Pick<Chart, 'tab' | 'cells'> | undefined {
  const mark = text.lastIndexOf('!');
  const name = text.slice(0, Math.max(0, mark)).trim().replace(/^'(.*)'$/, '$1').replace(/''/g, "'").toLowerCase();
  const tab = mark < 0 ? here : workbook.tabs.find((t) => t.name.toLowerCase() === name)?.id;
  const range = text.slice(mark + 1).replace(/[$\s]/g, '').toUpperCase();
  const columns = /^([A-Z]{1,3}):([A-Z]{1,3})$/.exec(range)?.slice(1).map(colIndex).sort((a, b) => a - b);
  const rect: Rect | undefined = columns ? { r1: 0, r2: MAX_ROWS - 1, c1: columns[0], c2: columns[1] } : parseRange(range.includes(':') ? range : `${range}:${range}`);
  return tab && rect && rect.c2 < MAX_COLS ? { tab, cells: rectAddr(rect) } : undefined;
}

export type PanelHost = {
  panel: HTMLElement;
  workbook: () => Workbook;
  engine: () => Engine;
  // The chart it's about, as it's stored, and what it shows.
  chart: () => Chart | undefined;
  data: () => ChartData | undefined;
  // The id of the tab on screen, and the cells selected on it.
  here: () => string;
  picked: () => Rect;
  change: (parts: Partial<Chart>) => void;
  // How it would look with these, or as it is.
  preview: (parts?: Partial<Chart>) => void;
  remove: () => void;
  close: () => void;
};

const FLAGS = ['heads', 'names', 'byRow', 'values', 'stacked', 'smooth'] as const;
// The colors as they are right now, for the color pickers.
const hexOf = (color: string) => {
  const [r, g, b] = /^#/.test(color) ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : (color.match(/\d+/g) ?? ['0', '0', '0']).map(Number);
  return `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
};

export function createChartPanel(host: PanelHost) {
  const { panel } = host;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const kinds = $('[data-chart-kinds]');
  const title = $<HTMLInputElement>('[data-chart-title]');
  const cells = $<HTMLInputElement>('[data-chart-cells]');
  const note = $('[data-chart-note]');
  const colors = $('[data-chart-colors]');
  const flag = (name: string) => $<HTMLInputElement>(`[data-chart-flag="${name}"]`);

  // The kind of a scatter chart needs numbers along the bottom too: the first
  // column's.
  const pick = (kind: Chart['kind']) => {
    const chart = host.chart();
    if (!chart || chart.kind === kind) return;
    host.change({ kind, ...(kind === 'scatter' && !chart.byRow ? { names: true } : {}) });
  };
  kinds.addEventListener('change', (event) => pick((event.target as HTMLInputElement).value as Chart['kind']));
  title.maxLength = MAX_CHART_TITLE;
  title.addEventListener('input', () => host.preview({ title: title.value.trim() || undefined }));
  const named = () => { const chart = host.chart(); const value = title.value.trim(); if (chart && value !== (chart.title ?? '')) host.change({ title: value || undefined }); else host.preview(); };
  title.addEventListener('change', named);
  title.addEventListener('blur', () => render());

  const show = (found: Pick<Chart, 'tab' | 'cells'>) => {
    const chart = host.chart();
    if (!chart || (chart.tab === found.tab && chart.cells === found.cells)) return;
    const { heads, names, byRow } = readingOf(host.workbook().tabs.findIndex((t) => t.id === found.tab), host.engine(), chartRect({ ...chart, ...found })!);
    // Its other colors were for what it showed before.
    host.change({ ...found, heads, names: names || (chart.kind === 'scatter' && !byRow) || undefined, byRow, colors: undefined });
  };
  const readCells = () => {
    const found = cellsFrom(cells.value, host.workbook(), host.here());
    cells.setAttribute('aria-invalid', String(!found));
    if (found) show(found); else note.textContent = `“${cells.value}” isn\u2019t a range of cells, like A1:C10.`;
  };
  cells.addEventListener('change', readCells);
  cells.addEventListener('focus', () => cells.select());
  $('[data-chart-use]').addEventListener('click', () => { show({ tab: host.here(), cells: rectAddr(host.picked()) }); render(); });
  for (const input of [title, cells]) {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      input.dispatchEvent(new Event('change'));
    });
  }
  for (const name of FLAGS) flag(name).addEventListener('change', () => host.change({ [name]: flag(name).checked || undefined }));
  flag('key').addEventListener('change', () => host.change({ noKey: !flag('key').checked || undefined }));
  const colorsNow = () => Array.from({ length: MAX_SERIES }, (_, i) => host.chart()?.colors?.[i] ?? '');
  colors.addEventListener('input', (event) => { const { dataset, value } = event.target as HTMLInputElement; const next = colorsNow(); next[Number(dataset.series)] = value; host.preview({ colors: next }); });
  colors.addEventListener('change', (event) => { const { dataset, value } = event.target as HTMLInputElement; const next = colorsNow(); next[Number(dataset.series)] = value; host.change({ colors: next }); });
  $('[data-chart-colors-reset]').addEventListener('click', () => host.change({ colors: undefined }));
  $('[data-chart-delete]').addEventListener('click', () => host.remove());
  $('[data-chart-close]').addEventListener('click', () => host.close());
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); host.close(); } });

  function render() {
    const chart = host.chart();
    const data = host.data();
    if (!chart || !data || panel.hidden) return;
    const typing = document.activeElement;
    kinds.querySelectorAll<HTMLInputElement>('input').forEach((input) => { input.checked = input.value === chart.kind; });
    if (typing !== title) title.value = chart.title ?? '';
    if (typing !== cells) { cells.value = cellsText(chart, host.workbook(), host.here()); cells.removeAttribute('aria-invalid'); }
    for (const name of FLAGS) flag(name).checked = Boolean(chart[name]);
    flag('key').checked = !chart.noKey;
    const { kind } = chart;
    const round = kind === 'pie' || kind === 'donut';
    flag('stacked').closest('label')!.hidden = !['column', 'bar', 'area'].includes(kind);
    flag('smooth').closest('label')!.hidden = kind !== 'line' && kind !== 'area';
    flag('values').closest('label')!.hidden = kind === 'scatter';
    // A pie's parts have the usual colors, in order.
    const series = round ? [] : data.series;
    $('[data-chart-colors-box]').hidden = !series.length;
    $('[data-chart-colors-reset]').hidden = !chart.colors;
    if (!colors.contains(typing)) {
      colors.replaceChildren(...series.map((s, i) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'color';
        input.dataset.series = String(i);
        input.value = hexOf(s.color ?? getComputedStyle(panel).getPropertyValue(`--chart-${i + 1}`).trim());
        const name = document.createElement('span');
        name.textContent = s.name;
        label.append(input, name);
        return label;
      }));
    }
    note.textContent = data.empty ? `${data.empty}. Select other cells and press Use selected cells.`
      : !data.series.length ? 'There are no numbers in those cells.'
        : round && data.series.length > 1 ? `Only ${data.series[0].name} is shown: this kind of chart shows one ${chart.byRow ? 'row' : 'column'}.`
          : data.more ? `Not all of it fits: a chart shows up to ${MAX_SERIES} ${chart.byRow ? 'rows' : 'columns'} of ${MAX_POINTS.toLocaleString()} numbers.` : '';
  }
  return { render };
}

const KIND_ICONS: Record<Chart['kind'], string> = {
  column: '<path d="M4 20V11h4v9zM10 20V5h4v15zM16 20v-6h4v6z"/>',
  bar: '<path d="M4 4h9v4H4zM4 10h16v4H4zM4 16h6v4H4z"/>',
  line: '<path d="M4 16l5-6 4 4 7-9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>',
  area: '<path d="M4 20v-5l5-6 4 4 7-8v15z"/>',
  pie: '<path d="M11 4a8.5 8.5 0 1 0 9 9h-9z"/><path d="M14 3.5a8 8 0 0 1 6.5 6.5H14z"/>',
  donut: '<path d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zm0 5a4 4 0 1 1 0 8a4 4 0 0 1 0-8z" fill-rule="evenodd"/>',
  scatter: '<circle cx="6" cy="17" r="2.2"/><circle cx="10" cy="10" r="2.2"/><circle cx="15" cy="14" r="2.2"/><circle cx="18" cy="6" r="2.2"/>',
};
const check = (name: string, label: string) => `<label class="chart-panel__check"><input type="checkbox" data-chart-flag="${name}"> ${label}</label>`;
export const chartPanelMarkup = `
    <aside class="doc-side chart-panel" data-chart-panel hidden aria-labelledby="chart-panel-title">
      <div class="doc-side__header"><h2 id="chart-panel-title">Chart</h2><button type="button" class="doc-bar__icon" data-chart-close title="Close" aria-label="Close the chart panel"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <fieldset class="chart-panel__kinds" data-chart-kinds><legend class="visually-hidden">Kind of chart</legend>
        ${CHART_KINDS.map((kind) => `<label><input type="radio" name="chart-kind" value="${kind}"><span><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${KIND_ICONS[kind]}</svg>${KIND_NAMES[kind]}</span></label>`).join('\n        ')}
      </fieldset>
      <label class="chart-panel__field"><span>Title</span><input type="text" data-chart-title placeholder="No title" autocomplete="off"></label>
      <div class="chart-panel__field"><label for="chart-cells">Cells it shows</label><span class="chart-panel__cells"><input id="chart-cells" type="text" data-chart-cells autocomplete="off" spellcheck="false" placeholder="A1:C10"><button type="button" class="button" data-chart-use title="Select cells in the sheet first, then press this">Use selected cells</button></span></div>
      <p class="doc-side__hint" data-chart-note role="status"></p>
      <div class="chart-panel__checks">
        ${check('heads', 'The first row is headings')}
        ${check('names', 'The first column is labels')}
        ${check('byRow', 'Each row gets its own color')}
      </div>
      <h3>Look</h3>
      <div class="chart-panel__checks">
        ${check('key', 'Show what the colors mean')}
        ${check('values', 'Write the numbers on it')}
        ${check('stacked', 'Stacked')}
        ${check('smooth', 'Smooth lines')}
      </div>
      <div data-chart-colors-box><h3>Colors</h3><div class="chart-panel__colors" data-chart-colors></div><button type="button" class="form-link-button" data-chart-colors-reset>Use the usual colors</button></div>
      <button type="button" class="button button--danger chart-panel__delete" data-chart-delete><i class="fa-solid fa-trash" aria-hidden="true"></i> Delete chart</button>
    </aside>`;
