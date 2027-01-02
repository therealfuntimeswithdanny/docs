import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { isFileList, KEPT_PAGES, pageFile, pageScript, PAGES, TEMPLATE_PAGES } from '../src/shared/pages.ts';
import { buildHelp } from './help.mjs';
import { writeServiceWorker } from './service-worker.mjs';
import { themeCssPlugin } from './theme-css.mjs';

// Builds the browser app into dist/: the static HTML file of each page of the
// app (public/app/*.html, listed in src/shared/pages.ts),
// each with its own script, the bundled and code-split client, its stylesheet, and the spellchecker's WASM.

const root = new URL('../', import.meta.url);
const path = (relative) => fileURLToPath(new URL(relative, root));

// Each page's script only starts the app as that page, so it is written here
// from the page's id rather than kept as a file per page.
const pageScripts = {
  name: 'page-scripts',
  setup({ onResolve, onLoad }) {
    onResolve({ filter: /^page:/ }, ({ path: entry }) => ({ path: entry.slice('page:'.length), namespace: 'page' }));
    onLoad({ filter: /.*/, namespace: 'page' }, ({ path: id }) => ({
      contents: `import { boot } from './boot.ts';\nvoid boot(${JSON.stringify(id)});`,
      resolveDir: path('src/client'),
      loader: 'ts',
    }));
  },
};

await rm(path('dist'), { recursive: true, force: true });
await mkdir(path('dist/assets'), { recursive: true });
await cp(path('public'), path('dist'), { recursive: true });
// The public site's pages are kept together in public/landing/ and served from
// the root: /, /docs, /sheets, /forms and /pricing.
await cp(path('public/landing'), path('dist'), { recursive: true });
await rm(path('dist/landing'), { recursive: true });
// The help section, from the Markdown in help/: /help and the pages under it.
await buildHelp(path('.'), path('dist'));
await copyFile(path('node_modules/harper.js/dist/harper_wasm_slim_bg.wasm'), path('dist/assets/harper_wasm_slim_bg.wasm'));

const { metafile } = await build({
  metafile: true,
  entryPoints: {
    ...Object.fromEntries(PAGES.map(({ id }) => [`pages/${id}`, `page:${id}`])),
    app: path('src/client/app.css'),
  },
  outdir: path('dist/assets'),
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  chunkNames: 'chunks/[name]-[hash]',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
  // harper.js has a Node-only import('fs') fallback that never runs here.
  external: ['fs'],
  // Lets Settings force the light or dark theme (see theme-css.mjs).
  plugins: [pageScripts, themeCssPlugin(path('src/client/app.css'))],
});

// What each page goes on to load (see boot.ts) is named in its HTML, so the
// browser fetches it all at once rather than finding out file by file.
const LIVE = 'src/client/live/own.ts';
const EDITORS = { document: 'src/client/editor/index.ts', sheet: 'src/client/sheets/editor.ts', form: 'src/client/forms/editor.ts', deck: 'src/client/decks/editor.ts' };
const LOADS = {
  ...Object.fromEntries(PAGES.filter(({ id }) => isFileList(id)).map(({ id }) => [id, ['src/client/home.ts']])),
  groups: ['src/client/groups/pages.ts'],
  group: ['src/client/groups/pages.ts'],
  settings: ['src/client/settings.ts'],
  marketplace: ['src/client/market/page.ts'],
  new: ['src/client/newPage.ts'],
  signup: ['src/client/signup.ts'],
  respond: ['src/client/forms/respond.ts'],
  'live-admin': ['src/client/live/admin.ts'],
  'shared-document': ['src/client/shared.ts'],
  'shared-sheet': ['src/client/sheets/shared.ts'],
  'shared-deck': ['src/client/decks/shared.ts'],
};
for (const [kind, editor] of Object.entries(EDITORS)) {
  LOADS[kind] = [editor, LIVE];
  // The page is the same for a file shared with people, whatever kind it is.
  LOADS[`group-${kind}`] = ['src/client/groups/file.ts', ...(kind === 'document' ? [] : [editor])];
  LOADS[`demo-${kind}`] = ['src/client/demo/index.ts', editor, `src/client/demo/${kind}.ts`];
  const view = `src/client/templates/${kind}View.ts`;
  LOADS[TEMPLATE_PAGES[kind].own] = ['src/client/templates/page.ts', view];
  LOADS[TEMPLATE_PAGES[kind].edit] = [editor];
  LOADS[TEMPLATE_PAGES[kind].shared] = ['src/client/templates/shared.ts', view];
}
const kept = new Set();
const outputs = Object.entries(metafile.outputs);
const outputOf = (source) => {
  const found = outputs.find(([file, { entryPoint }]) => entryPoint === source && file.endsWith('.js'));
  if (!found) throw new Error(`${source} isn't a file of its own in the build`);
  return found[0];
};
for (const [id, sources] of Object.entries(LOADS)) {
  const files = new Set();
  const add = (file) => {
    if (files.has(file)) return;
    files.add(file);
    for (const { path: next, kind, external } of metafile.outputs[file].imports) if (kind === 'import-statement' && !external) add(next);
  };
  [`dist${pageScript(id)}`, ...sources.map(outputOf)].forEach(add);
  if (KEPT_PAGES.includes(id)) for (const file of files) kept.add(file.replace(/^dist/, ''));
  const html = path(`dist/${pageFile(id)}`);
  const links = [...files].filter((file) => file !== `dist${pageScript(id)}`).map((file) => `  <link rel="modulepreload" href="${file.replace(/^dist/, '')}">\n`).join('');
  const text = await readFile(html, 'utf8');
  const at = text.indexOf('  <script type="module"');
  if (at < 0) throw new Error(`${pageFile(id)} has no script to load`);
  await writeFile(html, text.slice(0, at) + links + text.slice(at));
}

// Keeps those pages and their code on the device.
await writeServiceWorker(path('dist'), [...kept]);

// The player that a presentation downloaded as a web page carries with it, in
// one file (src/client/decks/exports.ts).
await build({
  entryPoints: { 'deck-player': path('src/client/decks/standalone.ts') },
  outdir: path('dist/assets'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  logLevel: 'info',
});
