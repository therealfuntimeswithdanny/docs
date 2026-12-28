import type { LiveContents } from '../src/client/forms/changes.ts';
import { DEFAULT_ENDING, type Rule } from '../src/client/forms/logic.ts';
import { withTheme, THEMES } from '../src/client/forms/look.ts';
import { addOption, type FormItem, type ItemType, newItem, optionIdsOf, removeOption, settingsFrom } from '../src/client/forms/model.ts';
import type { Random } from './sheets-random.ts';

// Forms and things done to them at random, as the editor does them.
let ids = 0;
const made = (type: ItemType): FormItem => { const item = newItem(type); item.id = `n${ids += 1}`; optionIdsOf(item); return item; };
const TYPES: ItemType[] = ['short', 'paragraph', 'choice', 'checkboxes', 'dropdown', 'date', 'file', 'text', 'section', 'image', 'score'];

export function randomForm(): LiveContents {
  const items = (['short', 'choice', 'section', 'paragraph', 'checkboxes', 'dropdown'] as const).map((type, index) => ({ ...newItem(type), id: `q${index}`, title: `Question ${index}` }));
  for (const item of items) if (item.options) { item.options = ['Red', 'Green', 'Blue']; item.optionIds = [`${item.id}a`, `${item.id}b`, `${item.id}c`]; }
  return {
    title: 'Trip', description: 'Where to?', items,
    settings: { ...settingsFrom({}), endings: [{ id: 'e1', heading: 'Bye' }], scores: [{ id: 's1', name: 'Total', parts: [{ question: 'q1', points: { q1a: '1' } }] }], logic: { rules: [{ id: 'r1', match: 'all', when: [{ question: 'q1', op: 'any', options: ['q1a'] }], then: 'go', page: 'q2' }], after: [{ from: 'q2', ending: 'e1' }] } },
  };
}

export const typed = ({ int, pick }: Random, text = '') => {
  const at = int(text.length + 1);
  return text.slice(0, at) + pick(['a', 'b ', 'sea', '', '👋', 'ü']) + text.slice(Math.min(text.length, at + int(4)));
};

export function act(r: Random, form: LiveContents) {
  const { int, pick } = r;
  const { items, settings } = form;
  const item = items.length ? pick(items) : undefined;
  const move = <T>(list: T[]) => { if (list.length) { const [one] = list.splice(int(list.length), 1); list.splice(int(list.length + 1), 0, one); } };
  const optioned = items.filter((entry) => entry.options?.length);
  pick<() => void>([
    () => { form.title = typed(r, form.title); },
    () => { form.description = typed(r, form.description); },
    ...Array<() => void>(4).fill(() => { if (item) item.title = typed(r, item.title); }),
    () => { if (item) item.description = typed(r, item.description); },
    () => { if (item) item.required = !item.required; },
    () => { items.splice(int(items.length + 1), 0, made(pick(TYPES))); },
    () => { if (item && items.length > 2) items.splice(items.indexOf(item), 1); },
    () => { move(items); }, () => { move(items); },
    () => { if (item) { item.type = pick(TYPES); if (['choice', 'checkboxes', 'dropdown'].includes(item.type)) item.options ??= ['Option 1']; } },
    () => { if (item) { const copy = structuredClone(item); copy.id = `n${ids += 1}`; items.splice(items.indexOf(item) + 1, 0, copy); } },
    () => { if (optioned.length) { const one = pick(optioned); one.options![int(one.options!.length)] = typed(r, 'Red'); } },
    () => { if (optioned.length) { const one = pick(optioned); optionIdsOf(one); addOption(one, 'New', int(one.options!.length + 1)); } },
    () => { if (optioned.length) { const one = pick(optioned); optionIdsOf(one); removeOption(one, int(one.options!.length)); } },
    () => { settings.confirmation = typed(r, settings.confirmation); },
    () => { settings.submitLabel = typed(r, settings.submitLabel); },
    () => { settings.accepting = !settings.accepting; },
    () => { settings.look = pick([undefined, withTheme(settings.look, pick(THEMES)), { ...settings.look, brand: { ...settings.look?.brand, name: typed(r, settings.look?.brand?.name) } }]); },
    () => { settings.look = { ...settings.look, cover: pick([{ art: 'waves' }, { image: { $type: 'blob', ref: { $link: 'bafy' }, mimeType: 'image/png', size: 2 }, alt: 'Sea' }] as const) }; },
    () => { (settings.endings ??= []).push({ id: `e${ids += 1}` }); },
    () => { settings.endings = settings.endings?.filter(() => int(2)); },
    () => { const ending = settings.endings?.at(-1); if (ending) { ending.heading = typed(r, ending.heading); ending.copy = !ending.copy; } },
    () => { const endings = settings.endings ??= []; if (!endings.some(({ id }) => id === DEFAULT_ENDING)) endings.push({ id: DEFAULT_ENDING, button: { url: 'https://example.com/' } }); },
    () => {
      const rule: Rule = { id: `r${ids += 1}`, match: 'any', when: [{ question: item?.id, op: 'answered' }], then: 'show', items: [] };
      settings.logic = { rules: [...(settings.logic?.rules ?? []), rule], after: settings.logic?.after ?? [] };
    },
    () => { const rule = settings.logic?.rules.at(-1); if (rule) { rule.when.push({ question: 'q3', op: 'has', text: ['x'] }); rule.match = 'all'; } },
    () => { if (settings.logic) move(settings.logic.rules); },
    () => { settings.logic = { rules: [], after: [] }; },
    () => { settings.scores = [...(settings.scores ?? []), { id: `s${ids += 1}`, name: '', parts: [] }]; },
    () => { const score = settings.scores?.at(-1); if (score) { score.name = typed(r, score.name); if (item && !score.parts.some((part) => part.question === item.id)) score.parts.push({ question: item.id, points: { a: '1.5' } }); } },
    () => { const part = settings.scores?.[0]?.parts[0]; if (part) part.points = { ...part.points, [pick(['q1a', 'q1b', '@other'])]: String(int(9)) }; },
    () => { settings.linkValues = pick([undefined, ['source'], ['source', 'who']]); },
  ])();
}
