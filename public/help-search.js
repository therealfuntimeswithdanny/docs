// Search in the help pages. It looks through /help/search.json, which the build
// makes from the pages (scripts/help.mjs), in the browser: what someone types is
// sent nowhere. A file of its own because the Content-Security-Policy only allows
// scripts from this origin.

const LIMIT = 8;
// Words that say nothing about what someone is looking for.
const SMALL = new Set('a an and are can do does for from how i in is it me mode my of on or the this to we what when where why with you your'.split(' '));
// Lower case without accents, and the same length, so that places in it are places in the text.
const flat = (text) => text.replace(/[^]/g, (c) => { const d = c.normalize('NFD')[0].toLowerCase(); return d.length === 1 ? d : c; });
const LETTER = /[\p{L}\p{N}]/u;
// “files” finds “file” too.
const stem = (word) => (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word);

export function wordsOf(query) {
  const all = flat(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  const big = all.filter((word) => !SMALL.has(word));
  return [...new Set((big.length ? big : all).map(stem))];
}

// Other words for the same thing, which find each other.
const SAME = [
  ['collaborate', 'collaboration', 'together'], ['colour', 'color'], ['dark', 'theme'], ['delete', 'remove', 'trash'], ['photo', 'picture', 'image'],
  ['login', 'log', 'sign'], ['undo', 'restore'], ['invite', 'share'], ['slideshow', 'slide', 'present'], ['powerpoint', 'pptx'], ['excel', 'xlsx'], ['word', 'docx'],
  ['export', 'download', 'save'], ['answer', 'response'], ['quiz', 'score'],
];
const alike = (word) => [word, ...SAME.filter((words) => words.includes(word)).flat().filter((other) => other !== word)];

// Where a word starts in a text, at the start of a word of it.
function placesOf(text, word) {
  const places = [];
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) if (!at || !LETTER.test(text[at - 1])) places.push(at);
  return places;
}

// The parts of pages that fit, best first. Those with every word, or if there are
// none, those with the most.
export function search(index, query) {
  const words = wordsOf(query);
  if (!words.length) return [];
  const found = [];
  for (const [at, entry] of index.entries()) {
    entry.flat ??= { heading: flat(entry.heading ?? ''), page: flat(entry.page), section: flat(entry.section), text: flat(entry.text) };
    let score = 0, has = 0;
    for (const word of words) {
      const { heading, page, section, text } = entry.flat;
      const worthOf = (like) => {
        const inText = placesOf(text, like).length;
        return (placesOf(heading, like).length ? 12 : 0)
          // A page's first part stands for the page.
          + (placesOf(page, like).length ? (entry.heading ? 4 : 14) : 0) + (placesOf(section, like).length ? 3 : 0) + (inText ? 1 + Math.min(inText, 4) / 2 : 0);
      };
      // The word itself counts for more than another like it.
      const worth = Math.max(...alike(word).map((like, i) => worthOf(like) * (i ? 0.6 : 1)));
      if (worth) has += 1;
      score += worth;
    }
    // All there is to a title, rather than a word of it.
    if (wordsOf(entry.heading ?? entry.page).join(' ') === words.join(' ')) score += 10;
    // Most people aren't looking for how records are stored.
    if (has) found.push({ entry, at, has, score: entry.developers ? score / 3 : score });
  }
  const most = Math.max(0, ...found.map(({ has }) => has));
  return found.filter(({ has }) => has === most).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, LIMIT).map(({ entry }) => entry);
}

// A text in pieces, [text, whether it's a word searched for]. A long one is cut
// to the part around the first.
export function pieces(text, words, length = Infinity) {
  const low = flat(text);
  const marks = words.flatMap(alike).flatMap((word) => placesOf(low, word).map((from) => [from, from + word.length])).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let start = 0, end = text.length;
  if (text.length > length) {
    const first = marks[0]?.[0] ?? 0;
    if (first > length / 2) start = text.indexOf(' ', first - Math.round(length / 3)) + 1;
    if (start > first) start = first;
    if (start + length < text.length) end = Math.max(text.lastIndexOf(' ', start + length), marks[0]?.[1] ?? 0);
  }
  const parts = start ? [['… ', false]] : [];
  let at = start;
  for (const [from, to] of marks) {
    if (from < at || to > end) continue;
    if (from > at) parts.push([text.slice(at, from), false]);
    parts.push([text.slice(from, to), true]);
    at = to;
  }
  if (at < end) parts.push([text.slice(at, end), false]);
  if (end < text.length) parts.push([' …', false]);
  return parts;
}

function start(form) {
  const input = form.querySelector('input');
  const list = form.querySelector('[role="listbox"]');
  const status = form.querySelector('[role="status"]');
  let loading, active = -1, turn = 0;
  const load = () => {
    loading ??= fetch('/help/search.json').then((response) => { if (!response.ok) throw new Error(response.status); return response.json(); });
    // It can be tried again.
    loading.catch(() => { loading = undefined; });
    return loading;
  };
  const choose = (to) => {
    active = to;
    [...list.children].forEach((option, i) => option.setAttribute('aria-selected', String(i === to)));
    if (to < 0) { input.removeAttribute('aria-activedescendant'); return; }
    input.setAttribute('aria-activedescendant', list.children[to].id);
    list.children[to].scrollIntoView({ block: 'nearest' });
  };
  const open = (shown) => { list.hidden = !shown; input.setAttribute('aria-expanded', String(shown)); if (!shown) choose(-1); };
  const close = () => { turn += 1; open(false); status.textContent = ''; };
  const marked = (to, parts) => { to.append(...parts.map(([text, mark]) => { if (!mark) return text; const node = document.createElement('mark'); node.textContent = text; return node; })); return to; };
  const element = (tag, name) => { const node = document.createElement(tag); node.className = name; return node; };

  const show = async () => {
    const mine = turn += 1;
    const query = input.value.trim();
    const words = wordsOf(query);
    if (!words.length) { close(); return; }
    let index;
    try { index = await load(); } catch {
      if (mine === turn) { open(false); status.textContent = 'Search didn’t load. Check your connection and try again.'; }
      return;
    }
    if (mine !== turn) return;
    const found = search(index, query);
    list.replaceChildren(...found.map((entry, i) => {
      const option = element('a', 'help__result');
      option.id = `help-result-${i}`;
      option.href = entry.url;
      option.tabIndex = -1;
      option.setAttribute('role', 'option');
      const where = entry.heading ? [entry.section, entry.page] : [entry.section];
      option.append(marked(element('strong', ''), pieces(entry.heading ?? entry.page, words)));
      const path = element('small', '');
      path.textContent = [...new Set(where)].filter(Boolean).join(' › ');
      if (path.textContent) option.append(path);
      if (entry.text) option.append(marked(element('span', ''), pieces(entry.text, words, 130)));
      return option;
    }));
    open(found.length > 0);
    choose(found.length ? 0 : -1);
    list.scrollTop = 0;
    status.textContent = found.length ? `${found.length} ${found.length === 1 ? 'result' : 'results'}` : `Nothing found for “${query}”. Try fewer or different words.`;
    status.classList.toggle('visually-hidden', found.length > 0);
  };

  input.addEventListener('focus', () => { load().catch(() => {}); if (input.value.trim() && list.hidden) void show(); });
  input.addEventListener('input', () => void show());
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const count = list.hidden ? 0 : list.children.length;
    if (event.key === 'Escape' && (input.value || count)) { event.preventDefault(); input.value = ''; close(); }
    else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
      event.preventDefault();
      choose((active + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!list.hidden) list.children[active]?.click();
  });
  // Pressing a result mustn't take the focus first, which closes them.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  // A result on this page only moves it.
  list.addEventListener('click', (event) => { if (event.target.closest('a') && !event.metaKey && !event.ctrlKey && !event.shiftKey) { close(); input.blur(); } });
  form.addEventListener('focusout', (event) => { if (!form.contains(event.relatedTarget)) close(); });
  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    input.focus();
    input.select();
  });
}

if (typeof document !== 'undefined') for (const form of document.querySelectorAll('.help__search')) start(form);
