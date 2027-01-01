import { namedIn, type PlacedIcon } from '../shared/commentIcons.ts';
import { ICON_STYLES, iconFrom, iconText, isMoji } from '../shared/icons.ts';
import { MAX_COMMENT_LENGTH, type DocComment } from './comments.ts';
import { featureOn } from './features.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { hydrateIcons, iconHtml, iconShape } from './icons/kit.ts';
import { openIconPicker } from './icons/picker.ts';

// Font Awesome icons and Blue Emoji in comments, in every app that has comments: how a comment
// with some is shown, and putting them in while writing one.

// A comment's text as markup. hydrateIcons draws the icons if they haven't come yet.
export function commentTextHtml({ text, icons = [] }: Pick<DocComment, 'text' | 'icons'>): string {
  let at = 0;
  let html = '';
  for (const { start, end, icon } of icons) {
    html += esc(text.slice(at, start)) + iconHtml(iconFrom(icon)!);
    at = end;
  }
  return html + esc(text.slice(at));
}

// How long posting waits for Font Awesome to say whether there's such an icon.
const WAIT_MS = 3000;

// Adds the icon button to the box a comment is written in, and what the comment
// will look like once it has an icon. A text box can only hold the ":name:".
export function wireCommentIcons(composer: HTMLFormElement, input: HTMLTextAreaElement) {
  if (!featureOn('icons')) return { find: async (): Promise<PlacedIcon[]> => [], clear: () => {} };
  const named = new Map<string, PlacedIcon['icon'] | undefined>();
  // Which icon a name typed by hand is, if it's one. Names picked are known, and
  // only those can be an emoji: many people can have one with the same name.
  const learn = async (name: string) => {
    if (named.has(name) || !/^[a-z][a-z0-9-]+$/.test(name)) return;
    let found: PlacedIcon['icon'] | undefined;
    for (const style of ICON_STYLES) if (!found && await iconShape(name, style)) found = { name, style };
    if (!named.has(name)) named.set(name, found);
  };
  const known = (text: string): PlacedIcon[] => namedIn(text).flatMap(({ start, end, name }) => {
    const icon = named.get(name);
    return icon ? [{ start, end, icon }] : [];
  });
  const learnAll = (text: string) => Promise.all([...new Set(namedIn(text).map(({ name }) => name))].map(learn));

  const preview = document.createElement('p');
  preview.className = 'comment-composer__preview';
  preview.hidden = true;
  input.after(preview);
  const show = () => {
    const icons = known(input.value);
    preview.hidden = !icons.length;
    preview.innerHTML = icons.length ? commentTextHtml({ text: input.value, icons }) : '';
    void hydrateIcons(preview);
  };
  input.addEventListener('input', () => {
    show();
    // Without Font Awesome the words stay words.
    if (namedIn(input.value).some(({ name }) => !named.has(name))) learnAll(input.value).then(show, () => {});
  });

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'form-icon-button comment-composer__icon';
  button.title = 'Add an icon or emoji';
  button.setAttribute('aria-label', button.title);
  button.innerHTML = '<i class="fa-brands fa-font-awesome" aria-hidden="true"></i>';
  button.addEventListener('click', () => openIconPicker({
    at: () => button.getBoundingClientRect(),
    pick: (choice) => {
      const { name, style, did, alt, formats } = choice;
      const { selectionStart: from, selectionEnd: to, value } = input;
      // Right after a word it wouldn't be read as an icon.
      const added = `${/[a-z0-9]$/i.test(value.slice(0, from)) ? ' ' : ''}${iconText(choice)}`;
      if (value.length - (to - from) + added.length > MAX_COMMENT_LENGTH) return;
      named.set(name, isMoji(choice) ? { name, style, did, alt, formats } : { name, style });
      input.setRangeText(added, from, to, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    back: () => input.focus(),
  }));
  composer.querySelector('.comment-composer__actions')!.prepend(button);

  return {
    // The icons in what's about to be posted.
    find: async (text: string): Promise<PlacedIcon[]> => {
      await Promise.race([learnAll(text).catch(() => {}), new Promise((done) => { window.setTimeout(done, WAIT_MS); })]);
      return known(text);
    },
    // The box was emptied.
    clear: show,
  };
}
