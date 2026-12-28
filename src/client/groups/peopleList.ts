import type { Role } from '../../shared/groups.ts';
import { loadProfile } from '../auth.ts';
import { confirmDialog } from '../dialog.ts';
import { errorMessage } from '../store.ts';
import { didOf } from './people.ts';
import { button, el, icon } from './ui.ts';

// Who a file is shared with, in the Share dialog: add someone by their
// handle, change what they can do, or take them off. Only its owner sees this.

// A reviewer is an editor of a form who can also read its answers. The space
// it's in knows them as an editor (forms/shared.ts).
export type Access = Role | 'reviewer';
export type Person = { did: string; role: Access };
export const inSpace = (role: Access): Role => (role === 'viewer' ? 'viewer' : 'editor');
const LABELS: Record<Access, string> = { viewer: 'Viewer', editor: 'Editor', reviewer: 'Reviewer' };

export type PeopleList = {
  // Nobody, for one that's still only yours.
  members: () => Promise<Person[]>;
  // The first one moves the file, and the page goes with it. `say` tells how
  // far it is. Gives whether they got a notification.
  add: (did: string, role: Access, say: (text: string) => void) => Promise<boolean>;
  setRole: (did: string, role: Access) => Promise<void>;
  remove: (member: Person) => Promise<void>;
  link?: string;
};

export type Say = (text: string, isError?: boolean) => void;
// `warning`: something they'll see that you may not expect, asked about first.
// `roles`: what they can be, the first one to begin with. `hint`: what each may
// do, before anyone is added and after. `fixed`: who's in it is decided somewhere
// else, such as in a group.
export type Sharing = { noun: string; warning?: (role: Access) => string; roles?: Access[]; hint?: (alone: boolean) => string; fixed?: boolean };

const option = (value: string, label: string) => el('option', { value }, label);

export function mountPeople(box: HTMLElement, people: PeopleList, say: Say, { noun, warning, roles = ['editor', 'viewer'], hint: about, fixed }: Sharing = { noun: 'document' }) {
  const list = el('ul', { class: 'share-people' });
  const handle = el('input', { type: 'text', class: 'app-dialog__input', placeholder: 'name.bsky.social', 'aria-label': 'Their handle', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'data-share-handle': '' });
  const role = el('select', { class: 'share-access__select', 'aria-label': 'What they can do' }, ...roles.map((one) => option(one, LABELS[one])));
  const form = el('form', { class: 'share-add', 'data-share-add': '' }, handle, role, el('button', { type: 'submit', class: 'button button--primary' }, 'Add'));
  const hint = el('p', { class: 'share-access__hint' });
  const link = button('Copy link for them', () => {
    void navigator.clipboard.writeText(people.link!).then(
      () => say('Link copied. Only people you\'ve added can open it.'),
      () => say(`Copy this link: ${people.link}`),
    );
  }, 'share-dialog__copy');
  link.prepend(icon('fa-link'), ' ');
  box.replaceChildren(list, form, hint, link);

  let members: Person[] = [];
  let canAdd = false;
  let busy = false;

  const draw = async () => {
    form.hidden = !canAdd || Boolean(fixed);
    link.hidden = !people.link || !members.length;
    hint.textContent = about ? about(!members.length) : !canAdd ? '' : members.length
      ? 'Editors write in it at the same time as you. People get a notification in AT Drive. If they\'re new to it, send them the link.'
      : 'People you add can read all of it, with its version history. Editors can write in it at the same time as you.';
    const names = await Promise.all(members.map(({ did }) => loadProfile(did)));
    list.replaceChildren(...members.map((member, i) => {
      const { handle: at, avatar } = names[i];
      const name = at ? `@${at}` : member.did;
      const may = el('select', { class: 'share-access__select share-access__role', 'aria-label': `What ${name} can do` },
        ...roles.map((one) => option(one, LABELS[one])), ...(fixed ? [] : [option('remove', 'Remove')]));
      may.value = member.role;
      may.addEventListener('change', () => {
        const next = may.value;
        may.value = member.role;
        void change(member, next, name);
      });
      return el('li', { class: 'share-person' },
        el('span', { class: 'share-person__avatar' }, avatar ? el('img', { src: avatar, alt: '' }) : icon('fa-circle-user')),
        el('span', { class: 'share-person__name' }, el('strong', {}, name)), may);
    }));
    lock();
  };
  const lock = () => { box.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('button, input, select').forEach((control) => { control.disabled = busy; }); };

  const act = async (doing: string, work: () => Promise<string>) => {
    if (busy) return;
    busy = true;
    lock();
    say(doing);
    try {
      const done = await work();
      members = await people.members();
      say(done);
    } catch (error) { say(errorMessage(error), true); } finally {
      busy = false;
      await draw();
    }
  };

  const change = async (member: Person, next: string, name: string) => {
    if (next === member.role) return;
    if (next === 'remove') {
      if (!await confirmDialog(`They can\'t open the ${noun} any more. What they wrote stays in it.`, { title: `Remove ${name}?`, confirmLabel: 'Remove', danger: true })) return;
      await act('Removing…', async () => { await people.remove(member); return `${name} can't open it any more.`; });
      return;
    }
    const careful = next === 'reviewer' && !busy ? warning?.(next) : '';
    if (careful && !await confirmDialog(careful, { title: `Make ${name} a reviewer?`, confirmLabel: 'Make reviewer' })) return;
    await act('Saving…', async () => {
      await people.setRole(member.did, next as Access);
      return next === 'viewer' ? `${name} can read it now, but not change it.` : next === 'reviewer' ? `${name} can edit it and read its answers now.`
        : member.role === 'reviewer' ? `${name} can edit it, and can't read its answers any more.` : `${name} can edit it now.`;
    });
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!handle.value.trim()) { handle.focus(); return; }
    const careful = busy ? '' : warning?.(role.value as Access);
    void (async () => {
      if (careful && !await confirmDialog(careful, { title: `Add @${handle.value.trim().replace(/^@/, '')}?`, confirmLabel: 'Add them' })) return;
      add();
    })();
  });
  const add = () => {
    void act('Adding…', async () => {
      const { did, handle: name } = await didOf(handle.value);
      const told = await people.add(did, role.value as Access, say);
      handle.value = '';
      return `@${name} can ${role.value === 'viewer' ? 'read it' : role.value === 'reviewer' ? 'edit it and read its answers' : 'edit it'} now${told ? ', and has a notification about it' : '. Send them the link'}.`;
    });
  };

  return {
    get busy() { return busy; },
    get count() { return members.length; },
    // `mayAdd`: live editing is on. Without it, people can still be taken off.
    async show(mayAdd: boolean) {
      canAdd = mayAdd;
      try { members = await people.members(); } catch (error) { say(errorMessage(error), true); }
      box.hidden = !canAdd && !members.length && !fixed;
      await draw();
    },
  };
}

// On its own, for a page that shows the file without the editor.
export function peopleDialog(title: string, people: PeopleList, mayAdd: boolean, sharing: Sharing, { heading = 'People with access', closed }: { heading?: string; closed?: () => void } = {}) {
  const status = el('p', { class: 'share-dialog__status', role: 'status' });
  const box = el('div', {});
  const dialog: HTMLDialogElement = el('dialog', { class: 'doc-dialog share-dialog', 'aria-label': `Share ${title}` },
    el('div', { class: 'doc-dialog__card share-dialog__card' },
      el('h1', {}, `Share “${title}”`), el('h2', { class: 'share-dialog__heading' }, heading), box, status,
      el('div', { class: 'share-dialog__footer' }, el('span', { class: 'share-dialog__spacer' }), button('Done', () => dialog.close(), 'button--primary'))));
  const list = mountPeople(box, people, (text, isError = false) => { status.textContent = text; status.classList.toggle('is-error', isError); }, sharing);
  dialog.addEventListener('cancel', (event) => { if (list.busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { dialog.remove(); closed?.(); });
  document.body.append(dialog);
  dialog.showModal();
  void list.show(mayAdd);
}
