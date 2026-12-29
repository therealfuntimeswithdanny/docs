import { confirmDialog } from '../dialog.ts';
import { downloadBlob, safeFileName } from '../sheets/files.ts';
import { responsesCsv } from './csvExport.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { sheetPath } from '../routes.ts';
import { featureOn } from '../features.ts';
import { errorMessage, type DocsStore } from '../store.ts';
import { checkedResponses } from './formLogClient.ts';
import { checkLabel } from './hidden.ts';
import { anonymousStatus } from './guest.ts';
import { ANONYMOUS_NAME, createFormSheet, LinkedSheetMissing, loadProfiles, syncFormSheet, unmatchedNote, whoLabel, type Profile } from './linked.ts';
import {
  allFrom, answerText, hasClosed, isHidden, isOpen, isQuestion, summarize, type AnswerFile, type FormItem, type FormResponse, type FormSettings, type OptionCount,
} from './model.ts';
import { endingCounts, hasRoutes, linkCounts, NOT_SHOWN, outcomesIn, sawQuestion, scoreIn, scoreSummaries, UNLISTED } from './outcomes.ts';
import { sheetLinkFrom } from './sheetLink.ts';
import { blobMime, blobSize } from './spaces.ts';
import { scoreName, scoreText } from './walk.ts';

// The Responses tab: how many people answered, a Summary of every question
// (a bar chart for choices, the answers for text), each response on its own,
// and the linked spreadsheet. Responses are read from the form's response
// space each time the tab opens.

export type ResultsContext = {
  store: DocsStore;
  rkey: string;
  // For a reviewer, who only reads: whoever made the form, and their name.
  reviewing?: { maker: string; name: string };
  state: () => {
    items: FormItem[]; published: boolean; hidden: string[]; sheet: unknown; settings: FormSettings; title: string; folder?: string;
  };
  record: () => Record<string, unknown>;
  setHidden: (hidden: string[]) => void;
  setSheet: (sheet: unknown) => void;
  setAccepting: (accepting: boolean) => void;
  onCount: (count: number | undefined) => void;
  onSend: () => void;
  flush: () => Promise<void>;
};

export type ResultsHandle = { reload: () => void; refreshHeader: () => void };

const TEXT_LIMIT = 25;

const when = (iso: string) => {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const percent = (count: number, total: number) => (total ? Math.round((count / total) * 100) : 0);
const sizeText = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : bytes ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : '');

export function mountResults(panel: HTMLElement, ctx: ResultsContext): ResultsHandle {
  const { store, rkey, reviewing } = ctx;
  const spaces = store.formSpaces();
  panel.innerHTML = `
    <div class="form-card form-results__head">
      <div class="form-results__top">
        <h2 class="form-results__count" data-results-count>Responses</h2>
        <span class="form-results__tools">
          <button type="button" class="form-icon-button" data-results-refresh title="Check for new responses" aria-label="Check for new responses"><i class="fa-solid fa-rotate" aria-hidden="true"></i></button>
          <button type="button" class="button" data-results-csv hidden><i class="fa-solid fa-file-csv" aria-hidden="true"></i> Download CSV</button>
          <span data-results-sheet></span>
        </span>
      </div>
      <label class="form-switch form-results__accepting"><input type="checkbox" data-results-accepting><span class="form-switch__text" data-results-accepting-text>Accepting responses</span></label>
      <p class="form-results__status" data-results-status role="status" aria-live="polite"></p>
      <p class="form-results__warning" data-results-warning role="alert" hidden></p>
      <nav class="form-subtabs" role="tablist" aria-label="Response views">
        <button type="button" role="tab" data-view="summary" aria-selected="true">Summary</button>
        <button type="button" role="tab" data-view="individual" aria-selected="false">Individual</button>
      </nav>
    </div>
    <div data-results-body></div>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const body = $('[data-results-body]');
  const status = $('[data-results-status]');
  const accepting = $<HTMLInputElement>('[data-results-accepting]');
  let view: 'summary' | 'individual' = 'summary';
  let responses: FormResponse[] = [];
  // Accounts whose responses couldn't be read this time.
  let failed: string[] = [];
  let unchecked: string | undefined;
  let unsafe: boolean | undefined;
  let profiles = new Map<string, Profile>();
  // Some may be from people who weren't signed in, and which can't be told now.
  let unsure = false;
  let index = 0;
  let loading = false;
  let loaded = false;

  const visible = () => {
    const hidden = new Set(ctx.state().hidden);
    return responses.filter((r) => !isHidden(hidden, r));
  };

  const refreshHeader = () => {
    const s = ctx.state();
    const open = isOpen(s.settings);
    accepting.checked = open;
    const at = s.settings.closesAt;
    $('[data-results-accepting-text]').textContent = hasClosed(s.settings) ? `Not accepting responses: closed ${when(at!)}`
      : !open ? 'Not accepting responses' : at ? `Accepting responses until ${when(at)}` : 'Accepting responses';
    accepting.closest('label')!.hidden = !s.published || Boolean(reviewing);
    const count = visible().length;
    $('[data-results-count]').textContent = loaded ? plural(count, 'response') : 'Responses';
    const unread = failed.filter((did) => !s.hidden.includes(allFrom(did))).length;
    const warning = $('[data-results-warning]');
    const flagged = visible().filter((r) => r.check === 'changed' || r.check === 'deleted' || r.check === 'late').length;
    const warnings = [
      ...(unread ? [`Responses from ${plural(unread, 'account')} couldn't be read, so they're missing here. Check again in a moment; an account that was closed or suspended stays missing.`] : []),
      ...(unchecked ? [unchecked] : []),
      ...(flagged ? [`${plural(flagged, 'response')} to check: not matching the copy, deleted or sent late. See Individual.`] : []),
    ];
    warning.hidden = !warnings.length;
    warning.textContent = warnings.join(' ');
    $('[data-results-csv]').hidden = !loaded || !count;
    renderSheetButton();
  };
  accepting.addEventListener('change', () => { ctx.setAccepting(accepting.checked); refreshHeader(); });

  // --- The linked spreadsheet ---
  const sheetBox = $('[data-results-sheet]');
  const renderSheetButton = () => {
    const link = sheetLinkFrom(ctx.state().sheet);
    sheetBox.replaceChildren();
    // Linking needs AT Sheets, an alpha feature that may be switched off.
    if (!ctx.state().published || !featureOn('sheets') || reviewing) return;
    const button = document.createElement(link ? 'a' : 'button');
    button.className = 'button';
    if (link) {
      (button as HTMLAnchorElement).href = sheetPath(link.rkey);
      button.innerHTML = '<i class="fa-solid fa-table" aria-hidden="true"></i> View in Sheets';
      button.title = 'Open the linked spreadsheet. New responses are added each time it opens.';
      const unlink = document.createElement('button');
      unlink.type = 'button';
      unlink.className = 'form-icon-button';
      unlink.title = 'Unlink the spreadsheet';
      unlink.setAttribute('aria-label', 'Unlink the spreadsheet');
      unlink.innerHTML = '<i class="fa-solid fa-link-slash" aria-hidden="true"></i>';
      unlink.addEventListener('click', async () => {
        if (!await confirmDialog('It keeps the responses it has, but new ones won\'t be added.', { title: 'Unlink the spreadsheet?', confirmLabel: 'Unlink', danger: true })) return;
        ctx.setSheet(undefined);
        void store.patchSheet(link.rkey, { form: undefined }).catch(() => {});
        renderSheetButton();
      });
      sheetBox.append(button, unlink);
    } else {
      (button as HTMLButtonElement).type = 'button';
      button.innerHTML = '<i class="fa-solid fa-table" aria-hidden="true"></i> Link to Sheets';
      button.title = 'Make a spreadsheet of the responses, kept up to date';
      button.addEventListener('click', () => void linkSheet(button as HTMLButtonElement));
      sheetBox.append(button);
    }
  };
  const linkSheet = async (button: HTMLButtonElement) => {
    button.disabled = true;
    status.textContent = 'Making a spreadsheet…';
    try {
      // Never filled with answers that might have been changed.
      if (unsafe) throw new Error(unchecked);
      await ctx.flush();
      const result = await createFormSheet(store, rkey, ctx.record(), responses);
      ctx.setSheet(result.link);
      await ctx.flush();
      status.innerHTML = `Linked to a new spreadsheet with ${plural(result.added, 'response')}. <a href="${sheetPath(result.link.rkey)}">Open it</a>`;
      renderSheetButton();
    } catch (error) {
      status.textContent = `Couldn't make the spreadsheet: ${errorMessage(error)}`;
      button.disabled = false;
    }
  };
  // Adds new responses to the linked spreadsheet, if there is one.
  const syncSheet = async () => {
    if (reviewing || !sheetLinkFrom(ctx.state().sheet)) return;
    try {
      const result = await syncFormSheet(store, ctx.record(), responses, failed);
      if (result) ctx.setSheet(result.link);
      if (result?.unmatched) status.textContent = unmatchedNote(result.unmatched);
    } catch (error) {
      if (error instanceof LinkedSheetMissing) { ctx.setSheet(undefined); renderSheetButton(); status.textContent = 'The linked spreadsheet was deleted, so it\'s no longer linked.'; }
      else status.textContent = `The linked spreadsheet couldn't be updated: ${errorMessage(error)}`;
    }
  };

  // --- Loading ---
  const load = async () => {
    if (loading) return;
    refreshHeader();
    if (!ctx.state().published) {
      body.innerHTML = `
        <div class="form-card form-empty">
          <i class="fa-regular fa-paper-plane form-empty__icon" aria-hidden="true"></i>
          <h3>No responses yet</h3>
          <p>${reviewing ? `Only ${esc(reviewing.name)} can send this form. Responses show up here once they have.` : 'Send the form to start collecting responses.'}</p>
          <p${reviewing ? ' hidden' : ''}><button type="button" class="button button--primary" data-results-send><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Send</button></p>
        </div>`;
      body.querySelector('[data-results-send]')!.addEventListener('click', ctx.onSend);
      return;
    }
    loading = true;
    status.textContent = loaded ? 'Checking for new responses…' : 'Reading responses…';
    try {
      ({ responses, failed, unchecked, unsafe } = await checkedResponses(spaces, rkey, ctx.record(), reviewing?.maker));
      profiles = await loadProfiles(responses.map((r) => r.did));
      const settings = ctx.state().settings;
      unsure = (settings.requireSignIn === false || Boolean(settings.hadAnonymous)) && !await anonymousStatus();
      loaded = true;
      status.textContent = '';
      ctx.onCount(visible().length);
      index = Math.min(index, Math.max(0, visible().length - 1));
      render();
      // Never filled with answers that might have been changed.
      if (!unsafe) void syncSheet();
    } catch (error) {
      status.textContent = `Responses couldn't load: ${errorMessage(error)}`;
    } finally {
      loading = false;
      refreshHeader();
    }
  };
  $('[data-results-refresh]').addEventListener('click', () => void load());
  $('[data-results-csv]').addEventListener('click', () => {
    const { items, settings, title } = ctx.state();
    const csv = responsesCsv(items, settings, visible(), whoLabel(profiles));
    downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), safeFileName(`${title || 'Untitled form'} (Responses)`, 'csv'));
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((tab) => tab.addEventListener('click', () => {
    view = tab.dataset.view as typeof view;
    panel.querySelectorAll('[data-view]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    render();
  }));

  // --- Rendering ---
  const who = (did: string) => {
    const p = profiles.get(did) || {};
    if (p.anonymous) return { name: ANONYMOUS_NAME, handle: ANONYMOUS_NAME, avatar: undefined };
    return { name: p.displayName || (p.handle ? `@${p.handle}` : did), handle: p.handle ? `@${p.handle}` : did, avatar: p.avatar };
  };

  const fileLink = (response: FormResponse, file: AnswerFile, i: number) => {
    const a = document.createElement('a');
    a.className = 'form-file-link';
    a.href = '#';
    const name = file.name || `File ${i + 1}`;
    const size = sizeText(blobSize(file.file));
    a.innerHTML = `<i class="fa-solid ${blobMime(file.file).startsWith('image/') ? 'fa-file-image' : blobMime(file.file).startsWith('video/') ? 'fa-file-video' : 'fa-file'}" aria-hidden="true"></i><span></span>${size ? `<small>${esc(size)}</small>` : ''}`;
    a.querySelector('span')!.textContent = name;
    a.addEventListener('click', (event) => {
      event.preventDefault();
      a.classList.add('is-loading');
      void spaces.responseFileUrl(rkey, response.did, file.file, reviewing?.maker).then((url) => {
        a.classList.remove('is-loading');
        if (!url) { status.textContent = `“${name}” couldn't be downloaded.`; return; }
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
      });
    });
    return a;
  };

  // A horizontal bar per option: one series, so one color and no legend;
  // the option is named on the left and its count sits at the bar's tip.
  const barChart = (label: string, summary: { answered: number; counts: OptionCount[] }) => {
    const max = Math.max(1, ...summary.counts.map((c) => c.count));
    const chart = document.createElement('div');
    chart.className = 'form-bars';
    chart.setAttribute('role', 'table');
    chart.setAttribute('aria-label', label);
    for (const option of summary.counts) {
      const row = document.createElement('div');
      row.className = 'form-bars__row';
      row.setAttribute('role', 'row');
      const share = percent(option.count, summary.answered);
      row.title = `${option.label}: ${plural(option.count, 'response')} (${share}%)`;
      row.innerHTML = `
        <span class="form-bars__label" role="rowheader">${option.other ? `<em>${esc(option.label)}</em>` : esc(option.label)}${option.former ? ' <em>(removed option)</em>' : ''}</span>
        <span class="form-bars__track" role="cell" aria-label="${option.count} (${share}%)">
          <span class="form-bars__bar" style="--bar-width:${(option.count / max) * 100}%"></span>
          <span class="form-bars__value">${option.count}</span>
        </span>`;
      chart.append(row);
    }
    return chart;
  };

  const answerList = (values: string[]) => {
    const ul = document.createElement('ul');
    ul.className = 'form-answers';
    const show = (limit: number) => {
      ul.replaceChildren(...values.slice(0, limit).map((value) => {
        const li = document.createElement('li');
        li.textContent = value;
        return li;
      }));
      if (values.length > limit) {
        const more = document.createElement('li');
        more.className = 'form-answers__more';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'form-link-button';
        button.textContent = `Show all ${values.length}`;
        button.addEventListener('click', () => show(values.length));
        more.append(button);
        ul.append(more);
      }
    };
    show(TEXT_LIMIT);
    return ul;
  };

  const renderSummary = (shown: FormResponse[]) => {
    const { items, settings } = ctx.state();
    const reached = endingCounts(settings, shown);
    if (reached) {
      const card = document.createElement('section');
      card.className = 'form-card form-summary';
      card.dataset.resultsEndings = '';
      card.innerHTML = `<h3 class="form-summary__title">Endings</h3><p class="form-summary__meta">Where ${plural(reached.answered, 'response')} finished</p>`;
      card.append(barChart('Endings people reached', reached));
      body.append(card);
    }
    const unlisted = shown.filter((response) => response.unlisted).length;
    for (const { score, count, average, lowest, highest } of scoreSummaries(settings, shown)) {
      const card = document.createElement('section');
      card.className = 'form-card form-summary';
      card.dataset.resultsScore = score.id;
      const plain = { ...score, outOf: false };
      card.innerHTML = `<h3 class="form-summary__title">${esc(scoreName(score))}</h3><p class="form-summary__meta">${plural(count, 'response')}</p>
        <dl class="form-stats">${[['Average', average], ['Lowest', lowest], ['Highest', highest]].map(([name, value]) => `<div><dt>${name}</dt><dd>${esc(scoreText(plain, value as number))}</dd></div>`).join('')}</dl>${unlisted ? `<p class="form-summary__meta" data-results-unlisted>${plural(unlisted, 'response')} ${unlisted === 1 ? 'has' : 'have'} an answer that isn’t one of the choices, which counts as nothing.</p>` : ''}`;
      body.append(card);
    }
    for (const name of settings.linkValues || []) {
      const counts = linkCounts(name, shown);
      if (!counts) continue;
      const card = document.createElement('section');
      card.className = 'form-card form-summary';
      card.dataset.resultsLink = name;
      card.innerHTML = `<h3 class="form-summary__title">${esc(name)}</h3><p class="form-summary__meta">From the link, in ${plural(counts.answered, 'response')}</p>`;
      card.append(barChart(`Values of ${name}`, { ...counts, answered: shown.length }));
      body.append(card);
    }
    for (const item of items) {
      if (!isQuestion(item)) continue;
      const card = document.createElement('section');
      card.className = 'form-card form-summary';
      const summary = summarize(item, shown);
      card.innerHTML = `<h3 class="form-summary__title">${esc(item.title || 'Untitled question')}</h3><p class="form-summary__meta">${plural(summary.answered, 'response')}</p>`;
      // Logic can keep a question from people, who then couldn't have answered.
      const saw = shown.filter((response) => sawQuestion(response, item.id)).length;
      const unseen = shown.length - saw;
      if (unseen) card.querySelector('.form-summary__meta')!.textContent = `${saw ? `${summary.answered} of ${saw} who saw it answered · n` : 'N'}ot shown to ${unseen === 1 ? '1 person' : `${unseen} people`}`;
      if (!summary.answered) {
        const none = document.createElement('p');
        none.className = 'form-summary__none';
        none.textContent = saw ? 'No responses yet for this question.' : 'Nobody has seen this question yet.';
        card.append(none);
      } else if (summary.kind === 'options') {
        card.append(barChart(`Answers to “${item.title || 'Untitled question'}”`, summary));
        if (summary.others.length) {
          const heading = document.createElement('h4');
          heading.className = 'form-summary__subhead';
          heading.textContent = '“Other” answers';
          card.append(heading, answerList(summary.others));
        }
      } else if (summary.kind === 'text') {
        card.append(answerList(summary.values));
      } else {
        const ul = document.createElement('ul');
        ul.className = 'form-answers form-answers--files';
        summary.files.forEach(({ response, file }, i) => {
          const li = document.createElement('li');
          li.append(fileLink(response, file, i));
          const by = document.createElement('small');
          by.textContent = ` from ${who(response.did).handle}`;
          li.append(by);
          ul.append(li);
        });
        card.append(ul);
      }
      body.append(card);
    }
  };

  const renderIndividual = (shown: FormResponse[]) => {
    const response = shown[index];
    const pager = document.createElement('div');
    pager.className = 'form-card form-pager';
    pager.innerHTML = `
      <button type="button" class="form-icon-button" data-prev aria-label="Previous response"${index === 0 ? ' disabled' : ''}><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
      <span><strong>${index + 1}</strong> of ${shown.length}</span>
      <button type="button" class="form-icon-button" data-next aria-label="Next response"${index >= shown.length - 1 ? ' disabled' : ''}><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      <span class="form-item__spacer"></span>
      <button type="button" class="button button--danger" data-hide><i class="fa-regular fa-trash-can" aria-hidden="true"></i> Remove</button>
      <button type="button" class="button button--danger" data-hide-account><i class="fa-solid fa-user-slash" aria-hidden="true"></i> Remove all from this account</button>`;
    pager.querySelector('[data-prev]')!.addEventListener('click', () => { index -= 1; render(); });
    pager.querySelector('[data-next]')!.addEventListener('click', () => { index += 1; render(); });
    const remove = (key: string) => {
      ctx.setHidden([...ctx.state().hidden, key]);
      ctx.onCount(visible().length);
      index = Math.min(index, Math.max(0, visible().length - 1));
      render();
      refreshHeader();
    };
    if (reviewing) pager.querySelectorAll<HTMLElement>('.button--danger').forEach((button) => { button.hidden = true; });
    // One account holds everyone's who didn't sign in.
    const anonymous = profiles.get(response.did)?.anonymous;
    if (anonymous || unsure) pager.querySelector<HTMLElement>('[data-hide-account]')!.hidden = true;
    pager.querySelector('[data-hide]')!.addEventListener('click', async () => {
      if (!await confirmDialog(`It won't show here or be added to a linked spreadsheet, until you restore it. ${anonymous ? 'It was sent without signing in, so AT Forms keeps it until you delete the form.' : 'It stays on the account of the person who answered, and only they can change it there.'}`, { title: 'Remove this response?', confirmLabel: 'Remove', danger: true })) return;
      remove(response.key);
    });
    pager.querySelector('[data-hide-account]')!.addEventListener('click', async () => {
      if (!await confirmDialog(`Everything ${who(response.did).handle} has sent, and anything they send to this form later, stays out of here and out of a linked spreadsheet, until you restore them. Rows already in a spreadsheet stay there.`, { title: 'Remove all from this account?', confirmLabel: 'Remove all', danger: true })) return;
      remove(allFrom(response.did));
    });
    body.append(pager);

    const person = who(response.did);
    const { items, settings } = ctx.state();
    const outcomes = outcomesIn(items, settings);
    const extras = [
      ...(settings.scores || []).flatMap((score) => { const got = scoreIn(response, score); return got ? [[scoreName(score), scoreText(score, got.value, got.max)]] : []; }),
      ...(response.linkValues || []).map(({ name, value }) => [name, value]),
    ];
    const head = document.createElement('div');
    head.className = 'form-card form-person';
    const edited = (Date.parse(response.updatedAt) || 0) - (Date.parse(response.createdAt) || 0) > 60_000;
    head.innerHTML = `
      ${person.avatar ? `<img src="${esc(person.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>'}
      <span><strong>${esc(person.name)}</strong>${person.name !== person.handle ? ` <span class="form-person__handle">${esc(person.handle)}</span>` : ''}<br>
      <small>Submitted ${esc(when(response.createdAt))}${edited ? ` · edited ${esc(when(response.updatedAt))}` : ''}</small>${response.check ? `<br><small data-results-check>${esc(checkLabel(response.check, isOpen(settings)))}${(response.sends ?? 0) > 1 ? ` · sent ${response.sends} times` : ''}${response.unlisted ? ` · ${UNLISTED}` : ''}</small>` : ''}${hasRoutes(settings, [response]) ? `<br><small data-results-path>${esc(outcomes.path(response))} · ${esc(outcomes.ending(response))}</small>` : ''}${extras.length ? `<br><small data-results-extras>${extras.map(([name, value]) => `${esc(name)}: ${esc(value)}`).join(' · ')}</small>` : ''}</span>`;
    body.append(head);

    for (const item of items) {
      if (!isQuestion(item)) continue;
      const card = document.createElement('section');
      card.className = 'form-card form-summary';
      const answer = response.answers.get(item.id);
      card.innerHTML = `<h3 class="form-summary__title">${esc(item.title || 'Untitled question')}</h3>`;
      if (item.type === 'file' && answer?.files?.length) {
        const ul = document.createElement('ul');
        ul.className = 'form-answers form-answers--files';
        answer.files.forEach((file, i) => { const li = document.createElement('li'); li.append(fileLink(response, file, i)); ul.append(li); });
        card.append(ul);
      } else {
        const text = answerText(item, answer);
        const p = document.createElement('p');
        p.className = text ? 'form-answer' : 'form-summary__none';
        p.textContent = text || (sawQuestion(response, item.id) ? 'No answer' : NOT_SHOWN);
        card.append(p);
      }
      body.append(card);
    }
  };

  // What the owner removed, to bring back. Kept shut until asked for.
  let removedOpen = false;
  const removedList = () => {
    const hidden = ctx.state().hidden;
    const entries = hidden.flatMap((key) => {
      if (key.endsWith(' *')) return [{ key, label: `Everything from ${who(key.slice(0, -2)).handle}` }];
      const response = responses.find((r) => r.key === key);
      // Deleted by its author since: there's nothing to bring back.
      return response ? [{ key, label: `${who(response.did).handle}, sent ${when(response.createdAt)}` }] : [];
    });
    if (!entries.length || reviewing) return;
    const card = document.createElement('details');
    card.className = 'form-card form-removed';
    card.open = removedOpen;
    card.addEventListener('toggle', () => { removedOpen = card.open; });
    card.innerHTML = `<summary>Removed (${entries.length})</summary><ul></ul>`;
    for (const { key, label } of entries) {
      const item = document.createElement('li');
      item.innerHTML = '<span></span><button type="button" class="button">Restore</button>';
      item.querySelector('span')!.textContent = label;
      item.querySelector('button')!.addEventListener('click', () => {
        ctx.setHidden(ctx.state().hidden.filter((entry) => entry !== key));
        ctx.onCount(visible().length);
        render();
        refreshHeader();
        void ctx.flush().then(syncSheet, () => {});
      });
      card.querySelector('ul')!.append(item);
    }
    body.append(card);
  };

  const render = () => {
    body.replaceChildren();
    if (!loaded) return;
    const shown = visible();
    if (!shown.length) {
      body.innerHTML = `
        <div class="form-card form-empty">
          <i class="fa-regular fa-hourglass form-empty__icon" aria-hidden="true"></i>
          <h3>Waiting for responses</h3>
          <p>Responses show up here when people answer. Check again with the <i class="fa-solid fa-rotate" aria-label="refresh"></i> button.</p>
          <p><button type="button" class="button" data-results-send><i class="fa-solid fa-link" aria-hidden="true"></i> Get the link</button></p>
        </div>`;
      body.querySelector('[data-results-send]')!.addEventListener('click', ctx.onSend);
      removedList();
      return;
    }
    if (view === 'summary') renderSummary(shown); else renderIndividual(shown);
    removedList();
  };

  void load();
  return { reload: () => void load(), refreshHeader };
}
