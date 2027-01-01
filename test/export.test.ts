import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentToMarkdown, fileName, richTextToMarkdown } from '../src/client/editor/export.ts';

const facet = (start: number, end: number, $type: string, extra: Record<string, unknown> = {}) => ({ index: { byteStart: start, byteEnd: end }, features: [{ $type, ...extra }] });

test('rich text becomes Markdown', () => {
  assert.equal(richTextToMarkdown('Bring boots', [facet(6, 11, 'pub.leaflet.richtext.facet#bold')]), 'Bring **boots**');
  assert.equal(
    richTextToMarkdown('See the map', [facet(8, 11, 'pub.leaflet.richtext.facet#link', { uri: 'https://example.com' })]),
    'See the [map](https://example.com)',
  );
});

test('a document becomes a Markdown file with its title as the heading', () => {
  const markdown = documentToMarkdown({
    title: 'Trip notes',
    pages: [{ blocks: [
      { block: { $type: 'pub.leaflet.blocks.header', level: 2, plaintext: 'Packing' } },
      { block: { $type: 'pub.leaflet.blocks.unorderedList', children: [
        { content: { $type: 'pub.leaflet.blocks.text', plaintext: 'socks' } },
        { content: { $type: 'pub.leaflet.blocks.text', plaintext: 'boots' } },
      ] } },
      { block: { $type: 'pub.leaflet.blocks.code', plaintext: 'ls -la', language: 'sh' } },
    ] }],
  });
  assert.match(markdown, /^# Trip notes\n/);
  assert.match(markdown, /## Packing/);
  assert.match(markdown, /- socks\n- boots/);
  assert.match(markdown, /```sh\nls -la\n```/);
});

test('previews, prints and web pages keep the layout an author chose', async () => {
  const { documentToHtml } = await import('../src/client/editor/preview.ts');
  const html = documentToHtml({
    title: 'Story',
    pages: [{ blocks: [
      { block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Indented' }, indent: true, lineHeight: 150, alignment: 'pub.leaflet.pages.linearDocument#textAlignJustify' },
      { block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Older double spacing' }, lineHeight: 2 },
      { block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Plain' } },
      { block: { $type: 'pub.leaflet.blocks.header', level: 2, plaintext: 'Centered' }, alignment: 'pub.leaflet.pages.linearDocument#textAlignCenter' },
      { block: { $type: 'pub.leaflet.blocks.table', columnAlignments: ['left', 'right'], rows: [{ cells: [{ plaintext: 'Item' }, { plaintext: '12' }] }] } },
      { block: { $type: 'pub.leaflet.blocks.iframe', url: 'https://example.com/map', height: 700 } },
    ] }],
  });
  assert.match(html, /<p style="text-align:justify;text-indent:2em;line-height:1.5">Indented<\/p>/);
  assert.match(html, /<p style="line-height:2">Older double spacing<\/p>/);
  assert.match(html, /<p>Plain<\/p>/);
  assert.match(html, /<h2 style="text-align:center">Centered<\/h2>/);
  assert.match(html, /<td>Item<\/td><td style="text-align:right">12<\/td>/);
  assert.match(html, /<iframe class="draft-preview__embed-frame"[^>]* style="height:700px"><\/iframe>/);
});

test('file names are safe and keep the title', () => {
  assert.equal(fileName('Trip: notes / 2026', 'md'), 'Trip notes 2026.md');
  assert.equal(fileName('', 'docx'), 'Untitled document.docx');
});

test('the Worker and the browser agree on OAuth client metadata', async () => {
  const { clientMetadata } = await import('../src/shared/metadata.ts');
  const { default: config } = await import('../app.config.json', { with: { type: 'json' } });
  const metadata = clientMetadata(config);
  assert.equal(metadata.client_id, `${config.origin}/oauth-client-metadata.json`);
  assert.deepEqual(metadata.redirect_uris, [`${config.origin}/app`]);
  assert.match(metadata.scope, /space:cc\.coffeencode\.docs\.space/);
});

test('the landing page sits at the root and the app under /app', async () => {
  const { routeFor } = await import('../src/worker/routes.ts');
  assert.equal(routeFor('/'), undefined);
  assert.deepEqual(routeFor('/app'), { asset: '/app/all' });
  assert.deepEqual(routeFor('/app/document/3abc'), { asset: '/app/document' });
  assert.deepEqual(routeFor('/app/login'), { asset: '/app/login' });
  assert.deepEqual(routeFor('/d/3abc'), { redirect: '/app/document/3abc' });
});

test('sign-in only returns to pages inside the app', async () => {
  const { safeNext, loginPath } = await import('../src/client/routes.ts');
  assert.equal(safeNext('/app/document/3abc'), '/app/document/3abc');
  assert.equal(safeNext('/marketplace?kind=sheet'), '/marketplace?kind=sheet');
  assert.equal(safeNext('/marketplacex'), '/app');
  assert.equal(safeNext(undefined), '/app');
  assert.equal(safeNext('/app'), '/app');
  assert.equal(safeNext('https://evil.example/app/x'), '/app');
  assert.equal(safeNext('//evil.example/app/x'), '/app');
  assert.equal(safeNext('/app/login?next=/app/document/x'), '/app');
  assert.equal(loginPath('/app'), '/app/login');
  assert.equal(loginPath('/app/document/3abc'), '/app/login?redirectUrl=%2Fapp%2Fdocument%2F3abc');
});
