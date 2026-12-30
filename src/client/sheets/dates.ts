import { readTime, timeText } from './engine.ts';
import type { Cell, CellStyle, DateLook } from './model.ts';

// Dates as people type them. 5/3/2026 is the 5th of March to most of the world
// and the 3rd of May to some, so what's typed is read once, in the order of
// whoever typed it, and kept as 2026-03-05: it's the same day for everyone who
// opens it. How it was written stays as the cell's look.

export type DateOrder = 'dmy' | 'mdy';

// The order dates have where someone is.
export function localOrder(locale?: string): DateOrder {
  try {
    const parts = new Intl.DateTimeFormat(locale).formatToParts(new Date(2026, 0, 31)).map(({ type }) => type);
    return parts.indexOf('month') < parts.indexOf('day') && parts.indexOf('year') > parts.indexOf('day') ? 'mdy' : 'dmy';
  } catch { return 'mdy'; }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthOf = (word: string) => { const w = word.toLowerCase().replace(/\.$/, ''); return w === 'sept' ? 9 : (MONTHS.indexOf(w) + 1 || FULL.indexOf(w) + 1); };
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
// Two figures for the year only with slashes: 1.2.26 is as likely a version.
const SLASHED = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/;
const DOTTED = /^(\d{1,2})([.-])(\d{1,2})\2(\d{4})$/;
const DAY_FIRST = new RegExp(`^${DAY}[ -]([a-z]{3,9}\\.?)[ ,-]\\s*(\\d{4})$`, 'i');
const MONTH_FIRST = new RegExp(`^([a-z]{3,9}\\.?) ${DAY},? (\\d{4})$`, 'i');

const numbersIn = (day: string) => {
  const m = SLASHED.exec(day);
  if (m) return { a: Number(m[1]), b: Number(m[2]), year: m[3].length === 4 ? Number(m[3]) : Number(m[3]) + (Number(m[3]) < 50 ? 2000 : 1900) };
  const d = DOTTED.exec(day);
  return d ? { a: Number(d[1]), b: Number(d[3]), year: Number(d[4]) } : undefined;
};
// The time after a date, if there's one.
const split = (text: string): [string, string] => {
  const m = /^(.*\d{4}|\S+)(?:,?\s+|T)(\d{1,2}(?::\d{2}){0,2}\s*(?:[ap]\.?m\.?)?)$/i.exec(text);
  return m && /[:ap]/i.test(m[2]) ? [m[1], m[2]] : [text, ''];
};

export type TypedDate = { v: string; date: DateLook };
export function typedDate(raw: string, order: DateOrder): TypedDate | undefined {
  const text = raw.trim();
  if (!/^[\da-z]/i.test(text) || text.length > 40) return undefined;
  const [day, time] = split(text);
  const clock = time ? readTime(time) : undefined;
  if (time && (clock === undefined || clock < 0 || clock >= 1)) return undefined;
  const made = (year: number, month: number, date: number, look: DateLook): TypedDate | undefined => {
    const at = new Date(Date.UTC(year, month - 1, date));
    if (month < 1 || month > 12 || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== date) return undefined;
    return { v: `${at.toISOString().slice(0, 10)}${clock === undefined ? '' : ` ${timeText(clock).padStart(5, '0')}`}`, date: look };
  };
  const numbers = numbersIn(day);
  if (numbers) {
    const { a, b, year } = numbers;
    // Read the other way around when it can't be a date in theirs.
    const [first, second] = [made(year, b, a, order), made(year, a, b, order)];
    return order === 'dmy' ? first ?? second : second ?? first;
  }
  let m = DAY_FIRST.exec(day);
  if (m) return made(Number(m[3]), monthOf(m[2]), Number(m[1]), 'long');
  m = MONTH_FIRST.exec(day);
  return m ? made(Number(m[3]), monthOf(m[1]), Number(m[2]), 'long') : undefined;
}

// The order a list of dates is in, going by those that can only be one:
// 25/12/2026 says the ones beside it start with the day too.
export function orderOf(values: string[], usual: DateOrder): DateOrder {
  let [days, months] = [0, 0];
  for (const value of values) {
    const found = numbersIn(split(value.trim())[0]);
    if (!found) continue;
    if (found.a > 12 && found.b <= 12) days += 1;
    if (found.b > 12 && found.a <= 12) months += 1;
  }
  return days && !months ? 'dmy' : months && !days ? 'mdy' : usual;
}

// A cell with what was typed into it, as text it's kept as.
export function withDate(v: string, style: CellStyle | undefined, order: DateOrder): Cell {
  const found = style?.fmt === 'text' ? undefined : typedDate(v, order);
  if (!found) return { v, ...(style ? { s: style } : {}) };
  const looks = style?.date || (style?.fmt && style.fmt !== 'date' && style.fmt !== 'datetime') ? style : { ...style, date: found.date };
  return { v: found.v, s: looks };
}

// Rows from a file or the clipboard, a column at a time.
export function datesInRows(rows: string[][], usual: DateOrder): (row: number, col: number, style?: CellStyle) => Cell {
  const orders: DateOrder[] = [];
  return (row, col, style) => {
    orders[col] ??= orderOf(rows.map((cells) => cells[col] ?? ''), usual);
    return withDate(rows[row][col], style, orders[col]);
  };
}
