import { OAUTH_SCOPE } from './config.ts';
import type { DocsStore } from './store.ts';
import { templateAccessOutdated } from '../shared/access.ts';
import type { TemplateKind } from '../shared/templates.ts';

// Whether someone's sign-in is from before the app asked for a permission it
// needs now. What each account was last asked for is kept in this browser, so
// nobody who has just signed in again is told to do it once more.

const askedKey = (did: string) => `docs:signed-in-for:${did}`;

// After a sign-in finishes (see auth.ts). `full` is false for one made only to
// answer a form.
export function rememberSignIn(did: string, full: boolean) {
  try {
    if (full) localStorage.setItem(askedKey(did), OAUTH_SCOPE); else localStorage.removeItem(askedKey(did));
  } catch { /* best effort */ }
}

export function signedInForLatest(did: string): boolean {
  try { return localStorage.getItem(askedKey(did)) === OAUTH_SCOPE; } catch { return false; }
}

export async function signInOutdated(store: DocsStore, kind: TemplateKind): Promise<boolean> {
  if (signedInForLatest(store.did)) return false;
  try {
    return templateAccessOutdated((await store.oauthSession.getTokenInfo(false)).scope, kind);
  } catch { return false; }
}
