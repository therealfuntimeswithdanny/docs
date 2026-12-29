import type { CustomPath } from '../decks/model.ts';
import { segmentsOf } from '../decks/geom.ts';

// An icon's outline as a shape on a slide has it (see cleanPath in
// decks/model.ts): from one corner, in whole numbers, and only lines and
// curves. AT Deck keeps the outline itself, so presenting, sharing and
// downloading a presentation never needs Font Awesome.

const SIZES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
// Ten to one of the icon's own units, so rounding doesn't show.
const FINE = 10;

// The numbers after a command. They can run together, as in "0-1.5.5", and the
// two flags of an arc are a digit each, as in "a8 8 0 018 8".
function numbersOf(text: string, arc: boolean): number[] {
  const out: number[] = [];
  let rest = text;
  for (;;) {
    rest = rest.replace(/^[\s,]+/, '');
    const flag = arc && (out.length % 7 === 3 || out.length % 7 === 4);
    const found = (flag ? /^[01]/ : /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i).exec(rest)?.[0];
    if (!found) return out;
    out.push(Number(found));
    rest = rest.slice(found.length);
  }
}

// Adding up decimals can leave 5.7e-14, which segmentsOf doesn't read.
const plain = (value: number) => Math.round(value * 1000) / 1000;

// The same path from the page's corner, without the short forms.
function absolute(d: string): string {
  let out = '';
  let [x, y, startX, startY] = [0, 0, 0, 0];
  // The last control point, which S and T go on from.
  let [cx, cy] = [0, 0];
  let before = '';
  for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const command = letter.toUpperCase();
    if (command === 'Z') { out += 'Z'; [x, y] = [startX, startY]; before = 'Z'; continue; }
    const size = SIZES[command];
    if (!size) return '';
    const own = letter !== command;
    const numbers = numbersOf(rest, command === 'A');
    for (let i = 0; i + size <= numbers.length; i += size) {
      const v = numbers.slice(i, i + size);
      const [ox, oy] = own ? [x, y] : [0, 0];
      // A path that goes on after closing starts again where it closed.
      if (before === 'Z' && command !== 'M') out += `M${plain(x)} ${plain(y)}`;
      if (command === 'H') { x = v[0] + ox; out += `L${plain(x)} ${plain(y)}`; } else if (command === 'V') { y = v[0] + oy; out += `L${plain(x)} ${plain(y)}`; } else if (command === 'A') {
        out += `A${v.slice(0, 5).join(' ')} ${plain(v[5] + ox)} ${plain(v[6] + oy)}`;
        [x, y] = [v[5] + ox, v[6] + oy];
      } else {
        let p = v.map((value, at) => value + (at % 2 ? oy : ox));
        const from = command === 'S' ? 'C' : command === 'T' ? 'Q' : command;
        if (from !== command) p = [...(before === from ? [2 * x - cx, 2 * y - cy] : [x, y]), ...p];
        out += `${from === 'M' && i ? 'L' : from}${p.map(plain).join(' ')}`;
        if (from === 'C' || from === 'Q') [cx, cy] = p.slice(-4);
        [x, y] = p.slice(-2);
        if (from === 'M' && !i) [startX, startY] = [x, y];
      }
      before = command === 'S' ? 'C' : command === 'T' ? 'Q' : command;
    }
  }
  return out;
}

export function iconOutline({ width, height, paths }: { width: number; height: number; paths: string[] }): CustomPath {
  const d = paths.flatMap((path) => segmentsOf(absolute(path))).map(({ c, p }) => `${c}${p.map((value) => Math.round(value * FINE) || 0).join(' ')}`).join('');
  return { d, w: Math.round(width * FINE), h: Math.round(height * FINE) };
}
