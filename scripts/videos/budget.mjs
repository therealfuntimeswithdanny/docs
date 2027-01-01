// The spreadsheets the videos on /sheets are about: what the cleanup from the
// ones on /forms will cost, who gave money for it, who helps, and what they
// picked up. Nobody in them is real, and neither are the shops.

import { browser } from '../../test/browser/harness.mjs';
import { ALICE, begin as start, BOB, db, key, minutesAgo, steady, visit as open } from './app.mjs';
import { alike, at } from './cells.mjs';
import { EVERYONE } from './cleanup.mjs';
import { Take, WINDOW } from './film.mjs';
import { Mate, share, together } from './mates.mjs';
import { workbookFrom } from '../../src/client/sheets/model.ts';
import { workbookToXlsx } from '../../src/client/sheets/xlsx.ts';

export { ALICE, BOB, db, EVERYONE, key, minutesAgo, steady, WINDOW };
const D = 'cc.coffeencode.docs.';
export const KINDS = { sheet: `${D}sheet`, version: `${D}sheetVersion`, template: `${D}sheetTemplate`, share: `${D}sheetShare`, folder: `${D}folder`, tag: `${D}tag` };
export const BUDGET = '3lcleanupbudg';
export const TITLE = 'Cleanup budget';
export const CARET = '#188038';

// --- Cells ---
export const TEAL = '#0b7285';
export const HEAD = { b: true, fill: TEAL, color: '#ffffff' };
export const HEAD_RIGHT = { ...HEAD, align: 'right' };
export const TOTAL = { b: true, fill: '#dff1f3', color: '#123b42' };
export const MONEY = { fmt: 'currency' };
export const colName = (index) => (index > 25 ? String.fromCharCode(64 + Math.floor(index / 26)) : '') + String.fromCharCode(65 + (index % 26));

// A sheet from its rows. A cell is its text, or its text and how it looks.
export const tab = (name, rows, { widths = [], id = name.toLowerCase().replace(/\W/g, ''), at = 'A1', ...more } = {}) => {
  const cells = {};
  const [, letter, number] = at.match(/([A-Z])(\d+)/);
  rows.forEach((row, r) => row.forEach((one, c) => {
    const [v, s] = [one].flat();
    if (v || s) cells[`${colName(c + letter.charCodeAt(0) - 65)}${r + Number(number)}`] = { v: v ?? '', ...(s ? { s } : {}) };
  }));
  return { id, name, cells, cols: Object.fromEntries(widths.map((width, c) => [colName(c), width])), ...more };
};

// What it takes: 40 pairs of gloves, and so on.
export const ITEMS = [
  ['Gloves', 'Supplies', 40, 2.5], ['Litter bags', 'Supplies', 120, 0.15], ['Litter pickers', 'Tools', 15, 9], ['Buckets', 'Tools', 10, 4.5],
  ['Van for the day', 'Transport', 1, 85], ['Coffee', 'Food', 30, 1.2], ['Sandwiches', 'Food', 30, 3.5],
];
export const HEADS = ['Item', 'Kind', 'How many', 'Price', 'Cost'];
export const heads = (style = HEAD, labels = HEADS) => labels.map((label, c) => [label, c > 1 ? { ...style, align: 'right' } : style]);
export const WIDTHS = [170, 110, 100, 100, 110];
// The budget, or it before some of its parts were there. `title` puts one above it.
export const budget = ({ costs = true, total = true, items = ITEMS, money = MONEY, look = HEAD, foot = TOTAL, title, more = [], ...options } = {}) => {
  const first = title ? 3 : 2;
  const last = first + items.length - 1;
  return tab('Budget', [
    ...(title ? [[title]] : []),
    heads(look),
    ...items.map(([item, kind, count, price], i) => [item, kind, `${count}`, [`${price}`, money], [costs ? `=C${i + first}*D${i + first}` : '', money]]),
    ...(total ? [[['Total', foot], ['', foot], ['', foot], ['', foot], [total === true ? `=SUM(E${first}:E${last})` : '', { ...foot, ...money }]]] : []),
    ...more,
  ], { widths: WIDTHS, frozenRows: first - 1, ...options });
};

// Who gave towards it.
export const DONATIONS = [
  ['Pier Café', 'Cash', '2027-04-02', 150], ['Northside Surf', 'Cash', '2027-04-09', 80], ['Tide and Table', 'Raffle prize', '2027-04-11', 45],
  ['Harbor Books', 'Cash', '2027-04-14', 25], ['The Net Loft', 'Cash', '2027-04-20', 60], ['Lighthouse Bakery', 'Raffle prize', '2027-04-22', 30],
  ['Cove Cycles', 'Cash', '2027-04-27', 40],
];
export const donations = (options = {}) => tab('Donations', [
  [['Who', HEAD], ['What', HEAD], ['When', HEAD_RIGHT], ['Amount', HEAD_RIGHT]],
  ...DONATIONS.map(([who, what, when, amount]) => [who, what, [when, { fmt: 'date' }], [`${amount}`, MONEY]]),
], { widths: [180, 130, 120, 110], frozenRows: 1, ...options });

// Who does what on the day.
export const HELPERS = [
  ['Sam Okafor', 'Early', 'Litter', 'A van'], ['Ines Duarte', 'Late', 'Litter', 'Gloves'], ['Tom Birch', 'Early', 'Sorting', 'Buckets'],
  ['Priya Nair', 'Early', 'Litter', 'Coffee'], ['Leo Hart', 'Late', 'Donations', ''], ['Aiko Mori', 'Early', 'Litter', 'Two pickers'],
  ['Ben Clarke', 'Late', 'Sorting', 'Buckets'], ['Zoe Lind', 'Early', 'Litter', 'The big thermos'], ['Omar Haddad', 'Early', 'Weighing', 'A scale'],
  ['Ruth Adler', 'Late', 'Litter', 'Gloves'],
];

// What was picked up, bag by bag: far more rows than fit on a screen.
const SPOTS = ['North steps', 'Boathouse', 'Seal point', 'Long beach', 'Rock pools', 'Southern cove'];
const FOUND = ['Bottles', 'Rope', 'Cans', 'Wrappers', 'Fishing line', 'Cartons', 'Lids and straws'];
export const litterLog = (count = 240, options = {}) => tab('Litter log', [
  [['Bag', HEAD_RIGHT], ['Spot', HEAD], ['Who', HEAD], ['Mostly', HEAD], ['Pieces', HEAD_RIGHT], ['Weight, lb', HEAD_RIGHT], ['Recycled', HEAD]],
  ...Array.from({ length: count }, (_, i) => [
    `${i + 1}`, SPOTS[Math.floor((i * SPOTS.length) / count)], HELPERS[(i * 7) % 10][0], FOUND[(i * 5 + Math.floor(i / 9)) % 7],
    `${12 + ((i * 37) % 61)}`, [`${(1.5 + ((i * 29) % 83) / 10).toFixed(1)}`, { fmt: 'number', dp: 1 }], (i * 11) % 7 < 5 ? 'Yes' : 'No',
  ]),
], { widths: [60, 130, 130, 130, 90, 100, 90], ...options });

// The same sheets as an Excel file.
export const xlsxFile = (tabs, title) => Buffer.from(workbookToXlsx(workbookFrom({ tabs: structuredClone(tabs) }), title));

// --- On the pretend PDS ---
export const put = (kind, rkey, record, did = ALICE) => db.space.set(key(did, KINDS[kind], rkey), { $type: KINDS[kind], createdAt: minutesAgo(3000), updatedAt: minutesAgo(5), ...record });
export const putSheet = (rkey, title, tabs, more = {}) => put('sheet', rkey, { title, workbook: { tabs: structuredClone(tabs) }, ...more });
const FEATURES = ['sheets', 'templates', 'forms', 'docSharing'];
export const begin = (scheme, features = FEATURES) => start(browser, scheme, features);

// --- Opening it ---
export const visit = (did, path, scheme, options = {}) => open(did, path, scheme, { people: EVERYONE, caret: CARET, ...options });
export const GRID = '.sheet-grid td';
export const editor = async (scheme, rkey = BUDGET, options) => {
  const page = await visit(ALICE, `/app/sheets/${rkey}`, scheme, options);
  await page.waitForSelector(GRID);
  await page.waitForTimeout(700);
  return page;
};

// --- With Sam in it too ---
export const ready = async (page) => { await page.waitForSelector(GRID, { timeout: 20000 }); await steady(page); await page.waitForTimeout(700); };
// `his` is the cell Sam starts on. `into` is a film that has begun already.
export async function withSam(scheme, tabs, { title = TITLE, more, his, into, ...options } = {}) {
  putSheet(BUDGET, title, tabs, more);
  const page = await editor(scheme, BUDGET, options);
  const take = into ?? new Take(page, 0);
  const { sam, theirs } = await join(page, scheme, take, his);
  take.page = page;
  return { page, take, sam, theirs };
}
// Shares what's open in `page` with Sam, who comes in.
export async function join(page, scheme, take, his) {
  const address = await share(page, ['sam.example'], ready);
  const theirs = await visit(BOB, address, scheme, { sharp: 1 });
  await ready(theirs);
  await together([page, theirs]);
  // Sam's name stays beside the cell, as long as that's on the sheet that's open.
  await page.addStyleTag({ content: 'body:has(.sheet-tab[aria-selected="true"] .sheet-tab__people i) .live-cell-name[hidden] { display: block !important; }' });
  if (his) await theirs.click(at(his));
  await page.waitForTimeout(500);
  return { theirs, sam: new Mate(theirs, take, { same: alike }) };
}
