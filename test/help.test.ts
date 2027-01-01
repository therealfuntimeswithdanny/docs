import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-expect-error A script of the build, without types.
import { helpIndex, readHelp, renderHelp } from '../scripts/help.mjs';
// @ts-expect-error A script of the site, without types.
import { pieces, search, wordsOf } from '../public/help-search.js';

const help = await readHelp(fileURLToPath(new URL('..', import.meta.url)));
const png = (width: number, height: number) => {
  const bytes = Buffer.alloc(32);
  bytes.write('\x89PNG', 0, 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
};
const render = (files: Record<string, string>, pictures: Record<string, Buffer> = {}): Map<string, string> =>
  renderHelp({ shell: help.shell, pictures: new Map(Object.entries(pictures)), files: new Map(Object.entries({ 'index.md': '# Help\n\nHi.', ...files })) });

test('the help pages have no broken links or missing pictures', () => {
  const pages: Map<string, string> = renderHelp(help);
  assert.ok(pages.size > 30);
  for (const [file, html] of pages) {
    assert.match(html, /<meta name="description" content="[^"]+">/, file);
    assert.match(html, /<a href="\/help" aria-current="page">Help<\/a>/, file);
  }
});

test('a page in the help folder isn’t made from its README', () => assert.ok(!help.files.has('README.md')));

test('links between files become links between pages', () => {
  const html = render({ 'docs/index.md': '# Docs\n\nOne.\n\n## Save it\n\n[a](../index.md) [b](b.md#two-words) [c](/app) [d](#save-it)', 'docs/b.md': '# B\n\nTwo.\n\n## Two words' }).get('docs/index.md')!;
  for (const link of ['<a href="/help">a</a>', '<a href="/help/docs/b#two-words">b</a>', '<a href="/app">c</a>', '<a href="/help/docs#save-it">d</a>']) assert.ok(html.includes(link), link);
});

test('the menu opens only the section and page you are on', () => {
  const html = render({
    'docs/index.md': '# Docs\n\nOne.', 'docs/a.md': '# A\n\nx\n\n## First & last\n\n### Small', 'docs/b.md': '# B\n\nx\n\n## Other',
    'forms/index.md': '# Forms\n\nOne.', 'forms/c.md': '# C\n\nx',
  }).get('docs/a.md')!;
  const menu = html.match(/<nav class="help__menu"[\s\S]*?<\/nav>/)![0];
  assert.match(menu, /aria-current="page">A<\/a><ul class="help__headings"><li><a href="#first--last">First &#38; last<\/a><\/li><\/ul>/);
  assert.match(menu, /\/help\/docs\/b">B</);
  assert.match(menu, /\/help\/forms">Forms</);
  assert.doesNotMatch(menu, /Small|Other|\/help\/forms\/c/);
});

test('the menu follows order, then title', () => {
  const html = render({ 'docs/index.md': '# Docs\n\nOne.', 'docs/a.md': '# A\n\nx', 'docs/z.md': '---\norder: 1\nmenu: Zed\n---\n\n# Z\n\nx' }).get('docs/a.md')!;
  assert.match(html, /\/help\/docs">Docs<.*\/help\/docs\/z">Zed<.*\/help\/docs\/a" aria-current="page">A</);
});

test('a picture has its size, and its dark one if there is one', () => {
  const html = render({ 'docs/index.md': '# Docs\n\nOne.\n\n![Shown](../images/x-light.png)\n\n![Alone](../images/y-light.png)' },
    { 'help/images/x-light.png': png(1650, 1080), 'help/images/x-dark.png': png(1650, 1080), 'help/images/y-light.png': png(10, 20) }).get('docs/index.md')!;
  assert.ok(html.includes('<source srcset="/help/images/x-dark.png" media="(prefers-color-scheme: dark)"><img src="/help/images/x-light.png" alt="Shown" width="1650" height="1080"'));
  assert.ok(html.includes('<picture class="help__picture"><img src="/help/images/y-light.png" alt="Alone" width="10" height="20"'));
});

test('notes, and titles with characters HTML uses', () => {
  const html = render({ 'docs/index.md': '# Save & "share"\n\nOne.\n\n> [!WARNING]\n> Careful **now**.' }).get('docs/index.md')!;
  assert.ok(html.includes('help__note--warning') && html.includes('<p>Careful <strong>now</strong>.</p>') && !html.includes('[!'));
  assert.ok(html.includes('<title>Save &#38; &#34;share&#34; – AT Drive help</title>'));
});

test('everything wrong is said at once, with the file it’s in', () => {
  assert.throws(() => render({ 'docs/index.md': '---\ncolor: red\n---\n\nNo title. [a](gone.md) [b](b.md#gone) ![](x.png)', 'docs/b.md': '# B', 'forms/x.md': '# X' }), (error: Error) => {
    for (const part of ['color: red', 'needs a title', 'gone.md leads nowhere', 'b.md#gone', 'no picture at x.png', 'say what x.png shows', 'help/forms/x.md: its folder needs an index.md']) assert.ok(error.message.includes(part), `${part}\n${error.message}`);
    return true;
  });
});

test('a lexicon block says what is in its file', () => {
  const lexicon = (id: string, main: object, defs = {}) => [id, { id, defs: { main, ...defs } }] as const;
  const [a, b, space] = ['a', 'b', 'space'].map((name) => `cc.coffeencode.docs.${name}`);
  const lexicons = new Map([
    lexicon(a, { type: 'record', key: 'tid', description: `Like ${b}#part, <or> not.`, record: { type: 'object', required: ['name'], properties: { name: { type: 'string', maxGraphemes: 1500 }, parts: { type: 'array', items: { type: 'ref', ref: '#part' } } } } }, { part: { type: 'object', properties: { n: { type: 'integer', minimum: 1, description: `${'Long. '.repeat(90)}The end.` } } } }),
    lexicon(b, { type: 'record', key: 'literal:self', record: { type: 'object', properties: {} } }, { part: { type: 'object' } }),
    lexicon(space, { type: 'space', key: 'tid', collections: [b] }),
  ]);
  const block = (id: string) => `\n\n\`\`\`lexicon\n${id}\n\`\`\``;
  const files = (...ids: string[]) => new Map([['index.md', '# Help\n\nHi.'], ['lexicons/index.md', `# Lexicons\n\nOne. [x](#${a}-part)${ids.map(block).join('')}`]]);
  const html = renderHelp({ shell: help.shell, pictures: new Map(), lexicons, files: files(a, b, space) }).get('lexicons/index.md')!;
  for (const part of [
    `<a href="/help/lexicons#${b}-part"><code>${b}#part</code></a>, &#60;or&#62; not.`, 'text, at most 1,500 characters</span>', `list of <a href="/help/lexicons#${a}-part">`, '(optional)',
    'whole number, 1 or more', '<details>', 'Kept in:</strong> A public repo', `Kept in:</strong> <a href="/help/lexicons#${space}">`,
  ]) assert.ok(html.includes(part), part);
  assert.throws(() => renderHelp({ shell: help.shell, pictures: new Map(), lexicons, files: files(a, a, 'cc.coffeencode.docs.gone') }), (error: Error) => {
    for (const part of [`no page describes ${b}`, `${a} is described twice`, 'no lexicon called cc.coffeencode.docs.gone']) assert.ok(error.message.includes(part), `${part}\n${error.message}`);
    return true;
  });
});

test('the sample code for reading large files opens what the app saves', async () => {
  const { packedWorkbook } = await import('../src/shared/packedSheet.ts');
  const code = help.files.get('lexicons/reading.md')!.match(/async function unpack[\s\S]*?\n}/)![0];
  const unpack = new Function(`return ${code}`)() as (packed: string) => Promise<{ v: number; tabs: unknown[] }>;
  const cells = Object.fromEntries(Array.from({ length: 20_000 }, (_, n) => [`A${n + 1}`, { v: `Row ${n}` }]));
  const stored = packedWorkbook({ tabs: [{ id: 't', name: 'T', cells }] }) as { packed: string };
  assert.ok(stored.packed);
  const { v, tabs } = await unpack(stored.packed);
  assert.equal(v, 1);
  assert.equal(tabs.length, 1);
});

test('search has every page, and each part of it', () => {
  const index = helpIndex(render({ 'docs/index.md': '# Docs & more\n\nOne.\n\nTwo.\n\n## Save it\n\n- a\n- b', 'docs/b.md': '# B\n\nx' }));
  assert.deepEqual(index, [
    { url: '/help', page: 'Help', section: '', text: 'Hi.' },
    { url: '/help/docs', page: 'Docs & more', section: 'Docs & more', text: 'One. Two.' },
    { url: '/help/docs#save-it', page: 'Docs & more', section: 'Docs & more', heading: 'Save it', text: 'a b' },
    { url: '/help/docs/b', page: 'B', section: 'Docs & more', text: 'x' },
  ]);
});

test('search finds the page that answers', () => {
  const index = helpIndex(renderHelp(help));
  const first = (query: string) => (search(index, query)[0]?.url ?? '').split('#')[0];
  for (const [query, url] of Object.entries({
    'How do I share a file?': '/help/drive/sharing', shar: '/help/drive/sharing', 'keyboard shortcuts docs': '/help/docs/shortcuts',
    formula: '/help/sheets/formulas', 'version history': '/help/drive/version-history', 'custom domain': '/help/drive/custom-domains',
    SPELLING: '/help/docs/spelling', templates: '/help/drive/templates', groups: '/help/drive/groups', formSpace: '/help/lexicons/forms', collaborate: '/help/drive/working-together',
  })) assert.equal(first(query), url, query);
  assert.deepEqual(search(index, 'xyzzy'), []);
  assert.deepEqual(search(index, ' ?! '), []);
});

test('search marks the words it found', () => {
  assert.deepEqual(wordsOf('How do I add the Files?'), ['add', 'file']);
  assert.deepEqual(wordsOf('how to'), ['how', 'to']);
  assert.deepEqual(pieces('Profile: a Café file', ['cafe', 'file']), [['Profile: a ', false], ['Café', true], [' ', false], ['file', true]]);
  const long = pieces(`${'word '.repeat(60)}needle ${'more '.repeat(60)}`, ['needle'], 60).map(([text]: [string]) => text).join('');
  assert.ok(long.startsWith('… ') && long.endsWith(' …') && long.includes('needle') && long.length < 70, long);
});
