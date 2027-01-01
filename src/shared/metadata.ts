// The OAuth client metadata for the production origin. The browser builds
// the same object (see src/client/auth.ts); the test keeps them in step.

import { $nsid as authFullNsid } from '../client/lexicons/cc/coffeencode/docs/authFull.ts';

// `groupScope`: what only Atmosphere Groups need. It's declared here with the
// rest, but asked for only when someone uses one (groups/atmosphere.ts).
export type AppConfig = { name: string; origin: string; scope: string; groupScope: string };

// Adds the app's own permission set (cc.coffeencode.docs.authFull) to the
// requested scope, so the sign-in permissions always match the lexicon.
export function oauthScope(scope: string) {
  return `${scope} include:${authFullNsid}`;
}

// A preview deployment (https://<version>-<name>.<account>.workers.dev).
export const isPreview = (at: { protocol: string; hostname: string }) => at.protocol === 'https:' && at.hostname.endsWith('.workers.dev');

// The origin sign-in happens on. A sign-in can only come back to the site its
// client_id names, so a preview is a client of its own rather than production.
export const signInOrigin = (origin: string, at: { protocol: string; hostname: string; host: string }) =>
  (isPreview(at) ? `https://${at.host}` : origin);

export function clientMetadata(config: AppConfig) {
  return {
    client_id: `${config.origin}/oauth-client-metadata.json`,
    client_name: config.name,
    client_uri: config.origin,
    // The app (and its sign-in callback) lives under /app.
    redirect_uris: [`${config.origin}/app`],
    scope: `${oauthScope(config.scope)} ${config.groupScope}`,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    application_type: 'web',
    token_endpoint_auth_method: 'none',
    dpop_bound_access_tokens: true,
  };
}
