import { asText, CellError, formatDatePattern, isFormula, numberText, parseDateText, timeText, type Hint, type Result } from './engine.ts';
import { clean, fixed } from './textFormat.ts';
import { currencyPlaces, datePattern, type Align, type Cell, type CellStyle, type DateLook, type NumberFormat } from './model.ts';

// How a computed value is shown in a cell: the person's number format wins;
// otherwise the hint from what they typed ($1,200, 15%, 2026-01-31) or from
// the formula (TODAY(), DATE()) decides.

export type Display = { text: string; align: Align; error?: string };

const group = (text: string) => {
  const [whole, frac] = text.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac !== undefined ? `.${frac}` : '');
};

export function formatNumber(n: number, fmt: NumberFormat, given?: number, cur?: string, look?: DateLook): string {
  const dp = given ?? (fmt === 'currency' ? currencyPlaces(cur) : undefined);
  // Rounded to nothing, it isn't below zero either.
  const minus = n < 0 && /[1-9]/.test(fixed(fmt === 'percent' ? n * 100 : n, dp ?? 2)) ? '-' : '';
  const size = Math.abs(n);
  switch (fmt) {
    case 'number': return minus + group(fixed(size, dp ?? 2));
    case 'currency': return `${minus}${cur ?? '$'}${group(fixed(size, dp ?? 2))}`;
    case 'percent': return `${minus}${fixed(size * 100, dp ?? 2)}%`;
    case 'date': return formatDatePattern(n, datePattern(look));
    case 'datetime': return formatDatePattern(n, `${datePattern(look)} hh:mm`);
    case 'time': return timeText(n);
    default:
      if (dp !== undefined) return minus + fixed(size, dp);
      return numberText(n);
  }
}

export function displayOf(result: Result, style?: CellStyle): Display {
  const { value } = result;
  if (value instanceof CellError) return { text: value.code, align: 'center', error: value.detail || value.code };
  if (value === null) return { text: '', align: style?.align || 'left' };
  if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE', align: style?.align || 'center' };
  if (typeof value === 'string') return { text: value, align: style?.align || 'left' };
  const hint: Hint | undefined = result.hint;
  const fmt = style?.fmt && style.fmt !== 'text' ? style.fmt : hint?.fmt || 'auto';
  const dp = style?.dp ?? (style?.fmt ? undefined : hint?.dp);
  return { text: formatNumber(value, fmt, dp, style?.cur ?? hint?.cur, style?.date ?? hint?.date), align: style?.align || 'right' };
}

// What a cell comes to, for pasting without its formula and its looks: all of
// the number rather than what's shown of it, and how numbers are written there.
export function valueOf({ value, hint }: Result, cell: Cell): Cell {
  const style = cell.s;
  if (style?.fmt === 'text') return { v: asText(cell.v) };
  const formula = isFormula(cell.v);
  const fmt = style?.fmt ?? (formula ? hint?.fmt : undefined);
  const dp = style?.dp ?? (formula && !style?.fmt ? hint?.dp : undefined);
  const cur = style?.cur ?? (formula ? hint?.cur : undefined);
  const date = style?.date ?? (formula ? hint?.date : undefined);
  const s: CellStyle = { ...(fmt ? { fmt } : {}), ...(dp !== undefined ? { dp } : {}), ...(cur ? { cur } : {}), ...(date ? { date } : {}) };
  if (!formula) return { v: cell.v, s };
  if (value === null) return { v: '' };
  if (value instanceof CellError) return { v: value.code };
  if (typeof value === 'boolean') return { v: value ? 'TRUE' : 'FALSE' };
  if (typeof value === 'string') return { v: asText(value) };
  if (fmt === 'date' || fmt === 'datetime') {
    // Written as a date, as long as that's all of it.
    const text = formatDatePattern(value, Number.isInteger(value) ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss');
    if (Math.abs(Number(parseDateText(text)?.value) - value) < 1e-9) return { v: text, s };
  }
  if (fmt === 'time' && Math.abs(Number(parseDateText(timeText(value))?.value) - value) < 1e-9) return { v: timeText(value), s };
  return { v: String(clean(value)), s };
}
