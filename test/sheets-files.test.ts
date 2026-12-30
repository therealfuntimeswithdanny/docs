import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { inertText, parseCsv, tabFromRows, toCsv } from '../src/client/sheets/csv.ts';
import { emptyTab, type Workbook } from '../src/client/sheets/model.ts';
import { formatFromCode, formulaFromExcel, formulaToExcel, workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';
import { parseXml } from '../src/client/sheets/xml.ts';

test('CSV: quotes, embedded newlines and delimiters', () => {
  assert.deepEqual(parseCsv('a,"b,c","say ""hi"""\r\n1,"two\nlines",3'), [['a', 'b,c', 'say "hi"'], ['1', 'two\nlines', '3']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a;b;c\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']]);
  assert.equal(toCsv([['a', 'b,c', 'x"y'], ['1', '', ' pad']]), 'a,"b,c","x""y"\r\n1,," pad"');
});

test('CSV import keeps formulas from other people as text', () => {
  const { tab } = tabFromRows([['=1+1', '5', ''], ['x']], emptyTab());
  assert.deepEqual(tab.cells, { A1: { v: "'=1+1" }, B1: { v: '5' }, A2: { v: 'x' } });
});

test('the XML reader handles entities, CDATA, prefixes and self-closing tags', () => {
  const root = parseXml('<?xml version="1.0"?><x:a k="1 &amp; 2"><b/><c>&lt;hi&gt; &#65;&#x42;</c><d><![CDATA[<raw>]]></d></x:a>');
  const a = root.children[0];
  assert.equal(a.name, 'a');
  assert.equal(a.attrs.k, '1 & 2');
  assert.equal(a.children.map((c) => c.name).join(), 'b,c,d');
  assert.equal(a.children[1].text, '<hi> AB');
  assert.equal(a.children[2].text, '<raw>');
});

test('newer Excel functions get their file-format prefix', () => {
  assert.equal(formulaToExcel('=CONCAT(A1,"CONCAT(")+SUM(XLOOKUP(1,B:B,C:C))'), 'CONCAT(A1,"CONCAT(")+SUM(_xlfn.XLOOKUP(1,B:B,C:C))'.replace(/^CONCAT/, '_xlfn.CONCAT'));
  assert.equal(formulaFromExcel('_xlfn.IFS(A1>0,1)'), '=IFS(A1>0,1)');
});

test('Excel number format codes map to formats', () => {
  assert.deepEqual(formatFromCode('"$"#,##0.00'), { fmt: 'currency', dp: 2 });
  assert.deepEqual(formatFromCode('[$€-2] #,##0'), { fmt: 'currency', dp: 0, cur: '€' });
  assert.deepEqual(formatFromCode('0.0%'), { fmt: 'percent', dp: 1 });
  assert.deepEqual(formatFromCode('m/d/yyyy'), { fmt: 'date', date: 'mdy' });
  assert.deepEqual(formatFromCode('yyyy-mm-dd hh:mm'), { fmt: 'datetime' });
  assert.deepEqual(formatFromCode('#,##0'), { fmt: 'number', dp: 0 });
  assert.deepEqual(formatFromCode('0.000'), { dp: 3 });
  assert.deepEqual(formatFromCode('@'), { fmt: 'text' });
});

test('an .xlsx file round-trips values, formulas, styles, widths and frozen panes', () => {
  const workbook: Workbook = {
    tabs: [
      {
        id: 'a', name: 'Budget', frozenRows: 1, cols: { A: 180 },
        cells: {
          A1: { v: 'Item', s: { b: true, fill: '#ffeeaa' } },
          B1: { v: 'Cost', s: { b: true, align: 'right' } },
          A2: { v: 'Rent & bills <home>' }, B2: { v: '1200', s: { fmt: 'currency' } },
          A3: { v: 'Food' }, B3: { v: '$300.50' },
          A4: { v: 'Total', s: { i: true, color: '#aa0000' } }, B4: { v: '=SUM(B2:B3)', s: { fmt: 'currency' } },
          C2: { v: '2026-03-04' }, C3: { v: "'007" }, C4: { v: '=CONCAT(A3,"!")' },
          D1: { v: 'TRUE' }, D2: { v: '=1/0' }, D3: { v: '12.5%' },
        },
      },
      { id: 'b', name: 'Other tab', cells: { A1: { v: '=Budget!B4*2' } } },
    ],
  };
  const bytes = workbookToXlsx(workbook, 'Budget');
  assert.ok(bytes.length > 500);
  const { tabs, truncated } = xlsxToTabs(bytes);
  assert.equal(truncated, false);
  assert.deepEqual(tabs.map((t) => t.name), ['Budget', 'Other tab']);
  const [budget, other] = tabs;
  assert.equal(budget.frozenRows, 1);
  assert.deepEqual(budget.cols, { A: 180 });
  assert.deepEqual(budget.cells.A1, { v: 'Item', s: { b: true, fill: '#ffeeaa' } });
  assert.deepEqual(budget.cells.B1, { v: 'Cost', s: { b: true, align: 'right' } });
  assert.equal(budget.cells.A2.v, 'Rent & bills <home>');
  assert.deepEqual(budget.cells.B2, { v: '1200', s: { fmt: 'currency', dp: 2 } });
  assert.deepEqual(budget.cells.B3, { v: '300.5', s: { fmt: 'currency', dp: 2 } });
  assert.deepEqual(budget.cells.A4, { v: 'Total', s: { i: true, color: '#aa0000' } });
  assert.equal(budget.cells.B4.v, '=SUM(B2:B3)');
  assert.equal(budget.cells.C2.v, '2026-03-04');
  assert.equal(budget.cells.C3.v, "'007");
  assert.equal(budget.cells.C4.v, '=CONCAT(A3,"!")');
  assert.equal(budget.cells.D1.v, 'TRUE');
  assert.equal(budget.cells.D2.v, '=1/0');
  assert.deepEqual(budget.cells.D3, { v: '0.125', s: { fmt: 'percent', dp: 1 } });
  assert.equal(other.cells.A1.v, '=Budget!B4*2');
});

test('a file that is not a workbook is refused clearly', () => {
  assert.throws(() => xlsxToTabs(new Uint8Array([1, 2, 3])), /not a valid Excel workbook/);
});

test('merged cells survive an Excel round trip, and the file lists them after the data', () => {
  const tab = emptyTab('Report');
  tab.cells = { A1: { v: 'Quarterly report', s: { b: true } }, A3: { v: 'x' }, B3: { v: 'kept' }, B4: { v: 'hidden?' } };
  tab.merges = ['A1:D1', 'B3:B5', 'A1:A1', 'bad'];
  const bytes = workbookToXlsx({ tabs: [tab] }, 'Report');
  const sheet = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
  assert.ok(sheet.includes('<mergeCells count="2"><mergeCell ref="A1:D1"/><mergeCell ref="B3:B5"/></mergeCells>'));
  assert.ok(sheet.indexOf('</sheetData>') < sheet.indexOf('<mergeCells'));
  const { tabs } = xlsxToTabs(bytes);
  assert.deepEqual(tabs[0].merges, ['A1:D1', 'B3:B5']);
  // What a merge hides doesn't come back.
  assert.deepEqual(Object.keys(tabs[0].cells).sort(), ['A1', 'A3', 'B3']);
  assert.equal(xlsxToTabs(workbookToXlsx({ tabs: [emptyTab('Plain')] })).tabs[0].merges, undefined);
});

test('nothing in a downloaded CSV starts like a formula, and it reads back as it was', () => {
  for (const text of ['=HYPERLINK("x")', '@SUM(1)', '+1+1', '-2+3', '\tx']) assert.equal(inertText(text), `'${text}`);
  for (const number of ['-5', '+4.5', '-.5', '1e3', '-12%', 'plain', '']) assert.equal(inertText(number), number);
  const { tab } = tabFromRows([[inertText('=1+1'), inertText('+1 555 0100')]], { id: 't', name: 'S', cells: {} });
  assert.deepEqual([tab.cells.A1.v, tab.cells.B1.v], ["'=1+1", "'+1 555 0100"]);
});

test('pounds, euros and yen come back from an Excel file as they went', () => {
  const cells = {
    A1: { v: '5', s: { fmt: 'currency' as const, cur: '£' } }, A2: { v: '6.5', s: { fmt: 'currency' as const, dp: 0, cur: '€' } },
    A3: { v: '700', s: { fmt: 'currency' as const, cur: '¥' } }, A4: { v: '8', s: { fmt: 'currency' as const } }, A5: { v: '£9.50' },
  };
  const book = { tabs: [{ ...emptyTab('Money'), cells }] };
  const back = xlsxToTabs(workbookToXlsx(book)).tabs[0].cells;
  assert.deepEqual(['A1', 'A2', 'A3', 'A4', 'A5'].map((at) => [back[at].s?.fmt, back[at].s?.cur]), [['currency', '£'], ['currency', '€'], ['currency', '¥'], ['currency', undefined], ['currency', '£']]);
  assert.equal(back.A5.v, '9.5');
});
