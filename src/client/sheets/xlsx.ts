import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import { asText, CellError, Engine, exactText, isFormula, parseFormula, parseLiteral, readTime, shiftFormula, timeText, tokenize, type Hint, type Scalar } from './engine.ts';
import { formatDatePattern } from './engine.ts';
import {
  addr, cleanCurrency, cleanFont, cleanFontSize, cleanMerges, cleanTabName, clearHiddenCells, colIndex, colName, currencyPlaces, datePattern, DEFAULT_COL_WIDTH, DEFAULT_FONT, DEFAULT_FONT_SIZE, MAX_COLS, MAX_ROWS, newTabId, parseAddr, styleIn,
  BORDER_KINDS, type BorderKind, mergeRects, cleanFilter, type ColumnFilter, type FilterOp, parseRange, type CellStyle, type DateLook, type NumberFormat, type Tab, type Workbook,
} from './model.ts';
import { hasBorder, lineFrom, type Side } from './borders.ts';
import { testOf, shownText } from './filters.ts';
import { filterBlocker, renameSheets, uniqueTabName } from './ops.ts';
import { readRules, rulesXml } from './xlsxRules.ts';
import { chartFiles } from './xlsxCharts.ts';
import { child, children, escapeXml, find, parseXml, type XmlNode } from './xml.ts';

// Excel workbooks (.xlsx) in and out, written by hand on top of a zip
// library: values, formulas (with their last results), fonts and font sizes,
// bold, italic, underline, strikethrough, text and fill colors, alignment,
// number formats, column widths and frozen rows and columns. Charts only go out.

const PX_PER_CHAR = 7;

// Functions newer than Excel 2007 carry a prefix in the file format.
const XLFN = new Set(['CONCAT', 'TEXTJOIN', 'IFS', 'SWITCH', 'XOR', 'XLOOKUP', 'IFNA', 'DAYS', 'STDEV.S', 'STDEV.P', 'VAR.S', 'VAR.P', 'MAXIFS', 'MINIFS', 'ISOWEEKNUM', 'RANK.EQ', 'MODE.SNGL', 'PERCENTILE.INC', 'QUARTILE.INC']);

// These can do without their last part here, and can't in Excel.
const NEEDS_SECOND: Record<string, string> = { ROUND: '0', ROUNDUP: '0', ROUNDDOWN: '0', CEILING: '1', FLOOR: '1' };

// Undefined for one that can't be read: Excel calls the whole file damaged if
// there's one like that in it.
export function formulaToExcel(formula: string): string | undefined {
  const src = formula.slice(1);
  let tokens;
  try { parseFormula(src); tokens = tokenize(src); } catch { return undefined; }
  let out = '';
  let last = 0;
  const put = (at: number, text: string, end = at) => { out += src.slice(last, at) + text; last = end; };
  // The brackets we're in: which function's, and how many commas so far.
  const open: Array<{ name?: string; commas: number }> = [];
  tokens.forEach((token, i) => {
    if (token.type === 'func' && XLFN.has(token.name)) put(token.start, '_xlfn.');
    if (token.type !== 'op') return;
    const before = tokens[i - 1];
    if (token.value === '(') open.push({ name: before?.type === 'func' ? before.name : undefined, commas: 0 });
    if (token.value === ',') {
      if (open.length) open[open.length - 1].commas += 1;
      // Written with a semicolon, as in some countries. Files always have commas.
      if (src[token.start] === ';') put(token.start, ',', token.end);
    }
    if (token.value === ')') {
      const { name, commas } = open.pop() ?? { commas: 0 };
      if (name && !commas && NEEDS_SECOND[name]) put(token.start, `,${NEEDS_SECOND[name]}`);
    }
  });
  return out + src.slice(last);
}

export const formulaFromExcel = (text: string) => `=${text.replace(/_xl(?:fn|ws)\./gi, '')}`;

// --- Number formats ---
function numFmtCode(fmt: NumberFormat, dp: number | undefined, cur?: string, look?: DateLook): string | undefined {
  const decimals = (n: number) => (n > 0 ? `.${'0'.repeat(n)}` : '');
  switch (fmt) {
    case 'number': return `#,##0${decimals(dp ?? 2)}`;
    case 'currency': return `"${cur ?? '$'}"#,##0${decimals(dp ?? currencyPlaces(cur))}`;
    case 'percent': return `0${decimals(dp ?? 2)}%`;
    case 'date': return datePattern(look);
    case 'datetime': return `${datePattern(look)} hh:mm`;
    // With seconds if there are any (withHint).
    case 'time': return dp ? '[h]:mm:ss' : '[h]:mm';
    case 'text': return '@';
    default: return dp !== undefined ? `0${decimals(dp)}` : undefined;
  }
}

const BUILTIN_FORMATS: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"$"#,##0', 6: '"$"#,##0', 7: '"$"#,##0.00', 8: '"$"#,##0.00',
  9: '0%', 10: '0.00%', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 22: 'yyyy-mm-dd hh:mm',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0',
  37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00', 44: '"$"#,##0.00', 49: '@',
};

export function formatFromCode(code: string): { fmt?: NumberFormat; dp?: number; cur?: string; date?: DateLook } {
  // Its sign can be in quotes, or with a language, as in [$€-407] and [$CHF-807].
  let sign: string | undefined;
  const plain = code.split(';')[0].replace(/"[^"]*"|\\.|\[[^\]]*\]/g, (m) => {
    const found = m.startsWith('[') ? /^\[\$([^\]-]+)/.exec(m)?.[1].trim() : /\p{Sc}/u.exec(m)?.[0];
    if (!found) return '';
    sign ??= found;
    return '$';
  });
  const cur = cleanCurrency(sign ?? /\p{Sc}/u.exec(plain)?.[0]);
  if (plain === '@') return { fmt: 'text' };
  const dot = /\.(0+)/.exec(plain);
  const dp = dot ? dot[1].length : /0/.test(plain) ? 0 : undefined;
  // Hours in brackets go past a day. Other brackets are gone by now.
  if (/\[h+\]/i.test(code) || (/[hs]/i.test(plain) && !/[yd#]/i.test(plain) && !/general/i.test(plain))) return { fmt: 'time' };
  if (/[ymd]/i.test(plain) && !/[#0]/.test(plain)) {
    const day = plain.toLowerCase().replace(/[hs].*$/, '').replace(/[^ymd]/g, '');
    const date: DateLook | undefined = /^d{1,2}m{3,}y+$/.test(day) || /^m{3,}d{1,2}y+$/.test(day) ? 'long' : /^d+m{1,2}y+$/.test(day) ? 'dmy' : /^m{1,2}d+y+$/.test(day) ? 'mdy' : undefined;
    return { fmt: /h/i.test(plain) ? 'datetime' : 'date', ...(date ? { date } : {}) };
  }
  if (/%/.test(plain)) return { fmt: 'percent', dp };
  if (/\p{Sc}/u.test(plain)) return { fmt: 'currency', dp, ...(cur ? { cur } : {}) };
  if (/#,##0/.test(plain)) return { fmt: 'number', dp };
  if (/^0(\.0+)?$/.test(plain.trim())) return { dp };
  return {};
}

// --- Writing ---
type XlsxCell = { ref: string; value: Scalar; formula?: string; style?: CellStyle };

const colorAttr = (hex: string) => `FF${hex.slice(1).toUpperCase()}`;

class StyleTable {
  fonts: string[];
  fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  numFmts: string[] = [];
  // What conditional formatting looks like, which only says what it changes.
  dxfs: string[] = [];
  dxf({ b, i, u, s, color, fill }: CellStyle): number {
    const font = b || i || u || s || color ? `<font>${b ? '<b/>' : ''}${i ? '<i/>' : ''}${s ? '<strike/>' : ''}${u ? '<u/>' : ''}${color ? `<color rgb="${colorAttr(color)}"/>` : ''}</font>` : '';
    const xml = `<dxf>${font}${fill ? `<fill><patternFill patternType="solid"><bgColor rgb="${colorAttr(fill)}"/></patternFill></fill>` : ''}</dxf>`;
    const known = this.dxfs.indexOf(xml);
    return known < 0 ? this.dxfs.push(xml) - 1 : known;
  }
  borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private index = new Map<string, number>();
  // The file's default font and size: those of its first tab.
  private font: string;
  private size: number;

  constructor(first: Tab | undefined) {
    this.font = first?.font ?? DEFAULT_FONT;
    this.size = first?.size ?? DEFAULT_FONT_SIZE;
    this.fonts = [`<font><sz val="${this.size}"/><name val="${escapeXml(this.font)}"/></font>`];
  }

  // The style's font and size are the ones it's shown in, set or not.
  // An Excel cell has no place for an icon.
  id({ font: name = DEFAULT_FONT, size = DEFAULT_FONT_SIZE, icon: _icon, iconColor: _color, ...rest }: CellStyle): number {
    const style: CellStyle = { ...rest, ...(name !== this.font ? { font: name } : {}), ...(size !== this.size ? { size } : {}) };
    if (!Object.keys(style).length) return 0;
    const key = JSON.stringify(style);
    const known = this.index.get(key);
    if (known !== undefined) return known;
    const font = `<font>${style.b ? '<b/>' : ''}${style.i ? '<i/>' : ''}${style.s ? '<strike/>' : ''}${style.u ? '<u/>' : ''}<sz val="${size}"/>${style.color ? `<color rgb="${colorAttr(style.color)}"/>` : ''}<name val="${escapeXml(name)}"/></font>`;
    let fontId = this.fonts.indexOf(font);
    if (fontId < 0) fontId = this.fonts.push(font) - 1;
    let fillId = 0;
    if (style.fill) {
      const fill = `<fill><patternFill patternType="solid"><fgColor rgb="${colorAttr(style.fill)}"/><bgColor indexed="64"/></patternFill></fill>`;
      fillId = this.fills.indexOf(fill);
      if (fillId < 0) fillId = this.fills.push(fill) - 1;
    }
    let numFmtId = 0;
    const code = numFmtCode(style.fmt || 'auto', style.dp, style.cur, style.date);
    if (code === '@') numFmtId = 49;
    else if (code) {
      let i = this.numFmts.indexOf(code);
      if (i < 0) i = this.numFmts.push(code) - 1;
      numFmtId = 164 + i;
    }
    const align = style.align || style.va || style.wrap ? `<alignment${style.align ? ` horizontal="${style.align}"` : ''}${style.va ? ` vertical="${style.va === 'top' ? 'top' : 'center'}"` : ''}${style.wrap ? ' wrapText="1"' : ''}/>` : '';
    let borderId = 0;
    if (hasBorder(style)) {
      const side = (name: string, line: string | undefined) => { if (!line) return `<${name}/>`; const { kind, color } = lineFrom(line); return `<${name} style="${kind}"><color ${color ? `rgb="${colorAttr(color)}"` : 'auto="1"'}/></${name}>`; };
      const border = `<border>${side('left', style.bl)}${side('right', style.br)}${side('top', style.bt)}${side('bottom', style.bb)}<diagonal/></border>`;
      borderId = this.borders.indexOf(border);
      if (borderId < 0) borderId = this.borders.push(border) - 1;
    }
    const xf = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${borderId ? ' applyBorder="1"' : ''}${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`;
    const id = this.xfs.push(xf) - 1;
    this.index.set(key, id);
    return id;
  }

  xml(): string {
    const numFmts = this.numFmts.length
      ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escapeXml(code)}"/>`).join('')}</numFmts>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="${this.borders.length}">${this.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${this.dxfs.length ? `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` : ''}</styleSheet>`;
  }
}

// The style a cell is written with: its own, plus the format its value
// suggested ($1,200 is currency) when it has none.
const withHint = (style: CellStyle | undefined, hint: Hint | undefined): CellStyle | undefined => {
  if (!hint) return style;
  if (style?.fmt) return style.fmt === 'currency' && hint.cur && !style.cur ? { ...style, cur: hint.cur } : style;
  return { ...style, fmt: hint.fmt, ...(hint.cur ? { cur: hint.cur } : {}), ...(hint.date && !style?.date ? { date: hint.date } : {}), ...(hint.dp !== undefined && style?.dp === undefined ? { dp: hint.dp } : {}) };
};

function cellXml(cell: XlsxCell, styleId: number): string {
  const s = styleId ? ` s="${styleId}"` : '';
  const f = cell.formula !== undefined ? `<f>${escapeXml(cell.formula)}</f>` : '';
  const v = cell.value;
  if (v === null) return f ? `<c r="${cell.ref}"${s}>${f}</c>` : `<c r="${cell.ref}"${s}/>`;
  if (v instanceof CellError) return `<c r="${cell.ref}"${s} t="e">${f}<v>${escapeXml(v.code === '#CIRC!' || v.code === '#ERROR!' ? '#VALUE!' : v.code)}</v></c>`;
  if (typeof v === 'boolean') return `<c r="${cell.ref}"${s} t="b">${f}<v>${v ? 1 : 0}</v></c>`;
  if (typeof v === 'number') return `<c r="${cell.ref}"${s}>${f}<v>${exactText(v)}</v></c>`;
  if (f) return `<c r="${cell.ref}"${s} t="str">${f}<v>${escapeXml(v)}</v></c>`;
  return `<c r="${cell.ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`;
}

// --- Filters ---
const EXCEL_OPS: Partial<Record<FilterOp, string>> = { gt: 'greaterThan', gte: 'greaterThanOrEqual', lt: 'lessThan', lte: 'lessThanOrEqual', isnt: 'notEqual' };
const wild = (text: string) => text.replace(/[~*?]/g, '~$&');
// Excel has a list or a condition for a column, so both together go as the list
// of what's left.
function filterXml(tab: Tab, index: number, engine: Engine): string {
  const rect = tab.filter && parseRange(tab.filter.cells);
  if (!rect) return '';
  const columns = Object.entries(tab.filter!.cols ?? {}).map(([name, column]) => {
    const col = colIndex(name);
    const { op, a = '', b = '' } = column;
    const custom = (list: Array<[string, string]>, and = false) => `<customFilters${and ? ' and="1"' : ''}>${list.map(([operator, val]) => `<customFilter${operator === 'equal' ? '' : ` operator="${operator}"`} val="${escapeXml(val)}"/>`).join('')}</customFilters>`;
    const number = (text: string) => { const { value } = parseLiteral(text); return typeof value === 'number' ? exactText(value) : text; };
    let inside: string | undefined;
    if (!column.hide && !column.show) {
      if (op === 'empty') inside = '<filters blank="1"/>';
      if (op === 'filled') inside = custom([['notEqual', ' ']]);
      if (op === 'has') inside = custom([['equal', `*${wild(a)}*`]]);
      if (op === 'hasnt') inside = custom([['notEqual', `*${wild(a)}*`]]);
      if (op === 'starts') inside = custom([['equal', `${wild(a)}*`]]);
      if (op === 'ends') inside = custom([['equal', `*${wild(a)}`]]);
      if (op === 'is') inside = custom([['equal', number(a)]]);
      if (op === 'between') { const [low, high] = [number(a), number(b)].sort((x, y) => Number(x) - Number(y)); inside = custom([['greaterThanOrEqual', low], ['lessThanOrEqual', high]], true); }
      if (op && EXCEL_OPS[op]) inside = custom([[EXCEL_OPS[op]!, number(a)]]);
    }
    if (!inside) {
      const fits = testOf(column);
      const texts = new Set<string>();
      for (let row = rect.r1 + 1; row <= rect.r2; row += 1) { const result = engine.result(index, row, col), cell = tab.cells[addr(row, col)]; if (fits(result, cell)) texts.add(shownText(result, cell)); }
      inside = `<filters${texts.delete('') ? ' blank="1"' : ''}>${[...texts].map((text) => `<filter val="${escapeXml(text)}"/>`).join('')}</filters>`;
    }
    return `<filterColumn colId="${col - rect.c1}">${inside}</filterColumn>`;
  }).join('');
  return `<autoFilter ref="${tab.filter!.cells}">${columns}</autoFilter>`;
}
// What a file says about a column. Its lists have texts as Excel shows them,
// which can differ from here (dates do), and some kinds aren't here at all:
// then it's told by the rows the file hides.
function columnFrom(node: XmlNode, texts: Array<{ text: string; hidden: boolean }>): ColumnFilter | undefined {
  const list = child(node, 'filters');
  if (list) {
    const show = children(list, 'filter').map((one) => one.attrs.val ?? '');
    if (['1', 'true'].includes(list.attrs.blank ?? '')) show.push('');
    const known = new Set(texts.map(({ text }) => text));
    if (show.length && show.every((text) => known.has(text))) return { show };
  }
  const custom = child(node, 'customFilters');
  const rules = children(custom, 'customFilter').map(({ attrs }) => ({ operator: attrs.operator ?? 'equal', val: attrs.val ?? '' }));
  const plain = (text: string) => text.replace(/~([~*?])/g, '$1');
  const [one, two] = rules;
  if (rules.length === 1) {
    const op = (Object.keys(EXCEL_OPS) as FilterOp[]).find((key) => EXCEL_OPS[key] === one.operator);
    if (one.operator === 'notEqual' && !one.val.trim()) return { op: 'filled' };
    const around = /^(\*?)((?:[^*?~]|~.)*)(\*?)$/.exec(one.val);
    if (around && (one.operator === 'equal' || one.operator === 'notEqual')) {
      const [, start, text, end] = around;
      const a = plain(text);
      if (one.operator === 'notEqual') { if (start && end) return { op: 'hasnt', a }; if (!start && !end) return { op: 'isnt', a }; } else return { op: start && end ? 'has' : start ? 'ends' : end ? 'starts' : 'is', a };
    } else if (op && !around?.[1] && !around?.[3]) return { op, a: one.val };
  }
  if (rules.length === 2 && ['1', 'true'].includes(custom?.attrs.and ?? '') && one.operator === 'greaterThanOrEqual' && two.operator === 'lessThanOrEqual') return { op: 'between', a: one.val, b: two.val };
  const seen = new Set(texts.filter(({ hidden }) => !hidden).map(({ text }) => text));
  const hide = [...new Set(texts.filter(({ text, hidden }) => hidden && !seen.has(text)).map(({ text }) => text))];
  return hide.length ? { hide } : undefined;
}

// The lines around merged cells are on each of them in Excel, and here on the
// one that holds them all.
function withMergedBorders(tab: Tab): Tab {
  const bordered = mergeRects(tab).filter((m) => hasBorder(tab.cells[addr(m.r1, m.c1)]?.s));
  if (!bordered.length) return tab;
  const cells = { ...tab.cells };
  for (const m of bordered) {
    const { bt, br, bb, bl, ...style } = cells[addr(m.r1, m.c1)].s!;
    for (let r = m.r1; r <= m.r2; r += 1) for (let c = m.c1; c <= m.c2; c += 1) {
      const lines = { ...(bt && r === m.r1 ? { bt } : {}), ...(br && c === m.c2 ? { br } : {}), ...(bb && r === m.r2 ? { bb } : {}), ...(bl && c === m.c1 ? { bl } : {}) };
      const first = r === m.r1 && c === m.c1;
      if (first || Object.keys(lines).length) cells[addr(r, c)] = { v: first ? cells[addr(r, c)].v : '', s: { ...style, ...lines } };
    }
  }
  return { ...tab, cells };
}

function sheetXml(tab: Tab, tabIndex: number, engine: Engine, styles: StyleTable, drawn: boolean): string {
  const rows = new Map<number, string[]>();
  tab = withMergedBorders(tab);
  const keys = Object.keys(tab.cells)
    .map((key) => ({ key, at: parseAddr(key)! }))
    .filter((entry) => entry.at)
    .sort((a, b) => a.at.row - b.at.row || a.at.col - b.at.col);
  for (const { key, at } of keys) {
    const cell = tab.cells[key];
    const formula = isFormula(cell.v) && cell.s?.fmt !== 'text';
    const result = engine.result(tabIndex, at.row, at.col);
    let style = withHint(cell.s, result.hint);
    // Excel shows new lines only in cells that wrap.
    if (typeof result.value === 'string' && result.value.includes('\n')) style = { ...style, wrap: true };
    if (style?.fmt === 'time') style = { ...style, dp: typeof result.value === 'number' && Math.round(result.value * 86_400) % 60 ? 1 : undefined };
    const written = formula ? formulaToExcel(cell.v) : undefined;
    // One that can't be read goes as what was typed.
    const xml = cellXml({ ref: key, value: formula && written === undefined ? cell.v : result.value, formula: written }, styles.id(styleIn(tab, style)));
    if (!rows.has(at.row)) rows.set(at.row, []);
    rows.get(at.row)!.push(xml);
  }
  const cols = Object.entries(tab.cols || {})
    .map(([name, width]) => ({ index: colIndex(name), width }))
    .sort((a, b) => a.index - b.index)
    .map(({ index, width }) => `<col min="${index + 1}" max="${index + 1}" width="${(width / PX_PER_CHAR).toFixed(2)}" customWidth="1"/>`)
    .join('');
  const hidden = engine.hidden(tabIndex);
  // A row that's hidden is there even with nothing in it.
  for (const row of hidden) if (!rows.has(row)) rows.set(row, []);
  const mergeList = cleanMerges(tab.merges) || [];
  const merges = mergeList.length ? `<mergeCells count="${mergeList.length}">${mergeList.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '';
  const fr = tab.frozenRows || 0;
  const fc = tab.frozenCols || 0;
  const pane = fr || fc
    ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${addr(fr, fc)}" activePane="${fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"${tabIndex === 0 ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${[...rows.entries()].sort(([a], [b]) => a - b).map(([row, cells]) => `<row r="${row + 1}"${hidden.has(row) ? ' hidden="1"' : ''}>${cells.join('')}</row>`).join('')}</sheetData>${filterXml(tab, tabIndex, engine)}${merges}${rulesXml({ workbook: engine.book, tab, look: (look) => styles.dxf(look), formula: formulaToExcel })}${drawn ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
}

export function workbookToXlsx(workbook: Workbook, title = 'Spreadsheet'): Uint8Array {
  const engine = new Engine(workbook);
  const styles = new StyleTable(workbook.tabs[0]);
  const files: Record<string, Uint8Array> = {};
  const parts: string[] = [];
  const codeOf = (index: number, { row, col }: { row: number; col: number }) => {
    const style = withHint(workbook.tabs[index].cells[addr(row, col)]?.s, engine.result(index, row, col).hint);
    return numFmtCode(style?.fmt || 'auto', style?.dp, style?.cur, style?.date) ?? 'General';
  };
  let drawings = 0;
  workbook.tabs.forEach((tab, i) => {
    const charts = Object.entries(chartFiles(workbook, i, engine, drawings + 1, parts.filter((path) => /\/charts\//.test(path)).length + 1, codeOf));
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(tab, i, engine, styles, charts.length > 0));
    if (!charts.length) return;
    drawings += 1;
    for (const [path, xml] of charts) { files[path] = strToU8(xml); if (!path.endsWith('.rels')) parts.push(`/${path}`); }
    files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawings}.xml"/></Relationships>`);
  });
  const sheetList = workbook.tabs.map((tab, i) => `<sheet name="${escapeXml(tab.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const rels = workbook.tabs.map((_tab, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  const n = workbook.tabs.length;
  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${workbook.tabs.map((_t, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${parts.map((path) => `<Override PartName="${path}" ContentType="application/vnd.openxmlformats-officedocument.${path.includes('/charts/') ? 'drawingml.chart' : 'drawing'}+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  files['docProps/core.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`);
  files['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheetList}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
  files['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  files['xl/styles.xml'] = strToU8(styles.xml());
  return zipSync(files, { level: 6 });
}

// --- Reading ---
// A color of the file's theme, made lighter or darker by `tint`.
function themeColor(theme: string[], node: XmlNode): string | undefined {
  // Text and background come the other way around in the theme's own list.
  const at = Number(node.attrs.theme);
  const hex = theme[at < 4 ? at ^ 1 : at];
  if (!hex) return undefined;
  const tint = Math.max(-1, Math.min(1, Number(node.attrs.tint) || 0));
  const parts = [0, 2, 4].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16); return Math.round(tint < 0 ? c * (1 + tint) : c + (255 - c) * tint); });
  return `#${parts.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
function readTheme(xml: string | undefined): string[] {
  if (!xml) return [];
  const scheme = find(parseXml(xml), 'theme', 'themeElements', 'clrScheme');
  return (scheme?.children ?? []).map(({ children: [color] }) => { const hex = color?.attrs.lastClr ?? color?.attrs.val ?? ''; return /^[0-9a-fA-F]{6}$/.test(hex) ? hex : ''; });
}
const colorFrom = (node: XmlNode | undefined, theme: string[]) => {
  if (node?.attrs.theme !== undefined) return themeColor(theme, node);
  const rgb = node?.attrs.rgb;
  return rgb && /^[0-9a-fA-F]{8}$/.test(rgb) ? `#${rgb.slice(2).toLowerCase()}` : rgb && /^[0-9a-fA-F]{6}$/.test(rgb) ? `#${rgb.toLowerCase()}` : undefined;
};
const on = (node: XmlNode | undefined) => Boolean(node) && node!.attrs.val !== '0' && node!.attrs.val !== 'false' && node!.attrs.val !== 'none';

type FileFont = { style: CellStyle; name?: string; size?: number };
// The cell styles of a file, and its default font and size where they differ
// from ours. Cells only say how they differ from that default.
type FileStyles = { looks: CellStyle[]; cells: Array<CellStyle | undefined>; font?: string; size?: number };

function readStyles(xml: string | undefined, theme: string[]): FileStyles {
  if (!xml) return { cells: [], looks: [] };
  const root = child(parseXml(xml), 'styleSheet');
  const codes: Record<number, string> = { ...BUILTIN_FORMATS };
  for (const fmt of children(child(root, 'numFmts'), 'numFmt')) codes[Number(fmt.attrs.numFmtId)] = fmt.attrs.formatCode || '';
  const fonts = children(child(root, 'fonts'), 'font').map((font): FileFont => {
    const style: CellStyle = {};
    if (on(child(font, 'b'))) style.b = true;
    if (on(child(font, 'i'))) style.i = true;
    if (on(child(font, 'strike'))) style.s = true;
    if (on(child(font, 'u'))) style.u = true;
    const color = colorFrom(child(font, 'color'), theme);
    if (color && color !== '#000000') style.color = color;
    return { style, name: cleanFont(child(font, 'name')?.attrs.val), size: cleanFontSize(Number(child(font, 'sz')?.attrs.val)) };
  });
  const xfs = children(child(root, 'cellXfs'), 'xf');
  const base = fonts[Number(xfs[0]?.attrs.fontId) || 0];
  const baseName = base?.name ?? DEFAULT_FONT;
  const baseSize = base?.size ?? DEFAULT_FONT_SIZE;
  const fills = children(child(root, 'fills'), 'fill').map((fill) => {
    const pattern = child(fill, 'patternFill');
    return pattern?.attrs.patternType === 'solid' ? colorFrom(child(pattern, 'fgColor'), theme) : undefined;
  });
  const kinds: Record<string, BorderKind> = { hair: 'dotted', mediumDashed: 'dashed', dashDot: 'dashed', mediumDashDot: 'dashed', dashDotDot: 'dashed', mediumDashDotDot: 'dashed', slantDashDot: 'dashed' };
  const borders = children(child(root, 'borders'), 'border').map((border) => Object.fromEntries(([['left', 'bl'], ['right', 'br'], ['top', 'bt'], ['bottom', 'bb'], ['start', 'bl'], ['end', 'br']] as Array<[string, Side]>).flatMap(([name, side]) => {
    const line = child(border, name);
    const kind = line?.attrs.style;
    if (!kind || kind === 'none') return [];
    const color = colorFrom(child(line, 'color'), theme);
    return [[side, `${kinds[kind] ?? BORDER_KINDS.find((known) => known === kind) ?? 'thin'}${color && color !== '#000000' ? ` ${color}` : ''}`]];
  })) as Pick<CellStyle, Side>);
  const cells = xfs.map((xf) => {
    const font = fonts[Number(xf.attrs.fontId)];
    const style: CellStyle = { ...(font?.style || {}) };
    if (font?.name && font.name !== baseName) style.font = font.name;
    if (font?.size !== undefined && font.size !== baseSize) style.size = font.size;
    const fill = fills[Number(xf.attrs.fillId)];
    if (fill && fill !== '#ffffff') style.fill = fill;
    const code = codes[Number(xf.attrs.numFmtId)];
    if (code) {
      const { fmt, dp, cur, date } = formatFromCode(code);
      if (date) style.date = date;
      if (fmt) style.fmt = fmt;
      if (cur) style.cur = cur;
      if (dp !== undefined && fmt !== 'date' && fmt !== 'datetime' && fmt !== 'time') style.dp = dp;
    }
    const alignment = child(xf, 'alignment')?.attrs;
    if (alignment?.vertical === 'top') style.va = 'top';
    if (alignment?.vertical === 'center') style.va = 'middle';
    if (['1', 'true'].includes(alignment?.wrapText ?? '')) style.wrap = true;
    Object.assign(style, borders[Number(xf.attrs.borderId)]);
    const horizontal = alignment?.horizontal;
    if (horizontal === 'left' || horizontal === 'center' || horizontal === 'right') style.align = horizontal;
    return Object.keys(style).length ? style : undefined;
  });
  // Their fills are the other way around: the color is the background's.
  const looks = children(child(root, 'dxfs'), 'dxf').map((dxf): CellStyle => {
    const font = child(dxf, 'font'), pattern = find(dxf, 'fill', 'patternFill');
    const color = colorFrom(child(font, 'color'), theme), fill = colorFrom(child(pattern, 'bgColor') ?? child(pattern, 'fgColor'), theme);
    return { ...(on(child(font, 'b')) ? { b: true } : {}), ...(on(child(font, 'i')) ? { i: true } : {}), ...(on(child(font, 'u')) ? { u: true } : {}), ...(on(child(font, 'strike')) ? { s: true } : {}), ...(color ? { color } : {}), ...(fill ? { fill } : {}) };
  });
  return {
    cells, looks,
    ...(baseName !== DEFAULT_FONT ? { font: baseName } : {}),
    ...(baseSize !== DEFAULT_FONT_SIZE ? { size: baseSize } : {}),
  };
}

const stringItem = (si: XmlNode) => {
  const t = child(si, 't');
  if (t) return t.text;
  return children(si, 'r').map((r) => child(r, 't')?.text || '').join('');
};

// With its seconds, if it has any.
function dateText(n: number): string {
  const text = formatDatePattern(n, 'yyyy-mm-dd hh:mm:ss');
  return Number.isInteger(n) ? text.slice(0, -9) : text.replace(/:00$/, '');
}

export type ImportResult = { tabs: Tab[]; truncated: boolean };

export function xlsxToTabs(bytes: Uint8Array): ImportResult {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { throw new Error('That file is not a valid Excel workbook (.xlsx).'); }
  const text = (path: string) => (files[path] ? strFromU8(files[path]) : undefined);
  const workbookXml = text('xl/workbook.xml');
  if (!workbookXml) throw new Error('That file is not a valid Excel workbook (.xlsx).');
  const rels = new Map<string, string>();
  for (const rel of children(child(parseXml(text('xl/_rels/workbook.xml.rels') || ''), 'Relationships'), 'Relationship')) {
    const target = rel.attrs.Target || '';
    rels.set(rel.attrs.Id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }
  const shared = children(child(parseXml(text('xl/sharedStrings.xml') || ''), 'sst'), 'si').map(stringItem);
  const theme = readTheme(text('xl/theme/theme1.xml'));
  const styles = readStyles(text('xl/styles.xml'), theme);
  const sheets: Array<{ tab: Tab; ws: XmlNode | undefined; called: string }> = [];
  const parsed = child(parseXml(workbookXml), 'workbook');
  // Older files from a Mac count days from 1904 instead.
  const from1904 = ['1', 'true'].includes(child(parsed, 'workbookPr')?.attrs.date1904 ?? '') ? 1462 : 0;
  const tabs: Tab[] = [];
  const filters: Array<{ tab: Tab; node: XmlNode; hidden: Set<number> }> = [];
  let truncated = false;
  // What each is called in the file, by its name here.
  const names = new Map<string, string>();
  for (const sheet of children(child(parsed, 'sheets'), 'sheet')) {
    const path = rels.get(sheet.attrs['r:id'] || '');
    const xml = path ? text(path.replace(/\/\.\//g, '/')) : undefined;
    if (!xml) continue;
    const called = sheet.attrs.name || `Sheet${tabs.length + 1}`;
    const name = uniqueTabName({ tabs }, cleanTabName(called));
    names.set(called.toLowerCase(), name);
    const tab: Tab = { id: newTabId(), name, cells: {} };
    if (styles.font) tab.font = styles.font;
    if (styles.size) tab.size = styles.size;
    const ws = child(parseXml(xml), 'worksheet');
    const sharedFormulas = new Map<string, { formula: string; row: number; col: number }>();
    // Some programs leave out where cells are: each is after the one before.
    let rowAt = -1;
    const hidden = new Set<number>();
    for (const row of children(child(ws, 'sheetData'), 'row')) {
      rowAt = row.attrs.r ? Number(row.attrs.r) - 1 : rowAt + 1;
      if (['1', 'true'].includes(row.attrs.hidden ?? '')) hidden.add(rowAt);
      let colAt = -1;
      for (const c of children(row, 'c')) {
        const ref = c.attrs.r || addr(rowAt, colAt + 1);
        colAt = colIndex(ref.replace(/\d+$/, ''));
        const at = parseAddr(ref);
        if (!at) { truncated = true; continue; }
        if (at.row >= MAX_ROWS || at.col >= MAX_COLS) { truncated = true; continue; }
        // A cell without a style of its own has the file's first one.
        const style = styles.cells[Number(c.attrs.s || 0)];
        const f = child(c, 'f');
        const v = child(c, 'v')?.text ?? '';
        const type = c.attrs.t || 'n';
        let raw = '';
        if (f && (f.text || f.attrs.t === 'shared')) {
          if (f.attrs.t === 'shared' && f.attrs.si !== undefined) {
            if (f.text) {
              raw = formulaFromExcel(f.text);
              sharedFormulas.set(f.attrs.si, { formula: raw, row: at.row, col: at.col });
            } else {
              const master = sharedFormulas.get(f.attrs.si);
              if (master) raw = shiftFormula(master.formula, at.row - master.row, at.col - master.col);
            }
          } else raw = formulaFromExcel(f.text);
        }
        if (!raw) {
          if (type === 's') raw = asText(shared[Number(v)] ?? '');
          else if (type === 'inlineStr') raw = asText(stringItem(child(c, 'is') || { name: '', attrs: {}, children: [], text: '' }));
          else if (type === 'str') raw = asText(v);
          else if (type === 'b') raw = v === '1' ? 'TRUE' : 'FALSE';
          else if (type === 'e') raw = v;
          else if (v !== '') {
            const n = Number(v);
            if (!Number.isFinite(n)) raw = v;
            else if (style?.fmt === 'date' || style?.fmt === 'datetime') {
              raw = dateText(n + from1904);
            } else raw = style?.fmt === 'time' && Math.abs((readTime(timeText(n)) ?? NaN) - n) < 1e-9 ? timeText(n) : exactText(n);
          }
        }
        // An empty cell isn't worth keeping for its font alone.
        const visible = style && Object.keys(style).some((key) => key !== 'font' && key !== 'size');
        if (raw || visible) tab.cells[addr(at.row, at.col)] = style ? { v: raw, s: style } : { v: raw };
      }
    }
    const cols: Record<string, number> = {};
    for (const col of children(child(ws, 'cols'), 'col')) {
      const width = Number(col.attrs.width);
      if (!col.attrs.customWidth && !col.attrs.width) continue;
      if (!Number.isFinite(width) || col.attrs.hidden === '1') continue;
      const px = Math.round(Math.min(1000, Math.max(24, width * PX_PER_CHAR)));
      const min = Number(col.attrs.min);
      const max = Math.min(Number(col.attrs.max), MAX_COLS, min + 50);
      for (let i = min; i <= max; i += 1) if (px !== DEFAULT_COL_WIDTH) cols[colName(i - 1)] = px;
    }
    if (Object.keys(cols).length) tab.cols = cols;
    const pane = find(ws, 'sheetViews', 'sheetView', 'pane');
    if (pane?.attrs.state === 'frozen' || pane?.attrs.state === 'frozenSplit') {
      const ys = Math.floor(Number(pane.attrs.ySplit) || 0);
      const xs = Math.floor(Number(pane.attrs.xSplit) || 0);
      if (ys > 0 && ys <= 20) tab.frozenRows = ys;
      if (xs > 0 && xs <= 10) tab.frozenCols = xs;
    }
    // Merged ranges past the rows and columns that were kept are dropped.
    const merges = cleanMerges(children(child(ws, 'mergeCells'), 'mergeCell').map((m) => m.attrs.ref || ''));
    if (merges) {
      tab.merges = merges;
      for (const m of mergeRects(tab)) {
        const [first, right, under] = [tab.cells[addr(m.r1, m.c1)], tab.cells[addr(m.r1, m.c2)]?.s?.br, tab.cells[addr(m.r2, m.c1)]?.s?.bb];
        const { br: _r, bb: _b, ...style } = first?.s ?? {};
        if (first || right || under) tab.cells[addr(m.r1, m.c1)] = { v: first?.v ?? '', s: { ...style, ...(right ? { br: right } : {}), ...(under ? { bb: under } : {}) } };
      }
      clearHiddenCells(tab);
    }
    tabs.push(tab);
    sheets.push({ tab, ws, called });
    const node = child(ws, 'autoFilter');
    if (node) filters.push({ tab, node, hidden });
  }
  const named = (name: string) => sheets.find(({ called }) => called.toLowerCase() === name.toLowerCase())?.tab.id;
  for (const { tab, ws } of sheets) { const rules = readRules(ws, tab, named, styles.looks, formulaFromExcel, (node) => colorFrom(node, theme)); if (rules) tab.rules = rules; }
  // Formulas know the tabs by what they're called in the file.
  for (const tab of tabs) renameSheets(tab, names);
  const engine = new Engine({ tabs });
  for (const { tab, node, hidden } of filters) {
    const rect = parseRange(node.attrs.ref ?? '');
    if (!rect || rect.r1 === rect.r2 || filterBlocker(tab, rect)) continue;
    const cols: Record<string, ColumnFilter> = {};
    for (const column of children(node, 'filterColumn')) {
      const col = rect.c1 + Number(column.attrs.colId);
      const texts = [];
      for (let row = rect.r1 + 1; row <= rect.r2; row += 1) texts.push({ text: shownText(engine.result(tabs.indexOf(tab), row, col), tab.cells[addr(row, col)]), hidden: hidden.has(row) });
      const asked = columnFrom(column, texts);
      if (asked && col <= rect.c2) cols[colName(col)] = asked;
    }
    tab.filter = cleanFilter({ cells: node.attrs.ref, cols });
  }
  if (!tabs.length) throw new Error('That workbook has no sheets AT Drive could read.');
  return { tabs, truncated };
}
