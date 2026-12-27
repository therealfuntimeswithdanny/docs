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

// Whether you can edit your groups' and shared documents together with others. Most don't, and that's remembered
// for a few minutes, so it isn't asked on every page.
// Kept for the browser, not the tab: files open in tabs of their own.
const notKey = (did: string) => `docs:live-not-approved:${did}`;
const NOT_MS = 5 * 60_000;
export const forgetApproval = (did: string) => { try { localStorage.removeItem(notKey(did)); } catch { /* asked again in a few minutes */ } };
// Asked now, whatever was remembered. `admin`: they choose who has it.
export async function liveStatus(session: OAuthSession): Promise<{ approved: boolean; admin: boolean }> {
  const response = await liveCall(session, 'GET', LIVE_STATUS_PATH);
  const said = response.ok ? await response.json() as { approved?: unknown; admin?: unknown } : {};
  return { approved: said.approved === true, admin: said.admin === true };
}
export async function liveApproved(session: OAuthSession): Promise<boolean> {
  try {
    if (Date.now() - Number(localStorage.getItem(notKey(session.did)) || 0) < NOT_MS) return false;
  } catch { /* ask */ }
  try {
    const { approved } = await liveStatus(session);
    if (!approved) { try { localStorage.setItem(notKey(session.did), String(Date.now())); } catch { /* asked again next time */ } }
    return approved;
  } catch { return false; }
}

// Tells the server who is in your group: it can't read the group itself.
export async function sendMembers(session: OAuthSession, key: string, members: Member[]): Promise<void> {
  const response = await liveCall(session, 'PUT', livePath(session.did, key), { members });
  // Without approval, or with live editing off, nobody can join anyway.
  if (!response.ok && response.status !== 403 && response.status !== 503) throw new Error('The live editing server couldn\'t be told who can edit. Try again in a moment.');
}
