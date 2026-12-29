// A document of your own, open on two devices.
import { device, bothTogether, DOCUMENT, documentOf, F, put, stored, tab, together, until, wait, SET } from './live-own-setup.mjs';
import { ALICE, db, finish, key, live, ok, origin, shot, step } from './harness.mjs';

const path = `/app/document/${F}`;
const text = (page) => page.locator('.ProseMirror').evaluate((el) => [...el.children].map((c) => { const copy = c.cloneNode(true); copy.querySelectorAll('.live-cursor').forEach((x) => x.remove()); return copy.textContent; }).join('\n'));
const has = async (page, words) => (await text(page)).includes(words);
const typeAtEnd = async (page, words) => { await page.locator('.ProseMirror > p').last().click(); await page.keyboard.press('End'); await page.keyboard.type(words); };
const body = () => JSON.stringify(stored(DOCUMENT)?.document ?? null);
const shown = (page) => page.waitForSelector('.ProseMirror > p');
put(DOCUMENT, { ...documentOf('Plan', 'Hello'), folder: '3lfolderfolde', tags: ['3ltagtagtagt'] });

const laptop = await device(path);
await step('on its own', async () => {
  await shown(laptop);
  await typeAtEnd(laptop, ' from the laptop');
  await laptop.keyboard.press('Control+s');
  await until(() => body().includes('Hello from the laptop'), 'it saves as ever');
  ok(!await together(laptop) && !('liveKeys' in stored(SET, 'self')), 'and nothing is live');
});

let phone;
await step('opened on another device', async () => {
  // Not saved yet when the other one opens.
  await typeAtEnd(laptop, ', unsaved');
  phone = await device(path, { viewport: { width: 700, height: 800 } });
  await shown(phone);
  await bothTogether(laptop, phone);
  ok(await has(phone, 'Hello from the laptop, unsaved'), 'the other one has what wasn’t saved yet', await text(phone));
  await typeAtEnd(laptop, ' One.');
  await until(() => has(phone, ' One.'), 'what’s typed on the laptop shows on the phone');
  await typeAtEnd(phone, ' Two.');
  await until(() => has(laptop, ' Two.'), 'and the other way round');
  await Promise.all([laptop.keyboard.type('aaaa', { delay: 40 }), phone.keyboard.type('bbbb', { delay: 40 })]);
  await until(async () => await text(laptop) === await text(phone) && (await text(phone)).match(/[ab]/g).length >= 8, 'typing on both at once ends up the same on both');
  await until(() => body().includes(' One.') && body().includes(' Two.'), 'it’s saved');
  ok(stored(DOCUMENT).folder === '3lfolderfolde' && stored(DOCUMENT).tags?.length === 1, 'in the folder it was in, with its tags');
  ok(!await laptop.getByText('has changed').count() && !await phone.getByText('has changed').count(), 'nobody is asked anything');
  ok(stored(SET, 'self').liveKeys.length === 1 && stored(SET, 'self').theme === 'light', 'the key is with your settings');
  await shot(laptop, 'live-own-laptop');
  await shot(phone, 'live-own-phone');
});

await step('its name, and filing it', async () => {
  await phone.fill('.doc-bar__title', 'Renamed on the phone');
  await phone.press('.doc-bar__title', 'Enter');
  await until(async () => await laptop.inputValue('.doc-bar__title') === 'Renamed on the phone', 'a new name shows on both');
  db.space.set(key(ALICE, 'cc.coffeencode.docs.folder', '3lotherfolder'), { name: 'Elsewhere', createdAt: '2026-12-20T10:00:00.000Z' });
  await laptop.reload(); await shown(laptop); await bothTogether(laptop, phone);
  for (const [page, folder] of [[laptop, 'Elsewhere'], [phone, 'Coast']]) {
    db.space.set(key(ALICE, 'cc.coffeencode.docs.folder', '3lfolderfolde'), { name: 'Coast', createdAt: '2026-12-20T10:00:00.000Z' });
    await page.reload(); await shown(page); await bothTogether(laptop, phone);
    await page.click('[data-doc-folder]');
    await page.locator('.popover, [role="dialog"], .doc-popover').getByText(folder).first().click();
    await until(() => stored(DOCUMENT).folder === (folder === 'Coast' ? '3lfolderfolde' : '3lotherfolder'), `moved to ${folder} from ${page === laptop ? 'one' : 'the other'}`);
  }
  await typeAtEnd(laptop, ' After filing.');
  await until(() => body().includes('After filing.') && stored(DOCUMENT).folder === '3lfolderfolde', 'and it stays there');
});

await step('one of them goes away', async () => {
  await phone.goto(`${origin}/app/settings`);
  await until(async () => !await together(laptop), 'the laptop is alone');
  await typeAtEnd(laptop, ' Alone.');
  await until(() => body().includes('Alone.'), 'what it types is saved');
  let loads = 0;
  laptop.on('load', () => { loads += 1; });
  await until(() => loads === 1, 'after a while it goes back to its own');
  await shown(laptop);
  await wait(1500);
  ok(loads === 1 && await has(laptop, 'Alone.'), 'once, with everything in it', loads);
  await typeAtEnd(laptop, ' By itself.');
  await laptop.keyboard.press('Control+s');
  await until(() => body().includes('By itself.'), 'and saves by itself');
});

await step('a second tab, and reloading', async () => {
  const other = await tab(laptop, path);
  await shown(other);
  await bothTogether(laptop, other);
  await typeAtEnd(other, ' Tab.');
  await until(() => has(laptop, ' Tab.'), 'tabs are the same as devices');
  await other.close();
  await until(async () => !await together(laptop), 'and gone when it’s closed');
  await wait(6000);
  await shown(laptop);
  for (let i = 0; i < 3; i += 1) { await laptop.reload(); await shown(laptop); }
  await wait(500);
  let loads = 0;
  laptop.on('load', () => { loads += 1; });
  await wait(1500);
  ok(!await together(laptop) && loads === 0, 'reloading isn’t taken for another device', loads);
});

await step('the connection is lost, and typing goes on', async () => {
  await phone.goto(origin + path); await shown(phone); await bothTogether(laptop, phone);
  await phone.context().setOffline(true);
  for (const s of [...live.sockets].slice(-1)) s.cut();
  await typeAtEnd(phone, ' Offline.');
  await typeAtEnd(laptop, ' Meanwhile.');
  await until(() => body().includes('Meanwhile.'), 'the other one goes on saving');
  await phone.context().setOffline(false);
  await until(async () => await has(laptop, 'Offline.') && await has(phone, 'Meanwhile.'), 'back online, both have both');
  await until(() => body().includes('Offline.') && body().includes('Meanwhile.'), 'and it’s saved');
});

await step('changed by something else', async () => {
  // As the home page does when it's renamed there.
  await typeAtEnd(laptop, ' Settled.');
  await until(() => body().includes('Settled.'), 'saved first');
  await wait(400);
  const now = stored(DOCUMENT);
  db.space.set(key(ALICE, DOCUMENT, F), { ...now, title: 'Renamed at home', document: { ...now.document, title: 'Renamed at home' }, updatedAt: new Date().toISOString() });
  await typeAtEnd(phone, ' Over it?');
  await until(async () => await laptop.inputValue('.doc-bar__title') === 'Renamed at home' && await phone.inputValue('.doc-bar__title') === 'Renamed at home', 'both open it again as it is now');
  ok(stored(DOCUMENT).title === 'Renamed at home', 'the new name isn’t written over', stored(DOCUMENT).title);
  await until(async () => await laptop.getByText('Unsaved edits').count() + await phone.getByText('Unsaved edits').count() === 1, 'what wasn’t saved is offered, once');
  for (const page of [laptop, phone]) if (await page.getByText('Unsaved edits').count()) await page.click('text=Discard my edits');
});

await step('deleted on one', async () => {
  await bothTogether(laptop, phone);
  await laptop.click('.doc-menubar__item >> nth=0');
  await laptop.locator('.doc-menu').getByText('Delete', { exact: false }).last().click();
  await laptop.locator('dialog[open]').getByRole('button', { name: 'Delete' }).click();
  await phone.getByText('This document was deleted').first().waitFor();
  await wait(1200);
  ok(!stored(DOCUMENT), 'it stays deleted');
});
for (const page of [laptop, phone]) ok(!page.errors.length, 'no errors on the page', page.errors);
await live.worker.stop();
await finish();
