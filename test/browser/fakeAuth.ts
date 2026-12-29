// Stands in for src/client/auth.ts in the browser tests: who is signed in is a
// value in localStorage, and signing in comes straight back. What happens on the
// way back is the app's own code (finishSignIn.ts).
import { rememberSignIn } from '../../src/client/access.ts';
import { finishSignIn } from '../../src/client/finishSignIn.ts';
const current = () => {
  const as = localStorage.getItem('as') || '';
  if (!as) return undefined;
  const did = as.replace('forms:', '');
  return {
    did,
    sub: did,
    getTokenInfo: async () => ({ aud: 'https://pds.example', scope: localStorage.getItem('fake-scope') ?? 'x' }),
    fetchHandler: (path: string, init: RequestInit) =>
      fetch(`/fake${path}`, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), 'x-as': did } }),
  } as any;
};
// Behaves like the library: a callback's parameters are taken off the address, and a failed one throws with where it began.
const client = {
  init: async () => {
    const params = new URLSearchParams(location.search),
      back = localStorage.getItem('fake-return') || undefined;
    if (params.has('state') && params.has('error')) {
      history.replaceState(null, '', location.pathname);
      localStorage.removeItem('fake-return');
      throw Object.assign(new Error(params.get('error_description') || 'x'), { params, state: back });
    }
    localStorage.removeItem('fake-return');
    const session = current();
    if (!session) return undefined;
    return back ? { session, state: back } : { session };
  },
  initRestore: async () => {
    const session = current();
    return session && { session };
  },
};
export const initAuth = async () => {
  const r = await finishSignIn(client);
  if (r.signedIn) rememberSignIn(r.session!.did, true);
  return r;
};
export const hasDriveAccess = async () => !(localStorage.getItem('as') || '').startsWith('forms:');
export const signIn = async (_h: string, returnTo = location.pathname, scope?: string) => {
  localStorage.setItem('fake-asked', scope ?? 'everything');
  if (localStorage.getItem('fake-cancel')) {
    localStorage.setItem('fake-return', returnTo);
    location.assign('/app' + localStorage.getItem('fake-cancel'));
    return;
  }
  localStorage.setItem('as', localStorage.getItem('fake-who') ?? 'did:plc:bobbobbobbobbobbobbobbob');
  localStorage.setItem('fake-return', returnTo);
  location.assign('/app');
};
export const signOut = async () => {};
// 'fake-people' names people by their DID, for the site's videos.
const nameOf = (did: string) => (did.includes('alice') ? 'Alice' : did.includes('carol') ? 'Carol' : 'Bob');
export const loadProfile = async (did: string) => JSON.parse(localStorage.getItem('fake-people') ?? '{}')[did] ?? ({
  handle: localStorage.getItem('fake-handle') ?? `${nameOf(did).toLowerCase()}.test`,
  displayName: nameOf(did),
});

export const signInAgain = async (did: string) => {
  localStorage.setItem('signed-again', did);
  localStorage.setItem('fake-return', location.pathname + location.search);
  location.assign('/app' + (localStorage.getItem('fake-cancel') || ''));
};

// The account it's for, in place of a proof.
export const askThroughServer = (session: { did: string }, _path: string, relay: (proof: { authorization: string; dpop: string }) => Promise<Response>) => relay({ authorization: `DPoP ${session.did}`, dpop: 'x' });
