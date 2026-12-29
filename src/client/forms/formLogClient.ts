// Talking to the log of responses to forms that hide their scores (see
// src/worker/formLog.ts). Each call is signed by the signed-in account.

import { lexParse, lexStringify } from '@atproto/lex-json';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { anonymousPath } from '../../shared/anonymousForm.ts';
import { LOG_MANAGE, LOG_SEND, logAudience, logPath, type LogEntry } from '../../shared/formLog.ts';
import { APP_ORIGIN } from '../config.ts';
import { hidesScores, reconcile } from './hidden.ts';
import { itemsFrom, settingsFrom, type FormResponse } from './model.ts';
import { FormPermissionError, type FormSpaces, type ResponseList } from './spaces.ts';

// A token the account's host signs, saying who is asking. Throws if this
// sign-in is from before AT Forms asked for the permission.
export async function logToken(session: OAuthSession, method: typeof LOG_SEND | typeof LOG_MANAGE): Promise<string> {
  const query = new URLSearchParams({ aud: logAudience(APP_ORIGIN), lxm: method });
  const response = await session.fetchHandler(`/xrpc/com.atproto.server.getServiceAuth?${query}`);
  const body = await response.json().catch(() => null) as { token?: string; error?: string; message?: string } | null;
  if (response.ok && body?.token) return body.token;
  if (response.status === 401 || response.status === 403 || /scope|permission/i.test(`${body?.error} ${body?.message}`)) {
    throw new FormPermissionError(method === LOG_SEND ? 'This form hides its scores, which needs a new permission. Sign out, then sign in again and approve it.'
      : 'The server keeps responses to this form, and reaching them needs a new permission. Sign out, then sign in again and approve it.');
  }
  throw new Error(body?.message || `Your account's host didn't sign the request (${response.status}).`);
}

// Nothing where the server keeps no log (preview deployments).
async function call(session: OAuthSession, method: typeof LOG_SEND | typeof LOG_MANAGE, path: string, init: RequestInit = {}): Promise<Response | undefined> {
  const token = await logToken(session, method);
  const response = await fetch(path, { ...init, cache: 'no-store', headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  if (response.status === 503) return undefined;
  if (!response.ok) throw new Error(`The server didn't accept it (${response.status}).`);
  return response;
}

// Logs a response as it was written to the respondent's account.
export async function logResponse(session: OAuthSession, owner: string, form: string, response: string, record: unknown): Promise<void> {
  const body = lexStringify({ response, record } as Parameters<typeof lexStringify>[0]);
  await call(session, LOG_SEND, logPath(owner, form), { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
}

export async function readLog(session: OAuthSession, form: string): Promise<LogEntry[] | undefined> {
  const entries: LogEntry[] = [];
  for (let after = 0; ;) {
    const response = await call(session, LOG_MANAGE, `${logPath(session.did, form)}?after=${after}`);
    if (!response) return undefined;
    const { entries: page, more } = await response.json() as { entries: Array<Omit<LogEntry, 'record'> & { record: string }>; more?: boolean };
    entries.push(...page.map((entry) => ({ ...entry, record: lexParse(entry.record) })));
    if (!page.length || !more) return entries;
    after = page.at(-1)!.id;
  }
}

export async function eraseLog(session: OAuthSession, form: string): Promise<void> {
  await call(session, LOG_MANAGE, logPath(session.did, form), { method: 'DELETE' });
}

// Deletes the answers of people who weren't signed in, which are on the
// server's own account (src/worker/anonymousForm.ts).
export async function eraseAnonymous(session: OAuthSession, form: string): Promise<void> {
  if (!await call(session, LOG_MANAGE, anonymousPath(session.did, form), { method: 'DELETE' })) throw new Error('The answers from people who didn\'t sign in can\'t be deleted right now, so the form wasn\'t. Try again later.');
}

// Whether this server keeps a log at all, so nobody is told of a copy that
// isn't taken.
export async function logAvailable(): Promise<boolean> {
  try {
    return (await fetch(logPath(`did:plc:${'a'.repeat(24)}`, 'x'), { cache: 'no-store' })).status !== 503;
  } catch { return true; }
}

// The time by the server's clock, or nothing if it can't be asked.
export async function serverNow(): Promise<number | undefined> {
  try {
    const response = await fetch('/healthz', { cache: 'no-store' });
    const time = Date.parse(response.headers.get('Date') || '');
    return Number.isFinite(time) ? time : undefined;
  } catch { return undefined; }
}

export type CheckedResponses = ResponseList & {
  // Why the responses couldn't be checked, for a form that hides its scores.
  unchecked?: string;
  // There's a log, or may be, and it wasn't read: don't write these anywhere.
  unsafe?: boolean;
};

// A form's responses, compared with the log if it hides its scores. Someone
// reviewing another person's form says whose it is: the log is only for them.
export async function checkedResponses(spaces: FormSpaces, rkey: string, form: Record<string, unknown>, maker: string = spaces.session.did): Promise<CheckedResponses> {
  const list: CheckedResponses = await spaces.listResponses(rkey, maker);
  const settings = settingsFrom(form.settings);
  if (!hidesScores(settings)) return list;
  if (maker !== spaces.session.did) return { ...list, unchecked: 'Only whoever made this form can check these against the server\'s copy, which shows whether any were changed after it closed.' };
  try {
    const log = await readLog(spaces.session, rkey);
    if (!log) return { ...list, unchecked: 'This server keeps no log, so changes made after closing can\'t be seen.' };
    const responses: FormResponse[] = await reconcile(itemsFrom(form.items), settings, list.responses, log, list.failed, await serverNow());
    return { ...list, responses };
  } catch (error) {
    return { ...list, unsafe: true, unchecked: `Responses couldn't be checked against the log: ${error instanceof Error ? error.message : String(error)}` };
  }
}
