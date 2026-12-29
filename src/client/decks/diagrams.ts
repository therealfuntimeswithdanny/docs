import {
  colorIn, type DiagramItem, type DiagramKind, type Fill, type Item, type LineItem, mixed, para, readableOn, type RunStyle, type ShapeItem, type Theme,
} from './model.ts';

// Diagrams that lay themselves out: a list of entries becomes shapes and lines
// in the diagram's own box. Slides draw those, PowerPoint files hold them, and
// "Turn into shapes" puts them on the slide.

export const DIAGRAMS: Array<{ id: DiagramKind; name: string; icon: string; hint: string; sample: Array<[string, number?]> }> = [
  { id: 'process', name: 'Steps in a row', icon: 'fa-arrow-right-long', hint: 'One thing after another', sample: [['Plan'], ['Make'], ['Check'], ['Share']] },
  { id: 'chevrons', name: 'Chevrons', icon: 'fa-angles-right', hint: 'Stages that lead on', sample: [['Discover'], ['Define'], ['Design'], ['Deliver']] },
  { id: 'cycle', name: 'Cycle', icon: 'fa-rotate', hint: 'Steps that go round again', sample: [['Ask'], ['Try'], ['Measure'], ['Learn']] },
  { id: 'tree', name: 'Tree', icon: 'fa-sitemap', hint: 'Who or what belongs under what', sample: [['Whole team'], ['Design', 1], ['Build', 1], ['Front', 2], ['Back', 2], ['Support', 1]] },
  { id: 'timeline', name: 'Timeline', icon: 'fa-timeline', hint: 'Dates and what happened', sample: [['Spring: first idea'], ['Summer: prototype'], ['Autumn: early users'], ['Winter: launch']] },
  { id: 'pyramid', name: 'Pyramid', icon: 'fa-caret-up', hint: 'Layers that build up', sample: [['Goal'], ['Strategy'], ['Projects'], ['Daily work']] },
  { id: 'funnel', name: 'Funnel', icon: 'fa-filter', hint: 'Fewer at each step', sample: [['Visited'], ['Signed up'], ['Used it'], ['Stayed']] },
  { id: 'matrix', name: 'Two by two', icon: 'fa-table-cells-large', hint: 'Four quarters to compare', sample: [['Do first'], ['Schedule'], ['Hand over'], ['Drop']] },
  { id: 'venn', name: 'Overlap', icon: 'fa-circle-half-stroke', hint: 'What things share', sample: [['Useful'], ['Possible'], ['Lovely']] },
  { id: 'steps', name: 'Staircase', icon: 'fa-stairs', hint: 'Progress upwards', sample: [['Start'], ['Practice'], ['Improve'], ['Master']] },
  { id: 'list', name: 'Cards', icon: 'fa-list-ul', hint: 'Points side by side', sample: [['First point'], ['Second point'], ['Third point']] },
  { id: 'radial', name: 'Hub and spokes', icon: 'fa-circle-nodes', hint: 'One idea and what surrounds it', sample: [['Main idea'], ['Reason'], ['Example'], ['Risk'], ['Next step'], ['Owner']] },
];
export const diagramNodes = (kind: DiagramKind) => (DIAGRAMS.find((d) => d.id === kind) ?? DIAGRAMS[0]).sample.map(([t, level = 0]) => ({ t, level }));

type Style = { fill?: Fill; line?: ShapeItem['line']; text: string };

export function diagramParts(item: DiagramItem, theme: Theme): Item[] {
  const { w, h, kind } = item;
  const nodes = item.nodes.length ? item.nodes : [{ t: '', level: 0 }];
  const count = nodes.length;
  const out: Item[] = [];
  const r = Math.round;
  const tone = (i: number) => (item.colors === 'many' ? `a${(i % 6) + 1}` : 'a1');
  const style = (i: number): Style => {
    const color = colorIn(theme, tone(i));
    if (item.look === 'outline') return { line: { color: tone(i), w: 5 }, text: 'text' };
    if (item.look === 'soft') return { fill: { type: 'solid', color: mixed(theme.colors.bg, color, 0.18) }, text: 'text' };
    return { fill: { type: 'solid', color: tone(i) }, text: readableOn(theme, color) };
  };
  // The same size of text for all of them, as big as the longest allows.
  const sizeFor = (bw: number, bh: number, room = 0.86) => {
    const longest = Math.max(4, ...nodes.map((node) => Math.max(...node.t.split(/\s+/).map((word) => word.length), node.t.length / Math.max(1, Math.floor(bh / 60)))));
    return Math.max(16, Math.min(44, r(Math.min((bw * room - 24) / (longest * 0.6), bh * 0.42))));
  };
  // An entry's own shape is n{its place}, which connectors hold on to.
  const box = (i: number, geom: string, x: number, y: number, bw: number, bh: number, more: Partial<ShapeItem> & { size?: number; run?: RunStyle; align?: 'left' | 'center' | 'right'; valign?: 'top' | 'middle' | 'bottom' } = {}) => {
    const { size = sizeFor(bw, bh), run, align = 'center', valign = 'middle', ...rest } = more;
    const { text, ...look } = style(i);
    out.push({
      id: `n${i}`, type: 'shape', geom, x: r(x), y: r(y), w: Math.max(1, r(bw)), h: Math.max(1, r(bh)), ...look,
      text: { paras: [para(nodes[i]?.t ?? '', { align, size, color: text, ...run })], valign, inset: 12, fit: 'shrink' }, ...rest,
    });
  };
  const line = (x1: number, y1: number, x2: number, y2: number, more: Partial<LineItem> = {}) => out.push({
    id: `d${out.length + 1}`, type: 'line', kind: 'straight', x: r(Math.min(x1, x2)), y: r(Math.min(y1, y2)), w: r(Math.abs(x2 - x1)), h: r(Math.abs(y2 - y1)),
    ...(x2 < x1 ? { flipH: true } : {}), ...(y2 < y1 ? { flipV: true } : {}), line: { color: 'text2', w: 4 }, ...more,
  });

  switch (kind) {
    case 'process': {
      // In rows, when there are too many for one.
      const per = count <= 5 && w > h * 1.4 ? count : Math.min(count, Math.max(1, Math.round(Math.sqrt((count * w) / h) * 0.95)));
      const rows = Math.ceil(count / per);
      const gap = Math.min(90, w / (per * 5));
      const bw = (w - gap * (per - 1)) / per;
      const bh = Math.min((h - gap * (rows - 1)) / rows, bw * 0.9);
      const top = (h - rows * bh - (rows - 1) * gap) / 2;
      nodes.forEach((_, i) => {
        const [row, col] = [Math.floor(i / per), i % per];
        const [x, y] = [col * (bw + gap), top + row * (bh + gap)];
        if (i && col) line(x - gap, y + bh / 2, x, y + bh / 2, { end: 'arrow', from: { item: `n${i - 1}`, side: 1 }, to: { item: `n${i}`, side: 3 } });
        else if (i) line((per - 1) * (bw + gap) + bw / 2, y - gap, bw / 2, y, { kind: 'elbow', end: 'arrow', from: { item: `n${i - 1}`, side: 2 }, to: { item: `n${i}`, side: 0 } });
        box(i, 'roundRect', x, y, bw, bh, { adj: 120 });
      });
      break;
    }
    case 'chevrons': {
      const tip = Math.min(h * 0.4, w / (count * 3), 90);
      const bw = (w + (count - 1) * (tip - 10)) / count;
      const bh = Math.min(h, bw * 0.75);
      nodes.forEach((_, i) => box(i, i ? 'chevron' : 'pointer', i * (bw - tip + 10), (h - bh) / 2, bw, bh, { adj: r((tip / bh) * 1000), size: sizeFor(bw - tip, bh, 0.95) }));
      break;
    }
    case 'cycle': {
      const side = Math.min(w / (count > 6 ? 5 : 3.6), h / (count > 6 ? 4.6 : 3.4));
      const [bw, bh] = [Math.min(side * 1.5, w / 3), side * 0.86];
      const [rx, ry] = [(w - bw) / 2, (h - bh) / 2];
      const at = (i: number): [number, number] => { const a = (i * 2 * Math.PI) / count - Math.PI / 2; return [w / 2 + rx * Math.cos(a), h / 2 + ry * Math.sin(a)]; };
      if (count > 1) nodes.forEach((_, i) => {
        // From the edge of one box to the edge of the next.
        const [x1, y1] = at(i);
        const [x2, y2] = at(i + 1);
        const [dx, dy] = [x2 - x1, y2 - y1];
        const cut = Math.min(Math.abs((bw / 2 + 12) / (dx || 1e-6)), Math.abs((bh / 2 + 12) / (dy || 1e-6)));
        if (cut < 0.46) line(x1 + dx * cut, y1 + dy * cut, x2 - dx * cut, y2 - dy * cut, { end: 'arrow' });
      });
      nodes.forEach((_, i) => { const [x, y] = at(i); box(i, 'roundRect', x - bw / 2, y - bh / 2, bw, bh, { adj: 250 }); });
      break;
    }
    case 'tree': {
      type Node = { i: number; depth: number; kids: Node[]; x: number; span: number };
      const roots: Node[] = [];
      const stack: Node[] = [];
      nodes.forEach(({ level }, i) => {
        while (stack.length && nodes[stack[stack.length - 1].i].level >= level) stack.pop();
        const parent = stack[stack.length - 1];
        const node: Node = { i, depth: parent ? parent.depth + 1 : 0, kids: [], x: 0, span: 1 };
        (parent ? parent.kids : roots).push(node);
        stack.push(node);
      });
      const measure = (node: Node): number => { node.span = Math.max(1, node.kids.reduce((sum, kid) => sum + measure(kid), 0)); return node.span; };
      const total = roots.reduce((sum, root) => sum + measure(root), 0);
      const deepest = (list: Node[]): number => Math.max(0, ...list.map((node) => Math.max(node.depth, deepest(node.kids))));
      const levels = deepest(roots) + 1;
      const cell = w / total;
      const [bw, rowH] = [Math.min(cell * 0.88, 360), h / levels];
      const bh = Math.min(rowH * 0.62, 150);
      const top = (h - (levels - 1) * rowH - bh) / 2;
      const place = (list: Node[], from: number) => {
        let x = from;
        for (const node of list) { place(node.kids, x); node.x = node.kids.length ? (node.kids[0].x + node.kids[node.kids.length - 1].x) / 2 : x + node.span / 2; x += node.span; }
      };
      place(roots, 0);
      const size = sizeFor(bw, bh);
      const drawLines = (node: Node) => node.kids.forEach((kid) => {
        const [y1, y2] = [top + node.depth * rowH + bh, top + kid.depth * rowH];
        const same = Math.abs(node.x - kid.x) * cell < 1;
        line(node.x * cell, y1, kid.x * cell, y2, { kind: same ? 'straight' : 'elbow', from: { item: `n${node.i}`, side: 2 }, to: { item: `n${kid.i}`, side: 0 } });
        drawLines(kid);
      });
      roots.forEach(drawLines);
      const drawBox = (node: Node) => { box(node.i, 'roundRect', node.x * cell - bw / 2, top + node.depth * rowH, bw, bh, { adj: 120, size }); node.kids.forEach(drawBox); };
      roots.forEach(drawBox);
      break;
    }
    case 'timeline': {
      const step = w / count;
      const y = h / 2;
      line(0, y, w, y, { line: { color: 'text2', w: 6 }, end: 'triangle' });
      nodes.forEach((node, i) => {
        const x = step * (i + 0.42);
        const above = i % 2 === 0;
        const [, date, rest] = /^([^:]{1,40}):\s*(.+)$/s.exec(node.t) ?? [undefined, undefined, node.t];
        const tall = h / 2 - 60;
        line(x, y, x, above ? y - 46 : y + 46, { line: { color: tone(i), w: 4 } });
        out.push({ id: `d${out.length + 1}`, type: 'shape', geom: 'ellipse', x: r(x - 17), y: r(y - 17), w: 34, h: 34, fill: { type: 'solid', color: tone(i) }, line: { color: 'bg', w: 6 } });
        const size = Math.max(18, Math.min(34, r(step / 9)));
        const wide = Math.min(step * 1.7, w - (x - step * 0.4));
        out.push({
          id: `d${out.length + 1}`, type: 'shape', geom: 'rect', x: r(Math.max(0, x - step * 0.4)), y: r(above ? y - 52 - tall : y + 52), w: r(wide), h: r(Math.max(20, tall)),
          text: { paras: [...(date ? [para(date, { b: true, size, color: tone(i) === 'a1' || item.colors !== 'many' ? 'a1' : 'text' })] : []), para(rest, { size, color: 'text', b: !date })], valign: above ? 'bottom' : 'top', inset: 6, fit: 'shrink' },
        });
      });
      break;
    }
    case 'pyramid': case 'funnel': {
      const gap = 8;
      const bh = (h - gap * (count - 1)) / count;
      const wide = Math.min(w, h * 1.5);
      const left = (w - wide) / 2;
      const widthAt = (y: number) => (kind === 'pyramid' ? y / h : 1 - (y / h) * 0.72) * wide;
      nodes.forEach((_, i) => {
        const y = i * (bh + gap);
        const [a, b] = [widthAt(y), widthAt(y + bh)];
        const big = Math.max(a, b);
        const inset = Math.abs(a - b) / 2;
        const upside = kind === 'funnel';
        const point = kind === 'pyramid' && i === 0;
        const { text } = style(i);
        box(i, point ? 'triangle' : 'trapezoid', left + (wide - big) / 2, y, big, bh, {
          ...(point ? {} : { adj: r((inset / Math.min(big, bh)) * 1000) }), ...(upside ? { flipV: true } : {}),
          text: { paras: [para(point ? '' : nodes[i].t, { align: 'center', size: sizeFor(Math.min(a, b) * 0.95, bh), color: text })], valign: 'middle', inset: 6, fit: 'shrink' },
        });
        // The tip is too narrow for words, so they go beside it.
        if (point) {
          const size = sizeFor(w * 0.3, bh);
          out.push({ id: `d${out.length + 1}`, type: 'shape', geom: 'rect', x: r(w / 2 + big / 2 * 0.62), y: r(y), w: r(Math.max(120, w / 2 - big * 0.31)), h: r(bh), text: { paras: [para(nodes[i].t, { size, b: true, color: 'text' })], valign: 'middle', inset: 8, fit: 'shrink' } });
        }
      });
      break;
    }
    case 'matrix': {
      const gap = 14;
      const [bw, bh] = [(w - gap) / 2, (h - gap) / 2];
      const rows = Math.ceil(Math.max(4, count) / 2);
      const tall = rows > 2 ? (h - gap * (rows - 1)) / rows : bh;
      nodes.forEach((_, i) => box(i, 'roundRect', (i % 2) * (bw + gap), Math.floor(i / 2) * (tall + gap), bw, tall, { adj: 60 }));
      break;
    }
    case 'venn': {
      const shown = Math.min(count, 5);
      const d = shown === 1 ? Math.min(w, h) : shown === 2 ? Math.min(h, w / 1.65) : Math.min(w, h) / (shown === 3 ? 1.62 : 1.72);
      const reach = shown === 1 ? 0 : shown === 2 ? d * 0.325 : d * 0.36;
      for (let i = 0; i < shown; i += 1) {
        const a = shown === 2 ? i * Math.PI + Math.PI : (i * 2 * Math.PI) / shown - Math.PI / 2;
        const [cx, cy] = [w / 2 + reach * Math.cos(a), h / 2 + (shown === 3 ? d * 0.06 : 0) + reach * Math.sin(a)];
        const many = `a${(i % 6) + 1}`;
        out.push({ id: `d${out.length + 1}`, type: 'shape', geom: 'ellipse', x: r(cx - d / 2), y: r(cy - d / 2), w: r(d), h: r(d), ...(item.look === 'outline' ? { line: { color: many, w: 6 } } : { fill: { type: 'solid', color: many, alpha: item.look === 'soft' ? 18 : 38 } }) });
      }
      for (let i = 0; i < shown; i += 1) {
        const a = shown === 2 ? i * Math.PI + Math.PI : (i * 2 * Math.PI) / shown - Math.PI / 2;
        const far = shown === 1 ? 0 : reach + d * 0.16;
        const [cx, cy] = [w / 2 + far * Math.cos(a), h / 2 + (shown === 3 ? d * 0.06 : 0) + far * Math.sin(a)];
        out.push({ id: `d${out.length + 1}`, type: 'shape', geom: 'rect', x: r(cx - d * 0.25), y: r(cy - d * 0.15), w: r(d * 0.5), h: r(d * 0.3), text: { paras: [para(nodes[i].t, { align: 'center', size: Math.max(18, Math.min(40, r(d / 13))), b: true, color: 'text' })], valign: 'middle', inset: 0, fit: 'shrink' } });
      }
      break;
    }
    case 'steps': {
      const gap = 10;
      const bw = (w - gap * (count - 1)) / count;
      nodes.forEach((_, i) => { const tall = (h * (i + 1)) / count; box(i, 'rect', i * (bw + gap), h - tall, bw, tall, { valign: 'top', size: sizeFor(bw, h / count) }); });
      break;
    }
    case 'list': {
      const per = Math.min(count, w > h * 1.1 ? (count > 4 ? Math.ceil(count / 2) : count) : 1);
      const rows = Math.ceil(count / per);
      const gap = 24;
      const [bw, bh] = [(w - gap * (per - 1)) / per, (h - gap * (rows - 1)) / rows];
      nodes.forEach((node, i) => {
        const [x, y] = [(i % per) * (bw + gap), Math.floor(i / per) * (bh + gap)];
        const back = mixed(theme.colors.bg, colorIn(theme, tone(i)), item.look === 'solid' || !item.look ? 0.14 : 0.07);
        out.push({
          id: `d${out.length + 1}`, type: 'shape', geom: 'rect', x: r(x), y: r(y), w: r(bw), h: r(bh), ...(item.look === 'outline' ? { line: { color: tone(i), w: 4 } } : { fill: { type: 'solid', color: back } }),
          text: { paras: [para(node.t, { size: sizeFor(bw * 0.95, Math.min(bh, 220)), color: 'text' })], valign: 'middle', inset: 34, fit: 'shrink' },
        });
        out.push({ id: `d${out.length + 1}`, type: 'shape', geom: 'rect', x: r(x), y: r(y), w: per === 1 ? 12 : r(bw), h: per === 1 ? r(bh) : 12, fill: { type: 'solid', color: tone(i) } });
      });
      break;
    }
    case 'radial': {
      const around = count - 1;
      const d = Math.min(w, h) * (around > 6 ? 0.22 : 0.27);
      const [bw, bh] = [Math.min(d * 1.35, w / 3.4), d];
      const [rx, ry] = [(w - bw) / 2, (h - bh) / 2];
      const at = (i: number): [number, number] => { const a = (i * 2 * Math.PI) / Math.max(1, around) - Math.PI / 2; return [w / 2 + rx * Math.cos(a), h / 2 + ry * Math.sin(a)]; };
      for (let i = 0; i < around; i += 1) {
        // From one oval's edge to the other's.
        const [x, y] = at(i);
        const [dx, dy] = [x - w / 2, y - h / 2];
        const reach = 1 / Math.hypot(dx / (bw / 2), dy / (bh / 2));
        line(w / 2 + dx * reach * 1.24, h / 2 + dy * reach * 1.24, x - dx * reach, y - dy * reach);
      }
      box(0, 'ellipse', w / 2 - bw * 0.62, h / 2 - bh * 0.62, bw * 1.24, bh * 1.24, { run: { b: true }, size: sizeFor(bw * 1.24, bh * 1.24, 0.72) });
      for (let i = 0; i < around; i += 1) { const [x, y] = at(i); box(i + 1, 'ellipse', x - bw / 2, y - bh / 2, bw, bh, { size: sizeFor(bw, bh, 0.72) }); }
      break;
    }
    default:
  }
  return out;
}

// The parts as things on the slide, where the diagram is.
export function diagramToItems(item: DiagramItem, theme: Theme, newId: () => string): Item[] {
  const group = newId();
  const parts = diagramParts(item, theme);
  const ids = new Map(parts.map((part) => [part.id, newId()]));
  const moved = (part: Item) => (part.type === 'line' ? {
    ...(part.from ? { from: { ...part.from, item: ids.get(part.from.item)! } } : {}), ...(part.to ? { to: { ...part.to, item: ids.get(part.to.item)! } } : {}),
  } : {});
  return parts.map((part) => ({ ...part, ...moved(part), id: ids.get(part.id)!, x: part.x + item.x, y: part.y + item.y, group, ...(item.alpha === undefined ? {} : { alpha: item.alpha }) }) as Item);
}
