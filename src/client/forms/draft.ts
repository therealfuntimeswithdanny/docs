// Answers someone has typed and not sent, kept in their own browser so that a
// reload, a closed tab or signing in again doesn't lose them. Nothing here is
// sent anywhere. Chosen files can't be kept this way, so only their questions
// are noted, to say they need adding again.

import { answersFrom, type Answer } from './model.ts';

const PREFIX = 'docs:form-draft:';
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000;

export type Draft = { savedAt: number; answers: Map<string, Answer>; lostFiles: boolean };

// One per account, form and response: `response` is 'new' for one not sent yet.
export const draftKey = (account: string, owner: string, rkey: string, response = 'new') => `${PREFIX}${account}:${owner}/${rkey}/${response}`;

export function saveDraft(key: string, answers: Map<string, Answer>, now = Date.now()) {
  const kept: Answer[] = [];
  let lostFiles = false;
  for (const { files, ...answer } of answers.values()) {
    // Files already sent are on the response; only newly chosen ones are lost.
    if (files?.some((file) => file.file instanceof Blob)) lostFiles = true;
    if (answer.value?.trim() || answer.values?.length || answer.other?.trim()) kept.push(answer);
  }
  try {
    if (!kept.length && !lostFiles) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ savedAt: now, answers: kept, lostFiles }));
  } catch { /* full or blocked: the page still warns before leaving */ }
}

export function readDraft(key: string, now = Date.now()): Draft | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null') as { savedAt?: unknown; answers?: unknown; lostFiles?: unknown } | null;
    if (!raw || typeof raw.savedAt !== 'number' || now - raw.savedAt > KEPT_FOR) {
      localStorage.removeItem(key);
      return undefined;
    }
    return { savedAt: raw.savedAt, answers: answersFrom(raw.answers), lostFiles: raw.lostFiles === true };
  } catch { return undefined; }
}

export function clearDraft(key: string) {
  try { localStorage.removeItem(key); } catch { /* best effort */ }
}

// Old drafts of any form, so none outlives its time just because that form was
// never opened again.
export function sweepDrafts(now = Date.now()) {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) readDraft(key, now);
  } catch { /* best effort */ }
}

// Everything one account typed in this browser, when it signs out of AT Drive.
export function clearDrafts(account: string) {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`${PREFIX}${account}:`)) localStorage.removeItem(key);
  } catch { /* best effort */ }
}
