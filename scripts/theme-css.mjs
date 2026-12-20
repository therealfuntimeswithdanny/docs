// The app's dark colors are written as @media (prefers-color-scheme: dark)
// blocks. Settings can also force light or dark (<html data-theme="…">, see
// src/client/features.ts), so the build rewrites each block into:
// - the same media query, but only while no light theme is forced, and
// - the same rules, unconditionally, while the dark theme is forced.
// It handles plain rules inside those blocks (no nested at-rules), which is
// all app.css uses.

const MEDIA = /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{/g;
// Wrapped in :where() so they add no specificity: the cascade stays exactly
// as written, with dark rules winning or losing as they did before.
const FOLLOW_SYSTEM = ':not([data-theme="light"])';
const FORCED_DARK = '[data-theme="dark"]';

// The index of the brace that closes the one before `start`.
function closingBrace(css, start) {
  let depth = 1;
  for (let i = start; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") { i = css.indexOf(c, i + 1); if (i < 0) break; continue; }
    if (c === '/' && css[i + 1] === '*') { i = css.indexOf('*/', i + 2) + 1; if (i <= 0) break; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  throw new Error('theme-css: unbalanced braces in a prefers-color-scheme block');
}

// Splits a selector list on its top-level commas.
function selectors(list) {
  const parts = [];
  let depth = 0; let from = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(' || list[i] === '[') depth++;
    else if (list[i] === ')' || list[i] === ']') depth--;
    else if (list[i] === ',' && depth === 0) { parts.push(list.slice(from, i)); from = i + 1; }
  }
  parts.push(list.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
}

const scope = (selector, theme) => (selector.startsWith(':root') ? `:root:where(${theme})${selector.slice(':root'.length)}`
  : /^html(?![\w-])/.test(selector) ? `html:where(${theme})${selector.slice(4)}` : `:where(:root${theme}) ${selector}`);

function scopeRules(body, root) {
  let out = '';
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf('{', i);
    if (open < 0) break;
    const close = closingBrace(body, open + 1);
    const head = body.slice(i, open).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (head.startsWith('@')) throw new Error(`theme-css: nested at-rule "${head}" in a prefers-color-scheme block`);
    out += `${selectors(head).map((s) => scope(s, root)).join(', ')} {${body.slice(open + 1, close)}}\n`;
    i = close + 1;
  }
  return out;
}

export function themeCss(css) {
  let out = '';
  let from = 0;
  for (const match of css.matchAll(MEDIA)) {
    if (match.index < from) continue;
    const bodyStart = match.index + match[0].length;
    const end = closingBrace(css, bodyStart);
    const body = css.slice(bodyStart, end);
    out += css.slice(from, match.index)
      + `@media (prefers-color-scheme: dark) {\n${scopeRules(body, FOLLOW_SYSTEM)}}\n`
      + scopeRules(body, FORCED_DARK);
    from = end + 1;
  }
  return out + css.slice(from);
}

// An esbuild plugin that applies themeCss to the app's own stylesheets.
export const themeCssPlugin = (file) => ({
  name: 'theme-css',
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, async (args) => {
      if (args.path !== file) return undefined;
      const { readFile } = await import('node:fs/promises');
      return { contents: themeCss(await readFile(args.path, 'utf8')), loader: 'css' };
    });
  },
});
