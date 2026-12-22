// The personal spelling dictionary: the public cc.coffeencode.dictionary/self
// record in the person's repo, shared with Coffee & Code and any other app.
// Documents, forms and the page for answering a form all use this one record.
// The lexicon is Coffee & Code's:
// https://github.com/therealfuntimeswithdanny/coffee-and-code/blob/main/lexicons/cc/coffeencode/dictionary.json
//
// Several apps write it, so a write always reads, merges and swaps. Words are
// only ever added.
export const SHARED_DICTIONARY_COLLECTION = 'cc.coffeencode.dictionary';
// Where older Coffee & Code accounts kept it: read, never written.
const LEGACY_SHARED_DICTIONARY_COLLECTION = 'cc.coffeencode.author.dictionary';
const WORDS_MAX = 10_000;
const WORD_MAX = 200;
const IGNORED_MAX = 200_000;

// Calls the person's PDS. Gives undefined for a record that doesn't exist.
export type RepoCall = (method: 'GET' | 'POST', nsid: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | undefined>;
// `ignored` is the spellchecker's own list, as text it can read back.
export type Dictionary = { words: string[]; ignored: string };
export type LoadedDictionary = { words: string[]; ignored: string[] };

const wordsOf = (words: unknown): string[] =>
  Array.isArray(words) ? words.filter((word): word is string => typeof word === 'string') : [];

// What several dictionary records hold together.
export const dictionaryFrom = (records: Array<Record<string, unknown> | undefined>): LoadedDictionary => ({
  words: [...new Set(records.flatMap((value) => wordsOf(value?.words)))],
  ignored: records.map((value) => value?.ignored).filter((text): text is string => typeof text === 'string' && text.length > 0),
});

export class RepoDictionary {
  private readonly did: string;
  private readonly call: RepoCall;

  constructor(did: string, call: RepoCall) {
    this.did = did;
    this.call = call;
  }

  private async get(collection: string): Promise<{ value?: Record<string, unknown>; cid?: string }> {
    const result = await this.call('GET', 'com.atproto.repo.getRecord', { repo: this.did, collection, rkey: 'self' });
    const value = result?.value;
    return {
      value: value && typeof value === 'object' ? value as Record<string, unknown> : undefined,
      cid: typeof result?.cid === 'string' ? result.cid : undefined,
    };
  }

  // The record as it is, or the one it replaced for an account without it.
  async record(): Promise<Record<string, unknown> | undefined> {
    const [shared, legacy] = await Promise.all([SHARED_DICTIONARY_COLLECTION, LEGACY_SHARED_DICTIONARY_COLLECTION]
      .map((collection) => this.get(collection).then(({ value }) => value).catch(() => undefined)));
    return shared ?? legacy;
  }

  // Read the shared record, let `build` merge it with what the spellchecker
  // knows, then write the result back with swapRecord so a concurrent write by
  // another app isn't lost (on a conflict, read again and retry).
  async update(build: (current: Dictionary) => Promise<Dictionary>) {
    for (let attempt = 0; ; attempt++) {
      const { value, cid } = await this.get(SHARED_DICTIONARY_COLLECTION);
      const currentWords = wordsOf(value?.words);
      const currentIgnored = typeof value?.ignored === 'string' ? value.ignored : undefined;
      const next = await build({ words: currentWords, ignored: currentIgnored ?? '' });
      const words = [...new Set([...currentWords, ...next.words])]
        .filter((word) => word.length > 0 && word.length <= WORD_MAX)
        .slice(0, WORDS_MAX);
      // Every app here uses Harper, so its export already includes what it read.
      // If it would break the limit, keep the stored value as it was.
      const ignored = next.ignored && next.ignored.length <= IGNORED_MAX ? next.ignored : currentIgnored;
      try {
        await this.call('POST', 'com.atproto.repo.putRecord', {
          repo: this.did,
          collection: SHARED_DICTIONARY_COLLECTION,
          rkey: 'self',
          swapRecord: cid ?? null,
          record: {
            $type: SHARED_DICTIONARY_COLLECTION,
            words,
            ...(ignored !== undefined ? { ignored } : {}),
            updatedAt: new Date().toISOString(),
          },
        });
        return;
      } catch (error) {
        if (attempt >= 2 || !/InvalidSwap|swap/i.test(error instanceof Error ? error.message : String(error))) throw error;
      }
    }
  }
}
