import { carry, spliceOf } from './tree.ts';

// Styled text that several people can type in: paragraphs of runs, each with a
// style. To compare and put together two versions it's laid out flat, as one
// text in which every paragraph ends with a mark of its own, and a style for
// each character. A paragraph's style belongs to its mark.

export type Para = { runs: Array<{ t: string } & Style> } & Record<string, unknown>;
type Style = Record<string, unknown>;
export type Flat = { text: string; looks: Style[] };
// Some of it, as it's sent: characters that share a style.
export type Piece = [string, Style?];

// Never in the text itself: whoever reads a run takes it out.
export const PARA_END = '\r';
const NONE: Style = {};

// Styles are compared all the time: each is kept once.
const known = new Map<string, Style>();
export function oneStyle(style: Style): Style {
  const keys = Object.keys(style).filter((key) => style[key] !== undefined).sort();
  if (!keys.length) return NONE;
  const name = JSON.stringify(keys.map((key) => [key, style[key]]));
  let found = known.get(name);
  if (!found) {
    if (known.size > 5000) known.clear();
    found = Object.freeze(Object.fromEntries(keys.map((key) => [key, style[key]])));
    known.set(name, found);
  }
  return found;
}
const equal = (a: Style, b: Style) => a === b || JSON.stringify(a) === JSON.stringify(b);

const flats = new WeakMap<object, Flat>();
export function flatOf(paras: Para[]): Flat {
  const had = flats.get(paras);
  if (had) return had;
  let text = '';
  const looks: Style[] = [];
  for (const { runs, ...style } of paras) {
    for (const { t, ...look } of runs) {
      const clean = t.replaceAll(PARA_END, '');
      const one = oneStyle(look);
      text += clean;
      for (let i = 0; i < clean.length; i += 1) looks.push(one);
    }
    text += PARA_END;
    looks.push(oneStyle(style));
  }
  const flat = { text, looks };
  flats.set(paras, flat);
  return flat;
}

export function parasOfFlat({ text, looks }: Flat): Para[] {
  const out: Para[] = [];
  let runs: Para['runs'] = [];
  let last: Style | undefined;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === PARA_END) { out.push({ ...looks[i], runs }); runs = []; last = undefined; continue; }
    if (last && equal(last, looks[i])) runs[runs.length - 1].t += text[i];
    else { last = looks[i]; runs.push({ t: text[i], ...last }); }
  }
  // The mark at the end can go with a paragraph someone else deleted.
  if (runs.length || !out.length) out.push({ runs });
  return out;
}

const pieces = ({ text, looks }: Flat, from: number, to: number): Piece[] => {
  const out: Piece[] = [];
  for (let i = from; i < to; i += 1) {
    const last = out.at(-1);
    if (last && equal(last[1] ?? NONE, looks[i])) last[0] += text[i];
    else out.push(looks[i] === NONE ? [text[i]] : [text[i], looks[i]]);
  }
  return out;
};
export function piecesFrom(value: unknown): Piece[] {
  return (Array.isArray(value) ? value : []).flatMap((raw): Piece[] => {
    const [text, style] = Array.isArray(raw) ? raw as unknown[] : [];
    if (typeof text !== 'string') return [];
    return [style && typeof style === 'object' && !Array.isArray(style) ? [text, style as Style] : [text]];
  });
}

// The one replacement that leads from one to the other, with how it looks.
export function styledSplice(from: Para[], to: Para[]): { at: number; del: number; ins: Piece[] } | undefined {
  const [a, b] = [flatOf(from), flatOf(to)];
  const least = Math.min(a.text.length, b.text.length);
  const match = (i: number, j: number) => a.text[i] === b.text[j] && equal(a.looks[i], b.looks[j]);
  let start = 0;
  while (start < least && match(start, start)) start += 1;
  if (start === a.text.length && start === b.text.length) return undefined;
  let end = 0;
  while (end < least - start && match(a.text.length - 1 - end, b.text.length - 1 - end)) end += 1;
  return { at: start, del: a.text.length - end - start, ins: pieces(b, start, b.text.length - end) };
}
export function splicePieces(paras: Para[], { at, del, ins }: { at: number; del: number; ins: Piece[] }): Para[] | undefined {
  const { text, looks } = flatOf(paras);
  if (at + del > text.length) return undefined;
  const added = ins.map(([t]) => t).join('');
  const styles = ins.flatMap(([t, style]) => { const one = oneStyle(style ?? NONE); return Array.from({ length: t.length }, () => one); });
  return parasOfFlat({ text: text.slice(0, at) + added + text.slice(at + del), looks: [...looks.slice(0, at), ...styles, ...looks.slice(at + del)] });
}

// Both people's typing, and for each character that was there before, both
// people's changes to how it looks.
const EMPTY: Para[] = [{ runs: [] }];
export function mergeStyled(base: Para[] = EMPTY, mine: Para[], theirs: Para[] = EMPTY): Para[] {
  const [was, here, there] = [flatOf(base), flatOf(mine), flatOf(theirs)];
  const [done, seen] = [spliceOf(was.text, here.text), spliceOf(was.text, there.text)];
  // Where a character that was there is in mine, or -1, and which one there was
  // at a place in theirs.
  const inMine = (i: number) => (!done || i < done.at ? i : i < done.at + done.del ? -1 : i + done.ins.length - done.del);
  const before = (i: number) => (!seen || i < seen.at ? i : i < seen.at + seen.ins.length ? -1 : i - seen.ins.length + seen.del);
  const looks = there.looks.map((look, i) => {
    const b = before(i);
    const m = b < 0 ? -1 : inMine(b);
    return m < 0 ? look : both(was.looks[b], here.looks[m], look);
  });
  if (!done) return parasOfFlat({ text: there.text, looks });
  // As in tree.ts, what's added here stays before what was added there.
  const at = seen ? carry(done.at, seen, done.del ? 'after' : 'before') : done.at;
  const end = !done.del ? at : Math.max(at, seen ? carry(done.at + done.del, seen, 'before') : done.at + done.del);
  return parasOfFlat({
    text: there.text.slice(0, at) + done.ins + there.text.slice(end),
    looks: [...looks.slice(0, at), ...here.looks.slice(done.at, done.at + done.ins.length), ...looks.slice(end)],
  });
}
function both(was: Style, here: Style, there: Style): Style {
  if (was === here || equal(was, here)) return there;
  if (was === there || equal(was, there)) return here;
  const out: Style = { ...there };
  for (const key of new Set([...Object.keys(was), ...Object.keys(here)])) if (was[key] !== here[key]) out[key] = here[key];
  return oneStyle(out);
}
