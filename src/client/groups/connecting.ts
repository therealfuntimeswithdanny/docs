import type { OAuthSession } from '@atproto/oauth-client-browser';
import { type Connecting, connectingFrom, policyFor } from '../../shared/atmosphere.ts';
import { GROUP_COLLECTION, groupPath, GROUPS_PATH } from '../../shared/groups.ts';
import { liveEditorsPath, newKey } from '../../shared/live.ts';
import type { SignInResult } from '../finishSignIn.ts';
import { $spaceType } from '../lexicons/cc/coffeencode/drive/groupSpace.ts';
import { liveCall } from '../live/api.ts';
import { createTid } from '../tid.ts';

// Setting up an Atmosphere Group for AT Drive. Only the group's own account can
// make a space in it, so an admin signs in as the group, at its host. That
// sign-in makes the space and is given up at once: whoever was signed in stays
// signed in, and AT Drive never keeps a way to act as the group.

type Client = { restore: (did: string) => Promise<OAuthSession> };

async function call(session: OAuthSession, nsid: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await session.fetchHandler(`/xrpc/${nsid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (response.ok) return answer;
  if (response.status === 401 || response.status === 403 || /scope|Forbidden|NotAuthorized|NotAssignable/i.test(String(answer.error))) {
    throw new Error('Only someone who runs the group can set it up for AT Drive.');
  }
  throw new Error(String(answer.message || answer.error || `The group's host answered ${response.status}.`));
}

// Gives the new space's key.
export async function setUp(session: OAuthSession, { group, name, editors }: Connecting): Promise<string> {
  const skey = createTid();
  await call(session, 'com.atproto.space.createSpace', { spaceType: $spaceType, skey, policy: policyFor(editors) });
  const space = `at:space/${group}/${$spaceType}/${skey}`;
  const now = new Date().toISOString();
  try {
    // Signed by the group, so nobody else can say who may edit. Where live
    // editing is off (503), files are edited one person at a time.
    const told = await liveCall(session, 'PUT', liveEditorsPath(group, skey), { editors });
    if (!told.ok && told.status !== 503) throw new Error(`The live editing server answered ${told.status}. Try again in a moment.`);
    await call(session, 'com.atproto.space.putRecord', {
      space, repo: group, collection: GROUP_COLLECTION, rkey: 'self',
      // The key for editing together goes in now, as nobody here can add it later.
      record: { $type: GROUP_COLLECTION, name, members: [], atmosphere: true, live: { keys: [newKey()] }, createdAt: now, updatedAt: now },
    });
  } catch (error) {
    // Without that record nobody could open it, and it would be found again.
    await call(session, 'com.atproto.space.deleteSpace', { space }).catch(() => { /* said below */ });
    throw error;
  }
  return skey;
}

// What a sign-in that has just ended means for the page: nothing unless it was
// one to set up a group.
export async function finishConnecting(client: Client, result: SignInResult): Promise<SignInResult> {
  const asked = connectingFrom(result.returnTo);
  if (!asked) return result;
  // Cancelled, or it failed: still the person from before.
  if (!result.signedIn || !result.session) return { ...result, returnTo: GROUPS_PATH };
  const asGroup = result.session;
  let returnTo = GROUPS_PATH;
  let notice: string | undefined;
  try {
    if (asGroup.did !== asked.group) throw new Error('That was a different group from the one you picked.');
    returnTo = groupPath(asked.group, await setUp(asGroup, asked));
  } catch (error) {
    notice = `The group couldn't be set up. ${error instanceof Error ? error.message : String(error)}`;
  }
  // They approved it as themselves: that's not a sign-in to end.
  if (asGroup.did !== asked.person) await asGroup.signOut().catch(() => { /* it's forgotten here anyway */ });
  const session = await client.restore(asked.person);
  return { session, returnTo, ...(notice ? { notice } : {}) };
}
