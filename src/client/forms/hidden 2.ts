// Forms that hide their scores, so nobody can learn what was wrong and answer
// again: what respondents are shown until the form closes, and how the owner's
// responses compare with the log of what was sent (see src/worker/formLog.ts).
// Pure functions only, apart from hashing.

import { cidForLex } from '@atproto/lex-cbor';
import { DEFAULT_ENDING, type Ending, endingsOf } from './logic.ts';
import { allFrom, isOpen, offeredOptions, hasOptions, responseFrom, type Check, type FormItem, type FormResponse, type FormSettings } from './model.ts';
import { localDate, outcomeOf, planOf, walk } from './walk.ts';

export const hidesScores = (settings: FormSettings | undefined) => Boolean(settings?.hideScores && settings.scores?.length);

// Whether respondents may see scores now. `now` should be the server's time:
// a respondent's own clock can be set to anything.
export const isReleased = (settings: FormSettings, now: number) => !isOpen(settings, now);

const byScore = (settings: FormSettings) => (settings.logic?.rules ?? []).filter((rule) =>
  (rule.then === 'ending' || (rule.then === 'go' && rule.ending !== undefined)) && rule.when.some((condition) => condition.score));

// An ending that turns people away, still doing so: one that a score picks has
// to send like any other, or it could be tried until it came out right.
export const keptUnsaved = (settings: FormSettings | undefined, ending: Ending) =>
  Boolean(ending.unsaved) && !(hidesScores(settings) && byScore(settings!).some((rule) => rule.ending === ending.id));

// The ending a respondent is shown. With scores hidden it lists none, and if a
// score can pick an ending then everyone gets the usual one.
export function endingFor(settings: FormSettings, ending: Ending, released = false): Ending {
  if (released || !hidesScores(settings)) return ending;
  const usual = byScore(settings).length && !keptUnsaved(settings, ending);
  const shown = usual ? endingsOf(settings).find(({ id }) => id === DEFAULT_ENDING) ?? endingsOf(settings)[0] : ending;
  const { scores: _scores, ...rest } = shown;
  return rest;
}

// When the form closed, if it has.
export function closedTime({ accepting, closedAt, closesAt }: FormSettings, now = Date.now()): number | undefined {
  const times = [!accepting && closedAt ? Date.parse(closedAt) : NaN, closesAt ? Date.parse(closesAt) : NaN].filter((time) => time <= now);
  return times.length ? Math.min(...times) : undefined;
}

export type Logged = { respondent: string; response: string; cid: string; record: unknown; at: number };

// The score again, from the answers: the one in a response was worked out in
// the respondent's browser. Not if an option they chose has since been renamed
// or removed, which would count it as nothing.
export function rescore(items: FormItem[], settings: FormSettings, response: FormResponse): FormResponse {
  const counted = new Set((settings.scores ?? []).flatMap((score) => score.parts.map(({ question }) => question)));
  const fits = items.every((item) => {
    const answer = counted.has(item.id) && hasOptions(item.type) ? response.answers.get(item.id) : undefined;
    if (!answer) return true;
    const offered = new Set(offeredOptions(item));
    return [...(answer.values ?? []), ...(answer.value ? [answer.value] : [])].every((value) => offered.has(value));
  });
  if (!fits) return { ...response, scoreUnchecked: true };
  const plan = planOf({ items, settings });
  const links = new Map((response.linkValues ?? []).map(({ name, value }) => [name, value]));
  const sent = new Date(Date.parse(response.updatedAt) || Date.now());
  return { ...response, outcome: outcomeOf(plan, walk(plan, (item) => response.answers.get(item.id), localDate(sent), links)) };
}

const cidOf = async (record: unknown) => (record ? String(await cidForLex(record as Parameters<typeof cidForLex>[0])) : '');

// The owner's responses, as they were when the form closed. A response that was
// changed or deleted is shown as the log has it, and says so. Nothing is called
// deleted for an account that couldn't be read.
export async function reconcile(
  items: FormItem[], settings: FormSettings, responses: FormResponse[], log: Logged[], failed: string[] = [], now = Date.now(),
): Promise<FormResponse[]> {
  const closed = closedTime(settings, now);
  const sent = new Map<string, Logged[]>();
  for (const entry of log) {
    const key = `${entry.respondent}/${entry.response}`;
    sent.set(key, [...(sent.get(key) ?? []), entry]);
  }
  const fromLog = (entry: Logged) => responseFrom(entry.respondent, entry.response, entry.record as Record<string, unknown>);
  const checked: Array<{ response: FormResponse; check: Check; sends: number }> = [];
  const found = new Set<string>();
  for (const response of responses) {
    const key = `${response.did}/${response.rkey}`;
    found.add(key);
    const entries = sent.get(key) ?? [];
    const before = entries.filter((entry) => closed === undefined || entry.at <= closed);
    const official = before.at(-1);
    if (!official) { checked.push({ response, check: entries.length ? 'late' : 'unlogged', sends: 0 }); continue; }
    const same = await cidOf(response.record) === official.cid;
    checked.push({ response: same ? response : fromLog(official), check: same ? 'verified' : 'changed', sends: before.length });
  }
  for (const [key, entries] of sent) {
    const before = entries.filter((entry) => closed === undefined || entry.at <= closed);
    const official = before.at(-1);
    if (found.has(key) || !official || failed.includes(official.respondent) || failed.includes(allFrom(official.respondent))) continue;
    checked.push({ response: fromLog(official), check: 'deleted', sends: before.length });
  }
  return checked
    .map(({ response, check, sends }) => ({ ...rescore(items, settings, response), check, sends }))
    .sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
}

export const CHECK_LABELS: Record<Check, string> = {
  verified: 'Matches what was sent',
  changed: 'Doesn’t match the last copy received before closing (showing that copy)',
  deleted: 'Deleted by the respondent (showing what was sent)',
  late: 'First sent after the form closed',
  unlogged: 'Not checked: nothing was logged',
};
// Neither wording says who changed what: an edit whose copy failed to arrive
// looks the same as one made outside the app. An open form hasn't closed yet.
export const checkLabel = (check: Check, open: boolean) =>
  (open && check === 'changed' ? 'Doesn’t match the last copy received (showing that copy)' : CHECK_LABELS[check]);
