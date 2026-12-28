import { alertDialog, confirmDialog } from '../dialog.ts';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, loadProfile, signIn, signOut } from '../auth.ts';
import { OAUTH_SCOPE, RESPONDENT_SCOPE } from '../config.ts';
import { wireLogin } from '../login.ts';
import { pageTemplate, pageText } from '../pageText.ts';
import { createTid, errorMessage } from '../store.ts';
import { type Answered, endingBody, endingHeading, hasExtras } from './endingView.ts';
import { copyContent, copyOffer, type CopyOffer, sendCopy } from './formCopyClient.ts';
import { clearDraft, draftKey, readDraft, saveDraft, sweepDrafts } from './draft.ts';
import { mountFill, paragraphs, type FillResult } from './fill.ts';
import { logAvailable, logResponse, logToken, serverNow } from './formLogClient.ts';
import { endingFor, hidesScores, isReleased } from './hidden.ts';
import { DEFAULT_ENDING, type Ending, endingsOf, linkValuesIn } from './logic.ts';
import { applyLook, celebrate, showFooter, showHeader, showTabIcon } from './lookView.ts';
import { isOpen, itemsFrom, settingsFrom, storedAnswers, storedItems, type Answer, type AnswerFile, type FormResponse } from './model.ts';
import { FormNotFoundError, FormSpaces, RESPONSE_COLLECTION, ResponseExistsError, uploadBlob } from './spaces.ts';
import { answerSpelling } from './spelling.ts';
import { LOG_SEND } from '../../shared/formLog.ts';

// The page people answer a form on: /app/forms/{did}/{rkey}. Answering needs
// an atproto account, but only these permissions: read the form's questions,
// write your own response to your own PDS, in the form's response space,
// where only the form's owner can read it, with the reviewers they pick, and add
// words to your own spelling dictionary, which answers are checked with.

// How many others its owner lets read the answers.
const readersOf = ({ readers }: Record<string, unknown>) => (Number.isSafeInteger(readers) && (readers as number) > 0 ? readers as number : 0);

export type RespondOptions = { root: HTMLElement; did: string; rkey: string; session?: OAuthSession; message?: string };

export async function mountRespond({ root, did, rkey, session, message = '' }: RespondOptions) {
  document.body.classList.add('is-respond');
  sweepDrafts();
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
  const linkReports = (scope: ParentNode) => {
    for (const link of scope.querySelectorAll<HTMLAnchorElement>('[data-report]')) {
      const url = new URL(link.href);
      url.searchParams.set('form', `${did}/${rkey}`);
      link.href = url.href;
    }
  };

  const banner = (profile: { handle?: string; avatar?: string }) => {
    const box = pageTemplate('respond-banner').firstElementChild as HTMLElement;
    box.querySelector('[data-banner-who]')!.textContent = profile.handle ? `@${profile.handle}` : session.did;
    if (form.readers) box.querySelector('[data-banner-readers]')!.textContent = pageText(form.readers === 1 ? 'readers-one' : 'readers-many', { who: maker, count: form.readers });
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

  // Set once the form is read: whether responses to it are copied.
  let keeping = false;
  // Whoever made it, for saying who can read the answers.
  let maker = pageText('maker');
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
    // Asked before they answer, not after: a sign-in without the permission
    // has to be replaced, and chosen files wouldn't survive that.
    const opening = settingsFrom(questions.settings);
    if (readersOf(questions)) maker = await loadProfile(did).then(({ handle }) => (handle ? `@${handle}` : maker), () => maker);
    keeping = await logAvailable();
    if (keeping && hidesScores(opening) && isOpen(opening)) await logToken(session, LOG_SEND);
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

  const formFrom = (record: Record<string, unknown>) => {
    const items = itemsFrom(record.items);
    const settings = settingsFrom(record.settings);
    return {
      title: typeof record.title === 'string' && record.title.trim() ? record.title.trim() : pageText('untitled'),
      description: typeof record.description === 'string' ? record.description : '',
      items,
      settings,
      readers: readersOf(record),
      // What an answer has to fit: the questions and where they lead.
      shape: JSON.stringify([storedItems(items), settings.logic, settings.endings, settings.scores, settings.linkValues]),
    };
  };
  let form = formFrom(questions);
  let { title, description, items, settings } = form;
  const use = (next: typeof form) => { form = next; ({ title, description, items, settings } = next); };
  // Asked once: who a copy would go to.
  const offer: CopyOffer = settings.emailCopy ? await copyOffer(session) : undefined;
  // To approve reading their address, asking for no more than they had.
  const allowEmail = async () => {
    try {
      flushDraft();
      unsent = false;
      await signIn(session.did, window.location.pathname + window.location.search, await hasDriveAccess(session) ? OAUTH_SCOPE : RESPONDENT_SCOPE);
    } catch (error) {
      await alertDialog(errorMessage(error), { title: 'Couldn’t sign in again' });
    }
  };
  const imageUrl = (blob: unknown) => spaces.imageUrl(did, rkey, blob);
  const spelling = answerSpelling(session, { title, description, items });
  // This page is only the form, so all of it takes the form's look.
  applyLook(document.body, settings.look, imageUrl);
  void showTabIcon(settings.look, imageUrl);
  document.title = pageText('title-suffix', { title });
  const newestFirst = (list: FormResponse[]) => list.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
  newestFirst(own);
  const when = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  // Whether a form that hides scores has closed, by the server's clock.
  let released = false;
  const checkReleased = async () => {
    if (!hidesScores(settings)) return;
    const now = await serverNow();
    released = now !== undefined && isReleased(settings, now);
  };
  await checkReleased();
  // Logs a response of a form that hides its scores. It's already sent, so a
  // failure is only noted, and tried again the next time they come.
  let unlogged = false;
  // Which responses still need their copy, kept in this browser. Nothing sent
  // without the notice is ever copied.
  const pendingKey = (responseRkey: string) => `docs:form-unlogged:${session.did}:${did}/${rkey}/${responseRkey}`;
  const log = async (responseRkey: string, record: unknown) => {
    if (!keeping || !hidesScores(settings)) return;
    try {
      await logResponse(session, did, rkey, responseRkey, record);
      unlogged = false;
      try { localStorage.removeItem(pendingKey(responseRkey)); } catch { /* best effort */ }
    } catch {
      unlogged = true;
      try { localStorage.setItem(pendingKey(responseRkey), '1'); } catch { /* best effort */ }
    }
  };
  const isPending = (responseRkey: string) => { try { return Boolean(localStorage.getItem(pendingKey(responseRkey))); } catch { return false; } };
  if (isOpen(settings) && !released) for (const response of own) if (isPending(response.rkey)) await log(response.rkey, response.record);

  // The ending someone reached, as the form has it now.
  const shownEnding = (ending: Ending) => endingFor(settings, ending, released);
  const endingOf = (response: FormResponse) => {
    const endings = endingsOf(settings);
    return shownEnding(endings.find((ending) => ending.id === response.outcome?.ending) ?? endings[0]);
  };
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
    linkReports(main);
    main.querySelector('[data-message-title]')!.textContent = title;
    main.querySelector('[data-message-heading]')!.textContent = heading;
    const box = main.querySelector('[data-message-body]')!;
    if (typeof body === 'string') box.innerHTML = paragraphs(body); else box.append(...body);
    const row = main.querySelector('.form-message__actions')!;
    row.after(...more, ...(unlogged ? [notice(pageText('log-pending'))] : []));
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

  const keyFor = (existing?: FormResponse) => draftKey(session.did, did, rkey, existing?.rkey);
  let saveTimer: number | undefined;
  let pending: (() => void) | undefined;
  const flushDraft = () => { window.clearTimeout(saveTimer); pending?.(); pending = undefined; };
  const dropDraft = (existing?: FormResponse) => { window.clearTimeout(saveTimer); pending = undefined; clearDraft(keyFor(existing)); };
  window.addEventListener('pagehide', flushDraft);

  const notice = (text: string, action?: { label: string; run: () => void }) => {
    const line = document.createElement('p');
    line.className = 'form-notice';
    line.setAttribute('role', 'status');
    line.textContent = `${text} `;
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'form-link-button';
      button.textContent = action.label;
      button.addEventListener('click', action.run);
      line.append(button);
    }
    return line;
  };

  // The form itself, filled in with `existing` when editing a response. Answers
  // typed before and not sent come back over it. `carry` keeps what's on the
  // page when the form has to be shown again.
  const showForm = (existing?: FormResponse, carry?: { answers: Map<string, Answer>; note: string; sendCopy?: boolean }) => {
    flushDraft();
    main.replaceChildren();
    const box = document.createElement('div');
    main.append(box);
    let draft = carry ? undefined : readDraft(keyFor(existing));
    // Sent from somewhere else since: the response is newer than the draft.
    if (draft && existing && draft.savedAt <= (Date.parse(existing.updatedAt) || 0)) draft = undefined;
    let initial = carry?.answers ?? existing?.answers;
    if (draft) {
      initial = new Map(draft.answers);
      for (const [id, answer] of existing?.answers || []) if (answer.files) initial.set(id, { question: id, files: answer.files });
    }
    unsent = Boolean(draft || carry);
    mountFill(box, {
      title,
      description,
      items,
      settings,
      imageUrl,
      initial,
      onChange: (answers) => {
        unsent = true;
        window.clearTimeout(saveTimer);
        pending = () => saveDraft(keyFor(existing), answers);
        saveTimer = window.setTimeout(flushDraft, 300);
      },
      linkValues: linkValuesFor(existing),
      banner: banner(profile),
      copy: offer && settings.emailCopy
        ? { ...('email' in offer ? { email: offer.email } : {}), checked: carry?.sendCopy, signIn: () => void allowEmail() }
        : undefined,
      submitLabel: existing ? pageText('save-changes') : settings.submitLabel || pageText('submit'),
      unsavedNote: existing ? pageText('unsaved-earlier') : undefined,
      // An ending that turns people away: there's nothing left to lose.
      onUnsent: () => { unsent = false; },
      onSubmit: async (result, setStatus) => {
        void spelling.flush();
        flushDraft();
        setStatus(pageText('sending'));
        // The page may have been open a long time: the form can have closed or
        // changed since. If it can't be read just now, sending goes ahead.
        let latest: typeof form | undefined;
        try {
          latest = formFrom(await spaces.getQuestions(did, rkey));
        } catch (error) {
          if (error instanceof FormNotFoundError) throw error;
        }
        if (latest && !isOpen(latest.settings)) { use(latest); await checkReleased(); showClosed(true); return; }
        const again = (note: string) => {
          const given = new Map(result.answers);
          for (const [id, list] of result.files) given.set(id, { question: id, files: list.map((f) => (f instanceof File ? { file: f, name: f.name } : f)) });
          showForm(existing, { answers: given, note, sendCopy: result.sendCopy });
        };
        // More people can read the answers than it said when they began.
        if (latest && latest.readers > form.readers) {
          if (maker === pageText('maker')) maker = await loadProfile(did).then(({ handle }) => (handle ? `@${handle}` : maker), () => maker);
          use(latest);
          again(pageText('readers-note'));
          return;
        }
        if (latest && latest.shape !== form.shape) { use(latest); again(pageText('changed-note')); return; }
        // Hiding scores may have been switched on since the page opened: they
        // see the notice about the copy before anything is sent.
        const toldAlready = hidesScores(settings);
        if (latest) use(latest);
        if (!toldAlready && hidesScores(settings)) { again(pageText('changed-note')); return; }
        if (keeping && hidesScores(settings)) await logToken(session, LOG_SEND);
        // What the owner allows may have changed too.
        const allowed = latest?.settings ?? settings;
        if (latest && (existing ? !allowed.allowEdit : allowed.limitOne && own.length > 0)) { use(latest); showAnswered(own[0]); return; }
        const responseRkey = existing?.rkey ?? (allowed.limitOne ? 'self' : createTid());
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
          own = newestFirst(await spaces.ownResponses(did, rkey));
          showAnswered(own.find((r) => r.rkey === responseRkey) ?? own[0]);
          return;
        }
        const stored = { ...record, $type: RESPONSE_COLLECTION };
        await log(responseRkey, stored);
        const saved: FormResponse = { did: session.did, rkey: responseRkey, key: '', createdAt: existing?.createdAt || now, updatedAt: now, answers, record: stored, ...extra };
        own = [saved, ...own.filter((r) => r.rkey !== responseRkey)];
        dropDraft(existing);
        // After it's safely sent: a copy that fails doesn't undo that.
        let copied: string | undefined;
        if (result.sendCopy && allowed.emailCopy && offer && 'email' in offer) {
          try {
            await sendCopy(session, did, rkey, offer.email, copyContent({
              title, items, answers, seen: result.outcome?.seen, scores: result.outcome?.scores, ending: shownEnding(result.ending), settings,
            }));
            copied = pageText('copy-sent', { email: offer.email });
          } catch (error) {
            copied = pageText('copy-failed', { reason: errorMessage(error) });
          }
        }
        showDone(saved, result.ending, copied);
        if (shownEnding(result.ending).confetti) celebrate(settings.look);
      },
    });
    const top = box.querySelector('[data-fill-banner]')!;
    if (hidesScores(settings)) top.append(notice(pageText(keeping ? 'log-notice' : 'hidden-notice')));
    if (settings.closesAt) top.append(notice(pageText('closes-on', { when: when(settings.closesAt) })));
    if (carry) top.append(notice(carry.note));
    if (draft) {
      top.append(notice(pageText(draft.lostFiles ? 'draft-back-files' : 'draft-back'), {
        label: pageText('draft-discard'),
        run: () => { dropDraft(existing); unsent = false; showForm(existing); },
      }));
    }
    if (!existing && !settings.limitOne && own.length) top.append(notice(pageText('answered-before'), { label: pageText('see-earlier'), run: showEarlier }));
    box.querySelector('.form-fill')!.append(pageTemplate('respond-foot'));
    linkReports(box);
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
      if (!await confirmDialog(pageText(keeping && hidesScores(settings) ? 'delete-body-kept' : 'delete-body'), { title: pageText('delete-title'), confirmLabel: pageText('delete-confirm'), danger: true })) return;
      try {
        await spaces.deleteResponse(did, rkey, response.rkey);
      } catch (error) {
        await alertDialog(errorMessage(error), { title: pageText('delete-failed') });
        return;
      }
      own = own.filter((r) => r.rkey !== response.rkey);
      dropDraft(response);
      if (isOpen(settings)) showForm();
      else messageCard(pageText('deleted-heading'), pageText('deleted-closed'));
    },
  });

  const showDone = (response: FormResponse, reached: Ending, copied?: string) => {
    const ending = shownEnding(reached);
    const actions: Array<{ label: string; primary?: boolean; run: () => void | Promise<void> }> = [];
    if (settings.allowEdit && isOpen(settings)) actions.push({ label: pageText('edit-action'), run: () => showForm(response) });
    if (!settings.limitOne && isOpen(settings)) actions.push({ label: pageText('another-action'), primary: true, run: () => showForm() });
    actions.push(deleteAction(response));
    messageCard(endingHeading(ending), [endingBody(ending, imageUrl, answered(response))], actions, copied ? [notice(copied)] : []);
  };

  // One response each: offer to edit it, if the owner allows that.
  const showAnswered = (latest: FormResponse) => messageCard(pageText('already-heading'),
    pageText(settings.allowEdit ? 'already-edit' : 'already-once'),
    settings.allowEdit ? [{ label: pageText('edit-action'), primary: true, run: () => showForm(latest) }, deleteAction(latest)] : [deleteAction(latest)], endingAgain(latest));

  // Someone who has answered more than once can get at each answer.
  const showEarlier = () => {
    flushDraft();
    const list = document.createElement('ul');
    list.className = 'form-earlier';
    for (const response of own) {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = pageText('sent-on', { when: when(response.createdAt) });
      item.append(label);
      const actions = [...(settings.allowEdit && isOpen(settings) ? [{ label: pageText('edit-short'), run: () => showForm(response) }] : []), { label: pageText('delete-short'), run: deleteAction(response).run }];
      for (const action of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button';
        button.textContent = action.label;
        button.addEventListener('click', () => { void action.run(); });
        item.append(button);
      }
      list.append(item);
    }
    messageCard(pageText('earlier-heading'), [list], isOpen(settings) ? [{ label: pageText('back-to-form'), primary: true, run: () => showForm() }] : []);
  };

  // `justNow`: it closed while they were answering.
  const showClosed = (justNow = false) => {
    const mine = own[0];
    const actions = !mine ? [] : !settings.limitOne && own.length > 1 ? [{ label: pageText('see-earlier'), run: showEarlier }] : [deleteAction(mine)];
    messageCard(pageText('closed-heading'), settings.closedMessage || pageText('closed-default'), actions,
      [...(justNow ? [notice(pageText('closed-unsent'))] : []), ...(mine ? endingAgain(mine) : [])]);
  };

  const latest = own[0];
  if (!isOpen(settings)) {
    showClosed();
    return;
  }
  if (latest && settings.limitOne) {
    showAnswered(latest);
    return;
  }
  showForm();
}
