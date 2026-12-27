import type { Together } from '../live/open.ts';

// What an editor leaves out while it has a group's file open: public links,
// comments, folders, tags and copies are all about your own files.
export type GroupFile = {
  back: string;
  // When the copy being edited was saved: unsaved changes kept in this browser
  // only go back onto that one.
  base: () => string | undefined;
  // The editor hands over how to save, for leaving the page.
  saveWith: (save: () => Promise<void>) => void;
  // Saves a record as a new file of your own, outside the group.
  saveMine: (record: Record<string, unknown>) => Promise<string>;
  // Set when the document is edited together with others (documents only).
  live?: Together;
};

export const GROUP_HIDDEN_ACTIONS = ['share', 'moveToFolder', 'tags', 'comments', 'makeCopy'];

export function groupChrome(page: HTMLElement, { back }: GroupFile) {
  page.querySelectorAll<HTMLElement>('.doc-bar__folder, .doc-bar__tags, .doc-bar__tag-add, .doc-bar [data-action="share"], [data-doc-comments-button], [data-doc-visibility]')
    .forEach((element) => { element.hidden = true; element.style.display = 'none'; });
  const home = page.querySelector<HTMLAnchorElement>('.doc-bar__home');
  if (home) {
    home.href = back;
    home.title = 'Back to the group';
    home.setAttribute('aria-label', 'Back to the group');
  }
}
