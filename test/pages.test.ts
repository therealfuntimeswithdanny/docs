import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KEPT_PAGES, PAGES, pageAsset, pageFile, pageFor, pagePath, pageScript, type PageId } from '../src/shared/pages.ts';
import { routeFor } from '../src/worker/routes.ts';

const DID = 'did:plc:abcdefghijklmnopqrstuvwx';

const cases: Array<[string, PageId]> = [
  ['/app/groups', 'groups'],
  ['/app/groups/did:plc:abc/3abc', 'group'],
  ['/app/groups/did:plc:abc/3abc/document/3def', 'group-document'],
  ['/app/groups/did:plc:abc/3abc/sheet/3def', 'group-sheet'],
  ['/app/groups/did:plc:abc/3abc/form/3def', 'group-form'],
  ['/app/groups/did:plc:abc/3abc/deck/3def', 'group-deck'],
  ['/app/shared/did:plc:abc/3abc', 'group-document'],
  ['/app/live-admin', 'live-admin'],
  ['/app', 'all'],
  ['/app/', 'all'],
  ['/app/docs', 'docs'],
  ['/app/folders', 'folders'],
  ['/app/folders/3lxyz', 'folders'],
  ['/app/sheets', 'sheets'],
  ['/app/sheets/3lxyz', 'sheet'],
  [`/app/sheets/${DID}/3lxyz`, 'shared-sheet'],
  ['/app/forms', 'forms'],
  ['/app/forms/3lxyz', 'form'],
  [`/app/forms/${DID}/3lxyz`, 'respond'],
  ['/app/decks', 'decks'],
  ['/app/decks/3lxyz', 'deck'],
  [`/app/decks/${DID}/3lxyz`, 'shared-deck'],
  ['/app/document/3lxyz', 'document'],
  [`/app/document/${DID}/3lxyz`, 'shared-document'],
  ['/app/document/template/3lxyz', 'template'],
  ['/app/document/template/meeting-notes', 'template'],
  ['/app/document/template/3lxyz/edit', 'template-edit'],
  [`/app/document/template/${DID}/3lxyz`, 'shared-template'],
  ['/app/sheet/template/3lxyz', 'sheet-template'],
  ['/app/sheet/template/3lxyz/edit', 'sheet-template-edit'],
  [`/app/sheet/template/${DID}/3lxyz`, 'shared-sheet-template'],
  ['/app/form/template/3lxyz', 'form-template'],
  ['/app/form/template/3lxyz/edit', 'form-template-edit'],
  [`/app/form/template/${DID}/3lxyz`, 'shared-form-template'],
  ['/app/deck/template/3lxyz', 'deck-template'],
  ['/app/deck/template/3lxyz/edit', 'deck-template-edit'],
  [`/app/deck/template/${DID}/3lxyz`, 'shared-deck-template'],
  ['/app/settings', 'settings'],
  ['/marketplace', 'marketplace'],
  ['/app/login', 'login'],
  ['/app/signup', 'signup'],
  ['/new', 'new'],
  ['/new/', 'new'],
  ['/demo/docs', 'demo-document'],
  ['/demo/sheets', 'demo-sheet'],
  ['/demo/sheets/', 'demo-sheet'],
  ['/demo/decks', 'demo-deck'],
  ['/demo/forms', 'demo-form'],
];

test('every path of the app maps to its own page', () => {
  for (const [path, page] of cases) {
    assert.equal(pageFor(path), page, path);
    assert.deepEqual(routeFor(path), { asset: pageAsset(page) }, path);
  }
});

test('unknown paths under /app go back to /app; other paths are not the app', () => {
  for (const path of ['/app/nope', '/app/document', '/app/docs/extra', '/app/docs.html', '/app/document/a/b/c', '/app/document/template', '/app/sheet/template', '/app/deck/template', '/app/form/template/a/b', '/app/document/template/3lxyz/nope']) {
    assert.deepEqual(routeFor(path), { redirect: '/app' }, path);
  }
  assert.equal(routeFor('/'), undefined);
  assert.equal(routeFor('/docs'), undefined);
  assert.equal(routeFor('/appendix'), undefined);
  assert.equal(routeFor('/new/extra'), undefined);
  assert.equal(routeFor('/news'), undefined);
  assert.equal(routeFor('/demo/pricing'), undefined);
  assert.equal(routeFor('/demo/docs/extra'), undefined);
});

test('template pages have moved, and links to where they were still work', () => {
  for (const [from, to] of [['templates', 'document/template'], ['sheet-templates', 'sheet/template'], ['form-templates', 'form/template'], ['deck-templates', 'deck/template']]) {
    for (const rest of ['3lxyz', '3lxyz/edit', `${DID}/3lxyz`]) assert.deepEqual(routeFor(`/app/${from}/${rest}`), { redirect: `/app/${to}/${rest}` });
    for (const path of [`/app/${from}`, `/app/${from}/a/b`, `/app/${to}`, `/app/${to}/`]) assert.deepEqual(routeFor(path), { redirect: '/app' }, path);
  }
});

test('old /d/ links move to /app/document', () => {
  assert.deepEqual(routeFor('/app/marketplace'), { redirect: '/marketplace' });
  assert.deepEqual(routeFor('/d/3lxyz'), { redirect: '/app/document/3lxyz' });
});

test('each page has its own HTML file and script', () => {
  assert.equal(new Set(PAGES.map((page) => page.id)).size, PAGES.length);
  assert.equal(new Set(PAGES.map((page) => pageFile(page.id))).size, PAGES.length);
  for (const { id } of PAGES) assert.equal(pageScript(id), `/assets/pages/${id}.js`);
  // Every page can be reached by some path.
  assert.deepEqual(new Set(cases.map(([, page]) => page)), new Set(PAGES.map((page) => page.id)));
});

test('each page is a plain HTML file that loads its own script', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const { id, title, bodyClass } of PAGES) {
    const html = await readFile(new URL(`../public/${pageFile(id)}`, import.meta.url), 'utf8');
    assert.ok(html.includes(`<script type="module" src="${pageScript(id)}"></script>`), `${id} script`);
    assert.ok(html.includes(`<title>${title}</title>`), `${id} title`);
    assert.ok(html.includes(`<body class="${bodyClass}">`), `${id} body class`);
  }
});

test('sign-in has a top-level back link with an app fallback', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../public/app/login.html', import.meta.url), 'utf8');
  assert.match(html, /<a class="signin__back" href="\/app" data-login-back>/);
  assert.match(html, /class="fa-solid fa-arrow-left" aria-hidden="true"><\/i> Back<\/a>/);
});

test('sign-in can return to /new, but not to the sign-in page or another site', async () => {
  const { safeNext } = await import('../src/client/routes.ts');
  assert.equal(safeNext('/new'), '/new');
  assert.equal(safeNext('/new?x=1'), '/new?x=1');
  assert.equal(safeNext('/newer'), '/app');
  assert.equal(safeNext('https://evil.example/new'), '/app');
  assert.equal(safeNext('//evil.example/new'), '/app');
});

test('pages kept on the device are asked for by a path of their own', () => {
  for (const id of KEPT_PAGES) assert.deepEqual(routeFor(pagePath(id)), { asset: pageAsset(id) }, id);
  // Anyone can open these, or they change who is signed in.
  for (const { id } of PAGES) if (/^(shared|demo|respond|login|signup|marketplace|live-admin)/.test(id)) assert.ok(!KEPT_PAGES.includes(id), id);
});
