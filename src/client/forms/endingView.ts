import type { ImageUrl } from './lookView.ts';
import { type Ending, numberFrom, type Outcome } from './logic.ts';
import { type Answer, answerText, type FormItem, type FormSettings, isQuestion } from './model.ts';
import { scoreName, scoreText } from './walk.ts';

// What people see at the end of a form: after sending it, when a form turns
// them away, when they come back to a form they answered, and when its owner
// tries it out.

export const endingHeading = (ending: Ending) => ending.heading?.trim() || (ending.unsaved ? 'That’s the end of the form' : 'Thanks!');
export const endingMessage = (ending: Ending) => ending.message?.trim() ? ending.message : ending.unsaved ? '' : 'Your response has been recorded.';

// An ending with something on it besides its words.
export const hasExtras = (ending: Ending) => Boolean(ending.image || ending.button || ending.copy || ending.scores);

export type Answered = { items: FormItem[]; answers: Map<string, Answer>; seen?: string[]; scores?: Outcome['scores']; settings?: FormSettings };

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const made = document.createElement(tag);
  made.className = className;
  if (text !== undefined) made.textContent = text;
  return made;
};

// The form's owner chose this link, not AT Forms, so it always says where it
// goes, and nothing opens it but the person.
function linkButton({ label, url }: NonNullable<Ending['button']>): HTMLElement {
  const link = element('a', 'button button--primary form-ending__link');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer nofollow ugc';
  const icon = element('i', 'fa-solid fa-arrow-up-right-from-square');
  icon.setAttribute('aria-hidden', 'true');
  link.append(element('span', '', label || 'Continue'), element('small', '', new URL(url).host.replace(/^www\./, '')), icon);
  return link;
}

// What they scored, in the form's own words.
function scoreList(ending: Ending, { scores = [], settings }: Answered): HTMLElement | undefined {
  const lines = (settings?.scores || []).flatMap((score) => {
    const got = ending.scores?.includes(score.id) ? scores.find(({ id }) => id === score.id) : undefined;
    return got ? [{ name: scoreName(score), text: scoreText(score, numberFrom(got.value) ?? 0, numberFrom(got.max)) }] : [];
  });
  if (!lines.length) return undefined;
  const list = element('dl', 'form-scores');
  for (const { name, text } of lines) {
    const line = element('div', 'form-score');
    line.append(element('dt', 'form-score__name', name), element('dd', 'form-score__value', text));
    list.append(line);
  }
  return list;
}

function answersCopy({ items, answers, seen }: Answered): HTMLElement {
  const box = element('section', 'form-copy');
  box.append(element('h3', 'form-copy__title', 'Your answers'));
  const list = element('dl', '');
  for (const item of items) {
    if (!isQuestion(item) || (seen && !seen.includes(item.id))) continue;
    const text = answerText(item, answers.get(item.id));
    list.append(element('dt', '', item.title || 'Untitled question'), element('dd', text ? '' : 'is-blank', text || 'No answer'));
  }
  box.append(list);
  return box;
}

// Everything on an ending below its heading.
export function endingBody(ending: Ending, imageUrl: ImageUrl, answered?: Answered): DocumentFragment {
  const body = document.createDocumentFragment();
  if (ending.image) {
    const figure = element('figure', 'form-image');
    void imageUrl(ending.image).catch(() => undefined).then((url) => {
      if (!url) { figure.remove(); return; }
      const image = document.createElement('img');
      image.src = url;
      image.alt = ending.alt || '';
      figure.replaceChildren(image);
    });
    body.append(figure);
  }
  const message = endingMessage(ending);
  if (message) body.append(element('p', 'form-fill__text', message));
  const scores = answered && scoreList(ending, answered);
  if (scores) body.append(scores);
  if (ending.unsaved) body.append(element('p', 'form-ending__note', 'Your answers weren’t sent or saved.'));
  if (ending.button) { const row = element('p', 'form-ending__go'); row.append(linkButton(ending.button)); body.append(row); }
  if (ending.copy && answered) body.append(answersCopy(answered));
  return body;
}
