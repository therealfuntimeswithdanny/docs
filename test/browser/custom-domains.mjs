// Custom domains: adding one in Settings, putting a shared document on it from
// the Share dialog, and reading it on that domain.

import { ALICE, db, finish, key, ok, open, origin, shot, step } from './harness.mjs';

const N = 'cc.coffeencode.docs.';
const now = '2026-12-20T10:00:00.000Z';
const doc = { title: 'On my domain', pages: [{ blocks: [{ block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Hello from my own address.' } }] }] };
db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, theme: 'light', features: ['customDomains', 'docSharing'], updatedAt: now });
db.space.set(key(ALICE, `${N}document`, '3labc'), { $type: `${N}document`, createdAt: now, updatedAt: now, title: doc.title, document: doc });
db.repo.set(key(ALICE, `${N}share`, '3labc'), { $type: `${N}share`, createdAt: now, updatedAt: now, title: doc.title, document: doc });

// The Worker's domains API, pretend.
const list = { domains: [{ hostname: 'docs.alice.example', status: 'active', createdAt: 1 }], items: [], limit: 3, mayAsk: true };
const sent = [], asked = [];
const api = async (route) => {
  const request = route.request();
  const path = new URL(request.url()).pathname.split('/').map(decodeURIComponent).slice(4);
  if (request.method() === 'GET') return route.fulfill({ json: list });
  if (request.method() === 'PUT' && path[0] === 'request') {
    asked.push(request.postDataJSON());
    return route.fulfill({ json: { ok: true } });
  }
  if (request.method() === 'PUT') {
    const [, kind, rkey] = path;
    const { hostname, slug } = request.postDataJSON();
    const item = { kind, rkey, hostname, ...(slug ? { slug } : {}) };
    sent.push(item);
    list.items = [item];
    return route.fulfill({ json: item });
  }
  if (request.method() === 'POST' && !path.length) {
    const added = { hostname: request.postDataJSON().hostname, status: 'pending', createdAt: 2 };
    list.domains.push(added);
    return route.fulfill({ json: added });
  }
  return route.fulfill({ json: list.domains.at(-1) });
};

await step('before it is set up on the server', async () => {
  const page = await open(ALICE);
  await page.route('**/api/domains/**', (route) => route.fulfill({ status: 503, json: { error: 'NotAvailable' } }));
  await page.goto(`${origin}/app/settings`);
  await page.locator('[data-domains-status]', { hasText: 'Custom domains aren\'t available yet.' }).waitFor();
  ok(!await page.locator('[data-domains-add]').isVisible(), 'nothing to add one with');
  await page.goto(`${origin}/app/document/3labc`);
  await page.waitForSelector('.ProseMirror');
  await page.click('.doc-bar__share');
  await page.waitForSelector('[data-share-copy]:enabled');
  await page.waitForTimeout(500);
  ok(!await page.locator('[data-share-domain]').isVisible(), 'and the Share dialog leaves it out');
  ok((await page.getAttribute('[data-share-copy]', 'title')).startsWith(origin), 'the usual link still works');
  ok(!page.errors.length, 'no errors on the page', page.errors);
});

await step('settings', async () => {
  const page = await open(ALICE);
  await page.route('**/api/domains/**', api);
  await page.goto(`${origin}/app/settings`);
  await page.waitForSelector('.settings-domain');
  await page.fill('[data-domains-add] input', 'alice.example');
  await page.click('[data-domains-add] button');
  await page.waitForSelector('.settings-domain[data-status="pending"]');
  const card = page.locator('.settings-domain[data-status="pending"]');
  ok((await card.innerText()).includes('_atdrive.alice.example') && (await card.innerText()).includes(`did=${ALICE}`), 'the TXT record to add is shown');
  ok(await card.locator('[data-domain-root]').isVisible(), 'a root domain is warned about');
  await page.getByText('2 of 3 domains used.').waitFor();
  await page.fill('[data-domains-add] input', 'third.example');
  await page.click('[data-domains-add] button');
  await page.getByText('3 of 3 domains used. To add another, remove one first or ask for more.').waitFor();
  ok(!await page.locator('[data-domains-add]').isVisible(), 'at the limit there’s nothing to add one with');
  await page.click('[data-domains-ask]');
  await shot(page, 'domains-settings');
  await page.fill('[data-domains-request] input', '5');
  await page.fill('[data-domains-request] textarea', 'For my clubs');
  await page.click('[data-domains-request] button[type="submit"]');
  await page.getByText('You asked for 5 on').waitFor();
  ok(asked[0]?.domains === 5 && asked[0].note === 'For my clubs', 'asking for more is sent', asked);
  ok(await page.locator('[data-domains-ask]').innerText() === 'Change your request', 'and can be changed');
  ok(!await page.locator('[data-domains-manage]').isVisible() && !page.errors.length, 'nothing about answering them', page.errors);
});

await step('share dialog', async () => {
  const page = await open(ALICE);
  await page.route('**/api/domains/**', api);
  await page.goto(`${origin}/app/document/3labc`);
  await page.waitForSelector('.ProseMirror');
  await page.click('[data-action="share"], .doc-bar__share');
  await page.waitForSelector('[data-domain-row]:not([hidden])');
  await page.selectOption('[data-domain-select]', 'docs.alice.example');
  await page.fill('[data-domain-slug]', 'hello');
  await page.click('[data-domain-save]');
  await page.waitForFunction(() => document.querySelector('[data-domain-note]').textContent.includes('https://docs.alice.example/hello'));
  ok(sent[0]?.kind === 'document' && sent[0].rkey === '3labc', 'the document is put on the domain', sent);
  ok((await page.getAttribute('[data-share-copy]', 'title')) === 'https://docs.alice.example/hello', 'Copy link gives the domain address');
  await shot(page, 'domains-share');
});

await step('read on the domain', async () => {
  const page = await open('');
  // What the Worker serves: the shared page, told whose file it is.
  await page.route(`${origin}/hello`, async (route) => {
    const html = await (await page.request.get(`${origin}/app/document/${ALICE}/3labc`)).text();
    const marker = JSON.stringify({ kind: 'document', did: ALICE, rkey: '3labc', app: 'https://docs.coffeencode.cc' });
    await route.fulfill({ contentType: 'text/html', body: html.replace('</head>', `<script type="application/json" id="docs-domain">${marker}</script></head>`) });
  });
  await page.goto(`${origin}/hello`);
  await page.waitForSelector('[data-shared-ready]');
  ok((await page.locator('[data-shared-article]').innerText()).includes('Hello from my own address.'), 'the document is shown at the slug');
  ok(new URL(page.url()).pathname === '/hello', 'and stays there', page.url());
  const signin = await page.getAttribute('[data-shared-action="signin"]', 'href');
  ok(signin.startsWith('https://docs.coffeencode.cc/app/login?redirectUrl='), 'signing in goes to the app', signin);
});

await step('a presentation', async () => {
  const drive = 'cc.coffeencode.drive.';
  const { newDeck } = await import('../../src/client/decks/themes.ts');
  const deck = newDeck();
  deck.slides[0].items[0].text = { paras: [{ runs: [{ t: 'Slides at my address' }] }] };
  const record = { createdAt: now, updatedAt: now, title: 'A talk', deck };
  db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, theme: 'light', features: ['customDomains', 'decks'], updatedAt: now });
  db.space.set(key(ALICE, `${drive}deck`, '3ldeck'), { $type: `${drive}deck`, ...record });
  db.repo.set(key(ALICE, `${drive}deckShare`, '3ldeck'), { $type: `${drive}deckShare`, ...record });
  list.items = [];
  const page = await open(ALICE);
  await page.route('**/api/domains/**', api);
  await page.goto(`${origin}/app/decks/3ldeck`);
  await page.click('.doc-bar [data-action="share"]');
  await page.waitForSelector('[data-domain-row]:not([hidden])');
  await page.selectOption('[data-domain-select]', 'docs.alice.example');
  await page.fill('[data-domain-slug]', 'talk');
  await page.click('[data-domain-save]');
  await page.waitForFunction(() => document.querySelector('[data-domain-note]').textContent.includes('https://docs.alice.example/talk'));
  ok(sent.at(-1).kind === 'deck' && sent.at(-1).rkey === '3ldeck', 'a presentation goes on the domain too', sent.at(-1));

  const reader = await open('');
  await reader.route(`${origin}/talk`, async (route) => {
    const html = await (await reader.request.get(`${origin}/app/decks/${ALICE}/3ldeck`)).text();
    const marker = JSON.stringify({ kind: 'deck', did: ALICE, rkey: '3ldeck', app: 'https://docs.coffeencode.cc' });
    await route.fulfill({ contentType: 'text/html', body: html.replace('</head>', `<script type="application/json" id="docs-domain">${marker}</script></head>`) });
  });
  await reader.goto(`${origin}/talk`);
  await reader.waitForSelector('[data-shared-ready]');
  ok((await reader.locator('[data-shared-stage]').innerText()).includes('Slides at my address'), 'and is shown there, on the page for viewing it');
  ok(new URL(reader.url()).pathname === '/talk' && !reader.errors.length, 'with nothing going wrong', reader.errors);
  ok((await reader.getAttribute('[data-shared-action="signin"]', 'href')).startsWith('https://docs.coffeencode.cc/app/login'), 'copying it goes to the app');
});

await step('send dialog', async () => {
  db.space.set(key(ALICE, `${N}settings`, 'self'), { $type: `${N}settings`, theme: 'light', features: ['customDomains', 'forms', 'formLogic'], updatedAt: now });
  db.space.set(key(ALICE, 'cc.coffeencode.drive.form', '3lform'), {
    $type: 'cc.coffeencode.drive.form', createdAt: now, updatedAt: now, title: 'Survey', published: true,
    items: [{ id: 'q1', type: 'short', title: 'Name' }], settings: { linkValues: ['ref'] },
  });
  list.items = [{ kind: 'form', rkey: '3lform', hostname: 'docs.alice.example', slug: 'survey' }];
  const page = await open(ALICE);
  await page.route('**/api/domains/**', api);
  await page.goto(`${origin}/app/forms/3lform`);
  await page.click('[data-form-send]');
  await page.waitForFunction(() => document.querySelector('[data-send-link]').value.startsWith('https://docs.alice.example/survey'));
  await page.fill('[data-send-values] input', 'poster');
  const link = await page.inputValue('[data-send-link]');
  ok(link === 'https://docs.alice.example/survey?ref=poster', 'the link uses the domain and keeps its values', link);
  ok((await page.getAttribute('[data-send-open]', 'href')) === link, 'and so does Open');
  await page.click('[data-send-qr-toggle]');
  await page.waitForSelector('[data-send-qr-code] svg', { state: 'visible' });
  ok(true, 'with a QR code');
});

await finish();
