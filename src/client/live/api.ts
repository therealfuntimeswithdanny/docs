import type { OAuthSession } from '@atproto/oauth-client-browser';
import { logAudience } from '../../shared/formLog.ts';
import type { Member } from '../../shared/groups.ts';
import { LIVE_METHOD, LIVE_STATUS_PATH, livePath } from '../../shared/live.ts';
import { APP_ORIGIN } from '../config.ts';

// Talking to the live editing server (src/worker/live.ts). Each call is signed
// by the signed-in account.

// This sign-in is from before live editing asked for its permission.
export class LivePermissionError extends Error {}

export async function liveToken(session: OAuthSession): Promise<string> {
  const query = new URLSearchParams({ aud: logAudience(APP_ORIGIN), lxm: LIVE_METHOD });
  const response = await session.fetchHandler(`/xrpc/com.atproto.server.getServiceAuth?${query}`);
  const body = await response.json().catch(() => null) as { token?: string; error?: string; message?: string } | null;
  if (response.ok && body?.token) return body.token;
  if (response.status === 401 || response.status === 403 || /scope|permission/i.test(`${body?.error} ${body?.message}`)) throw new LivePermissionError('Sign out, then sign in again, to edit together.');
  throw new Error(body?.message || `Your account's host didn't sign the request (${response.status}).`);
}

export async function liveCall(session: OAuthSession, method: string, path: string, body?: unknown): Promise<Response> {
  const token = await liveToken(session);
  return fetch(path, { method, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

// Whether your own groups have live editing. Most don't, and that's remembered
// for a few minutes, so it isn't asked on every page.
const NOT_KEY = 'docs:live-not-approved', NOT_MS = 5 * 60_000;
export async function liveApproved(session: OAuthSession): Promise<boolean> {
  try {
    const [did, at] = (sessionStorage.getItem(NOT_KEY) || '').split(' ');
    if (did === session.did && Date.now() - Number(at) < NOT_MS) return false;
  } catch { /* ask */ }
  try {
    const response = await liveCall(session, 'GET', LIVE_STATUS_PATH);
    const approved = response.ok && (await response.json() as { approved?: unknown }).approved === true;
    if (!approved) { try { sessionStorage.setItem(NOT_KEY, `${session.did} ${Date.now()}`); } catch { /* asked again next time */ } }
    return approved;
  } catch { return false; }
}

// Tells the server who is in your group: it can't read the group itself.
export async function sendMembers(session: OAuthSession, key: string, members: Member[]): Promise<void> {
  const response = await liveCall(session, 'PUT', livePath(session.did, key), { members });
  // Without approval, or with live editing off, nobody can join anyway.
  if (!response.ok && response.status !== 403 && response.status !== 503) throw new Error('The live editing server couldn\'t be told who is in this group. Try again in a moment.');
}
