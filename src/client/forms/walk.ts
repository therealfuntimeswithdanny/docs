// What a form's logic does. `planOf` checks the rules against the questions,
// and `walk` follows a person's answers through the form: the pages they go
// through, what they're shown, what they have to answer and how it ends.
//
// Filling in a form, its preview, sending it and the editor's warnings all use
// this one walk, so they can't disagree. The rules can come from anyone's
// form, so nothing here can loop or run what they say.
//
// - Pages only lead forward. A rule that points back is broken.
// - A broken or unfinished rule is ignored whole. Leaving out one of its
//   conditions could apply it to people its owner didn't mean.
// - Conditions are about questions people have already passed, and only those
//   they were shown: a condition about a question someone never saw is false,
//   whatever it says. One they saw and left blank can be "is not".
// - A rule that leads somewhere is looked at on leaving the last page it asks
//   about, or the next page someone gets to if they never see that one.
// - A question with a "show" rule is hidden until one of those applies. "Hide"
//   wins over "show". A page that has everything on it hidden is skipped.
// - A score counts the questions people were shown, up to where they are.
//   Someone shown none of them has no score, which isn't the same as 0: a
//   condition about it is false, and nothing shows or keeps it. A
//   rule about one goes by the questions that count toward it, and a rule about
//   the link's values, known from the start, by the first page.

import {
  type Condition, DEFAULT_ENDING, type Ending, endingsOf, type Op, OTHER, numberFrom, type Outcome, type Rule, type Score, type ScorePart, START, type Target,
} from './logic.ts';
import { type Answer, type FormItem, type FormSettings, hasOptions, isAnswered, isQuestion, optionsChosen, type Page, pagesOf } from './model.ts';

export type LogicPage = Page & { id: string; number: number; name: string };
export type Problem = { message: string; rule?: string; page?: string; ending?: string; score?: string; item?: string };
export type Plan = {
  items: FormItem[];
  pages: LogicPage[];
  endings: Ending[];
  // The rules that work, in order.
  rules: Rule[];
  problems: Problem[];
  // Whether answers can change anything: what people see, or where they go.
  branches: boolean;
  after: Map<string, Target>;
  goRules: Map<number, Rule[]>;
  itemRules: Map<string, Rule[]>;
  // Nobody answering sees a score.
  hideScores?: boolean;
  // Every score, with only the parts that work.
  scores: Score[];
  links: string[];
};

// --- Names, for the editor, the preview and the results ---
const cut = (value: string, max = 60) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
export const itemName = (item: FormItem) => cut(item.title.trim() || (isQuestion(item) ? 'Untitled question' : item.type === 'image' ? 'Untitled image' : item.type === 'score' ? 'Score' : 'Untitled text'));
export const scoreName = (score: Score) => cut(score.name.trim() || 'Untitled score', 40);
export const pageName = (page: LogicPage) => (page.name ? `Page ${page.number}: ${cut(page.name, 40)}` : `Page ${page.number}`);
export const endingName = (endings: Ending[], id: string) => {
  const index = endings.findIndex((ending) => ending.id === id);
  if (index < 0) return 'Deleted ending';
  if (id === DEFAULT_ENDING) return 'Default ending';
  return cut(endings[index].heading?.trim() || `Ending ${index + 1}`, 40);
};

export const logicPages = (items: FormItem[]): LogicPage[] => pagesOf(items).map((page, index) => ({
  ...page, id: page.section?.id ?? START, number: index + 1, name: page.section?.title.trim() || '',
}));

// --- What can be asked about each kind of question ---
export type Kind = 'options' | 'text' | 'number' | 'date' | 'time' | 'file';
export function kindOf(item: FormItem): Kind {
  if (hasOptions(item.type)) return 'options';
  if (item.type === 'date' || item.type === 'time' || item.type === 'file') return item.type;
  return item.validation?.format === 'number' ? 'number' : 'text';
}
const ORDERED: Op[] = ['eq', 'gt', 'lt', 'gte', 'lte', 'between'];
const OPS_OF: Record<Kind, Op[]> = {
  options: ['any', 'none'],
  text: ['has', 'lacks', 'is'],
  number: ORDERED,
  date: ORDERED,
  time: ['eq', 'gt', 'lt', 'between'],
  file: [],
};
export const opsFor = (item: FormItem): Op[] => [
  ...(item.type === 'checkboxes' ? ['any', 'all', 'none'] as Op[] : OPS_OF[kindOf(item)]), 'answered', 'blank',
];

export const SCORE_OPS: Op[] = [...ORDERED, 'top'];
export const LINK_OPS: Op[] = ['is', 'has', 'lacks', 'answered', 'blank'];

const OP_TEXT: Partial<Record<Op, string>> = {
  any: 'is', none: 'is not', all: 'includes all of', has: 'contains', lacks: 'doesn\'t contain', is: 'is exactly',
  eq: 'is', gt: 'is more than', lt: 'is less than', gte: 'is at least', lte: 'is at most', between: 'is between',
  answered: 'is answered', blank: 'is left blank', top: 'is the highest',
};
const LINK_TEXT: Partial<Record<Op, string>> = { is: 'is', answered: 'is there', blank: 'isn\'t there' };
export const linkOpText = (op: Op) => LINK_TEXT[op] ?? OP_TEXT[op]!;
const DATE_TEXT: Partial<Record<Op, string>> = { gt: 'is after', lt: 'is before', gte: 'is on or after', lte: 'is on or before' };
export function opText(op: Op, item?: FormItem): string {
  if (item?.type === 'checkboxes' && op === 'any') return 'includes any of';
  if (item?.type === 'checkboxes' && op === 'none') return 'includes none of';
  if (item?.type === 'file' && op === 'answered') return 'has a file';
  if (item?.type === 'file' && op === 'blank') return 'has no file';
  return ((item?.type === 'date' || item?.type === 'time') && DATE_TEXT[op]) || OP_TEXT[op]!;
}

// --- Matching text ---
// Capitals, accents, punctuation and extra spaces don't matter. Only the marks
// Latin letters take are dropped: in Japanese or Hindi, marks change the word.
export function plainText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
    .replace(/['’‘`´ʼ]/g, '')
    .replace(/\ufe0f/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\p{S}]+/gu, ' ')
    .replace(/\p{S}/gu, ' $& ')
    .replace(/ +/g, ' ')
    .trim();
}
// Languages written without spaces have no words to match whole.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
export function hasPhrase(value: string, phrase: string): boolean {
  const wanted = plainText(phrase);
  if (!wanted) return false;
  const within = plainText(value);
  return UNSPACED.test(wanted) ? within.includes(wanted) : ` ${within} `.includes(` ${wanted} `);
}

// --- Comparing numbers, dates and times ---
const DAY = 86_400_000;
const dayFrom = (value: string) => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  return Number.isFinite(at) ? at / DAY : undefined;
};
export const TODAY = /^today(?:([+-])(\d{1,5}))?$/;
// A number that sorts the way the kind does, or undefined when it isn't one.
export function sortable(kind: Kind, value: string | undefined, today: string): number | undefined {
  if (value === undefined) return undefined;
  if (kind === 'number') return numberFrom(value);
  if (kind === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : undefined;
  const relative = value.match(TODAY);
  if (!relative) return dayFrom(value);
  const from = dayFrom(today);
  return from === undefined ? undefined : from + (relative[1] === '-' ? -1 : 1) * Number(relative[2] || 0);
}
// A date someone says it is where they are, if it can be one somewhere at `now`.
export const dateNear = (value: unknown, now: number): string | undefined =>
  (typeof value === 'string' && [-DAY, 0, DAY].some((by) => new Date(now + by).toISOString().slice(0, 10) === value) ? value : undefined);
// The person's own date, as they'd write it.
export const localDate = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// --- Checking the rules ---
export const needsValue = (op: Op) => op !== 'answered' && op !== 'blank' && op !== 'top';

// Whether a part of a score works, for a question and what it's multiplied by.
export const canScore = (item: FormItem | undefined) => Boolean(item) && (hasOptions(item!.type) || kindOf(item!) === 'number' && isQuestion(item!));
function partProblem(part: ScorePart, byId: Map<string, FormItem>): string | undefined {
  const item = byId.get(part.question);
  if (!item) return 'It counts a question that was deleted.';
  if (!canScore(item)) return `“${itemName(item)}” changed type, so it can't be counted.`;
  if (part.times === undefined) return undefined;
  const times = byId.get(part.times);
  return times && isQuestion(times) && kindOf(times) === 'number' ? undefined : `“${itemName(item)}” is multiplied by a question that was deleted or isn't a number.`;
}
// The questions a condition waits for.
const scoreQuestions = (scores: Score[]) => scores.flatMap((score) => score.parts.flatMap((part) => [part.question, ...(part.times ? [part.times] : [])]));
export function questionsAsked(rule: Rule, scores: Score[]): string[] {
  return [...new Set(rule.when.flatMap(({ question, score, op }) => (score ? scoreQuestions(op === 'top' ? scores : scores.filter(({ id }) => id === score)) : question ?? [])))];
}

// What's wrong with a condition, or undefined.
function conditionProblem(condition: Condition, byId: Map<string, FormItem>, scores: Score[], links: string[]): string | undefined {
  if (condition.score) {
    const score = scores.find(({ id }) => id === condition.score);
    if (!score) return 'It asks about a score that was deleted.';
    if (!SCORE_OPS.includes(condition.op)) return `Choose what to ask about “${scoreName(score)}”.`;
    if (condition.op === 'top') return scores.length > 1 ? undefined : 'There\'s only one score, so it\'s always the highest.';
    return score.parts.length ? valueProblem(condition, 'number', `“${scoreName(score)}”`) : `Nothing counts toward “${scoreName(score)}” yet.`;
  }
  if (condition.link) {
    if (!links.includes(condition.link)) return `It asks about “${condition.link}”, which the link no longer carries.`;
    if (!LINK_OPS.includes(condition.op)) return `Choose what to ask about “${condition.link}”.`;
    return needsValue(condition.op) ? valueProblem(condition, 'text', `“${condition.link}”`) : undefined;
  }
  if (!condition.question) return 'Choose a question.';
  const item = byId.get(condition.question);
  if (!item || !isQuestion(item)) return 'It asks about a question that was deleted.';
  const { op } = condition;
  const name = `“${itemName(item)}”`;
  if (!opsFor(item).includes(op)) return `${name} changed type, so its condition no longer fits.`;
  if (!needsValue(op)) return undefined;
  const kind = kindOf(item);
  if (kind === 'options') {
    if (!condition.options?.length) return `Choose an answer to ${name}.`;
    const known = new Set([...(item.optionIds || []), ...(item.other ? [OTHER] : [])]);
    return condition.options.every((option) => known.has(option)) ? undefined : `It asks about an option of ${name} that was deleted.`;
  }
  return valueProblem(condition, kind, name);
}
function valueProblem(condition: Condition, kind: Kind, name: string): string | undefined {
  if (kind === 'text') {
    if (!condition.text?.length) return `Add a word or phrase to look for in ${name}.`;
    const empty = condition.text.find((phrase) => !plainText(phrase));
    return empty === undefined ? undefined : `“${empty}” is only punctuation, which is ignored, so it can't be found.`;
  }
  const value = sortable(kind, condition.value, '2000-01-01');
  const what = kind === 'number' ? 'number' : kind;
  if (value === undefined) return `Choose a ${what} to compare ${name} with.`;
  if (condition.op !== 'between') return undefined;
  const to = sortable(kind, condition.to, '2000-01-01');
  if (to === undefined) return `Choose a second ${what} to compare ${name} with.`;
  // A fixed day and one counted from today can't be put in order here.
  const mixed = kind === 'date' && TODAY.test(condition.value!) !== TODAY.test(condition.to!);
  return !mixed && to < value ? `The second ${what} is before the first, so nothing is between them.` : undefined;
}

export function planOf(form: { items: FormItem[]; settings?: FormSettings }): Plan {
  const pages = logicPages(form.items);
  const endings = form.settings ? endingsOf(form.settings) : [{ id: DEFAULT_ENDING }];
  const plan: Plan = {
    items: form.items, pages, endings, rules: [], problems: [], branches: false, after: new Map(), goRules: new Map(), itemRules: new Map(), scores: [], links: form.settings?.linkValues || [],
    hideScores: Boolean(form.settings?.hideScores && form.settings.scores?.length),
  };
  const logic = form.settings?.logic;
  const pageAt = new Map(pages.map((page, index) => [page.id, index]));
  const byId = new Map(form.items.map((item) => [item.id, item]));
  const order = new Map(form.items.map((item, index) => [item.id, index]));
  const pageOf = new Map(pages.flatMap((page, index) => page.items.map((item) => [item.id, index] as const)));
  const scoreProblems: Problem[] = [];
  for (const score of form.settings?.scores || []) {
    const problems = score.parts.flatMap((part) => partProblem(part, byId) ?? []);
    if (!score.parts.length) problems.push('Nothing counts toward it yet.');
    scoreProblems.push(...problems.map((message) => ({ message, score: score.id })));
    plan.scores.push({ ...score, parts: score.parts.filter((part) => !partProblem(part, byId)) });
  }
  for (const item of form.items) {
    if (item.type === 'score' && !plan.scores.some(({ id }) => id === item.score)) scoreProblems.push({ message: 'The score it shows was deleted, or never chosen, so nobody will see it.', item: item.id });
  }
  const hasEnding = (id: string) => endings.some((ending) => ending.id === id);

  const targetProblem = (target: Target, from: number): string | undefined => {
    if (target.ending !== undefined) return hasEnding(target.ending) ? undefined : 'It leads to an ending that was deleted.';
    if (target.page === undefined) return 'Choose where to go.';
    const to = pageAt.get(target.page);
    if (to === undefined) return 'It leads to a page that was deleted.';
    return to > from ? undefined : `It leads back to page ${to + 1}. Rules can only go forward.`;
  };

  // The page a rule waits for: the first, when it only asks about the link.
  const lastAsked = (asked: string[]) => Math.max(0, ...asked.map((id) => pageOf.get(id)!));

  const ruleProblem = (rule: Rule): string | undefined => {
    if (!rule.when.length) return 'Add a condition.';
    for (const condition of rule.when) {
      const problem = conditionProblem(condition, byId, plan.scores, plan.links);
      if (problem) return problem;
    }
    const asked = questionsAsked(rule, plan.scores);
    const lastPage = lastAsked(asked);
    if (rule.then === 'go') return targetProblem(rule, lastPage);
    if (rule.then === 'ending') return rule.ending === undefined ? 'Choose an ending.' : hasEnding(rule.ending) ? undefined : 'It shows an ending that was deleted.';
    if (!rule.items?.length) return rule.then === 'require' ? 'Choose a question to require.' : `Choose what to ${rule.then}.`;
    for (const id of rule.items) {
      const item = byId.get(id);
      if (!item || !pageOf.has(id) || (rule.then === 'require' && !isQuestion(item))) return 'It changes a question that was deleted.';
      if (asked.includes(id)) return `It changes “${itemName(item)}”, which it also asks about${rule.when.some(({ question }) => question === id) ? '' : ', through a score'}.`;
      // Whether it's required only matters on leaving the page, so the answer
      // can be anywhere on it. Showing it can't wait for a question below it.
      const early = rule.then === 'require' ? lastPage > pageOf.get(id)! : asked.some((question) => order.get(question)! > order.get(id)!);
      if (early) return `It asks about a question that comes after “${itemName(item)}”.`;
    }
    return undefined;
  };

  for (const rule of logic?.rules || []) {
    const message = ruleProblem(rule);
    if (message) { plan.problems.push({ message, rule: rule.id }); continue; }
    plan.rules.push(rule);
    if (plan.hideScores && rule.then !== 'ending' && !(rule.then === 'go' && rule.ending !== undefined) && rule.when.some(({ score }) => score)) {
      plan.problems.push({ message: 'It goes by a score, so what people see next can give their score away.', rule: rule.id });
    }
    if (rule.then === 'go') {
      const page = lastAsked(questionsAsked(rule, plan.scores));
      plan.goRules.set(page, [...(plan.goRules.get(page) || []), rule]);
    } else if (rule.then !== 'ending') {
      for (const id of rule.items!) plan.itemRules.set(id, [...(plan.itemRules.get(id) || []), rule]);
    }
  }
  for (const { from, ...target } of logic?.after || []) {
    const at = pageAt.get(from);
    // Deleting a page takes where it led with it.
    if (at === undefined) continue;
    const message = targetProblem(target, at);
    if (message) plan.problems.push({ message, page: from }); else plan.after.set(from, target);
  }
  plan.problems.push(...scoreProblems);
  plan.branches = plan.rules.length > 0 || plan.after.size > 0;

  // Pages and endings nothing leads to.
  const reached = new Set([0]);
  const ended = new Set([DEFAULT_ENDING, ...plan.rules.flatMap((rule) => (rule.then === 'ending' ? rule.ending! : []))]);
  // Whether a rule can fit someone who only gets to the pages reached.
  const canFit = (rule: Rule) => {
    const known = ({ question }: Condition) => question === undefined || reached.has(pageOf.get(question)!);
    return rule.match === 'any' ? rule.when.some(known) : rule.when.every(known);
  };
  // Rules lead on from the page they wait for, or a later one if it's jumped over.
  const due: Rule[] = [];
  for (let index = 0; index < pages.length; index += 1) {
    due.push(...(plan.goRules.get(index) || []));
    if (!reached.has(index)) continue;
    const onward = due.filter((rule) => canFit(rule) && (rule.page === undefined || pageAt.get(rule.page)! > index));
    for (const target of [...onward, plan.after.get(pages[index].id) ?? { page: pages[index + 1]?.id }]) {
      if (target.ending !== undefined) ended.add(target.ending);
      else if (target.page !== undefined) reached.add(pageAt.get(target.page)!);
    }
  }
  for (const rule of due) if (rule.ending !== undefined && canFit(rule)) ended.add(rule.ending);
  pages.forEach((page, index) => { if (!reached.has(index)) plan.problems.push({ message: 'Nothing leads to this page, so nobody will see it.', page: page.id }); });
  for (const ending of endings) if (!ended.has(ending.id)) plan.problems.push({ message: 'Nothing leads to this ending, so nobody will see it.', ending: ending.id });
  return plan;
}

// --- Following the answers ---
export type Step = {
  // The page being left, as an index in the plan's pages.
  from: number;
  // Where it leads: another page, or an ending.
  to?: number;
  ending?: string;
  // What says so, when it isn't just the next page: a rule, or the choice made
  // after a page (its index).
  rule?: Rule;
  after?: number;
};
export type Walk = {
  path: number[];
  steps: Map<number, Step>;
  visible: Set<string>;
  // Every question on the path that's shown, in order.
  seen: string[];
  required: Set<string>;
  ending: Ending;
  scores: ScoreResult[];
};
// `max` is the most there was to get, when nothing multiplies it.
export type ScoreResult = { id: string; value: number; max?: number };
export type Answers = (item: FormItem) => Answer | undefined;

// The options someone chose, by id.
function pickedIn(item: FormItem, answer: Answer): Set<string> {
  // Two options can say the same, and someone who chose one chose both.
  const chosen = new Set(optionsChosen(item, answer).flatMap((at) => item.options?.[at] ?? []));
  const picked = new Set((item.options || []).flatMap((option, index) => (chosen.has(option) ? item.optionIds?.[index] ?? [] : [])));
  if (answer.other?.trim() && (item.type === 'checkboxes' || !answer.value)) picked.add(OTHER);
  return picked;
}

// What a score comes to, from the questions someone was shown. Nothing, if
// that was none of them.
function scored(score: Score, shown: Map<string, FormItem>, answers: Answers): ScoreResult | undefined {
  if (!score.parts.some(({ question }) => shown.has(question))) return undefined;
  let value = 0;
  let max: number | undefined = 0;
  for (const { question, points = {}, each, times } of score.parts) {
    const item = shown.get(question);
    if (!item) continue;
    const answer = answers(item);
    let worth = 0;
    if (hasOptions(item.type)) {
      const amounts = [...(item.optionIds || []), ...(item.other ? [OTHER] : [])].map((id) => numberFrom(points[id]) ?? 0);
      const best = item.type === 'checkboxes' ? amounts.reduce((sum, amount) => sum + Math.max(0, amount), 0) : Math.max(0, ...amounts);
      max = max === undefined || times ? undefined : max + best;
      if (answer) for (const id of pickedIn(item, answer)) worth += numberFrom(points[id]) ?? 0;
    } else {
      max = undefined;
      worth = (numberFrom(answer?.value) ?? 0) * (numberFrom(each) ?? 1);
    }
    // Shown and left blank is none of them. Never asked is one.
    const multiplier = times ? shown.get(times) : undefined;
    if (multiplier) worth *= numberFrom(answers(multiplier)?.value) ?? 0;
    value += worth;
  }
  // Decimals like 0.1 don't add up exactly.
  const round = (amount: number) => Math.round(amount * 1e4) / 1e4 || 0;
  return { id: score.id, value: round(value), ...(max === undefined ? {} : { max: round(max) }) };
}

const compare = (op: Op, at: number, than: number, to?: number) =>
  (op === 'eq' ? at === than : op === 'gt' ? at > than : op === 'lt' ? at < than : op === 'gte' ? at >= than : op === 'lte' ? at <= than : op === 'between' && to !== undefined && at >= than && at <= to);

function conditionHolds(condition: Condition, item: FormItem, answer: Answer | undefined, today: string): boolean {
  const { op } = condition;
  const answered = isAnswered(item, answer);
  if (op === 'answered') return answered;
  if (op === 'blank') return !answered;
  if (!answered) return op === 'none' || op === 'lacks';
  const a = answer!;
  const kind = kindOf(item);
  if (kind === 'options') {
    const picked = pickedIn(item, a);
    const wanted = condition.options!;
    return op === 'any' ? wanted.some((id) => picked.has(id)) : op === 'all' ? wanted.every((id) => picked.has(id)) : !wanted.some((id) => picked.has(id));
  }
  const value = a.value ?? '';
  return kind === 'text' ? textHolds(condition, value) : valueHolds(condition, kind, sortable(kind, value, today), today);
}
function textHolds({ op, text }: Condition, value: string): boolean {
  if (op === 'is') return text!.some((phrase) => plainText(phrase) === plainText(value));
  const found = text!.some((phrase) => hasPhrase(value, phrase));
  return op === 'has' ? found : !found;
}
function valueHolds(condition: Condition, kind: Kind, at: number | undefined, today: string): boolean {
  const than = sortable(kind, condition.value, today);
  return at !== undefined && than !== undefined && compare(condition.op, at, than, sortable(kind, condition.to, today));
}

export function walk(plan: Plan, answers: Answers, today = localDate(), links: ReadonlyMap<string, string> = new Map()): Walk {
  const { pages } = plan;
  const shown = new Map<string, FormItem>();
  const result: Walk = { path: [], steps: new Map(), visible: new Set(), seen: [], required: new Set(), ending: plan.endings[0], scores: [] };
  const scoreNow = () => plan.scores.flatMap((score) => scored(score, shown, answers) ?? []);
  const applies = (rule: Rule) => {
    const holds = (condition: Condition) => {
      if (condition.score) {
        const scores = scoreNow();
        const value = scores.find(({ id }) => id === condition.score)?.value;
        if (value === undefined) return false;
        // With nothing scored at all, none is the highest.
        return condition.op === 'top' ? scores.some((score) => score.value !== 0) && scores.every((score) => value >= score.value) : valueHolds(condition, 'number', value, today);
      }
      if (condition.link) {
        const value = links.get(condition.link)?.trim();
        if (condition.op === 'answered' || condition.op === 'blank') return Boolean(value) === (condition.op === 'answered');
        return value ? textHolds(condition, value) : condition.op === 'lacks';
      }
      const item = shown.get(condition.question!);
      return Boolean(item) && conditionHolds(condition, item!, answers(item!), today);
    };
    return rule.match === 'any' ? rule.when.some(holds) : rule.when.every(holds);
  };

  const leadsOn = (rule: Rule, from: number) => rule.page === undefined || pages.findIndex(({ id }) => id === rule.page) > from;
  const asked = new Set<Rule>();
  let left = 0;
  let finish: string | undefined;
  for (let index = 0; index < pages.length;) {
    const page = pages[index];
    for (const item of page.items) {
      const rules = plan.itemRules.get(item.id) || [];
      const shows = rules.filter((rule) => rule.then === 'show');
      if ((shows.length && !shows.some(applies)) || rules.some((rule) => rule.then === 'hide' && applies(rule))) continue;
      result.visible.add(item.id);
      if (isQuestion(item)) { shown.set(item.id, item); result.seen.push(item.id); }
    }
    for (const item of page.items) {
      if (!shown.has(item.id)) continue;
      if (item.required || plan.itemRules.get(item.id)?.some((rule) => rule.then === 'require' && applies(rule))) result.required.add(item.id);
    }
    // A score they don't have shows nothing.
    const shows = (item: FormItem) => result.visible.has(item.id) && (item.type !== 'score' || !plan.hideScores && scoreNow().some(({ id }) => id === item.score));
    if (!page.items.length || page.items.some(shows)) result.path.push(index);
    // Rules that waited for a page jumped over on the way here go by what's
    // known now, if they still lead on.
    const due = new Set(pages.slice(left, index + 1).flatMap((_, passed) => plan.goRules.get(left + passed) || []));
    left = index + 1;
    const rule = plan.rules.find((candidate) => due.has(candidate) && leadsOn(candidate, index) && applies(candidate));
    for (const candidate of due) if (leadsOn(candidate, index)) asked.add(candidate);
    const after = rule ? undefined : plan.after.get(page.id);
    const target: Target = rule ?? after ?? {};
    const to = target.ending !== undefined ? undefined : target.page !== undefined ? pages.findIndex((p) => p.id === target.page) : index + 1;
    const step: Step = { from: index, ...(rule ? { rule } : {}), ...(after ? { after: index } : {}) };
    if (to === undefined || to >= pages.length) {
      finish = target.ending;
      result.steps.set(index, { ...step, ending: DEFAULT_ENDING });
      break;
    }
    result.steps.set(index, { ...step, to });
    index = to;
  }
  // Leading somewhere other than the default ending settles it. Otherwise the
  // first rule that picks an ending does, or that would have led to one from a
  // page they never got to.
  const picks = finish === undefined || finish === DEFAULT_ENDING ? plan.rules.find((rule) => (rule.then === 'ending' || (rule.then === 'go' && rule.ending !== undefined && !asked.has(rule))) && applies(rule)) : undefined;
  const ending = picks?.ending ?? finish ?? DEFAULT_ENDING;
  result.ending = plan.endings.find((entry) => entry.id === ending) ?? plan.endings[0];
  const last = [...result.steps.values()].at(-1);
  if (last) { last.ending = result.ending.id; if (picks) { last.rule = picks; delete last.after; } }
  result.scores = scoreNow();
  // Every page hidden: there's still a form to send.
  if (!result.path.length) result.path.push(0);
  return result;
}

// Where Next leads from a page: past any that are skipped, to the next one
// people see or to the ending.
export function nextFrom(result: Walk, page: number): Step {
  let step = result.steps.get(page);
  // The first reason on the way is the one worth naming, unless the last one
  // picked the ending.
  const why = (of?: Step) => (of?.rule ? { rule: of.rule } : of?.after !== undefined ? { after: of.after } : undefined);
  let reason = why(step);
  while (step?.to !== undefined && !result.path.includes(step.to)) {
    step = result.steps.get(step.to);
    reason = step?.to === undefined ? why(step) ?? reason : reason ?? why(step);
  }
  return { from: page, ...(step?.to !== undefined ? { to: step.to } : { ending: result.ending.id }), ...reason };
}

// `today` is kept if a rule goes by it, so it can be followed again elsewhere.
const asksToday = ({ rules }: Plan) => rules.some(({ when }) => when.some(({ value, to }) => TODAY.test(value ?? '') || TODAY.test(to ?? '')));
export const outcomeOf = (plan: Plan, result: Walk, today?: string): Outcome => ({
  ending: result.ending.id, path: result.path.map((index) => plan.pages[index].id), seen: [...result.seen],
  ...(result.scores.length ? { scores: result.scores.map(({ id, value, max }) => ({ id, value: String(value), ...(max === undefined ? {} : { max: String(max) }) })) } : {}),
  ...(today && asksToday(plan) ? { today } : {}),
});

// A score as people read it: "$12.50", or "8 out of 10".
export function scoreText({ before = '', after = '', outOf }: Pick<Score, 'before' | 'after' | 'outOf'>, value: number, max?: number): string {
  const money = /\p{Sc}/u.test(before + after);
  // "12 points", however it was typed, and "12%".
  const [ahead, behind] = [/\p{L}$/u.test(before) ? `${before} ` : before, /^\p{L}/u.test(after) ? ` ${after}` : after];
  const number = (amount: number) => Math.abs(amount).toLocaleString(undefined, { minimumFractionDigits: money && !Number.isInteger(amount) ? 2 : 0, maximumFractionDigits: 2 });
  return `${value < 0 ? '−' : ''}${ahead}${number(value)}${outOf && max !== undefined ? ` out of ${number(max)}` : ''}${behind}`;
}

// --- Rules in words ---
const listText = (parts: string[], word: string) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${word} ${parts.at(-1)}` : parts.join(''));
export function valueText(kind: Kind, value: string | undefined): string {
  if (value === undefined || value === '') return '…';
  if (kind !== 'date') return value;
  const relative = value.match(TODAY);
  if (relative) {
    const days = Number(relative[2] || 0);
    return !days ? 'today' : `${days} day${days === 1 ? '' : 's'} ${relative[1] === '-' ? 'ago' : 'from today'}`;
  }
  const day = dayFrom(value);
  return day === undefined ? value : new Date(day * DAY).toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

export function conditionText(condition: Condition, { items, scores }: Pick<Plan, 'items' | 'scores'>): string {
  if (condition.score) {
    const score = scores.find(({ id }) => id === condition.score);
    return score ? `score “${scoreName(score)}” ${opText(condition.op)}${needsValue(condition.op) ? valuesText(condition, 'number') : ''}` : 'a deleted score…';
  }
  if (condition.link) return `“${condition.link}” in the link ${linkOpText(condition.op)}${needsValue(condition.op) ? valuesText(condition, 'text') : ''}`;
  const item = items.find((entry) => entry.id === condition.question);
  if (!item) return condition.question ? 'a deleted question…' : 'a question…';
  const { op } = condition;
  const kind = kindOf(item);
  const start = `“${itemName(item)}” ${opText(op, item)}`;
  if (!needsValue(op)) return start;
  if (kind === 'options') {
    const names = (condition.options || []).map((id) => (id === OTHER ? 'Other' : (item.options || [])[item.optionIds?.indexOf(id) ?? -1] ?? 'a deleted option'));
    return `${start} ${names.length ? listText(names.map((name) => cut(name, 40)), op === 'all' ? 'and' : 'or') : '…'}`;
  }
  return start + valuesText(condition, kind);
}
function valuesText({ op, text, value, to }: Condition, kind: Kind): string {
  if (kind === 'text') return ` ${text?.length ? listText(text.map((phrase) => `“${cut(phrase, 40)}”`), 'or') : '…'}`;
  return ` ${valueText(kind, value)}${op === 'between' ? ` and ${valueText(kind, to)}` : ''}`;
}

export const targetText = (plan: Plan, target: Target): string => {
  if (target.ending === DEFAULT_ENDING) return 'finish the form';
  if (target.ending !== undefined) return `finish with “${endingName(plan.endings, target.ending)}”`;
  const page = plan.pages.find((entry) => entry.id === target.page);
  return page ? `go to ${pageName(page)}` : target.page ? 'go to a deleted page' : 'go to…';
};

export function actionText(rule: Rule, plan: Plan): string {
  if (rule.then === 'go') return targetText(plan, rule);
  if (rule.then === 'ending') return rule.ending ? `end with “${endingName(plan.endings, rule.ending)}”` : 'end with…';
  const names = (rule.items || []).map((id) => { const item = plan.items.find((entry) => entry.id === id); return item ? `“${itemName(item)}”` : 'a deleted question'; });
  return `${rule.then} ${names.length ? listText(names, 'and') : '…'}`;
}

export const whenText = (rule: Rule, plan: Pick<Plan, 'items' | 'scores'>) => listText(rule.when.map((condition) => conditionText(condition, plan)), rule.match === 'any' ? 'or' : 'and') || '…';
export const ruleText = (rule: Rule, plan: Plan) => `If ${whenText(rule, plan)}, ${actionText(rule, plan)}`;
