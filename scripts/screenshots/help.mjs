// The help section's screenshots (help/images/), taken by scripts/screenshots.mjs:
//
//   npm run help-screenshots
//   npm run help-screenshots -- --only sheets-filter
//
// `demo` opens one of the site's own demos; the rest open the demo files in
// demo.ts. Use one in a page by its light picture's name: ![What it shows](../images/sheets-filter-light.png).
import { FORM_STARTERS } from '../../src/client/templates/formStarters.ts';
import { SHEET_STARTERS } from '../../src/client/templates/sheetStarters.ts';
import { STARTERS } from '../../src/client/templates/starters.ts';
import { TEMPLATE_KINDS, templateShareUri } from '../../src/shared/templates.ts';

const size = [1100, 720].map((shot) => (shot.demo ? { ...shot, act: async (page) => { await plain(page); await shot.act?.(page); } } : shot));
const ALL = 'features=docSharing,sheets,forms,decks,templates,groups,images';
const menu = (name) => (page) => page.click(`.doc-menubar__item >> text="${name}"`);
const pick = async (page, name, item) => { await menu(name)(page); await page.click(`.doc-menu__item:has-text("${item}")`); };
// The demos say what they are; the help section's pictures needn't.
const plain = (page) => page.addStyleTag({ content: '.doc-bar__demo, .doc-bar__start { display: none !important; }' });
const goTo = async (page, cells) => { await page.fill('[data-sheet-name-box]', cells); await page.press('[data-sheet-name-box]', 'Enter'); };

// The marketplace, listing some of the built-in starters as if people had
// published them.
const marketplace = async (page) => {
  const all = [['sheet', SHEET_STARTERS[0], 'robin', 48, 210], ['document', STARTERS[0], 'sam', 31, 164], ['form', FORM_STARTERS[0], 'robin', 22, 97], ['document', STARTERS[1], 'noor', 17, 80]]
    .map(([kind, { title, description, body }, who, likes, uses], i) => {
      const did = `did:plc:${who.padEnd(24, 'a')}`, rkey = `3demo2222222${i + 2}`;
      return {
        who, record: { title, description, [TEMPLATE_KINDS[kind].field]: body, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' },
        listed: { uri: templateShareUri(kind, did, rkey), kind, did, rkey, title, description, category: '', tags: [], createdAt: 0, updatedAt: 0, likes, uses },
      };
    });
  const headers = { 'access-control-allow-origin': '*' };
  await page.route('**/api/market/templates*', (route) => route.fulfill({ json: { templates: all.map(({ listed }) => listed), more: false, tags: ['meetings', 'budget', 'team', 'feedback', 'home'] } }));
  await page.route('https://plc.directory/**', (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.slice(1)), { who } = all.find(({ listed }) => listed.did === id);
    return route.fulfill({ headers, json: { id, alsoKnownAs: [`at://${who}.example.com`], service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] } });
  });
  await page.route('https://public.api.bsky.app/**', (route) => {
    const did = new URL(route.request().url()).searchParams.get('actor'), { who } = all.find(({ listed }) => listed.did === did);
    return route.fulfill({ headers, json: { did, handle: `${who}.example.com` } });
  });
  await page.route('https://pds.example/**', (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const found = all.find(({ listed }) => listed.did === asked.get('repo') && listed.rkey === asked.get('rkey'));
    return route.fulfill({ headers, json: { uri: found.listed.uri, cid: 'bafyreiabcdefghijklmnop', value: found.record } });
  });
};

export const helpShots = ({ slide, panel }) => [
  { name: 'drive-files', home: '/app', size, query: ALL },
  { name: 'drive-grid', home: '/app', size, query: ALL, act: (page) => page.click('[data-home-layout="grid"]') },
  { name: 'drive-folder', home: '/app', size, query: ALL, act: (page) => page.click('.doc-list [data-move] >> nth=1') },
  { name: 'drive-tags', home: '/app', size, query: ALL, act: (page) => page.click('.doc-list [data-tags] >> nth=0') },
  { name: 'drive-private', home: '/app', size: [1100, 920], query: `${ALL},privateFiles`, act: async (page) => {
    await page.click('[data-menu-button="upload"]');
    await page.click('[data-home-upload-private]');
    await page.setInputFiles('[data-files-input]', ['Tax return.pdf', 'Passport scan.png', 'Recovery codes.txt'].map((name, i) => ({ name, mimeType: '', buffer: Buffer.alloc(400_000 * (i + 1)) })));
    await page.fill('[data-password]', 'otter lamp river');
    await page.fill('[data-again]', 'otter lamp river');
  } },
  { name: 'drive-settings', shell: 'demo-settings', settings: true, size, query: 'features=sheets,templates', act: (page) => page.evaluate(() => document.querySelector('#settings-beta').scrollIntoView()) },
  { name: 'drive-share', doc: 'field-notes', size, query: 'features=docSharing', act: (page) => page.click('.doc-bar [data-action="share"]') },
  { name: 'drive-share-link', doc: 'field-notes', size, query: 'features=docSharing&shared=field-notes', act: async (page) => {
    await page.click('.doc-bar [data-action="share"]');
    await page.click('[data-share-qr-toggle]');
  } },
  { name: 'drive-history', doc: 'proposal', size, act: async (page) => {
    await page.click('.doc-bar__actions [data-action="versionHistory"]');
    await page.locator('[data-version-list] button').nth(1).click();
  } },
  { name: 'drive-templates', shell: 'demo-docs', home: '/app/docs', size, query: ALL },
  { name: 'drive-marketplace', at: '/marketplace', size, before: marketplace, act: (page) => page.waitForFunction(() => document.querySelectorAll('.market-card .template-thumb > *').length >= 4) },

  { name: 'docs-editor', doc: 'field-notes', size },
  { name: 'docs-menu', doc: 'field-notes', size, act: async (page) => {
    await page.click('.ProseMirror li >> nth=2');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
  } },
  { name: 'docs-find', doc: 'field-notes', size, act: async (page) => {
    await pick(page, 'Edit', 'Find and replace');
    await page.fill('[data-find-input]', 'the');
  } },
  { name: 'docs-spelling', doc: 'spelling', size, spell: true, act: async (page) => {
    await page.locator('.doc-lint--spelling').first().click({ timeout: 20000 });
  } },
  { name: 'docs-download', doc: 'field-notes', size: [1100, 860], act: menu('File') },

  { name: 'sheets-editor', demo: 'sheets', size },
  { name: 'sheets-formula', demo: 'sheets', size, act: async (page) => {
    await goTo(page, 'B12');
    await page.keyboard.type('=SU');
  } },
  { name: 'sheets-filter', sheet: 'garden-budget', size, act: async (page) => {
    await goTo(page, 'A1:E8');
    await pick(page, 'Data', 'Filter');
    await goTo(page, 'B1');
    await page.keyboard.press('Alt+ArrowDown');
  } },
  { name: 'sheets-list', sheet: 'garden-budget', size, act: async (page) => {
    await goTo(page, 'B2:B8');
    await pick(page, 'Data', 'Dropdown list');
  } },
  { name: 'sheets-colors', sheet: 'garden-budget', size, act: async (page) => {
    await goTo(page, 'E2:E8');
    await pick(page, 'Format', 'Conditional formatting');
  } },
  { name: 'sheets-chart', demo: 'sheets', size, act: async (page) => {
    await goTo(page, 'A13:B17');
    await pick(page, 'Insert', 'Chart');
  } },

  { name: 'decks-editor', shell: 'demo-deck', deck: 'cleanup', size, act: (page) => slide(page, 1) },
  { name: 'decks-theme', shell: 'demo-deck', deck: 'cleanup', size, act: (page) => panel(page, 0, 'design') },
  { name: 'decks-animate', shell: 'demo-deck', deck: 'cleanup', size, act: (page) => panel(page, 1, 'animate') },

  { name: 'forms-editor', demo: 'forms', size },
  { name: 'forms-theme', demo: 'forms', size, act: (page) => page.click('[data-form-design]') },
  { name: 'forms-settings', demo: 'forms', size, act: (page) => page.click('[data-form-tab="settings"]') },
  { name: 'forms-responses', demo: 'forms', size, act: (page) => page.click('[data-form-tab="responses"]') },
  { name: 'forms-logic', demo: 'forms', size, act: async (page) => {
    await page.click('[data-form-logic]');
    await page.click('[data-form-logic-panel] >> text=Add rule');
    const question = page.locator('[data-logic-question]').first();
    await question.selectOption({ label: (await question.locator('option').allInnerTexts()).find((text) => /shift/.test(text)) });
    await page.locator('[data-logic-values] input[type="checkbox"]').first().check();
    await page.locator('[data-form-logic-panel] label', { hasText: 'What can you bring?' }).locator('input[type="checkbox"]').check({ timeout: 8000 });
  } },
  { name: 'forms-preview', demo: 'forms', size, act: (page) => page.click('[data-form-preview]') },
  { name: 'forms-send', shell: 'demo-form', form: 'potluck', size, act: (page) => page.click('[data-form-send]') },
].map((shot) => (shot.demo ? { ...shot, act: async (page) => { await plain(page); await shot.act?.(page); } } : shot));
