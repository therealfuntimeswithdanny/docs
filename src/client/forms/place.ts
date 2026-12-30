import { groupFilePath, sharedDocumentPath } from '../../shared/groups.ts';

// A form shared with people is in the space they share (groups/), for all of
// them. Some of it is only for whoever made it: which responses they removed,
// the linked spreadsheet, who reviews the answers. That stays in their own
// space, in what's left of the form there, which also says where it went. `held`
// only means something for a form of your own: see versions.ts.

export type Place = { owner: string; key: string; shared?: boolean };
type Form = Record<string, unknown>;

const PRIVATE = ['hiddenResponses', 'sheet', 'folder', 'tags', 'reviewers', 'group', 'held'] as const;
export const isPrivateField = (field: string) => (PRIVATE as readonly string[]).includes(field);

// Where a form went, if this is only what's left of it.
export function placeOf(form: Form | undefined): Place | undefined {
  const { owner, key, shared } = (form?.group ?? {}) as Partial<Record<keyof Place, unknown>>;
  if (typeof owner !== 'string' || !owner.startsWith('did:') || typeof key !== 'string' || !key) return undefined;
  return { owner, key, ...(shared === true ? { shared } : {}) };
}
export const placePath = ({ owner, key, shared }: Place, rkey: string) => (shared ? sharedDocumentPath(owner, key) : groupFilePath(owner, key, 'form', rkey));

// What everyone it's shared with may see. The rest names people who answered.
export const forEveryone = (form: Form): Form => Object.fromEntries(Object.entries(form).filter(([field]) => !isPrivateField(field)));

// What's left in its maker's own space. One shared on its own keeps its folder
// and tags in the list of shared files, as documents do.
export function leftOf(form: Form, place: Place): Form {
  const kept = ['createdAt', 'updatedAt', 'title', 'published', 'hiddenResponses', 'sheet', 'reviewers', ...(place.shared ? [] : ['folder', 'tags'])];
  return { ...Object.fromEntries(kept.flatMap((field) => (form[field] === undefined ? [] : [[field, form[field]]]))), items: [], settings: logSettings(form.settings), group: place };
}
// Whether the server has copies of its answers, or answers sent without signing
// in, which have to go with it.
export const logSettings = (settings: unknown) => {
  const { hideScores, hadLog, requireSignIn, hadAnonymous } = (settings ?? {}) as Record<string, unknown>;
  return { ...(hideScores === true ? { hideScores } : {}), ...(hadLog === true ? { hadLog } : {}), ...(requireSignIn === false || hadAnonymous === true ? { hadAnonymous: true } : {}) };
};

// Thrown instead of reading what's left as if it were the form, or writing over it.
export class FormMoved extends Error {
  readonly path: string;
  constructor(place: Place, rkey: string) {
    super('This form is shared with people now, so it can only be changed where they have it.');
    this.path = placePath(place, rkey);
  }
}
