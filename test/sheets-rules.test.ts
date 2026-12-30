import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { applyOps, cloneSheet, opsFrom } from '../src/client/sheets/changes.ts';
import { Engine } from '../src/client/sheets/engine.ts';
import { cleanRule, type ColorRule, parseAddr, type Rule, workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import { deleteCols, deleteRows, deleteTab, duplicateTab, growingFilters, insertCols, insertRows, moveBlock, renameTab, setCell } from '../src/client/sheets/ops.ts';
import { printHtml } from '../src/client/sheets/print.ts';
import { itemFor, rulesFor } from '../src/client/sheets/rules.ts';
import { rangesFrom, rangesText, ruleText } from '../src/client/sheets/rulesDialog.ts';
import { workbookToXlsx, xlsxToTabs } from '../src/client/sheets/xlsx.ts';

// Lists to pick from, and looks that go by what's in cells.

const RED = { fill: '#ff0000' };
const DATA = { A1: 'Task', B1: 'Status', C1: 'Cost', A2: 'Paint', B2: 'Late', C2: '£120', A3: 'Sand', B3: 'done', C3: '80', A4: 'paint', B4: '', C4: '300', A5: 'Wax', B5: 'Lost', C5: 'n/a' };
const book = (rules: Record<string, unknown>, cells: Record<string, string> = DATA): Workbook => workbookFrom({ tabs: [{ id: 'a', name: 'S', rules, cells: Object.fromEntries(Object.entries(cells).map(([at, v]) => [at, { v }])) }, { id: 'l', name: 'Lists', cells: { A1: { v: 'Late' }, A2: { v: 'Done' }, A3: { v: '=1/0' }, A4: { v: 'Done' }, A5: { v: '="Wa"&"iting"' }, A6: { v: '£5' } } }] });
const color = (rule: Partial<ColorRule> & { cells: string[] }) => ({ t: 'color', n: 0, look: RED, ...rule });
const lit = (workbook: Workbook) => { const rules = rulesFor(workbook, 0, new Engine(workbook)); const found: string[] = []; for (let row = 0; row < 7; row += 1) for (let col = 0; col < 4; col += 1) if (rules.look(row, col)?.fill) found.push(`${'ABCD'[col]}${row + 1}`); return found.join(); };

test('which cells a rule colors', () => {
  for (const [rule, cells] of [
    [{ cells: ['C2:C5'], op: 'gt', a: '100' }, 'C2,C4'], [{ cells: ['C2:C5'], op: 'between', a: '80', b: '120' }, 'C2,C3'], [{ cells: ['B2:B5'], op: 'has', a: 'l' }, 'B2,B5'], [{ cells: ['B2:B5'], op: 'is', a: 'DONE' }, 'B3'], [{ cells: ['B2:B5'], op: 'empty' }, 'B4'],
    [{ cells: ['A2:C5'], op: 'is', a: 'late', on: 'B' }, 'A2,B2,C2'], [{ cells: ['A2:A5', 'C2:C3'], op: 'gt', a: '100', on: 'C' }, 'A2,C2,A4'],
    [{ cells: ['A2:A5'], op: 'dup' }, 'A2,A4'], [{ cells: ['A2:A5'], op: 'once' }, 'A3,A5'], [{ cells: ['A2:B5'], op: 'dup', on: 'A' }, 'A2,B2,A4,B4'],
    [{ cells: ['A2:C5'], op: 'formula', a: '=$C2>100' }, 'A2,B2,C2,A4,B4,C4,A5,B5,C5'], [{ cells: ['C2:C5'], op: 'formula', a: '=C2=MAX(C$2:C$5)' }, 'C4'], [{ cells: ['C2:C5'], op: 'gte', a: '=AVERAGE($C$2:$C$5)' }, 'C4'], [{ cells: ['A2:C5'], op: 'formula', a: '=1/0' }, ''],
  ] as Array<[Partial<ColorRule> & { cells: string[] }, string]>) assert.equal(lit(book({ r: color(rule) })), cells, JSON.stringify(rule));
});
test('the first that fits has a part of the look', () => {
  const workbook = book({ b: color({ n: 0, cells: ['C2:C5'], op: 'gt', a: '100', look: { fill: '#00ff00' } }), a: color({ n: 1, cells: ['C2:C5'], op: 'filled', look: { fill: '#ff0000', b: true } }) });
  const rules = rulesFor(workbook, 0, new Engine(workbook));
  assert.deepEqual([rules.look(1, 2), rules.look(2, 2), rules.look(3, 1)], [{ fill: '#00ff00', b: true }, { fill: '#ff0000', b: true }, undefined]);
});
test('a color scale', () => {
  const workbook = book({ r: { t: 'color', n: 0, cells: ['C2:C5'], op: 'scale', colors: ['#000000', '#ffffff'] } });
  const rules = rulesFor(workbook, 0, new Engine(workbook));
  assert.deepEqual([1, 2, 3, 4].map((row) => rules.look(row, 2)?.fill), ['#2e2e2e', '#000000', '#ffffff', undefined]);
});

test('lists: typed, or from cells', () => {
  const workbook = book({ a: { t: 'list', cells: ['B2:B4'], items: ['Late', 'Done', ' Done ', ''], only: true }, b: { t: 'list', cells: ['C2:C50000'], from: { tab: 'l', cells: 'A1:A50000' } } });
  const rules = rulesFor(workbook, 0, new Engine(workbook));
  assert.deepEqual(rules.list(1, 1)?.items().map(({ v }) => v), ['Late', 'Done']);
  assert.deepEqual(rules.list(40_000, 2)?.items(), [{ text: 'Late', v: 'Late' }, { text: 'Done', v: 'Done' }, { text: 'Waiting', v: 'Waiting' }, { text: '£5', v: '£5' }]);
  assert.deepEqual([rules.list(4, 1), rules.list(0, 1)], [undefined, undefined]);
  // What isn't in it, whatever the capitals.
  assert.deepEqual([1, 2, 3, 4].map((row) => rules.strays(row, 1)), [false, false, false, false]);
  assert.deepEqual([rules.strays(1, 2), rules.strays(5, 2)], [true, false]);
  assert.equal(itemFor(rules.list(1, 1)!.items(), ' done')?.v, 'Done');
});

const ruled = (rule: unknown, run: (workbook: Workbook) => void) => { const workbook = book({ r: rule }); run(workbook); return workbook.tabs[0].rules?.r; };
test('rules go along with their cells', () => {
  const rule = color({ cells: ['A2:C5'], op: 'formula', a: '=$C2>Lists!$A$6' });
  const after = (run: (workbook: Workbook) => void) => { const made = ruled(rule, run) as ColorRule | undefined; return made && [made.cells.join(), made.a]; };
  assert.deepEqual(after((w) => insertRows(w, 0, 0, 1)), ['A3:C6', '=$C3>Lists!$A$6']);
  assert.deepEqual(after((w) => insertRows(w, 0, 3, 2)), ['A2:C7', '=$C2>Lists!$A$6']);
  // Without its first row, it's about the next one, not about nothing.
  assert.deepEqual(after((w) => deleteRows(w, 0, 1, 1)), ['A2:C4', '=$C2>Lists!$A$6']);
  assert.deepEqual(after((w) => deleteRows(w, 0, 0, 3)), ['A1:C2', '=$C1>Lists!$A$6']);
  assert.deepEqual(after((w) => insertCols(w, 0, 0, 1)), ['B2:D5', '=$D2>Lists!$A$6']);
  assert.equal(after((w) => deleteRows(w, 0, 1, 4)), undefined);
  assert.deepEqual(after((w) => { renameTab(w, 1, 'My lists'); insertRows(w, 1, 0, 1); }), ['A2:C5', "=$C2>'My lists'!$A$7"]);
  assert.deepEqual(after((w) => deleteTab(w, 1)), ['A2:C5', '=$C2>#REF!']);
  const on = color({ cells: ['A2:C5'], op: 'is', a: 'x', on: 'B' });
  assert.equal((ruled(on, (w) => insertCols(w, 0, 1, 1)) as ColorRule).on, 'C');
  assert.equal(ruled(on, (w) => deleteCols(w, 0, 1, 1)), undefined);
  // All the way down stays all the way down.
  assert.deepEqual(ruled(color({ cells: ['B2:B50000'], op: 'filled' }), (w) => { deleteRows(w, 0, 3, 2); insertRows(w, 0, 0, 1); })?.cells, ['B3:B50000']);
});
test('and so does where a list comes from', () => {
  const list = { t: 'list', cells: ['B2:B5'], from: { tab: 'l', cells: 'A1:A5' } };
  const from = (run: (workbook: Workbook) => void) => (ruled(list, run) as Rule & { t: 'list' }).from;
  assert.deepEqual(from((w) => insertRows(w, 1, 2, 1)), { tab: 'l', cells: 'A1:A6' });
  assert.deepEqual(from((w) => deleteRows(w, 1, 0, 9)), { tab: 'l', cells: '' });
  assert.deepEqual(from((w) => moveBlock(w, 1, { r1: 0, c1: 0, r2: 5, c2: 0 }, 0, 2, 5)), { tab: 'a', cells: 'F3:F7' });
  const workbook = book({ r: { ...list, from: { tab: 'a', cells: 'A1:A5' } } });
  duplicateTab(workbook, 0);
  assert.equal((workbook.tabs[1].rules!.r as Rule & { t: 'list' }).from!.tab, workbook.tabs[1].id);
});
test('a table that grows takes its lists and colors along', () => {
  const workbook = book({ a: { t: 'list', cells: ['B2:B5'], items: ['x'] }, b: color({ cells: ['A2:A3'], op: 'filled' }) });
  workbook.tabs[0].filter = { cells: 'A1:C5' };
  const grown = growingFilters(workbook);
  setCell(workbook.tabs[0], 5, 0, { v: 'New' }); grown(workbook);
  assert.deepEqual([workbook.tabs[0].rules!.a.cells, workbook.tabs[0].rules!.b.cells], [['B2:B6'], ['A2:A3']]);
});

test('together: only the owner changes rules over protected cells', () => {
  const sheet = { title: '', tabs: book({}).tabs };
  sheet.tabs[0].locks = ['B2:B3'];
  const [free, over] = [['C2:C5'], ['A1:C2']].map((cells) => opsFrom([{ t: 'tab', tab: 'a', rules: { r: color({ cells, op: 'filled' }) } }]));
  assert.deepEqual([applyOps(cloneSheet(sheet), free, false).denied, applyOps(cloneSheet(sheet), over, false).denied, applyOps(cloneSheet(sheet), over, true).denied], [false, true, false]);
  const next = cloneSheet(sheet); applyOps(next, free, false);
  assert.equal(next.tabs[0].rules!.r.t, 'color');
  assert.deepEqual(opsFrom([{ t: 'tab', tab: 'a', rules: { 'no<b>': color({ cells: ['A1:A2'], op: 'filled' }), r: null, s: { t: 'color' } } }]), [{ t: 'tab', tab: 'a', rules: { r: null } }]);
});

test('read warily', () => {
  for (const bad of [null, {}, { t: 'list', cells: [], items: ['x'] }, { t: 'list', cells: ['A1:A2'], items: [] }, { t: 'color', cells: ['A1:A2'], op: 'gt', a: '1' }, { t: 'color', cells: ['A1:A2'], op: 'formula', a: 'A1>1', look: RED }, { t: 'color', cells: ['A1:A2'], op: 'scale', colors: ['red', 'url(x)'] }, { t: 'color', cells: ['nope'], op: 'filled', look: RED }]) assert.equal(cleanRule(bad), undefined, JSON.stringify(bad));
  assert.deepEqual(cleanRule({ t: 'color', n: 1.5, cells: ['B3:A1', 5], op: 'has', a: 5, look: { fill: 'red;x', b: true, icon: 'solid/star', fmt: 'text' }, on: 'ZZZ' }), { t: 'color', n: 0, cells: ['A1:B3'], op: 'has', a: '', look: { b: true } });
});
test('ranges as people type them', () => {
  assert.deepEqual([rangesFrom('b2:b9, $D$4'), rangesFrom('B2:B'), rangesFrom('C:B'), rangesFrom('B2:'), rangesFrom(''), rangesFrom('A1:A2, x')], [['B2:B9', 'D4:D4'], ['B2:B50000'], ['B1:C50000'], undefined, undefined, undefined]);
  assert.equal(rangesText(['B2:B9', 'D4:D4', 'B2:B50000', 'B1:C50000']), 'B2:B9, D4, B2:B, B:C');
  assert.equal(ruleText(cleanRule(color({ cells: ['A1:B2'], op: 'between', a: '1', b: '2', on: 'B' })) as ColorRule), 'Column B: is between 1 and 2');
});
test('on paper too', () => {
  const workbook = book({ r: color({ cells: ['C2:C5'], op: 'gt', a: '100' }) });
  const { html } = printHtml({ title: 'T', workbook, tab: 0, engine: new Engine(workbook) });
  assert.equal(html.match(/background-color:#ff0000/g)?.length, 2);
});

test('to Excel and back, the same cells are colored', () => {
  for (const rule of [
    { op: 'gt', a: '100' }, { op: 'gte', a: '=AVERAGE($C$2:$C$5)' }, { op: 'between', a: '80', b: '120' }, { op: 'filled' }, { op: 'empty' }, { op: 'dup' }, { op: 'once' }, { op: 'formula', a: '=$C2>100' }, { op: 'is', a: '80' },
    { op: 'gt', a: '100', on: 'C' }, { op: 'has', a: 'l', on: 'B' }, { op: 'hasnt', a: 'l', on: 'B' }, { op: 'starts', a: 'L', on: 'B' }, { op: 'ends', a: 't', on: 'B' }, { op: 'is', a: 'Late', on: 'B' }, { op: 'empty', on: 'B' }, { op: 'dup', on: 'A' },
  ] as Array<Partial<ColorRule>>) {
    const workbook = book({ r: color({ cells: rule.on || rule.op === 'formula' ? ['A2:C5'] : ['C2:C5'], ...rule } as never) });
    const { tabs } = xlsxToTabs(workbookToXlsx(workbook));
    assert.equal(lit({ tabs }), lit(workbook), JSON.stringify(rule));
    assert.deepEqual((tabs[0].rules!.x000 as ColorRule).look, RED);
  }
  for (const rule of [{ op: 'has', a: 'a*b"c' }, { op: 'starts', a: 'L' }]) assert.deepEqual(xlsxToTabs(workbookToXlsx(book({ r: color({ cells: ['B2:B5'], ...rule } as never) }))).tabs[0].rules!.x000, { t: 'color', n: 0, cells: ['B2:B5'], ...rule, look: RED });
});
test('lists and scales to Excel and back', () => {
  const workbook = book({ a: { t: 'list', cells: ['B2:B5', 'D2:D2'], items: ['Late', 'Say "hi"'], only: true }, b: { t: 'list', cells: ['C2:C50000'], from: { tab: 'l', cells: 'A1:A5' } }, c: { t: 'color', n: 0, cells: ['C2:C5'], op: 'scale', colors: ['#ffffff', '#ffd666', '#ff0000'] }, d: { t: 'list', cells: ['F1:F2'], items: ['a, b'] } });
  const bytes = workbookToXlsx(workbook);
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
  assert.ok(xml.indexOf('<conditionalFormatting') > xml.indexOf('</sheetData>') && xml.indexOf('<dataValidations count="2"') > xml.indexOf('<conditionalFormatting'));
  const { tabs } = xlsxToTabs(bytes);
  assert.deepEqual(Object.values(tabs[0].rules!), [{ t: 'list', cells: ['B2:B5', 'D2:D2'], items: ['Late', 'Say "hi"'], only: true }, { t: 'list', cells: ['C2:C50000'], from: { tab: tabs[1].id, cells: 'A1:A5' } }, { t: 'color', n: 0, cells: ['C2:C5'], op: 'scale', colors: ['#ffffff', '#ffd666', '#ff0000'] }]);
  const { row, col } = parseAddr('B2')!;
  assert.equal(rulesFor({ tabs }, 0, new Engine({ tabs })).list(row, col)?.rule.only, true);
});
test('what newer Excel files say in their own way', () => {
  const file = zipSync(Object.fromEntries(Object.entries({
    'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="1" r:id="r1"/><sheet name="Bob\'s" sheetId="2" r:id="r2"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData/><conditionalFormatting sqref="A1:A1048576"><cfRule type="iconSet" priority="1"/><cfRule type="expression" dxfId="0" priority="2"><formula>'Bob''s'!$A$1&gt;1</formula></cfRule></conditionalFormatting><extLst><ext><x14:dataValidations><x14:dataValidation type="list" showErrorMessage="1"><x14:formula1><xm:f>'Bob''s'!$A$1:$A$3</xm:f></x14:formula1><xm:sqref>B2:B9</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst></worksheet>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>', 'xl/styles.xml': '<styleSheet><dxfs><dxf><font><b/><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs></styleSheet>',
  }).map(([path, text]) => [path, strToU8(text)])));
  const { tabs } = xlsxToTabs(file);
  assert.deepEqual(Object.values(tabs[0].rules!), [{ t: 'list', cells: ['B2:B9'], from: { tab: tabs[1].id, cells: 'A1:A3' }, only: true }, { t: 'color', n: 1, cells: ['A1:A50000'], op: 'formula', a: "='Bob s'!$A$1>1", look: { b: true, color: '#9c0006', fill: '#ffc7ce' } }]);
});
