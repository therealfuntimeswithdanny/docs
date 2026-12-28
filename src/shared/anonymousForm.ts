// Answering a form without signing in, as the app and the Worker both name it
// (see src/worker/anonymousForm.ts). Only for forms whose owner allows it.

export const ANONYMOUS_PATH = '/api/anonymous-form';
export const anonymousPath = (owner: string, form: string) => `${ANONYMOUS_PATH}/${encodeURIComponent(owner)}/${encodeURIComponent(form)}`;

// Answers an hour from one address, and a day for one form. A class or an
// office can share an address, so the first isn't a limit for each person.
export const ANSWERS_PER_ADDRESS = 60;
export const ANSWERS_PER_FORM = 1000;

export type AnonymousStatus = {
  // Whether this server can take answers from people who aren't signed in.
  available: boolean;
  // The account those answers are saved on, for telling them apart.
  account?: string;
};

// What the page is given to show the form: Turnstile's public key, and the
// form's cc.coffeencode.drive.formQuestions record.
export type AnonymousForm = { siteKey: string; form: Record<string, unknown> };

export type AnonymousAnswer = {
  // Made up by the browser for each response, so sending one again after a
  // lost connection doesn't save it twice.
  key: string;
  // What Turnstile gave the browser. Good for one request.
  token: string;
  // The date where they are, which a form's rules can ask about.
  today: string;
  answers: unknown[];
  linkValues: unknown[];
};

export type AnonymousError =
  | 'NotConfigured' | 'InvalidRequest' | 'TooLarge' | 'NotFound' | 'Unreachable' | 'Unauthorized'
  // Its owner wants people to sign in, or no longer takes answers.
  | 'SignInRequired' | 'Closed'
  // The answers don't fit the form as it is now.
  | 'Changed'
  | 'CheckFailed' | 'TooMany' | 'NotSaved';
