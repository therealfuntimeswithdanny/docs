import { alertDialog, confirmDialog } from '../dialog.ts';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { loadProfile, signOut } from '../auth.ts';
import { RESPONDENT_SCOPE } from '../config.ts';
import { wireLogin } from '../login.ts';
import { pageTemplate, pageText } from '../pageText.ts';
import { createTid, errorMessage } from '../store.ts';
import { type Answered, endingBody, endingHeading, hasExtras } from './endingView.ts';
import { mountFill, paragraphs, type FillResult } from './fill.ts';
import { DEFAULT_ENDING, type Ending, endingsOf, linkValuesIn } from './logic.ts';
import { applyLook, celebrate, showFooter, showHeader, showTabIcon } from './lookView.ts';
import { itemsFrom, settingsFrom, storedAnswers, type Answer, type AnswerFile, type FormResponse } from './model.ts';
import { FormNotFoundError, FormSpaces, ResponseExistsError, uploadBlob } from './spaces.ts';
import { answerSpelling } from './spelling.ts';

// The page people answer a form on: /app/forms/{did}/{rkey}. Answering needs
// an atproto account, but only these permissions: read the form's questions,
// write your own response to your own PDS, in the form's response space,
// where only the form's owner can read it, and add words to your own spelling
// dictionary, which answers are checked with.

export type RespondOptions = { root: HTMLElement; did: string; rkey: string; session?: OAuthSession; message?: string };

export async function mountRespond({ root, did, rkey, session, message = '' }: RespondOptions) {
  document.body.classList.add('is-respond');
  // The page's own HTML holds the sign-in card, the loading line and every
  // message (public/app/respond.html); this shows the part that's needed.
  const main = root.querySelector<HTMLElement>('[data-respond-main]')!;
  if (!session) {
    main.hidden = true;
    wireLogin(root, { next: `${window.location.pathname}${window.location.search}`, message, scope: RESPONDENT_SCOPE, variant: 'respond' });
    return;
  }

  document.title = 'AT Forms';
  const spaces = new FormSpaces(session);

  const banner = (profile: { handle?: string; avatar?: string }) => {
    const box = pageTemplate('respond-banner').firstElementChild as HTMLElement;
    box.querySelector('[data-banner-who]')!.textContent = profile.handle ? `@${profile.handle}` : session.did;
    if (profile.avatar) {
      const image = box.querySelector<HTMLImageElement>('[data-banner-avatar]')!;
      image.src = profile.avatar;
      image.hidden = false;
      box.querySelector<HTMLElement>('[data-banner-avatar-none]')!.hidden = true;
    }
    box.querySelector('[data-switch]')!.addEventListener('click', () => {
      void signOut(session).then(() => window.location.reload());
    });
    return box;
  };

  let questions: Record<string, unknown>;
  let own: FormResponse[];
  let profile: { handle?: string; avatar?: string };
  try {
    [questions, own, profile] = await Promise.all([
      spaces.getQuestions(did, rkey),
      // Never taken to be none when it can't be read: sending would then
      // replace the answer they gave before.
      spaces.ownResponses(did, rkey),
      loadProfile(session.did),
    ]);
  } catch (error) {
    const missing = error instanceof FormNotFoundError;
    main.replaceChildren(pageTemplate('respond-error'));
    main.querySelector('[data-error-icon]')!.className = `fa-solid ${missing ? 'fa-circle-question' : 'fa-triangle-exclamation'} form-message__icon`;
    main.querySelector('[data-error-heading]')!.textContent = pageText(missing ? 'not-found' : 'failed');
    main.querySelector('[data-error-text]')!.textContent = errorMessage(error);
    main.querySelector('[data-retry]')!.addEventListener('click', () => window.location.reload());
    const again = main.querySelector<HTMLButtonElement>('[data-sign-in-again]')!;
    // A sign-in without the permission this needs can only be replaced.
    again.hidden = missing;
    again.addEventListener('click', () => { void signOut(session).then(() => window.location.reload()); });
    return;
  }

  // Answers typed and not yet sent are lost on leaving, so the browser asks.
  let unsent = false;
  window.addEventListener('beforeunload', (event) => { if (unsent) event.preventDefault(); });

  const title = typeof questions.title === 'string' && questions.title.trim() ? questions.title.trim() : pageText('untitled');
  const description = typeof questions.description === 'string' ? questions.description : '';
  const items = itemsFrom(questions.items);
  const settings = settingsFrom(questions.settings);
  const imageUrl = (blob: unknown) => spaces.imageUrl(did, rkey, blob);
  const spelling = answerSpelling(session, { title, description, items });
  // This page is only the form, so all of it takes the form's look.
  applyLook(document.body, settings.look, imageUrl);
  void showTabIcon(settings.look, imageUrl);
  document.title = pageText('title-suffix', { title });
  own.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));

  // The ending someone reached, as the form has it now.
  const endings = endingsOf(settings);
  const endingOf = (response: FormResponse) => endings.find((ending) => ending.id === response.outcome?.ending) ?? endings[0];
  const answered = (response: FormResponse): Answered => ({ items, answers: response.answers, seen: response.outcome?.seen, scores: response.outcome?.scores, settings });
  // For someone coming back: the ending they reached, so a link on it isn't lost.
  const endingAgain = (response: FormResponse): Node[] => {
    const ending = endingOf(response);
    if (ending.id === DEFAULT_ENDING && !hasExtras(ending)) return [];
    const box = document.createElement('section');
    box.className = 'form-ending-again';
    const heading = document.createElement('h3');
    heading.className = 'form-message__heading';
    heading.textContent = endingHeading(ending);
    box.append(heading, endingBody(ending, imageUrl, answered(response)));
    return [box];
  };

  const messageCard = (heading: string, body: string | Node[], actions: Array<{ label: string; primary?: boolean; run: () => void | Promise<void> }> = [], more: Node[] = []) => {
    unsent = false;
    main.replaceChildren(pageTemplate('respond-message'));
    const wrap = main.querySelector<HTMLElement>('.form-fill')!;
    wrap.prepend(banner(profile));
    showHeader(main.querySelector<HTMLElement>('.form-card--head')!, settings.look, imageUrl);
    showFooter(main.querySelector<HTMLElement>('[data-message-foot]')!, settings.look);
    main.querySelector('[data-message-title]')!.textContent = title;
    main.querySelector('[data-message-heading]')!.textContent = heading;
    const box = main.querySelector('[data-message-body]')!;
    if (typeof body === 'string') box.innerHTML = paragraphs(body); else box.append(...body);
    const row = main.querySelector('.form-message__actions')!;
    row.after(...more);
    for (const action of actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `button${action.primary ? ' button--primary' : ''}`;
      button.textContent = action.label;
      button.addEventListener('click', () => { void action.run(); });
      row.append(button);
    }
    window.scrollTo(0, 0);
  };

  const carried = linkValuesIn(settings.linkValues, window.location.search);
  // What a response was first sent with stays, whatever link they come back by.
  const linkValuesFor = (existing?: FormResponse) => {
    const kept = (existing?.linkValues || []).filter(({ name }) => settings.linkValues?.includes(name));
    return [...kept, ...carried.filter(({ name }) => !kept.some((value) => value.name === name))];
  };

  // The form itself, filled in with `existing` when editing a response.
  const showForm = (existing?: FormResponse) => {
    main.replaceChildren();
    unsent = false;
    const box = document.createElement('div');
    for (const type of ['input', 'change']) box.addEventListener(type, () => { unsent = true; });
    main.append(box);
    mountFill(box, {
      title,
      description,
      items,
      settings,
      imageUrl,
      initial: existing?.answers,
      linkValues: linkValuesFor(existing),
      banner: banner(profile),
      submitLabel: existing ? pageText('save-changes') : settings.submitLabel || pageText('submit'),
      unsavedNote: existing ? pageText('unsaved-earlier') : undefined,
      // An ending that turns people away: there's nothing left to lose.
      onUnsent: () => { unsent = false; },
      onSubmit: async (result, setStatus) => {
        void spelling.flush();
        const responseRkey = existing?.rkey ?? (settings.limitOne ? 'self' : createTid());
        const now = new Date().toISOString();
        const answers = await withUploads(result, setStatus);
        setStatus(pageText('sending'));
        const extra = { ...(result.outcome ? { outcome: result.outcome } : {}), ...(result.linkValues.length ? { linkValues: result.linkValues } : {}) };
        const record = {
          createdAt: existing?.createdAt || now,
          updatedAt: now,
          answers: storedAnswers(items, answers),
          ...extra,
        };
        try {
          if (!existing && responseRkey === 'self') await spaces.createResponse(did, rkey, responseRkey, record);
          else await spaces.putResponse(did, rkey, responseRkey, record);
        } catch (error) {
          if (!(error instanceof ResponseExistsError)) throw error;
          // Answered elsewhere since this page opened: show that answer instead.
          own = await spaces.ownResponses(did, rkey);
          showAnswered(own.find((r) => r.rkey === responseRkey) ?? own[0]);
          return;
        }
        const saved: FormResponse = { did: session.did, rkey: responseRkey, key: '', createdAt: existing?.createdAt || now, updatedAt: now, answers, ...extra };
        own = [saved, ...own.filter((r) => r.rkey !== responseRkey)];
        showDone(saved, result.ending);
        if (result.ending.confetti) celebrate(settings.look);
      },
    });
    box.querySelector('.form-fill')!.append(pageTemplate('respond-foot'));
    spelling.watch(box);
    window.scrollTo(0, 0);
  };

  // Files chosen on the form are uploaded to the respondent's PDS now.
  const withUploads = async ({ answers, files }: FillResult, setStatus: (text: string) => void) => {
    const out = new Map<string, Answer>(answers);
    const total = [...files.values()].flat().filter((f) => f instanceof File).length;
    let done = 0;
    for (const [question, list] of files) {
      const uploaded: AnswerFile[] = [];
      for (const file of list) {
        if (!(file instanceof File)) { uploaded.push(file); continue; }
        done += 1;
        setStatus(total > 1 ? pageText('uploading-many', { done, total }) : pageText('uploading-one', { name: file.name }));
        uploaded.push({ file: await uploadBlob(session, file), name: file.name });
      }
      out.set(question, { question, files: uploaded });
    }
    return out;
  };

  // Respondents own their answers, so they can always take them back.
  const deleteAction = (response: FormResponse) => ({
    label: pageText('delete-action'),
    run: async () => {
      if (!await confirmDialog(pageText('delete-body'), { title: pageText('delete-title'), confirmLabel: pageText('delete-confirm'), danger: true })) return;
      try {
        await spaces.deleteResponse(did, rkey, response.rkey);
      } catch (error) {
        await alertDialog(errorMessage(error), { title: pageText('delete-failed') });
        return;
      }
      own = own.filter((r) => r.rkey !== response.rkey);
      if (settings.accepting) showForm();
      else messageCard(pageText('deleted-heading'), pageText('deleted-closed'));
    },
  });

  const showDone = (response: FormResponse, ending: Ending) => {
    const actions: Array<{ label: string; primary?: boolean; run: () => void | Promise<void> }> = [];
    if (settings.allowEdit && settings.accepting) actions.push({ label: pageText('edit-action'), run: () => showForm(response) });
    if (!settings.limitOne && settings.accepting) actions.push({ label: pageText('another-action'), primary: true, run: () => showForm() });
    actions.push(deleteAction(response));
    messageCard(endingHeading(ending), [endingBody(ending, imageUrl, answered(response))], actions);
  };

  // One response each: offer to edit it, if the owner allows that.
  const showAnswered = (latest: FormResponse) => messageCard(pageText('already-heading'),
    pageText(settings.allowEdit ? 'already-edit' : 'already-once'),
    settings.allowEdit ? [{ label: pageText('edit-action'), primary: true, run: () => showForm(latest) }, deleteAction(latest)] : [deleteAction(latest)], endingAgain(latest));

  const latest = own[0];
  if (!settings.accepting) {
    messageCard(pageText('closed-heading'), settings.closedMessage || pageText('closed-default'), latest ? [deleteAction(latest)] : [], latest ? endingAgain(latest) : []);
    return;
  }
  if (latest && settings.limitOne) {
    showAnswered(latest);
    return;
  }
  showForm();
}
