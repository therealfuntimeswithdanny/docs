// Calls to the Worker about custom domains (see src/worker/domains.ts), each
// signed by the signed-in account.

import type { OAuthSession } from '@atproto/oauth-client-browser';
import { type Domain, type DomainItem, type DomainList, DOMAINS_MANAGE, domainsAudience, domainsPath, type ItemKind } from '../../shared/domains.ts';
import { APP_ORIGIN } from '../config.ts';

const MESSAGES: Record<string, string> = {
  InvalidHostname: 'That isn\'t a domain you can add. Type something like docs.yourdomain.com.',
  InvalidSlug: 'An address can use letters, numbers, “-”, “_”, “.” and “/”, and can\'t start with a word like document, sheet or form.',
  SlugTaken: 'That address is already used on this domain.',
  NotVerified: 'That domain isn\'t verified yet.',
  CheckFailed: 'The domain couldn\'t be checked just now. Try again in a minute.',
  RemoveFailed: 'The domain couldn\'t be removed just now. Try again in a minute.',
};

async function token(session: OAuthSession): Promise<string> {
  const query = new URLSearchParams({ aud: domainsAudience(APP_ORIGIN), lxm: DOMAINS_MANAGE });
  const response = await session.fetchHandler(`/xrpc/com.atproto.server.getServiceAuth?${query}`);
  const body = await response.json().catch(() => null) as { token?: string; error?: string; message?: string } | null;
  if (response.ok && body?.token) return body.token;
  if (response.status === 401 || response.status === 403 || /scope|permission/i.test(`${body?.error} ${body?.message}`)) {
    throw new Error('Custom domains need a new permission. Log out, then sign in again and approve it.');
  }
  throw new Error(body?.message || `Your account's host didn't sign the request (${response.status}).`);
}

// Undefined where the server has custom domains switched off.
async function call<T>(session: OAuthSession, method: string, path: string, body?: unknown): Promise<T | undefined> {
  const response = await fetch(path, {
    method,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${await token(session)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.status === 503) return undefined;
  const result = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (result?.error === 'SlugTaken') throw new SlugTakenError(MESSAGES.SlugTaken);
  if (!response.ok || !result) throw new Error(MESSAGES[result?.error ?? ''] ?? `The server didn't accept it (${response.status}).`);
  return result;
}

export class SlugTakenError extends Error {}

async function required<T>(result: Promise<T | undefined>): Promise<T> {
  const value = await result;
  if (value === undefined) throw new Error('Custom domains aren\'t available here.');
  return value;
}

export const listDomains = (session: OAuthSession) => call<DomainList>(session, 'GET', domainsPath(session.did));
export const addDomain = (session: OAuthSession, hostname: string) => required(call<Domain>(session, 'POST', domainsPath(session.did), { hostname }));
export const checkDomain = (session: OAuthSession, hostname: string) => required(call<Domain>(session, 'POST', domainsPath(session.did, hostname, 'check')));
export const removeDomain = (session: OAuthSession, hostname: string) => required(call(session, 'DELETE', domainsPath(session.did, hostname)));
export const putDomainItem = (session: OAuthSession, kind: ItemKind, rkey: string, hostname: string, slug: string, replace = false) =>
  required(call<DomainItem>(session, 'PUT', domainsPath(session.did, 'items', kind, rkey), { hostname, slug, replace }));
export const deleteDomainItem = (session: OAuthSession, kind: ItemKind, rkey: string) =>
  required(call(session, 'DELETE', domainsPath(session.did, 'items', kind, rkey)));
