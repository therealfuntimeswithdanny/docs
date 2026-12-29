import { CellError, formatDatePattern, numberText, type Hint, type Result } from './engine.ts';
import { fixed } from './textFormat.ts';
import type { Align, CellStyle, NumberFormat } from './model.ts';

// How a computed value is shown in a cell: the person's number format wins;
// otherwise the hint from what they typed ($1,200, 15%, 2026-01-31) or from
// the formula (TODAY(), DATE()) decides.

export type Display = { text: string; align: Align; error?: string };

const group = (text: string) => {
  const [whole, frac] = text.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac !== undefined ? `.${frac}` : '');
};

export function formatNumber(n: number, fmt: NumberFormat, dp?: number): string {
  // Rounded to nothing, it isn't below zero either.
  const minus = n < 0 && /[1-9]/.test(fixed(fmt === 'percent' ? n * 100 : n, dp ?? 2)) ? '-' : '';
  const size = Math.abs(n);
  switch (fmt) {
    case 'number': return minus + group(fixed(size, dp ?? 2));
    case 'currency': return `${minus}$${group(fixed(size, dp ?? 2))}`;
    case 'percent': return `${minus}${fixed(size * 100, dp ?? 2)}%`;
    case 'date': return formatDatePattern(n, 'yyyy-mm-dd');
    case 'datetime': return formatDatePattern(n, 'yyyy-mm-dd hh:mm');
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
  return { text: formatNumber(value, fmt, dp), align: style?.align || 'right' };
}
