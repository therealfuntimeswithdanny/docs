import { Client } from '@atproto/lex';
import { SpaceClient } from '@atproto/lex-space';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { ROSTER_KEY, rosterSpace, SPACE_INDEX_COLLECTION, spaceKeyIn } from '../../shared/atmosphere.ts';
import { liveRosterPath } from '../../shared/live.ts';
import { listAll, rosterType } from '../../shared/roster.ts';
import { liveCall } from '../live/api.ts';
import { $spaceType } from '../lexicons/cc/coffeencode/drive/groupSpace.ts';
import { everyOnPage } from '../pageLife.ts';

// Atmosphere Groups, as the signed-in person sees them (shared/atmosphere.ts).

type Did = `did:${string}:${string}`;

// This sign-in can't read who's in these groups: it's asked for the first time
// someone uses one.
export class NeedsApproval extends Error {
  constructor() { super('To use Atmosphere Groups, let AT Drive see who\'s in the groups you\'re in.'); }
}

export const openRoster = (session: OAuthSession, group: string) =>
  SpaceClient.openSpace(rosterType, { authority: group as Did, skey: ROSTER_KEY }, { agent: new Client(session).agent });

const textOf = (error: unknown) => {
  const e = (error ?? {}) as { error?: unknown; message?: unknown };
  return `${String(e.error ?? '')} ${String(e.message ?? error)}`;
};
export const needsApproval = (error: unknown) => (/scope/i.test(textOf(error)) ? new NeedsApproval() : undefined);

// Where the group keeps its AT Drive files, if it has been set up.
export async function findFiles(session: OAuthSession, group: string): Promise<string | undefined> {
  try {
    return spaceKeyIn(await listAll(openRoster(session, group), group, SPACE_INDEX_COLLECTION), group, $spaceType);
  } catch (error) {
    const approval = needsApproval(error);
    if (approval) throw approval;
    if (/SpaceNotFound|NotAuthorized|AccountNotAuthorized|SpaceDeleted/i.test(textOf(error))) {
      throw new Error('That isn\'t an Atmosphere Group you\'re in. Join it where the group lives, then try again.');
    }
    throw error;
  }
}

// The group's page on its host, where its people are managed.
export async function hostPage(group: string): Promise<string | undefined> {
  try {
    const url = group.startsWith('did:plc:') ? `https://plc.directory/${group}` : `https://${group.slice('did:web:'.length)}/.well-known/did.json`;
    const doc = await (await fetch(url)).json() as { alsoKnownAs?: string[]; service?: Array<{ id?: string; serviceEndpoint?: unknown }> };
    const at = doc.service?.find(({ id }) => id?.endsWith('#atproto_pds'))?.serviceEndpoint;
    if (typeof at !== 'string' || !at.startsWith('https://')) return undefined;
    const handle = doc.alsoKnownAs?.find((name) => name.startsWith('at://'))?.slice('at://'.length);
    return new URL(handle ? `/g/${encodeURIComponent(handle)}` : '/', at).href;
  } catch { return undefined; }
}

// Lets the live editing server see who's in the group now. It reads that from
// the group itself, with a pass for the list of members alone: never one for
// the files, which also hold the key to what people send each other.
export async function tellRoster(session: OAuthSession, group: string, key: string): Promise<void> {
  const given = await session.fetchHandler(`/xrpc/com.atproto.space.getDelegationToken?${new URLSearchParams({ space: rosterSpace(group) })}`);
  const { token } = await given.json().catch(() => ({})) as { token?: string };
  if (!given.ok || !token) throw new Error('Your account\'s host didn\'t give a pass for the group.');
  const response = await liveCall(session, 'PUT', liveRosterPath(group, key), { pass: token });
  if (!response.ok) throw new Error(`The live editing server couldn't read who's in the group (${response.status}).`);
}
const AGAIN_MS = 5 * 60_000;
// And again while a file is open, so someone taken out of the group meanwhile
// stops getting changes.
export function keepTelling(session: OAuthSession, group: string, key: string): void {
  everyOnPage(() => { void tellRoster(session, group, key).catch(() => { /* next time */ }); }, AGAIN_MS);
}
