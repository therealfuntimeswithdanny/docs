// A form's responses as a CSV file, for owners to keep or open in any
// spreadsheet app. Needs no AT Sheets.

import { inertText, toCsv } from '../sheets/csv.ts';
import { isQuestion, type FormItem, type FormResponse, type FormSettings } from './model.ts';
import { answerOrNotShown, extraColumns } from './outcomes.ts';

export function responsesCsv(items: FormItem[], settings: FormSettings, responses: FormResponse[], who: (did: string) => string): string {
  const questions = items.filter(isQuestion);
  const extras = extraColumns(items, settings, responses);
  const rows = [
    ['Submitted', 'Last changed', 'Respondent', 'Account', ...questions.map((q) => q.title || 'Untitled question'), ...extras.map((column) => column.title)],
    ...responses.map((response) => [
      response.createdAt, response.updatedAt, who(response.did), response.did,
      ...questions.map((question) => answerOrNotShown(question, response)),
      ...extras.map((column) => column.text(response)),
    ]),
  ];
  // Titles and answers are other people's words: none of it may run.
  return toCsv(rows.map((row) => row.map(inertText)));
}
