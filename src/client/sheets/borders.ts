import { addr, BORDER_KINDS, type BorderKind, type CellStyle, mergeRects, type Rect, type Tab } from './model.ts';
import { type Hidden, normalize, type Range, setCell } from './ops.ts';

// Lines around cells. Each cell can have one on each side, written like "thin"
// or "thick #ff0000". Two cells share the side between them, so the last line
// put there counts: setting it on one takes it off the other.

export type Side = 'bt' | 'br' | 'bb' | 'bl';
export const SIDES: Side[] = ['bt', 'br', 'bb', 'bl'];
const ACROSS: Record<Side, Side> = { bt: 'bb', bb: 'bt', bl: 'br', br: 'bl' };
export type BorderPlace = 'all' | 'outer' | 'inner' | 'bt' | 'br' | 'bb' | 'bl' | 'none';

export const hasBorder = (style: CellStyle | undefined) => Boolean(style && (style.bt || style.br || style.bb || style.bl));
export const isBordered = (tab: Tab) => Object.values(tab.cells).some(({ s }) => hasBorder(s));
export function lineFrom(text: string): { kind: BorderKind; color?: string } {
  const [kind, color] = text.split(' ');
  return { kind: BORDER_KINDS.find((known) => known === kind) ?? 'thin', ...(color ? { color } : {}) };
}
const LOOKS: Record<BorderKind, string> = { thin: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed', dotted: '1px dotted', double: '3px double' };
export const lineCss = (text: string) => { const { kind, color } = lineFrom(text); return `${LOOKS[kind]} ${color ?? 'var(--ink)'}`; };
export const lineWidth = (text: string | undefined) => (text ? parseInt(LOOKS[lineFrom(text).kind], 10) : 0);

// The style of what's at a place: of the cell all those merged there belong to.
export function stylesOf(tab: Tab): (row: number, col: number) => CellStyle | undefined {
  const merges = mergeRects(tab);
  return (row, col) => {
    const m = merges.length ? merges.find((one) => row >= one.r1 && row <= one.r2 && col >= one.c1 && col <= one.c2) : undefined;
    return tab.cells[m ? addr(m.r1, m.c1) : addr(row, col)]?.s;
  };
}
// The lines around some cells drawn as one. `above` and `below`: the rows next to
// them that show.
export function linesAround(styleAt: (row: number, col: number) => CellStyle | undefined, { r1, r2, c1, c2 }: Rect, above = r1 - 1, below = r2 + 1): Partial<Record<Side, string>> {
  const own = styleAt(r1, c1);
  const top = own?.bt ?? (above >= 0 ? styleAt(above, c1)?.bb : undefined), left = own?.bl ?? (c1 > 0 ? styleAt(r1, c1 - 1)?.br : undefined);
  const right = own?.br ?? styleAt(r1, c2 + 1)?.bl, bottom = own?.bb ?? styleAt(below, c1)?.bt;
  return { ...(top ? { bt: top } : {}), ...(right ? { br: right } : {}), ...(bottom ? { bb: bottom } : {}), ...(left ? { bl: left } : {}) };
}

// Draws or takes away lines in a selection. `line` is what they're like.
export function setBorders(tab: Tab, range: Range, place: BorderPlace, line: string, hidden?: Hidden) {
  const area = normalize(range);
  const merges = mergeRects(tab);
  const at = (row: number, col: number): Rect => merges.find((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2) ?? { r1: row, r2: row, c1: col, c2: col };
  const put = (row: number, col: number, side: Side, value: string | undefined) => {
    if (row < 0 || col < 0 || hidden?.has(row)) return;
    const one = at(row, col);
    const cell = tab.cells[addr(one.r1, one.c1)];
    if (cell?.s?.[side] === value) return;
    const { [side]: _was, ...style } = cell?.s ?? {};
    setCell(tab, one.r1, one.c1, { v: cell?.v ?? '', s: value ? { ...style, [side]: value } : style });
  };
  const rows: number[] = [];
  for (let r = area.r1; r <= area.r2; r += 1) if (!hidden?.has(r)) rows.push(r);
  if (!rows.length) return;
  const [first, last] = [rows[0], rows[rows.length - 1]];
  const done = new Set<string>();
  for (const r of rows) for (let c = area.c1; c <= area.c2; c += 1) {
    const one = at(r, c);
    const key = addr(one.r1, one.c1);
    if (done.has(key)) continue;
    done.add(key);
    const edge: Record<Side, boolean> = { bt: one.r1 <= first, bb: one.r2 >= last, bl: one.c1 <= area.c1, br: one.c2 >= area.c2 };
    for (const side of SIDES) {
      const wanted = place === 'all' || place === 'none' || (place === 'outer' ? edge[side] : place === 'inner' ? !edge[side] : place === side && edge[side]);
      if (!wanted) continue;
      put(one.r1, one.c1, side, place === 'none' ? undefined : line);
      if (side === 'bt' || side === 'bb') for (let col = one.c1; col <= one.c2; col += 1) put(side === 'bt' ? one.r1 - 1 : one.r2 + 1, col, ACROSS[side], undefined);
      else for (let row = one.r1; row <= one.r2; row += 1) put(row, side === 'bl' ? one.c1 - 1 : one.c2 + 1, ACROSS[side], undefined);
    }
  }
}
