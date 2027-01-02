import type { EndReason } from '../../shared/live.ts';
import { pageLife } from '../pageLife.ts';

// Said across the top once editing together has stopped on this page.
const WHY: Record<EndReason | 'broken', string> = {
  cap: 'Editing together has reached its limit for this month. From here, one person edits at a time.',
  withdrawn: 'Editing together has been turned off for this group. From here, one person edits at a time.',
  removed: 'You\'re no longer in this group.',
  role: 'You can now read this group\'s files, but not change them.',
  deleted: 'Someone in the group deleted this document.',
  'group-deleted': 'This group was deleted.',
  broken: 'This page lost track of what the others are writing. Reload to carry on.',
};
// The same, for a document shared with people one by one.
const SHARED: Partial<typeof WHY> = {
  withdrawn: 'Editing together has been turned off for this document. From here, one person edits at a time.',
  removed: 'This document isn\'t shared with you any more.',
  role: 'You can now read this document, but not change it.',
  deleted: 'This document was deleted.',
  'group-deleted': 'This document was deleted.',
};
const GONE = new Set<string>(['removed', 'deleted', 'group-deleted']);

export function endedNotice(page: HTMLElement, why: EndReason | 'broken', { unsaved, back, copy, shared, noun = 'document' }: { unsaved: boolean; back: string; copy: () => Promise<void>; shared: boolean; noun?: string }) {
  const said = ((shared && SHARED[why]) || WHY[why]).replace('this document', `this ${noun}`).replace('This document', `This ${noun}`);
  const box = document.createElement('div');
  box.className = 'live-ended';
  box.setAttribute('role', 'alert');
  const text = document.createElement('span');
  text.textContent = unsaved ? `${said} Your latest changes may not have been saved.` : said;
  box.append(text);
  const life = pageLife();
  const add = (label: string, run: () => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button';
    button.textContent = label;
    button.addEventListener('click', run);
    box.append(button);
  };
  if (unsaved) add('Save a copy to my files', () => { void copy(); });
  if (GONE.has(why)) add('Back', () => life.go(back, true));
  else add('Reload', () => life.reload());
  page.append(box);
}
