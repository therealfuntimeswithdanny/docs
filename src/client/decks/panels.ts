import { EFFECTS, type Anim, type ChartItem, CHART_KINDS, type Color, type Deck, type DiagramItem, type Direction, type EffectClass, type Fill, type ImageItem, isIcon, type Item, type Layout, type LineEnd, type LineItem,
  type MediaItem, newId, PATTERNS, type ShapeItem, type Slide, type Stroke, type TableItem, type Transition, TRANSITIONS, type TransitionType } from './model.ts';
import { featureOn } from '../features.ts';
import { PATHS } from './animate.ts';
import { rangeOf, type Cells } from './arrange.ts';
import { button, check, color, h, iconButton, number, row, section, segments, select, slider, text } from './controls.ts';
import { DIAGRAMS } from './diagrams.ts';
import { GEOMS, geomOf } from './geom.ts';
import { type FileUrl, fitText, renderLayout, renderSlide, scaleTo } from './render.ts';
import { THEMES, themed, themeInfo } from './themes.ts';
import type { TextPatch, TextState } from './text.ts';

// The panel on the right: how the chosen things look, the theme and background,
// transitions and animations, and everything on the slide in order.

export type PanelName = 'format' | 'design' | 'animate' | 'layers' | 'layouts';
export type EditorApi = {
  deck: () => Deck;
  slide: () => Slide | undefined;
  layout: () => Layout | undefined;
  // Set while layouts or the master are being edited.
  master: () => boolean;
  items: () => Item[];
  // What's chosen, with what it takes from its layout.
  chosen: () => Item[];
  select: (ids: string[]) => void;
  // `key`: changes with the same one, one after another, are one step to undo.
  change: (update: (item: Item) => Item, key?: string) => void;
  changeItems: (update: (items: Item[]) => Item[], key?: string) => void;
  changeSlides: (update: (slide: Slide) => Slide, key?: string, all?: boolean) => void;
  changeDeck: (update: (deck: Deck) => Deck, key?: string) => void;
  ground: () => Fill | undefined;
  setGround: (fill: Fill | undefined, all?: boolean) => void;
  textState: () => TextState | undefined;
  setText: (patch: TextPatch, key?: string) => void;
  cells: () => Cells | undefined;
  run: (id: string) => void;
  url: FileUrl;
  pickImage: () => Promise<Extract<Fill, { type: 'image' }>['blob'] | undefined>;
  setPlace: (box: { x?: number; y?: number; w?: number; h?: number; rot?: number }) => void;
  editData: (item: ChartItem) => void;
  updateChart: (item: ChartItem) => void;
  preview: (what: 'slide' | string[]) => void;
  selectedAnims: () => string[];
  selectAnims: (ids: string[]) => void;
  drawPath: (done: (path: string) => void) => void;
  nameOf: (item: Item) => string;
  setTheme: (id: string) => void;
};

const DASH_NAMES = [['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted'], ['dashdot', 'Dash and dot']] as const;
const END_NAMES: Array<[LineEnd, string]> = [['none', 'None'], ['arrow', 'Arrow'], ['triangle', 'Triangle'], ['circle', 'Circle'], ['diamond', 'Diamond'], ['bar', 'Bar']];
const PATTERN_NAMES: Record<typeof PATTERNS[number], string> = { dots: 'Dots', grid: 'Grid', lines: 'Lines', diagonal: 'Diagonal', cross: 'Crossed', waves: 'Waves', checks: 'Checks' };
const CHART_NAMES: Record<typeof CHART_KINDS[number], string> = { column: 'Columns', bar: 'Bars', line: 'Lines', area: 'Areas', pie: 'Pie', donut: 'Donut', scatter: 'Scatter' };
export const TRANSITION_NAMES: Record<TransitionType, string> = { none: 'None', fade: 'Fade', dissolve: 'Dissolve', push: 'Push', cover: 'Cover', uncover: 'Uncover', wipe: 'Wipe', split: 'Split', zoom: 'Zoom', flip: 'Flip', cube: 'Cube', gallery: 'Gallery', iris: 'Iris', blinds: 'Blinds', clock: 'Clock', morph: 'Morph' };
const TURNING = new Set<TransitionType>(['push', 'cover', 'uncover', 'wipe', 'split', 'flip', 'cube', 'gallery', 'blinds']);
const DIRECTION_NAMES: Array<[Direction, string]> = [['left', 'Left'], ['right', 'Right'], ['up', 'Up'], ['down', 'Down']];
export const CLASS_NAMES: Record<EffectClass, string> = { in: 'Entrance', em: 'Emphasis', out: 'Exit', path: 'Motion path' };
const cap = (name: string) => name[0].toUpperCase() + name.slice(1);
export const effectName = (name: string) => ({ fly: 'Fly', line: 'Straight line', custom: 'Drawn path' }[name] ?? cap(name));
const WITH_DIRECTION = new Set(['fly', 'float', 'wipe', 'bounce', 'stretch']);
const seconds = { min: 0, max: 60, step: 0.1, scale: 1000, places: 2, unit: 's' };

// --- Fills and lines ---
export function fillFields(ed: EditorApi, title: string, fill: Fill | undefined, set: (fill: Fill | undefined) => void, { none = 'None' }: { none?: string } = {}) {
  const { theme } = ed.deck();
  const kind = fill?.type ?? 'none';
  const first: Color = fill && fill.type !== 'image' ? (fill.type === 'gradient' ? fill.from : fill.color) : 'a1';
  const as = (type: string) => {
    if (type === 'none') set(undefined);
    else if (type === 'solid') set({ type: 'solid', color: first });
    else if (type === 'gradient') set({ type: 'gradient', from: first, to: first === 'a2' ? 'a1' : 'a2', angle: 90 });
    else if (type === 'pattern') set({ type: 'pattern', pattern: 'dots', color: first, back: 'bg' });
    else void ed.pickImage().then((blob) => { if (blob) set({ type: 'image', blob }); else ed.select(ed.chosen().map((i) => i.id)); });
  };
  return section(title,
    row('Fill', select(kind, [['none', none], ['solid', 'Color'], ['gradient', 'Gradient'], ['pattern', 'Pattern'], ['image', 'Picture']], as)),
    ...(fill?.type === 'solid' ? [
      row('Color', color(theme, fill.color, (value) => value && set({ ...fill, color: value }), { label: `${title} color` })),
      row('Opacity', slider(fill.alpha ?? 100, (alpha) => { const { alpha: _old, ...rest } = fill; set(alpha < 100 ? { ...rest, alpha } : rest); }, { label: `${title} opacity` })),
    ] : fill?.type === 'gradient' ? [
      row('Colors', color(theme, fill.from, (value) => value && set({ ...fill, from: value }), { label: 'First color' }), color(theme, fill.to, (value) => value && set({ ...fill, to: value }), { label: 'Second color' }), iconButton('Swap colors', 'fa-right-left', () => set({ ...fill, from: fill.to, to: fill.from }))),
      row('Shape', select(fill.radial ? 'radial' : 'linear', [['linear', 'Straight'], ['radial', 'Round']], (v) => { const { radial: _old, ...rest } = fill; set(v === 'radial' ? { ...rest, radial: true } : rest); })),
      ...(fill.radial ? [] : [row('Angle', slider(fill.angle, (angle) => set({ ...fill, angle: angle % 360 }), { max: 359, label: 'Gradient angle' }))]),
    ] : fill?.type === 'pattern' ? [
      row('Pattern', select(fill.pattern, PATTERNS.map((p) => [p, PATTERN_NAMES[p]] as const), (pattern) => set({ ...fill, pattern }))),
      row('Colors', color(theme, fill.color, (value) => value && set({ ...fill, color: value }), { label: 'Pattern color' }), color(theme, fill.back, (value) => value && set({ ...fill, back: value }), { label: 'Color behind the pattern' })),
    ] : fill?.type === 'image' ? [button('Choose another picture', () => as('image'), { icon: 'fa-image' })] : []));
}
export function strokeFields(ed: EditorApi, title: string, line: Stroke | undefined, set: (line: Stroke | undefined) => void, needed = false) {
  const { theme } = ed.deck();
  return section(title,
    row('Color', color(theme, line?.color, (value) => set(value ? { w: 4, ...line, color: value } : undefined), { none: needed ? undefined : 'No line', label: `${title} color` })),
    ...(line ? [
      row('Thickness', number(line.w, (w) => set(w ? { ...line, w } : needed ? line : undefined), { min: 0.5, max: 100, step: 0.5, scale: 2, places: 1, unit: 'pt' })),
      row('Style', select(line.dash ?? 'solid', DASH_NAMES, (dash) => { const { dash: _old, ...rest } = line; set(dash === 'solid' ? rest : { ...rest, dash }); })),
    ] : []));
}

// --- How things look ---
function formatPanel(ed: EditorApi): Node[] {
  const chosen = ed.chosen();
  const { theme } = ed.deck();
  if (!chosen.length) return ed.master() ? [section('', h('p', { class: 'deck-hint' }, 'Choose something on the layout to change how it looks. Changes here show on every slide that uses it.')), ...groundFields(ed)] : [h('p', { class: 'deck-hint' }, 'Choose something on the slide to change how it looks.'), ...groundFields(ed)];
  const [first] = chosen;
  const same = <T extends Item['type']>(...types: T[]) => (chosen.every((item) => (types as string[]).includes(item.type)) ? chosen as Array<Extract<Item, { type: T }>> : undefined);
  const out: Node[] = [];

  const image = same('image')?.[0];
  if (image) {
    const set = (patch: Partial<ImageItem>, key?: string) => ed.change((item) => { const next = { ...item, ...patch } as ImageItem; for (const k of Object.keys(patch) as Array<keyof ImageItem>) if (!patch[k]) delete next[k]; return next; }, key);
    out.push(section('Picture',
      h('div', { class: 'deck-buttons' }, button('Crop', () => ed.run('crop'), { icon: 'fa-crop-simple', disabled: chosen.length > 1 }), button('Replace', () => ed.run('replaceImage'), { icon: 'fa-image', disabled: chosen.length > 1 })),
      row('Shape', select(image.geom ?? 'rect', GEOMS.filter((g) => !g.hole && ['basic', 'art', 'stars'].includes(g.group)).map((g) => [g.id, g.name] as const), (geom) => set({ geom: geom === 'rect' ? undefined : geom }))),
      row('Brightness', slider(image.bright ?? 0, (bright) => set({ bright }, 'bright'), { min: -100, label: 'Brightness' })),
      row('Contrast', slider(image.contrast ?? 0, (contrast) => set({ contrast }, 'contrast'), { min: -100, label: 'Contrast' })),
      row('Color', select(image.tint ?? 'none', [['none', 'As it is'], ['gray', 'Black and white'], ['sepia', 'Sepia']], (tint) => set({ tint: tint === 'none' ? undefined : tint }))),
      image.crop || image.bright || image.contrast || image.tint || image.geom ? button('Reset picture', () => ed.run('resetImage')) : undefined));
  }
  const chart = chosen.length === 1 && first.type === 'chart' ? first : undefined;
  if (chart) {
    const set = (patch: Partial<ChartItem>) => ed.change((item) => { const next = { ...item, ...patch } as ChartItem; for (const k of Object.keys(patch) as Array<keyof ChartItem>) if (!patch[k]) delete next[k]; return next; }, 'chart');
    const round = chart.kind === 'pie' || chart.kind === 'donut';
    out.push(section('Chart',
      row('Type', select(chart.kind, CHART_KINDS.map((k) => [k, CHART_NAMES[k]] as const), (kind) => set({ kind }))),
      row('Title', text(chart.title ?? '', (title) => set({ title: title.trim() }), { placeholder: 'No title' })),
      button('Edit data', () => ed.editData(chart), { icon: 'fa-table' }),
      chart.sheet ? h('div', { class: 'deck-linked' }, h('p', {}, `Linked to “${chart.sheet.title || 'a spreadsheet'}”, ${chart.sheet.range}`), h('div', { class: 'deck-buttons' }, button('Update', () => ed.updateChart(chart), { icon: 'fa-rotate' }), button('Unlink', () => set({ sheet: undefined })))) : undefined,
      check('Show values', Boolean(chart.labels), (labels) => set({ labels })),
      check('Show legend', Boolean(chart.legend), (legend) => set({ legend })),
      !round && chart.kind !== 'scatter' ? check('Stack the series', Boolean(chart.stacked), (stacked) => set({ stacked })) : undefined,
      chart.kind === 'line' || chart.kind === 'area' ? check('Smooth lines', Boolean(chart.smooth), (smooth) => set({ smooth })) : undefined));
    if (!round) out.push(section('Series colors', ...chart.series.map((series, i) => row(series.name || `Series ${i + 1}`, color(theme, series.color ?? `a${(i % 6) + 1}`, (value) => set({ series: chart.series.map((s, n) => { if (n !== i) return s; const { color: _old, ...rest } = s; return value ? { ...rest, color: value } : rest; }) }), { none: 'From the theme', label: `Color of ${series.name || `series ${i + 1}`}` })))));
  }
  const diagram = chosen.length === 1 && first.type === 'diagram' ? first : undefined;
  if (diagram) {
    const set = (patch: Partial<DiagramItem>) => ed.change((item) => ({ ...item, ...patch }) as Item, 'diagram');
    const lines = diagram.nodes.map(({ t, level }) => `${'  '.repeat(level)}${t}`).join('\n');
    const area = h('textarea', { class: 'deck-text deck-text--outline', rows: Math.min(14, Math.max(5, diagram.nodes.length + 1)), 'aria-label': 'Diagram text', spellcheck: 'true' });
    area.value = lines;
    area.addEventListener('input', () => set({ nodes: area.value.split('\n').slice(0, 40).map((line) => { const [, space, t] = /^(\s*)(.*)$/.exec(line)!; return { t: t.slice(0, 500), level: Math.min(4, Math.floor(space.replace(/\t/g, '  ').length / 2)) }; }).filter((n, i, all) => n.t || i < all.length - 1 || i === 0) }));
    area.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      event.preventDefault();
      const [start, end] = [area.selectionStart, area.selectionEnd];
      const from = area.value.lastIndexOf('\n', start - 1) + 1;
      const old = area.value.slice(from, end);
      const next = old.split('\n').map((line) => (event.shiftKey ? line.replace(/^ {1,2}/, '') : `  ${line}`)).join('\n');
      area.setRangeText(next, from, end, 'end');
      area.dispatchEvent(new Event('input'));
    });
    out.push(section('Diagram',
      row('Style', select(diagram.kind, DIAGRAMS.map((d) => [d.id, d.name] as const), (kind) => set({ kind }))),
      h('p', { class: 'deck-hint' }, 'One line for each part. Press Tab to put one under another.'), area,
      row('Look', select(diagram.look ?? 'solid', [['solid', 'Filled'], ['soft', 'Soft'], ['outline', 'Outline']], (look) => set({ look }))),
      row('Colors', select(diagram.colors ?? 'one', [['one', 'One color'], ['many', 'Many colors']], (colors) => set({ colors }))),
      button('Turn into shapes', () => ed.run('explode'), { icon: 'fa-shapes', title: 'Each part becomes a shape of its own' })));
  }
  const media = chosen.length === 1 && first.type === 'media' ? first : undefined;
  if (media) {
    const set = (patch: Partial<MediaItem>) => ed.change((item) => { const next = { ...item, ...patch } as MediaItem; for (const k of Object.keys(patch) as Array<keyof MediaItem>) if (!patch[k]) delete next[k]; return next; });
    const time = (key: 'from' | 'to', label: string) => row(label, number(media[key], (v) => set({ [key]: v }), { min: 0, max: 86_400, step: 1, scale: 1000, places: 1, unit: 's' }));
    out.push(section(media.kind === 'audio' ? 'Sound' : 'Video',
      media.kind !== 'youtube' ? check('Play when the slide opens', Boolean(media.auto), (auto) => set({ auto })) : h('p', { class: 'deck-hint' }, 'It plays from YouTube when you press it. Nothing loads from YouTube before that.'),
      media.kind !== 'youtube' ? check('Repeat', Boolean(media.loop), (loop) => set({ loop })) : undefined,
      media.kind === 'video' ? check('No sound', Boolean(media.mute), (mute) => set({ mute })) : undefined,
      time('from', 'Start at'), media.kind !== 'youtube' ? time('to', 'End at') : undefined));
  }
  const table = chosen.length === 1 && first.type === 'table' ? first : undefined;
  if (table) {
    const set = (patch: Partial<TableItem>) => ed.change((item) => { const next = { ...item, ...patch } as TableItem; if (!next.header) delete next.header; if (!next.tone) delete next.tone; return next; });
    const cells = ed.cells();
    const box = cells && rangeOf(cells);
    out.push(section('Table',
      row('Look', select(table.look ?? 'plain', [['plain', 'Lines between rows'], ['banded', 'Striped'], ['grid', 'Grid'], ['minimal', 'No lines']], (look) => set({ look }))),
      row('Color', color(theme, table.tone ?? 'a1', (tone) => set({ tone }), { none: 'From the theme', label: 'Table color' })),
      check('Header row', Boolean(table.header), (header) => set({ header })),
      h('div', { class: 'deck-buttons' }, iconButton('Row above', 'fa-arrow-up', () => ed.run('rowAbove')), iconButton('Row below', 'fa-arrow-down', () => ed.run('rowBelow')), iconButton('Column left', 'fa-arrow-left', () => ed.run('colLeft')), iconButton('Column right', 'fa-arrow-right', () => ed.run('colRight'))),
      box ? h('div', { class: 'deck-buttons' }, button('Delete row', () => ed.run('deleteRow')), button('Delete column', () => ed.run('deleteCol'))) : undefined,
      box && (box.top !== box.bottom || box.left !== box.right) ? button('Merge cells', () => ed.run('mergeCells')) : box && (table.cells[box.top]?.[box.left]?.cs || table.cells[box.top]?.[box.left]?.rs) ? button('Split cell', () => ed.run('splitCells')) : undefined));
    const fill = box ? table.cells[box.top]?.[box.left]?.fill : undefined;
    out.push(fillFields(ed, box ? 'Cell' : 'All cells', fill, (value) => ed.run(`cellFill:${JSON.stringify(value ?? null)}`), { none: 'From the table' }));
  }

  const shapes = same('shape');
  if (shapes) {
    if (chosen.length === 1 && isIcon(first) && featureOn('icons')) out.push(section('Icon', button('Change icon', () => ed.run('changeIcon'), { icon: 'fa-brands fa-font-awesome' })));
    out.push(fillFields(ed, 'Shape', shapes[0].fill, (fill) => ed.change((item) => { const next = { ...item, fill } as ShapeItem; if (!fill) delete next.fill; return next; }, 'fill')));
    if (chosen.length === 1 && shapes[0].geom !== 'custom') out[out.length - 1].appendChild(row('Kind', select(geomOf(shapes[0].geom).id, GEOMS.map((g) => [g.id, g.name] as const), (geom) => ed.change((item) => { const next = { ...item, geom } as ShapeItem; delete next.adj; return next; }))));
  }
  const lines = same('line');
  if (lines) {
    const set = (patch: Partial<LineItem>) => ed.change((item) => { const next = { ...item, ...patch } as LineItem; if (next.start === 'none') delete next.start; if (next.end === 'none') delete next.end; return next; });
    out.push(section('Ends',
      row('Path', select(lines[0].kind, [['straight', 'Straight'], ['elbow', 'With corners'], ['curve', 'Curved']], (kind) => set({ kind }))),
      row('Start', select(lines[0].start ?? 'none', END_NAMES, (start) => set({ start }))), row('End', select(lines[0].end ?? 'none', END_NAMES, (end) => set({ end })))));
  }
  const stroked = same('shape', 'image', 'line', 'draw');
  if (stroked) {
    const needed = stroked.some((item) => item.type === 'line' || item.type === 'draw');
    out.push(strokeFields(ed, needed ? 'Line' : 'Outline', stroked[0].line, (line) => ed.change((item) => { const next = { ...item, line } as ShapeItem; if (!line) delete next.line; return next; }, 'line'), needed));
  }

  const state = ed.textState();
  if (state && (shapes || table)) {
    const body = shapes?.[0].text;
    out.push(section('Text',
      row('Line spacing', select(String([100, 115, 120, 150, 200].includes(state.lh) ? state.lh : 0), [['100', 'Single'], ['115', '1.15'], ['120', '1.2'], ['150', '1.5'], ['200', 'Double'], ...([100, 115, 120, 150, 200].includes(state.lh) ? [] : [['0', String(state.lh / 100)] as const])], (v) => ed.setText({ lh: Number(v) || state.lh }))),
      row('Space before', number(state.before, (before) => ed.setText({ before }), { min: 0, max: 200, scale: 2, places: 1, unit: 'pt' })),
      row('Space after', number(state.after, (after) => ed.setText({ after }), { min: 0, max: 200, scale: 2, places: 1, unit: 'pt' })),
      ...(body && shapes ? [
        row('Top to bottom', segments('Where the text sits', body.valign ?? 'top', [['top', 'Top', 'fa-arrow-up-long'], ['middle', 'Middle', 'fa-arrows-up-down'], ['bottom', 'Bottom', 'fa-arrow-down-long']], (valign) => ed.change((item) => ({ ...item, text: { ...(item as ShapeItem).text!, valign } }) as Item))),
        row('Margin', number(body.inset ?? 12, (inset) => ed.change((item) => ({ ...item, text: { ...(item as ShapeItem).text!, inset } }) as Item), { min: 0, max: 200, scale: 2, places: 1, unit: 'pt' })),
        row('If it’s too long', select(body.fit ?? 'none', [['none', 'Let it run over'], ['shrink', 'Make the text smaller'], ['grow', 'Make the box taller']], (fit) => ed.change((item) => { const next = { ...(item as ShapeItem).text!, fit } as NonNullable<ShapeItem['text']> & { fit?: 'shrink' | 'grow' | 'none' }; if (fit === 'none') delete next.fit; return { ...item, text: next } as Item; }))),
      ] : [])));
  }

  // --- Everything has these ---
  if (chosen.length === 1 && first.type !== 'line') {
    const inch = { scale: 144, places: 2, step: 0.1, unit: 'in' };
    out.push(section('Size and place',
      h('div', { class: 'deck-pairs' },
        row('Width', number(first.w, (w) => ed.setPlace({ w }), { ...inch, min: 0.01 })), row('Height', number(first.h, (hh) => ed.setPlace({ h: hh }), { ...inch, min: 0.01 })),
        row('Left', number(first.x, (x) => ed.setPlace({ x }), inch)), row('Top', number(first.y, (y) => ed.setPlace({ y }), inch)),
        row('Turn', number(first.rot ?? 0, (rot) => ed.setPlace({ rot }), { min: -360, max: 360, unit: '°' })))));
  }
  const shadow = first.shadow;
  const setShadow = (next: Item['shadow'], key = 'shadow') => ed.change((item) => { const copy = { ...item, shadow: next } as Item; if (!next) delete copy.shadow; return copy; }, key);
  out.push(section('Effects',
    row('Opacity', slider(first.alpha ?? 100, (alpha) => ed.change((item) => { const next = { ...item, alpha } as Item; if (alpha >= 100) delete next.alpha; return next; }, 'alpha'), { label: 'Opacity' })),
    check('Shadow', Boolean(shadow), (on) => setShadow(on ? { x: 0, y: 10, blur: 28, color: '#000000', alpha: 32 } : undefined, '')),
    ...(shadow ? [
      row('Color', color(theme, shadow.color, (value) => value && setShadow({ ...shadow, color: value }), { label: 'Shadow color' })), row('Strength', slider(shadow.alpha, (alpha) => setShadow({ ...shadow, alpha }), { label: 'Shadow strength' })),
      row('Blur', slider(shadow.blur, (blur) => setShadow({ ...shadow, blur }), { max: 120, label: 'Shadow blur' })), row('Distance', slider(Math.round(Math.hypot(shadow.x, shadow.y)), (far) => { const angle = Math.atan2(shadow.y, shadow.x) || (shadow.x || shadow.y ? 0 : Math.PI / 2); setShadow({ ...shadow, x: Math.round(Math.cos(angle) * far), y: Math.round(Math.sin(angle) * far) }); }, { max: 80, label: 'Shadow distance' })),
    ] : [])));
  if (chosen.length === 1) out.push(section('Description', h('p', { class: 'deck-hint' }, 'Read aloud to people who can’t see it.'), text(first.alt ?? '', (alt) => ed.change((item) => { const next = { ...item, alt: alt.trim() } as Item; if (!alt.trim()) delete next.alt; return next; }), { lines: 2, label: 'Description' })));
  return out;
}

// --- Theme and background ---
function groundFields(ed: EditorApi): Node[] {
  const own = ed.ground();
  const set = (fill: Fill | undefined) => ed.setGround(fill);
  return [fillFields(ed, 'Background', own, set, { none: ed.master() ? 'From the master' : 'From the theme' }), ...(ed.master() || !own ? [] : [button('Use on every slide', () => ed.setGround(own, true))])];
}
function designPanel(ed: EditorApi): Node[] {
  const { theme, size } = ed.deck();
  const { info, dark } = themeInfo(theme.id);
  const known = THEMES.some((t) => t.id === info.id && theme.id.startsWith(t.id));
  const mode = h('div', { class: 'deck-buttons' }, segments('Light or dark', dark ? 'dark' : 'light', [['light', 'Light', 'fa-sun'], ['dark', 'Dark', 'fa-moon']], (m) => ed.setTheme(`${info.id}${m === 'dark' ? '-dark' : ''}`)));
  const cards = THEMES.map((one) => {
    const id = `${one.id}${dark ? '-dark' : ''}`;
    const card = h('button', { type: 'button', class: 'deck-theme', 'aria-pressed': String(known && one.id === info.id), onclick: () => ed.setTheme(id) }, h('span', { class: 'deck-theme__view' }), h('span', {}, one.name));
    const deck: Deck = { size, ...themed(id, size), slides: [] };
    const layout = deck.layouts[0];
    const slide: Slide = { id: 'theme', layout: layout.id, items: layout.items.filter((i): i is ShapeItem => i.type === 'shape' && ['title', 'subtitle'].includes(i.ph?.type ?? '')).map((i) => ({ id: i.id, type: 'shape', geom: i.geom, x: 0, y: 0, w: 0, h: 0, ph: i.ph, inherit: true, text: { paras: [{ runs: [{ t: i.ph!.type === 'title' ? one.name : 'Aa Bb Cc' }] }] } })) };
    card.firstElementChild!.append(scaleTo(renderSlide({ deck, url: ed.url, mode: 'thumb' }, slide), 128, size));
    return card;
  });
  const { footer = {} } = ed.deck();
  const setFooter = (patch: Partial<NonNullable<Deck['footer']>>) => ed.changeDeck((deck) => { const next = { ...deck.footer, ...patch }; for (const k of Object.keys(next) as Array<keyof typeof next>) if (!next[k]) delete next[k]; const out = { ...deck, footer: next }; if (!Object.keys(next).length) delete (out as Partial<Deck>).footer; return out; });
  return [
    section('Theme', mode, h('div', { class: 'deck-themes' }, ...cards)),
    ...(ed.master() ? [] : groundFields(ed)),
    section('On every slide',
      check('Slide number', Boolean(footer.num), (num) => setFooter({ num })), check('Today’s date', Boolean(footer.date), (date) => setFooter({ date })),
      row('Footer', text(footer.text ?? '', (value) => setFooter({ text: value.trim() }), { placeholder: 'No footer' })),
      footer.num || footer.date || footer.text ? check('Not on title slides', Boolean(footer.skipTitle), (skipTitle) => setFooter({ skipTitle })) : undefined),
    section('', button('Page size…', () => ed.run('pageSetup'), { icon: 'fa-up-right-and-down-left-from-center' }), button('Edit colors, fonts and layouts', () => ed.run('master'), { icon: 'fa-object-group' })),
  ];
}

// --- Layouts, while they're being edited: the theme's own colors and fonts ---
function layoutsPanel(ed: EditorApi): Node[] {
  const { theme } = ed.deck();
  const names = { bg: 'Background', text: 'Text', bg2: 'Soft background', text2: 'Soft text', a1: 'Accent 1', a2: 'Accent 2', a3: 'Accent 3', a4: 'Accent 4', a5: 'Accent 5', a6: 'Accent 6', link: 'Link' } as const;
  const layout = ed.layout();
  return [
    ...(layout ? [section('Layout', row('Name', text(layout.name, (name) => ed.changeDeck((deck) => ({ ...deck, layouts: deck.layouts.map((l) => (l.id === layout.id ? { ...l, name: name.trim().slice(0, 100) || l.name } : l)) })))),
      check('Leave out what’s on the master', Boolean(layout.hideMaster), (on) => ed.changeDeck((deck) => ({ ...deck, layouts: deck.layouts.map((l) => { if (l.id !== layout.id) return l; const { hideMaster: _old, ...rest } = l; return on ? { ...rest, hideMaster: true } : rest; }) }))),
      h('p', { class: 'deck-hint' }, 'Places to fill in:'), h('div', { class: 'deck-buttons' }, ...([['title', 'Title'], ['subtitle', 'Subtitle'], ['body', 'Text'], ['picture', 'Picture']] as const).map(([id, name]) => button(name, () => ed.run(`placeholder:${id}`), { icon: 'fa-plus' }))))] : [h('p', { class: 'deck-hint' }, 'The master is behind every layout. What you put here shows on all slides.')]),
    section('Theme colors', ...(Object.keys(names) as Array<keyof typeof names>).map((key) => {
      const input = h('input', { type: 'color', value: theme.colors[key], 'aria-label': names[key] });
      input.addEventListener('change', () => ed.changeDeck((deck) => ({ ...deck, theme: { ...deck.theme, colors: { ...deck.theme.colors, [key]: input.value } } })));
      return row(names[key], input);
    })),
    section('Theme fonts', row('Headings', button(theme.heading, () => ed.run('headingFont'), { icon: 'fa-font' })), row('Text', button(theme.body, () => ed.run('bodyFont'), { icon: 'fa-font' }))),
    ...groundFields(ed),
  ];
}

// --- Transitions and animations ---
function animatePanel(ed: EditorApi): Node[] {
  const slide = ed.slide();
  if (!slide) return [h('p', { class: 'deck-hint' }, 'Animations are for slides. Close the layouts to add them.')];
  const transition: Transition = slide.transition ?? { type: 'none', ms: 600 };
  const setTransition = (patch: Partial<Transition>, key?: string) => {
    ed.changeSlides((one) => { const next = { ...transition, ...patch }; if (patch.advance === undefined && 'advance' in patch) delete next.advance; if (next.type === 'none' && next.advance === undefined) { const { transition: _old, ...rest } = one; return rest; } return { ...one, transition: next }; }, key);
  };
  const anims = slide.anims ?? [];
  const setAnims = (next: Anim[], key?: string) => ed.changeSlides((one) => { if (next.length) return { ...one, anims: next }; const { anims: _old, ...rest } = one; return rest; }, key);
  const chosen = ed.chosen();
  const picked = ed.selectedAnims();
  const add = (cls: EffectClass, effect: string) => {
    const make = (path?: string) => {
      const next = chosen.map((item, i): Anim => ({ id: newId(), item: item.id, cls, effect, start: i ? 'with' : 'click', ms: cls === 'path' ? 1500 : cls === 'em' ? 800 : 500, ...(WITH_DIRECTION.has(effect) ? { dir: effect === 'wipe' ? 'left' : effect === 'bounce' ? 'up' : 'down' } : {}), ...(path ? { path } : {}) }));
      setAnims([...anims, ...next]);
      ed.selectAnims(next.map((a) => a.id));
      if (cls !== 'path') ed.preview(next.map((a) => a.id));
    };
    if (cls === 'path' && effect === 'custom') ed.drawPath(make); else make(cls === 'path' ? PATHS[effect] : undefined);
  };
  const adder = h('select', { class: 'deck-select deck-select--add', 'aria-label': 'Add an animation', disabled: !chosen.length }, h('option', { value: '' }, chosen.length ? '+ Add an animation' : 'Choose something to animate'),
    ...(Object.keys(EFFECTS) as EffectClass[]).map((cls) => h('optgroup', { label: CLASS_NAMES[cls] }, ...EFFECTS[cls].map((effect) => h('option', { value: `${cls}:${effect}` }, effectName(effect))))));
  adder.addEventListener('change', () => { const [cls, effect] = adder.value.split(':'); if (effect) add(cls as EffectClass, effect); });

  let click = 0;
  const list = h('ol', { class: 'deck-anims' }, ...anims.map((anim, i) => {
    const item = slide.items.find((one) => one.id === anim.item);
    if (anim.start === 'click') click += 1;
    const on = picked.includes(anim.id);
    const set = (patch: Partial<Anim>, key?: string) => setAnims(anims.map((a) => { if (a.id !== anim.id) return a; const next = { ...a, ...patch }; for (const k of Object.keys(patch) as Array<keyof Anim>) if (patch[k] === undefined || patch[k] === false) delete next[k]; return next; }), key);
    const move = (by: number) => { const next = [...anims]; const [one] = next.splice(i, 1); next.splice(i + by, 0, one); setAnims(next); };
    const many = item?.type === 'shape' && (item.text?.paras.filter((p) => p.runs.length).length ?? 0) > 1;
    const card = h('li', { class: `deck-anim${on ? ' is-open' : ''} deck-anim--${anim.cls}`, draggable: 'true', 'data-anim': anim.id },
      h('button', { type: 'button', class: 'deck-anim__head', 'aria-expanded': String(on), onclick: () => { ed.selectAnims(on ? [] : [anim.id]); if (!on && item) ed.select([item.id]); } },
        h('span', { class: 'deck-anim__when', title: anim.start === 'click' ? `Click ${click}` : anim.start === 'with' ? 'Together with the one before' : 'After the one before' }, anim.start === 'click' ? String(click) : h('i', { class: `fa-solid ${anim.start === 'with' ? 'fa-link' : 'fa-clock'}`, 'aria-hidden': 'true' })),
        h('span', { class: 'deck-anim__name' }, h('strong', {}, item ? ed.nameOf(item) : 'Removed'), h('span', {}, `${CLASS_NAMES[anim.cls]}: ${effectName(anim.effect)}`))),
      on ? h('div', { class: 'deck-anim__fields' },
        row('Effect', select(anim.effect, EFFECTS[anim.cls].map((e) => [e, effectName(e)] as const), (effect) => {
          if (anim.cls !== 'path') { set({ effect, dir: WITH_DIRECTION.has(effect) ? anim.dir ?? 'down' : undefined }); return; }
          if (effect === 'custom') ed.drawPath((path) => set({ effect, path })); else set({ effect, path: PATHS[effect] });
        })),
        row('Start', select(anim.start, [['click', 'On click'], ['with', 'With the one before'], ['after', 'After the one before']], (start) => set({ start }))),
        WITH_DIRECTION.has(anim.effect) ? row('From', select(anim.dir ?? 'down', [['left', 'Left'], ['right', 'Right'], ['up', 'Top'], ['down', 'Bottom']], (dir) => set({ dir }))) : undefined,
        !['appear', 'disappear'].includes(anim.effect) ? row('Takes', number(anim.ms, (ms) => set({ ms }), { ...seconds, min: 0.05, label: 'How long it takes' })) : undefined,
        row('Wait first', number(anim.delay ?? 0, (delay) => set({ delay: delay || undefined }), { ...seconds, label: 'Wait first' })),
        anim.cls === 'em' ? row('Times', number(anim.repeat ?? 1, (repeat) => set({ repeat: repeat > 1 ? repeat : undefined }), { min: 1, max: 100 })) : undefined,
        many && anim.cls !== 'path' ? check('One paragraph at a time', Boolean(anim.byPara), (byPara) => set({ byPara })) : undefined,
        h('div', { class: 'deck-buttons' }, iconButton('Play it', 'fa-play', () => ed.preview([anim.id])), iconButton('Earlier', 'fa-arrow-up', () => move(-1), { disabled: i === 0 }), iconButton('Later', 'fa-arrow-down', () => move(1), { disabled: i === anims.length - 1 }), iconButton('Remove', 'fa-trash', () => setAnims(anims.filter((a) => a.id !== anim.id))))) : undefined);
    card.addEventListener('dragstart', (event) => { event.dataTransfer?.setData('application/x-deck-anim', anim.id); });
    card.addEventListener('dragover', (event) => { if (event.dataTransfer?.types.includes('application/x-deck-anim')) { event.preventDefault(); card.classList.add('is-over'); } });
    card.addEventListener('dragleave', () => card.classList.remove('is-over'));
    card.addEventListener('drop', (event) => { const id = event.dataTransfer?.getData('application/x-deck-anim'); const from = anims.findIndex((a) => a.id === id); if (from < 0) return; event.preventDefault(); const next = [...anims]; const [one] = next.splice(from, 1); next.splice(i, 0, one); setAnims(next); });
    return card;
  }));

  return [
    section('Transition to this slide',
      row('Effect', select(transition.type, TRANSITIONS.map((t) => [t, TRANSITION_NAMES[t]] as const), (type) => { setTransition({ type, ms: type === 'morph' && transition.type !== 'morph' ? 1000 : transition.ms, ...(TURNING.has(type) ? { dir: transition.dir ?? 'left' } : {}) }); if (type !== 'none') ed.preview('slide'); })),
      TURNING.has(transition.type) ? row('Moves', select(transition.dir ?? 'left', DIRECTION_NAMES, (dir) => { setTransition({ dir }); ed.preview('slide'); })) : undefined,
      transition.type !== 'none' ? row('Takes', number(transition.ms, (ms) => setTransition({ ms }), { ...seconds, max: 10, label: 'How long the transition takes' })) : undefined,
      transition.type === 'morph' ? h('p', { class: 'deck-hint' }, 'Things on both slides move from one place to the other. Duplicate a slide, move things around on the copy, and use Morph on it. Give two things the same name under “On this slide” to match them.') : undefined,
      check('Go on by itself', transition.advance !== undefined, (on) => setTransition({ advance: on ? 5000 : undefined })),
      transition.advance !== undefined ? row('After', number(transition.advance, (advance) => setTransition({ advance }), { ...seconds, max: 3600, label: 'Go on after' })) : undefined,
      h('div', { class: 'deck-buttons' }, transition.type !== 'none' || transition.advance !== undefined ? button('Use on every slide', () => ed.changeSlides((one) => ({ ...one, transition }), '', true)) : undefined, button('Preview', () => ed.preview('slide'), { icon: 'fa-play' }))),
    section('Animations', adder, anims.length ? list : h('p', { class: 'deck-hint' }, 'Things can come in, move, stand out and leave, each on a click or by themselves.')),
  ];
}

// --- Everything on the slide ---
const ITEM_ICONS: Record<Item['type'], string> = { shape: 'fa-shapes', image: 'fa-image', line: 'fa-slash', draw: 'fa-pen', table: 'fa-table', chart: 'fa-chart-column', diagram: 'fa-diagram-project', media: 'fa-film' };
function layersPanel(ed: EditorApi): Node[] {
  const ids = new Set(ed.chosen().map((i) => i.id));
  const items = [...ed.items()].reverse();
  if (!items.length) return [h('p', { class: 'deck-hint' }, 'There is nothing on this slide yet.')];
  return [h('p', { class: 'deck-hint' }, 'From front to back. Drag to change the order.'), h('ul', { class: 'deck-layers' }, ...items.map((item) => {
    const name = h('input', { type: 'text', class: 'deck-layer__name', value: item.name ?? '', placeholder: ed.nameOf({ ...item, name: undefined } as Item), 'aria-label': 'Name' });
    const set = (patch: Partial<Item>) => ed.changeItems((all) => all.map((one) => { if (one.id !== item.id) return one; const next = { ...one, ...patch } as Item; for (const k of Object.keys(patch) as Array<keyof Item>) if (!patch[k]) delete next[k]; return next; }));
    name.addEventListener('change', () => set({ name: name.value.trim().slice(0, 200) }));
    name.addEventListener('focus', () => { if (!ids.has(item.id)) ed.select([item.id]); });
    const line = h('li', { class: `deck-layer${ids.has(item.id) ? ' is-chosen' : ''}`, draggable: 'true' }, h('button', { type: 'button', class: 'deck-icon', 'aria-label': `Select ${ed.nameOf(item)}`, onclick: (event: MouseEvent) => ed.select(event.shiftKey ? [...ids, item.id] : [item.id]) }, h('i', { class: `fa-solid ${ITEM_ICONS[item.type]}`, 'aria-hidden': 'true' })), name,
      iconButton(item.locked ? 'Unlock' : 'Lock', item.locked ? 'fa-lock' : 'fa-lock-open', () => set({ locked: !item.locked }), { pressed: Boolean(item.locked) }));
    line.addEventListener('dragstart', (event) => { if (document.activeElement === name) { event.preventDefault(); return; } event.dataTransfer?.setData('application/x-deck-layer', item.id); });
    line.addEventListener('dragover', (event) => { if (event.dataTransfer?.types.includes('application/x-deck-layer')) { event.preventDefault(); line.classList.add('is-over'); } });
    line.addEventListener('dragleave', () => line.classList.remove('is-over'));
    line.addEventListener('drop', (event) => {
      const id = event.dataTransfer?.getData('application/x-deck-layer');
      if (!id || id === item.id) return;
      event.preventDefault();
      ed.changeItems((all) => { const moving = all.find((one) => one.id === id); if (!moving) return all; const down = all.indexOf(moving) > all.indexOf(item); const rest = all.filter((one) => one !== moving); const at = rest.indexOf(item) + (down ? 0 : 1); return [...rest.slice(0, at), moving, ...rest.slice(at)]; });
    });
    return line;
  }))];
}

const TITLES: Record<PanelName, string> = { format: 'Format', design: 'Design', animate: 'Transitions and animations', layers: 'On this slide', layouts: 'Master and layouts' };
export function createPanel(root: HTMLElement, ed: EditorApi, onClose: () => void) {
  let name: PanelName | undefined;
  const title = h('h2', {});
  const body = h('div', { class: 'deck-panel__body' });
  root.replaceChildren(h('div', { class: 'doc-side__header' }, title, h('button', { type: 'button', class: 'doc-bar__icon', 'aria-label': 'Close panel', title: 'Close', onclick: () => onClose() }, h('i', { class: 'fa-solid fa-xmark', 'aria-hidden': 'true' }))), body);
  let late = false;
  const draw = () => {
    late = false;
    if (!name) return;
    title.textContent = TITLES[name];
    const { scrollTop } = root;
    // The field someone was in stays where they were.
    const active = document.activeElement as HTMLElement | null;
    const label = active && body.contains(active) ? active.getAttribute('aria-label') ?? active.id : '';
    const at = label ? [...body.querySelectorAll('input, select, textarea, button')].indexOf(active!) : -1;
    body.replaceChildren(...{ format: formatPanel, design: designPanel, animate: animatePanel, layers: layersPanel, layouts: layoutsPanel }[name](ed));
    if (name === 'design') fitText(body);
    root.scrollTop = scrollTop;
    if (at >= 0) (body.querySelectorAll<HTMLElement>('input, select, textarea, button')[at])?.focus({ preventScroll: true });
  };
  // Not while someone types or drags a slider in it: once they're done.
  const update = () => {
    const active = document.activeElement;
    if (active && body.contains(active) && active.matches('textarea, input[type="text"], input[type="range"], input[type="number"]')) { late = true; return; }
    draw();
  };
  body.addEventListener('focusout', () => { if (late) window.setTimeout(() => { if (late) update(); }); });
  body.addEventListener('change', (event) => { if ((event.target as Element).matches('input[type="range"]')) (event.target as HTMLElement).blur(); });
  return { update, draw, get name() { return name; }, show: (next: PanelName | undefined) => { name = next; root.hidden = !next; if (next) { root.scrollTop = 0; draw(); } } };
}

// A small picture of a layout, for menus.
export const layoutPicture = (deck: Deck, layout: Layout, url: FileUrl, width: number) => scaleTo(renderLayout({ deck, url, mode: 'thumb' }, layout), width, deck.size);
