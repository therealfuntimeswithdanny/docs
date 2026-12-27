import { type Group, MAX_MEMBERS, type Member, type Role } from '../../shared/groups.ts';
import { changeKey, prepareLive, tellLive } from '../live/manage.ts';
import { notifyPerson, takeBackNotice } from '../notices/send.ts';
import { GroupError, type GroupSpace } from './spaces.ts';
import type { GroupStore } from './store.ts';

// Adding, changing and removing people: for a group, and for a document shared
// with them one by one. Only for whoever made it.

export async function didOf(typed: string): Promise<{ did: string; handle: string }> {
  const handle = typed.trim().replace(/^@/, '').toLowerCase();
  const response = await fetch(`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`);
  const did = response.ok ? (await response.json() as { did?: string }).did : undefined;
  if (!did) throw new GroupError(`No account found for @${handle}.`);
  return { did, handle };
}

const without = (did: string) => (members: Member[]) => members.filter((m) => m.did !== did);

export type People = ReturnType<typeof peopleIn>;

// `hold`: keeps the page's own saves waiting while someone's copies are taken
// over, after saving what it has.
export function peopleIn(space: GroupSpace, shared: GroupStore, hold: (work: () => Promise<void>) => Promise<void> = (work) => work()) {
  // Editing together, if you have it. Changes to people wait for it.
  let ready: Promise<void> | undefined;
  const prepare = () => { ready ??= prepareLive(space).catch(() => { ready = undefined; }); return ready; };
  // Tells the live editing server who is in it once this change is made.
  const tell = async (change: (members: Member[]) => Member[]) => {
    await prepare();
    const group = await space.group();
    return tellLive(space, group, change(group.members));
  };
  return {
    prepare,
    // `told`: they have a notification about it.
    async add(did: string, role: Role): Promise<{ group: Group; told: boolean }> {
      const group = await space.group();
      if (did === space.owner) throw new GroupError('That\'s you.');
      if (group.members.length >= MAX_MEMBERS) throw new GroupError(`It can't be shared with more than ${MAX_MEMBERS} people.`);
      await space.putMember(did, role);
      // Their first person: there's a key to make, and someone to tell about.
      // After what it was told before, not at the same time.
      await ready;
      ready = undefined;
      await prepare();
      const told = !group.members.some((m) => m.did === did) && await notifyPerson(space.session, space.what, space.key, did);
      return { group: await space.group(), told };
    },
    async setRole(did: string, role: Role): Promise<Group> {
      // Out of any document they're editing before their copies are taken over.
      if (role === 'viewer') {
        await tell((members) => members.map((m) => (m.did === did ? { ...m, role } : m)));
        await hold(() => shared.adopt(did));
      }
      await space.putMember(did, role);
      if (role === 'editor') await tell((members) => members);
      return space.group();
    },
    // `shut`: whether anything they still have open has stopped too.
    async remove({ did, role }: Member): Promise<{ group: Group; shut: boolean }> {
      const told = await tell(without(did));
      if (role === 'editor') await hold(() => shared.adopt(did));
      await space.removeMember(did);
      await changeKey(space);
      await takeBackNotice(space.session, space.key, did);
      return { group: await space.group(), shut: told || await tell(without(did)) };
    },
  };
}
