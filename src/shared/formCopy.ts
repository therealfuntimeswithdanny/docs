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
// Out of those, for accounts that aren't on a host we know. Anyone can run a
// host, and theirs can say an account has any address.
export const COPIES_FROM_ELSEWHERE = 300;
export const copyPath = (owner: string, form: string) => `${COPY_PATH}/${encodeURIComponent(owner)}/${encodeURIComponent(form)}`;

export type CopyContent = {
  title: string;
  heading: string;
  message: string;
  scores: Array<{ name: string; text: string }>;
  answers: Array<{ question: string; answer: string }>;
};
export type CopyRequest = CopyContent & { to: string };
// What the browser sends: the content, and a proof with which the server asks
// the account's host for its address (src/client/accountProof.ts).
export type CopyBody = CopyContent & { proof: { authorization: string; dpop: string } };
export type CopyError = 'NoEmail' | 'HostFailed' | 'TooMany' | 'NotSent';
