// The look of a form: the Design panel, and everywhere the look is shown.

import { ALICE, BOB, db, finish, key, ok, open, origin, priv, pub, shot, step } from './harness.mjs';
const D = 'cc.coffeencode.drive.form',
  Q = 'cc.coffeencode.drive.formQuestions',
  R = 'cc.coffeencode.drive.formResponse',
  T = 'cc.coffeencode.drive.formTemplate',
  SET = 'cc.coffeencode.docs.settings';
const now = '2026-12-20T10:00:00.000Z',
  FORM = '3laaaaaaaaaaa';
for (const who of [ALICE, BOB]) db.space.set(key(who, SET, 'self'), { $type: SET, theme: 'light', features: ['templates', 'forms'], updatedAt: now });
db.space.set(key(ALICE, D, FORM), {
  $type: D,
  createdAt: now,
  updatedAt: now,
  title: 'Garden party',
  description: 'Tell us if you can come.',
  items: [
    { id: 'q1', type: 'short', title: 'Your name', required: true },
    { id: 'q2', type: 'choice', title: 'Can you come?', options: ['Yes', 'No'], other: true },
    { id: 's', type: 'section', title: 'Food' },
    { id: 'q3', type: 'checkboxes', title: 'What do you eat?', options: ['Bread', 'Soup'] },
    { id: 'q4', type: 'paragraph', title: 'Anything else?' },
  ],
  settings: { accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Shut', confirmation: 'See you there.' },
});
db.blobs = new Map();
const look = () => db.space.get(key(ALICE, D, FORM)).settings.look;
const p = await open(ALICE);
const css = (page, selector, property) => page.locator(selector).first().evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);
const saved = () => p.waitForFunction(() => /^Saved/.test(document.querySelector('[data-form-status]').textContent));
const edit = async () => {
  await p.goto(`${origin}/app/forms/${FORM}`);
  await p.waitForSelector('.form-item');
};
const design = async () => {
  await p.click('[data-form-design]');
  await p.waitForSelector('[data-theme="party"]');
};
const pick = (field, value) => p.locator(`[data-choice="${field}"][value="${value}"]`).check({ force: true });
const PURPLE = 'rgb(114, 72, 185)';

await step('a form without a look', async () => {
  await edit();
  ok(!(await p.locator('.has-look').count()) && (await css(p, '[data-form-head]', 'border-top-color')) === PURPLE, 'looks as it always did');
  await design();
  await p.waitForTimeout(800);
  await shot(p, 'd1-panel');
  ok((await p.getAttribute('[data-theme="standard"]', 'aria-pressed')) === 'true', 'the standard theme is current');
  ok((await css(p, '.doc-bar__share', 'background-color')) === PURPLE, "the app's own bar");
});

await step('picking a theme', async () => {
  for (const id of ['ocean', 'forest', 'cafe', 'sunset', 'notebook', 'press', 'studio', 'bold', 'midnight', 'terminal', 'party']) {
    await p.click(`[data-theme="${id}"]`);
    ok((await p.getAttribute(`[data-theme="${id}"]`, 'aria-pressed')) === 'true', `${id} is current`);
    await p.waitForTimeout(150);
    await shot(p, `d2-theme-${id}`);
  }
  ok(/Fredoka/.test(await css(p, '.form-edit__title', 'font-family')) && /Nunito/.test(await css(p, '.form-item__title', 'font-family')), 'its fonts are used');
  ok((await css(p, '.doc-bar__share', 'background-color')) === PURPLE, "the app's bar keeps its colors");
  await saved();
  ok(look().accent === '#c0267e' && look().pattern === 'dots', 'saved with the form', JSON.stringify(look()));
});

await step('undo', async () => {
  await p.click('[data-design-undo]');
  ok((await p.getAttribute('[data-theme="terminal"]', 'aria-pressed')) === 'true', 'goes back a theme');
  await p.click('[data-theme="party"]');
});

await step('banner, logo and the rest', async () => {
  for (const art of ['glow', 'waves', 'hills', 'bubbles', 'blocks', 'confetti']) {
    await p.click(`[data-art="${art}"]`);
    ok(await p.locator(`.form-cover .form-art--${art}`).isVisible(), `${art} banner`);
    await p.waitForTimeout(100);
    await shot(p, `d3-art-${art}`);
  }
  await p.click('[data-emoji-pick="🎉"]');
  ok((await p.innerText('.form-logo')) === '🎉', 'an emoji for a logo');
  await p.fill('[data-emoji-input]', 'x🌻y');
  ok((await p.innerText('.form-logo')) === '🌻', 'any other emoji');
  await pick('corners', 'square');
  await pick('align', 'center');
  await pick('textSize', 'large');
  await p.click('[data-swatches="accent"] [data-color="#8a5a00"]');
  await p.click('[data-swatches="background"] [data-color="#14213d"]');
  ok(await p.locator('[data-accent-note]').isHidden(), 'a color that can be read is used as it is');
  await p.locator('[data-custom="accent"]').fill('#ffee58');
  ok((await p.locator('[data-accent-note]').isVisible()) && (await css(p, '[data-form-head]', 'border-top-color')) !== 'rgb(255, 238, 88)', 'a pale one is deepened, and that is said');
  await p.click('[data-swatches="accent"] [data-color="#8a5a00"]');
  await p.waitForTimeout(200);
  await shot(p, 'd4-custom');
  await saved();
  const l = look();
  ok(l.cover.art === 'confetti' && l.logo.emoji === '🌻' && l.corners === 'square' && l.align === 'center' && l.textSize === 'large' && l.accent === '#8a5a00' && l.background === '#14213d', 'all saved', JSON.stringify(l));
});

await step('uploads', async () => {
  const upload = async (button, width) => {
    const image = await p.evaluate((w) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: 400 });
      const c = canvas.getContext('2d');
      c.fillStyle = '#1565c0';
      c.fillRect(0, 0, w, 400);
      c.fillStyle = '#ffb300';
      c.fillRect(0, 280, w, 120);
      return canvas.toDataURL('image/png').split(',')[1];
    }, width);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click(button)]);
    await chooser.setFiles({ name: 'b.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  };
  await upload('[data-cover-pick]', 1200);
  await p.waitForSelector('.form-cover img');
  await p.waitForSelector('[data-suggested]:not([hidden]) .form-swatch');
  const suggested = await p.locator('[data-suggested] .form-swatch').evaluateAll((all) => all.map((el) => el.dataset.color));
  ok(suggested[0] === '#1565c0' && suggested[1]?.startsWith('#ffb'), "suggests the banner's colors", suggested.join());
  await p.fill('[data-cover-alt]', 'Sea and sand');
  ok((await p.getAttribute('.form-cover img', 'alt')) === 'Sea and sand', 'alt text');
  await pick('cover.height', 'tall');
  await upload('[data-logo-pick]', 700);
  await p.waitForSelector('.form-logo img');
  await p.waitForTimeout(300);
  await shot(p, 'd5-uploads');
  await saved();
  ok(db.blobs.has(look().cover.image.ref.$link) && !look().cover.art && look().cover.alt === 'Sea and sand' && look().logo.image, 'saved as blobs', JSON.stringify(look()));
  const cid = look().cover.image.ref.$link;
  await p.click('[data-cover-remove]');
  await saved();
  ok(!look().cover && !db.blobs.has(cid), 'removing the banner lets the PDS delete it');
  db.fail.add('com.atproto.repo.uploadBlob undefined');
  await p.click('[data-design-undo]');
  await p.waitForFunction(() => /not uploaded/.test(document.querySelector('[data-form-status]').textContent));
  ok(!(await p.locator('.form-cover').count()) && (await p.locator('[data-design-undo]').isEnabled()), "undo changes nothing if it can't be uploaded again");
  db.fail.clear();
  await p.click('[data-design-undo]');
  await p.waitForSelector('.form-cover img');
  await saved();
  ok(look().cover?.image.ref.$link === cid && look().cover.alt === 'Sea and sand' && db.blobs.has(cid), 'undo brings it back, uploaded again', JSON.stringify(look()));
  await p.locator('[data-design-file]').setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  ok((await p.innerText('[data-form-status]')) === 'Choose an image file.' && look().logo.image, 'refuses other files');
});

await step('fonts', async () => {
  await p.selectOption('[data-font="headingFont"]', 'Lora');
  ok(/Lora/.test(await css(p, '.form-edit__title', 'font-family')), 'a listed font');
  await p.selectOption('[data-font="bodyFont"]', '…more');
  await p.fill('[data-fonts-search]', 'Kalam');
  await p.click('[data-fonts-list] button >> nth=0');
  ok(/Kalam/.test(await css(p, '.form-item__title', 'font-family')) && /Lora/.test(await css(p, '.form-edit__title', 'font-family')), 'a searched font goes where it was asked for');
  ok((await p.locator('[data-font="bodyFont"]').inputValue()) === 'Kalam', 'and is listed');
});

await step('settings', async () => {
  await p.click('[data-form-tab="settings"]');
  ok(await p.locator('#form-design').isHidden(), 'the panel closes on other tabs');
  ok((await css(p, '.form-panel:not([hidden]) .form-card', 'background-color')) === 'rgb(255, 255, 255)', 'and they keep the usual look');
  for (const setting of ['progressBar', 'numbers']) await p.check(`[data-setting="${setting}"]`);
  await p.fill('[data-setting-text="submitLabel"]', 'Count me in');
  await shot(p, 'd6-settings');
  await p.click('[data-open-ending]');
  ok(await p.locator('[data-form-panel="questions"]').isVisible(), 'the message after answering is with the questions');
  await p.fill('[data-setting-text="thanksHeading"]', 'Wonderful!');
  await p.check('[data-setting="celebrate"]');
  await saved();
  await edit();
  ok(/Kalam/.test(await css(p, '.form-item__title', 'font-family')) && (await p.locator('.form-cover img').count()) === 1, 'all there after opening it again');
  const { submitLabel, thanksHeading, numbers } = db.space.get(key(ALICE, D, FORM)).settings;
  ok(submitLabel === 'Count me in' && thanksHeading === 'Wonderful!' && numbers, 'settings saved');
});

await step('preview', async () => {
  await p.click('[data-form-preview]');
  await p.waitForSelector('.form-preview .form-cover img');
  await p.waitForTimeout(400);
  await shot(p, 'd7-preview');
  ok((await css(p, '.form-preview__canvas', 'background-color')) === 'rgb(20, 33, 61)' && (await css(p, '.form-preview__bar', 'background-color')) === 'rgb(255, 255, 255)', 'only the form is dressed');
  ok((await p.innerText('.form-preview .form-fill__question >> nth=0')).startsWith('1. Your name'), 'questions are numbered');
  await p.fill('.form-preview #q-q1', 'A');
  await p.click('.form-preview [data-fill-next]');
  ok((await p.getAttribute('[data-fill-progress]', 'aria-valuenow')) === '2' && (await p.innerText('.form-preview [data-fill-next]')) === 'Count me in', 'progress and the button');
  ok((await p.innerText('.form-preview .form-fill__question >> nth=0')).startsWith('3. '), 'numbers go on over pages');
  await p.click('[data-preview-close]');
});

await step('answering', async () => {
  await p.click('[data-form-send]');
  await p.click('[data-send-publish]');
  await p.waitForSelector('[data-send-published]:not([hidden])');
  await p.waitForTimeout(300);
  const questions = db.space.get(key(ALICE, Q, 'self'));
  ok(questions?.settings.look.cover.alt === 'Sea and sand', 'the questions people see have the look');
  const r = await open(ALICE);
  await r.goto(`${origin}/app/forms/${ALICE}/${FORM}`);
  await r.waitForSelector('.form-cover img');
  await r.waitForTimeout(500);
  await shot(r, 'd8-respond');
  ok((await css(r, 'body', 'background-color')) === 'rgb(20, 33, 61)' && /Lora/.test(await css(r, '.form-fill__title', 'font-family')), 'the page has the look');
  await r.fill('#q-q1', 'Ada');
  await r.click('[data-fill-next]');
  await r.click('[data-fill-next]');
  await r.waitForSelector('text=Wonderful!');
  await r.waitForSelector('.form-confetti', { state: 'attached' });
  await r.waitForTimeout(900);
  await shot(r, 'd9-thanks');
  ok((await r.locator('.form-cover img').count()) === 1 && priv(ALICE, R).length === 1, 'and so has the thank-you');
  await r.waitForSelector('.form-confetti', { state: 'detached' });
  ok(!r.errors.length, 'no page errors (answering)', r.errors);
  const phone = await open(ALICE, { viewport: { width: 390, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
  db.space.delete(key(ALICE, R, 'self'));
  // The person's own light or dark setting, not the owner's.
  await phone.addInitScript(() => localStorage.removeItem('docs:theme'));
  await phone.goto(`${origin}/app/forms/${ALICE}/${FORM}`);
  await phone.waitForSelector('.form-cover img');
  await phone.waitForTimeout(300);
  await shot(phone, 'd10-phone-dark');
  ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone');
  ok((await css(phone, '.form-card', 'background-color')) !== 'rgb(255, 255, 255)', 'dark for people who use dark');
});

await step('templates', async () => {
  await p.click('[data-send-published] [data-send-close]');
  await p.click('.doc-menubar__item >> nth=0');
  await p.click('text=Save as template…');
  await p.fill('.app-dialog input[type=text]', 'Party');
  await p.click('text=Save template');
  await p.waitForSelector('.app-toast a');
  const [template] = priv(ALICE, T);
  ok(template.value.form.settings.look.headingFont === 'Lora', 'a template keeps the look');
  await p.goto(`${origin}/app/form-templates/${template.rkey}`);
  await p.waitForSelector('[data-template-article] .form-cover img');
  await p.waitForTimeout(500);
  await shot(p, 'd11-template');
  ok((await css(p, '.shared-bar .button--primary', 'background-color')) === PURPLE, "the page's own buttons don't");
  await p.click('button:has-text("Publish as template")');
  await p.click('.app-dialog .button--primary');
  await p.waitForSelector('text=Your template is public');
  await p.goto(`${origin}/app/forms`);
  await p.waitForSelector('.template-thumb.has-look .form-cover');
  await p.waitForTimeout(500);
  await shot(p, 'd12-row');
  await p.goto(`${origin}/app/form-templates/${template.rkey}/edit`);
  await p.waitForSelector('.form-panel.has-look');
  await design();
  await p.click('[data-theme="forest"]');
  await p.click('[data-form-template-done]');
  await p.waitForSelector('[data-template-outdated]:not([hidden])');
  const S = 'cc.coffeencode.drive.formTemplateShare';
  ok(
    priv(ALICE, T)[0].value.form.settings.look.accent === '#2f6b3c' && pub(ALICE, S)[0].value.form.settings.look.accent === '#8a5a00',
    'a template can be dressed too, and its public copy waits to be updated',
  );
  const url = `${origin}/app/form-templates/${ALICE}/${template.rkey}`;
  const v = await open('', { viewport: { width: 1200, height: 630 } });
  await v.goto(`${url}?view=og`);
  await v.waitForSelector('[data-shared-ready]');
  await shot(v, 'd13-og');
  const b = await open(BOB);
  await b.goto(url);
  const uploads = db.uploads;
  await b.click('[data-template-use]');
  await b.waitForURL('**/app/forms/*');
  ok(db.uploads > uploads && priv(BOB, D)[0].value.settings.look.cover.alt === 'Sea and sand', "Bob's form has the look, with his own copies of its images");
  ok(!b.errors.length && !v.errors.length, 'no page errors (templates)', [...b.errors, ...v.errors]);
});

await step('reset, phone and keyboard', async () => {
  await p.setViewportSize({ width: 390, height: 800 });
  await edit();
  await design();
  await p.waitForTimeout(500);
  await shot(p, 'd14-phone-panel');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the editor fits a phone');
  await p.click('[data-design-reset]');
  ok(!(await p.locator('.form-panel.has-look').count()) && !(await p.locator('.form-cover').count()), 'back to the usual look');
  await saved();
  ok(look() === undefined, 'with nothing left of it');
  await p.keyboard.press('Escape');
  ok((await p.locator('#form-design').isHidden()) && (await p.evaluate(() => document.activeElement.matches('[data-form-design]'))), 'Escape closes it');
});

ok(!p.errors.length, 'no page errors', p.errors);
await finish();
