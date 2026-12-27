import type { OAuthSession } from '@atproto/oauth-client-browser';
import { logAudience } from '../../shared/formLog.ts';
import type { Member } from '../../shared/groups.ts';
import { LIVE_METHOD, LIVE_REQUEST_PATH, LIVE_STATUS_PATH, livePath, type LiveStatus } from '../../shared/live.ts';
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

const answered = (response: Response) => {
  if (!response.ok) throw new Error(response.status === 503 ? 'Live editing isn\'t set up on this site.' : `That didn't work (${response.status}). Try again.`);
  return response;
};

// The hours you've used this month and have.
export const liveStatus = async (session: OAuthSession) => await answered(await liveCall(session, 'GET', LIVE_STATUS_PATH)).json() as LiveStatus;
export const askForHours = async (session: OAuthSession, hours: number, note: string) => { answered(await liveCall(session, 'PUT', LIVE_REQUEST_PATH, { hours, note })); };

// Tells the server who is in your group: it can't read the group itself.
export async function sendMembers(session: OAuthSession, key: string, members: Member[]): Promise<void> {
  const response = await liveCall(session, 'PUT', livePath(session.did, key), { members });
  // With live editing off, or more groups than it keeps track of (409), nobody
  // can join anyway.
  if (!response.ok && response.status !== 409 && response.status !== 503) throw new Error('The live editing server couldn\'t be told who can edit. Try again in a moment.');
}
