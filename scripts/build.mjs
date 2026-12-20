import { copyFile, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { PAGES, pageFile, pageScript } from '../src/shared/pages.ts';
import { themeCssPlugin } from './theme-css.mjs';

// Builds the browser app into dist/: a static HTML file for each page of the
// app (the table in src/shared/pages.ts), each with its own script, the
// bundled and code-split client, its stylesheet, and the spellchecker's WASM.

const root = new URL('../', import.meta.url);
const path = (relative) => fileURLToPath(new URL(relative, root));

await rm(path('dist'), { recursive: true, force: true });
await mkdir(path('dist/assets'), { recursive: true });
await cp(path('public'), path('dist'), { recursive: true });
// Every page shares one head; only its title, body classes and script differ.
const pageHtml = ({ id, title, bodyClass }) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="description" content="AT Drive: Docs: write documents that stay private, stored in a private space on your own AT Protocol account.">
  <title>${title}</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,400;0,700;1,400&family=Merriweather+Sans:wght@400;500;600;700&display=swap">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css" crossorigin="anonymous" referrerpolicy="no-referrer">
  <script src="/theme.js"></script>
  <link rel="stylesheet" href="/assets/app.css">
  <script type="module" src="${pageScript(id)}"></script>
</head>
<body class="${bodyClass}">
  <div id="app"><div class="app-loading"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Loading…</div></div>
</body>
</html>
`;
for (const page of PAGES) {
  await mkdir(dirname(path(`dist/${pageFile(page.id)}`)), { recursive: true });
  await writeFile(path(`dist/${pageFile(page.id)}`), pageHtml(page));
}
await copyFile(path('node_modules/harper.js/dist/harper_wasm_slim_bg.wasm'), path('dist/assets/harper_wasm_slim_bg.wasm'));

await build({
  entryPoints: {
    ...Object.fromEntries(PAGES.map(({ id }) => [`pages/${id}`, path(`src/client/pages/${id}.ts`)])),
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
  plugins: [themeCssPlugin(path('src/client/app.css'))],
});
