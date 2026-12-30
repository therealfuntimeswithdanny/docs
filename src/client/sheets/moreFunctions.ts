import { type Args, CellError, type Fn, Matrix, type Scalar } from './engine.ts';
import { dateToSerial, serialToDate } from './textFormat.ts';

// Functions for dates, ranking, statistics and money, beside those every
// spreadsheet starts with (engine.ts).

const fail = (code: string, detail: string) => new CellError(code, detail);
const bad = (detail = 'The number is not valid') => fail('#NUM!', detail);

export function moreFunctions({ num, whole, str, scalar, matrix, numbers, arity, conditional, compare, lookup }: Args): Record<string, Fn> {
  const one = (name: (x: number) => number): Fn => (a, ev) => { arity(a, 1); return name(num(a[0], ev)); };
  const day = (a: Parameters<Fn>[0][number] | undefined, ev: Parameters<Fn>[1]) => Math.floor(num(a, ev));
  const sorted = (a: Parameters<Fn>[0][number], ev: Parameters<Fn>[1]) => { const xs = numbers([a], ev).sort((x, y) => x - y); if (!xs.length) throw bad('There are no numbers'); return xs; };
  const monthEnd = (serial: number, months: number) => { const d = serialToDate(serial); return dateToSerial(d.getUTCFullYear(), d.getUTCMonth() + 2 + months, 0); };
  const isWeekend = (serial: number) => { const d = serialToDate(serial).getUTCDay(); return d === 0 || d === 6; };
  const holidays = (a: Parameters<Fn>[0][number] | undefined, ev: Parameters<Fn>[1]) => new Set(a ? numbers([a], ev).map(Math.floor) : []);
  // Far enough for any calendar, and not a wait.
  const near = (serial: number) => { if (Math.abs(serial) > 3_000_000) throw bad('That date is too far away'); return serial; };
  const percentile = (xs: number[], k: number) => {
    if (k < 0 || k > 1) throw bad();
    const at = k * (xs.length - 1);
    const low = Math.floor(at);
    return xs[low] + (at - low) * ((xs[low + 1] ?? xs[low]) - xs[low]);
  };
  const spread = (xs: number[]) => { if (!xs.length) throw fail('#DIV/0!', 'There are no numbers'); const m = xs.reduce((x, y) => x + y, 0) / xs.length; return xs.reduce((sum, x) => sum + (x - m) ** 2, 0) / xs.length; };
  const sample = (xs: number[]) => { if (xs.length < 2) throw fail('#DIV/0!', 'It takes two or more numbers'); return spread(xs) * xs.length / (xs.length - 1); };
  const most = (pick: (a: number, b: number) => number): Fn => (a, ev) => {
    if (a.length < 3 || a.length % 2 === 0) throw fail('#VALUE!', 'It takes a range, then pairs of ranges and criteria');
    const target = matrix(ev(a[0]));
    const pairs: Array<[Matrix, Scalar]> = [];
    for (let i = 1; i < a.length; i += 2) pairs.push([matrix(ev(a[i])), scalar(ev(a[i + 1]))]);
    if (pairs[0][0].height !== target.height || pairs[0][0].width !== target.width) throw fail('#VALUE!', 'The ranges must be the same size');
    const found = conditional(pairs, target).filter((v): v is number => typeof v === 'number');
    return found.length ? found.reduce(pick) : 0;
  };
  const weekOf = (serial: number, first: number) => {
    const start = dateToSerial(serialToDate(serial).getUTCFullYear(), 1, 1);
    return Math.floor((serial - start + (serialToDate(start).getUTCDay() - first + 7) % 7) / 7) + 1;
  };
  const isoWeek = (serial: number) => {
    // The week its Thursday is in.
    const thursday = serial + 4 - (serialToDate(serial).getUTCDay() || 7);
    return Math.floor((thursday - dateToSerial(serialToDate(thursday).getUTCFullYear(), 1, 1)) / 7) + 1;
  };
  const rank: Fn = (a, ev) => {
    arity(a, 2, 3);
    const value = num(a[0], ev), xs = numbers([a[1]], ev), up = num(a[2], ev, 0) !== 0;
    if (!xs.some((x) => compare(x, value) === 0)) throw fail('#N/A', 'The number isn\u2019t in the range');
    return xs.filter((x) => (up ? compare(x, value) < 0 : compare(x, value) > 0)).length + 1;
  };
  const mode: Fn = (a, ev) => {
    const seen = new Map<number, number>();
    let best: number | undefined;
    for (const x of numbers(a, ev)) { const n = (seen.get(x) ?? 0) + 1; seen.set(x, n); if (n > 1 && (best === undefined || n > seen.get(best)!)) best = x; }
    if (best === undefined) throw fail('#N/A', 'No number is there more than once');
    return best;
  };

  // --- Money: what's paid out is below zero, as in other spreadsheets ---
  const future = (rate: number, n: number, payment: number, now: number, start: number) => (rate === 0 ? -(now + payment * n) : -(now * (1 + rate) ** n + payment * (1 + rate * start) * ((1 + rate) ** n - 1) / rate));
  // Where a function crosses 0, near a guess.
  const solve = (at: (x: number) => number, guess: number): number => {
    let x = guess;
    for (let i = 0; i < 100; i += 1) {
      const y = at(x);
      const slope = (at(x + 1e-6) - at(x - 1e-6)) / 2e-6;
      const next = x - y / slope;
      if (!Number.isFinite(next)) break;
      if (Math.abs(next - x) < 1e-11) return next;
      x = next <= -1 ? (x - 1) / 2 : next;
    }
    // Then by halves, in the widest rates that make sense.
    let [low, high] = [-0.999999, 1];
    while (at(low) * at(high) > 0 && high < 1e6) high *= 4;
    if (!(at(low) * at(high) <= 0)) throw bad('No rate was found');
    for (let i = 0; i < 200; i += 1) { const mid = (low + high) / 2; if (at(low) * at(mid) <= 0) high = mid; else low = mid; }
    return (low + high) / 2;
  };
  const worth = (rate: number, flows: number[]) => flows.reduce((sum, x, i) => sum + x / (1 + rate) ** i, 0);
  const starts = (a: Parameters<Fn>[0][number] | undefined, ev: Parameters<Fn>[1]) => (num(a, ev, 0) ? 1 : 0);

  const list: Record<string, Fn> = {
    // Dates and times
    TIME: (a, ev) => { arity(a, 3); const t = whole(a[0], ev) * 3600 + whole(a[1], ev) * 60 + whole(a[2], ev); if (t < 0) throw bad(); return (t % 86_400) / 86_400; },
    SECOND: (a, ev) => { arity(a, 1); return serialToDate(num(a[0], ev)).getUTCSeconds(); },
    TIMEVALUE: (a, ev) => { arity(a, 1); const t = num(a[0], ev); return t - Math.floor(t); },
    EOMONTH: (a, ev) => { arity(a, 2); return monthEnd(day(a[0], ev), whole(a[1], ev)); },
    WEEKNUM: (a, ev) => { arity(a, 1, 2); const type = whole(a[1], ev, 1); if (type === 21) return isoWeek(day(a[0], ev)); if (type !== 1 && type !== 2) throw bad('The type is 1 (Sunday), 2 (Monday) or 21'); return weekOf(day(a[0], ev), type - 1); },
    ISOWEEKNUM: (a, ev) => { arity(a, 1); return isoWeek(day(a[0], ev)); },
    DATEDIF: (a, ev) => {
      arity(a, 3);
      const [from, to] = [day(a[0], ev), day(a[1], ev)];
      const unit = str(a[2], ev).toUpperCase();
      if (from > to) throw bad('The first date is after the second');
      const [x, y] = [serialToDate(from), serialToDate(to)];
      const months = (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + y.getUTCMonth() - x.getUTCMonth() - (y.getUTCDate() < x.getUTCDate() ? 1 : 0);
      // The same day of a month that's shorter is its last.
      const after = (n: number) => Math.min(dateToSerial(x.getUTCFullYear(), x.getUTCMonth() + 1 + n, x.getUTCDate()), monthEnd(from, n));
      switch (unit) {
        case 'D': return to - from;
        case 'M': return months;
        case 'Y': return Math.floor(months / 12);
        case 'YM': return months % 12;
        case 'MD': return to - after(months);
        case 'YD': return to - after(Math.floor(months / 12) * 12);
        default: throw bad('The unit is "D", "M", "Y", "YM", "MD" or "YD"');
      }
    },
    NETWORKDAYS: (a, ev) => {
      arity(a, 2, 3);
      const [from, to] = [near(day(a[0], ev)), near(day(a[1], ev))];
      const off = holidays(a[2], ev);
      let count = 0;
      for (let d = Math.min(from, to); d <= Math.max(from, to); d += 1) if (!isWeekend(d) && !off.has(d)) count += 1;
      return from > to ? -count : count;
    },
    WORKDAY: (a, ev) => {
      arity(a, 2, 3);
      let at = near(day(a[0], ev));
      const days = near(whole(a[1], ev));
      const off = holidays(a[2], ev);
      for (let left = Math.abs(days); left > 0;) { at += Math.sign(days); if (!isWeekend(at) && !off.has(at)) left -= 1; }
      return at;
    },
    // Conditions and lookups
    MAXIFS: most((x, y) => Math.max(x, y)),
    MINIFS: most((x, y) => Math.min(x, y)),
    CHOOSE: (a, ev) => { if (a.length < 2) throw fail('#VALUE!', 'It takes a number, then what to choose from'); const at = whole(a[0], ev); if (at < 1 || at >= a.length) throw fail('#VALUE!', 'There is no choice with that number'); return ev(a[at]); },
    LOOKUP: (a, ev) => {
      arity(a, 2, 3);
      const from = matrix(ev(a[1]));
      const across = from.width > from.height;
      const at = lookup(scalar(ev(a[0])), across ? from.rows[0] : from.column(0), 1);
      if (at < 0) throw fail('#N/A', 'Nothing that small is in the range');
      const to = a[2] ? matrix(ev(a[2])) : undefined;
      if (to) return (to.height === 1 ? to.rows[0][at] : to.column(0)[at]) ?? null;
      return across ? from.rows[from.height - 1][at] : from.column(from.width - 1)[at];
    },
    // Ranking and statistics
    LARGE: (a, ev) => { arity(a, 2); const xs = sorted(a[0], ev), k = whole(a[1], ev); if (k < 1 || k > xs.length) throw bad('There aren\u2019t that many numbers'); return xs[xs.length - k]; },
    SMALL: (a, ev) => { arity(a, 2); const xs = sorted(a[0], ev), k = whole(a[1], ev); if (k < 1 || k > xs.length) throw bad('There aren\u2019t that many numbers'); return xs[k - 1]; },
    RANK: rank, 'RANK.EQ': rank,
    PERCENTILE: (a, ev) => { arity(a, 2); return percentile(sorted(a[0], ev), num(a[1], ev)); },
    QUARTILE: (a, ev) => { arity(a, 2); return percentile(sorted(a[0], ev), whole(a[1], ev) / 4); },
    MODE: mode, 'MODE.SNGL': mode,
    'STDEV.S': (a, ev) => Math.sqrt(sample(numbers(a, ev))),
    'STDEV.P': (a, ev) => Math.sqrt(spread(numbers(a, ev))),
    'VAR.S': (a, ev) => sample(numbers(a, ev)),
    'VAR.P': (a, ev) => spread(numbers(a, ev)),
    SUMSQ: (a, ev) => numbers(a, ev).reduce((sum, x) => sum + x * x, 0),
    // Money
    FV: (a, ev) => { arity(a, 3, 5); return future(num(a[0], ev), num(a[1], ev), num(a[2], ev), num(a[3], ev, 0), starts(a[4], ev)); },
    PV: (a, ev) => {
      arity(a, 3, 5);
      const [rate, n, payment, then, start] = [num(a[0], ev), num(a[1], ev), num(a[2], ev), num(a[3], ev, 0), starts(a[4], ev)];
      return rate === 0 ? -(then + payment * n) : -(then + payment * (1 + rate * start) * ((1 + rate) ** n - 1) / rate) / (1 + rate) ** n;
    },
    PMT: (a, ev) => {
      arity(a, 3, 5);
      const [rate, n, now, then, start] = [num(a[0], ev), num(a[1], ev), num(a[2], ev), num(a[3], ev, 0), starts(a[4], ev)];
      if (n === 0) throw bad('The number of payments can\u2019t be 0');
      return rate === 0 ? -(now + then) / n : -(now * (1 + rate) ** n + then) * rate / ((1 + rate * start) * ((1 + rate) ** n - 1));
    },
    NPER: (a, ev) => {
      arity(a, 3, 5);
      const [rate, payment, now, then, start] = [num(a[0], ev), num(a[1], ev), num(a[2], ev), num(a[3], ev, 0), starts(a[4], ev)];
      if (rate === 0) { if (!payment) throw bad(); return -(now + then) / payment; }
      const each = payment * (1 + rate * start);
      const n = Math.log((each - then * rate) / (each + now * rate)) / Math.log(1 + rate);
      if (!Number.isFinite(n)) throw bad('The payments never add up to it');
      return n;
    },
    RATE: (a, ev) => {
      arity(a, 3, 6);
      const [n, payment, now, then, start] = [num(a[0], ev), num(a[1], ev), num(a[2], ev), num(a[3], ev, 0), starts(a[4], ev)];
      return solve((rate) => future(Math.abs(rate) < 1e-12 ? 0 : rate, n, payment, now, start) - then, num(a[5], ev, 0.1));
    },
    NPV: (a, ev) => { if (a.length < 2) throw fail('#VALUE!', 'It takes a rate, then what comes in and goes out'); const rate = num(a[0], ev); if (rate === -1) throw fail('#DIV/0!', 'Division by zero'); return worth(rate, [0, ...numbers(a.slice(1), ev)]); },
    IRR: (a, ev) => {
      arity(a, 1, 2);
      const flows = numbers([a[0]], ev);
      if (!flows.some((x) => x > 0) || !flows.some((x) => x < 0)) throw bad('It takes amounts above and below zero');
      return solve((rate) => worth(rate, flows), num(a[1], ev, 0.1));
    },
    // Numbers
    QUOTIENT: (a, ev) => { arity(a, 2); const d = num(a[1], ev); if (d === 0) throw fail('#DIV/0!', 'Division by zero'); return Math.trunc(num(a[0], ev) / d); },
    MROUND: (a, ev) => { arity(a, 2); const n = num(a[0], ev), to = num(a[1], ev); if (n * to < 0) throw bad('Both must be above or below zero'); return to === 0 ? 0 : Number((Math.round(Number((n / to).toPrecision(15))) * to).toPrecision(15)); },
    EVEN: one((n) => Math.sign(n) * Math.ceil(Math.abs(n) / 2) * 2),
    ODD: one((n) => (n === 0 ? 1 : Math.sign(n) * (Math.ceil((Math.abs(n) - 1) / 2) * 2 + 1))),
    FACT: one((n) => { if (n < 0 || n > 170) throw bad(); let x = 1; for (let i = 2; i <= Math.trunc(n); i += 1) x *= i; return x; }),
    ISEVEN: (a, ev) => { arity(a, 1); return whole(a[0], ev) % 2 === 0; },
    ISODD: (a, ev) => { arity(a, 1); return whole(a[0], ev) % 2 !== 0; },
    SIN: one(Math.sin), COS: one(Math.cos), TAN: one(Math.tan), ASIN: one(Math.asin), ACOS: one(Math.acos), ATAN: one(Math.atan),
    ATAN2: (a, ev) => { arity(a, 2); const [x, y] = [num(a[0], ev), num(a[1], ev)]; if (!x && !y) throw fail('#DIV/0!', 'Division by zero'); return Math.atan2(y, x); },
    DEGREES: one((x) => x * 180 / Math.PI), RADIANS: one((x) => x * Math.PI / 180),
    // Text
    CHAR: (a, ev) => { arity(a, 1); const code = whole(a[0], ev); if (code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) throw fail('#VALUE!', 'There is no character with that number'); return String.fromCodePoint(code); },
    CODE: (a, ev) => { arity(a, 1); const text = str(a[0], ev); if (!text) throw fail('#VALUE!', 'There is no text'); return text.codePointAt(0)!; },
    CLEAN: (a, ev) => { arity(a, 1); return str(a[0], ev).replace(/[\u0000-\u001f]/g, ''); },
  };
  for (const [name, same] of [['STDEVP', 'STDEV.P'], ['VARP', 'VAR.P'], ['PERCENTILE.INC', 'PERCENTILE'], ['QUARTILE.INC', 'QUARTILE']]) list[name] = list[same];
  return list;
}
