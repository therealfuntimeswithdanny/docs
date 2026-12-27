// The page for who has live editing and its monthly limit: only for the one
// account the server is set up with.
import { ALICE, BOB, finish, live, ok, open, origin, shot, startLive, step } from './harness.mjs';
await startLive(ALICE);
const alice = await open(ALICE), bob = await open(BOB);
await alice.context().route('https://public.api.bsky.app/**resolveHandle**', (route) => (route.request().url().includes('nobody')
  ? route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: 'InvalidRequest' } })
  : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { did: BOB } })));
const dialog = alice.locator('dialog[open]').last();
const approved = async () => (await (await live.worker.call(BOB, 'GET', '/api/live')).json()).approved;

await step('add someone by handle', async () => {
  await alice.goto(`${origin}/app/live-admin`);
  await alice.getByText('Nobody yet.').waitFor();
  await alice.fill('#live-handle', 'nobody.test');
  await alice.click('[data-live-add] button');
  await alice.getByText('No account found for @nobody.test').waitFor();
  await alice.fill('#live-handle', '@Bob.test');
  await alice.press('#live-handle', 'Enter');
  await alice.locator('.group-row', { hasText: '@bob.test' }).waitFor();
  ok(await approved(), 'they have it right away');
});

await step('the limit', async () => {
  const month = new Date().toISOString().slice(0, 7);
  await live.worker.db.prepare('INSERT INTO live_usage (month, owner, seconds, messages) VALUES (?, ?, ?, 10)').bind(month, BOB, 3600 * 212.5).run();
  await alice.reload();
  await alice.getByText('213 of 800 hours used').or(alice.getByText('212.5 of 800 hours used')).waitFor();
  await alice.waitForTimeout(100);
  await shot(alice, 'live-admin');
  await alice.fill('#live-limit', '100');
  await alice.click('[data-live-limit] button');
  await alice.getByText('The limit is reached.').waitFor();
  await alice.fill('#live-limit', '2000');
  await alice.click('[data-live-limit] button');
  await dialog.getByText('Past those it charges extra').waitFor();
  await dialog.getByRole('button', { name: 'Set it' }).click();
  await alice.getByText('of 2,000 hours used').waitFor();
});

await step('take it away', async () => {
  await alice.locator('.group-row').getByRole('button', { name: 'Remove' }).click();
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await alice.getByText('Nobody yet.').waitFor();
  ok(!await approved(), 'they no longer have it');
});

await step('anyone else', async () => {
  await bob.goto(`${origin}/app/live-admin`);
  await bob.getByText('This page isn\'t available.').waitFor();
  ok(!await bob.locator('[data-live-body]').isVisible(), 'sees nothing on it');
});

await step('getting to it from Settings', async () => {
  for (const page of [alice, bob]) { await page.goto(`${origin}/app/settings`); await page.locator('[data-feature-card="groups"]').waitFor(); }
  await alice.getByRole('link', { name: 'manage live editing' }).click();
  await alice.getByText('Nobody yet.').waitFor();
  await bob.waitForTimeout(600);
  ok(!await bob.locator('[data-live-manage]').isVisible(), 'only whoever runs it sees the link');
});
for (const page of [alice, bob]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
