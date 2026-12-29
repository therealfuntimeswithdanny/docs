// Emailing someone a copy of the response they just sent, as the app and the
// Worker both name it. The call is signed by the sender's own account (atproto
// service auth), for this method and the same service as the response log.

export const COPY_SEND = 'cc.coffeencode.drive.emailFormResponse';
export const COPY_FROM = 'forms-response-copy@docs.coffeencode.cc';
export const COPY_PATH = '/api/form-copy';
// Copies a day, for one account, for one address and for everyone together.
// Anyone can make as many accounts as they like, so only the last one limits
// what someone with a script can cost: past the 3,000 emails a month that
// Workers Paid includes, Cloudflare charges $0.35 for each 1,000.
export const COPIES_PER_SENDER = 10;
export const COPIES_PER_ADDRESS = 5;
export const COPIES_PER_DAY = 2000;
// An address gets a code before its first copy, and copies only once whoever
// asked types it: the browser says what the address is, so it could be anyone's.
// Codes are counted on their own, so asking for lots can't use up the copies.
export const CODES_PER_DAY = 1000;
export const CODE_DIGITS = 8;
export const CODE_TRIES = 5;
export const CODE_MINUTES = 15;
export const copyPath = (owner: string, form: string) => `${COPY_PATH}/${encodeURIComponent(owner)}/${encodeURIComponent(form)}`;

export type CopyContent = {
  title: string;
  heading: string;
  message: string;
  scores: Array<{ name: string; text: string }>;
  answers: Array<{ question: string; answer: string }>;
};
export type CopyRequest = CopyContent & { to: string };
// `CodeSent` isn't a failure: type it, and ask again with it as `code`.
export type CopyError = 'CodeSent' | 'WrongCode' | 'CodeExpired' | 'TooMany' | 'NotSent';
