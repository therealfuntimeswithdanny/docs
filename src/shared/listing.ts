type Rec = Record<string, unknown>;
const str = (value: unknown) => (typeof value === 'string' ? value : '');

// How a published template shows in the marketplace (shared/market.ts). Only its
// public record has this. One published before there was a marketplace has none
// of it, and is listed.
export const CATEGORIES = {
  work: 'Work', school: 'School', personal: 'Personal', planning: 'Planning', money: 'Money', events: 'Events', creative: 'Creative', community: 'Community',
} as const;
export const TAGS_MAX = 5;
export const TAG_LENGTH = 30;
export type Listing = { listed: boolean; category: string; tags: string[] };

export const cleanTags = (value: unknown): string[] => [...new Set((Array.isArray(value) ? value : [])
  .map((tag) => [...str(tag).replace(/[#\s]+/g, ' ').trim().toLowerCase()].slice(0, TAG_LENGTH).join('').trim())
  .filter(Boolean))].slice(0, TAGS_MAX);
export const listingFrom = (record: Rec): Listing => ({
  listed: record.unlisted !== true,
  category: Object.hasOwn(CATEGORIES, str(record.category)) ? str(record.category) : '',
  tags: cleanTags(record.tags),
});
// The same public record, listed another way.
export function withListing(record: Rec, listing: Listing): Rec {
  const { unlisted: _unlisted, category: _category, tags: _tags, ...rest } = record;
  const { listed, category, tags } = listingFrom({ unlisted: !listing.listed, category: listing.category, tags: listing.tags });
  return { ...rest, ...(listed ? {} : { unlisted: true }), ...(category ? { category } : {}), ...(tags.length ? { tags } : {}) };
}
