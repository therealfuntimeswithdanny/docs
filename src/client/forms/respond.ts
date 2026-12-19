import { alertDialog, confirmDialog } from '../dialog.ts';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { loadProfile, signOut } from '../auth.ts';
import { RESPONDENT_SCOPE } from '../config.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { mountLogin } from '../login.ts';
import { createTid, errorMessage } from '../store.ts';
import { mountFill, paragraphs, type FillResult } from './fill.ts';
import { itemsFrom, settingsFrom, storedAnswers, type Answer, type AnswerFile, type FormResponse } from './model.ts';
import { FormNotFoundError, FormSpaces, uploadBlob } from './spaces.ts';

// The page people answer a form on: /app/forms/{did}/{rkey}. Answering needs
// an atproto account, but only these permissions: read the form's questions
// and write your own response to your own PDS, in the form's response space,
// where only the form's owner can read it.

export type RespondOptions = { root: HTMLElement; did: string; rkey: string; session?: OAuthSession; message?: string };

export async function mountRespond({ root, did, rkey, session, message = '' }: RespondOptions) {
  document.body.classList.add('is-respond');
  if (!session) {
    mountLogin(root, {
      next: window.location.pathname,
      message,
      scope: RESPONDENT_SCOPE,
      heading: 'Sign in to answer this form',
      lede: 'Only people with this link can see this form. Sign in with your Bluesky handle or any AT Protocol account to answer it.',
      note: 'AT Forms only asks to read this form and save your answer to your own PDS, where only the form\'s owner can read it.',
      icon: 'fa-solid fa-clipboard-list',
    });
    return;
  }

  document.title = 'AT Forms';
  root.innerHTML = '<main class="form-page"><div class="app-loading app-loading--form" aria-live="polite"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Opening the form…</div></main>';
  const main = root.querySelector('main')!;
  const spaces = new FormSpaces(session);

  const banner = (profile: { handle?: string; avatar?: string }) => {
    const box = document.createElement('div');
    box.className = 'form-respondent';
    box.innerHTML = `
      ${profile.avatar ? `<img src="${esc(profile.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>'}
      <span>Answering as <strong>${esc(profile.handle ? `@${profile.handle}` : session.did)}</strong>. The form's owner will see your handle with your answers.</span>
      <button type="button" class="form-link-button" data-switch>Switch account</button>`;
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
      spaces.ownResponses(did, rkey).catch(() => [] as FormResponse[]),
      loadProfile(session.did),
    ]);
  } catch (error) {
    main.innerHTML = `
      <div class="form-card form-card--head form-message">
        <i class="fa-solid ${error instanceof FormNotFoundError ? 'fa-circle-question' : 'fa-triangle-exclamation'} form-message__icon" aria-hidden="true"></i>
        <h1>${error instanceof FormNotFoundError ? 'Form not found' : 'This form couldn\'t open'}</h1>
        <p>${esc(errorMessage(error))}</p>
        <p><button type="button" class="button" data-retry>Try again</button></p>
      </div>`;
    main.querySelector('[data-retry]')!.addEventListener('click', () => window.location.reload());
    return;
  }

  const title = typeof questions.title === 'string' && questions.title.trim() ? questions.title.trim() : 'Untitled form';
  const description = typeof questions.description === 'string' ? questions.description : '';
  const items = itemsFrom(questions.items);
  const settings = settingsFrom(questions.settings);
  document.title = `${title} — AT Forms`;
  own.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));

  const messageCard = (heading: string, text: string, actions: Array<{ label: string; primary?: boolean; run: () => void | Promise<void> }> = []) => {
    main.replaceChildren();
    const wrap = document.createElement('div');
    wrap.className = 'form-fill';
    wrap.append(banner(profile));
    const card = document.createElement('div');
    card.className = 'form-card form-card--head';
    card.innerHTML = `<h1 class="form-fill__title">${esc(title)}</h1><h2 class="form-message__heading">${esc(heading)}</h2>${paragraphs(text)}<p class="form-message__actions"></p>`;
    const row = card.querySelector('.form-message__actions')!;
    for (const action of actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `button${action.primary ? ' button--primary' : ''}`;
      button.textContent = action.label;
      button.addEventListener('click', () => { void action.run(); });
      row.append(button);
    }
    wrap.append(card);
    const foot = document.createElement('p');
    foot.className = 'form-page__foot';
    foot.innerHTML = 'Made with <a href="/">AT Forms</a>. Your answers are saved to your own PDS.';
    wrap.append(foot);
    main.append(wrap);
    window.scrollTo(0, 0);
  };

  // The form itself, filled in with `existing` when editing a response.
  const showForm = (existing?: FormResponse) => {
    main.replaceChildren();
    const box = document.createElement('div');
    main.append(box);
    mountFill(box, {
      title,
      description,
      items,
      imageUrl: (blob) => spaces.imageUrl(did, rkey, blob),
      initial: existing?.answers,
      banner: banner(profile),
      submitLabel: existing ? 'Save changes' : 'Submit',
      onSubmit: async (result, setStatus) => {
        const responseRkey = existing?.rkey ?? (settings.limitOne ? 'self' : createTid());
        const now = new Date().toISOString();
        const answers = await withUploads(result, setStatus);
        setStatus('Sending…');
        await spaces.putResponse(did, rkey, responseRkey, {
          createdAt: existing?.createdAt || now,
          updatedAt: now,
          answers: storedAnswers(items, answers),
        });
        const saved: FormResponse = { did: session.did, rkey: responseRkey, key: '', createdAt: existing?.createdAt || now, updatedAt: now, answers };
        own = [saved, ...own.filter((r) => r.rkey !== responseRkey)];
        showDone(saved);
      },
    });
    const foot = document.createElement('p');
    foot.className = 'form-page__foot';
    foot.innerHTML = 'Made with <a href="/">AT Forms</a>. Your answers are saved to your own PDS, in a space only the form\'s owner can read.';
    box.querySelector('.form-fill')!.append(foot);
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
        setStatus(`Uploading ${total > 1 ? `file ${done} of ${total}` : file.name}…`);
        uploaded.push({ file: await uploadBlob(session, file), name: file.name });
      }
      out.set(question, { question, files: uploaded });
    }
    return out;
  };

  // Respondents own their answers, so they can always take them back.
  const deleteAction = (response: FormResponse) => ({
    label: 'Delete my response',
    run: async () => {
      if (!await confirmDialog('It is removed from your PDS, and the form\'s owner will no longer see it.', { title: 'Delete your response?', confirmLabel: 'Delete', danger: true })) return;
      try {
        await spaces.deleteResponse(did, rkey, response.rkey);
      } catch (error) {
        await alertDialog(errorMessage(error), { title: 'Couldn\'t delete your response' });
        return;
      }
      own = own.filter((r) => r.rkey !== response.rkey);
      if (settings.accepting) showForm();
      else messageCard('Response deleted', 'Your response was deleted. This form is no longer accepting responses.');
    },
  });

  const showDone = (response: FormResponse) => {
    const actions: Array<{ label: string; primary?: boolean; run: () => void | Promise<void> }> = [];
    if (settings.allowEdit && settings.accepting) actions.push({ label: 'Edit your response', run: () => showForm(response) });
    if (!settings.limitOne && settings.accepting) actions.push({ label: 'Submit another response', primary: true, run: () => showForm() });
    actions.push(deleteAction(response));
    messageCard('Thanks!', settings.confirmation || 'Your response has been recorded.', actions);
  };

  const latest = own[0];
  if (!settings.accepting) {
    messageCard('Closed', settings.closedMessage || 'This form is no longer accepting responses.', latest ? [deleteAction(latest)] : []);
    return;
  }
  if (latest && settings.limitOne) {
    // One response each: offer to edit it, if the owner allows that.
    messageCard('You\'ve already responded',
      settings.allowEdit ? 'You can change your answers until the form closes.' : 'You can only answer this form once.',
      settings.allowEdit ? [{ label: 'Edit your response', primary: true, run: () => showForm(latest) }, deleteAction(latest)] : [deleteAction(latest)]);
    return;
  }
  showForm();
}
