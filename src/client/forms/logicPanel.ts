import { draftEscapeHtml as esc } from '../html.ts';
import { type Action, type Condition, DEFAULT_ENDING, LOGIC_MAX, type Op, OTHER, type Rule } from './logic.ts';
import { type FormItem, type FormSettings, isQuestion, newItemId, optionIdsOf } from './model.ts';
import { mountScores } from './scoresEditor.ts';
import {
  endingName, itemName, type Kind, kindOf, LINK_OPS, linkOpText, logicPages, needsValue, opsFor, opText, pageName, type Plan, planOf, questionsAsked, ruleText,
  SCORE_OPS, scoreName, TODAY,
} from './walk.ts';

// The Logic panel, beside the Questions tab: every rule in the form in words,
// one open at a time to change it, then its scores and the values its link can
// carry (scoresEditor.ts). Rules save as they're changed, like
// everything else in the editor, and an unfinished one does nothing until it's
// finished (see walk.ts).

export type LogicPanelOptions = {
  panel: HTMLElement;
  items: () => FormItem[];
  settings: () => FormSettings;
  // A rule changed: save it, and show it on the questions. `scores` when the
  // form's scores did, which its endings and score items name.
  changed: (scores?: boolean) => void;
  // Makes an ending, and returns its id.
  newEnding: () => string | undefined;
  onClose: () => void;
};
export type LogicPanel = {
  // Shows the form as it is now, after its questions changed.
  refresh: () => void;
  // Starts a rule, about a question if one is given.
  start: (question?: string) => void;
  open: (rule: string) => void;
  openScore: (score: string) => void;
  // Forgets a rule that was started and never touched.
  tidy: () => void;
};

const GROUPS: Array<{ title: string; note: string; actions: Action[] }> = [
  { title: 'Where to go', note: 'Checked when someone presses Next. The first rule that fits is used.', actions: ['go'] },
  { title: 'Which ending', note: 'Checked when someone finishes the form. The first rule that fits is used.', actions: ['ending'] },
  { title: 'Questions', note: 'Applied while people answer. A question with a “show” rule is hidden until the rule fits.', actions: ['show', 'hide', 'require'] },
];
const ACTION_LABELS: Array<[Action, string]> = [
  ['go', 'Go to a page, or finish'], ['ending', 'Choose the ending for later'], ['show', 'Show'], ['hide', 'Hide'], ['require', 'Require an answer to'],
];
const NEW_ENDING = '+ending';

export function mountLogicPanel({ panel, items, settings, changed, newEnding, onClose }: LogicPanelOptions): LogicPanel {
  panel.setAttribute('aria-labelledby', 'form-logic-title');
  panel.innerHTML = `
    <div class="doc-side__header"><h2 id="form-logic-title">Logic</h2>
      <button type="button" class="doc-bar__icon" data-logic-close title="Close" aria-label="Close logic"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
    <p class="doc-side__hint">Rules change what people see, depending on what they answer. Anyone with the form's link could look them up, so don't keep secrets in them.</p>
    <p class="form-logic__add"><button type="button" class="button button--primary" data-logic-add><i class="fa-solid fa-plus" aria-hidden="true"></i> Add rule</button></p>
    <div data-logic-list></div>
    <div data-logic-scores></div>`;
  const listBox = panel.querySelector<HTMLElement>('[data-logic-list]')!;
  panel.querySelector('[data-logic-close]')!.addEventListener('click', onClose);
  panel.querySelector('[data-logic-add]')!.addEventListener('click', () => start());

  let openId: string | undefined;
  // A rule just started, as it was then. Nobody else has it until something in
  // it is chosen.
  let fresh: { id: string; as: string; rule: Rule } | undefined;
  let plan: Plan = planOf({ items: items(), settings: settings() });

  const rules = () => settings().logic?.rules ?? [];
  const setRules = (next: Rule[]) => {
    const logic = settings().logic;
    settings().logic = { rules: next, after: logic?.after ?? [] };
  };
  const problemOf = (id: string) => plan.problems.find((problem) => problem.rule === id)?.message;

  const tidy = () => {
    if (!fresh) return;
    const { id, as } = fresh;
    fresh = undefined;
    const rule = rules().find((entry) => entry.id === id);
    if (rule && JSON.stringify(rule) === as) setRules(rules().filter((entry) => entry !== rule));
  };

  // --- Changing a rule ---
  const conditionFor = (item: FormItem | undefined): Condition => ({ ...(item ? { question: item.id } : {}), op: item ? opsFor(item)[0] : 'answered' });
  // What a condition can be about has a letter for its kind before its id.
  const subjectOf = ({ question, score, link }: Condition) => (score ? `s:${score}` : link ? `l:${link}` : question ? `q:${question}` : '');
  const conditionAbout = (subject: string): Condition => {
    const id = subject.slice(2);
    if (subject.startsWith('s:')) return { score: id, op: 'gte' };
    return subject.startsWith('l:') ? { link: id, op: 'is' } : conditionFor(items().find((item) => item.id === id));
  };

  // Something typed: the words and the warning follow, and the fields stay.
  const typed = () => {
    plan = planOf({ items: items(), settings: settings() });
    for (const li of listBox.querySelectorAll<HTMLElement>('[data-rule]')) {
      const rule = rules().find((entry) => entry.id === li.dataset.rule);
      if (rule) describe(li, rule);
    }
    changed();
  };
  const describe = (li: HTMLElement, rule: Rule) => {
    li.querySelector('[data-rule-text]')!.textContent = ruleText(rule, plan);
    const problem = problemOf(rule.id);
    const note = li.querySelector<HTMLElement>('[data-rule-problem]')!;
    note.hidden = !problem;
    note.querySelector('span')!.textContent = problem ?? '';
    li.classList.toggle('is-broken', Boolean(problem));
  };
  // Something chosen that changes which fields there are.
  const reshape = (focus: string) => {
    render();
    listBox.querySelector<HTMLElement>(`.logic-rule.is-open ${focus}`)?.focus();
    changed();
  };

  const select = (label: string, name: string, options: string, value: string) =>
    `<select data-logic-${name} aria-label="${esc(label)}">${options}</select>`.replace(`value="${esc(value)}"`, (match) => `${match} selected`);
  const option = (value: string, text: string, disabled = false) => `<option value="${esc(value)}"${disabled ? ' disabled' : ''}>${esc(text)}</option>`;

  const valueFields = (kind: Kind, value: string | undefined, which: 'value' | 'to') => {
    const label = which === 'to' ? 'And' : 'Value';
    if (kind === 'number') return `<input type="text" inputmode="decimal" data-logic-${which} aria-label="${label}" placeholder="Number" value="${esc(value ?? '')}">`;
    if (kind === 'time') return `<input type="time" data-logic-${which} aria-label="${label}" value="${esc(value ?? '')}">`;
    const relative = value?.match(TODAY);
    const mode = !relative ? 'date' : !relative[2] ? 'today' : relative[1] === '-' ? 'ago' : 'ahead';
    return `<span class="logic-date" data-logic-date="${which}">
      ${select(`${label}: kind of date`, 'date-mode', option('date', 'a date') + option('today', 'today') + option('ahead', 'days from today') + option('ago', 'days ago'), mode)}
      ${mode === 'date' ? `<input type="date" data-logic-${which} aria-label="${label}" value="${esc(value ?? '')}">` : ''}
      ${mode === 'ahead' || mode === 'ago' ? `<input type="number" min="1" max="99999" step="1" data-logic-days aria-label="Days" value="${esc(relative![2])}">` : ''}
    </span>`;
  };

  const conditionRow = (rule: Rule, condition: Condition, index: number): HTMLElement => {
    const row = document.createElement('fieldset');
    row.className = 'logic-condition';
    row.dataset.condition = String(index);
    const item = items().find((entry) => entry.id === condition.question && isQuestion(entry));
    const questions = logicPages(items()).map((page) => {
      const asked = page.items.filter(isQuestion);
      return asked.length ? `<optgroup label="${esc(pageName(page))}">${asked.map((entry) => option(`q:${entry.id}`, itemName(entry))).join('')}</optgroup>` : '';
    }).join('');
    const others = (label: string, options: string[]) => (options.length ? `<optgroup label="${label}">${options.join('')}</optgroup>` : '');
    const subjects = questions + others('Scores', plan.scores.map((score) => option(`s:${score.id}`, scoreName(score)))) + others('From the link', plan.links.map((name) => option(`l:${name}`, name)));
    const score = plan.scores.some(({ id }) => id === condition.score);
    const link = condition.link !== undefined && plan.links.includes(condition.link);
    const found = Boolean(item) || score || link;
    const missing = condition.score ? 'Deleted score' : condition.link ? `${condition.link} (removed)` : condition.question ? 'Deleted question' : 'Choose a question';
    const ops = item ? opsFor(item) : score ? SCORE_OPS.filter((op) => op !== 'top' || plan.scores.length > 1 || condition.op === 'top') : link ? LINK_OPS : [];
    const known = ops.includes(condition.op);
    row.innerHTML = `<legend class="visually-hidden">Condition ${index + 1}</legend>
      <div class="logic-condition__head"><span class="logic-condition__word">${index === 0 ? 'If' : rule.match === 'any' ? 'or' : 'and'}</span>
        ${select('Question', 'question', `${found ? '' : `<option value="" selected>${esc(missing)}</option>`}${subjects}`, found ? subjectOf(condition) : '-')}
        <button type="button" class="form-icon-button" data-logic-drop title="Remove condition" aria-label="Remove condition ${index + 1}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      ${found ? select('Condition', 'op', `${known ? '' : '<option value="" selected>Choose a condition</option>'}${ops.map((op) => option(op, link ? linkOpText(op) : opText(op, item))).join('')}`, known ? condition.op : '-') : ''}
      <div data-logic-values></div>`;

    row.querySelector<HTMLSelectElement>('[data-logic-question]')!.addEventListener('change', (event) => {
      rule.when[index] = conditionAbout((event.target as HTMLSelectElement).value);
      reshape(`[data-condition="${index}"] [data-logic-question]`);
    });
    row.querySelector<HTMLSelectElement>('[data-logic-op]')?.addEventListener('change', (event) => {
      const { question, score: about, link: carried, options, text, value } = condition;
      const op = (event.target as HTMLSelectElement).value as Op;
      // What was chosen stays when the new condition can use it.
      rule.when[index] = { ...(about ? { score: about } : carried ? { link: carried } : { question }), op, ...(options ? { options } : {}), ...(text ? { text } : {}), ...(value !== undefined ? { value } : {}) };
      reshape(`[data-condition="${index}"] [data-logic-op]`);
    });
    row.querySelector('[data-logic-drop]')!.addEventListener('click', () => {
      rule.when.splice(index, 1);
      reshape(rule.when.length ? `[data-condition="${Math.max(0, index - 1)}"] [data-logic-question]` : '[data-logic-more]');
    });
    if (found && known && needsValue(condition.op)) wireValues(row.querySelector<HTMLElement>('[data-logic-values]')!, condition, item, index);
    return row;
  };

  const wireValues = (box: HTMLElement, condition: Condition, item: FormItem | undefined, index: number) => {
    const kind = item ? kindOf(item) : condition.score ? 'number' : 'text';
    if (item && kind === 'options') {
      box.className = 'logic-options';
      const entries = [...(item.options || []).map((name, i) => ({ name, id: item.optionIds?.[i], i })), ...(item.other ? [{ name: 'Other', id: OTHER, i: -1 }] : [])];
      for (const { name, id, i } of entries) {
        const label = document.createElement('label');
        label.innerHTML = '<input type="checkbox"> <span></span>';
        label.querySelector('span')!.textContent = name || `Option ${i + 1}`;
        const check = label.querySelector('input')!;
        check.checked = id !== undefined && Boolean(condition.options?.includes(id));
        check.addEventListener('change', () => {
          const key = i < 0 ? OTHER : optionIdsOf(item)[i];
          const known = new Set([...optionIdsOf(item), OTHER]);
          const rest = (condition.options || []).filter((entry) => entry !== key && known.has(entry));
          condition.options = check.checked ? [...rest, key] : rest;
          typed();
        });
        box.append(label);
      }
      return;
    }
    if (kind === 'text') {
      box.className = 'logic-phrases';
      const show = () => {
        box.replaceChildren(...(condition.text || []).map((phrase, at) => {
          const tag = document.createElement('span');
          tag.className = 'logic-phrase';
          tag.innerHTML = '<span></span><button type="button"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';
          tag.querySelector('span')!.textContent = phrase;
          const remove = tag.querySelector('button')!;
          remove.setAttribute('aria-label', `Remove “${phrase}”`);
          remove.addEventListener('click', () => { condition.text = condition.text!.filter((_entry, i) => i !== at); show(); typed(); box.querySelector('input')!.focus(); });
          return tag;
        }));
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = LOGIC_MAX.phrase;
        input.placeholder = condition.text?.length ? 'or…' : 'Word or phrase';
        input.setAttribute('aria-label', 'Add a word or phrase');
        input.dataset.logicPhrase = '';
        const add = () => {
          const phrase = input.value.trim();
          input.value = '';
          if (!phrase || condition.text?.includes(phrase) || (condition.text?.length ?? 0) >= LOGIC_MAX.phrases) return false;
          condition.text = [...(condition.text || []), phrase];
          return true;
        };
        input.addEventListener('keydown', (event) => {
          if (event.isComposing) return;
          if (event.key === 'Enter') { event.preventDefault(); if (add()) { show(); typed(); box.querySelector('input')!.focus(); } }
          else if (event.key === 'Backspace' && !input.value && condition.text?.length) { condition.text = condition.text.slice(0, -1); show(); typed(); box.querySelector('input')!.focus(); }
        });
        // Leaving the field keeps what was typed. The tag is drawn once focus
        // has moved, so a click on something below still lands on it.
        input.addEventListener('blur', () => { if (add()) window.setTimeout(() => { if (box.isConnected) show(); typed(); }, 150); });
        box.append(input);
      };
      show();
      const hint = document.createElement('p');
      hint.className = 'doc-side__hint';
      hint.textContent = 'Press Enter after each one. Any of them counts. Capitals, accents and punctuation don’t matter, and only whole words match.';
      box.after(hint);
      return;
    }
    box.className = 'logic-values';
    box.innerHTML = `${valueFields(kind, condition.value, 'value')}${condition.op === 'between' ? `<span>and</span>${valueFields(kind, condition.to, 'to')}` : ''}`;
    for (const which of ['value', 'to'] as const) {
      const set = (value: string) => { if (value) condition[which] = value; else delete condition[which]; };
      const area = kind === 'date' ? box.querySelector<HTMLElement>(`[data-logic-date="${which}"]`) : box;
      area?.querySelector<HTMLInputElement>(`[data-logic-${which}]`)?.addEventListener('input', (event) => { set((event.target as HTMLInputElement).value.trim()); typed(); });
      area?.querySelector<HTMLSelectElement>('[data-logic-date-mode]')?.addEventListener('change', (event) => {
        const mode = (event.target as HTMLSelectElement).value;
        set(mode === 'today' ? 'today' : mode === 'ahead' ? 'today+7' : mode === 'ago' ? 'today-7' : '');
        reshape(`[data-condition="${index}"] [data-logic-date="${which}"] [data-logic-date-mode]`);
      });
      area?.querySelector<HTMLInputElement>('[data-logic-days]')?.addEventListener('input', (event) => {
        const days = Number((event.target as HTMLInputElement).value);
        const sign = condition[which]?.startsWith('today-') ? '-' : '+';
        if (Number.isInteger(days) && days >= 1 && days <= 99999) { condition[which] = `today${sign}${days}`; typed(); }
      });
    }
  };

  // Where a rule can lead: the pages after its last question, and the endings.
  const targetFields = (rule: Rule): string => {
    const pages = logicPages(items());
    if (rule.then === 'ending') {
      const known = plan.endings.some((ending) => ending.id === rule.ending);
      return select('Ending', 'target', `${known ? '' : `<option value="" selected>${rule.ending ? 'Deleted ending' : 'Choose an ending'}</option>`}${plan.endings.map((ending) => option(`e:${ending.id}`, endingName(plan.endings, ending.id))).join('')}${option(NEW_ENDING, 'New ending…')}`, `e:${rule.ending}`);
    }
    const last = Math.max(0, ...questionsAsked(rule, plan.scores).map((id) => pages.findIndex((page) => page.items.some((item) => item.id === id))));
    const value = rule.ending !== undefined ? `e:${rule.ending}` : `p:${rule.page}`;
    const known = rule.ending !== undefined ? plan.endings.some((ending) => ending.id === rule.ending) : pages.some((page) => page.id === rule.page);
    const chosen = rule.page ?? rule.ending;
    return select('Where to go', 'target', `${known ? '' : `<option value="" selected>${chosen ? 'Deleted' : 'Choose where'}</option>`}
      <optgroup label="Pages">${pages.map((page, index) => (index === 0 ? '' : option(`p:${page.id}`, pageName(page), index <= last))).join('')}</optgroup>
      <optgroup label="Finish">${option(`e:${DEFAULT_ENDING}`, 'Finish the form')}${plan.endings.slice(1).map((ending) => option(`e:${ending.id}`, `Finish with “${endingName(plan.endings, ending.id)}”`)).join('')}${option(NEW_ENDING, 'Finish with a new ending…')}</optgroup>`, value);
  };

  const itemChoices = (rule: Rule): HTMLElement => {
    const box = document.createElement('div');
    box.className = 'logic-items';
    const all = items();
    const pages = logicPages(all);
    const asked = questionsAsked(rule, plan.scores);
    const order = (id: string) => all.findIndex((item) => item.id === id);
    const pageAt = (id: string) => pages.findIndex((page) => page.items.some((item) => item.id === id));
    // Only what comes after the questions it asks about can change.
    const allowed = (item: FormItem) => !asked.includes(item.id) && (rule.then === 'require'
      ? isQuestion(item) && asked.every((id) => pageAt(id) <= pageAt(item.id))
      : asked.every((id) => order(id) < order(item.id)));
    const picked = new Set(rule.items || []);
    const boxes: Array<() => void> = [];
    const apply = () => { rule.items = all.filter((item) => picked.has(item.id)).map((item) => item.id); boxes.forEach((sync) => sync()); typed(); };
    const line = (text: string, className: string, ids: string[]) => {
      const label = document.createElement('label');
      label.className = className;
      label.innerHTML = '<input type="checkbox"> <span></span>';
      label.querySelector('span')!.textContent = text;
      const check = label.querySelector('input')!;
      const sync = () => {
        const count = ids.filter((id) => picked.has(id)).length;
        check.checked = count === ids.length;
        check.indeterminate = count > 0 && count < ids.length;
      };
      sync();
      boxes.push(sync);
      check.addEventListener('change', () => { for (const id of ids) if (check.checked) picked.add(id); else picked.delete(id); apply(); });
      box.append(label);
    };
    for (const page of pages) {
      const choices = page.items.filter((item) => allowed(item) || picked.has(item.id));
      if (!choices.length) continue;
      if (pages.length > 1) line(`Everything on ${pageName(page)}`, 'logic-items__page', choices.map((item) => item.id));
      for (const item of choices) line(itemName(item), 'logic-items__item', [item.id]);
    }
    if (!box.children.length) {
      const none = document.createElement('p');
      none.className = 'doc-side__hint';
      none.textContent = asked.length ? 'Nothing comes after the question this rule asks about. Add or move a question below it.' : 'Choose a question to ask about first.';
      box.append(none);
    }
    return box;
  };

  const editorOf = (rule: Rule): HTMLElement => {
    const box = document.createElement('div');
    box.className = 'logic-edit';
    if (rule.when.length > 1) {
      const match = document.createElement('label');
      match.className = 'logic-edit__match';
      match.innerHTML = `When ${select('How many have to be true', 'match', option('all', 'all') + option('any', 'any'), rule.match)} of these are true`;
      match.querySelector('select')!.addEventListener('change', (event) => { rule.match = (event.target as HTMLSelectElement).value === 'any' ? 'any' : 'all'; reshape('[data-logic-match]'); });
      box.append(match);
    }
    box.append(...rule.when.map((condition, index) => conditionRow(rule, condition, index)));
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'form-link-button';
    more.dataset.logicMore = '';
    more.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add condition';
    more.hidden = rule.when.length >= LOGIC_MAX.conditions;
    more.addEventListener('click', () => {
      const before = items().find((item) => item.id === rule.when.at(-1)?.question);
      rule.when.push(conditionFor(before ?? items().find(isQuestion)));
      reshape(`[data-condition="${rule.when.length - 1}"] [data-logic-question]`);
    });
    const then = document.createElement('div');
    then.className = 'logic-then';
    then.innerHTML = `<span class="logic-condition__word">Then</span>${select('What happens', 'then', ACTION_LABELS.map(([action, label]) => option(action, label)).join(''), rule.then)}
      ${rule.then === 'go' || rule.then === 'ending' ? targetFields(rule) : ''}`;
    then.querySelector<HTMLSelectElement>('[data-logic-then]')!.addEventListener('change', (event) => {
      const next = (event.target as HTMLSelectElement).value as Action;
      const wasItems = rule.then !== 'go' && rule.then !== 'ending';
      rule.then = next;
      if (next === 'go' || next === 'ending') delete rule.items;
      if (next !== 'go') delete rule.page;
      if (next !== 'go' && next !== 'ending') { delete rule.ending; if (!wasItems) rule.items = []; }
      reshape('[data-logic-then]');
    });
    then.querySelector<HTMLSelectElement>('[data-logic-target]')?.addEventListener('change', (event) => {
      const { value } = event.target as HTMLSelectElement;
      const made = value === NEW_ENDING ? newEnding() : undefined;
      delete rule.page;
      delete rule.ending;
      if (made) rule.ending = made;
      else if (value.startsWith('p:')) rule.page = value.slice(2);
      else if (value.startsWith('e:')) rule.ending = value.slice(2);
      reshape('[data-logic-target]');
    });
    box.append(more, then);
    if (rule.then === 'show' || rule.then === 'hide' || rule.then === 'require') box.append(itemChoices(rule));

    const foot = document.createElement('div');
    foot.className = 'logic-edit__foot';
    const siblings = rules().filter((entry) => groupOf(entry) === groupOf(rule));
    const at = siblings.indexOf(rule);
    foot.innerHTML = `
      <button type="button" class="form-icon-button" data-logic-move="-1" title="Move up" aria-label="Move rule up"${at === 0 ? ' disabled' : ''}><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
      <button type="button" class="form-icon-button" data-logic-move="1" title="Move down" aria-label="Move rule down"${at === siblings.length - 1 ? ' disabled' : ''}><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
      <button type="button" class="form-icon-button" data-logic-copy title="Duplicate" aria-label="Duplicate rule"><i class="fa-regular fa-copy" aria-hidden="true"></i></button>
      <button type="button" class="form-icon-button" data-logic-delete title="Delete" aria-label="Delete rule"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>
      <span class="form-item__spacer"></span>
      <button type="button" class="button" data-logic-done>Done</button>`;
    foot.querySelectorAll<HTMLButtonElement>('[data-logic-move]').forEach((button) => button.addEventListener('click', () => {
      const other = siblings[at + Number(button.dataset.logicMove)];
      if (!other) return;
      const next = [...rules()];
      const [from, to] = [next.indexOf(rule), next.indexOf(other)];
      [next[from], next[to]] = [next[to], next[from]];
      setRules(next);
      reshape(`[data-logic-move="${button.dataset.logicMove}"]`);
    }));
    foot.querySelector('[data-logic-copy]')!.addEventListener('click', () => {
      if (rules().length >= LOGIC_MAX.rules) return;
      const copy: Rule = { ...structuredClone(rule), id: newItemId() };
      const next = [...rules()];
      next.splice(next.indexOf(rule) + 1, 0, copy);
      setRules(next);
      openId = copy.id;
      reshape('[data-logic-question]');
    });
    foot.querySelector('[data-logic-delete]')!.addEventListener('click', () => {
      setRules(rules().filter((entry) => entry !== rule));
      openId = undefined;
      render();
      panel.querySelector<HTMLElement>('[data-logic-add]')!.focus();
      changed();
    });
    foot.querySelector('[data-logic-done]')!.addEventListener('click', () => {
      openId = undefined;
      tidy();
      render();
      (listBox.querySelector<HTMLElement>(`[data-rule="${rule.id}"] button`) ?? panel.querySelector<HTMLElement>('[data-logic-add]')!).focus();
      changed();
    });
    box.append(foot);
    return box;
  };

  // --- The list ---
  const groupOf = (rule: Rule) => GROUPS.findIndex((group) => group.actions.includes(rule.then));
  const ruleLine = (rule: Rule): HTMLElement => {
    const li = document.createElement('li');
    const isOpen = rule.id === openId;
    li.className = `logic-rule${isOpen ? ' is-open' : ''}`;
    li.dataset.rule = rule.id;
    li.innerHTML = `<button type="button" class="logic-rule__text" aria-expanded="${isOpen}"><span data-rule-text></span></button>
      <p class="logic-problem" data-rule-problem><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span></span></p>`;
    describe(li, rule);
    li.querySelector('button')!.addEventListener('click', () => { if (isOpen) { openId = undefined; tidy(); render(); } else open(rule.id); });
    if (isOpen) li.append(editorOf(rule));
    return li;
  };
  const render = () => {
    plan = planOf({ items: items(), settings: settings() });
    const top = panel.scrollTop;
    listBox.replaceChildren(...GROUPS.flatMap((group, index) => {
      const shown = rules().filter((rule) => groupOf(rule) === index);
      if (!shown.length) return [];
      const section = document.createElement('section');
      section.className = 'form-logic__group';
      section.innerHTML = `<h3>${esc(group.title)}</h3><p class="doc-side__hint">${esc(group.note)}</p>`;
      const list = document.createElement('ol');
      list.append(...shown.map(ruleLine));
      section.append(list);
      return [section];
    }));
    if (!rules().length) {
      const empty = document.createElement('p');
      empty.className = 'form-logic__empty';
      empty.textContent = items().some(isQuestion) ? 'No rules yet. For example: if the answer to “Can you come?” is No, finish the form.' : 'Add a question to the form first, then a rule about it.';
      listBox.append(empty);
    }
    panel.querySelector<HTMLButtonElement>('[data-logic-add]')!.disabled = !items().some(isQuestion) || rules().length >= LOGIC_MAX.rules;
    panel.scrollTop = top;
  };

  const open = (id: string) => {
    if (fresh && fresh.id !== id) tidy();
    openId = id;
    render();
    const li = listBox.querySelector<HTMLElement>(`[data-rule="${CSS.escape(id)}"]`);
    li?.scrollIntoView({ block: 'nearest' });
    li?.querySelector<HTMLElement>('[data-logic-question]')?.focus({ preventScroll: true });
  };
  const scores = mountScores({
    box: panel.querySelector<HTMLElement>('[data-logic-scores]')!,
    items,
    settings,
    plan: () => planOf({ items: items(), settings: settings() }),
    changed: (structure) => {
      // Rules name scores and link values, and a new one can be asked about.
      if (structure) { render(); changed(true); } else typed();
    },
  });
  const start = (question?: string) => {
    tidy();
    if (rules().length >= LOGIC_MAX.rules) return;
    const pages = logicPages(items());
    const item = items().find((entry) => entry.id === question) ?? items().find(isQuestion);
    if (!item) return;
    // A form with a page to go to most likely wants that.
    const goes = pages.findIndex((page) => page.items.includes(item)) < pages.length - 1 || item === items().at(-1);
    const rule: Rule = { id: newItemId(), match: 'all', when: [conditionFor(item)], then: goes ? 'go' : 'show', ...(goes ? {} : { items: [] }) };
    setRules([...rules(), rule]);
    fresh = { id: rule.id, as: JSON.stringify(rule), rule };
    open(rule.id);
  };

  // What someone else changed came with the rules as they have them, so without
  // the one that's just been started here.
  const keepFresh = () => {
    if (!fresh) return;
    const had = rules().find((rule) => rule.id === fresh!.id);
    if (had) fresh.rule = had;
    else if (JSON.stringify(fresh.rule) === fresh.as) setRules([...rules(), fresh.rule]);
  };
  const refresh = () => { keepFresh(); render(); scores.render(); };
  refresh();
  return { refresh, start, open, openScore: scores.open, tidy };
}
