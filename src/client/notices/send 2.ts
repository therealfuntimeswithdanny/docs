import type { OAuthSession } from '@atproto/oauth-client-browser';
import { sentNoticePath, type ShareKind } from '../../shared/notices.ts';
import { liveCall } from '../live/api.ts';

// Telling someone you shared a document with them or added them to a group. The
// server hears who and which, not what it's called. Sharing never waits on it
// working: gives whether they were told, so the page can say.
export async function notifyPerson(session: OAuthSession, kind: ShareKind, key: string, did: string): Promise<boolean> {
  try { return (await liveCall(session, 'PUT', sentNoticePath(key, did), { kind })).ok; } catch { return false; }
}

// It isn't shared with them any more, or (with no `did`) it's gone. If this
// fails, their app finds that out by itself.
export async function takeBackNotice(session: OAuthSession, key: string, did?: string): Promise<void> {
  try { await liveCall(session, 'DELETE', sentNoticePath(key, did)); } catch { /* see above */ }
}
