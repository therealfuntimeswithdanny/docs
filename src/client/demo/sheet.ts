import type { Cell, Chart, Tab, Workbook } from '../sheets/model.ts';

// The spreadsheet in the AT Sheets demo, which the AT Deck demo can also make
// charts from. Its numbers are made up.

const head = { b: true, fill: '#0f766e', color: '#ffffff' };
const money = { fmt: 'currency', dp: 2 } as const;
const ITEMS: Array<[string, string, string, string, string]> = [
  ['Litter pickers', 'Tools', '20', '6.5', 'Ready'],
  ['Gloves', 'Supplies', '40', '2.25', 'Ready'],
  ['Bags', 'Supplies', '100', '0.4', 'Ordered'],
  ['First aid kit', 'Supplies', '1', '24', 'Ready'],
  ['Van for the day', 'Transport', '1', '85', 'Ordered'],
  ['Soup and bread', 'Food', '45', '3', 'To buy'],
  ['Posters', 'Supplies', '30', '0.75', 'To buy'],
];
const KINDS = ['Tools', 'Supplies', 'Transport', 'Food'];

function budget(whole: boolean): Tab {
  const cells: Record<string, Cell> = {};
  ['Item', 'Kind', 'How many', 'Each', 'Cost', 'Status'].forEach((v, i) => { cells[`${'ABCDEF'[i]}1`] = { v, s: { ...head, ...(i > 1 && i < 5 ? { align: 'right' as const } : {}) } }; });
  const items = whole ? ITEMS : ITEMS.slice(0, 4);
  items.forEach(([item, kind, many, each, status], i) => {
    const row = i + 2;
    Object.assign(cells, {
      [`A${row}`]: { v: item }, [`B${row}`]: { v: kind }, [`C${row}`]: { v: many }, [`D${row}`]: { v: each, s: money },
      [`E${row}`]: { v: `=C${row}*D${row}`, s: money }, [`F${row}`]: { v: status },
    });
  });
  const last = items.length + 1;
  cells[`A${last + 1}`] = { v: 'Total', s: { b: true } };
  cells[`E${last + 1}`] = { v: `=SUM(E2:E${last})`, s: { ...money, b: true } };
  cells[`A${last + 2}`] = { v: 'Donations so far' };
  cells[`E${last + 2}`] = { v: '350', s: money };
  cells[`A${last + 3}`] = { v: 'Still to find', s: { b: true } };
  cells[`E${last + 3}`] = { v: `=MAX(0,E${last + 1}-E${last + 2})`, s: { ...money, b: true, color: '#a63d2a' } };
  const tab: Tab = { id: 'budget', name: 'Budget', cells, cols: { A: 150, B: 100, C: 90, D: 90, E: 100, F: 100 }, frozenRows: 1 };
  if (!whole) return tab;
  // What each kind comes to, and a chart of it.
  cells.A13 = { v: 'Kind', s: head };
  cells.B13 = { v: 'Cost', s: { ...head, align: 'right' } };
  KINDS.forEach((kind, i) => {
    cells[`A${14 + i}`] = { v: kind };
    cells[`B${14 + i}`] = { v: `=SUMIF(B2:B${last},A${14 + i},E2:E${last})`, s: money };
  });
  const chart: Chart = { kind: 'column', tab: 'budget', cells: 'A13:B17', row: 1, col: 7, x: 0, y: 0, w: 440, h: 300, title: 'Where the money goes', heads: true, names: true, values: true, noKey: true };
  return {
    ...tab,
    charts: { costs: chart },
    rules: {
      status: { t: 'list', cells: [`F2:F${last}`], items: ['To buy', 'Ordered', 'Ready'] },
      ready: { t: 'color', n: 1, cells: [`F2:F${last}`], op: 'is', a: 'Ready', look: { fill: '#ceead6', color: '#1f1f1f' } },
      buy: { t: 'color', n: 2, cells: [`F2:F${last}`], op: 'is', a: 'To buy', look: { fill: '#feefc3', color: '#1f1f1f' } },
    },
  };
}

const found: Tab = {
  id: 'found', name: 'What we found', frozenRows: 1, cols: { A: 130 },
  cells: Object.fromEntries([['', 'Spring', 'Autumn'], ['Bottles', '140', '96'], ['Rope', '62', '71'], ['Wrappers', '118', '84'], ['Cans', '75', '58']]
    .flatMap((row, r) => row.flatMap((v, c): Array<[string, Cell]> => (v ? [[`${'ABC'[c]}${r + 1}`, r ? { v } : { v, s: head }]] : [])))),
};

export const title = 'Cleanup budget';
export const contents = (): Workbook => ({ tabs: [budget(true), found] });
export const earlier = (): Workbook => ({ tabs: [budget(false)] });
