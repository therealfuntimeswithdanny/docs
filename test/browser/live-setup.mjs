// What the live editing tests share: a group with Alice, who has it turned on,
// Bob (an editor) and Carol (a viewer), and the real server. Waits are cut short.
process.env.LIVE_TIMES = JSON.stringify({ CLAIM_MS: 4000, PING_MS: 1000, AUTOSAVE_MS: 2000 });
const { ALICE, BOB, CAROL, close, db, key, live, ok, open, origin, startLive } = await import('./harness.mjs');
await startLive(ALICE);
db.blobs = new Map();

export const at = { group: '', file: '' };
export const DOCS = 'cc.coffeencode.docs.document';
for (const did of [ALICE, BOB, CAROL]) db.space.set(key(did, 'cc.coffeencode.docs.settings', 'self'), { features: did === ALICE ? ['groups', 'liveEditing'] : ['groups'], updatedAt: '2026-12-20T10:00:00.000Z' });
export const people = { [ALICE]: await open(ALICE), [BOB]: await open(BOB), [CAROL]: await open(CAROL) };
export const [alice, bob, carol] = [people[ALICE], people[BOB], people[CAROL]];
for (const page of [alice, bob, carol]) {
  await page.context().route('https://public.api.bsky.app/**resolveHandle**', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' }, json: { did: route.request().url().includes('carol') ? CAROL : BOB },
  }));
  page.on('dialog', (d) => { void d.accept(); });
}
export const dialog = (page) => page.locator('dialog[open]').last();
export const saved = (who) => [...db.group].filter(([k]) => k.includes(`|${DOCS}|${at.file.split('/').pop()}`) && (!who || k.includes(`|${who}|`))).map(([, v]) => v).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
export const until = async (check, what, ms = 25000) => {
  const end = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found) { ok(true, what); return found; }
    if (Date.now() > end) { ok(false, what, 'timed out'); return undefined; }
    await new Promise((r) => { setTimeout(r, 60); });
  }
};
export const text = (page) => page.locator('.ProseMirror').evaluate((el) => [...el.children].map((c) => { const copy = c.cloneNode(true); copy.querySelectorAll('.live-cursor').forEach((x) => x.remove()); return copy.textContent; }).join('\n'));
export const has = async (page, what) => (await text(page)).includes(what);
export const typeAtEnd = async (page, what) => { await page.locator('.ProseMirror > p').last().click(); await page.keyboard.press('End'); await page.keyboard.type(what); };
export const addPerson = async (handle, role) => {
  await alice.goto(at.group);
  await alice.click('[data-group-tab="people"]');
  await alice.getByRole('button', { name: 'Add a person' }).click();
  await dialog(alice).locator('input').fill(handle);
  await dialog(alice).locator('button[type=submit]').click();
  await dialog(alice).getByRole('button', { name: role }).click();
  await dialog(alice).getByText('Send them this link').waitFor();
  await alice.keyboard.press('Escape');
};
export const newDocument = async (title) => {
  await alice.goto(at.group);
  await alice.getByRole('button', { name: 'New document' }).click();
  await alice.waitForSelector('.ProseMirror');
  at.file = alice.url().split('?')[0];
  await alice.locator('.ProseMirror h1').first().click();
  await alice.keyboard.type(title);
  await alice.keyboard.press('Enter');
};

export const makeGroup = async () => {
  await alice.goto(`${origin}/app/groups`);
  // The button is in the page's HTML, and works once the page has loaded.
  await alice.getByText('not in any groups yet').waitFor();
  await alice.click('[data-group-new]');
  await dialog(alice).locator('input').fill('Coast crew');
  await dialog(alice).getByRole('button', { name: 'Create' }).click();
  await alice.waitForURL(/\/app\/groups\/did:/);
  at.group = alice.url();
};
// Alice also runs the site, so she can give people hours of their own.
export const limit = (did, hours) => live.worker.call(ALICE, 'PUT', `/api/live-admin/people/${did}`, { hours });
export const used = (did, hours) => live.worker.db.prepare('INSERT OR REPLACE INTO live_usage (month, owner, seconds, messages) VALUES (?, ?, ?, 10)')
  .bind(new Date().toISOString().slice(0, 7), did, Math.round(hours * 3600)).run();
// Alice's document, open for her and Bob.
export const openTogether = async (title) => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await addPerson('carol.test', /^Viewer/);
  await newDocument(title);
  await alice.keyboard.type('Bring gloves.');
  await until(() => saved(ALICE).length, 'it saves as a new document');
  await bob.goto(at.file);
  await bob.waitForSelector('.ProseMirror', { timeout: 15000 });
};
export const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
