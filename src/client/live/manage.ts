import { type Group, type Member } from '../../shared/groups.ts';
import { livePath, newKey, withNewKey } from '../../shared/live.ts';
import { featureOn } from '../features.ts';
import type { GroupSpace } from '../groups/spaces.ts';
import { liveApproved, liveCall, sendMembers } from './api.ts';

// What a group's creator does for live editing: makes the key and tells the
// server who's in the group. Nothing here happens for a creator without it.

// On opening your group. Makes the key the first time, if it's turned on in
// Settings. A group that has one keeps it when that's turned off, so the server
// still has to be told who's in it.
export async function prepareLive(space: GroupSpace): Promise<void> {
  const group = await space.group();
  if (!group.live && !featureOn('liveEditing')) return;
  if (!await liveApproved(space.session)) return;
  if (!group.live) await space.writeGroup({ ...group, live: { keys: [newKey()] } });
  await sendMembers(space.session, space.key, group.members);
}

// Tells the server first when someone is losing access, so they're out before
// anything else happens. A group that never had live editing has nothing to
// tell. Returns whether the server knows.
export async function tellLive(space: GroupSpace, group: Group, members: Member[]): Promise<boolean> {
  if (!group.live) return true;
  try { await sendMembers(space.session, space.key, members); return true; } catch { return false; }
}

// Whoever left could still know the old one.
export async function changeKey(space: GroupSpace): Promise<void> {
  const group = await space.group();
  if (group.live) await space.writeGroup({ ...group, live: { keys: withNewKey(group.live.keys) } });
}

export async function forgetLive(space: GroupSpace, group: Group): Promise<void> {
  if (group.live) await liveCall(space.session, 'DELETE', livePath(space.owner, space.key)).catch(() => { /* nobody can join without the group */ });
}
