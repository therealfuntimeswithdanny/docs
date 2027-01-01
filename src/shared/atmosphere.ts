import { GROUP_COLLECTION, type Member } from './groups.ts';

// Atmosphere Groups (https://atmospheregroups.org): a group that's an account
// of its own, on a group host, and works in many apps. AT Drive keeps files in
// one the way it does in its own groups, in a groupSpace, whose authority is
// then the group's account. Who's in it, and what they may do, is read from
// what the group publishes to its members. Shared by the page and the live
// editing server, apart from any network.

export const ROSTER_SPACE = 'org.atgrp.members';
export const ROSTER_KEY = 'self';
export const MEMBERSHIP_COLLECTION = 'org.atgrp.membership';
export const SPACE_INDEX_COLLECTION = 'org.atgrp.space';
export const POLICY_COLLECTION = 'com.atproto.space.policy';
export const GROUP_POLICY = 'org.atgrp.policy';

// Asked for only when someone uses one of these groups (app.config.json,
// "groupScope"), so that nobody else's sign-in depends on that space type being
// published somewhere their host can read it.
export const rosterSpace = (group: string) => `at:space/${group}/${ROSTER_SPACE}/${ROSTER_KEY}`;

type Listed = { rkey: string; value: Record<string, unknown> };
const list = (value: unknown) => (Array.isArray(value) ? value as unknown[] : []);

// Each member, by what their roles may do in this space. A role may do what its
// grant says; someone with several may do what any of them may. Someone whose
// roles can't read the space isn't in it.
export function membersFrom(memberships: Listed[], policy: unknown): Member[] {
  const rules = (policy as { policy?: { $type?: unknown; grants?: unknown } } | undefined)?.policy;
  if (rules?.$type !== GROUP_POLICY) return [];
  const [readers, writers] = [new Set<string>(), new Set<string>()];
  for (const grant of list(rules.grants) as Array<{ role?: unknown; read?: unknown; write?: unknown } | null>) {
    if (typeof grant?.role !== 'string' || grant.read !== true) continue;
    readers.add(grant.role);
    if (grant.write === true) writers.add(grant.role);
  }
  return memberships.flatMap(({ rkey, value }) => {
    const roles = list(value.roles).filter((role): role is string => typeof role === 'string');
    if (!rkey.startsWith('did:') || !roles.some((role) => readers.has(role))) return [];
    return [{ did: rkey, role: roles.some((role) => writers.has(role)) ? 'editor' as const : 'viewer' as const }];
  });
}

// The key of the group's space of this type, from its list of spaces. The
// oldest, if there are several, so that everyone finds the same one.
export function spaceKeyIn(index: Listed[], group: string, type: string): string | undefined {
  const start = `at:space/${group}/${type}/`;
  return index.filter(({ value }) => typeof value.space === 'string' && value.space.startsWith(start))
    .sort((a, b) => String(a.value.createdAt).localeCompare(String(b.value.createdAt)) || (a.rkey < b.rkey ? -1 : 1))
    .map(({ value }) => String(value.space).slice(start.length)).find((key) => /^[a-zA-Z0-9._~-]{1,200}$/.test(key));
}

// Who may change files in a group that's being set up. Everyone in it can read.
// `read` and `write` are for people as themselves. Writing as the group, which
// the record that names it needs, is a permission of its own, for admins.
const AS_GROUP = `space:cc.coffeencode.drive.groupSpace?collection=${GROUP_COLLECTION}&action=create&action=update`;
export type Editors = 'everyone' | 'admins';
export const policyFor = (editors: Editors) => ({
  $type: GROUP_POLICY,
  grants: [{ role: 'admin', read: true, write: true, permissions: [AS_GROUP] }, { role: 'member', read: true, write: editors === 'everyone' }],
});

// Setting a group up means signing in as the group for a moment. What for is
// kept in where that sign-in comes back to.
export type Connecting = { group: string; person: string; name: string; editors: Editors };
const CONNECT = '/app/groups?';
const DID = /^did:[a-z]+:[a-zA-Z0-9._:%-]+$/;
export const connectingPath = ({ group, person, name, editors }: Connecting) => `${CONNECT}${new URLSearchParams({ connect: group, for: person, name, editors })}`;
export function connectingFrom(path: string | undefined): Connecting | undefined {
  if (!path?.startsWith(CONNECT)) return undefined;
  const params = new URLSearchParams(path.slice(CONNECT.length));
  const [group, person] = [params.get('connect') ?? '', params.get('for') ?? ''];
  if (!DID.test(group) || !DID.test(person)) return undefined;
  return { group, person, name: (params.get('name') ?? '').trim().slice(0, 80) || 'Group', editors: params.get('editors') === 'everyone' ? 'everyone' : 'admins' };
}
