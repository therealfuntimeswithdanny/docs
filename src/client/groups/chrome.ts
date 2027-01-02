import type { GroupRef } from '../../shared/groups.ts';
import type { DocShape } from '../live/doc.ts';
import type { Together } from '../live/open.ts';
import type { ViewersSwitch } from '../live/cursors.ts';
import type { Shape } from '../live/turns.ts';
import type { DocsStore } from '../store.ts';
import type { PeopleList } from './peopleList.ts';

// What an editor leaves out while it has a group's file open: public links,
// comments, folders, tags and copies are all about your own files.
export type GroupFile<T extends Shape = DocShape> = {
  back: string;
  // When the copy being edited was saved: unsaved changes kept in this browser
  // only go back onto that one.
  base: () => string | undefined;
  // The editor hands over how to save, for leaving the page.
  saveWith: (save: () => Promise<void>) => void;
  // Saves a record as a new file of your own, outside the group.
  saveMine: (record: Record<string, unknown>) => Promise<string>;
  // Set when it's edited together with others.
  live?: Together<T>;
  // Set for whoever made the group, or shared the file: whether people who only
  // read it see where the others point.
  viewers?: ViewersSwitch;
  // Set when it isn't a group's file, but one shared with people.
  document?: SharedDocument;
};

// Runs some work while the editor saves nothing, once it has saved what it has.
export type Hold = (work: () => Promise<void>, leaving?: boolean) => Promise<void>;

export type SharedDocument = {
  // Your own space, with your folders, tags and public copies.
  personal: DocsStore;
  // You shared it, so you say who's in it, and it's yours to delete.
  mine: boolean;
  // Your list's entry for it: the folder and tags you keep it in.
  entry: Promise<GroupRef | undefined>;
  people: (hold: Hold) => PeopleList;
  // Opened by adding someone, so the dialog goes on from there.
  added: boolean;
  // Copies images others added to your account, before a public copy names them.
  keepFiles: (record: Record<string, unknown>) => Promise<void>;
  remove: () => Promise<void>;
};

const GROUP_HIDDEN = ['share', 'publish', 'moveToFolder', 'tags', 'comments', 'makeCopy'];
export const hiddenActions = ({ document }: Pick<GroupFile, 'document'>) => (!document ? GROUP_HIDDEN : document.mine ? [] : ['share', 'publish', 'comments', 'delete']);

export function groupChrome(page: HTMLElement, { back, document: shared }: Pick<GroupFile, 'back' | 'document'>) {
  const hide = shared ? (shared.mine ? '' : '.doc-bar [data-action="share"], [data-doc-comments-button]')
    : '.doc-bar__folder, .doc-bar__tags, .doc-bar__tag-add, .doc-bar [data-action="share"], [data-doc-comments-button], [data-doc-visibility]';
  if (hide) page.querySelectorAll<HTMLElement>(hide).forEach((element) => { element.hidden = true; element.style.display = 'none'; });
  const home = page.querySelector<HTMLAnchorElement>('.doc-bar__home');
  if (home && !shared) {
    home.href = back;
    home.title = 'Back to the group';
    home.setAttribute('aria-label', 'Back to the group');
  }
}
