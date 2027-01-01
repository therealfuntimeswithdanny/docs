import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, posix, relative, sep } from 'node:path';
import { Marked } from 'marked';
import { lexiconDocs } from './lexiconDocs.mjs';

// Turns the Markdown in help/ into the help section's pages, as part of the
// build: help/docs/spelling.md is /help/docs/spelling. How to write one is in
// help/README.md.

const REPO = 'https://github.com/therealfuntimeswithdanny/docs';
const ORIGIN = 'https://docs.coffeencode.cc';
// Sections that wear their tool's own colors (see public/site.css).
const TOOLS = ['docs', 'sheets', 'decks', 'forms'];
const NOTES = { NOTE: ['circle-info', 'Note'], TIP: ['lightbulb', 'Tip'], WARNING: ['triangle-exclamation', 'Careful'] };

const esc = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const LETTERS = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => LETTERS[name]).replace(/\s+/g, ' ').trim();
// As GitHub does it, so that a link to a heading works there too.
const slugOf = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
const external = (href) => /^([a-z][a-z0-9+.-]*:|\/)/i.test(href);
// A PNG says its size near the start. With it in the page, nothing moves as pictures load.
const sizeOf = (bytes) => (bytes?.length > 24 && bytes.toString('latin1', 1, 4) === 'PNG' ? ` width="${bytes.readUInt32BE(16)}" height="${bytes.readUInt32BE(20)}"` : '');

const urlOf = (file) => `/help/${file.replace(/\.md$/, '')}`.replace(/\/index$/, '');
const sectionOf = (file) => (file.includes('/') ? file.slice(0, file.indexOf('/')) : '');

// `files`: each page's Markdown, by its path in help/. `pictures`: the bytes of
// each picture, by its path from the top of the repository. `shell`: a page of the
// site, whose header and footer these have too. `lexicons`: what's in lexicons/, by
// ID, for the pages that describe them. Each has to be on one page. Gives each page's HTML, by its path
// in help/. Throws one error that lists everything that's wrong.
export function renderHelp({ files, pictures, shell, lexicons = new Map() }) {
  const problems = [];
  const pages = new Map();
  const pageOf = new Map();
  for (const [file, source] of files) {
    for (const [, id] of source.replace(/\r\n/g, '\n').matchAll(/^```lexicon\n\s*(\S+)\s*\n```$/gm)) {
      if (!lexicons.has(id)) problems.push(`${file}: there's no lexicon called ${id}.`);
      else if (pageOf.has(id)) problems.push(`${file}: ${id} is described twice.`);
      pageOf.set(id, urlOf(file));
    }
  }
  for (const id of lexicons.keys()) if (!pageOf.has(id)) problems.push(`lexicons: no page describes ${id}. Add a \`\`\`lexicon block with its name to one.`);
  const reference = lexiconDocs({ lexicons, pageOf });
  for (const [file, source] of files) {
    const [, front = '', body] = source.replace(/\r\n/g, '\n').match(/^(?:---\n([\s\S]*?)\n---\n)?([\s\S]*)$/);
    const about = {};
    for (const line of front.split('\n').filter((text) => text.trim())) {
      const [, name, value] = line.match(/^(order|menu):\s*(.+?)\s*$/) ?? [];
      if (!name) problems.push(`${file}: “${line}” isn't something a page can set. There's order and menu.`);
      else about[name] = value;
    }
    if (about.order && Number.isNaN(Number(about.order))) problems.push(`${file}: order has to be a number, not “${about.order}”.`);
    if (file.split('/').length > 2) problems.push(`${file}: pages can only be one folder deep.`);

    const links = [], ids = new Set(), headings = [];
    let title = '', description = '', first = true;
    const marked = new Marked({
      renderer: {
        heading({ tokens, depth }) {
          const html = this.parser.parseInline(tokens);
          if (depth === 1) { title ||= plain(html); return `<h1>${html}</h1>\n`; }
          const slug = slugOf(plain(html));
          let id = slug;
          for (let n = 1; ids.has(id); n += 1) id = `${slug}-${n}`;
          ids.add(id);
          if (depth === 2) headings.push({ id, text: plain(html) });
          return `<h${depth} id="${esc(id)}">${html}</h${depth}>\n`;
        },
        paragraph({ tokens }) {
          const html = this.parser.parseInline(tokens);
          if (first && title) { first = false; description = plain(html); return `<p class="help__lede">${html}</p>\n`; }
          // A picture by itself isn't text.
          return tokens.length === 1 && tokens[0].type === 'image' ? `${html}\n` : `<p>${html}</p>\n`;
        },
        // What a lexicon holds comes from its file. Any other code is code.
        code({ text, lang }) {
          if (lang === 'lexicons') return reference.list();
          if (lang === 'lexicon') return lexicons.has(text.trim()) ? reference.block(text.trim(), ids) : '';
          return false;
        },
        blockquote({ tokens }) {
          const html = this.parser.parse(tokens);
          const [, kind] = html.match(/^<p>\[!([A-Z]+)\]/) ?? [];
          if (!NOTES[kind]) return `<blockquote>${html}</blockquote>\n`;
          const [icon, name] = NOTES[kind];
          return `<div class="help__note help__note--${kind.toLowerCase()}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i><div><strong class="visually-hidden">${name}:</strong> ${html.replace(/^<p>\[![A-Z]+\]\s*/, '<p>')}</div></div>\n`;
        },
        table(token) {
          const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join('')}</tr>`;
          return `<div class="help__table" tabindex="0"><table><thead>${row(token.header, 'th scope="col"').replaceAll('</th scope="col">', '</th>')}</thead><tbody>${token.rows.map((cells) => row(cells, 'td')).join('')}</tbody></table></div>\n`;
        },
        link({ href, tokens }) {
          const html = this.parser.parseInline(tokens);
          if (external(href)) return `<a href="${esc(href)}">${html}</a>`;
          const [path, hash] = href.split('#');
          const to = path ? posix.normalize(posix.join(posix.dirname(file), decodeURI(path))) : file;
          links.push({ href, to, hash });
          return `<a href="${esc(urlOf(to) + (hash ? `#${hash}` : ''))}">${html}</a>`;
        },
        image({ href, text }) {
          if (external(href)) return `<img src="${esc(href)}" alt="${esc(text)}" loading="lazy">`;
          const path = posix.normalize(posix.join('help', posix.dirname(file), decodeURI(href)));
          const bytes = pictures.get(path);
          if (!bytes) problems.push(`${file}: there's no picture at ${href}.`);
          if (!text) problems.push(`${file}: say what ${href} shows, between the square brackets, for people who can't see it.`);
          const src = (from) => esc(encodeURI(`/${from.replace(/^public\//, '')}`));
          const dark = path.replace(/-light(\.\w+)$/, '-dark$1');
          return `<picture class="help__picture">${dark !== path && pictures.has(dark) ? `<source srcset="${src(dark)}" media="(prefers-color-scheme: dark)">` : ''}<img src="${src(path)}" alt="${esc(text)}"${sizeOf(bytes)} loading="lazy"></picture>`;
        },
      },
    });
    const html = marked.parse(body);
    if (!title) problems.push(`${file}: it needs a title, a line that starts with “# ”.`);
    pages.set(file, { file, html, title, description, links, ids, headings, url: urlOf(file), section: sectionOf(file), menu: about.menu ?? title, order: Number(about.order ?? Infinity) });
  }

  for (const { file, links } of pages.values()) {
    for (const { href, to, hash } of links) {
      const page = pages.get(to);
      if (!page) problems.push(`${file}: the link to ${href} leads nowhere.`);
      else if (hash && !page.ids.has(hash)) problems.push(`${file}: ${to} has no heading for the link to ${href}.`);
    }
  }
  const byOrder = (a, b) => (a.order === b.order ? a.title.localeCompare(b.title) : a.order - b.order);
  const sections = [...pages.values()].filter(({ file, section }) => section && file === `${section}/index.md`).sort(byOrder)
    .map((index) => ({ index, pages: [index, ...[...pages.values()].filter((page) => page.section === index.section && page !== index).sort(byOrder)] }));
  for (const { file, section } of pages.values()) if (section && !pages.has(`${section}/index.md`)) problems.push(`${file}: its folder needs an index.md.`);
  if (!pages.has('index.md')) problems.push('index.md is missing.');
  const [header, footer] = ['header', 'footer'].map((tag) => shell.match(new RegExp(`<${tag} class="landing__[\\s\\S]*?</${tag}>`))?.[0]);
  const head = shell.match(/ {2}<link rel="icon"[\s\S]*?(?=<\/head>)/)?.[0];
  if (!header || !footer || !head) throw new Error('The help pages take their header and footer from public/landing/pricing.html, and couldn\'t find them there.');
  if (problems.length) throw new Error(`The help pages have ${problems.length === 1 ? 'a problem' : 'problems'}:\n${[...new Set(problems)].map((text) => `  - help/${text}`).join('\n')}`);

  const nav = header.replaceAll(' aria-current="page"', '').replace('<a href="/help">', '<a href="/help" aria-current="page">');
  const inOrder = sections.flatMap((section) => section.pages);
  // Only the section you're in lists its pages, and only the page you're on lists
  // its headings. The rest are a link each.
  const headingsOf = ({ headings }) => (headings.length ? `<ul class="help__headings">${headings.map(({ id, text }) => `<li><a href="#${esc(id)}">${esc(text)}</a></li>`).join('')}</ul>` : '');
  const menuFor = (current) => `<nav class="help__menu" id="topics" aria-label="Help topics">
        <a class="help__home" href="/help">All help</a>
${sections.map(({ index, pages: list }) => (list.includes(current) ? `        <section>
          <h2>${esc(index.title)}</h2>
          <ul>${list.map((page) => `<li><a href="${page.url}"${page === current ? ' aria-current="page"' : ''}>${esc(page.menu)}</a>${page === current ? headingsOf(page) : ''}</li>`).join('')}</ul>
        </section>` : `        <a class="help__section" href="${index.url}">${esc(index.title)}</a>`)).join('\n')}
      </nav>`;
  const search = `<form class="help__search" role="search">
        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
        <input type="search" role="combobox" aria-label="Search help" placeholder="Search help" aria-expanded="false" aria-controls="help-results" aria-autocomplete="list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
        <div class="help__results" id="help-results" role="listbox" aria-label="Results" hidden></div>
        <p role="status"></p>
      </form>\n`;
  const cards = `<div class="help__cards">${sections.map(({ index, pages: list }) => `<section${TOOLS.includes(index.section) ? ` class="help__card--${index.section}"` : ''}><h2><a href="${index.url}">${esc(index.title)}</a></h2><ul>${list.slice(1).map((page) => `<li><a href="${page.url}">${esc(page.menu)}</a></li>`).join('')}</ul></section>`).join('')}</div>\n`;

  return new Map([...pages.values()].map((page) => {
    const at = inOrder.indexOf(page);
    const [before, after] = at < 0 ? [] : [inOrder[at - 1], inOrder[at + 1]];
    const home = page.file === 'index.md';
    const within = home ? undefined : pages.get(`${page.section}/index.md`);
    const name = esc(page.title === within?.title || !within ? page.title : `${page.title} – ${within.title}`);
    const description = esc(page.description);
    const url = `${ORIGIN}${page.url}`;
    const step = (to, label, rel) => (to ? `<a rel="${rel}" href="${to.url}"><small>${label}</small>${esc(to.menu)}</a>` : '<span></span>');
    // The first page has search and every topic after its opening words.
    const html = home ? page.html.replace(/(<p class="help__lede">[\s\S]*?<\/p>\n)/, (lede) => lede + search).replace(/(<h2|$)/, () => `${cards}<h2`).replace(/<h2$/, '') : page.html;
    return [page.file, `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${name}${home ? '' : ' – AT Drive help'}</title>
  <meta name="description" content="${description}">
  <meta property="og:title" content="${name}">
  <meta property="og:description" content="${description}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${url}">
  <link rel="canonical" href="${url}">
  <meta property="og:site_name" content="AT Drive">
  <meta property="og:image" content="${ORIGIN}/social/${TOOLS.includes(page.section) ? page.section : 'home'}.png">
  <meta name="twitter:card" content="summary_large_image">
${head}</head>
<body class="landing${TOOLS.includes(page.section) ? ` landing--${page.section}` : ''}">
  ${nav}

  <div class="help">
    <main class="help__main">
      ${home ? '' : search}<a class="help__topics" href="#topics"><i class="fa-solid fa-list" aria-hidden="true"></i> Help topics</a>
      <article>
${html}      </article>
      ${home ? '' : `<nav class="help__steps" aria-label="More help">${step(before, 'Previous', 'prev')}${step(after, 'Next', 'next')}</nav>`}
      <p class="help__edit"><a href="${REPO}/edit/main/help/${encodeURI(page.file)}">Edit this page</a></p>
    </main>
    ${home ? '' : menuFor(page)}
  </div>

  ${footer}
  <script src="/landing.js" defer></script>
  <script type="module" src="/help-search.js"></script>
</body>
</html>
`];
  }));
}

// What search looks through (public/help-search.js), from the pages renderHelp made:
// each page's opening, and each part of it under a heading.
export function helpIndex(pages) {
  const titleOf = (html) => plain(html.match(/<h1>([\s\S]*?)<\/h1>/)[1]);
  // Blocks end in a space, so that their words don't run together.
  const textOf = (html) => plain(html.replace(/<\/(?:p|li|dt|dd|td|th|summary|pre)>|<br>/g, ' $&'));
  return [...pages].flatMap(([file, html]) => {
    const section = sectionOf(file);
    const about = { page: titleOf(html), section: section ? titleOf(pages.get(`${section}/index.md`)) : '', ...(section === 'lexicons' ? { developers: true } : {}) };
    const article = html.slice(html.indexOf('</h1>') + '</h1>'.length, html.indexOf('</article>')).replace(/<form class="help__search"[\s\S]*?<\/form>|<div class="help__cards">[\s\S]*?<\/div>/g, '');
    const [opening, ...parts] = article.split(/(?=<h[23] id=")/);
    return [{ url: urlOf(file).replace(/\/index$/, ''), ...about, text: textOf(opening) }, ...parts.map((part) => {
      const [, id, heading, rest] = part.match(/^<h[23] id="([^"]*)">([\s\S]*?)<\/h[23]>([\s\S]*)$/);
      return { url: `${urlOf(file)}#${plain(id)}`, ...about, heading: plain(heading), text: textOf(rest) };
    })];
  });
}

// Every file under a folder, by its path from `root`, with slashes on any system.
const under = async (root, folder) => (await readdir(join(root, folder), { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile()).map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));

export async function readHelp(root) {
  const all = await under(root, 'help');
  const files = new Map(), pictures = new Map();
  for (const path of all) {
    if (path.endsWith('.md')) { if (path !== 'help/README.md') files.set(path.slice('help/'.length), await readFile(join(root, path), 'utf8')); }
    else pictures.set(path, await readFile(join(root, path)));
  }
  for (const path of await under(root, 'public/screenshots')) pictures.set(path, await readFile(join(root, path)));
  const lexicons = new Map();
  for (const path of (await under(root, 'lexicons')).filter((name) => name.endsWith('.json')).sort()) {
    const lexicon = JSON.parse(await readFile(join(root, path), 'utf8'));
    lexicons.set(lexicon.id, lexicon);
  }
  return { files, pictures, lexicons, shell: await readFile(join(root, 'public/landing/pricing.html'), 'utf8') };
}

export async function buildHelp(root, dist) {
  const help = await readHelp(root);
  const pages = renderHelp(help);
  for (const [file, html] of pages) {
    // help/docs/index.md is /help/docs, so it's help/docs.html.
    const to = join(dist, `${urlOf(file).slice(1)}.html`);
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, html);
  }
  await writeFile(join(dist, 'help/search.json'), JSON.stringify(helpIndex(pages)));
  for (const path of help.pictures.keys()) if (path.startsWith('help/')) await cp(join(root, path), join(dist, path), { recursive: true });
}
