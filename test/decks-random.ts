import type { Contents } from '../src/client/decks/changes.ts';
import { copiedSlide, withColumn, withoutColumns, withoutItems, withoutRows, withRow } from '../src/client/decks/arrange.ts';
import { deckFrom, type Item, newSlide, type Para, type Run, type Slide, type TableItem, type TextBody } from '../src/client/decks/model.ts';
import { newDeck } from '../src/client/decks/themes.ts';
import { sampleDeck } from './deck-sample.ts';
import { typed } from './forms-random.ts';
import type { Random } from './sheets-random.ts';

// Presentations and things done to them at random, as the editor does them: a
// new one each time, which shares what didn't change.
let ids = 0;
const name = () => `n${ids += 1}`;
const samples: Contents[] = [];
export function randomDeck(): Contents {
  // A few slides of the one with everything in it.
  samples[0] ??= { title: 'Plan', deck: sampleDeck() };
  const { deck } = samples[0];
  const pick = deck.slides.filter((slide, index) => index < 2 || slide.items.some((item) => item.type === 'table' || item.type === 'line' || item.type === 'image') || (slide.anims?.length ?? 0) === 1);
  return structuredClone({ title: 'Plan', deck: deckFrom({ ...deck, slides: pick }) });
}

function restyled(r: Random, paras: Para[]): Para[] {
  const { int, pick } = r;
  const at = int(paras.length);
  const para = paras[at];
  const patch = pick<Partial<Run>>([{ b: true }, { i: true }, { size: 30 + int(5) }, { color: pick(['a1', '#ff0000']) }]);
  return pick<() => Para[]>([
    () => paras.map((one, i) => (i === at ? { ...one, align: pick(['left', 'center', 'right']) } : one)),
    () => paras.map((one, i) => (i === at ? { ...one, list: pick(['bullet', 'number']) } : one)),
    // Some letters in the middle.
    () => paras.map((one, i) => {
      const run = one.runs[0];
      if (i !== at || !run || run.t.length < 3) return one;
      const [from, to] = [1, 1 + int(run.t.length - 1)];
      return { ...one, runs: [{ ...run, t: run.t.slice(0, from) }, { ...run, ...patch, t: run.t.slice(from, to) }, { ...run, t: run.t.slice(to) }, ...one.runs.slice(1)].filter((part) => part.t) };
    }),
    // A line split in two, or taken out.
    () => { const run = para.runs[0]; const cut = int((run?.t.length ?? 0) + 1); return run ? [...paras.slice(0, at), { ...para, runs: [{ ...run, t: run.t.slice(0, cut) }].filter((part) => part.t) }, { ...para, runs: [{ ...run, t: run.t.slice(cut) }, ...para.runs.slice(1)].filter((part) => part.t) }, ...paras.slice(at + 1)] : paras; },
    () => (paras.length > 1 ? paras.filter((_, i) => i !== at) : paras),
  ])();
}
const written = (r: Random, body: TextBody | undefined): TextBody => {
  const paras = body?.paras ?? [{ runs: [] }];
  if (r.int(3) === 0) return { ...body, paras: restyled(r, paras) };
  const at = r.int(paras.length);
  return { ...body, paras: paras.map((para, i) => {
    if (i !== at) return para;
    const run = r.int(Math.max(1, para.runs.length));
    const runs = para.runs.length ? para.runs : [{ t: '' }];
    return { ...para, runs: runs.map((one, k) => (k === run ? { ...one, t: typed(r, one.t) } : one)).filter((one) => one.t) };
  }) };
};

export function act(r: Random, contents: Contents): Contents {
  const { int, pick } = r;
  const { deck } = contents;
  const at = int(deck.slides.length);
  const slide = deck.slides[at];
  const withDeck = (more: Partial<typeof deck>): Contents => ({ ...contents, deck: { ...deck, ...more } });
  const withSlide = (next: Slide) => withDeck({ slides: deck.slides.map((one, i) => (i === at ? next : one)) });
  const withItem = (item: Item | undefined, change: (item: any) => Item): Contents => (item ? withSlide({ ...slide, items: slide.items.map((one) => (one === item ? change(one) : one)) }) : contents);
  const item = slide?.items.length ? pick(slide.items) : undefined;
  const move = <T>(list: T[]): T[] => { const out = [...list]; if (out.length) { const [one] = out.splice(int(out.length), 1); out.splice(int(out.length + 1), 0, one); } return out; };
  if (!slide) return withDeck({ slides: [newSlide(deck, 'title')] });
  const table = slide.items.find((one): one is TableItem => one.type === 'table');
  const inTable = (change: (table: TableItem) => TableItem) => withItem(table, change);
  return pick<() => Contents>([
    () => ({ ...contents, title: typed(r, contents.title) }),
    ...Array<() => Contents>(6).fill(() => withItem(item, (one) => ('text' in one || one.type === 'shape' ? { ...one, text: written(r, one.text) } : { ...one, x: one.x + 5 }))),
    () => withItem(item, (one) => ({ ...one, x: int(1500), y: int(900) })), () => withItem(item, (one) => ({ ...one, w: 100 + int(500), h: 100 + int(500) })),
    () => withItem(item, (one) => { const { rot: _r, ...rest } = one; return int(2) ? { ...rest, rot: 1 + int(300) } : rest; }),
    () => withItem(slide.items.find((one) => one.type === 'shape'), (one) => ({ ...one, fill: { type: 'solid', color: pick(['a1', 'a2', '#123456']) } })),
    () => withSlide({ ...slide, items: move(slide.items) }),
    () => withSlide({ ...slide, items: [...slide.items, { id: name(), type: 'shape', geom: 'rect', x: int(500), y: 0, w: 200, h: 100, text: { paras: [{ runs: [{ t: 'New' }] }] } }] }),
    () => (item ? withSlide(withoutItems(slide, new Set([item.id]))) : contents),
    () => (item ? withSlide({ ...slide, anims: [...slide.anims ?? [], { id: name(), item: item.id, cls: 'in', effect: 'fade', start: 'click', ms: 500 }] }) : contents),
    () => (slide.anims ? withSlide({ ...slide, anims: move(slide.anims) }) : contents),
    () => withSlide({ ...slide, notes: typed(r, slide.notes) || undefined }),
    () => withSlide({ ...slide, transition: { type: pick(['fade', 'push']), ms: 500 + int(5) } }),
    () => withSlide({ ...slide, hidden: slide.hidden ? undefined : true }),
    () => withDeck({ slides: move(deck.slides) }),
    () => withDeck({ slides: [...deck.slides.slice(0, at), Object.assign(newSlide(deck, 'content'), { id: name() }), ...deck.slides.slice(at)] }),
    () => (deck.slides.length < 12 ? withDeck({ slides: [...deck.slides, copiedSlide(slide)] }) : contents),
    () => (deck.slides.length > 3 ? withDeck({ slides: deck.slides.filter((one) => one !== slide) }) : contents),
    () => withDeck({ theme: { ...deck.theme, colors: { ...deck.theme.colors, a1: pick(['#111111', '#222222']) } } }),
    () => withDeck({ theme: newDeck(pick(['harbor', 'daylight'])).theme }),
    () => withDeck({ footer: { ...deck.footer, text: typed(r, deck.footer?.text) || undefined } }),
    ...Array<() => Contents>(2).fill(() => inTable((one) => { const [y, x] = [int(one.rows.length), int(one.cols.length)]; return { ...one, cells: one.cells.map((row, i) => row.map((cell, k) => (i === y && k === x ? { ...cell, text: written(r, cell.text) } : cell))) }; })),
    () => inTable((one) => (one.rows.length < 9 ? withRow(one, int(one.rows.length + 1), int(one.rows.length)) : one)),
    () => inTable((one) => (one.cols.length < 9 ? withColumn(one, int(one.cols.length + 1), int(one.cols.length)) : one)),
    () => inTable((one) => { const y = int(one.rows.length); return one.rows.length > 1 ? withoutRows(one, y, y) ?? one : one; }),
    () => inTable((one) => { const x = int(one.cols.length); return one.cols.length > 1 ? withoutColumns(one, x, x) ?? one : one; }),
  ])();
}
