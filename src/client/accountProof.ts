import type { OAuthSession } from '@atproto/oauth-client-browser';

// Lets this site's server ask someone's account host one thing for them, so it
// needn't take the browser's word for the answer. `relay` is given what the
// host wants to see: the sign-in's token, and a proof signed for this one GET of
// this one address, good once. Without the key, which never leaves the browser,
// the token is no use for anything else.
//
// `relay` answers with the host's own 401 if it says the proof needs a nonce or
// the token has run out: the library then makes another, as for any request.

export type AccountProof = { authorization: string; dpop: string };

export function askThroughServer(session: OAuthSession, path: `/${string}`, relay: (proof: AccountProof) => Promise<Response>): Promise<Response> {
  const { server, sub, sessionGetter } = session as unknown as Record<'server' | 'sub' | 'sessionGetter', never>;
  // The session again, with requests going to `relay`.
  const Session = session.constructor as typeof OAuthSession;
  return new Session(server, sub, sessionGetter, (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { headers } = new Request(input, init);
    return relay({ authorization: headers.get('Authorization') ?? '', dpop: headers.get('DPoP') ?? '' });
  }) as typeof fetch).fetchHandler(path);
}
