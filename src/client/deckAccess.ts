import { deckAccessOutdated } from '../shared/access.ts';
import { signedInForLatest } from './access.ts';
import { signInAgain } from './auth.ts';
import { confirmDialog, toast } from './dialog.ts';
import { type DocsStore, errorMessage } from './store.ts';

// Presentations need permissions nobody who signed in before them has given.
// Everyone is asked once, in this browser, when they next open the app. Resolves
// with true when they're on their way to sign in.
export async function askForDeckAccess(store: DocsStore): Promise<boolean> {
  const key = `docs:asked-decks:${store.did}`;
  try {
    if (signedInForLatest(store.did) || localStorage.getItem(key)) return false;
    if (!deckAccessOutdated((await store.oauthSession.getTokenInfo(false)).scope)) return false;
    localStorage.setItem(key, '1');
  } catch { return false; }
  if (!await confirmDialog('AT Drive can make presentations now, with AT Deck. It needs your permission to save them on your account. Your files stay as they are, and you\'ll come right back here.', {
    title: 'Sign in again to approve what\'s new', confirmLabel: 'Sign in again', cancelLabel: 'Not now',
  })) return false;
  try {
    await signInAgain(store.did);
    return true;
  } catch (error) {
    toast(`Couldn't sign in again: ${errorMessage(error)}`);
    return false;
  }
}
