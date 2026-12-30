import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { type BorderPlace, lineCss, linesAround, setBorders, stylesOf } from '../src/client/sheets/borders.ts';
import { Engine } from '../src/client/sheets/engine.ts';
import { valueOf } from '../src/client/sheets/format.ts';
import { heightsNeeded, lineHeight, MOST_HEIGHT } from '../src/client/sheets/lines.ts';
import { type CellStyle, cleanStyle, emptyTab, parseAddr, parseRange, ROW_HEIGHT, rowLayout, type Tab } from '../src/client/sheets/model.ts';
import { clearHiddenCells } from '../src/client/sheets/model.ts';
import { printHtml } from '../src/client/sheets/print.ts';
import { workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';

// Lines around cells, and text over several lines.

const around = (tab: Tab, at: string) => { const { row, col } = parseAddr(at)!; const m = (tab.merges ?? []).map((text) => parseRange(text)!).find((r) => r.r1 === row && r.c1 === col); const l = linesAround(stylesOf(tab), m ?? { r1: row, r2: row, c1: col, c2: col }); return (['bt', 'br', 'bb', 'bl'] as const).map((side) => l[side]?.split(' ')[0][0] ?? '-').join(''); };
const draw = (tab: Tab, range: string, place: BorderPlace, line = 'thin', hidden?: Set<number>) => { setBorders(tab, parseRange(range)!, place, line, hidden); return tab; };

test('where the lines go', () => {
  for (const [place, corner, middle, beside] of [
    ['all', 'tttt', 'tttt', '---t'], ['outer', 't--t', '----', '---t'], ['inner', '-tt-', 'tttt', '----'], ['bt', 't---', '----', '----'], ['bl', '---t', '----', '----'],
  ] as Array<[BorderPlace, string, string, string]>) {
    const tab = draw(emptyTab(), 'B2:D4', place);
    assert.deepEqual([around(tab, 'B2'), around(tab, 'C3'), around(tab, 'E3')], [corner, middle, beside], place);
  }
});
test('the last line on a shared side counts, and taking it away works from both', () => {
  const tab = draw(draw(emptyTab(), 'A1:A1', 'all', 'thin'), 'B1:B1', 'bl', 'thick');
  assert.deepEqual([around(tab, 'A1'), around(tab, 'B1')], ['tttt', '---t']);
  assert.equal(linesAround(stylesOf(tab), parseRange('A1:A1')!).br, 'thick');
  draw(tab, 'B1:B1', 'none');
  assert.deepEqual([around(tab, 'A1'), around(tab, 'B1')], ['t-tt', '----']);
  assert.deepEqual(Object.keys(draw(draw(emptyTab(), 'B2:D4', 'all'), 'B2:D4', 'none').cells), []);
});
test('merged cells are one, and hidden rows are left alone', () => {
  const tab: Tab = { ...emptyTab(), merges: ['B2:C3'], cells: { B2: { v: 'Title' } } };
  draw(tab, 'B2:C3', 'outer', 'medium'); clearHiddenCells(tab);
  assert.equal(around(tab, 'B2'), 'mmmm');
  assert.deepEqual([around(tab, 'D3'), around(tab, 'C4'), around(tab, 'B4')], ['---m', 'm---', 'm---']);
  draw(tab, 'D3:D3', 'none');
  assert.equal(around(tab, 'B2'), 'm-mm');
  const some = draw(emptyTab(), 'A1:A3', 'all', 'thin', new Set([1]));
  assert.deepEqual(Object.keys(some.cells), ['A1', 'A3']);
});
test('read warily', () => {
  assert.deepEqual(cleanStyle({ bt: 'thin', br: 'thick #FF0000', bb: 'wavy', bl: 'thin;x:url(y)', wrap: 'yes', va: 'under' }), { bt: 'thin', br: 'thick #ff0000' });
  assert.deepEqual(cleanStyle({ wrap: true, va: 'top' }), { wrap: true, va: 'top' });
  assert.equal(lineCss('double #ff0000'), '3px double #ff0000');
  assert.equal(lineCss('thin'), '1px solid var(--ink)');
  // Values alone bring no looks with them.
  assert.deepEqual(valueOf({ value: 'a' }, { v: 'a', s: { wrap: true, bt: 'thin', va: 'top' } }), { v: 'a', s: {} });
});

const heights = (cells: Tab['cells'], more: Partial<Tab> = {}) => { const tab: Tab = { ...emptyTab(), cells, ...more }; const needs = heightsNeeded(tab, (r, c) => { const v = new Engine({ tabs: [tab] }).value(0, r, c); return typeof v === 'string' ? v : undefined; }); return (row: number) => rowLayout(tab, undefined, needs).height(row - 1); };
test('rows are as tall as their text', () => {
  const long = 'word '.repeat(40).trim();
  const one = lineHeight(undefined);
  const at = heights({ A1: { v: long }, A2: { v: long, s: { wrap: true } }, A3: { v: 'a\nb\nc' }, A4: { v: 'short', s: { wrap: true } }, A5: { v: '123456789012345', s: { wrap: true } }, A6: { v: 'x\n'.repeat(99) }, A7: { v: `="a"&CHAR(10)&"b"`, s: { wrap: true } } });
  assert.deepEqual([at(1), at(3), at(4), at(5), at(6), at(7)], [ROW_HEIGHT, 3 * one + 5, ROW_HEIGHT, ROW_HEIGHT, MOST_HEIGHT, 2 * one + 5]);
  assert.ok(at(2) > 5 * one);
  assert.ok(heights({ A2: { v: long, s: { wrap: true } } }, { cols: { A: 400 } })(2) < at(2), 'less in a wider column');
  assert.ok(heights({ A2: { v: long, s: { wrap: true } } }, { merges: ['A2:D2'] })(2) < at(2), 'or merged over more of them');
  assert.ok(heights({ A2: { v: long, s: { wrap: true, size: 20 } } })(2) > at(2), 'more for larger text');
});

test('to Excel and back', () => {
  const looks: Record<string, CellStyle> = { A1: { bt: 'thin', br: 'thick #ff0000', bb: 'double', bl: 'dashed' }, B1: { bb: 'dotted' }, C1: { wrap: true, va: 'top' }, D1: { va: 'middle', align: 'center' }, A3: { bt: 'medium', br: 'medium', bb: 'medium', bl: 'medium', fill: '#eeeeee' } };
  const cells = Object.fromEntries(Object.entries(looks).map(([at, s]) => [at, { v: at, s }]));
  const bytes = workbookToXlsx({ tabs: [{ ...emptyTab(), cells: { ...cells, E1: { v: 'one\ntwo' } }, merges: ['A3:B4'] }] });
  const [tab] = xlsxToTabs(bytes).tabs;
  for (const [at, s] of Object.entries(looks)) assert.deepEqual(tab.cells[at].s, s, at);
  assert.deepEqual([tab.cells.E1, tab.merges, tab.cells.B4], [{ v: 'one\ntwo', s: { wrap: true } }, ['A3:B4'], undefined]);
  // Excel wants the lines on every cell at the edge of merged ones.
  assert.equal(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']).match(/<c r="B4" s="\d+"/g)?.length, 1);
});
test('on paper', () => {
  const print = (tab: Tab) => printHtml({ title: 'T', workbook: { tabs: [tab] }, tab: 0, engine: new Engine({ tabs: [tab] }) }).html;
  const lined = print(draw({ ...emptyTab(), cells: { A1: { v: 'x' } } }, 'B2:B3', 'outer', 'thick'));
  assert.equal(lined.match(/<tr>/g)!.length, 3);
  assert.ok(lined.includes('class="is-ruled"') && lined.includes('border-top:3px solid var(--ink)'));
  assert.ok(!print({ ...emptyTab(), cells: { A1: { v: 'x' } } }).includes('is-ruled'));
});
