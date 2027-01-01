import { COPY_SEND } from '../shared/formCopy.ts';
import config from '../../app.config.json' with { type: 'json' };
import { LOG_SEND } from '../shared/formLog.ts';
import { oauthScope } from '../shared/metadata.ts';
import { SHARED_DICTIONARY_COLLECTION } from './dictionary.ts';

// Settings shared by the client, the build and the Worker. The production
// origin decides the OAuth client_id; change it in app.config.json.
export const APP_NAME: string = config.name;
export const APP_ORIGIN: string = config.origin;
export const APP_SCOPE: string = config.scope;
// The Coffee & Code account server, where new accounts are made.
export const PDS_URL: string = config.pds;
// The scope a sign-in requests, including the authFull permission set.
export const OAUTH_SCOPE: string = oauthScope(config.scope);
// The same with what Atmosphere Groups need, for someone who uses one.
export const GROUP_SCOPE: string = config.groupScope;
export const DRIVE_AND_GROUPS_SCOPE: string = `${OAUTH_SCOPE} ${GROUP_SCOPE}`;
// What signing in as an Atmosphere Group asks for, to set it up: making the
// space for its files, its one record there, and telling the live editing
// server who may edit.
export const SET_UP_SCOPE: string = ['atproto', ...config.scope.split(' ')
  .filter((part) => part.startsWith('space:cc.coffeencode.drive.groupSpace?') || part.startsWith('rpc:cc.coffeencode.drive.liveEditing?'))].join(' ');
// What signing in only to answer a form asks for: read a form's questions,
// write your own answer, upload files with it, show the server who you are when
// a form hides its scores or they ask for an emailed copy, read the address to
// send that copy to, and add words
// to your spelling dictionary (reading it needs no permission: it's public).
// Nothing else of yours, and not other people's answers, which only reviewers
// of a form read.
export const RESPONDENT_SCOPE: string = config.scope.split(' ')
  .filter((part) => part === 'atproto' || part === 'account:email' || /^blob:/.test(part) || part.startsWith(`repo:${SHARED_DICTIONARY_COLLECTION}?`) || /^space:cc\.coffeencode\.drive\.(formSpace\?authority=\*|formResponseSpace\?authority=\*&action=read_self)/.test(part)
    || part.startsWith(`rpc:${LOG_SEND}?`) || part.startsWith(`rpc:${COPY_SEND}?`))
  .join(' ');
// The part of the scope only a full AT Drive sign-in grants.
export const DRIVE_SPACE_SCOPE = 'space:cc.coffeencode.docs.space';
