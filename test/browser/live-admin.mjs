// The page for everyone's live editing: what's been used, who asked for more,
// and limits. Only for the one account the server is set up with.
import { ALICE, BOB, CAROL, finish, live, ok, open, origin, shot, startLive, step } from './harness.mjs';
await startLive(ALICE);
const alice = await open(ALICE), bob = await open(BOB);
await alice.context().route('https://public.api.bsky.app/**resolveHandle**', (route) => (route.request().url().includes('nobody')
  ? route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: 'InvalidRequest' } })
  : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { did: BOB } })));
const dialog = alice.locator('dialog[open]').last();
const has = async (did) => { const { hours, request } = await (await live.worker.call(did, 'GET', '/api/live')).json(); return { hours, request }; };
const month = new Date().toISOString().slice(0, 7);
const used = (did, hours) => live.worker.db.prepare('INSERT OR REPLACE INTO live_usage (month, owner, seconds, messages) VALUES (?, ?, ?, 10)').bind(month, did, 3600 * hours).run();
const person = (name) => alice.locator('[data-live-people] .group-row', { hasText: name });
const request = (name) => alice.locator('[data-live-requests] .group-row', { hasText: name });

await step('set someone\'s limit by handle', async () => {
  await alice.goto(`${origin}/app/settings`);
  await alice.locator('[data-live-manage] a').click();
  await alice.getByText('Nobody has used it yet.').waitFor();
  await alice.getByText('Nobody is waiting.').waitFor();
  await alice.fill('#live-handle', 'nobody.test');
  await alice.fill('[data-live-person] .live-admin__hours', '10');
  await alice.press('#live-handle', 'Enter');
  await alice.getByText('No account found for @nobody.test').waitFor();
  await alice.fill('#live-handle', '@Bob.test');
  await alice.press('#live-handle', 'Enter');
  await person('@bob.test').getByText('0 of 10 hours, set by you').waitFor();
  ok((await has(BOB)).hours === 10, 'it counts right away');
});

await step('everyone\'s usage', async () => {
  await used(BOB, 2.5);
  await used(CAROL, 5.96);
  await used(ALICE, 204);
  await alice.reload();
  await alice.getByText('212.4 of 800 hours used').waitFor();
  await person('@carol.test').getByText('5.9 of 6 hours').waitFor();
  ok((await alice.locator('[data-live-people] .group-row__name').allTextContents()).join() === '@alice.test,@carol.test,@bob.test', 'whoever used the most is first', await alice.locator('[data-live-people] .group-row__name').allTextContents());
  ok(await person('@carol.test').getByRole('button', { name: 'Back to 6' }).count() === 0, 'only a limit of their own can be taken back');
  await person('@bob.test').getByRole('button', { name: 'Back to 6' }).click();
  await person('@bob.test').getByText('2.5 of 6 hours').waitFor();
  await person('@bob.test').getByRole('button', { name: 'Change limit' }).click();
  await dialog.locator('input').fill('lots');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await alice.getByText('Type a whole number of hours').waitFor();
  await person('@bob.test').getByRole('button', { name: 'Change limit' }).click();
  await dialog.locator('input').fill('0');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await person('@bob.test').getByText('Turned off by you').waitFor();
  await person('@bob.test').getByRole('button', { name: 'Back to 6' }).click();
  await person('@bob.test').getByText('2.5 of 6 hours').waitFor();
});

await step('answer requests', async () => {
  await live.worker.call(CAROL, 'PUT', '/api/live/request', { hours: 20, note: 'Our book club writes together on Sundays.\n<b>Thanks!</b>' });
  await live.worker.call(BOB, 'PUT', '/api/live/request', { hours: 300 });
  await alice.goto(`${origin}/app/settings`);
  await alice.getByText('(2 waiting)').waitFor();
  await alice.goto(`${origin}/app/live-admin`);
  await request('@carol.test').getByText('Asked for 20 hours a month on').waitFor();
  await request('@carol.test').getByText('<b>Thanks!</b>').waitFor();
  await shot(alice, 'live-admin');
  await request('@carol.test').getByRole('button', { name: 'Give 20 hours' }).click();
  await person('@carol.test').getByText('5.9 of 20 hours, set by you').waitFor();
  const { hours, request: asked } = await has(CAROL);
  ok(hours === 20 && !asked, 'they have them', { hours, asked });
  await request('@bob.test').getByRole('button', { name: 'Another amount' }).click();
  await alice.keyboard.press('Escape');
  await request('@bob.test').getByRole('button', { name: 'Decline' }).click();
  await alice.getByText('Nobody is waiting.').waitFor();
  const declined = await has(BOB);
  ok(declined.hours === 6 && declined.request.declined, 'and the other is told no', declined);
  await bob.goto(`${origin}/app/settings`);
  await bob.getByText('You asked for 300 hours a month. That wasn\'t approved this time.').waitFor();
  await bob.getByRole('button', { name: 'Ask again' }).waitFor();
});

await step('the default, and everyone on it', async () => {
  await live.worker.call(BOB, 'PUT', '/api/live/request', { hours: 8 });
  await alice.reload();
  await request('@bob.test').waitFor();
  ok(!await alice.locator('[data-live-said]').isVisible(), 'the other pages are right about 6');
  await alice.fill('#live-default', '9');
  await alice.click('[data-live-default] button');
  await alice.getByText('The default is 9 hours a month now.').waitFor();
  await person('@bob.test').getByText('2.5 of 9 hours').waitFor();
  await person('@carol.test').getByText('5.9 of 20 hours, set by you').waitFor();
  await alice.getByText('Nobody is waiting.').waitFor();
  ok(await alice.locator('[data-live-said]').isVisible(), 'it says the other pages need changing');
  await shot(alice, 'live-admin-default');
  await alice.getByRole('button', { name: 'Put everyone on the default' }).click();
  await dialog.getByRole('button', { name: 'Put everyone on it' }).click();
  await person('@carol.test').getByText('5.9 of 9 hours').waitFor();
  ok(!await alice.locator('[data-live-reset-all]').isVisible(), 'nobody has their own any more');
  await alice.fill('#live-default', '0');
  await alice.click('[data-live-default] button');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  ok((await has(BOB)).hours === 9, 'turning it off asks first');
});

await step('the limit for everyone', async () => {
  await alice.fill('#live-limit', '100');
  await alice.click('[data-live-limit] button');
  await alice.getByText('The limit is reached.').waitFor();
  await bob.reload();
  await bob.getByText('Everyone\'s hours together are used up for this month').waitFor();
  await alice.fill('#live-limit', '2000');
  await alice.click('[data-live-limit] button');
  await dialog.getByText('Past those it charges extra').waitFor();
  await dialog.getByRole('button', { name: 'Set it' }).click();
  await alice.getByText('of 2,000 hours used').waitFor();
});

await step('many people', async () => {
  const add = live.worker.db.prepare('INSERT INTO live_usage (month, owner, seconds, messages) VALUES (?, ?, 1, 1)');
  await live.worker.db.batch(Array.from({ length: 60 }, (_, i) => add.bind(month, `did:plc:${String.fromCharCode(97 + (i % 26))}${'a'.repeat(21)}${String.fromCharCode(97 + Math.floor(i / 26))}b`)));
  await alice.reload();
  await alice.getByRole('button', { name: 'Show more' }).click();
  await alice.waitForFunction(() => document.querySelectorAll('[data-live-people] .group-row').length === 63);
  ok(!await alice.locator('[data-live-more]').isVisible(), 'and then that\'s all of them');
});

await step('anyone else', async () => {
  await bob.goto(`${origin}/app/live-admin`);
  await bob.getByText('This page isn\'t available.').waitFor();
  ok(!await bob.locator('[data-live-body]').isVisible(), 'sees nothing on it');
  await bob.goto(`${origin}/app/settings`);
  await bob.locator('[data-live-count]').waitFor();
  ok(!await bob.locator('[data-live-manage]').isVisible(), 'only whoever runs it sees the link');
});
await step('requests for custom domains', async () => {
  const sent = [];
  let all = { total: 4, each: 3, requests: [{ did: CAROL, domains: 5, note: '<b>Clubs</b>', askedAt: Date.now(), used: 3, has: 3 }], people: [{ did: CAROL, used: 3 }] };
  await alice.route('**/api/domains-admin**', (route) => route.fulfill({ json: all }));
  await alice.route('**/api/domains-admin/**', (route) => {
    sent.push([route.request().method(), route.request().postDataJSON()]);
    all = { ...all, requests: [], people: [{ did: CAROL, used: 3, limit: 5 }] };
    return route.fulfill({ json: { ok: true } });
  });
  await alice.goto(`${origin}/app/live-admin#custom-domains`);
  await alice.reload();
  const part = alice.locator('[data-domain-admin]');
  await part.locator('[data-domain-requests] .group-row', { hasText: '@carol.test' }).getByText('<b>Clubs</b>').waitFor();
  await shot(alice, 'domains-admin');
  await part.getByRole('button', { name: 'Give 5 domains' }).click();
  await part.getByText('3 of 5 domains, set by you').waitFor();
  ok(sent.length === 1 && sent[0][0] === 'PUT' && sent[0][1].domains === 5, 'giving them is one press', sent);
  await part.getByText('Nobody is waiting for more domains.').waitFor();
});
for (const page of [alice, bob]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
