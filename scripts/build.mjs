import { copyFile, cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { themeCssPlugin } from './theme-css.mjs';

// Builds the browser app into dist/: the static page, the bundled and
// code-split client, its stylesheet, and the spellchecker's WASM.

const root = new URL('../', import.meta.url);
const path = (relative) => fileURLToPath(new URL(relative, root));

await rm(path('dist'), { recursive: true, force: true });
await mkdir(path('dist/assets'), { recursive: true });
await cp(path('public'), path('dist'), { recursive: true });
await copyFile(path('node_modules/harper.js/dist/harper_wasm_slim_bg.wasm'), path('dist/assets/harper_wasm_slim_bg.wasm'));

await build({
  entryPoints: { main: path('src/client/main.ts'), app: path('src/client/app.css') },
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
  plugins: [themeCssPlugin(path('src/client/app.css'))],
});
