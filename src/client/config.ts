import config from '../../app.config.json' with { type: 'json' };
import { oauthScope } from '../shared/metadata.ts';

// Settings shared by the client, the build and the Worker. The production
// origin decides the OAuth client_id; change it in app.config.json.
export const APP_NAME: string = config.name;
export const APP_ORIGIN: string = config.origin;
export const APP_SCOPE: string = config.scope;
// The Coffee & Code account server, where new accounts are made.
export const PDS_URL: string = config.pds;
// The scope a sign-in requests, including the authFull permission set.
export const OAUTH_SCOPE: string = oauthScope(config.scope);
// What signing in only to answer a form asks for: read a form's questions,
// write your own answer, and upload files with it. Nothing else of yours.
export const RESPONDENT_SCOPE: string = config.scope.split(' ')
  .filter((part) => part === 'atproto' || /^blob:/.test(part) || /^space:cc\.coffeencode\.drive\.(formSpace|formResponseSpace)\?authority=\*/.test(part))
  .join(' ');
// The part of the scope only a full AT Drive sign-in grants.
export const DRIVE_SPACE_SCOPE = 'space:cc.coffeencode.docs.space';
