import config from '../../../app.config.json' with { type: 'json' };
import type { IconStyle } from '../../shared/icons.ts';
import { iconShape } from './kit.ts';

// Icon search, through Font Awesome's public API, and the icons used lately.

export type IconChoice = { name: string; style: IconStyle; label: string };

const QUERY = 'query($query: String!, $version: String!) { search(version: $version, query: $query, first: 100) { id label familyStylesByLicense { free { style } } } }';

export async function searchIcons(query: string, limit = 48): Promise<IconChoice[]> {
  const response = await fetch('https://api.fontawesome.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { query, version: config.fontAwesome.version } }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Icon search failed.');
  const payload = await response.json() as { data?: { search?: Array<{ id: string; label: string; familyStylesByLicense?: { free?: Array<{ style: string }> } }> } };
  if (!payload.data?.search) throw new Error('Icon search failed.');
  // Most results are Pro only, so ask for plenty and keep the free ones.
  const found = payload.data.search.flatMap((result): IconChoice[] => {
    const free = (result.familyStylesByLicense?.free || []).map((entry) => entry.style);
    const style = (['solid', 'regular', 'brands'] as const).find((name) => free.includes(name));
    return style ? [{ name: result.id, style, label: result.label }] : [];
  });
  const drawable = await Promise.all(found.map(async (icon) => Boolean(await iconShape(icon.name, icon.style))));
  // Names that are, or start with, what was typed go first.
  const typed = query.toLowerCase().replace(/\s+/g, '-');
  const rank = (icon: IconChoice) => (icon.name === typed ? 0 : icon.name.startsWith(typed) ? 1 : 2);
  return found.filter((_, index) => drawable[index]).sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}

const RECENT_KEY = 'docs:recent-icons';
const RECENT_MAX = 16;

export function recentIcons(): IconChoice[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') as IconChoice[];
    return list.filter((icon) => typeof icon?.name === 'string' && ['solid', 'regular', 'brands'].includes(icon.style)).slice(0, RECENT_MAX);
  } catch { return []; }
}

export function rememberIcon(icon: IconChoice) {
  const next = [icon, ...recentIcons().filter((other) => other.name !== icon.name)].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* best effort */ }
}
