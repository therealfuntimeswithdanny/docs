import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { finishConnecting } from '../src/client/groups/connecting.ts';
import { type Connecting, connectingFrom, connectingPath, membersFrom, policyFor, rosterSpace, spaceKeyIn } from '../src/shared/atmosphere.ts';
import { groupFrom, roleOf } from '../src/shared/groups.ts';
import { listAll, readMembers } from '../src/shared/roster.ts';

const did = (letter: string) => `did:plc:${letter.repeat(24)}`;
const [GROUP, ANN, BOB, CAT] = ['g', 'a', 'b', 'c'].map(did);
const TYPE = 'cc.coffeencode.drive.groupSpace';
const member = (rkey: string, ...roles: unknown[]) => ({ rkey, value: { roles } });
const people = [member(ANN, 'member', 'admin'), member(BOB, 'member'), member(CAT, 'waiting')];

test('who may do what comes from the group\'s roles and what it lets them do here', () => {
  assert.deepEqual(membersFrom(people, { policy: policyFor('everyone') }), [{ did: ANN, role: 'editor' }, { did: BOB, role: 'editor' }]);
  assert.deepEqual(membersFrom(people, { policy: policyFor('admins') }), [{ did: ANN, role: 'editor' }, { did: BOB, role: 'viewer' }]);
});

test('anything unexpected in a group lets nobody in', () => {
  for (const policy of [undefined, {}, { policy: { $type: 'com.atproto.memberspace.policy' } }, { policy: { $type: 'org.atgrp.policy' } }, { policy: { $type: 'org.atgrp.policy', grants: [null, { role: 'member', read: 'yes' }, { role: 'admin', write: true }] } }]) {
    assert.deepEqual(membersFrom(people, policy), []);
  }
  assert.deepEqual(membersFrom([member('nobody', 'admin'), { rkey: ANN, value: { roles: 'admin' } }, member(BOB, 7)], { policy: policyFor('everyone') }), []);
});

test('the group itself is not a person in it, and its record says it is one of these', () => {
  const group = { ...groupFrom({ name: 'Crew', members: [], atmosphere: true }), members: membersFrom(people, { policy: policyFor('admins') }) };
  assert.equal(group.atmosphere, true);
  assert.equal(roleOf(group, GROUP, ANN), 'editor');
  assert.equal(roleOf(group, GROUP, BOB), 'viewer');
  assert.equal(roleOf(group, GROUP, CAT), undefined);
  assert.equal(groupFrom({ name: 'Crew', members: [] }).atmosphere, undefined);
});

test('everyone finds the same space, and only one of this kind in this group', () => {
  const space = (key: string, day: number, owner = GROUP, type = TYPE) => ({ rkey: key, value: { space: `at:space/${owner}/${type}/${key}`, createdAt: `2026-01-0${day}T00:00:00.000Z` } });
  assert.equal(spaceKeyIn([space('newer', 3), space('first', 2), space('theirs', 1, ANN), space('other', 1, GROUP, 'org.atgrp.meta')], GROUP, TYPE), 'first');
  assert.equal(spaceKeyIn([space('a/b', 1)], GROUP, TYPE), undefined);
  assert.equal(spaceKeyIn([], GROUP, TYPE), undefined);
});

test('a long list is read to its end, and an endless one is given up on', async () => {
  const pages = (count: number) => ({ listRecords: async ({ cursor }: { cursor?: string }) => {
    const n = Number(cursor ?? 0);
    return { body: { records: Array.from({ length: 100 }, (_, i) => ({ uri: `at://x/y/did:plc:${n}-${i}`, value: { roles: ['member'] } })), ...(n + 1 < count ? { cursor: String(n + 1) } : {}) } };
  } });
  assert.equal((await listAll(pages(3) as never, GROUP, 'org.atgrp.membership')).length, 300);
  await assert.rejects(listAll(pages(Infinity) as never, GROUP, 'org.atgrp.membership'), /too many people/);
  const files = { listRecords: async () => ({ body: { records: [{ rkey: 'self', value: { policy: policyFor('admins') } }] } }) };
  assert.equal((await readMembers(pages(1) as never, files as never, GROUP)).length, 100);
});

const asked: Connecting = { group: GROUP, person: ANN, name: 'Lighthouse & crew', editors: 'everyone' };

test('what a sign-in as a group is for comes back with it', () => {
  assert.deepEqual(connectingFrom(connectingPath(asked)), asked);
  for (const path of [undefined, '/app/groups', '/app/groups?use=crew.example', connectingPath({ ...asked, group: 'https://evil.example' }), connectingPath({ ...asked, person: '' })]) assert.equal(connectingFrom(path), undefined);
  // Nothing but the word itself lets everyone edit.
  assert.equal(connectingFrom(connectingPath({ ...asked, editors: 'Everyone' as never }))?.editors, 'admins');
  assert.equal(connectingFrom(connectingPath({ ...asked, name: ' ' }))?.name, 'Group');
});

// The group's host and the live editing server, as a page sees them.
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
function world({ live = 200, refuse = '', as = GROUP } = {}) {
  const calls: Array<{ what: string; body?: any }> = [];
  globalThis.fetch = (async (path: string, init: RequestInit) => {
    calls.push({ what: path, body: JSON.parse(String(init.body)) });
    return Response.json({}, { status: live });
  }) as typeof fetch;
  const session = {
    did: as,
    fetchHandler: async (path: string, init?: RequestInit) => {
      const nsid = path.slice('/xrpc/'.length).split('?')[0];
      if (nsid.endsWith('getServiceAuth')) return Response.json({ token: 'signed' });
      calls.push({ what: nsid, body: JSON.parse(String(init!.body)) });
      return nsid.endsWith(refuse || 'none') ? Response.json({ error: 'Forbidden' }, { status: 403 }) : Response.json({});
    },
    signOut: async () => { calls.push({ what: 'signOut' }); },
  };
  const client = { restore: async (who: string) => ({ did: who }) };
  const back = { session, signedIn: true, returnTo: connectingPath(asked) };
  return { calls, names: () => calls.map(({ what }) => what.replace('com.atproto.space.', '').replace(/^\/api\/live\/.*\//, 'live ')), finish: (result: object = back) => finishConnecting(client as never, result as never) };
}

test('setting a group up leaves the person signed in, and not the group', async () => {
  const { calls, names, finish } = world();
  const { session, returnTo, notice } = await finish();
  assert.equal(session?.did, ANN);
  assert.equal(notice, undefined);
  assert.deepEqual(names(), ['createSpace', 'live editors', 'putRecord', 'signOut']);
  const [made, told, put] = calls.map(({ body }) => body);
  assert.equal(returnTo, `/app/groups/${GROUP}/${made.skey}`);
  assert.equal(made.spaceType, TYPE);
  assert.deepEqual(told, { editors: 'everyone' });
  const group = groupFrom(put.record);
  assert.equal(group.name, 'Lighthouse & crew');
  assert.equal(group.atmosphere, true);
  assert.equal(group.live?.keys.length, 1);
  assert.deepEqual(membersFrom(people, { policy: made.policy }).map(({ role }) => role), ['editor', 'editor']);
});

test('a group is set up where there is no live editing', async () => {
  const { finish } = world({ live: 503 });
  assert.equal((await finish()).notice, undefined);
});

test('a set-up that fails takes the space away, and says why', async () => {
  for (const [options, calls] of [
    [{ live: 500 }, ['createSpace', 'live editors', 'deleteSpace', 'signOut']],
    [{ refuse: 'putRecord' }, ['createSpace', 'live editors', 'putRecord', 'deleteSpace', 'signOut']],
    [{ refuse: 'createSpace' }, ['createSpace', 'signOut']],
  ] as const) {
    const { names, finish } = world(options);
    const { session, returnTo, notice } = await finish();
    assert.equal(session?.did, ANN);
    assert.equal(returnTo, '/app/groups');
    assert.match(notice!, /^The group couldn't be set up\. /);
    assert.deepEqual(names(), calls);
  }
});

test('coming back as someone else makes nothing', async () => {
  const other = world({ as: BOB });
  assert.match((await other.finish()).notice!, /different group/);
  assert.deepEqual(other.names(), ['signOut']);
  // As themselves: that sign-in isn't ended.
  const self = world({ as: ANN });
  assert.match((await self.finish()).notice!, /different group/);
  assert.deepEqual(self.names(), []);
});

test('changing your mind goes back to your groups, and other sign-ins are left alone', async () => {
  const { calls, finish } = world();
  const before = { did: ANN };
  assert.deepEqual(await finish({ session: before, returnTo: connectingPath(asked) }), { session: before, returnTo: '/app/groups' });
  const ordinary = { session: before, signedIn: true, returnTo: '/app' };
  assert.equal(await finish(ordinary), ordinary);
  assert.deepEqual(calls, []);
});

test('the list of people is asked for by its own name', () => {
  assert.equal(rosterSpace(GROUP), `at:space/${GROUP}/org.atgrp.members/self`);
});
