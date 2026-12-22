import { endingsOf, type Outcome } from './logic.ts';
import { answerText, type FormItem, type FormResponse, type FormSettings, type OptionCount } from './model.ts';
import { endingName, type LogicPage, logicPages } from './walk.ts';

// Where people went in a form with logic, for its owner: the Responses tab and
// the linked spreadsheet. A response sent before the form had logic says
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
