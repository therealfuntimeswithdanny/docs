// Branding on forms: the brand header and footer, logo options, background
// images, and brand kits in Settings and the Design panel.

import { ALICE, db, finish, key, ok, open, origin, priv, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form',
  K = 'cc.coffeencode.drive.brandKit',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z',
  ONE = '3laaaaaaaaaaa',
  TWO = '3lbbbbbbbbbbb';
db.space.set(key(ALICE, SET, 'self'), { $type: SET, theme: 'light', features: ['templates', 'forms'], updatedAt: now });
for (const [rkey, title] of [
  [ONE, 'Garden party'],
  [TWO, 'Survey'],
])
  db.space.set(key(ALICE, D, rkey), {
    $type: D,
    createdAt: now,
    updatedAt: now,
    title,
    items: [{ id: 'q1', type: 'short', title: 'Your name', required: true }],
    settings: { accepting: true, limitOne: true, allowEdit: true, closedMessage: '', confirmation: '' },
  });
db.blobs = new Map();
const form = (rkey) => db.space.get(key(ALICE, D, rkey));
const look = (rkey = ONE) => form(rkey).settings.look;
const p = await open(ALICE);
p.on('dialog', (d) => d.accept());
const css = (page, selector, name) => page.locator(selector).first().evaluate((el, n) => getComputedStyle(el).getPropertyValue(n), name);
const saved = (page = p) => page.waitForFunction(() => /^Saved/.test(document.querySelector('[data-form-status]')?.textContent));
const edit = async (rkey) => {
  await p.goto(`${origin}/app/forms/${rkey}`);
  await p.waitForSelector('.form-item');
  await p.click('[data-form-design]');
  await p.waitForSelector('#form-design [data-theme="party"]');
};
const within = (scope, field, value) => p.locator(`${scope} [data-choice="${field}"][value="${value}"]`).check({ force: true });
const picture = async (color, w = 300, h = 120) =>
  Buffer.from(
    await p.evaluate(
      ([c, x, y]) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: x, height: y });
        const g = canvas.getContext('2d');
        g.fillStyle = c;
        g.fillRect(0, 0, x, y);
        g.fillStyle = '#ffffff';
        g.fillRect(x * 0.2, y * 0.4, x * 0.6, y * 0.2);
        return canvas.toDataURL('image/png').split(',')[1];
      },
      [color, w, h],
    ),
    'base64',
  );
const upload = async (button, color, w, h) => {
  const buffer = await picture(color, w, h);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click(button)]);
  await chooser.setFiles({ name: 'l.png', mimeType: 'image/png', buffer });
};

await step('the brand header and footer', async () => {
  await edit(ONE);
  await p.fill('#form-design [data-brand="name"]', 'Acme Gardens');
  await p.fill('#form-design [data-brand="tagline"]', 'Growing since 1974');
  await p.fill('#form-design [data-brand-url]', 'acme');
  ok(await p.locator('[data-brand-url-note]').isVisible(), 'half an address is pointed out');
  await p.fill('#form-design [data-brand-url]', 'acme.example');
  ok((await p.getAttribute('.form-panel .form-brand__name', 'href')) === 'https://acme.example/' && (await p.locator('[data-brand-url-note]').isHidden()), 'the name links to the site');
  await p.fill('#form-design [data-brand="footer"]', 'Acme Gardens, 1 High Street');
  await p.click('[data-brand-link-add]');
  await p.fill('[data-link-url] >> nth=0', 'javascript:alert(1)');
  ok((await p.getAttribute('[data-link-url] >> nth=0', 'aria-invalid')) === 'true' && !look()?.brand?.links, 'refuses a script as a link');
  await p.fill('[data-link-label] >> nth=0', 'Privacy');
  await p.fill('[data-link-url] >> nth=0', 'acme.example/privacy');
  await p.click('[data-brand-link-add]');
  await p.fill('[data-link-url] >> nth=1', 'hi@acme.example');
  await p.click('[data-brand-link-add]');
  await p.fill('[data-link-url] >> nth=2', 'bsky.app/profile/acme.example');
  ok((await p.locator('.form-panel .form-brand-foot a').allInnerTexts()).map((t) => t.trim()).join() === 'Privacy,hi@acme.example,bsky.app', 'footer links');
  await saved();
  ok(look().brand.links.length === 3 && look().brand.name === 'Acme Gardens', 'saved', JSON.stringify(look()));
});

await step('the logo', async () => {
  await upload('#form-design [data-logo-pick]', '#1565c0');
  await p.waitForSelector('.form-panel .form-brand .form-logo img');
  ok((await p.locator('.form-card--head .form-logo').count()) === 0, 'it sits in the brand header, once');
  await within('#form-design', 'logo.place', 'title');
  ok((await p.locator('.form-card--head .form-logo').count()) === 1 && !(await p.locator('.form-brand .form-logo').count()), 'or above the title');
  await within('#form-design', 'logo.place', '');
  await within('#form-design', 'logo.size', 'large');
  await within('#form-design', 'logo.side', 'right');
  await upload('#form-design [data-dark-pick]', '#ffd54f');
  await p.waitForSelector('.form-logo__dark img', { state: 'attached' });
  ok((await p.locator('.form-logo__light').isVisible()) && (await p.locator('.form-logo__dark').isHidden()), 'the light logo on light cards');
  await within('#form-design', 'mode', 'dark');
  ok((await p.locator('.form-logo__light').isHidden()) && (await p.locator('.form-logo__dark').isVisible()), 'the dark one on dark cards');
  await within('#form-design', 'mode', '');
  await p.check('[data-logo-watermark]');
  await p.waitForFunction(() => /blob:/.test(getComputedStyle(document.querySelector('.form-panel'), '::after').backgroundImage));
  await p.waitForTimeout(300);
  await shot(p, 'b1-brand');
  await p.click('#form-design [data-swatches="accent"] [data-color="#00796b"]');
  await upload('#form-design [data-backdrop-pick]', '#80cbc4', 800, 600);
  await p.waitForFunction(() => /blob:/.test(getComputedStyle(document.querySelector('.form-panel'), '::before').backgroundImage));
  await p.waitForTimeout(300);
  await shot(p, 'b2-backdrop');
  ok((await css(p, '.form-panel .form-brand-foot', 'background-color')) !== 'rgba(0, 0, 0, 0)', 'text over a picture has a backing');
  await saved();
  const l = look();
  ok(l.logo.size === 'large' && l.logo.side === 'right' && l.logo.dark && l.logo.watermark && l.backdrop.image, 'all saved', JSON.stringify(l));
});

await step('a kit from a form', async () => {
  await p.click('[data-kit-create]');
  await p.waitForSelector('.kit-editor[open]');
  ok((await p.inputValue('[data-kit-name]')) === 'Acme Gardens' && !(await p.locator('[data-kit-part]:checked').count()), 'starts with the brand, and nothing optional ticked');
  ok((await p.locator('.kit-editor .has-backdrop').count()) === 0, "so without the form's background");
  await p.check('[data-kit-part="background"]');
  ok((await p.locator('.kit-editor .has-backdrop').count()) === 1, 'ticking it brings that in');
  await p.waitForSelector('.kit-editor .form-brand .form-logo img');
  await p.waitForTimeout(400);
  await shot(p, 'b3-kit-editor');
  ok((await p.locator('.kit-editor [data-themes-section]').isHidden()) && (await p.locator('.kit-editor section[data-part="shapes"]').isHidden()), 'only what the kit sets is shown');
  await p.check('[data-kit-part="shapes"]');
  await within('.kit-editor', 'corners', 'round');
  await p.click('[data-kit-save]');
  await p.waitForSelector('.kit-editor', { state: 'detached' });
  const [kit] = priv(ALICE, K);
  ok(kit.value.include.join() === 'background,shapes' && kit.value.look.corners === 'round' && kit.value.look.brand.name === 'Acme Gardens', 'saved', JSON.stringify(kit));
  await saved();
  ok(form(ONE).brandKit === kit.rkey && look().corners === 'round' && (await p.getAttribute('#form-design [data-kit]', 'aria-pressed')) === 'true', 'and used on the form it came from');
});

await step('a kit on another form', async () => {
  const kit = priv(ALICE, K)[0].rkey;
  await edit(TWO);
  await within('#form-design', 'width', 'wide');
  await p.click('#form-design [data-kit]');
  await p.waitForSelector('.form-panel .form-brand .form-logo img');
  await saved();
  ok(form(TWO).brandKit === kit && look(TWO).accent === '#00796b' && look(TWO).width === 'wide', 'one press; the width it does not set stays', JSON.stringify(look(TWO)));
  await p.click('#form-design [data-design-undo]');
  await p.waitForFunction(() => !document.querySelector('.form-panel .form-brand'));
  await saved();
  ok(!form(TWO).brandKit && look(TWO).width === 'wide', 'undo takes the kit off again');
  await p.click('#form-design [data-kit]');
  await saved();
  await p.click('[data-form-send]');
  await p.click('[data-send-publish]');
  await p.waitForSelector('[data-send-published]:not([hidden])');
  ok(db.questions.get(TWO)?.settings.look.brand.name === 'Acme Gardens' && !JSON.stringify(db.questions.get(TWO)).includes(kit), 'people get the branding, not the kit');
  await p.click('[data-send-qr-toggle]');
  await p.waitForSelector('[data-send-qr-code] svg image');
  await p.waitForTimeout(300);
  await p.locator('[data-send-qr-code]').screenshot({ path: new URL('./.out/screenshots/b4-qr.png', import.meta.url).pathname });
  await edit(ONE);
  await p.click('[data-form-send]');
  await p.click('[data-send-publish]');
  await p.waitForSelector('[data-send-published]:not([hidden])');
});

await step('answering', async () => {
  for (const [name, options] of [
    ['b5-respond', {}],
    ['b6-phone-dark', { viewport: { width: 390, height: 800 }, colorScheme: 'dark' }],
  ]) {
    const r = await open(ALICE, options);
    if (options.colorScheme) await r.addInitScript(() => localStorage.removeItem('docs:theme'));
    await r.goto(`${origin}/app/forms/${ALICE}/${ONE}`);
    await r.waitForSelector('.form-brand .form-logo img', { state: 'attached' });
    await r.waitForFunction(() => /^blob:/.test(document.querySelector('link[rel="icon"]').href) && /blob:/.test(getComputedStyle(document.body, '::before').backgroundImage));
    ok(true, `the logo is the tab's icon, and the picture is behind the form (${name})`);
    const foot = (await r.innerText('.form-page__foot')).trim();
    ok(foot === 'Built using AT Forms by AT Drive', 'the credit', foot);
    ok(await r.locator('.form-brand-foot').isVisible(), 'after the owner’s own footer');
    ok(await r.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits');
    await r.waitForTimeout(400);
    await r.screenshot({ path: new URL(`./.out/screenshots/${name}.png`, import.meta.url).pathname, fullPage: true });
    if (options.colorScheme) ok(await r.locator('.form-logo__dark').isVisible(), 'the dark logo for people who use dark');
    else {
      await r.fill('#q-q1', 'Ada');
      await r.click('[data-fill-next]');
      await r.waitForSelector('text=Thanks!');
      ok((await r.locator('.form-brand').isVisible()) && (await r.locator('.form-brand-foot').isVisible()) && (await r.innerText('.form-page__foot')).trim() === foot, 'and all of it on the thank-you');
    }
    ok(!r.errors.length, 'no page errors (answering)', r.errors);
    for (const k of db.space.keys()) if (k.includes('formResponse')) db.space.delete(k);
  }
});

await step('changing a kit in Settings', async () => {
  await p.goto(`${origin}/app/settings`);
  await p.click('.settings-kit [data-kit-edit]');
  await p.waitForSelector('.kit-editor[open]');
  await p.fill('.kit-editor [data-brand="tagline"]', 'x');
  await p.keyboard.press('Escape');
  await p.waitForSelector('text=Close without saving?');
  ok((await p.locator('.app-dialog').count()) === 1, 'asks once before dropping changes');
  await p.click('text=Keep editing');
  await p.fill('.kit-editor [data-brand="tagline"]', 'Growing since 1975');
  await p.click('.kit-editor [data-swatches="accent"] [data-color="#c2185b"]');
  ok((await css(p, '.kit-editor [data-fill-next]', 'background-color')) === 'rgb(194, 24, 91)', "the sample's buttons have the kit's color, not that of Settings");
  await upload('.kit-editor [data-logo-pick]', '#c2185b');
  await p.waitForFunction(() => !document.querySelector('.kit-editor .form-logo__dark') && document.querySelector('.kit-editor .form-logo img'));
  await p.click('[data-kit-save]');
  await p.waitForSelector('.kit-forms[open]');
  ok((await p.locator('.kit-forms [data-form]').count()) === 2 && !(await p.locator('.kit-forms [data-form]:checked').count()), 'asks which forms to update, with none picked');
  await p.check(`.kit-forms [data-form="${TWO}"]`);
  await shot(p, 'b7-update');
  await p.click('.kit-forms [type="submit"]');
  await p.waitForSelector('.kit-forms', { state: 'detached' });
  ok((await p.innerText('[data-kits-status]')) === 'Updated 1 form.', 'says so');
  ok(look(TWO).accent === '#c2185b' && look(TWO).width === 'wide' && db.questions.get(TWO).settings.look.accent === '#c2185b', 'the one picked, and what people see');
  ok(look(ONE).accent === '#00796b' && db.questions.get(ONE).settings.look.accent === '#00796b' && db.blobs.has(look(ONE).logo.image.ref.$link), 'the other is as it was, logo and all');
  await p.click('.settings-kit [data-kit-forms]');
  await p.waitForSelector('.kit-forms[open]');
  ok((await p.locator('.kit-forms [data-form]').count()) === 1, 'it can still be updated later');
  db.fail.add(`com.atproto.space.putRecord ${D}`);
  await p.check('.kit-forms [data-all]');
  await p.click('.kit-forms [type="submit"]');
  await p.waitForSelector('text=One form wasn');
  ok(await p.locator('.kit-forms [type="submit"]').isEnabled(), 'a failure is said, and can be tried again');
  db.fail.clear();
  db.fail.add('com.atproto.space.putRecord cc.coffeencode.drive.formQuestions');
  await p.click('.kit-forms [type="submit"]');
  await p.waitForFunction(() => /One form wasn/.test(document.querySelector('.kit-forms [data-status]').textContent));
  await p.click('.kit-forms [data-skip]');
  await p.waitForSelector('.kit-forms', { state: 'detached' });
  db.fail.clear();
  await p.click('.settings-kit [data-kit-forms]');
  await p.waitForSelector('.kit-forms[open]');
  ok((await p.locator('.kit-forms [data-form]').count()) === 1, 'a live form that failed halfway is offered again');
  await p.click('.kit-forms [data-skip]');
  await p.waitForSelector('.kit-forms', { state: 'detached' });
});

await step('a form open in another tab', async () => {
  await edit(ONE);
  const [settings] = await Promise.all([p.waitForEvent('popup'), p.evaluate(() => {
    // Opened as a link the test can follow: noopener would hide the new tab.
    const link = document.querySelector('#form-design a[href*="settings-kits"]');
    link.rel = 'opener';
    link.click();
  })]);
  await settings.click('.settings-kit [data-kit-forms]');
  await settings.check('.kit-forms [data-all]');
  await settings.click('.kit-forms [type="submit"]');
  await settings.waitForSelector('.kit-forms', { state: 'detached' });
  await settings.close();
  await p.waitForFunction(() => document.querySelector('.form-panel .form-brand__tagline')?.textContent === 'Growing since 1975');
  await p.fill('[data-form-title]', 'Garden party 2');
  await saved();
  ok(form(ONE).title === 'Garden party 2' && look().accent === '#c2185b' && db.questions.get(ONE).settings.look.accent === '#c2185b' && db.questions.get(ONE).title === 'Garden party 2', 'takes the update, and saves over it with nothing lost', JSON.stringify(look()));
});

await step('more kits, and deleting one', async () => {
  await p.goto(`${origin}/app/settings`);
  await p.click('[data-kit-new]');
  ok((await css(p, '.kit-editor [data-fill-next]', 'background-color')) === 'rgb(114, 72, 185)', 'a new kit starts with the usual look of a form');
  await p.click('[data-kit-save]');
  ok((await p.innerText('[data-kit-status]')) === 'Give the kit a name.', 'a kit needs a name');
  await p.fill('[data-kit-name]', 'Second brand');
  await p.click('.kit-editor [data-emoji-pick="🎵"]');
  await p.click('[data-kit-save]');
  await p.waitForSelector('.kit-editor', { state: 'detached' });
  await p.waitForSelector('.settings-kit >> nth=1');
  await p.locator('#settings-kits').scrollIntoViewIfNeeded();
  await p.waitForTimeout(300);
  await shot(p, 'b8-settings');
  ok(priv(ALICE, K).length === 2, 'two kits');
  const logo = look(TWO).logo.image.ref.$link;
  await p.locator('.settings-kit', { hasText: 'Acme Gardens' }).locator('[data-kit-delete]').click();
  await p.click('.app-dialog button:has-text("Delete kit")');
  await p.waitForFunction(() => document.querySelectorAll('.settings-kit').length === 1);
  ok(priv(ALICE, K).length === 1 && db.blobs.has(logo) && look(TWO).brand.name === 'Acme Gardens', 'forms keep the branding of a deleted kit');
  await edit(TWO);
  await p.waitForSelector('.form-panel .form-brand .form-logo img');
  ok((await p.locator('#form-design [data-kit]').count()) === 1, 'the panel lists the kit that is left');
});

await step('without permission for kits', async () => {
  db.fail.add(`com.atproto.space.listRecords ${K}`);
  await p.goto(`${origin}/app/settings`);
  await p.waitForFunction(() => /sign in again/.test(document.querySelector('[data-kits-status]').textContent));
  ok(await p.locator('[data-feature="sheets"]').isVisible(), 'the rest of Settings still works');
  await edit(ONE);
  await p.waitForFunction(() => document.querySelector('#form-design [data-kits-note]').textContent.includes('sign in again'));
  await p.click('#form-design [data-theme="ocean"]');
  await saved();
  ok(look().accent === '#0b6e99' && look().brand.name === 'Acme Gardens', 'and so does the Design panel; a theme keeps the brand');
  db.fail.clear();
});

await step('kits on a phone', async () => {
  await p.setViewportSize({ width: 390, height: 800 });
  await p.goto(`${origin}/app/settings`);
  await p.click('.settings-kit [data-kit-edit]');
  await p.waitForSelector('.kit-editor[open]');
  await p.waitForTimeout(400);
  await shot(p, 'b9-kit-phone');
  ok(await p.evaluate(() => document.querySelector('.kit-editor').scrollWidth <= innerWidth), 'the kit editor fits');
});

ok(!p.errors.length, 'no page errors', p.errors);
await finish();
