// Numbers and dates as text, by a pattern like "#,##0.00" or "d mmm yyyy", the
// way other spreadsheets read them. TEXT() uses it, and cells for their dates.

// --- Numbers as people read them ---
// 0.1 + 0.2 is stored as 0.30000000000000004. Like other spreadsheets, whatever
// is past the 15th digit doesn't count.
export const clean = (n: number) => (Number.isInteger(n) ? n : Number(n.toPrecision(15)));
export function sameNumber(a: number, b: number): boolean {
  if (a === b) return true;
  // Nearly always settled here.
  if (!(Math.abs(a - b) <= 1e-14 * Math.max(Math.abs(a), Math.abs(b)))) return false;
  return a.toPrecision(15) === b.toPrecision(15);
}
// A sum that should have come to nothing: what's left is only rounding.
export const settled = (sum: number, largest: number) => (Math.abs(sum) < largest * 1e-15 ? 0 : sum);

// `n` to so many decimals, from the digits people see: 1.005 is 1.01, though
// what's stored is a little less.
export function fixed(n: number, dp: number): string {
  const places = Math.min(100, Math.max(0, dp));
  const plain = n.toFixed(places);
  if (!Number.isFinite(n) || Math.abs(n) >= 1e15 || Number(plain) === n) return plain;
  const [digits, exponent] = Math.abs(n).toExponential(14).split('e');
  const all = digits.replace('.', '');
  // Where the digits are cut, counted from the first of them.
  const cut = Number(exponent) + 1 + places;
  if (cut < 0 || cut >= all.length) return plain;
  const kept = BigInt(all.slice(0, cut) || '0') + (all[cut] >= '5' ? 1n : 0n);
  const text = String(kept).padStart(places + 1, '0');
  return `${n < 0 ? '-' : ''}${text.slice(0, text.length - places)}${places ? `.${text.slice(-places)}` : ''}`;
}

// --- Dates: serial day numbers, day 0 = 1899-12-30, like other spreadsheets ---
export const EPOCH = Date.UTC(1899, 11, 30);
export const DAY_MS = 86_400_000;
export const dateToSerial = (year: number, month: number, day: number) => (Date.UTC(year, month - 1, day) - EPOCH) / DAY_MS;
export const serialToDate = (serial: number) => new Date(EPOCH + Math.round(serial * DAY_MS));

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// --- Patterns ---
// `lit` is shown as it is. `code` is anything that may mean something.
type Part = { lit: string } | { code: string };
type Section = { parts: Part[]; when?: (n: number) => boolean };
const isLit = (part: Part | undefined): part is { lit: string } => part !== undefined && 'lit' in part;
const codeOf = (part: Part | undefined) => (part && 'code' in part ? part.code : '');

function sectionsOf(pattern: string): Section[] {
  const sections: Section[] = [{ parts: [] }];
  for (let i = 0; i < pattern.length;) {
    const section = sections[sections.length - 1];
    const rest = pattern.slice(i);
    const ch = pattern[i];
    let m: RegExpExecArray | null;
    if (ch === ';') { sections.push({ parts: [] }); i += 1; continue; }
    if (ch === '"') {
      const end = pattern.indexOf('"', i + 1);
      section.parts.push({ lit: pattern.slice(i + 1, end < 0 ? undefined : end) });
      i = end < 0 ? pattern.length : end + 1;
      continue;
    }
    if (ch === '\\') { section.parts.push({ lit: pattern[i + 1] ?? '' }); i += 2; continue; }
    // As wide as the next character, and that character repeated to fill a cell.
    if (ch === '_') { section.parts.push({ lit: ' ' }); i += 2; continue; }
    if (ch === '*') { i += 2; continue; }
    if ((m = /^\[(h+|m+|s+)\]/i.exec(rest))) { section.parts.push({ code: m[0].toLowerCase() }); i += m[0].length; continue; }
    if ((m = /^\[(<=|>=|<>|<|>|=)\s*(-?[\d.]+)\]/.exec(rest))) {
      const [all, op, text] = m, limit = Number(text);
      section.when = (n) => (op === '<' ? n < limit : op === '>' ? n > limit : op === '<=' ? n <= limit : op === '>=' ? n >= limit : (n === limit) === (op === '='));
      i += all.length;
      continue;
    }
    // Colors, which text doesn't have, and [$€-407], which is a currency's sign.
    if ((m = /^\[\$([^\]-]*)[^\]]*\]/.exec(rest))) { section.parts.push({ lit: m[1] }); i += m[0].length; continue; }
    if ((m = /^\[[^\]]*\]/.exec(rest))) { i += m[0].length; continue; }
    if ((m = /^(?:am\/pm|a\/p|general|e[-+](?=0)|y+|m+|d+|h+|s+(?:\.0+)?)/i.exec(rest))) { section.parts.push({ code: m[0] }); i += m[0].length; continue; }
    section.parts.push(/[#0?.,%@]/.test(ch) ? { code: ch } : { lit: ch });
    i += 1;
  }
  return sections;
}

const parsed = new Map<string, Section[]>();
function sections(pattern: string): Section[] {
  let found = parsed.get(pattern);
  if (!found) {
    if (parsed.size > 500) parsed.clear();
    parsed.set(pattern, found = sectionsOf(pattern));
  }
  return found;
}

const DATE_CODE = /^(?:\[[hms]+\]|[ymdhs]+(?:\.0+)?|am\/pm|a\/p)$/i;
const isDate = ({ parts }: Section) => !parts.some((part) => /^[#0?]$/.test(codeOf(part))) && parts.some((part) => DATE_CODE.test(codeOf(part)));

function dateText(given: number, { parts }: Section): string {
  // To the nearest of the smallest thing shown, if that's seconds or less.
  const second = parts.map(codeOf).find((code) => /^\[?s/i.test(code));
  const step = second ? 86_400 * 10 ** Math.min(3, second.split('.')[1]?.length ?? 0) : 0;
  const serial = step ? Math.round(given * step) / step : given;
  const d = serialToDate(serial);
  const [month, day, hours, minutes, seconds] = [d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
  const total = Math.round(serial * DAY_MS) / 1000;
  const half = parts.some((part) => /^a/i.test(codeOf(part)));
  // "m" is minutes next to hours or seconds, and the month anywhere else.
  const codes = parts.filter((part) => DATE_CODE.test(codeOf(part)) && !/^a/i.test(codeOf(part)));
  const isMinutes = (part: Part) => {
    const at = codes.indexOf(part);
    return /^\[?h/i.test(codeOf(codes[at - 1])) || /^\[?s/i.test(codeOf(codes[at + 1]));
  };
  return parts.map((part) => {
    if (isLit(part)) return part.lit;
    const code = part.code, lower = code.toLowerCase(), many = code.length;
    if (lower === 'am/pm') return hours < 12 ? 'AM' : 'PM';
    if (lower === 'a/p') return code[hours < 12 ? 0 : 2];
    if (!DATE_CODE.test(code)) return code;
    if (lower[0] === '[') {
      const whole = Math.floor(total / (lower[1] === 'h' ? 3600 : lower[1] === 'm' ? 60 : 1));
      return pad(whole, many - 2);
    }
    switch (lower[0]) {
      case 'y': return many > 2 ? pad(d.getUTCFullYear(), 4) : pad(d.getUTCFullYear() % 100);
      case 'd': return many > 3 ? DAYS[d.getUTCDay()] : many === 3 ? DAYS[d.getUTCDay()].slice(0, 3) : pad(day, many);
      case 'h': return pad(half ? hours % 12 || 12 : hours, Math.min(2, many));
      case 's': {
        const [whole, part] = lower.split('.');
        return pad(seconds, Math.min(2, whole.length)) + (part ? `.${pad(d.getUTCMilliseconds(), 3).padEnd(part.length, '0').slice(0, part.length)}` : '');
      }
      default:
        if (many <= 2 && isMinutes(part)) return pad(minutes, many);
        return many === 5 ? MONTHS[month][0] : many > 3 ? MONTHS[month] : many === 3 ? MONTHS[month].slice(0, 3) : pad(month + 1, many);
    }
  }).join('');
}

const isDigit = (part: Part) => /^[#0?]$/.test(codeOf(part));
// What a place with no digit in it shows.
const empty = (code: string) => (code === '0' ? '0' : code === '?' ? ' ' : '');

function numberIn(n: number, { parts }: Section, general: (n: number) => string): string {
  const digitAt = parts.flatMap((part, i) => (isDigit(part) ? [i] : []));
  if (!digitAt.length) return parts.map((part) => (isLit(part) ? part.lit : /^general$/i.test(part.code) ? general(n) : part.code)).join('');
  const expAt = parts.findIndex((part) => /^e[-+]$/i.test(codeOf(part)));
  const mantissa = expAt < 0 ? digitAt : digitAt.filter((i) => i < expAt);
  const [first, last] = [mantissa[0], mantissa[mantissa.length - 1]];
  const point = parts.findIndex((part, i) => codeOf(part) === '.' && (expAt < 0 || i < expAt));
  const before = point < 0 ? mantissa : mantissa.filter((i) => i < point), after = point < 0 ? [] : mantissa.filter((i) => i > point);
  // Commas after the last digit each divide by a thousand; one between digits groups them.
  let value = Math.abs(n), grouped = false;
  const commas = new Set(parts.flatMap((part, i) => (codeOf(part) === ',' ? [i] : [])));
  for (const i of commas) {
    if (i > last || (before.length && i > before[before.length - 1] && i < (point < 0 ? Infinity : point))) value /= 1000;
    else if (i > first) grouped = true;
  }
  for (const part of parts) if (codeOf(part) === '%') value *= 100;

  let exponent = 0;
  if (expAt >= 0 && value) {
    exponent = Math.floor(Math.log10(value) / Math.max(1, before.length)) * Math.max(1, before.length);
    if (before.length === 1 || !before.length) exponent = Number(value.toExponential(14).split('e')[1]);
    // Rounding can add a digit: 9.99 with one decimal is 1.0E+01.
    if (Number(fixed(value / 10 ** exponent, after.length)) >= 10 ** Math.max(1, before.length)) exponent += Math.max(1, before.length);
    value /= 10 ** exponent;
  }
  let [whole, fraction = ''] = fixed(clean(value), after.length).split('.');
  if (whole === '0') whole = '';
  // Decimals only a # asks for go when there's nothing in them.
  const shown = new Map<number, string>();
  let trailing = true;
  for (let k = after.length - 1; k >= 0; k -= 1) {
    const code = codeOf(parts[after[k]]);
    if (fraction[k] !== '0' || code === '0') trailing = false;
    shown.set(after[k], trailing ? empty(code) : fraction[k]);
  }
  // From the right, with whatever doesn't fit in front of the first.
  for (let k = before.length - 1, digit = whole.length - 1, count = 0; k >= 0; k -= 1) {
    let text = '';
    const put = (one: string) => { text = `${one}${grouped && count && count % 3 === 0 && one !== ' ' ? ',' : ''}${text}`; count += 1; };
    if (digit >= 0) { put(whole[digit]); digit -= 1; } else { const one = empty(codeOf(parts[before[k]])); if (one) put(one); }
    if (k === 0) for (; digit >= 0; digit -= 1) put(whole[digit]);
    shown.set(before[k], text);
  }
  const exp = expAt < 0 ? [] : digitAt.filter((i) => i > expAt);
  const power = pad(Math.abs(exponent), exp.length);
  exp.forEach((i, k) => shown.set(i, k ? '' : power));
  return parts.map((part, i) => {
    if (isLit(part)) return part.lit;
    if (shown.has(i)) return shown.get(i)!;
    if (i === point) return `${before.length ? '' : whole}.`;
    if (commas.has(i) || (part.code === '.' && i !== point)) return commas.has(i) ? '' : '.';
    if (i === expAt) return `${part.code[0]}${exponent < 0 ? '-' : part.code[1] === '+' ? '+' : ''}`;
    return part.code;
  }).join('');
}

// `general` is how a number is written without a pattern.
export function formatPattern(n: number, pattern: string, general: (n: number) => string): string {
  const all = sections(pattern);
  const numeric = all.slice(0, 3);
  let at = 0;
  // What's below zero has a section of its own, or a minus sign.
  let sign = n < 0 ? '-' : '';
  if (numeric.some(({ when }) => when)) {
    at = numeric.findIndex(({ when }) => !when || when(n));
    if (at < 0) return '';
    if (numeric[at].when && n < 0 && !numeric[at].when!(-n)) sign = '';
  } else if (n < 0 && numeric.length > 1) { at = 1; sign = ''; } else if (n === 0 && numeric.length > 2) at = 2;
  const section = numeric[at];
  if (isDate(section)) return dateText(n, section);
  if (section.parts.some((part) => codeOf(part) === '@') && !section.parts.some(isDigit)) return withText(section, general(n));
  const text = numberIn(Math.abs(n), section, general);
  // Nothing is left of it once it's rounded, so nothing is below zero.
  return sign && section.parts.some(isDigit) && !/[1-9]/.test(numberIn(Math.abs(n), { parts: section.parts.filter((part) => !isLit(part)) }, general)) ? text : `${sign}${text}`;
}

const withText = ({ parts }: Section, text: string) => parts.map((part) => (isLit(part) ? part.lit : part.code === '@' ? text : part.code)).join('');
// Text goes through a pattern only if there's a place for it.
export function formatTextPattern(text: string, pattern: string): string {
  const all = sections(pattern);
  const section = all[3] ?? (all.length < 4 && all[all.length - 1].parts.some((part) => codeOf(part) === '@') ? all[all.length - 1] : undefined);
  return section ? withText(section, text) : text;
}
export const formatDatePattern = (serial: number, pattern: string) => dateText(serial, sections(pattern)[0]);
