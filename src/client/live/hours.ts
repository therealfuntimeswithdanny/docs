import { monthAfter } from '../../shared/live.ts';

// Hours used, as Settings and the admin page show them. Rounded down, so it
// only says "6 of 6" once they're used up.
export function hoursOf(seconds: number): string {
  const hours = Math.floor(seconds / 360) / 10;
  return seconds > 0 && !hours ? 'under 0.1' : hours.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

export const share = (seconds: number, hours: number) => (hours ? Math.min(1, seconds / (hours * 3600)) : 1);

// Months are in UTC here, or in the Americas it'd say the last of the month.
export const resetDay = (month: string) => monthAfter(month).toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' });
