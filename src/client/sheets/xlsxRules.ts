import { exactText, isFormula, parseLiteral, sheetPrefix } from './engine.ts';
import { addr, cleanRule, colName, type CellStyle, type ColorRule, MAX_COLS, MAX_ROWS, parseRange, rectAddr, type Rule, rulesOf, type Tab, type Workbook } from './model.ts';
import { child, children, escapeXml, find, type XmlNode } from './xml.ts';

// Lists to pick from and colors by rule in an Excel workbook, where they're
// called data validation and conditional formatting. Excel's kinds that aren't
// here are left out.

type Write = { workbook: Workbook; tab: Tab; look: (look: CellStyle) => number; formula: (text: string) => string | undefined };
const CELL_OPS: Partial<Record<ColorRule['op'], string>> = { is: 'equal', isnt: 'notEqual', gt: 'greaterThan', gte: 'greaterThanOrEqual', lt: 'lessThan', lte: 'lessThanOrEqual', between: 'between' };
const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;
const plain = (text: string) => text.replace(/[~*?]/g, '~$&');
const absolute = (cells: string) => { const { r1, r2, c1, c2 } = parseRange(cells)!; return `$${colName(c1)}$${r1 + 1}:$${colName(c2)}$${r2 + 1}`; };

function colorXml(rule: ColorRule, priority: number, { look, formula }: Write): string {
  const { op, a = '', b = '', on } = rule;
  const first = parseRange(rule.cells[0])!;
  const at = on ? `$${on}${first.r1 + 1}` : addr(first.r1, first.c1);
  const operand = (text: string) => { if (isFormula(text)) return formula(text); const { value } = parseLiteral(text); return typeof value === 'number' ? exactText(value) : quoted(text); };
  const [x, y] = [operand(a), operand(b)];
  if (x === undefined || y === undefined) return '';
  const wrap = (attrs: string, inside: string) => `<conditionalFormatting sqref="${rule.cells.join(' ')}"><cfRule ${attrs} priority="${priority}">${inside}</cfRule></conditionalFormatting>`;
  const f = (text: string) => `<formula>${escapeXml(text)}</formula>`;
  if (op === 'scale') {
    const { colors = [] } = rule;
    const stops = colors.length > 2 ? ['<cfvo type="min"/>', '<cfvo type="percent" val="50"/>', '<cfvo type="max"/>'] : ['<cfvo type="min"/>', '<cfvo type="max"/>'];
    return wrap('type="colorScale"', `<colorScale>${stops.join('')}${colors.map((color) => `<color rgb="FF${color.slice(1).toUpperCase()}"/>`).join('')}</colorScale>`);
  }
  const dxf = `dxfId="${look(rule.look ?? {})}"`;
  if (op === 'formula') return wrap(`type="expression" ${dxf}`, f(x));
  if ((op === 'dup' || op === 'once') && !on) return wrap(`type="${op === 'dup' ? 'duplicateValues' : 'uniqueValues'}" ${dxf}`, '');
  const text = isFormula(a) ? x : quoted(plain(a)), length = isFormula(a) ? `LEN(${x})` : String(a.length);
  const says: Partial<Record<ColorRule['op'], string>> = {
    has: `NOT(ISERROR(SEARCH(${text},${at})))`, hasnt: `ISERROR(SEARCH(${text},${at}))`, starts: `LEFT(${at},${length})=${isFormula(a) ? x : quoted(a)}`, ends: `RIGHT(${at},${length})=${isFormula(a) ? x : quoted(a)}`,
    empty: `LEN(TRIM(${at}))=0`, filled: `LEN(TRIM(${at}))>0`,
    is: `${at}=${x}`, isnt: `${at}<>${x}`, gt: `AND(ISNUMBER(${at}),${at}>${x})`, gte: `AND(ISNUMBER(${at}),${at}>=${x})`, lt: `AND(ISNUMBER(${at}),${at}<${x})`, lte: `AND(ISNUMBER(${at}),${at}<=${x})`, between: `AND(ISNUMBER(${at}),${at}>=MIN(${x},${y}),${at}<=MAX(${x},${y}))`,
    ...(on && first ? { dup: `COUNTIF($${on}$${first.r1 + 1}:$${on}$${first.r2 + 1},${at})>1`, once: `COUNTIF($${on}$${first.r1 + 1}:$${on}$${first.r2 + 1},${at})=1` } : {}),
  };
  if (on) return wrap(`type="expression" ${dxf}`, f(says[op]!));
  const kinds: Partial<Record<ColorRule['op'], [string, string]>> = { has: ['containsText', 'containsText'], hasnt: ['notContainsText', 'notContains'], starts: ['beginsWith', 'beginsWith'], ends: ['endsWith', 'endsWith'] };
  if (kinds[op] && !isFormula(a)) return wrap(`type="${kinds[op]![0]}" ${dxf} operator="${kinds[op]![1]}" text="${escapeXml(a)}"`, f(says[op]!));
  if (op === 'empty' || op === 'filled') return wrap(`type="${op === 'empty' ? 'containsBlanks' : 'notContainsBlanks'}" ${dxf}`, f(says[op]!));
  if (CELL_OPS[op]) return wrap(`type="cellIs" ${dxf} operator="${CELL_OPS[op]}"`, op === 'between' ? f(x) + f(y) : f(x));
  return wrap(`type="expression" ${dxf}`, f(says[op]!));
}

// In the order Excel wants them, after merged cells.
export function rulesXml(write: Write): string {
  const { workbook, tab } = write;
  let priority = 0;
  const colors: string[] = [];
  const lists: string[] = [];
  for (const [, rule] of rulesOf(tab)) {
    if (rule.t === 'color') { priority += 1; colors.push(colorXml(rule, priority, write)); continue; }
    let source: string | undefined;
    // What's typed has to fit in 255 characters, with commas between.
    if (rule.items) { const text = rule.items.join(','); if (text.length <= 255 && !rule.items.some((item) => item.includes(','))) source = quoted(text); } else {
      const from = workbook.tabs.find(({ id }) => id === rule.from!.tab);
      if (from && rule.from!.cells) source = `${from === tab ? '' : sheetPrefix(from.name)}${absolute(rule.from!.cells)}`;
    }
    if (source) lists.push(`<dataValidation type="list" allowBlank="1"${rule.only ? ' showErrorMessage="1"' : ''} sqref="${rule.cells.join(' ')}"><formula1>${escapeXml(source)}</formula1></dataValidation>`);
  }
  return `${colors.join('')}${lists.length ? `<dataValidations count="${lists.length}">${lists.join('')}</dataValidations>` : ''}`;
}

// --- Reading ---
const cellsFrom = (sqref: string | undefined) => (sqref ?? '').trim().split(/\s+/).flatMap((part) => {
  const [a, b = a] = part.replace(/\$/g, '').split(':');
  // Past the end here counts as down to the end.
  const fit = (text: string) => { const m = /^([A-Z]{1,3})(\d+)$/.exec(text); return m ? `${m[1]}${Math.min(Number(m[2]), MAX_ROWS)}` : text; };
  const whole = /^([A-Z]{1,3}):([A-Z]{1,3})$/.exec(part.replace(/\$/g, ''));
  const rect = parseRange(whole ? `${whole[1]}1:${whole[2]}${MAX_ROWS}` : `${fit(a)}:${fit(b)}`);
  return rect && rect.c2 < MAX_COLS ? [rectAddr(rect)] : [];
});
const unquoted = (text: string) => { const m = /^"((?:[^"]|"")*)"$/.exec(text.trim()); return m ? m[1].replace(/""/g, '"') : undefined; };

// `named`: a tab's id by what it's called in the file. `looks`: the file's
// formatting for these, by number.
export function readRules(ws: XmlNode | undefined, tab: Tab, named: (name: string) => string | undefined, looks: CellStyle[], formula: (text: string) => string, colorOf: (node: XmlNode | undefined) => string | undefined): Record<string, Rule> | undefined {
  const found: Rule[] = [];
  const add = (rule: unknown) => { const clean = cleanRule(rule); if (clean) found.push(clean); };
  const extensions = children(child(ws, 'extLst'), 'ext');
  for (const one of [child(ws, 'dataValidations'), ...extensions.map((ext) => child(ext, 'dataValidations'))].flatMap((all) => children(all, 'dataValidation'))) {
    if (one.attrs.type !== 'list') continue;
    const source = child(one, 'formula1');
    const text = (child(source, 'f')?.text ?? source?.text ?? '').trim();
    const cells = cellsFrom(one.attrs.sqref ?? child(one, 'sqref')?.text);
    const only = ['1', 'true'].includes(one.attrs.showErrorMessage ?? '') && !['warning', 'information'].includes(one.attrs.errorStyle ?? '');
    const typed = unquoted(text);
    if (typed !== undefined) { add({ t: 'list', cells, items: typed.split(','), only }); continue; }
    const m = /^(?:(?:'((?:[^']|'')+)'|([^!'()]+))!)?(\$?[A-Z]{1,3}\$?\d*(?::\$?[A-Z]{1,3}\$?\d*)?)$/.exec(text);
    const from = m && (m[1] ?? m[2]) !== undefined ? named((m[1] ?? m[2]).replace(/''/g, "'")) : tab.id;
    const [range] = m ? cellsFrom(m[3]) : [];
    if (from && range) add({ t: 'list', cells, from: { tab: from, cells: range }, only });
  }
  const rules = children(ws, 'conditionalFormatting').flatMap((block) => children(block, 'cfRule').map((rule) => ({ rule, cells: cellsFrom(block.attrs.sqref) }))).sort((a, b) => Number(a.rule.attrs.priority) - Number(b.rule.attrs.priority));
  rules.forEach(({ rule, cells }, n) => {
    const { type, operator, text = '' } = rule.attrs;
    const look = looks[Number(rule.attrs.dxfId)] ?? {};
    const [a, b] = children(rule, 'formula').map(({ text: source }) => { const typed = unquoted(source); if (typed !== undefined) return typed; const { value } = parseLiteral(source.trim()); return typeof value === 'number' ? exactText(value) : formula(source); });
    const base = { t: 'color', n, cells, look };
    const kinds: Record<string, ColorRule['op']> = { containsText: 'has', notContainsText: 'hasnt', beginsWith: 'starts', endsWith: 'ends' };
    if (type === 'expression' && a !== undefined) add({ ...base, op: 'formula', a: a.startsWith('=') ? a : `=${a}` });
    else if (type && kinds[type] && text) add({ ...base, op: kinds[type], a: text });
    else if (type === 'containsBlanks') add({ ...base, op: 'empty' });
    else if (type === 'notContainsBlanks') add({ ...base, op: 'filled' });
    else if (type === 'duplicateValues') add({ ...base, op: 'dup' });
    else if (type === 'uniqueValues') add({ ...base, op: 'once' });
    else if (type === 'colorScale') add({ ...base, op: 'scale', colors: children(find(rule, 'colorScale'), 'color').map(colorOf) });
    else if (type === 'cellIs') { const op = (Object.keys(CELL_OPS) as ColorRule['op'][]).find((key) => CELL_OPS[key] === operator); if (op) add({ ...base, op, a, b }); }
  });
  return found.length ? Object.fromEntries(found.map((rule, i) => [`x${String(i).padStart(3, '0')}`, rule])) : undefined;
}
