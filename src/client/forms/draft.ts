// Answers someone has typed and not sent, kept in their own browser so that a
// reload, a closed tab or signing in again doesn't lose them. Nothing here is
// sent anywhere. Chosen files can't be kept this way, so only their questions
// are noted, to say they need adding again. Someone who isn't signed in may be
// at a shared computer, so theirs goes when the tab is closed.

import { answersFrom, type Answer } from './model.ts';

const PREFIX = 'docs:form-draft:';
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000;

export type Draft = { savedAt: number; answers: Map<string, Answer>; lostFiles: boolean };

// One per account, form and response: `response` is 'new' for one not sent yet.
export const draftKey = (account: string, owner: string, rkey: string, response = 'new') => `${PREFIX}${account}:${owner}/${rkey}/${response}`;

// The account of someone who isn't signed in.
export const GUEST = 'guest';
const storeOf = (key: string) => (key.startsWith(`${PREFIX}${GUEST}:`) ? sessionStorage : localStorage);

export function saveDraft(key: string, answers: Map<string, Answer>, now = Date.now()) {
  const kept: Answer[] = [];
  let lostFiles = false;
  for (const { files, ...answer } of answers.values()) {
    // Files already sent are on the response; only newly chosen ones are lost.
    if (files?.some((file) => file.file instanceof Blob)) lostFiles = true;
    if (answer.value?.trim() || answer.values?.length || answer.other?.trim()) kept.push(answer);
  }
  try {
    if (!kept.length && !lostFiles) storeOf(key).removeItem(key);
    else storeOf(key).setItem(key, JSON.stringify({ savedAt: now, answers: kept, lostFiles }));
  } catch { /* full or blocked: the page still warns before leaving */ }
}

export function readDraft(key: string, now = Date.now()): Draft | undefined {
  try {
    const raw = JSON.parse(storeOf(key).getItem(key) || 'null') as { savedAt?: unknown; answers?: unknown; lostFiles?: unknown } | null;
    if (!raw || typeof raw.savedAt !== 'number' || now - raw.savedAt > KEPT_FOR) {
      storeOf(key).removeItem(key);
      return undefined;
    }
    return { savedAt: raw.savedAt, answers: answersFrom(raw.answers), lostFiles: raw.lostFiles === true };
  } catch { return undefined; }
}

export function clearDraft(key: string) {
  try { storeOf(key).removeItem(key); } catch { /* best effort */ }
}

// What someone typed before signing in, once they have.
export function keepGuestDraft(account: string, owner: string, rkey: string) {
  const from = draftKey(GUEST, owner, rkey);
  const draft = readDraft(from);
  if (!draft) return;
  saveDraft(draftKey(account, owner, rkey), draft.answers);
  clearDraft(from);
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
