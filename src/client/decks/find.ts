import type { Deck, Item, Para, Run, TextBody } from './model.ts';

// Find and replace in the text on slides, in tables and diagrams, and in the
// speaker notes.

const plain = (text: string, matchCase: boolean) => (matchCase ? text : text.toLowerCase());
export function countIn(text: string, query: string, matchCase: boolean): number {
  if (!query) return 0;
  return plain(text, matchCase).split(plain(query, matchCase)).length - 1;
}
export function replacedText(text: string, query: string, by: string, matchCase: boolean): string {
  if (!query) return text;
  const [hay, needle] = [plain(text, matchCase), plain(query, matchCase)];
  // Some letters change length in lower case; then only exact matches count.
  if (hay.length !== text.length) return text.split(query).join(by);
  let out = '';
  let from = 0;
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, from)) { out += text.slice(from, at) + by; from = at + needle.length; }
  return out + text.slice(from);
}
// A match can run over differently styled words: what goes in looks like where
// the match starts.
export function replacedPara(para: Para, query: string, by: string, matchCase: boolean): Para {
  const text = para.runs.map((run) => run.t).join('');
  const hay = plain(text, matchCase);
  const needle = plain(query, matchCase);
  if (!needle || hay.length !== text.length || !hay.includes(needle)) return para;
  const runs: Run[] = [];
  let runStart = 0;
  const matches: number[] = [];
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) matches.push(at);
  for (const run of para.runs) {
    const end = runStart + run.t.length;
    let t = '';
    let at = runStart;
    for (const match of matches) {
      const stop = match + needle.length;
      if (stop <= runStart || match >= end) continue;
      t += text.slice(at, Math.max(at, match));
      if (match >= runStart) t += by;
      at = Math.min(end, stop);
    }
    t += text.slice(at, end);
    if (t) runs.push({ ...run, t });
    runStart = end;
  }
  return { ...para, runs };
}
const bodyText = (body: TextBody | undefined) => (body?.paras ?? []).map((p) => p.runs.map((r) => r.t).join('')).join('\n');
export function wordsOf(item: Item): string {
  if (item.type === 'shape') return bodyText(item.text);
  if (item.type === 'table') return item.cells.flat().map((cell) => bodyText(cell.text)).join('\n');
  if (item.type === 'diagram') return item.nodes.map((node) => node.t).join('\n');
  return '';
}
export function replacedItem(item: Item, query: string, by: string, matchCase: boolean): Item {
  const body = (text: TextBody): TextBody => ({ ...text, paras: text.paras.map((p) => replacedPara(p, query, by, matchCase)) });
  if (!countIn(wordsOf(item), query, matchCase)) return item;
  if (item.type === 'shape' && item.text) return { ...item, text: body(item.text) };
  if (item.type === 'table') return { ...item, cells: item.cells.map((row) => row.map((cell) => ({ ...cell, text: body(cell.text) }))) };
  if (item.type === 'diagram') return { ...item, nodes: item.nodes.map((node) => ({ ...node, t: replacedText(node.t, query, by, matchCase) })) };
  return item;
}

type Match = { slide: string; item?: string; count: number };
export function matchesIn(deck: Deck, query: string, matchCase: boolean): Match[] {
  return deck.slides.flatMap((slide) => [...slide.items.map((item): Match => ({ slide: slide.id, item: item.id, count: countIn(wordsOf(item), query, matchCase) })), { slide: slide.id, count: countIn(slide.notes ?? '', query, matchCase) }].filter((match) => match.count));
}

export function createFind({ bar, deck, set, go, setStatus, done }: {
  bar: HTMLElement; deck: () => Deck; set: (deck: Deck) => void; go: (slide: string, item?: string) => void; setStatus: (text: string) => void; done: () => void;
}) {
  const $ = <T extends HTMLElement>(selector: string) => bar.querySelector<T>(selector)!;
  const [input, by, count, matchCase] = [$<HTMLInputElement>('[data-find-input]'), $<HTMLInputElement>('[data-replace-input]'), $('[data-find-count]'), $<HTMLInputElement>('[data-find-case]')];
  let at = -1;
  const found = () => matchesIn(deck(), input.value, matchCase.checked);
  const show = () => {
    const all = found();
    const total = all.reduce((n, match) => n + match.count, 0);
    count.textContent = !input.value ? '' : total ? `${total} ${total === 1 ? 'match' : 'matches'}` : 'No matches';
    return all;
  };
  const step = (by: number) => {
    const all = show();
    if (!all.length) return;
    at = ((at < 0 ? (by > 0 ? 0 : all.length - 1) : at + by) + all.length) % all.length;
    go(all[at].slide, all[at].item);
    input.focus({ preventScroll: true });
  };
  const replace = (only?: Match) => {
    const [query, next, exact] = [input.value, by.value, matchCase.checked];
    const hits = (slide: string, item?: string) => !only || (only.slide === slide && only.item === item);
    set({ ...deck(), slides: deck().slides.map((slide) => {
      const items = slide.items.map((item) => (hits(slide.id, item.id) ? replacedItem(item, query, next, exact) : item));
      const notes = slide.notes && hits(slide.id) ? replacedText(slide.notes, query, next, exact) : slide.notes;
      if (notes === slide.notes && items.every((item, i) => item === slide.items[i])) return slide;
      const { notes: _old, ...rest } = slide;
      return { ...rest, items, ...(notes ? { notes } : {}) };
    }) });
  };
  const close = () => { bar.hidden = true; done(); };
  input.addEventListener('input', () => { at = -1; show(); });
  matchCase.addEventListener('change', () => { at = -1; show(); });
  bar.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key === 'Enter' && event.target === input) { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
  });
  $('[data-find-next]').addEventListener('click', () => step(1));
  $('[data-find-prev]').addEventListener('click', () => step(-1));
  $('[data-find-close]').addEventListener('click', close);
  $('[data-replace-one]').addEventListener('click', () => { const all = found(); if (!all.length) return; if (at < 0) { step(1); return; } const match = all[Math.min(at, all.length - 1)]; replace(match); at -= 1; step(1); });
  $('[data-replace-all]').addEventListener('click', () => { const total = found().reduce((n, match) => n + match.count, 0); if (!total) return; replace(); setStatus(`Replaced ${total} ${total === 1 ? 'match' : 'matches'}.`); show(); });
  return { open: () => { bar.hidden = false; input.focus(); input.select(); at = -1; show(); } };
}
