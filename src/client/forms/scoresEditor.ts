import { confirmDialog } from '../dialog.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { LOGIC_MAX, linkName, numberFrom, OTHER, type Score, type ScorePart } from './logic.ts';
import { type FormItem, type FormSettings, hasOptions, isQuestion, newItemId, optionIdsOf } from './model.ts';
import { canScore, itemName, kindOf, type Plan, scoreName, scoreText } from './walk.ts';

// The end of the Logic panel: the form's scores (what answers are worth), and
// the values its link can carry. Like rules, they save as they're changed.

export type ScoresOptions = {
  box: HTMLElement;
  items: () => FormItem[];
  settings: () => FormSettings;
  plan: () => Plan;
  // `structure` when one was added, deleted or renamed: rules and endings name them.
  changed: (structure: boolean) => void;
};
export type ScoresEditor = { render: () => void; open: (score: string) => void };

export function mountScores({ box, items, settings, plan, changed }: ScoresOptions): ScoresEditor {
  box.innerHTML = `
    <section class="form-logic__group">
      <h3>Scores</h3>
      <p class="doc-side__hint">Give answers points or prices, and they add up. Rules can use a score, endings can show it, and so can the form while people answer.</p>
      <p class="doc-side__hint">Don't rely on scores for anything that matters: anyone with the link can read the points and rules, and scores are worked out in their browser, so they can be faked.</p>
      <ol data-scores></ol>
      <p><button type="button" class="form-link-button" data-score-add><i class="fa-solid fa-plus" aria-hidden="true"></i> Add score</button></p>
    </section>
    <section class="form-logic__group">
      <h3>Values from the link</h3>
      <p class="doc-side__hint">Add something like ?source=newsletter to the form's link, and it's saved with each response. Rules can use it, and people see that it's sent. Send makes the links for you.</p>
      <ul class="logic-links" data-links></ul>
      <form class="logic-links__add" data-link-form><input type="text" data-link-new aria-label="Name of a value" placeholder="source" maxlength="40" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="submit" class="button">Add</button></form>
      <p class="logic-problem" data-link-problem role="alert" hidden></p>
    </section>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => box.querySelector<T>(selector)!;
  const scoreList = $('[data-scores]');
  let openId: string | undefined;

  const scores = () => settings().scores ?? [];
  const setScores = (next: Score[]) => { if (next.length) settings().scores = next; else delete settings().scores; };
  const problemOf = (id: string) => plan().problems.filter((problem) => problem.score === id).map(({ message }) => message);

  const summary = (score: Score) => {
    const names = score.parts.flatMap((part) => { const item = items().find(({ id }) => id === part.question); return item ? [`“${itemName(item)}”`] : []; });
    return names.length ? `From ${names.join(', ')}` : 'Counts nothing yet';
  };
  const describe = (li: HTMLElement, score: Score) => {
    li.querySelector('[data-score-name]')!.textContent = scoreName(score);
    li.querySelector('[data-score-about]')!.textContent = summary(score);
    const problems = problemOf(score.id);
    const note = li.querySelector<HTMLElement>('[data-score-problem]')!;
    note.hidden = !problems.length;
    note.querySelector('span')!.textContent = problems.join(' ');
    li.classList.toggle('is-broken', Boolean(problems.length));
    const sample = li.querySelector('[data-score-sample]');
    if (sample) sample.textContent = `Shown like this: ${scoreText(score, 12)}`;
  };
  // Something typed: the words follow, and the fields stay.
  const typed = (score: Score, structure = false) => {
    const li = scoreList.querySelector<HTMLElement>(`[data-score="${score.id}"]`);
    if (li) describe(li, score);
    changed(structure);
  };
  const reshape = (focus: string) => {
    render();
    scoreList.querySelector<HTMLElement>(`.is-open ${focus}`)?.focus();
    changed(true);
  };

  const amount = (label: string, value: string | undefined, placeholder: string, set: (value: string | undefined) => void): HTMLElement => {
    const row = document.createElement('label');
    row.className = 'logic-worth';
    row.innerHTML = '<span></span><input type="text" inputmode="decimal" autocomplete="off">';
    row.querySelector('span')!.textContent = label;
    const input = row.querySelector('input')!;
    input.placeholder = placeholder;
    input.value = value ?? '';
    input.addEventListener('input', () => {
      const text = input.value.trim();
      input.setAttribute('aria-invalid', String(Boolean(text) && numberFrom(text) === undefined));
      set(numberFrom(text) === undefined ? undefined : text);
    });
    return row;
  };

  const partEditor = (score: Score, part: ScorePart): HTMLElement => {
    const all = items();
    const item = all.find(({ id }) => id === part.question);
    const set = document.createElement('fieldset');
    set.className = 'logic-part';
    set.innerHTML = `<legend>${esc(item ? itemName(item) : 'Deleted question')}</legend>
      <button type="button" class="form-icon-button" data-part-drop title="Stop counting it"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
    const drop = set.querySelector('button')!;
    drop.setAttribute('aria-label', `Stop counting ${item ? itemName(item) : 'the deleted question'}`);
    drop.addEventListener('click', () => { score.parts = score.parts.filter((other) => other !== part); reshape('[data-part-add]'); });
    if (!item || !canScore(item)) return set;
    if (hasOptions(item.type)) {
      const worth = (id: () => string, key: string | undefined, label: string) => amount(label, key === undefined ? undefined : part.points?.[key], '0', (value) => {
        const points = { ...part.points };
        if (value === undefined) delete points[id()]; else points[id()] = value;
        part.points = points;
        typed(score);
      });
      (item.options || []).forEach((option, index) => set.append(worth(() => optionIdsOf(item)[index], item.optionIds?.[index], option || `Option ${index + 1}`)));
      if (item.other) set.append(worth(() => OTHER, OTHER, 'Other'));
    } else {
      set.append(amount('Each 1 is worth', part.each, '1', (value) => { if (value === undefined) delete part.each; else part.each = value; typed(score); }));
    }
    const numbers = all.filter((other) => isQuestion(other) && kindOf(other) === 'number' && other.id !== item.id);
    if (numbers.length || part.times) {
      const row = document.createElement('label');
      row.className = 'logic-worth logic-worth--times';
      const known = !part.times || numbers.some(({ id }) => id === part.times);
      row.innerHTML = `<span>Multiply by</span><select data-part-times>${known ? '' : '<option value="" selected>Deleted question</option>'}<option value="-"${part.times ? '' : ' selected'}>Nothing</option>${numbers.map((other) => `<option value="${esc(other.id)}"${other.id === part.times ? ' selected' : ''}>${esc(itemName(other))}</option>`).join('')}</select>`;
      row.querySelector('select')!.addEventListener('change', (event) => {
        const { value } = event.target as HTMLSelectElement;
        if (value === '-') delete part.times; else part.times = value;
        typed(score);
      });
      set.append(row);
    }
    return set;
  };

  const editorOf = (score: Score): HTMLElement => {
    const edit = document.createElement('div');
    edit.className = 'logic-edit';
    edit.innerHTML = `
      <label class="logic-field"><span>Name</span><input type="text" data-score-title maxlength="${LOGIC_MAX.name}" placeholder="Total"></label>
      <div class="logic-around">
        <label class="logic-field"><span>Before the number</span><input type="text" data-score-before maxlength="${LOGIC_MAX.around}" placeholder="$"></label>
        <label class="logic-field"><span>After it</span><input type="text" data-score-after maxlength="${LOGIC_MAX.around}" placeholder="points"></label>
      </div>
      <p class="doc-side__hint" data-score-sample></p>
      <div data-parts></div>
      <select data-part-add aria-label="Count a question"></select>
      <p class="doc-side__hint" data-score-times-note hidden>An empty number counts as 0. One a rule never showed counts as 1.</p>
      <label class="form-switch form-switch--small"><input type="checkbox" data-score-out><span class="form-switch__text"><strong>Show it out of the highest possible</strong><small>Such as 8 out of 10. Not for scores that count or multiply by a number.</small></span></label>
      <div class="logic-edit__foot">
        <button type="button" class="form-icon-button" data-score-delete title="Delete" aria-label="Delete score"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>
        <span class="form-item__spacer"></span><button type="button" class="button" data-score-done>Done</button>
      </div>`;
    const field = <T extends HTMLElement = HTMLInputElement>(selector: string) => edit.querySelector<T>(selector)!;
    const name = field('[data-score-title]');
    name.value = score.name;
    name.addEventListener('input', () => { score.name = name.value; typed(score, true); });
    for (const side of ['before', 'after'] as const) {
      const input = field(`[data-score-${side}]`);
      input.value = score[side] ?? '';
      input.addEventListener('input', () => { if (input.value) score[side] = input.value; else delete score[side]; typed(score); });
    }
    const out = field('[data-score-out]');
    out.checked = Boolean(score.outOf);
    out.addEventListener('change', () => { if (out.checked) score.outOf = true; else delete score.outOf; typed(score); });
    field('[data-parts]').append(...score.parts.map((part) => partEditor(score, part)));
    field('[data-score-times-note]').hidden = !edit.querySelector('[data-part-times]');
    const more = field<HTMLSelectElement>('[data-part-add]');
    const left = items().filter((item) => canScore(item) && !score.parts.some((part) => part.question === item.id));
    more.innerHTML = `<option value="">${left.length ? 'Count a question…' : score.parts.length ? 'Every question it can count is above' : 'Add a choice or number question first'}</option>${left.map((item) => `<option value="${esc(item.id)}">${esc(itemName(item))}</option>`).join('')}`;
    more.disabled = !left.length || score.parts.length >= LOGIC_MAX.parts;
    more.addEventListener('change', () => {
      if (!more.value) return;
      score.parts.push({ question: more.value });
      reshape('.logic-part:last-child input');
    });
    field<HTMLElement>('[data-score-delete]').addEventListener('click', async () => {
      const uses = (settings().logic?.rules ?? []).filter((rule) => rule.when.some((condition) => condition.score === score.id)).length;
      if (uses && !await confirmDialog(`${uses === 1 ? 'One rule asks' : `${uses} rules ask`} about it, and will stop working.`, { title: 'Delete this score?', confirmLabel: 'Delete', danger: true })) return;
      setScores(scores().filter((other) => other !== score));
      // Endings that showed it no longer do.
      for (const ending of settings().endings ?? []) {
        const kept = ending.scores?.filter((id) => id !== score.id);
        if (kept?.length) ending.scores = kept; else delete ending.scores;
      }
      openId = undefined;
      render();
      $('[data-score-add]').focus();
      changed(true);
    });
    field<HTMLElement>('[data-score-done]').addEventListener('click', () => {
      openId = undefined;
      render();
      scoreList.querySelector<HTMLElement>(`[data-score="${score.id}"] button`)?.focus();
    });
    return edit;
  };

  const linkBox = $('[data-links]');
  const problem = $('[data-link-problem]');
  const input = $<HTMLInputElement>('[data-link-new]');
  const setLinks = (next: string[]) => { if (next.length) settings().linkValues = next; else delete settings().linkValues; render(); changed(true); };
  $('[data-link-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    const typedName = input.value.trim();
    const names = settings().linkValues ?? [];
    const name = linkName(typedName);
    problem.hidden = Boolean(name) && !names.includes(name!) && names.length < LOGIC_MAX.links;
    problem.textContent = !typedName ? 'Type a name first, such as source.' : !name ? 'Use letters, numbers, - and _, with no spaces. A few names, such as code and state, are taken by signing in.'
      : names.includes(name) ? 'It\'s in the list already.' : `A link can carry up to ${LOGIC_MAX.links} values.`;
    if (!problem.hidden) return;
    input.value = '';
    setLinks([...names, name!]);
    input.focus();
  });
  input.addEventListener('input', () => { problem.hidden = true; });

  const render = () => {
    scoreList.replaceChildren(...scores().map((score) => {
      const isOpen = score.id === openId;
      const li = document.createElement('li');
      li.className = `logic-rule${isOpen ? ' is-open' : ''}`;
      li.dataset.score = score.id;
      li.innerHTML = `<button type="button" class="logic-rule__text" aria-expanded="${isOpen}"><strong data-score-name></strong><br><span data-score-about></span></button>
        <p class="logic-problem" data-score-problem><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span></span></p>`;
      if (isOpen) li.append(editorOf(score));
      describe(li, score);
      li.querySelector('button')!.addEventListener('click', () => { if (isOpen) { openId = undefined; render(); } else open(score.id); });
      return li;
    }));
    $('[data-score-add]').hidden = scores().length >= LOGIC_MAX.scores;
    linkBox.replaceChildren(...(settings().linkValues ?? []).map((name) => {
      const li = document.createElement('li');
      li.className = 'logic-phrase';
      li.innerHTML = `<span>${esc(name)}</span><button type="button" aria-label="Remove ${esc(name)}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
      li.querySelector('button')!.addEventListener('click', () => { setLinks((settings().linkValues ?? []).filter((other) => other !== name)); input.focus(); });
      return li;
    }));
  };
  const open = (id: string) => {
    openId = id;
    render();
    const li = scoreList.querySelector<HTMLElement>(`[data-score="${CSS.escape(id)}"]`);
    li?.scrollIntoView({ block: 'nearest' });
    li?.querySelector<HTMLElement>('[data-score-title]')?.focus({ preventScroll: true });
  };
  $('[data-score-add]').addEventListener('click', () => {
    const score: Score = { id: newItemId(), name: scores().length ? `Score ${scores().length + 1}` : 'Score', parts: [] };
    setScores([...scores(), score]);
    open(score.id);
    changed(true);
  });
  return { render, open };
}
