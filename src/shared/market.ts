import { type TemplateKind, TEMPLATE_KINDS, TEMPLATE_KIND_IDS, templateShareUri } from './templates.ts';

// The template marketplace (worker/market.ts, client/market/): what the server
// and the browser both need to know. What's in it is people's own public
// template records; the server only keeps an index of them.

export const MARKET_PATH = '/app/marketplace';
export const MARKET_API = '/api/market';
export const MARKET_PAGE = 24;

// A like is a public record on the account of whoever likes a template, so
// other apps (and link indexes such as Constellation) can count them too.
export const LIKE_COLLECTION = 'cc.coffeencode.drive.templateLike';
// One for each template: the key comes from the template's address, so liking
// twice writes the same record.
export async function likeKey(uri: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uri)));
  return [...hash.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const MARKET_SORTS = { popular: 'Popular', new: 'Newest', liked: 'Most liked', used: 'Most used' } as const;
export type MarketSort = keyof typeof MARKET_SORTS;
export const isSort = (value: unknown): value is MarketSort => typeof value === 'string' && Object.hasOwn(MARKET_SORTS, value);

export type MarketTemplate = {
  uri: string;
  kind: TemplateKind;
  did: string;
  rkey: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  likes: number;
  uses: number;
};
// `tags`: the most used ones, only with the first page.
export type MarketList = { templates: MarketTemplate[]; more: boolean; tags?: string[] };
export type MarketHidden = { templates: MarketTemplate[]; authors: string[] };

export type MarketQuery = { q: string; kind?: TemplateKind; category: string; tag: string; by: string; sort: MarketSort };

const DID = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]{1,253})$/;
const RKEY = /^[a-zA-Z0-9._~:-]{1,512}$/;
export const isDid = (value: unknown): value is string => typeof value === 'string' && DID.test(value);

// Which record an at:// address names, if it's one the marketplace is about.
export function parseMarketUri(uri: unknown): { did: string; rkey: string; collection: string; kind?: TemplateKind } | undefined {
  const [, did, collection, rkey] = (typeof uri === 'string' && uri.match(/^at:\/\/([^/]+)\/([^/]+)\/([^/]+)$/)) || [];
  if (!isDid(did) || !RKEY.test(rkey)) return undefined;
  const kind = TEMPLATE_KIND_IDS.find((id) => TEMPLATE_KINDS[id].shareCollection === collection);
  return kind || collection === LIKE_COLLECTION ? { did, rkey, collection, kind } : undefined;
}
export const parseTemplate = (uri: unknown) => {
  const found = parseMarketUri(uri);
  return found?.kind ? { ...found, kind: found.kind, uri: templateShareUri(found.kind, found.did, found.rkey) } : undefined;
};
