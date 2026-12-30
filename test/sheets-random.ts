import { cloneSheet, type Op, type Sheet } from '../src/client/sheets/changes.ts';
import { setBorders } from '../src/client/sheets/borders.ts';
import { addr, CHART_KINDS, type Chart, cleanFilter, cleanRule, cleanLocks, type CellStyle, emptyTab, type Tab } from '../src/client/sheets/model.ts';
import { deleteCols, deleteRows, deleteTab, duplicateTab, fill, insertCols, insertRows, mergeBlocker, mergeCells, moveBlock, moveRows, moveTab, renameTab, setCell, setStyle, sortBlocker, unmergeCells } from '../src/client/sheets/ops.ts';

// Spreadsheets and things done to them at random, the same ones for the same seed.
export function randomOf(seed: number) {
  let state = seed >>> 0 || 1;
  const next = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)];
  return { next, int, pick };
}
export type Random = ReturnType<typeof randomOf>;
const ROWS = 9, COLS = 6;

export function value({ int, pick }: Random, sheet: Sheet): string {
  const cell = () => `${pick(['', '$'])}${'ABCDEF'[int(COLS)]}${pick(['', '$'])}${int(ROWS) + 1}`;
  const other = () => { const { name } = pick(sheet.tabs); return `${/^[A-Za-z]\w*$/.test(name) ? name : `'${name}'`}!`; };
  return pick([
    () => String(int(100)), () => pick(['red', 'sea', '', 'a b']), () => `=${cell()}+1`, () => `=SUM(${cell()}:${cell()})`,
    () => `=${other()}${cell()}*2`, () => `=SUM(${other()}A:B)+SUM(2:4)`,
  ])();
}

export function randomSheet(r: Random): Sheet {
  const sheet: Sheet = { title: 'Plan', tabs: ['Sheet1', 'Costs 24', 'Old'].map((name, i) => ({ ...emptyTab(name), id: `t${i}` })) };
  for (let i = 0; i < 40; i += 1) setCell(r.pick(sheet.tabs), r.int(ROWS), r.int(COLS), { v: value(r, sheet), ...(r.int(3) ? {} : { s: { b: true } }) });
  sheet.tabs[0].rowKeys = { 1: 'k1', 2: 'k2', 4: 'k4' };
  sheet.tabs[0].colKeys = { 2: 'q2', 3: 'q3' };
  return sheet;
}

let ids = 0;
const chart = ({ int, pick }: Random, sheet: Sheet): Chart => {
  const [r1, c1] = [int(ROWS), int(COLS)];
  return { kind: pick(CHART_KINDS), tab: pick(sheet.tabs).id, cells: `${addr(r1, c1)}:${addr(r1 + int(4), c1 + int(3))}`, row: int(ROWS), col: int(COLS), x: int(90), y: int(20), w: 160 + int(400), h: 120 + int(300) };
};
// Does something to the spreadsheet the way the editor does, and gives what
// the editor knows about it (see changesBetween).
export function act(r: Random, sheet: Sheet, owner = true): Op[] {
  const { int, pick } = r;
  const index = int(sheet.tabs.length);
  const tab: Tab = sheet.tabs[index];
  const [r1, c1] = [int(ROWS), int(COLS)];
  const range = { r1, c1, r2: r1 + int(3), c2: c1 + int(3) };
  const shift = (axis: 'row' | 'col', at: number, count: number): Op[] => [{ t: 'shift', tab: tab.id, name: tab.name, axis, at, count }];
  const known = pick<() => Op[] | void>([
    ...Array<() => void>(6).fill(() => { setCell(tab, r1, c1, { v: value(r, sheet), s: tab.cells[addr(r1, c1)]?.s }); }),
    () => { const style = pick<CellStyle>([{ b: true }, { i: undefined, b: undefined }, { fill: '#ffee00' }, { size: 14 }, { wrap: true }, { va: 'top' }]); setStyle(tab, range, (s) => ({ ...s, ...style })); },
    () => { setBorders(tab, range, pick(['all', 'outer', 'inner', 'bt', 'none'] as const), pick(['thin', 'thick #ff0000'])); },
    () => { fill(tab, range, pick(['down', 'right'] as const)); },
    () => { moveBlock(sheet, index, range, int(sheet.tabs.length), int(ROWS), int(COLS)); },
    () => { const n = 1 + int(2); insertRows(sheet, index, r1, n); return shift('row', r1, n); },
    () => { const n = 1 + int(3); deleteRows(sheet, index, r1, n); return shift('row', r1, -n); },
    () => { insertCols(sheet, index, c1, 1); return shift('col', c1, 1); },
    () => { deleteCols(sheet, index, c1, 1); return shift('col', c1, -1); },
    () => {
      if (sortBlocker(tab, { ...range, r2: r1 + 4 })) return [];
      const rows = [0, 1, 2, 3, 4].map((n) => r1 + n).sort(() => r.next() - 0.5);
      moveRows(tab, rows, range.c1, range.c2);
      return [{ t: 'sort', tab: tab.id, rows, c1: range.c1, c2: range.c2 }];
    },
    () => { if (!mergeBlocker(tab, range)) mergeCells(tab, range); },
    () => { unmergeCells(tab, range); },
    () => { renameTab(sheet, index, pick(['Sheet1', 'Total', 'Costs 24', 'It’s new'])); },
    () => { if (sheet.tabs.length > 1) deleteTab(sheet, index); },
    () => { if (sheet.tabs.length < 6) { const made = sheet.tabs[duplicateTab(sheet, index)], was = made.id; made.id = `d${ids += 1}`; for (const c of Object.values(made.charts ?? {})) if (c.tab === was) c.tab = made.id; for (const one of Object.values(made.rules ?? {})) if (one.t === 'list' && one.from?.tab === was) one.from.tab = made.id; } },
    () => { if (sheet.tabs.length < 6) sheet.tabs.push({ ...emptyTab(`New ${int(3)}${ids}`), id: `n${ids += 1}` }); },
    () => { moveTab(sheet, index, int(sheet.tabs.length)); },
    () => { tab.cols = { ...tab.cols, [pick(['A', 'B', 'C'])]: 60 + int(90) }; },
    () => { if (int(2)) tab.frozenRows = 1 + int(2); else delete tab.frozenRows; },
    ...Array<() => void>(2).fill(() => { if (Object.keys(tab.charts ?? {}).length < 5) tab.charts = { ...tab.charts, [`c${ids += 1}`]: chart(r, sheet) }; }),
    ...Array<() => void>(3).fill(() => {
      const id = pick(Object.keys(tab.charts ?? {}));
      if (!id) { tab.charts = { [`c${ids += 1}`]: chart(r, sheet) }; return; }
      const charts = { ...tab.charts };
      if (!int(4)) delete charts[id];
      else {
        const { cells, tab: from } = chart(r, sheet);
        charts[id] = pick<() => Chart>([() => ({ ...charts[id], row: int(ROWS), x: int(50) }), () => ({ ...charts[id], w: 200 + int(99) }), () => ({ ...charts[id], cells, tab: from }), () => ({ ...charts[id], title: 'Costs', stacked: true }), () => ({ ...charts[id], colors: ['', '#ff0000'] }), () => { const { title: _t, stacked: _s, colors: _c, ...rest } = charts[id]; return rest; }])();
      }
      if (Object.keys(charts).length) tab.charts = charts; else delete tab.charts;
    }),
    () => { sheet.title = pick(['Plan', 'Plan B', '']); },
    ...Array<() => void>(4).fill(() => {
      const had = pick(Object.keys(tab.rules ?? {}));
      if (had && !int(4)) { const { [had]: _gone, ...left } = tab.rules!; if (Object.keys(left).length) tab.rules = left; else delete tab.rules; return; }
      const cells = [`${addr(r1, c1)}:${addr(r1 + int(4), c1 + int(3))}`, ...(int(3) ? [] : [`${addr(int(ROWS), int(COLS))}:F50000`])];
      const formula = value(r, sheet);
      const made = cleanRule(pick<() => unknown>([
        () => ({ t: 'list', cells, items: ['red', 'sea'], only: int(2) > 0 }), () => ({ t: 'list', cells, from: { tab: pick(sheet.tabs).id, cells: 'B2:B6' } }),
        () => ({ t: 'color', n: int(5), cells, op: 'formula', a: formula.startsWith('=') ? formula : '=$A2>1', look: { fill: '#ff0000' } }),
        () => ({ t: 'color', n: int(5), cells, op: 'gt', a: formula, on: pick(['A', 'C', undefined]), look: { b: true } }), () => ({ t: 'color', n: 1, cells, op: 'scale', colors: ['#ffffff', '#ff0000'] }),
      ])());
      if (made) tab.rules = { ...tab.rules, [had && int(2) ? had : `r${ids += 1}`]: made };
    }),
    ...Array<() => void>(2).fill(() => {
      if (tab.filter && !int(4)) { delete tab.filter; return; }
      const cells = tab.filter && int(3) ? tab.filter.cells : `${addr(r1, c1)}:${addr(r1 + 1 + int(5), c1 + int(4))}`;
      const first = cells.replace(/\d.*$/, '');
      tab.filter = cleanFilter({ cells, cols: { ...tab.filter?.cols, [first]: pick([{ hide: ['red', ''] }, { show: ['sea'] }, { op: 'gt', a: String(int(50)) }, {}]) } });
    }),
    ...(owner ? [
      () => { const locks = cleanLocks([...(tab.locks ?? []), `${addr(range.r1, range.c1)}:${addr(range.r2, range.c2)}`]); if (int(3) && locks) tab.locks = locks; else delete tab.locks; },
      () => { if (int(2)) tab.locked = true; else delete tab.locked; },
    ] : []),
  ])();
  return known ?? [];
}
export const copy = cloneSheet;
