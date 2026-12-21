import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { fontStack, styleCss } from '../src/client/sheets/grid.ts';
import { cleanFont, cleanStyle, heightForSize, ROW_HEIGHT, rowLayout, styleIn, workbookFrom, type Tab, type Workbook } from '../src/client/sheets/model.ts';
import { fontCssUrl, googleFonts, searchFonts, workbookFonts } from '../src/client/sheets/webFonts.ts';
import { workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';

test('fonts and sizes are kept on cells, within limits', () => {
  assert.deepEqual(cleanStyle({ font: ' Times New Roman ', size: 10.5 }), { font: 'Times New Roman', size: 11 });
  assert.deepEqual(cleanStyle({ size: 400 }), { size: 96 });
  assert.equal(cleanStyle({ size: -1, font: 'x;color:red' }), undefined);
  assert.equal(cleanFont('游ゴシック'), '游ゴシック');
  assert.equal(cleanFont("a'),url(//evil"), undefined);
});

test('a cell is styled with its font, a fallback and a line that fits', () => {
  assert.equal(fontStack('Calibri'), "'Calibri', Carlito, sans-serif");
  assert.equal(fontStack('Times New Roman'), "'Times New Roman', serif");
  assert.equal(fontStack('Courier New'), "'Courier New', monospace");
  assert.equal(fontStack('Noto Sans'), "'Noto Sans', sans-serif");
  assert.equal(styleCss({ size: 24 }, 'left'), `font-size:24pt;line-height:${heightForSize(24) - 1}px`);
  assert.equal(styleCss({ size: 24 }, 'left', ROW_HEIGHT), 'font-size:24pt;line-height:23px');
});

test('rows grow to fit their largest text', () => {
  const tab: Tab = {
    id: 'a', name: 'S',
    cells: { A2: { v: 'big', s: { size: 24 } }, B2: { v: 'bigger', s: { size: 36 } }, C4: { v: 'small', s: { size: 8 } }, A6: { v: 'm', s: { size: 36 } } },
    merges: ['A6:A7'],
  };
  const rows = rowLayout(tab);
  const tall = heightForSize(36);
  assert.equal(rows.height(1), tall);
  assert.equal(rows.height(3), ROW_HEIGHT);
  assert.equal(rows.top(1), ROW_HEIGHT);
  assert.equal(rows.top(2), ROW_HEIGHT + tall);
  // The merged text shares its two rows, so the first only makes up the difference.
  assert.equal(rows.height(5) + rows.height(6), tall);
  assert.equal(rows.at(0), 0);
  assert.equal(rows.at(rows.top(2) - 1), 1);
  assert.equal(rows.at(rows.top(500) + 3), 500);
});

const book = (cells: Tab['cells']): Workbook => ({ tabs: [{ id: 'a', name: 'S', cells }] });

test('fonts and sizes round-trip through .xlsx', () => {
  const cells: Tab['cells'] = {
    A1: { v: 'Georgia', s: { font: 'Georgia', size: 24 } },
    B1: { v: 'Calibri 11', s: { font: 'Calibri', size: 11, b: true } },
    C1: { v: 'plain' },
  };
  const bytes = workbookToXlsx(book(cells));
  assert.match(strFromU8(unzipSync(bytes)['xl/styles.xml']), /<sz val="24"\/><name val="Georgia"\/>/);
  assert.deepEqual(xlsxToTabs(bytes).tabs[0].cells, cells);
});

// A file as another app would write it: the given fonts, one cell style each.
function fileWith(fonts: string[], cells: string): Uint8Array {
  const files = unzipSync(workbookToXlsx(book({})));
  files['xl/styles.xml'] = strToU8(`<styleSheet><fonts>${fonts.map((f) => `<font>${f}</font>`).join('')}</fonts><cellXfs>${fonts.map((_f, i) => `<xf numFmtId="0" fontId="${i}"/>`).join('')}</cellXfs></styleSheet>`);
  files['xl/worksheets/sheet1.xml'] = strToU8(`<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`);
  return zipSync(files);
}
const inline = (ref: string, s?: number) => `<c r="${ref}"${s === undefined ? '' : ` s="${s}"`} t="inlineStr"><is><t>x</t></is></c>`;

const fontsOf = (bytes: Uint8Array) => xlsxToTabs(bytes).tabs.map((t) => ({
  cells: Object.fromEntries(Object.entries(t.cells).map(([ref, c]) => { const s = styleIn(t, c.s); return [ref, `${s.font ?? 'Arial'} ${s.size ?? 10}`]; })),
}));

test('a Calibri file keeps its default on the tab and only differences on cells', () => {
  const bytes = fileWith([
    '<sz val="11"/><name val="Calibri"/>',
    '<sz val="18"/><name val="Calibri"/>',
    '<sz val="11"/><name val="Arial"/>',
    '<sz val="13.5"/><name val="bad;name"/>',
  ], `${inline('A1')}${inline('B1', 1)}${inline('C1', 2)}${inline('D1', 3)}<c r="E1" s="1"/>`);
  const [tab] = xlsxToTabs(bytes).tabs;
  assert.equal(tab.font, 'Calibri');
  assert.equal(tab.size, 11);
  assert.deepEqual(tab.cells, { A1: { v: 'x' }, B1: { v: 'x', s: { size: 18 } }, C1: { v: 'x', s: { font: 'Arial' } }, D1: { v: 'x', s: { size: 14 } } });
  const again = workbookToXlsx({ tabs: [tab] });
  assert.match(strFromU8(unzipSync(again)['xl/styles.xml']), /<fonts count="\d+"><font><sz val="11"\/><name val="Calibri"\/><\/font>/);
  assert.deepEqual(fontsOf(again), fontsOf(bytes));
});

test('an 11pt cell in a 12pt file stays smaller than the rest', () => {
  const bytes = fileWith(['<sz val="12"/><name val="Calibri"/>', '<sz val="11"/><name val="Calibri"/>'], `${inline('A1')}${inline('B1', 1)}`);
  assert.deepEqual(fontsOf(bytes), [{ cells: { A1: 'Calibri 12', B1: 'Calibri 11' } }]);
});

test('tabs with different defaults export with their own fonts', () => {
  const workbook: Workbook = {
    tabs: [
      { id: 'a', name: 'A', font: 'Times New Roman', size: 14, cells: { A1: { v: 'x' } } },
      { id: 'b', name: 'B', cells: { A1: { v: 'x' }, B1: { v: 'y', s: { font: 'Times New Roman', size: 14 } } } },
    ],
  };
  assert.deepEqual(fontsOf(workbookToXlsx(workbook)), [{ cells: { A1: 'Times New Roman 14' } }, { cells: { A1: 'Arial 10', B1: 'Times New Roman 14' } }]);
});

test('a tab\u2019s default survives a reload and sizes its rows', () => {
  const [tab] = workbookFrom({ tabs: [{ id: 'a', name: 'A', font: 'Calibri', size: 18, cells: { A2: { v: 'x' } } }] }).tabs;
  assert.equal(tab.font, 'Calibri');
  assert.equal(rowLayout(tab).height(1), heightForSize(18));
});

test('Google Fonts are asked only for the styles they have', async () => {
  const fonts = await googleFonts();
  assert.ok(fonts.length > 1000);
  const roboto = fonts.find((f) => f.family === 'Roboto')!;
  assert.equal(fontCssUrl(roboto), 'https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,700;1,400;1,700&display=swap');
  assert.equal(fontCssUrl({ family: 'Molle', styles: ['400i'] }), 'https://fonts.googleapis.com/css2?family=Molle:ital,wght@1,400&display=swap');
  assert.equal(fontCssUrl({ family: 'Open Sans', styles: ['300'] }), 'https://fonts.googleapis.com/css2?family=Open+Sans:ital,wght@0,300&display=swap');
});

test('font search puts names that start with it first', async () => {
  const fonts = ['Roboto Slab', 'Open Sans', 'Sansita', 'Lato'].map((family) => ({ family, styles: ['400'] }));
  assert.deepEqual(searchFonts(fonts, ' sans ').map((f) => f.family), ['Sansita', 'Open Sans']);
  assert.equal(searchFonts(fonts, '', 2).length, 2);
  assert.equal(searchFonts([{ family: 'Lobster Two', styles: [] }, { family: 'Lobster', styles: [] }], 'lobster')[0].family, 'Lobster');
});

test('the fonts to load are the ones beyond the standard list', () => {
  const tab: Tab = { id: 'a', name: 'A', font: 'Roboto', cells: { A1: { v: 'x', s: { font: 'Arial' } }, B1: { v: 'y', s: { font: 'Lobster' } } } };
  assert.deepEqual(workbookFonts({ tabs: [tab] }), ['Roboto', 'Lobster']);
});
