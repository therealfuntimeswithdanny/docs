import config from '../../app.config.json' with { type: 'json' };
import { oauthScope } from '../shared/metadata.ts';

// Settings shared by the client, the build and the Worker. The production
// origin decides the OAuth client_id; change it in app.config.json.
export const APP_NAME: string = config.name;
export const APP_ORIGIN: string = config.origin;
export const APP_SCOPE: string = config.scope;
// The scope a sign-in requests, including the authFull permission set.
export const OAUTH_SCOPE: string = oauthScope(config.scope);
