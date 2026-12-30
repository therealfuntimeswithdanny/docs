// Restoring a version of a live form that's open on two of your devices: it's
// held back on both, whichever of them saves.
import { ALICE, db, finish, key, live, ok, step } from './harness.mjs';
import { bothTogether, device, F, FORM, old, put, stored, until } from './live-own-setup.mjs';

const VERSION = 'cc.coffeencode.drive.formVersion';
const now = { title: 'Club', description: '', items: [{ id: 'name', type: 'short', title: 'Your name' }], settings: { accepting: true } };
put(FORM, { published: true, ...now });
db.questions.set(F, { updatedAt: old, ...now });
db.space.set(key(ALICE, VERSION, '3lversionvera'), { form: F, createdAt: old, kind: 'manual', name: 'First idea', title: 'Club', content: { title: 'Club', description: '', items: [{ id: 'name', type: 'short', title: 'What are you called?' }], settings: {} } });
const field = (page) => page.locator('.form-items [data-item="name"] [data-field="title"]');
const live1 = () => db.questions.get(F).items[0].title;
const waits = async (page) => await page.locator('[data-form-update]').isVisible() && /Not live yet/.test(await page.innerText('[data-form-update]'));

const one = await device(`/app/forms/${F}`);
await one.waitForSelector('.form-items > li');
const two = await device(`/app/forms/${F}`);
await two.waitForSelector('.form-items > li');

await step('restored on the second, which does not save', async () => {
  await bothTogether(one, two);
  await two.click('[data-action="versionHistory"]');
  await two.locator('.doc-versions__item', { hasText: 'First idea' }).click();
  await two.click('[data-version-restore]');
  await until(async () => await field(one).inputValue() === 'What are you called?', 'the first has it too');
  await until(() => stored(FORM).held === true && stored(FORM).items[0].title === 'What are you called?', 'it is saved, held back');
  await until(async () => await waits(one) && await waits(two), 'and both say it is not live');
  ok(live1() === 'Your name', 'people answering have the form as it was');
});

await step('put live from the other', async () => {
  await field(one).fill('Called?');
  await until(() => stored(FORM).items[0].title === 'Called?', 'a change after it is saved');
  ok(live1() === 'Your name' && stored(FORM).held === true, 'and waits too');
  await one.click('[data-update-now]');
  await until(() => live1() === 'Called?' && !('held' in stored(FORM)), 'it goes live');
  await until(async () => !await waits(two), 'and nothing waits on the second');
});

ok(![...one.errors, ...two.errors].length, 'no errors', [one.errors, two.errors]);
await live.worker.stop();
await finish();
