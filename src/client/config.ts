import config from '../../app.config.json' with { type: 'json' };

// Settings shared by the client, the build and the Worker. The production
// origin decides the OAuth client_id; change it in app.config.json.
export const APP_NAME: string = config.name;
export const APP_ORIGIN: string = config.origin;
export const OAUTH_SCOPE: string = config.scope;
