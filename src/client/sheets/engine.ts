import {
  addr, cleanCurrency, colIndex, colName, MAX_COLS, MAX_ROWS, parseAddr, usedExtent, type DateLook, type NumberFormat, type Tab, type Workbook,
} from './model.ts';
import { rowsHidden } from './filters.ts';
import { moreFunctions } from './moreFunctions.ts';
import { clean, DAY_MS, dateToSerial, EPOCH, formatDatePattern, formatPattern, formatTextPattern, sameNumber, serialToDate, settled } from './textFormat.ts';

// The formula engine: a tokenizer that keeps source positions (so references
// can be rewritten when rows move or formulas are copied), a precedence
// parser, and an evaluator with the common spreadsheet functions. Cells are
// computed on demand and cached until the workbook changes.

// --- Values ---
export class CellError {
  readonly code: string;
  readonly detail: string;
  constructor(code: string, detail = '') { this.code = code; this.detail = detail; }
  toString() { return this.code; }
}
export type Scalar = number | string | boolean | null | CellError;
export class Matrix {
  readonly rows: Scalar[][];
  constructor(rows: Scalar[][]) { this.rows = rows; }
  get height() { return this.rows.length; }
  get width() { return this.rows[0]?.length ?? 0; }
  private readonly columns = new Map<number, Scalar[]>();
  // The same list each time, so what's been found in it can be kept (listAt).
  column(at: number): Scalar[] {
    let list = this.columns.get(at);
    if (!list) this.columns.set(at, list = this.rows.map((row) => row[at]));
    return list;
  }
}
type Value = Scalar | Matrix;

const ERR = {
  div0: () => new CellError('#DIV/0!', 'Division by zero'),
  value: (detail = 'A value has the wrong type') => new CellError('#VALUE!', detail),
  ref: (detail = 'The reference is not valid') => new CellError('#REF!', detail),
  name: (detail = 'Unknown function or name') => new CellError('#NAME?', detail),
  na: (detail = 'No value is available') => new CellError('#N/A', detail),
  num: (detail = 'The number is not valid') => new CellError('#NUM!', detail),
  circ: () => new CellError('#CIRC!', 'This formula refers to itself (a circular reference)'),
  error: (detail = 'The formula could not be read') => new CellError('#ERROR!', detail),
};
const ERROR_CODES = ['#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#N/A', '#NUM!', '#NULL!', '#CIRC!', '#ERROR!'];

export { dateToSerial, formatDatePattern, serialToDate };
const nowSerial = () => {
  const now = new Date();
  return (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()) - EPOCH) / DAY_MS;
};

// --- Literals: what a typed value means ---
export type Hint = { fmt: NumberFormat; dp?: number; cur?: string; date?: DateLook };
export type Literal = { value: Scalar; hint?: Hint };

const NUMBER_RE = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][-+]?\d+)?$/;
const decimals = (text: string) => { const dot = text.split(/[eE]/)[0].split('.')[1]; return dot ? dot.length : 0; };

export function parseNumberText(raw: string): Literal | undefined {
  let text = raw.trim();
  if (!text) return undefined;
  let negative = false;
  if (/^\(.*\)$/.test(text)) { negative = true; text = text.slice(1, -1).trim(); }
  let fmt: NumberFormat | undefined;
  if (text.endsWith('%')) { fmt = 'percent'; text = text.slice(0, -1).trim(); }
  const currency = /^([-+]?)\s*(\p{Sc})\s*/u.exec(text);
  if (currency) { fmt = fmt || 'currency'; text = currency[1] + text.slice(currency[0].length); }
  if (!text || !/\d/.test(text) || !NUMBER_RE.test(text)) return undefined;
  if (text.includes(',')) fmt = fmt || 'number';
  let value = Number(text.replace(/,/g, ''));
  if (!Number.isFinite(value)) return undefined;
  if (negative) value = -value;
  if (fmt === 'percent') value /= 100;
  const cur = fmt === 'currency' ? cleanCurrency(currency?.[2]) : undefined;
  return { value, hint: fmt ? { fmt, dp: decimals(text), ...(cur ? { cur } : {}) } : undefined };
}

// A time of day, or how long something took: 14:30, 9:05:30, 2:30 PM, 9am, 42:15.
// As part of a day, like the time after a date.
export function readTime(raw: string): number | undefined {
  const m = /^(-?)(\d{1,4})(?::([0-5]\d)(?::([0-5]\d))?)?\s*(?:([ap])\.?m\.?)?$/i.exec(raw.trim());
  if (!m || (!m[3] && !m[5])) return undefined;
  let hours = Number(m[2]);
  if (m[5]) {
    if (hours < 1 || hours > 12 || m[1]) return undefined;
    hours = hours % 12 + (m[5].toLowerCase() === 'p' ? 12 : 0);
  }
  return (m[1] ? -1 : 1) * (hours * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)) / 86_400;
}
// Past a day it goes on counting hours, so a week's work adds up to 42:30.
export function timeText(n: number): string {
  const seconds = Math.round(Math.abs(n) * 86_400);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${n < 0 && seconds ? '-' : ''}${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}${seconds % 60 ? `:${pad(seconds % 60)}` : ''}`;
}

const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
export function parseDateText(raw: string): Literal | undefined {
  const text = raw.trim();
  let m = ISO_DATE.exec(text);
  let year: number, month: number, day: number;
  let time = 0;
  let withTime = false;
  if (m) {
    [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[4] !== undefined) {
      withTime = true;
      time = (Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6] || 0)) / 86400;
    }
  } else if ((m = US_DATE.exec(text))) {
    [month, day, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    const clock = readTime(text);
    return clock === undefined ? undefined : { value: clock, hint: { fmt: 'time' } };
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return undefined;
  return { value: dateToSerial(year, month, day) + time, hint: { fmt: withTime ? 'datetime' : 'date' } };
}

// What a cell's typed text is, unless it's a formula.
export function parseLiteral(raw: string, fmt?: NumberFormat): Literal {
  if (raw === '') return { value: null };
  if (raw.startsWith("'")) return { value: raw.slice(1) };
  if (fmt === 'text') return { value: raw };
  const upper = raw.trim().toUpperCase();
  if (upper === 'TRUE' || upper === 'FALSE') return { value: upper === 'TRUE' };
  if (ERROR_CODES.includes(upper)) return { value: new CellError(upper) };
  return parseNumberText(raw) || parseDateText(raw) || { value: raw };
}

// Text that would otherwise be read as a number, date or formula keeps a leading '.
export const asText = (text: string) => (text !== '' && (text.startsWith('=') || text.startsWith("'") || typeof parseLiteral(text).value !== 'string') ? `'${text}` : text);

export const isFormula = (raw: string) => raw.length > 1 && raw.startsWith('=');

// --- Tokens ---
type CellRef = { row: number; col: number; absRow: boolean; absCol: boolean };
export type RefToken = {
  type: 'ref';
  sheet?: string;
  kind: 'cell' | 'range' | 'cols' | 'rows';
  a: CellRef;
  b: CellRef; // same as a for a single cell
  start: number;
  end: number;
};
type Token =
  | { type: 'num'; value: number; start: number; end: number }
  | { type: 'str'; value: string; start: number; end: number }
  | { type: 'bool'; value: boolean; start: number; end: number }
  | { type: 'err'; value: string; start: number; end: number }
  | { type: 'func'; name: string; start: number; end: number }
  | { type: 'name'; name: string; start: number; end: number }
  | { type: 'op'; value: string; start: number; end: number }
  | RefToken;

const CELL_AT = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(.])/;
const COLS_AT = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_(])/;
const ROWS_AT = /^(\$?)(\d{1,7}):(\$?)(\d{1,7})(?![A-Za-z0-9_(.])/;
const SHEET_AT = /^(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_.]*))!/u;

function readRef(src: string, pos: number, sheet: string | undefined, start: number): RefToken | undefined {
  const rest = src.slice(pos);
  const cell = (m: RegExpExecArray, i: number): CellRef => ({
    absCol: m[i] === '$', col: colIndex(m[i + 1]), absRow: m[i + 2] === '$', row: Number(m[i + 3]) - 1,
  });
  let m = CELL_AT.exec(rest);
  if (m) {
    const a = cell(m, 1);
    const after = rest.slice(m[0].length);
    const m2 = after.startsWith(':') ? CELL_AT.exec(after.slice(1)) : null;
    if (m2) {
      const b = cell(m2, 1);
      return { type: 'ref', sheet, kind: 'range', a, b, start, end: pos + m[0].length + 1 + m2[0].length };
    }
    return { type: 'ref', sheet, kind: 'cell', a, b: a, start, end: pos + m[0].length };
  }
  if ((m = COLS_AT.exec(rest))) {
    return {
      type: 'ref', sheet, kind: 'cols', start, end: pos + m[0].length,
      a: { absCol: m[1] === '$', col: colIndex(m[2]), absRow: false, row: 0 },
      b: { absCol: m[3] === '$', col: colIndex(m[4]), absRow: false, row: MAX_ROWS - 1 },
    };
  }
  if ((m = ROWS_AT.exec(rest))) {
    return {
      type: 'ref', sheet, kind: 'rows', start, end: pos + m[0].length,
      a: { absCol: false, col: 0, absRow: m[1] === '$', row: Number(m[2]) - 1 },
      b: { absCol: false, col: MAX_COLS - 1, absRow: m[3] === '$', row: Number(m[4]) - 1 },
    };
  }
  return undefined;
}

// Tokenizes the text after "=". Positions are offsets into `src`.
export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    const rest = src.slice(i);
    if (ch === '"') {
      let j = i + 1;
      let value = '';
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') { value += '"'; j += 2; continue; }
          break;
        }
        value += src[j];
        j += 1;
      }
      if (j >= src.length) throw ERR.error('A text value is missing its closing quote');
      tokens.push({ type: 'str', value, start: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    if (ch === '#') {
      const code = ERROR_CODES.find((c) => rest.toUpperCase().startsWith(c));
      if (!code) throw ERR.error();
      tokens.push({ type: 'err', value: code, start: i, end: i + code.length });
      i += code.length;
      continue;
    }
    const sheet = SHEET_AT.exec(rest);
    if (sheet) {
      const name = sheet[1] !== undefined ? sheet[1].replace(/''/g, "'") : sheet[2];
      const ref = readRef(src, i + sheet[0].length, name, i);
      if (!ref) throw ERR.ref(`“${name}!” must be followed by a cell or range`);
      tokens.push(ref);
      i = ref.end;
      continue;
    }
    // Refs before numbers, so 1:3 is a row range.
    const ref = readRef(src, i, undefined, i);
    if (ref) { tokens.push(ref); i = ref.end; continue; }
    const num = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(rest);
    if (num) {
      tokens.push({ type: 'num', value: Number(num[0]), start: i, end: i + num[0].length });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest);
    if (word) {
      const end = i + word[0].length;
      let j = end;
      while (j < src.length && /\s/.test(src[j])) j += 1;
      if (src[j] === '(') tokens.push({ type: 'func', name: word[0].toUpperCase(), start: i, end });
      else if (/^(TRUE|FALSE)$/i.test(word[0])) tokens.push({ type: 'bool', value: word[0].toUpperCase() === 'TRUE', start: i, end });
      else tokens.push({ type: 'name', name: word[0], start: i, end });
      i = end;
      continue;
    }
    const op = /^(<>|<=|>=|[-+*/^&=<>%(),;:])/.exec(rest);
    if (op) {
      tokens.push({ type: 'op', value: op[0] === ';' ? ',' : op[0], start: i, end: i + op[0].length });
      i += op[0].length;
      continue;
    }
    throw ERR.error(`Unexpected “${ch}”`);
  }
  return tokens;
}

// --- Parser ---
export type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'err'; v: string }
  | { t: 'ref'; ref: RefToken }
  | { t: 'name'; name: string }
  | { t: 'neg'; x: Node }
  | { t: 'pct'; x: Node }
  | { t: 'bin'; op: string; l: Node; r: Node }
  | { t: 'call'; name: string; args: Node[] };

const BINARY: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

export function parseFormula(src: string): Node {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (value: string) => { const t = tokens[pos]; return t?.type === 'op' && t.value === value; };
  const expect = (value: string) => {
    if (!isOp(value)) throw ERR.error(`Expected “${value}”`);
    pos += 1;
  };

  const primary = (): Node => {
    const t = peek();
    if (!t) throw ERR.error('The formula ends too soon');
    pos += 1;
    switch (t.type) {
      case 'num': return { t: 'num', v: t.value };
      case 'str': return { t: 'str', v: t.value };
      case 'bool': return { t: 'bool', v: t.value };
      case 'err': return { t: 'err', v: t.value };
      case 'ref': return { t: 'ref', ref: t };
      case 'name': return { t: 'name', name: t.name };
      case 'func': {
        expect('(');
        const args: Node[] = [];
        if (!isOp(')')) {
          for (;;) {
            // An empty argument, as in IF(A1,,1), counts as blank.
            if (isOp(',') || isOp(')')) args.push({ t: 'str', v: '' });
            else args.push(expression(0));
            if (isOp(',')) { pos += 1; continue; }
            break;
          }
        }
        expect(')');
        return { t: 'call', name: t.name, args };
      }
      case 'op':
        if (t.value === '(') { const inner = expression(0); expect(')'); return inner; }
        if (t.value === '-') return { t: 'neg', x: unary() };
        if (t.value === '+') return unary();
        throw ERR.error(`Unexpected “${t.value}”`);
    }
  };
  // Unary minus binds tighter than ^ only on its operand side, as in other spreadsheets: -2^2 = 4.
  const unary = (): Node => postfix(primary());
  const postfix = (node: Node): Node => {
    while (isOp('%')) { pos += 1; node = { t: 'pct', x: node }; }
    return node;
  };
  const expression = (min: number): Node => {
    let left = unary();
    for (;;) {
      const t = peek();
      if (!t || t.type !== 'op' || !(t.value in BINARY)) break;
      const prec = BINARY[t.value];
      if (prec < min) break;
      pos += 1;
      // ^ is left-associative in spreadsheets too.
      const right = expression(prec + 1);
      left = { t: 'bin', op: t.value, l: left, r: right };
    }
    return left;
  };
  if (!tokens.length) throw ERR.error('The formula is empty');
  const node = expression(0);
  if (pos < tokens.length) throw ERR.error(`Unexpected “${src.slice(tokens[pos].start, tokens[pos].end)}”`);
  return node;
}

// --- Writing references back as text ---
const quoteSheet = (name: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) && !/^(TRUE|FALSE)$/i.test(name)
  ? name : `'${name.replace(/'/g, "''")}'`);
export const sheetPrefix = (name: string) => `${quoteSheet(name)}!`;
const cellText = (c: CellRef) => `${c.absCol ? '$' : ''}${colName(c.col)}${c.absRow ? '$' : ''}${c.row + 1}`;
export function refText(ref: Omit<RefToken, 'start' | 'end' | 'type'>): string {
  const prefix = ref.sheet !== undefined ? sheetPrefix(ref.sheet) : '';
  if (ref.kind === 'cell') return prefix + cellText(ref.a);
  if (ref.kind === 'range') return `${prefix}${cellText(ref.a)}:${cellText(ref.b)}`;
  if (ref.kind === 'cols') return `${prefix}${ref.a.absCol ? '$' : ''}${colName(ref.a.col)}:${ref.b.absCol ? '$' : ''}${colName(ref.b.col)}`;
  return `${prefix}${ref.a.absRow ? '$' : ''}${ref.a.row + 1}:${ref.b.absRow ? '$' : ''}${ref.b.row + 1}`;
}

// Rewrites every reference in a formula. `change` returns the new text for a
// reference, or undefined to keep it. Formulas that can't be read are left alone.
export function rewriteRefs(formula: string, change: (ref: RefToken) => string | undefined): string {
  if (!isFormula(formula)) return formula;
  const src = formula.slice(1);
  let tokens: Token[];
  try { tokens = tokenize(src); } catch { return formula; }
  let out = '';
  let last = 0;
  for (const token of tokens) {
    if (token.type !== 'ref') continue;
    const next = change(token);
    if (next === undefined) continue;
    out += src.slice(last, token.start) + next;
    last = token.end;
  }
  return `=${out}${src.slice(last)}`;
}

// A formula copied from one cell to another: relative parts move with it.
export function shiftFormula(formula: string, dRow: number, dCol: number): string {
  if (!dRow && !dCol) return formula;
  return rewriteRefs(formula, (ref) => {
    const move = (c: CellRef, rows: boolean, cols: boolean): CellRef | undefined => {
      const row = c.absRow || !rows ? c.row : c.row + dRow;
      const col = c.absCol || !cols ? c.col : c.col + dCol;
      if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return undefined;
      return { ...c, row, col };
    };
    const rows = ref.kind !== 'cols';
    const cols = ref.kind !== 'rows';
    const a = move(ref.a, rows, cols);
    const b = move(ref.b, rows, cols);
    if (!a || !b) return '#REF!';
    return refText({ ...ref, a, b });
  });
}

// Rows or columns inserted (count > 0) or deleted (count < 0) at `at` in the
// tab named `tab`: references to that tab follow the cells they point to.
export type Structural = { tab: string; axis: 'row' | 'col'; at: number; count: number };
export function adjustFormula(formula: string, ownTab: string, change: Structural): string {
  const same = (name: string | undefined) => (name ?? ownTab).toLowerCase() === change.tab.toLowerCase();
  const rowAxis = change.axis === 'row';
  return rewriteRefs(formula, (ref) => {
    if (!same(ref.sheet)) return undefined;
    if (rowAxis ? ref.kind === 'cols' : ref.kind === 'rows') return undefined;
    const get = (c: CellRef) => (rowAxis ? c.row : c.col);
    const set = (c: CellRef, value: number): CellRef => (rowAxis ? { ...c, row: value } : { ...c, col: value });
    // It can be written from the last to the first, like A3:A1.
    const turned = get(ref.a) > get(ref.b);
    const [lo, hi] = turned ? [get(ref.b), get(ref.a)] : [get(ref.a), get(ref.b)];
    const { at, count } = change;
    let nlo = lo;
    let nhi = hi;
    if (count > 0) {
      if (lo >= at) nlo = lo + count;
      if (hi >= at) nhi = hi + count;
    } else {
      const n = -count;
      const end = at + n;
      nlo = lo < at ? lo : lo >= end ? lo - n : at;
      nhi = hi < at ? hi : hi >= end ? hi - n : at - 1;
      if (nhi < nlo) return '#REF!';
    }
    const limit = rowAxis ? MAX_ROWS : MAX_COLS;
    if (nlo === lo && nhi === hi) return undefined;
    if (nhi >= limit) nhi = limit - 1;
    if (nlo >= limit) return '#REF!';
    return refText({ ...ref, a: set(ref.a, turned ? nhi : nlo), b: set(ref.b, turned ? nlo : nhi) });
  });
}

// A block of cells cut from the tab named `from` and pasted in the one named
// `to`: references to cells in it follow them. `own` is the tab the formula is
// on, and `next` the one it's on afterwards, if it's one of the cells moved.
export type Moved = { from: string; to: string; rect: { r1: number; c1: number; r2: number; c2: number }; dRow: number; dCol: number };
export function moveInFormula(formula: string, own: string, { from, to, rect, dRow, dCol }: Moved, next = own): string {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return rewriteRefs(formula, (ref) => {
    const [r1, r2] = [Math.min(ref.a.row, ref.b.row), Math.max(ref.a.row, ref.b.row)];
    const [c1, c2] = [Math.min(ref.a.col, ref.b.col), Math.max(ref.a.col, ref.b.col)];
    const inside = same(ref.sheet ?? own, from) && r1 >= rect.r1 && r2 <= rect.r2 && c1 >= rect.c1 && c2 <= rect.c2
      && !(ref.kind === 'cols' && dRow) && !(ref.kind === 'rows' && dCol);
    if (!inside) return ref.sheet === undefined && !same(own, next) ? refText({ ...ref, sheet: own }) : undefined;
    if (r2 + dRow >= MAX_ROWS || c2 + dCol >= MAX_COLS) return '#REF!';
    const move = (c: CellRef): CellRef => ({ ...c, row: c.row + dRow, col: c.col + dCol });
    return refText({ ...ref, sheet: ref.sheet === undefined && same(to, next) ? undefined : to, a: move(ref.a), b: move(ref.b) });
  });
}

export function renameSheetInFormula(formula: string, from: string, to: string): string {
  return rewriteRefs(formula, (ref) => (ref.sheet !== undefined && ref.sheet.toLowerCase() === from.toLowerCase()
    ? refText({ ...ref, sheet: to }) : undefined));
}

// Several at once, by their old names in lower case, so two can trade theirs.
export function renameSheetsInFormula(formula: string, names: Map<string, string>): string {
  return rewriteRefs(formula, (ref) => {
    const to = ref.sheet === undefined ? undefined : names.get(ref.sheet.toLowerCase());
    return to === undefined || to === ref.sheet ? undefined : refText({ ...ref, sheet: to });
  });
}

export function dropSheetInFormula(formula: string, name: string): string {
  return rewriteRefs(formula, (ref) => (ref.sheet !== undefined && ref.sheet.toLowerCase() === name.toLowerCase() ? '#REF!' : undefined));
}

// --- Coercion ---
const isBlank = (v: Scalar) => v === null || v === '';
function toNumber(v: Scalar): number {
  if (v instanceof CellError) throw v;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === '') return 0;
  const lit = parseNumberText(v) || parseDateText(v);
  if (lit && typeof lit.value === 'number') return lit.value;
  throw ERR.value(`“${v}” is not a number`);
}
export function numberText(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return String(n);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs < 1e-9 || abs >= 1e15)) return n.toExponential(5).replace(/\.?0+e/, 'e');
  return String(Number(n.toPrecision(15)));
}
// All of its digits, for keeping it rather than showing it.
export const exactText = (n: number): string => String(clean(n));
function toText(v: Scalar): string {
  if (v instanceof CellError) throw v;
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return numberText(v);
  return v;
}
function toBool(v: Scalar): boolean {
  if (v instanceof CellError) throw v;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null || v === '') return false;
  const upper = v.toUpperCase();
  if (upper === 'TRUE') return true;
  if (upper === 'FALSE') return false;
  throw ERR.value(`“${v}” is not TRUE or FALSE`);
}
// A few cells that each repeat the one before would fill the memory of whoever
// opens the spreadsheet, which can be someone it was shared with.
const MAX_TEXT = 100_000;
function shortEnough(text: string): string {
  if (text.length > MAX_TEXT) throw ERR.value('The text is too long');
  return text;
}
const typeRank = (v: Scalar) => (typeof v === 'number' || v === null ? 0 : typeof v === 'string' ? 1 : 2);
function compare(a: Scalar, b: Scalar): number {
  if (a instanceof CellError) throw a;
  if (b instanceof CellError) throw b;
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'string') return a.toLowerCase().localeCompare((b as string).toLowerCase());
  return sameNumber(Number(a), Number(b)) ? 0 : Number(a) - Number(b);
}

// --- Criteria, for SUMIF and friends ---
function criterion(spec: Scalar): (v: Scalar) => boolean {
  if (typeof spec === 'number' || typeof spec === 'boolean') return (v) => !(v instanceof CellError) && v !== null && compare(v, spec) === 0;
  if (spec instanceof CellError) throw spec;
  const text = spec ?? '';
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(text)!;
  const op = m[1] || '=';
  const operand = m[2];
  const numeric = parseNumberText(operand) || parseDateText(operand);
  const same = operand.toLowerCase().normalize();
  const target: Scalar = numeric ? numeric.value : /^(TRUE|FALSE)$/i.test(operand) ? operand.toUpperCase() === 'TRUE' : operand;
  const wildcard = typeof target === 'string' && /[*?]/.test(target)
    ? new RegExp(`^${target.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\*/g, '\u0001').replace(/~\?/g, '\u0002').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?')}$`, 'is')
    : undefined;
  return (v) => {
    if (v instanceof CellError) return false;
    if (op === '=' || op === '<>') {
      let equal: boolean;
      if (target === '') equal = isBlank(v);
      else if (wildcard) equal = typeof v === 'string' && wildcard.test(v);
      else if (typeof target === 'number') equal = typeof v === 'number' ? sameNumber(v, target) : typeof v === 'string' && (parseNumberText(v)?.value === target);
      else if (typeof target === 'string') equal = typeof v === 'string' && v !== '' && (v === target || v.toLowerCase().normalize() === same);
      else equal = !isBlank(v) && typeRank(v) === typeRank(target) && compare(v, target) === 0;
      return op === '=' ? equal : !equal;
    }
    if (isBlank(v) || typeRank(v) !== typeRank(target)) return false;
    const c = compare(v, target);
    return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0;
  };
}

// --- TEXT() ---
function textFunction(value: Scalar, pattern: string): string {
  if (value instanceof CellError) throw value;
  if (typeof value === 'boolean') return toText(value);
  // Text that's a number or a date is formatted as one. Any other stays as it is.
  if (typeof value === 'string') {
    const read = parseNumberText(value) ?? parseDateText(value);
    if (typeof read?.value !== 'number') return formatTextPattern(value, pattern);
    value = read.value;
  }
  return pattern ? formatPattern(value ?? 0, pattern, numberText) : '';
}

// --- Functions ---
type Ctx = { tab: number; row: number; col: number };
export type Fn = (args: Node[], ev: (node: Node) => Value, ctx: Ctx) => Value;

const scalarOf = (v: Value): Scalar => {
  if (!(v instanceof Matrix)) return v;
  if (v.height === 1 && v.width === 1) return v.rows[0][0];
  throw ERR.value('A range was used where one value was expected');
};
// Every value in the arguments. Values inside ranges are skipped unless
// they're numbers (as SUM does), and so is a cell given on its own: a blank one
// is nothing, not 0. Typed values are coerced.
function numbers(args: Node[], ev: (node: Node) => Value): number[] {
  const out: number[] = [];
  for (const arg of args) {
    const v = ev(arg);
    if (v instanceof Matrix) {
      for (const row of v.rows) for (const cell of row) {
        if (cell instanceof CellError) throw cell;
        if (typeof cell === 'number') out.push(cell);
      }
    } else if (arg.t === 'ref') {
      if (typeof v === 'number') out.push(v);
    } else if (v !== null && !(arg.t === 'str' && arg.v === '' && v === '')) out.push(toNumber(v));
  }
  return out;
}
function allValues(args: Node[], ev: (node: Node) => Value): Scalar[] {
  const out: Scalar[] = [];
  for (const arg of args) {
    const v = ev(arg);
    if (v instanceof Matrix) for (const row of v.rows) out.push(...row);
    else out.push(v);
  }
  return out;
}
const matrixOf = (v: Value): Matrix => (v instanceof Matrix ? v : new Matrix([[v]]));
const num = (node: Node | undefined, ev: (node: Node) => Value, fallback?: number) => {
  if (!node) { if (fallback === undefined) throw ERR.value('A value is missing'); return fallback; }
  return toNumber(scalarOf(ev(node)));
};
// Which row or column of a range: 1.5 is the first, as in other spreadsheets.
const position = (node: Node | undefined, ev: (node: Node) => Value, fallback?: number) => Math.trunc(clean(num(node, ev, fallback)));
const str = (node: Node | undefined, ev: (node: Node) => Value, fallback = '') => (node ? toText(scalarOf(ev(node))) : fallback);
const bool = (node: Node, ev: (node: Node) => Value) => toBool(scalarOf(ev(node)));
// Adding up what should cancel out leaves nothing, not 5.55e-17.
const total = (xs: number[]) => {
  let sum = 0, largest = 0;
  for (const x of xs) { sum += x; largest = Math.max(largest, Math.abs(x)); }
  return settled(sum, largest);
};
// How often `s` goes into `n`: 0.7 / 0.1 is 7, though it works out a little less.
const multiple = (n: number, s: number, round: (x: number) => number) => clean(round(clean(n / s)) * s);
const roundTo = (n: number, digits: number, mode: 'round' | 'up' | 'down') => {
  const factor = 10 ** digits;
  const x = Number((Math.abs(n) * factor).toPrecision(15));
  const r = mode === 'round' ? Math.round(x) : mode === 'up' ? Math.ceil(x) : Math.floor(x);
  return Math.sign(n) * r / factor;
};
const arity = (args: Node[], min: number, max = min) => {
  if (args.length < min || args.length > max) throw ERR.value(`Wrong number of arguments (expected ${min === max ? min : max === Infinity ? `at least ${min}` : `${min} to ${max}`})`);
};
const mean = (xs: number[]) => { if (!xs.length) throw ERR.div0(); return xs.reduce((a, b) => a + b, 0) / xs.length; };
const variance = (xs: number[]) => {
  if (xs.length < 2) throw ERR.div0();
  const m = mean(xs);
  return xs.reduce((sum, x) => sum + (x - m) ** 2, 0) / (xs.length - 1);
};

// Shared by SUMIF(S), COUNTIF(S), AVERAGEIF(S): the cells of `target` whose
// matching cells in each criteria range pass.
function conditional(pairs: Array<[Matrix, Scalar]>, target?: Matrix): Scalar[] {
  const [first] = pairs;
  const tests = pairs.map(([range, spec]) => {
    if (range.height !== first[0].height || range.width !== first[0].width) throw ERR.value('The ranges must be the same size');
    return { range, test: criterion(spec) };
  });
  const out: Scalar[] = [];
  for (let r = 0; r < first[0].height; r += 1) {
    for (let c = 0; c < first[0].width; c += 1) {
      if (tests.every(({ range, test }) => test(range.rows[r][c]))) out.push(target ? (target.rows[r]?.[c] ?? null) : 1);
    }
  }
  return out;
}

// Where each value first is in a list that's looked through more than once, as
// by a column of lookups. The first time isn't worth it.
const listed = new WeakMap<Scalar[], Map<string, number> | null>();
const listKey = (v: Scalar) => (typeof v === 'number' ? `n${v.toPrecision(15)}` : `s${String(v).toLowerCase().normalize()}`);
function listAt(needle: number | string, list: Scalar[]): number | undefined {
  let at = listed.get(list);
  if (at === undefined) { listed.set(list, null); return undefined; }
  if (!at) {
    at = new Map();
    for (let i = 0; i < list.length; i += 1) {
      const v = list[i];
      if ((typeof v !== 'number' && typeof v !== 'string') || v === '') continue;
      const key = listKey(v === 0 ? 0 : v);
      if (!at.has(key)) at.set(key, i);
    }
    listed.set(list, at);
  }
  return at.get(listKey(needle === 0 ? 0 : needle)) ?? -1;
}

function lookupIndex(needle: Scalar, list: Scalar[], mode: number): number {
  if (mode === 0) {
    if (typeof needle === 'number' || (typeof needle === 'string' && needle && !/[*?~]/.test(needle))) {
      const at = listAt(needle, list);
      if (at !== undefined) return at;
    }
    const test = typeof needle === 'string' && /[*?]/.test(needle) ? criterion(needle) : (v: Scalar) => !isBlank(v) && !(v instanceof CellError) && compare(v, needle) === 0;
    return list.findIndex(test);
  }
  // Sorted lookups: the last item not greater (mode 1) or not smaller (mode -1) than the value.
  let found = -1;
  for (let i = 0; i < list.length; i += 1) {
    const v = list[i];
    if (isBlank(v) || v instanceof CellError || typeRank(v) !== typeRank(needle)) continue;
    const c = compare(v, needle);
    if (mode > 0 ? c <= 0 : c >= 0) found = i; else break;
  }
  return found;
}

// XLOOKUP's ways to match: 0 the same, -1 or the next smaller, 1 or the next
// larger, 2 with wildcards. `way` below 0 starts from the last.
function nearest(needle: Scalar, list: Scalar[], mode: number, way: number): number {
  const at = way < 0 ? list.length - 1 - lookupIndex(needle, [...list].reverse(), 0) : lookupIndex(needle, list, 0);
  if (mode === 0 || mode === 2 || (at >= 0 && at < list.length)) return at < list.length ? at : -1;
  let best = -1;
  list.forEach((v, i) => {
    if (isBlank(v) || v instanceof CellError || typeRank(v) !== typeRank(needle)) return;
    const c = compare(v, needle);
    if ((mode < 0 ? c < 0 : c > 0) && (best < 0 || (mode < 0 ? compare(v, list[best]) > 0 : compare(v, list[best]) < 0))) best = i;
  });
  return best;
}

// An error isn't any of these. Anything else thrown isn't about the value.
const isA = (node: Node, ev: (node: Node) => Value, type: 'number' | 'string' | 'boolean') => {
  try { return typeof scalarOf(ev(node)) === type; } catch (error) { if (error instanceof CellError) return false; throw error; }
};

const FUNCTIONS: Record<string, Fn> = {
  // Math
  SUM: (a, ev) => total(numbers(a, ev)),
  PRODUCT: (a, ev) => numbers(a, ev).reduce((x, y) => x * y, 1),
  AVERAGE: (a, ev) => mean(numbers(a, ev)),
  MIN: (a, ev) => { const xs = numbers(a, ev); return xs.length ? xs.reduce((a, b) => Math.min(a, b)) : 0; },
  MAX: (a, ev) => { const xs = numbers(a, ev); return xs.length ? xs.reduce((a, b) => Math.max(a, b)) : 0; },
  MEDIAN: (a, ev) => {
    const xs = numbers(a, ev).sort((x, y) => x - y);
    if (!xs.length) throw ERR.num();
    const mid = Math.floor(xs.length / 2);
    return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  },
  COUNT: (a, ev) => allValues(a, ev).filter((v) => typeof v === 'number').length,
  COUNTA: (a, ev) => allValues(a, ev).filter((v) => !isBlank(v)).length,
  COUNTBLANK: (a, ev) => allValues(a, ev).filter(isBlank).length,
  STDEV: (a, ev) => Math.sqrt(variance(numbers(a, ev))),
  VAR: (a, ev) => variance(numbers(a, ev)),
  ROUND: (a, ev) => { arity(a, 1, 2); return roundTo(num(a[0], ev), num(a[1], ev, 0), 'round'); },
  ROUNDUP: (a, ev) => { arity(a, 1, 2); return roundTo(num(a[0], ev), num(a[1], ev, 0), 'up'); },
  ROUNDDOWN: (a, ev) => { arity(a, 1, 2); return roundTo(num(a[0], ev), num(a[1], ev, 0), 'down'); },
  INT: (a, ev) => { arity(a, 1); return Math.floor(clean(num(a[0], ev))); },
  TRUNC: (a, ev) => { arity(a, 1, 2); return roundTo(num(a[0], ev), num(a[1], ev, 0), 'down'); },
  ABS: (a, ev) => { arity(a, 1); return Math.abs(num(a[0], ev)); },
  SIGN: (a, ev) => { arity(a, 1); return Math.sign(num(a[0], ev)); },
  SQRT: (a, ev) => { arity(a, 1); const n = num(a[0], ev); if (n < 0) throw ERR.num(); return Math.sqrt(n); },
  POWER: (a, ev) => { arity(a, 2); const x = num(a[0], ev), y = num(a[1], ev); if (x === 0 && y < 0) throw ERR.div0(); return x ** y; },
  EXP: (a, ev) => { arity(a, 1); return Math.exp(num(a[0], ev)); },
  LN: (a, ev) => { arity(a, 1); const n = num(a[0], ev); if (n <= 0) throw ERR.num(); return Math.log(n); },
  LOG10: (a, ev) => { arity(a, 1); const n = num(a[0], ev); if (n <= 0) throw ERR.num(); return Math.log10(n); },
  LOG: (a, ev) => { arity(a, 1, 2); const n = num(a[0], ev); const base = num(a[1], ev, 10); if (n <= 0 || base <= 0 || base === 1) throw ERR.num(); return base === 10 ? Math.log10(n) : clean(Math.log(n) / Math.log(base)); },
  MOD: (a, ev) => { arity(a, 2); const n = num(a[0], ev); const d = num(a[1], ev); if (d === 0) throw ERR.div0(); const rest = clean(n - d * Math.floor(clean(n / d))); return Math.abs(rest) < Math.max(Math.abs(n), Math.abs(d)) * 1e-14 ? 0 : rest; },
  CEILING: (a, ev) => { arity(a, 1, 2); const n = num(a[0], ev); const s = num(a[1], ev, 1); if (s === 0) return 0; if (n > 0 && s < 0) throw ERR.num('A number above zero needs a factor above zero'); return multiple(n, s, Math.ceil); },
  FLOOR: (a, ev) => { arity(a, 1, 2); const n = num(a[0], ev); const s = num(a[1], ev, 1); if (n === 0) return 0; if (s === 0) throw ERR.div0(); if (n > 0 && s < 0) throw ERR.num('A number above zero needs a factor above zero'); return multiple(n, s, Math.floor); },
  PI: (a) => { arity(a, 0); return Math.PI; },
  RAND: (a) => { arity(a, 0); return Math.random(); },
  RANDBETWEEN: (a, ev) => { arity(a, 2); const lo = Math.ceil(num(a[0], ev)); const hi = Math.floor(num(a[1], ev)); if (hi < lo) throw ERR.num(); return lo + Math.floor(Math.random() * (hi - lo + 1)); },
  SUMPRODUCT: (a, ev) => {
    const ms = a.map((node) => matrixOf(ev(node)));
    if (!ms.length) throw ERR.value();
    const products: number[] = [];
    for (let r = 0; r < ms[0].height; r += 1) for (let c = 0; c < ms[0].width; c += 1) {
      let product = 1;
      for (const m of ms) {
        if (m.height !== ms[0].height || m.width !== ms[0].width) throw ERR.value('The ranges must be the same size');
        const v = m.rows[r][c];
        if (v instanceof CellError) throw v;
        product *= typeof v === 'number' ? v : 0;
      }
      products.push(product);
    }
    return total(products);
  },
  // Logic
  IF: (a, ev) => { arity(a, 2, 3); return bool(a[0], ev) ? ev(a[1]) : a[2] ? ev(a[2]) : false; },
  IFS: (a, ev) => {
    if (a.length < 2 || a.length % 2) throw ERR.value('IFS takes pairs of conditions and values');
    for (let i = 0; i < a.length; i += 2) if (bool(a[i], ev)) return ev(a[i + 1]);
    throw ERR.na('No condition was true');
  },
  IFERROR: (a, ev) => {
    arity(a, 2);
    try { const v = ev(a[0]); if (v instanceof CellError) return ev(a[1]); return v; } catch (error) { if (error instanceof CellError) return ev(a[1]); throw error; }
  },
  IFNA: (a, ev) => {
    arity(a, 2);
    try { const v = ev(a[0]); if (v instanceof CellError && v.code === '#N/A') return ev(a[1]); return v; } catch (error) { if (error instanceof CellError && error.code === '#N/A') return ev(a[1]); throw error; }
  },
  AND: (a, ev) => { const vs = allValues(a, ev).filter((v) => !isBlank(v)); if (!vs.length) throw ERR.value(); return vs.every(toBool); },
  OR: (a, ev) => { const vs = allValues(a, ev).filter((v) => !isBlank(v)); if (!vs.length) throw ERR.value(); return vs.some(toBool); },
  XOR: (a, ev) => allValues(a, ev).filter((v) => !isBlank(v)).filter(toBool).length % 2 === 1,
  NOT: (a, ev) => { arity(a, 1); return !bool(a[0], ev); },
  TRUE: (a) => { arity(a, 0); return true; },
  FALSE: (a) => { arity(a, 0); return false; },
  SWITCH: (a, ev) => {
    if (a.length < 3) throw ERR.value();
    const value = scalarOf(ev(a[0]));
    for (let i = 1; i + 1 < a.length; i += 2) if (compare(value, scalarOf(ev(a[i]))) === 0) return ev(a[i + 1]);
    if (a.length % 2 === 0) return ev(a[a.length - 1]);
    throw ERR.na('No case matched');
  },
  // Text
  CONCAT: (a, ev) => allValues(a, ev).map(toText).join(''),
  CONCATENATE: (a, ev) => allValues(a, ev).map(toText).join(''),
  TEXTJOIN: (a, ev) => {
    if (a.length < 3) throw ERR.value();
    const sep = str(a[0], ev);
    const skip = bool(a[1], ev);
    return allValues(a.slice(2), ev).filter((v) => !skip || !isBlank(v)).map(toText).join(sep);
  },
  LEN: (a, ev) => { arity(a, 1); return [...str(a[0], ev)].length; },
  UPPER: (a, ev) => { arity(a, 1); return str(a[0], ev).toUpperCase(); },
  LOWER: (a, ev) => { arity(a, 1); return str(a[0], ev).toLowerCase(); },
  PROPER: (a, ev) => { arity(a, 1); return str(a[0], ev).toLowerCase().replace(/(^|[^\p{L}'])(\p{L})/gu, (_m, p: string, l: string) => p + l.toUpperCase()); },
  TRIM: (a, ev) => { arity(a, 1); return str(a[0], ev).replace(/ +/g, ' ').trim(); },
  LEFT: (a, ev) => { arity(a, 1, 2); const n = num(a[1], ev, 1); if (n < 0) throw ERR.value(); return [...str(a[0], ev)].slice(0, n).join(''); },
  RIGHT: (a, ev) => { arity(a, 1, 2); const n = num(a[1], ev, 1); if (n < 0) throw ERR.value(); const chars = [...str(a[0], ev)]; return n ? chars.slice(-n).join('') : ''; },
  MID: (a, ev) => { arity(a, 3); const start = num(a[1], ev); const n = num(a[2], ev); if (start < 1 || n < 0) throw ERR.value(); return [...str(a[0], ev)].slice(start - 1, start - 1 + n).join(''); },
  SUBSTITUTE: (a, ev) => {
    arity(a, 3, 4);
    const text = str(a[0], ev);
    const from = str(a[1], ev);
    const to = str(a[2], ev);
    if (!from) return text;
    if (a[3] === undefined) return text.split(from).join(to);
    const which = position(a[3], ev);
    if (which < 1) throw ERR.value();
    let index = -1;
    for (let i = 0; i < which; i += 1) { index = text.indexOf(from, index + 1); if (index < 0) return text; }
    return text.slice(0, index) + to + text.slice(index + from.length);
  },
  REPLACE: (a, ev) => { arity(a, 4); const text = str(a[0], ev); const start = position(a[1], ev) - 1; const n = position(a[2], ev); if (start < 0 || n < 0) throw ERR.value(); return text.slice(0, start) + str(a[3], ev) + text.slice(start + n); },
  FIND: (a, ev) => { arity(a, 2, 3); const i = str(a[1], ev).indexOf(str(a[0], ev), num(a[2], ev, 1) - 1); if (i < 0) throw ERR.value('Not found'); return i + 1; },
  SEARCH: (a, ev) => { arity(a, 2, 3); const i = str(a[1], ev).toLowerCase().indexOf(str(a[0], ev).toLowerCase(), num(a[2], ev, 1) - 1); if (i < 0) throw ERR.value('Not found'); return i + 1; },
  REPT: (a, ev) => { arity(a, 2); const n = num(a[1], ev); if (n < 0 || n > 10000) throw ERR.value(); return str(a[0], ev).repeat(Math.floor(n)); },
  EXACT: (a, ev) => { arity(a, 2); return str(a[0], ev) === str(a[1], ev); },
  TEXT: (a, ev) => { arity(a, 2); return textFunction(scalarOf(ev(a[0])), str(a[1], ev)); },
  VALUE: (a, ev) => { arity(a, 1); return toNumber(scalarOf(ev(a[0]))); },
  // Information
  ISBLANK: (a, ev) => { arity(a, 1); return scalarOf(ev(a[0])) === null; },
  ISNUMBER: (a, ev) => { arity(a, 1); return isA(a[0], ev, 'number'); },
  ISTEXT: (a, ev) => { arity(a, 1); return isA(a[0], ev, 'string'); },
  ISLOGICAL: (a, ev) => { arity(a, 1); return isA(a[0], ev, 'boolean'); },
  ISERROR: (a, ev) => { arity(a, 1); try { return scalarOf(ev(a[0])) instanceof CellError; } catch (e) { if (e instanceof CellError) return true; throw e; } },
  ISNA: (a, ev) => { arity(a, 1); try { const v = scalarOf(ev(a[0])); return v instanceof CellError && v.code === '#N/A'; } catch (e) { if (e instanceof CellError) return e.code === '#N/A'; throw e; } },
  NA: (a) => { arity(a, 0); throw ERR.na(); },
  ROW: (a, _ev, ctx) => (a[0]?.t === 'ref' ? a[0].ref.a.row + 1 : ctx.row + 1),
  COLUMN: (a, _ev, ctx) => (a[0]?.t === 'ref' ? a[0].ref.a.col + 1 : ctx.col + 1),
  ROWS: (a, ev) => { arity(a, 1); return matrixOf(ev(a[0])).height; },
  COLUMNS: (a, ev) => { arity(a, 1); return matrixOf(ev(a[0])).width; },
  // Conditional aggregates
  SUMIF: (a, ev) => {
    arity(a, 2, 3);
    const range = matrixOf(ev(a[0]));
    return total(conditional([[range, scalarOf(ev(a[1]))]], a[2] ? matrixOf(ev(a[2])) : range).filter((v): v is number => typeof v === 'number'));
  },
  SUMIFS: (a, ev) => {
    if (a.length < 3 || a.length % 2 === 0) throw ERR.value();
    const pairs: Array<[Matrix, Scalar]> = [];
    for (let i = 1; i < a.length; i += 2) pairs.push([matrixOf(ev(a[i])), scalarOf(ev(a[i + 1]))]);
    return total(conditional(pairs, matrixOf(ev(a[0]))).filter((v): v is number => typeof v === 'number'));
  },
  COUNTIF: (a, ev) => { arity(a, 2); return conditional([[matrixOf(ev(a[0])), scalarOf(ev(a[1]))]]).length; },
  COUNTIFS: (a, ev) => {
    if (a.length < 2 || a.length % 2) throw ERR.value();
    const pairs: Array<[Matrix, Scalar]> = [];
    for (let i = 0; i < a.length; i += 2) pairs.push([matrixOf(ev(a[i])), scalarOf(ev(a[i + 1]))]);
    return conditional(pairs).length;
  },
  AVERAGEIF: (a, ev) => {
    arity(a, 2, 3);
    const range = matrixOf(ev(a[0]));
    return mean(conditional([[range, scalarOf(ev(a[1]))]], a[2] ? matrixOf(ev(a[2])) : range).filter((v): v is number => typeof v === 'number'));
  },
  AVERAGEIFS: (a, ev) => {
    if (a.length < 3 || a.length % 2 === 0) throw ERR.value();
    const pairs: Array<[Matrix, Scalar]> = [];
    for (let i = 1; i < a.length; i += 2) pairs.push([matrixOf(ev(a[i])), scalarOf(ev(a[i + 1]))]);
    return mean(conditional(pairs, matrixOf(ev(a[0]))).filter((v): v is number => typeof v === 'number'));
  },
  // Lookup
  VLOOKUP: (a, ev) => {
    arity(a, 3, 4);
    const needle = scalarOf(ev(a[0]));
    const table = matrixOf(ev(a[1]));
    const column = position(a[2], ev);
    const sorted = a[3] ? bool(a[3], ev) : true;
    if (column < 1 || column > table.width) throw ERR.ref('The column number is outside the range');
    const i = lookupIndex(needle, table.column(0), sorted ? 1 : 0);
    if (i < 0) throw ERR.na(`“${toText(needle)}” was not found`);
    return table.rows[i][column - 1];
  },
  HLOOKUP: (a, ev) => {
    arity(a, 3, 4);
    const needle = scalarOf(ev(a[0]));
    const table = matrixOf(ev(a[1]));
    const row = position(a[2], ev);
    const sorted = a[3] ? bool(a[3], ev) : true;
    if (row < 1 || row > table.height) throw ERR.ref('The row number is outside the range');
    const i = lookupIndex(needle, table.rows[0], sorted ? 1 : 0);
    if (i < 0) throw ERR.na(`“${toText(needle)}” was not found`);
    return table.rows[row - 1][i];
  },
  MATCH: (a, ev) => {
    arity(a, 2, 3);
    const needle = scalarOf(ev(a[0]));
    const m = matrixOf(ev(a[1]));
    const list = m.height === 1 ? m.rows[0] : m.column(0);
    const i = lookupIndex(needle, list, Math.sign(num(a[2], ev, 1)));
    if (i < 0) throw ERR.na(`“${toText(needle)}” was not found`);
    return i + 1;
  },
  INDEX: (a, ev) => {
    arity(a, 2, 3);
    const m = matrixOf(ev(a[0]));
    let r = position(a[1], ev);
    let c = position(a[2], ev, 0);
    if (m.height === 1 && a[2] === undefined) { c = r; r = 1; }
    if (r < 0 || c < 0 || r > m.height || c > m.width) throw ERR.ref('The index is outside the range');
    // 0 is all of them.
    if (r === 0 && c === 0) return m;
    if (r === 0) return new Matrix(m.rows.map((row) => [row[c - 1]]));
    if (c === 0) return m.width === 1 ? m.rows[r - 1][0] : new Matrix([m.rows[r - 1]]);
    return m.rows[r - 1][c - 1];
  },
  XLOOKUP: (a, ev) => {
    arity(a, 3, 6);
    const needle = scalarOf(ev(a[0]));
    const look = matrixOf(ev(a[1]));
    const result = matrixOf(ev(a[2]));
    const vertical = look.width === 1;
    const list = vertical ? look.column(0) : look.rows[0];
    const i = a[4] ? nearest(needle, list, position(a[4], ev), position(a[5], ev, 1)) : lookupIndex(needle, list, 0);
    if (i < 0) { if (a[3] && !(a[3].t === 'str' && a[3].v === '' && a[4])) return ev(a[3]); throw ERR.na(`“${toText(needle)}” was not found`); }
    if (vertical) return result.width === 1 ? result.rows[i]?.[0] ?? null : new Matrix([result.rows[i] || []]);
    return result.height === 1 ? result.rows[0][i] ?? null : new Matrix(result.rows.map((row) => [row[i] ?? null]));
  },
  // Dates
  TODAY: (a) => { arity(a, 0); return Math.floor(nowSerial()); },
  NOW: (a) => { arity(a, 0); return nowSerial(); },
  DATE: (a, ev) => { arity(a, 3); return dateToSerial(Math.floor(num(a[0], ev)), Math.floor(num(a[1], ev)), Math.floor(num(a[2], ev))); },
  DATEVALUE: (a, ev) => { arity(a, 1); const lit = parseDateText(str(a[0], ev)); if (!lit || lit.hint?.fmt === 'time') throw ERR.value('Not a date'); return Math.floor(lit.value as number); },
  YEAR: (a, ev) => { arity(a, 1); return serialToDate(num(a[0], ev)).getUTCFullYear(); },
  MONTH: (a, ev) => { arity(a, 1); return serialToDate(num(a[0], ev)).getUTCMonth() + 1; },
  DAY: (a, ev) => { arity(a, 1); return serialToDate(num(a[0], ev)).getUTCDate(); },
  HOUR: (a, ev) => { arity(a, 1); return serialToDate(num(a[0], ev)).getUTCHours(); },
  MINUTE: (a, ev) => { arity(a, 1); return serialToDate(num(a[0], ev)).getUTCMinutes(); },
  WEEKDAY: (a, ev) => {
    arity(a, 1, 2);
    const day = serialToDate(num(a[0], ev)).getUTCDay();
    const type = num(a[1], ev, 1);
    return type === 2 ? ((day + 6) % 7) + 1 : type === 3 ? (day + 6) % 7 : day + 1;
  },
  DAYS: (a, ev) => { arity(a, 2); return Math.floor(num(a[0], ev)) - Math.floor(num(a[1], ev)); },
  EDATE: (a, ev) => {
    arity(a, 2);
    const d = serialToDate(Math.floor(num(a[0], ev)));
    const [year, month] = [d.getUTCFullYear(), d.getUTCMonth() + 1 + Math.trunc(num(a[1], ev))];
    // The 31st of a month with fewer days is its last one.
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return dateToSerial(year, month, Math.min(d.getUTCDate(), days));
  },
};

// What those in moreFunctions.ts are made with.
export type Args = {
  num: typeof num; whole: typeof position; str: typeof str; scalar: typeof scalarOf; matrix: typeof matrixOf; numbers: typeof numbers;
  arity: typeof arity; conditional: typeof conditional; compare: typeof compare; lookup: typeof lookupIndex;
};
Object.assign(FUNCTIONS, moreFunctions({ num, whole: position, str, scalar: scalarOf, matrix: matrixOf, numbers, arity, conditional, compare, lookup: lookupIndex }));

const SUBTOTALS = ['AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'PRODUCT', 'STDEV', 'STDEV.P', 'SUM', 'VAR', 'VAR.P'];
export const FUNCTION_NAMES = [...Object.keys(FUNCTIONS), 'SUBTOTAL'].sort();
const morePlaces = (a: Hint, b: Hint): Hint => ((b.dp ?? 0) > (a.dp ?? 0) ? b : a);
const DATE_FUNCTIONS = new Set(['TODAY', 'DATE', 'DATEVALUE', 'EDATE', 'EOMONTH', 'WORKDAY']);
const TIME_FUNCTIONS = new Set(['TIME', 'TIMEVALUE']);

// --- The engine ---
export type Result = { value: Scalar; hint?: Hint };

// Cells are worked out by asking for the ones they need. A chain of thousands
// would run out of stack, so past this many the cell reached is worked out on
// its own first, and the ones waiting for it start over.
const DEEPEST = 100;
const MAX_RANGE_CELLS = 1_000_000;
class TooDeep {
  readonly at: [number, number, number];
  constructor(at: [number, number, number]) { this.at = at; }
}

export class Engine {
  private cache = new Map<string, Result>();
  private computing = new Set<string>();
  private parsed = new Map<string, Node | CellError>();
  private extents = new Map<number, { rows: number; cols: number }>();
  // Ranges that have been read: a column of formulas mostly reads the same ones.
  // Up to so many cells in all, or they'd take more room than the spreadsheet.
  // The first time only that it was: a running total reads each just once.
  private ranges = new Map<string, Matrix | null>();
  private rangeCells = 0;
  private workbook: Workbook;
  // Goes up with each reset, for whoever keeps something worked out from it.
  version = 0;

  // Rows that show whatever a filter says, by the id of their tab: those written
  // in since it was made, which would be gone while someone fills them in.
  readonly kept = new Map<string, Set<number>>();
  private readonly out = new Map<number, ReadonlySet<number>>();

  constructor(workbook: Workbook) { this.workbook = workbook; }

  // The rows a tab's filter hides.
  hidden(tab: number): ReadonlySet<number> {
    let rows = this.out.get(tab);
    if (!rows) {
      const sheet = this.workbook.tabs[tab];
      rows = sheet ? this.hiddenBut(tab) : new Set();
      this.out.set(tab, rows);
    }
    return rows;
  }
  // The same, with nothing asked of one column.
  hiddenBut(tab: number, without?: number): ReadonlySet<number> {
    const sheet = this.workbook.tabs[tab];
    return rowsHidden(sheet, (row, col) => this.result(tab, row, col), (row, col) => sheet.cells[addr(row, col)], without === undefined ? this.kept.get(sheet.id) : undefined, without);
  }

  // SUBTOTAL: like SUM and others, without what a filter hides or what's a
  // subtotal itself, so a total under subtotals counts everything once.
  private subtotal(args: Node[], ctx: Ctx): Value {
    if (args.length < 2) throw ERR.value('It takes a number for what to do, then ranges');
    const code = toNumber(scalarOf(this.evaluate(args[0], ctx)));
    const name = SUBTOTALS[(code > 100 ? code - 100 : code) - 1];
    if (!name) throw ERR.value('The first number is 1 to 11, such as 9 for SUM');
    const found: Scalar[] = [];
    for (const arg of args.slice(1)) {
      if (arg.t !== 'ref') throw ERR.value('It takes ranges of cells');
      const { ref } = arg;
      const tab = ref.sheet !== undefined ? this.tabIndex(ref.sheet) : ctx.tab;
      const values = matrixOf(this.refValue(ref, ctx));
      const hidden = this.hidden(tab);
      const [top, left] = [ref.kind === 'cols' ? 0 : Math.min(ref.a.row, ref.b.row), ref.kind === 'rows' ? 0 : Math.min(ref.a.col, ref.b.col)];
      const { cells } = this.workbook.tabs[tab];
      values.rows.forEach((row, i) => { if (!hidden.has(top + i)) row.forEach((v, j) => { if (v !== null && !/^=\s*SUBTOTAL\s*\(/i.test(cells[addr(top + i, left + j)]?.v ?? '')) found.push(v); }); });
    }
    return FUNCTIONS[name]([args[1]], () => new Matrix([found]), ctx);
  }


  // Call after any change to the workbook.
  reset(workbook = this.workbook) {
    this.workbook = workbook;
    this.version += 1;
    this.cache.clear();
    this.ranges.clear();
    this.rangeCells = 0;
    this.extents.clear();
    this.out.clear();
  }

  tabIndex(name: string): number {
    const lower = name.toLowerCase();
    return this.workbook.tabs.findIndex((tab) => tab.name.toLowerCase() === lower);
  }

  private parse(src: string): Node | CellError {
    let node = this.parsed.get(src);
    if (!node) {
      try { node = parseFormula(src); } catch (error) { node = error instanceof CellError ? error : ERR.error(); }
      if (this.parsed.size > 20_000) this.parsed.clear();
      this.parsed.set(src, node);
    }
    return node;
  }

  result(tab: number, row: number, col: number): Result {
    // Asked for by a formula that's being worked out.
    if (this.computing.size) return this.compute(tab, row, col);
    const key = (at: TooDeep['at']) => at.join(':');
    const waiting: Array<TooDeep['at']> = [[tab, row, col]];
    const listed = new Set([key(waiting[0])]);
    for (;;) {
      const at = waiting[waiting.length - 1];
      try {
        const result = this.compute(...at);
        waiting.pop();
        listed.delete(key(at));
        if (!waiting.length) return result;
      } catch (error) {
        if (!(error instanceof TooDeep)) throw error;
        // One that's waiting for this very answer.
        if (listed.has(key(error.at))) this.cache.set(key(error.at), { value: ERR.circ() });
        else { waiting.push(error.at); listed.add(key(error.at)); }
      }
    }
  }

  private compute(tab: number, row: number, col: number): Result {
    const key = `${tab}:${row}:${col}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    if (this.computing.has(key)) throw ERR.circ();
    const sheet = this.workbook.tabs[tab];
    const cell = sheet?.cells[addr(row, col)];
    let result: Result;
    if (!cell || !isFormula(cell.v) || cell.s?.fmt === 'text') {
      result = cell ? parseLiteral(cell.v, cell.s?.fmt) : { value: null };
      if (cell?.s?.date && result.hint) result = { ...result, hint: { ...result.hint, date: cell.s.date } };
    } else {
      if (this.computing.size >= DEEPEST) throw new TooDeep([tab, row, col]);
      this.computing.add(key);
      try {
        const node = this.parse(cell.v.slice(1));
        if (node instanceof CellError) result = { value: node };
        else {
          let value: Value = this.evaluate(node, { tab, row, col });
          if (value instanceof Matrix) value = value.height && value.width ? value.rows[0][0] : null;
          if (value === undefined) throw new TypeError('A formula came to nothing');
          result = { value, ...(typeof value === 'number' ? { hint: this.hintFor(node, { tab, row, col }) } : {}) };
        }
      } catch (error) {
        if (error instanceof CellError) result = { value: error };
        // Long formulas can use it up sooner.
        else if (error instanceof RangeError && this.computing.size > 1) throw new TooDeep([tab, row, col]);
        else if (error instanceof RangeError) result = { value: ERR.error('The formula is too deeply nested to work out') };
        else if (error instanceof TooDeep) throw error;
        // A mistake in a function here. It's this cell's problem, not a reason
        // for the rest of the spreadsheet not to open.
        else result = { value: ERR.error('Something went wrong working out this formula') };
      } finally {
        this.computing.delete(key);
      }
    }
    this.cache.set(key, result);
    return result;
  }

  get book() { return this.workbook; }
  // What's wrong with how a formula is written, if anything.
  problem(formula: string): string | undefined { const node = this.parse(formula.slice(1)); return node instanceof CellError ? node.detail || node.code : undefined; }

  // What a formula would come to in a cell, without being in it.
  formulaAt(tab: number, row: number, col: number, formula: string): Scalar {
    const node = this.parse(formula.slice(1));
    if (node instanceof CellError) return node;
    try { const v = this.evaluate(node, { tab, row, col }); return v instanceof Matrix ? v.rows[0]?.[0] ?? null : v ?? null; } catch (error) {
      return error instanceof CellError ? error : ERR.error('This formula could not be worked out');
    }
  }

  value(tab: number, row: number, col: number): Scalar {
    return this.result(tab, row, col).value;
  }

  // How a result is written when its cell doesn't say: like the cells it comes
  // from, so a week after a date is a date, and a sum of pounds is in pounds.
  // Only looks at what's been worked out: anything more could go in a circle.
  private hintFor(node: Node | undefined, ctx: Ctx): Hint | undefined {
    const isDate = (hint: Hint | undefined) => hint?.fmt === 'date' || hint?.fmt === 'datetime';
    if (node?.t === 'bin' && (node.op === '+' || node.op === '-')) {
      const [l, r] = [this.hintFor(node.l, ctx), this.hintFor(node.r, ctx)];
      const isTime = (hint: Hint | undefined) => hint?.fmt === 'time';
      // Between two dates there are days, and between two times hours.
      if (isDate(l) && isDate(r)) return l!.fmt === 'datetime' && r!.fmt === 'datetime' && node.op === '-' ? { fmt: 'time' } : undefined;
      if (isDate(l)) return isTime(r) ? { ...l!, fmt: 'datetime' } : l;
      if (isDate(r)) return node.op !== '+' ? undefined : isTime(l) ? { ...r!, fmt: 'datetime' } : r;
      if (isTime(l) && isTime(r)) return l;
      return l?.fmt === 'currency' && r?.fmt === 'currency' && l.cur === r.cur ? morePlaces(l, r) : undefined;
    }
    if (node?.t === 'call') {
      const { name, args } = node;
      if (DATE_FUNCTIONS.has(name)) return { fmt: 'date' };
      if (TIME_FUNCTIONS.has(name)) return { fmt: 'time' };
      if (name === 'NOW') return { fmt: 'datetime' };
      if (name === 'IF') return this.hintFor(toBool(scalarOf(this.evaluate(args[0], ctx))) ? args[1] : args[2], ctx);
      if (name === 'SUBTOTAL' && args.length === 2 && args[0].t === 'num' && [4, 5, 9].includes(args[0].v % 100)) return this.hintFor({ t: 'call', name: args[0].v % 100 === 9 ? 'SUM' : 'MAX', args: [args[1]] }, ctx);
      if ((name === 'SUM' || name === 'MIN' || name === 'MAX' || name === 'AVERAGE') && args.length === 1 && args[0].t === 'ref') {
        const hint = this.hintFor(args[0], ctx);
        if (isDate(hint) && (name === 'SUM' || name === 'AVERAGE')) return undefined;
        // A mean can have more decimals than any of them.
        return name === 'AVERAGE' && hint?.fmt === 'currency' ? { ...hint, dp: Math.max(2, hint.dp ?? 2) } : name === 'AVERAGE' && hint?.fmt !== 'time' ? undefined : hint;
      }
      return undefined;
    }
    if (node?.t !== 'ref') return undefined;
    const { ref } = node;
    const tab = ref.sheet !== undefined ? this.tabIndex(ref.sheet) : ctx.tab;
    if (tab < 0) return undefined;
    // The first numbers of a range say how the rest are written, if they agree.
    const e = this.extent(tab);
    let found: Hint | undefined;
    let left = 200;
    for (let row = Math.min(ref.a.row, ref.b.row); row <= Math.min(e.rows, Math.max(ref.a.row, ref.b.row)); row += 1) {
      for (let col = Math.min(ref.a.col, ref.b.col); col <= Math.min(e.cols, Math.max(ref.a.col, ref.b.col)); col += 1) {
        left -= 1;
        if (left < 0) return found;
        const result = this.cache.get(`${tab}:${row}:${col}`);
        if (typeof result?.value !== 'number') continue;
        const { hint } = result;
        if (!hint || (found && (found.fmt !== hint.fmt || found.cur !== hint.cur))) return undefined;
        found = found ? morePlaces(found, hint) : hint;
      }
    }
    return found;
  }

  // The last row and column with anything in them.
  extent(tab: number) {
    let e = this.extents.get(tab);
    if (!e) { e = usedExtent(this.workbook.tabs[tab] as Tab); this.extents.set(tab, e); }
    return e;
  }

  private refValue(ref: RefToken, ctx: Ctx): Value {
    const tab = ref.sheet !== undefined ? this.tabIndex(ref.sheet) : ctx.tab;
    if (tab < 0) throw ERR.ref(`There is no sheet named “${ref.sheet}”`);
    if (ref.kind === 'cell') {
      const v = this.result(tab, ref.a.row, ref.a.col).value;
      return v;
    }
    let r1 = Math.min(ref.a.row, ref.b.row);
    let r2 = Math.max(ref.a.row, ref.b.row);
    let c1 = Math.min(ref.a.col, ref.b.col);
    let c2 = Math.max(ref.a.col, ref.b.col);
    // Whole columns and rows stop at the last filled cell.
    const e = this.extent(tab);
    if (ref.kind === 'cols') { r1 = 0; r2 = Math.max(0, e.rows); }
    if (ref.kind === 'rows') { c1 = 0; c2 = Math.max(0, e.cols); }
    r2 = Math.min(r2, MAX_ROWS - 1);
    c2 = Math.min(c2, MAX_COLS - 1);
    if ((r2 - r1 + 1) * (c2 - c1 + 1) > 2_000_000) throw ERR.num('That range is too large');
    const key = `${tab}:${r1}:${c1}:${r2}:${c2}`;
    const known = this.ranges.get(key);
    if (known) return known;
    const rows: Scalar[][] = [];
    for (let r = r1; r <= r2; r += 1) {
      const row: Scalar[] = [];
      for (let c = c1; c <= c2; c += 1) row.push(r > e.rows || c > e.cols ? null : this.result(tab, r, c).value);
      rows.push(row);
    }
    const matrix = new Matrix(rows);
    if (known === undefined) { this.ranges.set(key, null); return matrix; }
    this.rangeCells += (r2 - r1 + 1) * (c2 - c1 + 1);
    if (this.rangeCells > MAX_RANGE_CELLS) { this.ranges.clear(); this.rangeCells = 0; } else this.ranges.set(key, matrix);
    return matrix;
  }

  private evaluate(node: Node, ctx: Ctx): Value {
    const ev = (n: Node) => this.evaluate(n, ctx);
    const scalar = (n: Node) => {
      const v = scalarOf(ev(n));
      if (v instanceof CellError) throw v;
      return v;
    };
    switch (node.t) {
      case 'num': return node.v;
      case 'str': return node.v;
      case 'bool': return node.v;
      case 'err': throw new CellError(node.v);
      case 'name': throw ERR.name(`Unknown name “${node.name}”`);
      case 'ref': {
        const v = this.refValue(node.ref, ctx);
        if (v instanceof CellError) throw v;
        return v;
      }
      case 'neg': return -toNumber(scalar(node.x));
      case 'pct': return toNumber(scalar(node.x)) / 100;
      case 'bin': {
        const l = scalar(node.l);
        const r = scalar(node.r);
        switch (node.op) {
          case '+': { const [x, y] = [toNumber(l), toNumber(r)]; return settled(x + y, Math.max(Math.abs(x), Math.abs(y))); }
          case '-': { const [x, y] = [toNumber(l), toNumber(r)]; return settled(x - y, Math.max(Math.abs(x), Math.abs(y))); }
          case '*': return toNumber(l) * toNumber(r);
          case '/': { const d = toNumber(r); if (d === 0) throw ERR.div0(); return toNumber(l) / d; }
          case '^': { const [x, y] = [toNumber(l), toNumber(r)]; if (x === 0 && y < 0) throw ERR.div0(); const v = x ** y; if (!Number.isFinite(v)) throw ERR.num(); return v; }
          case '&': return shortEnough(toText(l) + toText(r));
          case '=': return compare(l, r) === 0;
          case '<>': return compare(l, r) !== 0;
          case '<': return compare(l, r) < 0;
          case '>': return compare(l, r) > 0;
          case '<=': return compare(l, r) <= 0;
          case '>=': return compare(l, r) >= 0;
        }
        throw ERR.error();
      }
      case 'call': {
        if (node.name === 'SUBTOTAL') return this.subtotal(node.args, ctx);
        const fn = FUNCTIONS[node.name];
        if (!fn) throw ERR.name(`Unknown function ${node.name}`);
        const v = fn(node.args, ev, ctx);
        if (typeof v === 'number' && !Number.isFinite(v)) throw ERR.num();
        if (v instanceof CellError) throw v;
        return typeof v === 'string' ? shortEnough(v) : v;
      }
    }
  }
}

export { parseAddr };
