import { publishingAccessOutdated } from '../../shared/access.ts';
import { signedInForLatest } from '../access.ts';
import type { DocsStore } from '../store.ts';

// Whether this sign-in is from before publishing, which needs permissions of its own.
export async function publishingNeedsSignIn(store: DocsStore): Promise<boolean> {
  if (signedInForLatest(store.did)) return false;
  try { return publishingAccessOutdated((await store.oauthSession.getTokenInfo(false)).scope); } catch { return false; }
}
