import type { OAuthSession } from '@atproto/oauth-client-browser';
import { RepoDictionary, dictionaryFrom } from '../dictionary.ts';
import { toast } from '../dialog.ts';
import { createFieldSpelling, type FieldSpelling } from '../fieldSpelling.ts';
import { adoptOldDictionary } from '../spelling.ts';
import { type DocsStore, PermissionError, repoCaller } from '../store.ts';
import { GUEST } from './draft.ts';
import { pageLife } from '../pageLife.ts';
import type { FormItem } from './model.ts';

// Spell check in AT Forms, with the same dictionary as documents: the person's
// public cc.coffeencode.dictionary record (dictionary.ts).

const unsaved = (error: unknown) => toast(error instanceof PermissionError
  ? 'Saved in this browser only. To add it to your dictionary, sign out and sign in again when you\'re done here.'
  : 'Saved in this browser only, because your dictionary couldn\'t be reached.');

// For a form's owner. The editor and the brand kit editor it opens share one.
const owners = new WeakMap<DocsStore, FieldSpelling>();
export function ownerSpelling(store: DocsStore): FieldSpelling {
  let spelling = owners.get(store);
  if (!spelling) {
    adoptOldDictionary(store.did);
    spelling = createFieldSpelling({
      did: store.did,
      loadRemoteDictionary: () => store.getDictionary(),
      saveRemoteDictionary: (merge) => store.updateDictionary(merge),
      onUnsaved: unsaved,
    });
    owners.set(store, spelling);
    // What it listens for ends with the page.
    pageLife().onEnd(() => owners.delete(store));
  }
  return spelling;
}

// For someone answering a form, who may only have given AT Forms permission to
// do that and use their dictionary: there is no DocsStore, which would look
// for (and make) their private space. Without a session, words they add stay in
// this browser.
export function answerSpelling(session: OAuthSession | undefined, form: { title: string; description: string; items: FormItem[] }): FieldSpelling {
  const dictionary = session && new RepoDictionary(session.did, repoCaller(session));
  const text = [form.title, form.description, ...form.items.flatMap((item) => [item.title, item.description, ...(item.options ?? [])])];
  return createFieldSpelling({
    did: session?.did ?? GUEST,
    loadRemoteDictionary: async () => dictionaryFrom(dictionary ? [await dictionary.record()] : []),
    saveRemoteDictionary: async (merge) => { await (dictionary ? dictionary.update(merge) : merge({ words: [], ignored: '' })); },
    onUnsaved: unsaved,
  }, { answers: { form: text.filter(Boolean).join('.\n') } });
}
