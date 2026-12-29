// Asking for a copy of a response by email (see src/worker/formCopy.ts). The
// address is the account's own, which its host shares with sign-ins that
// allowed it.

import type { OAuthSession } from '@atproto/oauth-client-browser';
import { COPY_PATH, COPY_SEND, type CopyError, copyPath, type CopyContent } from '../../shared/formCopy.ts';
import { logAudience } from '../../shared/formLog.ts';
import { APP_ORIGIN } from '../config.ts';
import { type Ending, numberFrom, type Outcome } from './logic.ts';
import { endingHeading, endingMessage } from './endingView.ts';
import { answerText, type Answer, type FormItem, type FormSettings, isQuestion } from './model.ts';
import { scoreName, scoreText } from './walk.ts';

// What can be offered: the address to send to, or `signIn` when this sign-in
// wasn't allowed to read it. Nothing where the server can't send email.
export type CopyOffer = { email: string } | { signIn: true } | undefined;

// A request that hangs mustn't keep the form from opening, or a sent response
// from saying so.
const soon = () => AbortSignal.timeout(15_000);

export async function copyOffer(session: OAuthSession): Promise<CopyOffer> {
  try {
    const status = await fetch(COPY_PATH, { cache: 'no-store', signal: soon() });
    if (!status.ok || !(await status.json() as { available?: boolean }).available) return undefined;
    const response = await session.fetchHandler('/xrpc/com.atproto.server.getSession', { signal: soon() });
    if (!response.ok) return undefined;
    const { email } = await response.json() as { email?: unknown };
    if (typeof email !== 'string' || !email) {
      // Allowed to read it and there is none: signing in again wouldn't help.
      const { scope } = await session.getTokenInfo(false);
      return /(^| )(account:email|transition:email)/.test(String(scope || '')) ? undefined : { signIn: true };
    }
    // Whether it's theirs is checked with a code, before the first copy.
    return { email };
  } catch {
    return undefined;
  }
}

// What goes in the email: the questions they were shown, and the ending as
// they see it, so a form that hides its scores puts none in.
export function copyContent({ title, items, answers, seen, scores = [], ending, settings }: {
  title: string; items: FormItem[]; answers: Map<string, Answer>; seen?: string[]; scores?: Outcome['scores']; ending: Ending; settings: FormSettings;
}): CopyContent {
  return {
    title,
    heading: endingHeading(ending),
    message: endingMessage(ending),
    scores: (settings.scores || []).flatMap((score) => {
      const got = ending.scores?.includes(score.id) ? scores.find(({ id }) => id === score.id) : undefined;
      return got ? [{ name: scoreName(score), text: scoreText(score, numberFrom(got.value) ?? 0, numberFrom(got.max)) }] : [];
    }),
    answers: items.filter((item) => isQuestion(item) && (!seen || seen.includes(item.id)))
      .map((item) => ({ question: item.title || 'Untitled question', answer: answerText(item, answers.get(item.id)) })),
  };
}

const REASONS: Partial<Record<CopyError, string>> = {
  WrongCode: 'That isn’t the code we sent. Check the email and try again.',
  CodeExpired: 'That code has run out. Get a new one.',
  TooMany: 'Today’s limit for email copies has been reached.',
};
// Sent, or waiting for the code that was emailed to them instead. Throws with
// something to tell them.
export async function sendCopy(session: OAuthSession, owner: string, form: string, to: string, content: CopyContent, code?: string): Promise<'sent' | 'code'> {
  const query = new URLSearchParams({ aud: logAudience(APP_ORIGIN), lxm: COPY_SEND });
  const auth = await session.fetchHandler(`/xrpc/com.atproto.server.getServiceAuth?${query}`, { signal: soon() });
  const { token } = await auth.json().catch(() => ({})) as { token?: string };
  if (!auth.ok || !token) throw new Error('Your account’s host didn’t sign the request.');
  const response = await fetch(copyPath(owner, form), {
    method: 'POST', cache: 'no-store', signal: soon(), body: JSON.stringify({ to, ...(code ? { code } : {}), ...content }),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  }).catch(() => { throw new Error('The email couldn’t be sent.'); });
  if (response.ok) return 'sent';
  const { error } = await response.json().catch(() => ({})) as { error?: CopyError };
  if (error === 'CodeSent') return 'code';
  throw new Error((error && REASONS[error]) ?? 'The email couldn’t be sent.');
}
