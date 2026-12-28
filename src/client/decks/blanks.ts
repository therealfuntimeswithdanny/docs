import { findBlanks } from '../../shared/blanks.ts';
import type { Deck, TextBody } from './model.ts';

// The [blanks] of a presentation made from a template, in the order they come:
// slide by slide, and on each from its first object to its last.

export type BlankAt = {
  slide: string; item: string;
  // Where in it: a table's cell, and the words in one paragraph. A diagram's
  // are changed in the side panel, so only the diagram is known.
  cell?: [number, number]; words?: { para: number; from: number; to: number };
  // Its place, to compare with another's.
  at: number[];
};

const inBody = (body: TextBody | undefined) => (body?.paras ?? []).flatMap((p, para) => findBlanks(p.runs.map((run) => run.t).join('')).map(({ from, to }) => ({ para, from, to })));

export function deckBlanks(deck: Deck): BlankAt[] {
  return deck.slides.flatMap((slide, s) => slide.items.flatMap((item, i): BlankAt[] => {
    const base = { slide: slide.id, item: item.id };
    if (item.type === 'shape') return inBody(item.text).map((words) => ({ ...base, words, at: [s, i, 0, 0, words.para, words.from] }));
    if (item.type === 'table') {
      return item.cells.flatMap((row, r) => row.flatMap((cell, c) => (cell.hidden ? [] : inBody(cell.text).map((words): BlankAt => ({ ...base, cell: [r, c], words, at: [s, i, r, c, words.para, words.from] })))));
    }
    if (item.type === 'diagram' && item.nodes.some((node) => findBlanks(node.t).length)) return [{ ...base, at: [s, i, 0, 0, 0, 0] }];
    return [];
  }));
}

export const comparePlaces = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) if ((a[i] ?? -1) !== (b[i] ?? -1)) return (a[i] ?? -1) - (b[i] ?? -1);
  return 0;
};
