import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertOAuthDiscoverableClientId, oauthClientMetadataSchema } from '@atproto/oauth-types';
import config from '../app.config.json' with { type: 'json' };
import { clientMetadata, signInOrigin } from '../src/shared/metadata.ts';
import app from '../src/worker/index.ts';

const PREVIEW = 'https://0a1b2c3d-atdocs.example.workers.dev';

test('a preview deployment signs people in as itself', async () => {
  const response = await app.request(`${PREVIEW}/oauth-client-metadata.json`, {}, {});
  const metadata = await response.json() as ReturnType<typeof clientMetadata>;
  // Its own address, or the account's host refuses the document...
  assert.equal(metadata.client_id, `${PREVIEW}/oauth-client-metadata.json`);
  assert.deepEqual(metadata.redirect_uris, [`${PREVIEW}/app`]);
  assertOAuthDiscoverableClientId(metadata.client_id);
  oauthClientMetadataSchema.parse(metadata);
  // ...and exactly what the browser there says it is.
  assert.deepEqual(metadata, clientMetadata({ ...config, origin: signInOrigin(config.origin, new URL(`${PREVIEW}/app/login`)) }));
});

test('only a preview does: every other address is production\'s', async () => {
  for (const at of [config.origin, 'http://127.0.0.1:8787', 'http://x.workers.dev', 'https://workers.dev.example.com', 'https://notes.example.com']) {
    assert.equal(signInOrigin(config.origin, new URL(at)), config.origin, at);
  }
  const metadata = await (await app.request(`${config.origin}/oauth-client-metadata.json`, {}, {})).json() as { client_id: string };
  assert.equal(metadata.client_id, `${config.origin}/oauth-client-metadata.json`);
});
