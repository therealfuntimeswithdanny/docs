// Forms in a group: whoever made one sends it, holds its link and its answers,
// and picks who else reads them, whoever made the group.
import { addPerson, alice, at, bob, dialog, makeGroup, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, origin, priv, shot, step } from './harness.mjs';
import { SETTINGS } from './live-documents-setup.mjs';
import { copies, FORM, ready, RESPONSE, title, titles } from './live-forms-setup.mjs';

const old = '2026-12-20T10:00:00.000Z', F = '3lcleanupsign', SECRET = 'My knee is bad';
const SPACE = `at:space/${BOB}/cc.coffeencode.drive.formResponseSpace/${F}`;
for (const did of [ALICE, BOB]) db.space.set(key(did, SETTINGS, 'self'), { features: ['groups', 'liveEditing', 'forms'], updatedAt: old });
const questions = { title: 'Cleanup sign-up', description: '', items: [{ id: 'name', type: 'short', title: 'Your name' }], settings: { accepting: true } };
// Bob's, sent already, and Carol answered it.
db.space.set(key(BOB, FORM, F), { createdAt: old, updatedAt: old, published: true, folder: '3lfolderfolde', ...questions });
db.questions.set(F, { updatedAt: old, ...questions });
db.space.set(key(CAROL, RESPONSE, 'self'), { createdAt: old, updatedAt: old, answers: [{ question: 'name', value: SECRET }] });
const readers = () => [...(db.members.get(SPACE) ?? new Map())].filter(([, m]) => m.read).map(([did]) => did);
const stub = () => priv(BOB, FORM).find((f) => f.rkey === F)?.value;
let file = '';

await step('moving one into a group', async () => {
  await makeGroup();
  await addPerson('bob.test', /^Editor/);
  await bob.goto(at.group);
  await bob.getByRole('button', { name: 'Move in a form' }).click();
  await shot(bob, 'live-forms-move-in');
  await dialog(bob).getByRole('button', { name: 'Cleanup sign-up' }).click();
  const row = bob.locator('.group-row a', { hasText: 'Cleanup sign-up' });
  await row.waitFor();
  file = new URL(await row.getAttribute('href'), origin).href;
  ok(copies(F)[0].owner === BOB && copies(F)[0].published && !copies(F)[0].folder, 'the group has it, and it says whose it is', copies(F)[0]);
  ok(stub().group.owner === ALICE && stub().published && stub().folder === '3lfolderfolde' && !stub().items.length, 'what only he needs stays in his own files', stub());
  ok(db.questions.get(F).title === 'Cleanup sign-up', 'its link goes on working');
});
if (!file) { console.log(bob.errors, await bob.locator('body').innerText()); await live.worker.stop(); await finish(); process.exit(1); }

await step('the group builds it, and he sends it', async () => {
  await Promise.all([alice.goto(file), bob.goto(file)]);
  await Promise.all([ready(alice), ready(bob)]);
  await title(alice, 'name').fill('Your full name');
  await until(async () => await title(bob, 'name').inputValue() === 'Your full name', 'what she changes is there for him');
  await until(async () => /Only @bob\.test can put this live/.test(await alice.locator('[data-form-update]').innerText().catch(() => '')), 'she made the group, and still cannot put it live');
  await alice.click('[data-form-tab="responses"]');
  await alice.waitForSelector('[data-no-answers]');
  ok(!(await alice.locator('.form-editor').innerText()).includes(SECRET), 'or read the answers');
  ok(!await alice.locator('[data-form-people]').isVisible(), 'or say who can');
  await bob.click('[data-update-now]');
  await until(() => db.questions.get(F).items[0].title === 'Your full name', 'he puts it live');
});

await step('he picks a reviewer from the group', async () => {
  await bob.click('[data-form-people]');
  await bob.getByLabel('What @alice.test can do').selectOption('reviewer');
  await until(async () => /every answer so far/.test(await dialog(bob).innerText()), 'he is told what she will see');
  await dialog(bob).locator('button').last().click();
  await until(() => readers().join() === ALICE && db.questions.get(F).readers === 1, 'she can read them');
  await shot(bob, 'live-forms-group-people');
  await bob.keyboard.press('Escape');
  await alice.reload();
  await ready(alice);
  await alice.click('[data-form-tab="responses"]');
  await until(async () => (await alice.locator('[data-form-panel="responses"]').innerText()).includes(SECRET), 'and does');
});

await step('a new one', async () => {
  await alice.goto(at.group);
  await alice.getByRole('button', { name: 'New form' }).click();
  await ready(alice);
  const rkey = alice.url().split('?')[0].split('/').pop();
  await alice.locator('.form-items [data-field="title"]').first().fill('Which day?');
  await until(() => copies(rkey)[0]?.items[0].title === 'Which day?' && copies(rkey)[0].owner === ALICE, 'is hers, in the group');
  await alice.click('.doc-bar [data-form-send]');
  await alice.click('[data-send-publish]');
  await until(() => db.questions.get(rkey)?.items[0].title === 'Which day?' && priv(ALICE, FORM).some((f) => f.rkey === rkey && f.value.published && f.value.group), 'she can send it');
  await alice.keyboard.press('Escape');
  await alice.goto(at.group);
  await until(async () => await alice.locator('.group-row a').count() === 2, 'both are in the group\'s files');
});

await step('in his own files', async () => {
  await bob.goto(`${origin}/app/forms`);
  const item = bob.locator('.doc-list__item', { hasText: 'Cleanup sign-up' });
  await until(async () => await item.count() === 1 && /In a group/.test(await item.innerText()), 'it is listed, as in a group', 8000);
  await shot(bob, 'live-forms-group-list');
  ok(await item.locator('a').getAttribute('href') === new URL(file).pathname && await item.locator('[data-delete], [data-rename]').count() === 0, 'and opens there');
});

await step('when the group is gone', async () => {
  await alice.goto(at.group);
  await alice.click('[data-group-tab="people"]');
  await alice.getByRole('button', { name: 'Delete group' }).click();
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await alice.waitForURL(/\/app\/groups\/?$/, { timeout: 20000 });
  await bob.goto(file);
  await bob.getByRole('button', { name: 'Take it back' }).click();
  await shot(bob, 'live-forms-take-back');
  await dialog(bob).getByRole('button', { name: 'Take it back' }).click();
  await bob.waitForURL(new RegExp(`/app/forms/${F}`), { timeout: 15000 });
  await ready(bob);
  ok((await titles(bob)).join() === 'Your full name', 'he has the form as it is live');
  ok(stub().published && !stub().group && stub().folder === '3lfolderfolde' && !readers().length && !('readers' in db.questions.get(F)), 'with its link, in its folder, and she cannot read the answers any more', stub());
  await bob.click('[data-form-tab="responses"]');
  await until(async () => (await bob.locator('[data-form-panel="responses"]').innerText()).includes(SECRET), 'and he has its answers');
});
for (const [name, page] of [['Alice', alice], ['Bob', bob]]) ok(!page.errors.length, `no errors for ${name}`, page.errors);
await live.worker.stop();
await finish();
