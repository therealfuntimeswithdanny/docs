import type { LiveContents } from './changes.ts';
import { type FormSettings, itemsFrom, settingsFrom, storedItems } from './model.ts';

// Version history for forms: what a cc.coffeencode.drive.formVersion holds, and
// how one is put back (editor/versions.ts has the list and the panel).
//
// A version is the form someone wrote: its questions, settings and design. It
// never has anything about who answered, as everyone a form is shared with can
// read its versions. So it's made from the fields named here, and not by taking
// some out.
//
// Restoring one only changes the draft. A form shared with people always waits
// for its maker to update the live one. One of your own usually goes out with
// every save, so after a restore it's `held`: saves leave what people are
// answering alone until you press "Update the live form".

type Stored = Record<string, unknown>;

// Whether it's open now, and what the server has kept for it, aren't something
// an old version can say: a closed form stays closed.
const AS_IT_IS = ['accepting', 'closesAt', 'closedAt', 'hadLog', 'hadAnonymous'] as const satisfies ReadonlyArray<keyof FormSettings>;

export function versionOf({ title, description, items, settings, brandKit }: LiveContents): Stored {
  const kept = settingsFrom(settings) as Stored & FormSettings;
  for (const key of AS_IT_IS) delete (kept as Stored)[key];
  // Its own copy: the form goes on being typed in while this is saved.
  return JSON.parse(JSON.stringify({ title, description, items: storedItems(items), settings: kept, ...(brandKit ? { brandKit } : {}) })) as Stored;
}

// The form as it was then, for the viewer and to go back to. `now` is the form
// it takes the place of.
export function restoredForm(content: Stored, now: LiveContents): LiveContents {
  if (!Array.isArray(content.items)) throw new Error('There is nothing in that version.');
  const settings = settingsFrom(content.settings);
  const raw = settings as unknown as Stored;
  for (const key of AS_IT_IS) {
    if (now.settings[key] === undefined) delete raw[key]; else raw[key] = now.settings[key];
  }
  // The server may have, or get, copies or answers to delete with the form.
  if (settings.hideScores || now.settings.hideScores) settings.hadLog = true;
  if (settings.requireSignIn === false || now.settings.requireSignIn === false) settings.hadAnonymous = true;
  return {
    title: typeof content.title === 'string' ? content.title : '',
    description: typeof content.description === 'string' ? content.description : '',
    items: itemsFrom(content.items),
    settings,
    ...(typeof content.brandKit === 'string' ? { brandKit: content.brandKit } : {}),
    ...(now.published ? { published: true } : {}),
    ...(now.held ? { held: true } : {}),
  };
}
