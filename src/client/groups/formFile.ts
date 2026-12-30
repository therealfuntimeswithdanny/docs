import { canEdit, type Group, roleOf } from '../../shared/groups.ts';
import type { LiveContents } from '../forms/changes.ts';
import { liveDoc } from '../forms/live.ts';
import { itemsFrom, newItem, settingsFrom } from '../forms/model.ts';
import type { Place } from '../forms/place.ts';
import { SharedForm } from '../forms/shared.ts';
import type { DocsStore } from '../store.ts';
import { inSpace, type PeopleList, type Sharing } from './peopleList.ts';

// What a form needs, besides what every file in a group does (file.ts): its
// link and answers, which are its maker's, and who may read those.

type Stored = Record<string, unknown>;

export async function openForm(personal: DocsStore, rkey: string, place: Place, group: Group, record: Stored | undefined): Promise<SharedForm> {
  const form = await SharedForm.open(personal, rkey, place, record);
  // Sent, even if the copy everyone has doesn't say so yet.
  await form.load(record?.published === true || form.sent);
  // Whoever made the group decides who's in it, and can't take someone's access
  // to the answers of a form that isn't theirs. So its maker's page does.
  for (const did of form.mine ? form.reviewers : []) {
    if (!canEdit(roleOf(group, place.owner, did))) await form.removeReviewer(did).catch(() => { /* tried again next time */ });
  }
  return form;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
export const contentsFrom = (value: Stored | undefined): LiveContents => ({
  title: text(value?.title), description: text(value?.description),
  // A new form starts with one question, as your own do.
  items: value ? itemsFrom(value.items) : [newItem('choice')],
  settings: settingsFrom(value?.settings),
  ...(typeof value?.brandKit === 'string' ? { brandKit: value.brandKit } : {}),
  ...(value?.published === true ? { published: true, ...(value.held === true ? { held: true } : {}) } : {}),
});
export const formToEdit = (maker: string) => (value: Stored | undefined) => liveDoc(maker, contentsFrom(value));

// The space knows a reviewer as an editor. Reading the answers is apart from
// that: given last to someone new, and taken first from someone who goes.
export function withReviewers(people: PeopleList, form: SharedForm): PeopleList {
  return {
    ...people,
    members: async () => {
      await form.refresh();
      return (await people.members()).map(({ did, role }) => ({ did, role: role === 'editor' && form.reviewers.includes(did) ? 'reviewer' as const : role }));
    },
    add: async (did, role, say) => {
      if (role !== 'reviewer') return people.add(did, role, say);
      // Adding them can end with this page being loaded again.
      await form.addReviewer(did);
      try { return await people.add(did, 'editor', say); } catch (error) { await form.removeReviewer(did); throw error; }
    },
    setRole: async (did, role) => {
      if (role !== 'reviewer') await form.removeReviewer(did);
      const now = (await people.members()).find((member) => member.did === did)?.role;
      if (now !== inSpace(role)) await people.setRole(did, inSpace(role));
      if (role === 'reviewer') await form.addReviewer(did);
    },
    remove: async (member) => {
      await form.removeReviewer(member.did);
      await people.remove({ did: member.did, role: inSpace(member.role) });
    },
  };
}
// In a group, who's in it is up to whoever made it: only the answers are yours.
export const groupReviewers = (form: SharedForm, group: () => Promise<Group>): PeopleList => withReviewers({
  members: async () => {
    const { members } = await group();
    return [{ did: form.place.owner, role: 'editor' as const }, ...members].filter(({ did, role }) => role === 'editor' && did !== form.maker);
  },
  add: async () => false, setRole: async () => {}, remove: async () => {},
}, form);

const WHO = 'Editors change the form, and can\'t read its answers. Reviewers can also read every answer, and who sent it. ';
export const formSharing = (sent: () => boolean): Sharing => ({
  noun: 'form',
  roles: ['editor', 'reviewer', 'viewer'],
  hint: () => `${WHO}Viewers only see the questions. Everyone you add can see its version history, which never has answers in it.`,
  warning: (role) => (role === 'reviewer' && sent() ? 'They\'ll see every answer so far, and who sent it. Whoever has answered already was told who could read their answers, and this person wasn\'t one of them.' : ''),
});
export const reviewerSharing = (sent: () => boolean): Sharing => ({
  ...formSharing(sent), roles: ['editor', 'reviewer'], fixed: true,
  hint: (alone) => (alone ? 'Nobody else in this group can edit files, so there\'s nobody to make a reviewer.' : `${WHO}Someone who stops being an editor of the group loses that when you next open this form.`),
});
