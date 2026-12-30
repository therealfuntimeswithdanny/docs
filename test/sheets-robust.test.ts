import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { CellError, Engine } from '../src/client/sheets/engine.ts';
import { displayOf } from '../src/client/sheets/format.ts';
import { parseAddr, workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import { addTabs } from '../src/client/sheets/ops.ts';
import { formulaToExcel, workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';

// Files from other programs, and results that would mislead someone.

const sheet = (cells: Record<string, string>): Workbook => workbookFrom({ tabs: [{ id: 'a', name: 'S', cells: Object.fromEntries(Object.entries(cells).map(([at, v]) => [at, { v }])) }] });
const shownIn = (workbook: Workbook, tab: number, at: string) => {
  const { row, col } = parseAddr(at)!;
  return displayOf(new Engine(workbook).result(tab, row, col), workbook.tabs[tab].cells[at]?.s).text;
};
const shown = (formula: string, cells: Record<string, string> = {}) => shownIn(sheet({ ...cells, Z1: formula }), 0, 'Z1');

test('a result is written like the cells it comes from', () => {
  const cells = { A1: '2026-01-31', A2: '2026-02-10', B1: '£5', B2: '£6.50', C1: '$5', D1: '7', D2: '=A1' };
  for (const [formula, text] of [
    ['=A1+30', '2026-03-02'], ['=30+A1', '2026-03-02'], ['=A1-1', '2026-01-30'], ['=A2-A1', '10'], ['=MAX(A1:A2)', '2026-02-10'], ['=MIN(A:A)', '2026-01-31'], ['=D2+1', '2026-02-01'],
    ['=IF(TRUE, A1, 5)', '2026-01-31'], ['=IF(FALSE, A1, 5)', '5'], ['=SUM(B1:B2)', '£11.50'], ['=B1+B2', '£11.50'], ['=B2-B1', '£1.50'],
    // Not one currency, or not only amounts.
    ['=B1+C1', '10'], ['=SUM(B1:C1)', '10'], ['=SUM(C1:D1)', '12'], ['=SUM(A1:A2)', '92116'], ['=B1/B2', '0.769230769230769'],
  ]) assert.equal(shown(formula, cells), text, formula);
  assert.match(shown('=TODAY()+7'), /^\d{4}-\d\d-\d\d$/);
});
test('looking at how to write a result never makes a circle of cells that aren’t one', () => {
  const workbook = sheet({ A1: '=IF(TRUE, 1, B1)', B1: '=A1' });
  assert.deepEqual([shownIn(workbook, 0, 'A1'), shownIn(workbook, 0, 'B1')], ['1', '1']);
});
test('text can’t grow until it fills the memory', () => {
  assert.equal(shown('=LEN(REPT(REPT("a",10000),10000))'), '#VALUE!');
  const doubling = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`A${i + 1}`, i ? `=A${i}&A${i}` : 'ab']));
  assert.equal(shown('=LEN(A60)', doubling), '#VALUE!');
  assert.equal(shown('=LEN(REPT("a",10000))'), '10000');
});
test('places before the start of a text are errors', () => {
  assert.equal(shown('=SUBSTITUTE("aaa","a","b",0)'), '#VALUE!');
  assert.equal(shown('=REPLACE("abc",0,1,"x")'), '#VALUE!');
  assert.equal(shown('=REPLACE("abc",1,1,"x")'), 'xbc');
});

// --- Excel files ---
type Parts = { styles?: string; theme?: string; workbook?: string };
const cell = (inside: string) => `<row r="1">${inside}</row>`;
const file = (sheets: Array<[string, string]>, { styles, theme, workbook = '' }: Parts = {}) => zipSync(Object.fromEntries(Object.entries({
  'xl/workbook.xml': `<workbook xmlns:r="r">${workbook}<sheets>${sheets.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  ...(styles ? { 'xl/styles.xml': `<styleSheet>${styles}</styleSheet>` } : {}), ...(theme ? { 'xl/theme/theme1.xml': theme } : {}),
  ...Object.fromEntries(sheets.map(([, rows], i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${rows}</sheetData></worksheet>`])),
}).map(([path, text]) => [path, strToU8(text)])));

test('imported formulas keep to the tabs they came with', () => {
  const { tabs } = xlsxToTabs(file([['Sheet1', cell('<c r="A1"><v>7</v></c>')], ['Total', cell('<c r="A1"><f>Sheet1!A1*2</f><v>14</v></c>')]]));
  const workbook = workbookFrom({ tabs: [{ id: 'x', name: 'Sheet1', cells: { A1: { v: '999' }, B1: { v: '=Sheet1!A1' } } }] });
  addTabs(workbook, tabs);
  assert.deepEqual(workbook.tabs.map((tab) => tab.name), ['Sheet1', 'Sheet1 (2)', 'Total']);
  assert.equal(shownIn(workbook, 2, 'A1'), '14');
  assert.equal(workbook.tabs[0].cells.B1.v, '=Sheet1!A1');
});
test('tabs with names that can’t be used here are still found by formulas', () => {
  const { tabs } = xlsxToTabs(file([["Bob's budget", cell('<c r="A1"><v>7</v></c>')], ['Übersicht', cell('<c r="A1"><v>3</v></c>')], ['Sum', cell(`<c r="A1"><f>'Bob''s budget'!A1*2+Übersicht!A1</f></c>`)]]));
  assert.equal(shownIn({ tabs }, 2, 'A1'), '17');
});
test('days counted from 1904, and cells that don’t say where they are', () => {
  const styles = '<numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts><font/></fonts><cellXfs><xf/><xf numFmtId="164"/></cellXfs>';
  const read = (workbook?: string) => xlsxToTabs(file([['S', cell('<c r="A1" s="1"><v>44538</v></c><c r="B1"><v>44538</v></c><c r="C1" s="1"><v>44538.5000115741</v></c>')]], { styles, workbook })).tabs[0].cells;
  assert.deepEqual([read().A1.v, read('<workbookPr date1904="1"/>').A1.v, read('<workbookPr date1904="1"/>').B1.v], ['2021-12-08', '2025-12-09', '44538']);
  assert.equal(read().C1.v, '2021-12-08 12:00:01');
  const { tabs, truncated } = xlsxToTabs(file([['S', '<row><c><v>1</v></c><c><v>2</v></c><c r="E1"><v>5</v></c><c><v>6</v></c></row><row><c><v>3</v></c></row>']]));
  assert.deepEqual(Object.entries(tabs[0].cells).map(([at, { v }]) => at + v), ['A11', 'B12', 'E15', 'F16', 'A23']);
  assert.equal(truncated, false);
});
test('colors of a file’s theme', () => {
  const theme = `<a:theme><a:themeElements><a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`;
  const fill = (color: string) => `<fill><patternFill patternType="solid"><fgColor ${color}/></patternFill></fill>`;
  const styles = `<fonts><font><color theme="1"/></font><font><color theme="0"/></font></fonts><fills><fill/>${fill('theme="4"')}${fill('theme="4" tint="0.5"')}${fill('theme="99"')}</fills><cellXfs><xf/><xf fontId="1" fillId="1"/><xf fillId="2"/><xf fillId="3"/></cellXfs>`;
  const { cells } = xlsxToTabs(file([['S', cell([0, 1, 2, 3].map((s) => `<c s="${s}"><v>1</v></c>`).join(''))]], { styles, theme })).tabs[0];
  assert.deepEqual([cells.A1.s, cells.B1.s, cells.C1.s, cells.D1.s], [undefined, { color: '#ffffff', fill: '#4472c4' }, { fill: '#a2b9e2' }, undefined]);
});
test('Excel can read every formula it’s given', () => {
  for (const [formula, excel] of [
    ['=IF(1>0;2;3)', 'IF(1>0,2,3)'], ['=ROUND(2.5)', 'ROUND(2.5,0)'], ['=CEILING(SUM(A1:B2))', 'CEILING(SUM(A1:B2),1)'], ['=ROUND(A1, 2)', 'ROUND(A1, 2)'],
    ['=ROUND(XLOOKUP(1,A:A,B:B))', 'ROUND(_xlfn.XLOOKUP(1,A:A,B:B),0)'], ['=A1&";"', 'A1&";"'], ['=1+', undefined], ['=foo bar(', undefined],
  ] as const) assert.equal(formulaToExcel(formula), excel, formula);
  const bytes = workbookToXlsx(sheet({ A1: '=1+', A2: '1.23456789e-10', A3: '=A2*1' }));
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
  assert.ok(!xml.includes('<f>1+'));
  const { cells } = xlsxToTabs(bytes).tabs[0];
  assert.deepEqual([cells.A1.v, cells.A2.v], ["'=1+", '1.23456789e-10']);
  assert.ok(!(new Engine({ tabs: xlsxToTabs(bytes).tabs }).value(0, 2, 0) instanceof CellError));
});

test('a column of lookups finds what a single one does', () => {
  // Past the second, they're found by a list of where each value is.
  const data = { A1: 'Pear', A2: 'APPLE', A3: '0.3', A4: '0', A5: 'TRUE', A6: 'pear', A7: '=0.1+0.2', A8: 'a*c', A9: 'abc', B1: '1', B2: '2', B3: '3', B4: '4', B5: '5', B6: '6', B7: '7', B8: '8', B9: '9' };
  const wanted: Array<[string, string]> = [['"pear"', '1'], ['"apple"', '2'], ['0.1+0.2', '3'], ['0', '4'], ['-0', '4'], ['TRUE', '5'], ['"0.3"', '#N/A'], ['"a*c"', '8'], ['"ab?"', '9'], ['"missing"', '#N/A'], ['1', '#N/A']];
  const rounds = [0, 1, 2].flatMap(() => wanted);
  const workbook = sheet({ ...data, ...Object.fromEntries(rounds.map(([needle], i) => [`D${i + 1}`, `=VLOOKUP(${needle},A$1:B$9,2,FALSE)`])) });
  const engine = new Engine(workbook);
  const look = () => rounds.map((_, i) => displayOf(engine.result(0, i, 3)).text);
  assert.deepEqual(look(), rounds.map(([, answer]) => answer));
  // Nothing found before a change is used after it.
  workbook.tabs[0].cells.A1 = { v: 'Plum' };
  engine.reset(workbook);
  assert.equal(look()[0], '6');
});
test('thousands of formulas over whole columns take no more than a moment', () => {
  const cells: Record<string, string> = {};
  for (let r = 1; r <= 5000; r += 1) Object.assign(cells, { [`A${r}`]: String(r % 50), [`B${r}`]: String(r), [`C${r}`]: `=SUMIF(A:A,A${r},B:B)` });
  const engine = new Engine(sheet(cells));
  const start = performance.now();
  for (let r = 0; r < 5000; r += 1) engine.value(0, r, 2);
  assert.equal(engine.value(0, 0, 2), 247_600);
  // It took 9 seconds. Kept loose, as test machines are slow and busy.
  assert.ok(performance.now() - start < 6000, `${Math.round(performance.now() - start)} ms`);
});
