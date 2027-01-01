import type { OAuthSession } from '@atproto/oauth-client-browser';

// What starting a page finds: the current session, one that has just been
// signed in, or, when a sign-in was cancelled or failed, whatever was there
// before it.

export type SignInResult = {
  session?: OAuthSession;
  // Where the sign-in was started from, if one has just ended.
  returnTo?: string;
  // Whether it ended in a new session.
  signedIn?: boolean;
  // Why it didn't, for someone who's still signed in as before. Not set when
  // they cancelled, since they know.
  failed?: string;
  // Something else to tell them, in full.
  notice?: string;
};

type Client = {
  init: () => Promise<{ session: OAuthSession; state?: string | null } | undefined>;
  initRestore: () => Promise<{ session: OAuthSession } | undefined>;
};

const path = (state: unknown) => (typeof state === 'string' && state.startsWith('/') ? state : undefined);

// Where a failed sign-in was started from. The library's error carries it.
export const failedSignInFrom = (error: unknown) => path((error as { state?: unknown } | null)?.state);

export async function finishSignIn(client: Client): Promise<SignInResult> {
  try {
    const result = await client.init();
    if (!result) return {};
    return { session: result.session, returnTo: path(result.state), signedIn: 'state' in result };
  } catch (error) {
    const returnTo = failedSignInFrom(error);
    // Not a sign-in coming back, or nobody was signed in before it.
    const before = returnTo && await client.initRestore().catch(() => undefined);
    if (!before) throw error;
    const cancelled = (error as { params?: URLSearchParams }).params?.get('error') === 'access_denied';
    return { session: before.session, returnTo, ...(cancelled ? {} : { failed: error instanceof Error ? error.message : String(error) }) };
  }
}
