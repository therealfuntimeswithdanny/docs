import { copyFile, cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { PAGES } from '../src/shared/pages.ts';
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
await copyFile(path('node_modules/harper.js/dist/harper_wasm_slim_bg.wasm'), path('dist/assets/harper_wasm_slim_bg.wasm'));

await build({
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
