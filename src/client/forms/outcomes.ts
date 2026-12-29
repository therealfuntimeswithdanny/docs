import { endingsOf, numberFrom, type Outcome, type Score } from './logic.ts';
import { answerText, type FormItem, type FormResponse, type FormSettings, type OptionCount } from './model.ts';
import { endingName, type LogicPage, logicPages, scoreName } from './walk.ts';

// Where people went in a form with logic, what they scored and what their link
// carried, for its owner: the Responses tab and the linked spreadsheet. A response sent before the form had logic says
// nothing about it, and counts as having seen every question.

export const NOT_SHOWN = 'Not shown';

export const sawQuestion = (response: FormResponse, id: string) => !response.outcome || response.outcome.seen.includes(id);

// An answer in words, or why there isn't one.
export const answerOrNotShown = (item: FormItem, response: FormResponse) =>
  answerText(item, response.answers.get(item.id)) || (sawQuestion(response, item.id) ? '' : NOT_SHOWN);

// "Page 1 → Page 3". Pages have the numbers they have now.
export const pathText = (outcome: Outcome, pages: LogicPage[]) => outcome.path.map((id) => {
  const page = pages.find((candidate) => candidate.id === id);
  return page ? `Page ${page.number}` : 'a deleted page';
}).join(' → ');

export type Outcomes = { ending: (response: FormResponse) => string; path: (response: FormResponse) => string };
export function outcomesIn(items: FormItem[], settings: FormSettings): Outcomes {
  const pages = logicPages(items);
  const endings = endingsOf(settings);
  return {
    ending: ({ outcome }) => (outcome ? endingName(endings, outcome.ending) : ''),
    path: ({ outcome }) => (outcome ? pathText(outcome, pages) : ''),
  };
}

// Said beside a score that leaves out an answer (hidden.ts).
export const UNLISTED = 'An answer isn’t one of the choices, so it counts as nothing';

// How many people reached each ending, for a form with a choice of them.
export function endingCounts(settings: FormSettings, responses: FormResponse[]): { answered: number; counts: OptionCount[] } | undefined {
  const endings = endingsOf(settings);
  const reached = responses.flatMap(({ outcome }) => (outcome ? [outcome.ending] : []));
  // An ending that turns people away has no responses to count.
  const ids = [...endings.filter((ending) => !ending.unsaved || reached.includes(ending.id)).map((ending) => ending.id)];
  const known = new Set(ids);
  const gone = reached.filter((id) => !known.has(id)).length;
  if (!reached.length || ids.length + (gone ? 1 : 0) < 2) return undefined;
  const counts: OptionCount[] = ids.map((id) => ({ label: endingName(endings, id), count: reached.filter((other) => other === id).length }));
  if (gone) counts.push({ label: 'Deleted ending', count: gone, other: true });
  return { answered: reached.length, counts };
}

// --- Scores ---
export const scoreIn = (response: FormResponse, score: Score): { value: number; max?: number } | undefined => {
  const got = response.outcome?.scores?.find(({ id }) => id === score.id);
  const value = numberFrom(got?.value);
  return value === undefined ? undefined : { value, max: numberFrom(got?.max) };
};
export type ScoreSummary = { score: Score; count: number; average: number; lowest: number; highest: number };
export const scoreSummaries = (settings: FormSettings, responses: FormResponse[]): ScoreSummary[] => (settings.scores || []).flatMap((score) => {
  const values = responses.flatMap((response) => scoreIn(response, score)?.value ?? []);
  return values.length ? [{
    score, count: values.length, average: values.reduce((sum, value) => sum + value, 0) / values.length, lowest: Math.min(...values), highest: Math.max(...values),
  }] : [];
});

// --- Values from the link ---
export const linkValueIn = (response: FormResponse, name: string) => response.linkValues?.find((value) => value.name === name)?.value;
// The commonest first. People can type anything into a link, so only so many.
export function linkCounts(name: string, responses: FormResponse[], max = 12): { answered: number; counts: OptionCount[] } | undefined {
  const tally = new Map<string, number>();
  for (const response of responses) { const value = linkValueIn(response, name); if (value) tally.set(value, (tally.get(value) ?? 0) + 1); }
  if (!tally.size) return undefined;
  const sorted = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([label, count]): OptionCount => ({ label, count }));
  const answered = sorted.reduce((sum, { count }) => sum + count, 0);
  const rest = sorted.slice(max).reduce((sum, { count }) => sum + count, 0);
  const none = responses.length - answered;
  return {
    answered,
    counts: [...sorted.slice(0, max), ...(rest ? [{ label: 'Everything else', count: rest, other: true }] : []), ...(none ? [{ label: 'None', count: none, other: true }] : [])],
  };
}

// Whether where people went is worth showing. A form with scores and no rules
// keeps an outcome too, and everyone takes the same path through it. Responses
// from before its rules were deleted still have theirs.
export const hasRoutes = (settings: FormSettings, responses: FormResponse[]) =>
  responses.some(({ outcome }) => outcome && (settings.logic || !outcome.scores));

// --- The linked spreadsheet's columns for all of this ---
export type ExtraColumn = { id: string; title: string; text: (response: FormResponse) => string };
export function extraColumns(items: FormItem[], settings: FormSettings, responses: FormResponse[]): ExtraColumn[] {
  const outcomes = outcomesIn(items, settings);
  return [
    ...(hasRoutes(settings, responses) ? [{ id: '@ending', title: 'Ending', text: outcomes.ending }, { id: '@path', title: 'Path', text: outcomes.path }] : []),
    ...(settings.scores || []).filter((score) => responses.some((response) => scoreIn(response, score)))
      .map((score) => ({ id: `@score-${score.id}`, title: scoreName(score), text: (response: FormResponse) => String(scoreIn(response, score)?.value ?? '') })),
    ...(settings.scores && responses.some(({ unlisted }) => unlisted) ? [{ id: '@score-check', title: 'Score check', text: ({ unlisted }: FormResponse) => (unlisted ? UNLISTED : '') }] : []),
    ...(settings.linkValues || []).filter((name) => responses.some((response) => linkValueIn(response, name)))
      .map((name) => ({ id: `@link-${name}`, title: name, text: (response: FormResponse) => linkValueIn(response, name) ?? '' })),
  ];
}
