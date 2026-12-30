import { type Deck, deckFrom, slideText, slideTitle } from '../client/decks/model.ts';
import { hiddenCommentsOf, resolvePds } from './share.ts';

// Shared presentations: a public cc.coffeencode.drive.deckShare record in the
// owner's repo, played at /app/decks/{did}/{rkey}. The Worker uses this for
// link previews; the browser uses it to show the presentation.

export const DECK_COLLECTION = 'cc.coffeencode.drive.deck';
export const DECK_VERSION_COLLECTION = 'cc.coffeencode.drive.deckVersion';
export const DECK_SHARE_COLLECTION = 'cc.coffeencode.drive.deckShare';
export const SHARED_DECK_ROUTE = /^\/app\/decks\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~:-]{1,512})\/?$/;
export const sharedDeckPath = (did: string, rkey: string) => `/app/decks/${did}/${encodeURIComponent(rkey)}`;
export const deckShareUri = (did: string, rkey: string) => `at://${did}/${DECK_SHARE_COLLECTION}/${rkey}`;
export const deckPreviewImagePath = (did: string, rkey: string) => `/og/deck/${did}/${encodeURIComponent(rkey)}.png`;

export type SharedDeck = {
  did: string;
  rkey: string;
  pds: string;
  cid?: string;
  title: string;
  updatedAt?: string;
  // As it's stored: large ones are compressed (see deckFrom).
  deck: Record<string, unknown>;
  // As for a document (share.ts): whether people with the link may comment,
  // and the comments the owner removed.
  allowComments?: boolean;
  hiddenComments?: string[];
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');
export const UNTITLED_DECK = 'Untitled presentation';
export const deckTitle = (record: Record<string, unknown>) => str(record.title).trim() || UNTITLED_DECK;

// For link previews: the first slide's words after its title, then the titles
// of the slides after it.
export function deckDescription(contents: unknown, maxLength = 200): string {
  const { slides }: Deck = deckFrom(contents);
  const [first, ...rest] = slides.filter((slide) => !slide.hidden);
  if (!first) return '';
  const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
  const title = slideTitle(first);
  const parts = [clean(slideText(first).split('\n').filter((line) => clean(line) !== title).join(' ')), ...rest.slice(0, 6).map(slideTitle)].filter(Boolean);
  const text = parts.join(' · ');
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

export async function fetchSharedDeck(did: string, rkey: string, fetcher: typeof fetch = fetch): Promise<SharedDeck | undefined> {
  const pds = await resolvePds(did, fetcher);
  if (!pds) return undefined;
  const query = new URLSearchParams({ repo: did, collection: DECK_SHARE_COLLECTION, rkey });
  const response = await fetcher(`${pds}/xrpc/com.atproto.repo.getRecord?${query}`);
  if (!response.ok) return undefined;
  const body = await response.json() as { cid?: string; value?: Record<string, unknown> };
  const value = body.value;
  if (!value || typeof value.deck !== 'object' || !value.deck) return undefined;
  return { did, rkey, pds, cid: body.cid, title: deckTitle(value), updatedAt: str(value.updatedAt) || undefined, deck: value.deck as Record<string, unknown>, allowComments: value.allowComments === true, hiddenComments: hiddenCommentsOf(value.hiddenComments) };
}
