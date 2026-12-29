// A form shared with people: who sends it, when changes reach the people
// answering, and who can read the answers.
import { alice, bob, carol, dialog, until } from './live-setup.mjs';
import { ALICE, BOB, CAROL, db, finish, key, live, ok, open, origin, priv, shot, step } from './harness.mjs';
import { add, REF, SETTINGS, setRole } from './live-documents-setup.mjs';
import { addPicture, copies, FORM, menu, ready, RESPONSE, seesPicture, title } from './live-forms-setup.mjs';

const old = '2026-12-20T10:00:00.000Z', F = '3lcleanupsign', SECRET = 'My knee is bad';
const SPACE = `at:space/${ALICE}/cc.coffeencode.drive.formResponseSpace/${F}`;
for (const [did, features] of [[ALICE, ['forms', 'sheets']], [BOB, []], [CAROL, []]]) db.space.set(key(did, SETTINGS, 'self'), { features, updatedAt: old });
const questions = {
  title: 'Cleanup sign-up', description: '', items: [
    { id: 'name', type: 'short', title: 'Your name' },
    { id: 'notes', type: 'paragraph', title: 'Anything we should know?' },
  ], settings: { accepting: true, confirmation: 'See you there.' },
};
// It has been sent, and Carol answered it.
db.space.set(key(ALICE, FORM, F), { createdAt: old, updatedAt: old, published: true, hiddenResponses: ['did:plc:someoneelse/self'], ...questions });
db.questions.set(F, { updatedAt: old, ...questions });
db.space.set(key(CAROL, RESPONSE, 'self'), { createdAt: old, updatedAt: old, answers: [{ question: 'name', value: 'Carol' }, { question: 'notes', value: SECRET }] });
const sentOut = () => db.questions.get(F);
const readers = () => [...(db.members.get(SPACE) ?? new Map())].filter(([, m]) => m.read).map(([did]) => did);
const link = `${origin}/app/forms/${ALICE}/${F}`;
const openPeople = async (page) => { await page.click('[data-form-people]'); await page.waitForSelector('[data-share-add]'); };
// Opened while she's the only one who can read them.
const setAside = async (other) => {
  await openPeople(alice);
  await setRole(alice, 'bob.test', 'editor');
  await until(() => !readers().length, 'he is an editor for a moment');
  // Escape does nothing while it's still saving that.
  await dialog(alice).getByRole('button', { name: 'Done' }).click();
  await other.goto(shared);
  await ready(other);
};
const people = async (page) => page.locator('dialog[open] .share-people .share-person').count();
let shared = '';

await step('sharing one that is sent already', async () => {
  await alice.goto(`${origin}/app/forms/${F}`);
  await ready(alice);
  await openPeople(alice);
  await add(alice, 'bob.test', 'editor');
  await alice.waitForURL(/\/app\/shared\/did:/, { timeout: 20000 });
  shared = alice.url().split('?')[0];
  await ready(alice);
  await until(async () => await people(alice) === 1, 'it moves');
  await alice.keyboard.press('Escape');
  const [moved] = copies(F);
  ok(moved.published && !('hiddenResponses' in moved) && !JSON.stringify(moved).includes('someoneelse'), 'what names people who answered is not in the copy others have', moved);
  ok(priv(ALICE, FORM)[0].value.hiddenResponses.length === 1 && sentOut().title === 'Cleanup sign-up', 'she keeps that, and the link works as before');
});
if (!shared) { console.log(alice.errors, await alice.locator('body').innerText()); await live.worker.stop(); await finish(); process.exit(1); }

await step('changes wait until she puts them live', async () => {
  await bob.goto(`${origin}/app`);
  await bob.locator('[data-bell]').click();
  const told = bob.locator('.bell__item', { hasText: '@alice.test shared “Cleanup sign-up” with you.' });
  await told.waitFor();
  await told.locator('a').click();
  await bob.waitForURL(shared);
  await ready(bob);
  ok(true, 'he hears about it from the bell, and it opens from there');
  await title(bob, 'name').fill('Your full name');
  for (const page of [alice, bob]) await until(async () => /Not live yet: .*question/.test(await page.locator('[data-form-update]').innerText().catch(() => '')), 'both see that it is not live yet');
  ok(/Only @alice\.test can put this live/.test(await bob.locator('[data-form-update]').innerText()) && !await bob.locator('[data-update-now]').isVisible(), 'he cannot put it live');
  await shot(alice, 'live-forms-update');
  await until(() => copies(F)[0].items[0].title === 'Your full name', 'it is saved');
  ok(sentOut().items[0].title === 'Your name', 'people answering still have the old question', sentOut());
  await alice.click('[data-update-now]');
  await until(() => sentOut().items[0].title === 'Your full name', 'and the new one once she does');
  await until(async () => !await alice.locator('[data-form-update]').isVisible(), 'then nothing is waiting');
  // A picture he adds has to be on her account to go out.
  await addPicture(bob);
  await until(() => seesPicture(alice, '.form-items'), 'she sees a picture he adds');
  await until(async () => /1 other block added/.test(await alice.locator('[data-form-update]').innerText()), 'which is not live yet either');
  await alice.click('[data-update-now]');
  await until(() => sentOut().items.length === 3, 'until she puts it live');
  const page = await open(CAROL);
  await page.goto(link);
  await page.getByRole('button', { name: 'Edit your response' }).click();
  await until(() => seesPicture(page, '.form-fill'), 'then people answering see it');
  await page.close();
});

await step('an editor cannot read the answers', async () => {
  await bob.click('[data-form-tab="responses"]');
  await bob.waitForSelector('[data-no-answers]');
  ok(/Only @alice\.test and the people they choose/.test(await bob.locator('[data-no-answers]').innerText()), 'he is told who can');
  await shot(bob, 'live-forms-no-answers');
  ok(!await bob.locator('[data-form-count]').isVisible(), 'not even how many there are');
  const got = await bob.evaluate(async ([space, carol]) => {
    const token = await (await fetch(`/fake/xrpc/com.atproto.space.getDelegationToken?space=${space}`, { headers: { 'x-as': localStorage.getItem('as') } })).json();
    const answer = await fetch('https://pds.example/xrpc/com.atproto.space.authorizeSpaceSync', { method: 'POST', body: JSON.stringify({ space, delegationToken: token.token, credentialKey: 'x', carol }) });
    return answer.status;
  }, [SPACE, CAROL]);
  ok(got === 403, 'and their host refuses', got);
  await bob.click('.doc-bar [data-form-send]');
  ok(await bob.locator('[data-send-published]').isVisible() && (await bob.locator('[data-send-published]').innerText()).includes('Only @alice.test and the people they choose can read the answers'), 'he can copy the link', await dialog(bob).innerText().catch(() => ''));
  await bob.keyboard.press('Escape');
  await alice.click('[data-form-tab="responses"]');
  await until(async () => (await alice.locator('[data-form-panel="responses"]').innerText()).includes(SECRET), 'she reads them as before');
});

await step('a reviewer can', async () => {
  await openPeople(alice);
  await alice.getByLabel('What @bob.test can do').selectOption('reviewer');
  const asked = dialog(alice);
  await until(async () => /every answer so far/.test(await asked.innerText()), 'she is told what he will see');
  await shot(alice, 'live-forms-reviewer');
  await asked.locator('button').last().click();
  await until(() => readers().join() === BOB, 'he can read the answers', 8000);
  ok(sentOut().readers === 1, 'and the form says how many others can', sentOut());
  await until(async () => await alice.getByLabel('What @bob.test can do').inputValue() === 'reviewer', 'the list says so');
  await alice.keyboard.press('Escape');
  await bob.reload();
  await ready(bob);
  await bob.click('[data-form-tab="responses"]');
  const panel = bob.locator('[data-form-panel="responses"]');
  await until(async () => (await panel.innerText()).includes(SECRET), 'he reads what was answered before too');
  await shot(bob, 'live-forms-answers');
  ok(!/spreadsheet/i.test(await panel.innerText()) && !await panel.locator('.button--danger').first().isVisible().catch(() => false) && !await panel.locator('[data-accepting]').isVisible().catch(() => false), 'without closing the form, a spreadsheet, or removing any', await panel.innerText());
  ok(priv(BOB, RESPONSE).length === 0 && !JSON.stringify(copies(F)).includes(SECRET), 'nothing of it is in the shared copy');
});

await step('from a tab she left open', async () => {
  // It was opened before Bob could read the answers.
  const other = await alice.context().newPage();
  await setAside(other);
  await openPeople(alice);
  await setRole(alice, 'bob.test', 'reviewer');
  await dialog(alice).locator('button').last().click();
  await until(() => readers().length === 1 && sentOut().readers === 1, 'she makes him a reviewer again');
  await dialog(alice).getByRole('button', { name: 'Done' }).click();
  await title(other, 'notes').fill('Anything else?');
  await other.click('[data-update-now]');
  await until(() => sentOut().items.find(({ id }) => id === 'notes').title === 'Anything else?', 'and puts a change live from the other tab');
  ok(sentOut().readers === 1 && priv(ALICE, FORM)[0].value.reviewers.join() === BOB, 'which still says that someone else can read the answers', sentOut());
  await other.close();
});

await step('people answering are told', async () => {
  const page = await open(CAROL);
  await page.goto(link);
  await page.waitForSelector('.form-respondent');
  await until(async () => /@alice\.test and 1 person they work with can read your answers/.test(await page.locator('.form-respondent').innerText()), 'how many can read what they send');
  await shot(page, 'live-forms-told');
  // More of them while someone is answering.
  db.space.delete(key(CAROL, RESPONSE, 'self'));
  await page.reload();
  await page.locator('.form-fill input[type=text], .form-fill input:not([type])').first().fill('Carol');
  db.questions.set(F, { ...sentOut(), readers: 2 });
  await page.getByRole('button', { name: 'Submit' }).click();
  await until(async () => /More people can read the answers/.test(await page.locator('.form-fill').innerText()), 'and told again before sending, if that changes');
  ok(!priv(CAROL, RESPONSE).length && /2 people/.test(await page.locator('.form-respondent').innerText()), 'nothing was sent yet');
  await page.getByRole('button', { name: 'Submit' }).click();
  await until(() => priv(CAROL, RESPONSE).length === 1, 'then it is sent');
  db.questions.set(F, { ...sentOut(), readers: 1 });
  await page.close();
});

await step('closing it, and taking the answers away', async () => {
  await alice.click('[data-form-tab="settings"]');
  await alice.locator('[data-setting="accepting"]').evaluate((box) => box.click());
  await until(() => sentOut().settings.accepting === false && Boolean(sentOut().settings.closedAt), 'closing it does not wait for an update');
  await alice.click('[data-form-tab="questions"]');
  await openPeople(alice);
  await setRole(alice, 'bob.test', 'editor');
  await until(() => !readers().length && !('readers' in sentOut()), 'an editor again, he cannot read them any more');
  await setRole(alice, 'bob.test', 'reviewer');
  await dialog(alice).locator('button').last().click();
  await until(() => readers().length === 1, 'back again');
  await setRole(alice, 'bob.test', 'remove');
  await until(() => !readers().length && !('readers' in sentOut()), 'someone taken off it cannot either');
  await until(async () => await people(alice) === 0, 'and is off the list');
  await alice.keyboard.press('Escape');
});

await step('it is in her files, and deleting it', async () => {
  const list = await alice.context().newPage();
  await list.goto(`${origin}/app/forms`);
  const item = list.locator('.doc-list__item', { hasText: 'Cleanup sign-up' });
  await until(async () => await item.count() === 1 && /Shared by you/.test(await item.innerText()), 'once, as shared');
  await item.locator('[data-copy]').click();
  await until(() => priv(ALICE, FORM).some(({ value }) => value.title === 'Copy of Cleanup sign-up' && value.items.length === 3 && !value.group && !value.owner && !value.published), 'a copy is a form of its own');
  await list.close();
  await alice.goto(`${origin}/app/forms/${F}`);
  await alice.waitForURL(shared, { timeout: 15000 });
  ok(true, 'its old address goes to it');
  await ready(alice);
  await menu(alice, 'File', 'Delete form');
  await dialog(alice).getByRole('button', { name: 'Delete' }).click();
  await alice.waitForURL(/\/app\/?$/, { timeout: 20000 });
  ok(!sentOut() && !copies(F).length && !priv(ALICE, REF).length && !priv(ALICE, FORM).some((f) => f.rkey === F) && !db.members.has(SPACE), 'the form, its link and who could read it are gone');
});
for (const [name, page] of [['Alice', alice], ['Bob', bob]]) ok(!page.errors.length, `no errors for ${name}`, page.errors);
await live.worker.stop();
await finish();
