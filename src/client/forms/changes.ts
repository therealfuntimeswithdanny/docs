import { DEFAULT_ENDING, endingsFrom, linkNamesFrom, LOGIC_MAX, logicFrom } from './logic.ts';
import { BRAND_MAX, cleanLink, lookFrom } from './look.ts';
import {
  type FormItem, type FormSettings, hasOptions, itemsFrom, MAX_ITEMS, MAX_OPTIONS, MAX_SUBMIT_LABEL, MAX_THANKS_HEADING, optionIdsOf, settingsFrom,
} from './model.ts';
import { atom, copy, dict, fields, hash, isObject, list, sorted, text, type Tree, treeKind, when } from '../live/tree.ts';

export { carry, opsFrom, sorted, spliceOf, type Op, type Splice, type Tree } from '../live/tree.ts';

// What a form is made of, for editing it together: see live/tree.ts for how
// changes to it are applied and put together, and live.ts for who does it when.

const ANY_ID = /^@?[a-zA-Z0-9_-]{1,64}$/;
const isId = (value: unknown) => typeof value === 'string' && ANY_ID.test(value);
const flag = when((value) => typeof value === 'boolean');
const id = when(isId);
const time = when((value) => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)));
const amount = when((value) => typeof value === 'string' && value.length <= 20);
const blob = when((value) => isObject(value) && value.$type === 'blob');
const look = (key: string) => atom((value) => (lookFrom({ [key]: value }) as Tree | undefined)?.[key]);
const itemField = (type: string, key: string) => atom((value) => (itemsFrom([{ id: 'a', type, title: '', [key]: value }])[0] as Tree | undefined)?.[key]);

const ITEM = fields({
  id,
  type: atom((value) => itemsFrom([{ id: 'a', type: value }])[0]?.type),
  title: text(5000), description: text(20_000), alt: text(2000),
  required: flag, other: flag,
  options: list('id', MAX_OPTIONS, fields({ id, text: text(1000) })),
  validation: itemField('short', 'validation'), files: itemField('file', 'files'),
  image: blob, score: id, icon: itemField('text', 'icon'),
}, { needs: 'type' });

const SETTINGS = fields({
  accepting: flag, limitOne: flag, allowEdit: flag, progressBar: flag, numbers: flag, celebrate: flag, hideScores: flag, hadLog: flag, emailCopy: flag,
  requireSignIn: when((value) => value === false), hadAnonymous: flag,
  closesAt: time, closedAt: time,
  closedMessage: text(5000), confirmation: text(5000), submitLabel: text(MAX_SUBMIT_LABEL), thanksHeading: text(MAX_THANKS_HEADING),
  look: fields({
    ...Object.fromEntries([
      'accent', 'background', 'headingFont', 'bodyFont', 'pattern', 'mode', 'textSize', 'align', 'corners', 'cards', 'buttons', 'width', 'strip', 'cover', 'logo', 'backdrop',
    ].map((key) => [key, look(key)])),
    brand: fields({
      name: text(BRAND_MAX.name), tagline: text(BRAND_MAX.tagline), footer: text(BRAND_MAX.footer),
      url: atom(cleanLink), links: atom((value) => lookFrom({ brand: { links: value } })?.brand?.links),
    }),
  }),
  logic: fields({
    // A rule only makes sense as a whole, and so does where a page leads.
    rules: list('id', LOGIC_MAX.rules, atom((value) => logicFrom({ rules: [value] })?.rules[0]), ANY_ID),
    after: list('from', LOGIC_MAX.items, atom((value) => logicFrom({ after: [value] })?.after[0]), ANY_ID),
  }),
  endings: list('id', LOGIC_MAX.endings, fields({
    id, heading: text(LOGIC_MAX.heading), message: text(LOGIC_MAX.message), alt: text(2000),
    confetti: flag, copy: flag, unsaved: flag, image: blob,
    scores: when((value) => Array.isArray(value) && value.length <= LOGIC_MAX.scores && value.every(isId)),
    button: atom((value) => endingsFrom([{ id: 'a', button: value }])?.[0].button),
  }), new RegExp(`^(${DEFAULT_ENDING}|[a-zA-Z0-9_-]{1,64})$`)),
  scores: list('id', LOGIC_MAX.scores, fields({
    id, name: text(LOGIC_MAX.name), before: text(LOGIC_MAX.around), after: text(LOGIC_MAX.around), outOf: flag,
    parts: list('question', LOGIC_MAX.parts, fields({ question: id, each: amount, times: id, points: dict(ANY_ID, amount) })),
  })),
  linkValues: atom(linkNamesFrom),
  icon: atom((value) => settingsFrom({ icon: value }).icon),
});

const FORM = fields({
  title: text(1000), description: text(20_000),
  items: list('id', MAX_ITEMS, ITEM),
  settings: SETTINGS,
  brandKit: when((value) => typeof value === 'string' && value.length <= 600),
  // Only whoever made the form changes these.
  own: fields({ published: flag, held: flag }, { only: 'maker' }),
});


type Entry = Record<string, unknown>;
const kind = treeKind(FORM);
export const { applyOps, changesBetween, merge } = kind;
export const treeFrom = (value: unknown, mine = true): Tree => kind.from(value, mine);

// Says whether two pages have the same form.
export const sumOf = (form: Tree): string => hash(JSON.stringify(sorted(form)));

// --- As the editor has it ---
export type LiveContents = { title: string; description: string; items: FormItem[]; settings: FormSettings; brandKit?: string; published?: boolean; held?: boolean };

// Options have ids here, so two people can change them at once: they're given
// out for good the first time.
export function treeOf({ title, description, items, settings, brandKit, published, held }: LiveContents): Tree {
  return treeFrom({
    title, description, settings, brandKit, own: { published: published || undefined, held: held || undefined },
    items: items.map((item) => {
      if (!item.options?.length) return { ...item, options: undefined };
      if (item.optionIds?.length !== item.options.length) delete item.optionIds;
      const names = optionIdsOf(item);
      return { ...item, options: item.options.map((option, index) => ({ id: names[index], text: option })) };
    }),
  });
}

export function contentsOf(tree: Tree): LiveContents {
  const { title, description, items, settings, brandKit, own } = copy(tree) as Tree;
  return {
    title: (title as string | undefined) ?? '',
    description: (description as string | undefined) ?? '',
    items: ((items as Array<Entry & { options?: Entry[] }> | undefined) ?? []).map(({ options, ...item }) => ({
      ...item, title: item.title ?? '',
      ...(options || hasOptions(item.type as FormItem['type']) ? { options: (options ?? []).map((option) => option.text ?? ''), optionIds: (options ?? []).map((option) => option.id) } : {}),
    }) as unknown as FormItem),
    settings: settingsOf(settings as Tree | undefined),
    ...(brandKit ? { brandKit: brandKit as string } : {}),
    ...((own as Tree | undefined)?.published === true ? { published: true } : {}),
    ...((own as Tree | undefined)?.held === true ? { held: true } : {}),
  };
}
// Text as it's being typed, not as it's stored: a space at the end stays.
function settingsOf(raw: Tree = {}): FormSettings {
  const endings = raw.endings as FormSettings['endings'];
  const scores = (raw.scores as Array<Entry> | undefined)?.map((score) => ({ ...score, name: score.name ?? '', parts: score.parts ?? [] })) as FormSettings['scores'];
  const logic = raw.logic as Partial<NonNullable<FormSettings['logic']>> | undefined;
  return {
    ...settingsFrom({}), closedMessage: '', confirmation: '', ...raw,
    ...(endings ? { endings } : {}),
    ...(scores ? { scores } : {}),
    ...(logic ? { logic: { rules: logic.rules ?? [], after: logic.after ?? [] } } : {}),
  } as FormSettings;
}
