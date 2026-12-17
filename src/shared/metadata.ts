// The OAuth client metadata for the production origin. The browser builds
// the same object (see src/client/auth.ts); the test keeps them in step.

export type AppConfig = { name: string; origin: string; scope: string };

export function clientMetadata(config: AppConfig) {
  return {
    client_id: `${config.origin}/oauth-client-metadata.json`,
    client_name: config.name,
    client_uri: config.origin,
    // The app (and its sign-in callback) lives under /app.
    redirect_uris: [`${config.origin}/app`],
    scope: config.scope,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    application_type: 'web',
    token_endpoint_auth_method: 'none',
    dpop_bound_access_tokens: true,
  };
}
