// Version history of a form that's shared: it moves with the form, everyone's
// is the same, and restoring waits for whoever made the form to put it live.
import { alice, bob, until } from './live-setup.mjs';
import { ALICE, BOB, db, finish, key, live, ok, origin, priv, shot, step } from './harness.mjs';
import { add, SETTINGS } from './live-documents-setup.mjs';
import { copies, FORM, ready, title, titles } from './live-forms-setup.mjs';

const VERSION = 'cc.coffeencode.drive.formVersion', old = '2026-12-20T10:00:00.000Z', F = '3lcleanupsign';
for (const did of [ALICE, BOB]) db.space.set(key(did, SETTINGS, 'self'), { features: ['forms'], updatedAt: old });
const now = { title: 'Cleanup sign-up', description: '', items: [{ id: 'name', type: 'short', title: 'Your name' }], settings: { accepting: true } };
db.space.set(key(ALICE, FORM, F), { createdAt: old, updatedAt: old, published: true, held: true, hiddenResponses: ['did:plc:someoneelse self'], ...now });
db.questions.set(F, { updatedAt: old, ...now });
db.space.set(key(ALICE, VERSION, '3lversionvera'), { form: F, createdAt: old, kind: 'manual', name: 'First idea', title: 'Cleanup', content: { title: 'Cleanup', description: '', items: [{ id: 'name', type: 'short', title: 'What are you called?' }], settings: {} } });
const inSpace = () => [...db.group].filter(([k]) => k.includes(`|${VERSION}|`)).map(([k, value]) => ({ who: k.split('|')[1], value }));
let shared = '';

await step('sharing it takes its versions along', async () => {
  await alice.goto(`${origin}/app/forms/${F}`);
  await ready(alice);
  await alice.click('[data-form-people]');
  await alice.waitForSelector('[data-share-add]');
  await add(alice, 'bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  shared = alice.url().split('?')[0];
  await ready(alice);
  await alice.keyboard.press('Escape');
  ok(inSpace().length === 1 && inSpace()[0].value.name === 'First idea', 'they are in the space people share', inSpace());
  await until(() => !priv(ALICE, VERSION).length, 'and no longer in her own');
  ok(!('held' in copies(F)[0]) && !JSON.stringify([copies(F), inSpace()]).includes('someoneelse'), 'without what is only hers');
});

await step('an editor restores one', async () => {
  await bob.goto(shared);
  await Promise.all([ready(alice), ready(bob)]);
  await until(async () => (await titles(alice)).join() === 'Your name' && (await titles(bob)).join() === 'Your name', 'both have it open');
  await bob.click('[data-action="versionHistory"]');
  await bob.locator('.doc-versions__item', { hasText: 'First idea' }).click();
  await bob.click('[data-version-restore]');
  await until(async () => await title(alice, 'name').inputValue() === 'What are you called?', 'she sees it at once');
  await until(() => copies(F)[0].title === 'Cleanup', 'it is saved for everyone');
  ok(db.questions.get(F).items[0].title === 'Your name', 'people answering still have the form as it was', db.questions.get(F));
  ok(inSpace().some(({ who, value }) => who === BOB && value.kind === 'restore' && value.content.title === 'Cleanup sign-up'), 'and what it took the place of is kept');
  await until(async () => /Not live yet/.test(await alice.innerText('[data-form-update]')) && /Only @alice\.test can put this live/.test(await bob.innerText('[data-form-update]')), 'only she can put it live');
  await shot(bob, 'live-forms-versions');
  await alice.click('[data-update-now]');
  await until(() => db.questions.get(F).items[0].title === 'What are you called?', 'and does');
});

ok(![...alice.errors, ...bob.errors].length, 'no errors', [alice.errors, bob.errors]);
await live.worker.stop();
await finish();
