import { l } from '@atproto/lex';
import { MEMBERSHIP_COLLECTION, membersFrom, POLICY_COLLECTION, ROSTER_SPACE, SPACE_INDEX_COLLECTION } from './atmosphere.ts';
import type { Member } from './groups.ts';

// Reading who's in an Atmosphere Group from its spaces. `Reader` is what both
// SpaceClient (the page) and SpaceReader (the live editing server) can do.

type Page = { records?: Array<{ rkey?: string; uri?: string; value?: unknown }>; cursor?: string };
export type Reader = { listRecords: (options: never) => Promise<{ body: unknown }> };
export type Listed = { rkey: string; value: Record<string, unknown> };

// Only as much of the members space as is read here. Its lexicon is the
// group's, not ours, so there's nothing generated for it.
const anything = l.object({});
const record = (id: string) => l.record('any', id as `${string}.${string}.${string}`, anything);
export const rosterType = l.space('literal:self', ROSTER_SPACE, [record(MEMBERSHIP_COLLECTION), record(SPACE_INDEX_COLLECTION)]);

// A group could be enormous, or its host could go on for ever.
const MOST = 5000;

export async function listAll(space: Reader, repo: string, collection: string, most = MOST): Promise<Listed[]> {
  const found: Listed[] = [];
  let cursor: string | undefined;
  do {
    const { body } = await space.listRecords({ repo, collection, limit: 100, ...(cursor ? { cursor } : {}) } as never);
    const page = body as Page;
    for (const { rkey, uri, value } of page.records ?? []) {
      const key = rkey ?? uri?.split('/').pop();
      if (key && value && typeof value === 'object') found.push({ rkey: key, value: value as Record<string, unknown> });
    }
    cursor = page.records?.length && page.cursor !== cursor ? page.cursor : undefined;
    if (found.length > most) throw new Error('This group has too many people for AT Drive.');
  } while (cursor);
  return found;
}

export async function readMembers(roster: Reader, files: Reader, group: string, most?: number): Promise<Member[]> {
  const [memberships, policy] = await Promise.all([listAll(roster, group, MEMBERSHIP_COLLECTION, most), listAll(files, group, POLICY_COLLECTION)]);
  return membersFrom(memberships, policy.find(({ rkey }) => rkey === 'self')?.value);
}
