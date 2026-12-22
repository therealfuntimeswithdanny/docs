import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { OAuthCallbackError } from '@atproto/oauth-client';
import { failedSignInFrom, finishSignIn } from '../src/client/finishSignIn.ts';

const session = { did: 'did:plc:a' } as unknown as OAuthSession;
const failure = (error: string) => new OAuthCallbackError(new URLSearchParams({ error, error_description: 'Why' }), undefined, '/app/sheets');
const client = (init: () => Promise<unknown>, restored?: OAuthSession) => ({
  init: init as () => Promise<{ session: OAuthSession; state?: string | null } | undefined>,
  initRestore: async () => (restored ? { session: restored } : undefined),
});

test('a session already there, a new one, and none', async () => {
  assert.deepEqual(await finishSignIn(client(async () => ({ session }))), { session, returnTo: undefined, signedIn: false });
  assert.deepEqual(await finishSignIn(client(async () => ({ session, state: '/app/docs' }))), { session, returnTo: '/app/docs', signedIn: true });
  assert.equal((await finishSignIn(client(async () => ({ session, state: 'https://elsewhere.example' })))).returnTo, undefined);
  assert.deepEqual(await finishSignIn(client(async () => undefined)), {});
});

test('cancelling keeps the session from before, and says nothing', async () => {
  const result = await finishSignIn(client(async () => { throw failure('access_denied'); }, session));
  assert.deepEqual(result, { session, returnTo: '/app/sheets' });
});

test('any other failure keeps it too, and says why', async () => {
  const result = await finishSignIn(client(async () => { throw failure('server_error'); }, session));
  assert.deepEqual(result, { session, returnTo: '/app/sheets', failed: 'Why' });
});

test('with nobody signed in before, the failure stands and knows where it began', async () => {
  const error = failure('access_denied');
  await assert.rejects(finishSignIn(client(async () => { throw error; })), error);
  assert.equal(failedSignInFrom(error), '/app/sheets');
  // Not a sign-in coming back: a session that couldn't be restored.
  const other = new Error('expired');
  await assert.rejects(finishSignIn(client(async () => { throw other; }, session)), other);
  assert.equal(failedSignInFrom(other), undefined);
});
