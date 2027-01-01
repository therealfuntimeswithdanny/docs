// The reference in the help pages about lexicons: what a ```lexicon block in
// help/lexicons/*.md turns into, from the lexicon's own file in lexicons/.

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const REPO = 'https://github.com/therealfuntimeswithdanny/docs';
// A description longer than this shows its first sentence, and the rest when asked.
const LONG = 420;
// A full stop or colon that ends something, then what starts the next.
const sentences = (text) => text.split(/(?<=[.;])\s+(?=[A-Za-z"])/).reduce((all, part) => {
  const last = all.at(-1);
  // Not inside brackets, where the lists of what's in an object are.
  const open = last ? (last.match(/[([{]/g)?.length ?? 0) - (last.match(/[)\]}]/g)?.length ?? 0) : 0;
  if (last && (open > 0 || !/^[A-Z]|;$/.test(part) && last.endsWith('.') && last.length < 20)) all[all.length - 1] = `${last} ${part}`;
  else all.push(part);
  return all;
}, []);
const count = (n) => n.toLocaleString('en-US');
const size = (bytes) => (bytes % 1048576 ? `${count(Math.round(bytes / 1000))} KB` : `${bytes / 1048576} MB`);
const KEYS = {
  tid: 'a <a href="https://atproto.com/specs/tid">TID</a>, so they sort by when they were made',
  'literal:self': 'always <code>self</code>, so there’s one',
  any: 'any text, see the description',
};
const WORDS = { string: 'text', integer: 'whole number', boolean: 'true or false', blob: 'blob', object: 'object', unknown: 'object, not checked by the schema' };

// `pageOf`: the page each lexicon is on, by its ID.
export function lexiconDocs({ lexicons, pageOf }) {
  const anchor = (id, name) => (name && name !== 'main' ? `${id}-${name}` : id);
  const linked = (text) => esc(text).replace(/\bcc\.coffeencode\.(?:docs|drive)\.[a-zA-Z]+(?:&#35;|#)?[a-zA-Z]*/g, (found) => {
    const [id, name] = found.split('#');
    const page = pageOf.get(id);
    return page ? `<a href="${page}#${esc(anchor(id, name))}"><code>${found}</code></a>` : `<code>${found}</code>`;
  });
  const words = (text) => {
    if (!text) return '';
    const all = sentences(text);
    if (text.length <= LONG || all.length < 2) return `<p>${linked(text)}</p>`;
    return `<p>${linked(all[0])}</p><details><summary>More about this</summary>${all.slice(1).map((part) => `<p>${linked(part)}</p>`).join('')}</details>`;
  };
  const refTo = (id, ref) => { const [to, name] = ref.split('#'); return linked(name ? `${to || id}#${name}` : to); };
  const typeOf = (id, def) => {
    if (def.type === 'ref') return refTo(id, def.ref);
    if (def.type === 'union') return def.refs.map((ref) => refTo(id, ref)).join(' or ');
    if (def.type === 'array') return `list of ${typeOf(id, def.items).replace(/, (at most .*)$/, ' ($1)')}${def.maxLength ? `, at most ${count(def.maxLength)} items` : ''}`;
    const limits = [
      def.maxGraphemes ? `at most ${count(def.maxGraphemes)} characters` : def.type === 'string' && def.maxLength && `at most ${count(def.maxLength)} bytes`,
      def.minimum !== undefined && def.maximum !== undefined ? `${count(def.minimum)} to ${count(def.maximum)}`
        : def.minimum !== undefined ? `${count(def.minimum)} or more` : def.maximum !== undefined && `at most ${count(def.maximum)}`,
      def.accept && def.accept.map((type) => `<code>${esc(type)}</code>`).join(', '),
      def.maxSize && `at most ${size(def.maxSize)}`,
    ].filter(Boolean);
    return [def.format ? esc(def.format) : WORDS[def.type] ?? esc(def.type), ...limits].join(', ');
  };
  const choices = (values) => (values ? `<p>${values.map((value) => `<code>${esc(value)}</code>`).join(' ')}</p>` : '');
  const fields = (id, name, { properties = {}, required = [] }) => {
    const all = Object.entries(properties);
    if (!all.length) return '';
    return `<dl class="lexicon__fields">${all.map(([field, def]) => `<div id="${esc(`${anchor(id, name)}-${field}`)}"><dt><code>${esc(field)}</code> <span>${typeOf(id, def)}${required.includes(field) ? '' : ' (optional)'}</span></dt><dd>${words(def.description)}${choices(def.enum ?? def.knownValues ?? def.items?.knownValues)}</dd></div>`).join('')}</dl>\n`;
  };
  // The spaces a record can be in. One in none is an ordinary public record.
  const spacesOf = (id) => [...lexicons.values()].filter(({ defs }) => defs.main?.type === 'space' && defs.main.collections.includes(id)).map((space) => space.id);
  const whereOf = (id) => spacesOf(id).map(linked).join(' or ') || 'A public repo';
  const lists = (ids) => `<ul>${ids.map((to) => `<li>${linked(to)}</li>`).join('')}</ul>\n`;

  return {
    // One lexicon. `anchors` takes every ID that can be linked to.
    block(id, anchors) {
      const { defs } = lexicons.get(id);
      const { main } = defs;
      const mark = (to) => { anchors.add(to); return esc(to); };
      for (const [name, def] of Object.entries(defs)) {
        for (const field of Object.keys((def.record ?? def).properties ?? {})) anchors.add(`${anchor(id, name)}-${field}`);
      }
      const facts = main.type === 'record' ? `<ul><li><strong>Kept in:</strong> ${whereOf(id)}</li><li><strong>Record keys:</strong> ${KEYS[main.key] ?? esc(main.key)}</li></ul>\n`
        : main.type === 'space' ? `<ul><li><strong>Space keys:</strong> ${KEYS[main.key] ?? esc(main.key)}</li></ul>\n` : '';
      const body = main.type === 'space' ? `<p>It can hold:</p>${lists(main.collections)}`
        : main.type === 'permission-set' ? `<p>${esc(main.detail)}</p><p>It lets an app create, update and delete:</p>${lists(main.permissions.flatMap(({ collection }) => collection ?? []))}`
          : fields(id, 'main', main.record ?? main);
      return `<div class="lexicon" id="${mark(id)}">
<p class="lexicon__id"><code>${esc(id)}</code> <a href="${REPO}/blob/main/lexicons/${id.replaceAll('.', '/')}.json">JSON</a></p>
${words(main.description)}${facts}${body}${Object.entries(defs).filter(([name]) => name !== 'main').map(([name, def]) => `<h3 id="${mark(anchor(id, name))}"><code>#${esc(name)}</code></h3>\n${words(def.description)}${fields(id, name, def)}`).join('')}</div>\n`;
    },
    // All of them, each with the start of its description.
    list() {
      const row = ({ id, defs: { main } }) => `<tr><td>${linked(id)}</td><td>${esc(main.description ? sentences(main.description)[0] : main.title)}</td></tr>`;
      return `<div class="help__table lexicon__list" tabindex="0"><table><thead><tr><th scope="col">Lexicon</th><th scope="col">What it is</th></tr></thead><tbody>${[...lexicons.values()].sort((a, b) => a.id.localeCompare(b.id)).map(row).join('')}</tbody></table></div>\n`;
    },
  };
}
