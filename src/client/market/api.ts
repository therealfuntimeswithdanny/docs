import type { OAuthSession } from '@atproto/oauth-client-browser';
import { MARKET_API, MARKET_PAGE, type MarketHidden, type MarketList, type MarketQuery, type MarketTemplate } from '../../shared/market.ts';
import { liveCall } from '../live/api.ts';

// Talking to the marketplace's server (src/worker/market.ts).

const json = async <T>(response: Response): Promise<T> => {
  if (!response.ok) throw new Error(response.status === 503 ? 'The marketplace isn\'t set up on this site.' : `The marketplace isn't available right now (${response.status}). Try again in a moment.`);
  return await response.json() as T;
};

export const queryOf = ({ q, kind, category, tag, by, sort }: MarketQuery) => new URLSearchParams(
  Object.entries({ q, kind: kind ?? '', category, tag, by, sort: sort === 'popular' ? '' : sort }).filter(([, value]) => value),
);
export const listTemplates = async (query: MarketQuery, page: number, signal?: AbortSignal) => {
  const params = queryOf(query);
  if (page) params.set('offset', String(page * MARKET_PAGE));
  return json<MarketList>(await fetch(`${MARKET_API}/templates?${params}`, { signal }));
};
export const templateNumbers = async (uri: string) => json<MarketTemplate>(await fetch(`${MARKET_API}/template?${new URLSearchParams({ uri })}`));

// Says that a public template or a like of ours was written or deleted. Without
// this it's in the marketplace a few minutes later, so a failure is no matter.
export async function tellMarket(uri: string): Promise<void> {
  try {
    await fetch(`${MARKET_API}/refresh`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uri }) });
  } catch { /* the live feed has it too */ }
}

// Counts one more use. The page is usually about to go to the new file, which
// this never holds up for long, nor stops.
const COUNT_MS = 1500;
export const countUse = (session: OAuthSession, uri: string): Promise<unknown> => Promise.race([
  liveCall(session, 'PUT', `${MARKET_API}/uses`, { uri }).catch(() => undefined),
  new Promise((resolve) => { window.setTimeout(resolve, COUNT_MS); }),
]);

// For whoever runs the site. Nothing back: this account doesn't.
export async function hiddenTemplates(session: OAuthSession): Promise<MarketHidden | undefined> {
  const response = await liveCall(session, 'GET', `${MARKET_API}/hidden`);
  return response.status === 404 ? undefined : json<MarketHidden>(response);
}
export const setHidden = async (session: OAuthSession, target: string, hidden: boolean) => {
  await json(await liveCall(session, hidden ? 'PUT' : 'DELETE', `${MARKET_API}/hidden`, { target }));
};
