// A group from atmospheregroups.org: setting it up as the group, finding it
// again as someone else in it, and what its People tab offers.
import { ALICE, BOB, CAROL, db, finish, fromMenu, key, ok, open, origin, shot, step } from './harness.mjs';

const CREW = 'did:plc:crewcrewcrewcrewcrewcrew', MEMBERS = `at:space/${CREW}/org.atgrp.members/self`, GROUP_SPACE = 'cc.coffeencode.drive.groupSpace';
const on = (did, features) => db.space.set(key(did, 'cc.coffeencode.docs.settings', 'self'), { features, updatedAt: '2026-12-20T10:00:00.000Z' });
on(ALICE, ['groups', 'atmosphereGroups']);
on(BOB, ['groups', 'atmosphereGroups']);
on(CAROL, ['groups']);
const put = (space, collection, rkey, value) => db.group.set(`${space}|${CREW}|${collection}|${rkey}`, value);
put(MEMBERS, 'org.atgrp.membership', ALICE, { roles: ['member', 'admin'] });
put(MEMBERS, 'org.atgrp.membership', BOB, { roles: ['member'] });
// What a group's host does when a space is made in it: lists it, and says in it who may do what.
const madeBy = (space, policy) => {
  put(MEMBERS, 'org.atgrp.space', '3crewspace', { space, createdAt: '2026-12-21T00:00:00.000Z' });
  put(space, 'com.atproto.space.policy', 'self', { policy });
};

const [alice, bob, carol] = [await open(ALICE), await open(BOB), await open(CAROL)];
for (const page of [alice, bob]) {
  await page.context().route('https://public.api.bsky.app/**resolveHandle**', (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { did: CREW } }));
}
let policy;
await alice.context().route('**/com.atproto.space.createSpace', async (route) => {
  const body = route.request().postDataJSON();
  if (body.spaceType === GROUP_SPACE) { policy = body.policy; madeBy(`at:space/${CREW}/${GROUP_SPACE}/${body.skey}`, policy); }
  await route.continue();
});
const dialog = (page) => page.locator('dialog[open]').last();
const use = async (page) => {
  await page.goto(`${origin}/app/groups`);
  await page.getByText('not in any groups yet').waitFor();
  await page.click('[data-group-use]');
  await dialog(page).locator('input').fill('@Crew.example');
  await dialog(page).getByRole('button', { name: 'Continue' }).click();
};
const setUp = async () => {
  await dialog(alice).getByRole('button', { name: 'Only its admins' }).click();
  await dialog(alice).locator('input').fill('Lighthouse crew');
  await dialog(alice).getByRole('button', { name: 'Continue' }).click();
};
let group, file;

await step('the button is only there once the feature is on', async () => {
  await carol.goto(`${origin}/app/groups`);
  await carol.getByText('not in any groups yet').waitFor();
  ok(!await carol.locator('[data-group-use]').isVisible(), 'not for someone who has only Groups on');
});

await step('changing your mind at the group\'s host', async () => {
  await alice.goto(`${origin}/app/groups`);
  await alice.evaluate(() => localStorage.setItem('fake-cancel', '?state=x&error=access_denied'));
  await use(alice);
  await alice.getByText('isn\'t set up for AT Drive yet').waitFor();
  await shot(alice, 'atmosphere-set-up');
  await setUp();
  await alice.waitForURL(`${origin}/app/groups`);
  await alice.getByText('not in any groups yet').waitFor();
  ok(!policy, 'nothing was made');
  await alice.evaluate(() => localStorage.removeItem('fake-cancel'));
});

await step('an admin sets the group up', async () => {
  await use(alice);
  await setUp();
  await alice.waitForURL(/\/app\/groups\/did:plc:crew/);
  await alice.getByRole('heading', { name: 'Lighthouse crew' }).waitFor();
  group = alice.url();
  // Its host takes what she writes, as an admin.
  db.members.set(`at:space/${CREW}/${GROUP_SPACE}/${group.split('/').pop()}`, new Map([[ALICE, { write: true }]]));
  ok(policy.grants.find(({ role }) => role === 'member').write === false, 'only admins may edit');
  ok([...db.group.keys()].filter((k) => k.endsWith('|cc.coffeencode.drive.group|self')).every((k) => k.includes(`|${CREW}|`)), 'the group\'s record is its own');
  await fromMenu(alice, 'new', 'document');
  await alice.waitForSelector('.ProseMirror');
  file = alice.url().split('?')[0];
  await alice.locator('.ProseMirror').click();
  await alice.keyboard.type('Meet at the lighthouse.');
  const saved = () => [...db.group].some(([k, v]) => k.includes(`|${ALICE}|cc.coffeencode.docs.document|`) && JSON.stringify(v).includes('Meet at the lighthouse.'));
  for (let i = 0; i < 80 && !saved(); i++) await alice.waitForTimeout(250);
  ok(saved(), 'her document is on her own account');
});

await step('its people are managed elsewhere', async () => {
  await alice.goto(group);
  await alice.click('[data-group-tab="people"]');
  await alice.getByText('People join and leave this group where it lives').waitFor();
  const rows = await alice.locator('main').innerText();
  ok(/@alice\.test\s+Editor/.test(rows) && /@bob\.test\s+Viewer/.test(rows), 'everyone is listed, by what the group says', rows);
  ok(!await alice.getByRole('button', { name: 'Add a person' }).count() && !await alice.getByRole('button', { name: 'Delete group' }).count(), 'nobody is added here, and the group isn\'t deleted here');
  ok((await alice.getByRole('link', { name: 'Manage people' }).getAttribute('href')).startsWith('https://pds.example/'), 'with a link to where they are');
  await shot(alice, 'atmosphere-people');
});

await step('someone else finds the same group, after one more permission', async () => {
  db.fail.add('com.atproto.space.listRecords org.atgrp.space');
  await use(bob);
  await bob.getByText('You sign in again to approve that').waitFor();
  db.fail.clear();
  await dialog(bob).getByRole('button', { name: 'Continue' }).click();
  await bob.waitForURL(group);
  await bob.getByRole('heading', { name: 'Lighthouse crew' }).waitFor();
  ok(await bob.evaluate(() => localStorage.getItem('approved-groups')) === BOB, 'asked for it, then carried on with the same group');
  await bob.locator('[data-group-files] .doc-list__item').first().waitFor();
  ok(!await bob.locator('[data-group-menus]').isVisible(), 'and can\'t add files, as a viewer');
  await bob.goto(file);
  await bob.getByText('Meet at the lighthouse.').last().waitFor();
  ok(!await bob.locator('.ProseMirror[contenteditable=true]').count(), 'but can read them');
});

await step('a file opened from a link asks for the permission too', async () => {
  db.fail.add('com.atproto.space.listRecords org.atgrp.membership');
  await bob.goto(file);
  await bob.getByText('let AT Drive see who\'s in the groups').waitFor();
  db.fail.clear();
  await bob.getByRole('button', { name: 'Continue' }).click();
  await bob.getByText('Meet at the lighthouse.').last().waitFor();
  ok(bob.url().startsWith(file), 'and comes back to it');
});

await step('someone the group let go', async () => {
  db.group.delete(`${MEMBERS}|${CREW}|org.atgrp.membership|${BOB}`);
  await bob.goto(file);
  await bob.getByText('You aren\'t in this group').waitFor();
  ok(!await bob.getByText('Meet at the lighthouse.').count(), 'can\'t open its files');
});

ok([alice, bob, carol].every((page) => !page.errors.length), 'no errors', JSON.stringify([alice.errors, bob.errors, carol.errors]));
await finish();
