import { type ItemView, verifyEmojiClaim } from '@aendra/bluemoji/verify';
import config from '../../../app.config.json' with { type: 'json' };
import { proxied } from '../../shared/cdn.ts';
import { iconFrom, MOJI_FORMATS, MOJI_STYLE, mojiFormats, mojiName, type IconAttrs } from '../../shared/icons.ts';

// Blue Emoji (Bluemoji): custom emoji people keep in their own accounts, as
// blue.moji.collection.item records. moji.blue searches them all, has their
// pictures, and takes down the ones that shouldn't be there.
//
// Whoever writes a facet can say anything in it, so which picture an emoji has,
// and whether it's for adults, is asked of moji.blue each visit. It's asked only
// when a page has an emoji, or someone searches.

export type Moji = { name: string; did: string; alt?: string; formats?: string };
// What moji.blue sends is checked before it's used, whatever the library calls it.
type Found = { [K in keyof ItemView | 'labels']?: unknown };

const TIMEOUT_MS = 8000;

// For moji.blue: it isn't sent cookies, or which page is asking.
const quietly: typeof fetch = (input, init) => fetch(input, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' });

const cidOf = (blob: unknown): string | undefined => {
  const ref = (blob as { ref?: unknown } | null | undefined)?.ref;
  const link = typeof ref === 'string' ? ref : (ref as { $link?: unknown } | undefined)?.$link;
  return typeof link === 'string' ? link : undefined;
};

// An emoji as it's used here, or undefined if it can't be: it's for adults, has
// a warning on it, has no picture a browser can show (Lottie only), or is kept
// under a key that isn't its name, so it couldn't be found again by it.
export function mojiFrom(item: Found | undefined): Moji | undefined {
  if (!item || item.adultOnly === true || warned(item.labels)) return undefined;
  const name = mojiName(item.name);
  const did = typeof item.did === 'string' ? item.did : typeof item.uri === 'string' ? item.uri.split('/')[2] : undefined;
  const blobs = (item.formats && typeof item.formats === 'object' ? item.formats : {}) as Record<string, unknown>;
  const formats = MOJI_FORMATS.flatMap((slot) => { const cid = cidOf(blobs[slot]); return cid ? [`${slot}:${cid}`] : []; }).join(' ');
  const icon = iconFrom({ style: MOJI_STYLE, name, did, alt: item.alt, formats });
  if (!icon || !pictureOf(icon.formats) || !underItsName(item.uri, icon.name)) return undefined;
  return { name: icon.name, did: icon.did!, ...(icon.alt ? { alt: icon.alt } : {}), formats: icon.formats };
}
// The key of a name that isn't all ASCII is its Punycode.
const underItsName = (uri: unknown, name: string) => {
  const key = typeof uri === 'string' ? uri.split('/').at(-1)! : name;
  return key === name || (/[^\x00-\x7f]/.test(name) && key.startsWith('xn--'));
};
// Labels are { val } in a list, or in the values of a com.atproto.label.defs#selfLabels.
const warned = (labels: unknown): boolean => {
  const list = Array.isArray(labels) ? labels : (labels as { values?: unknown } | undefined)?.values;
  return Array.isArray(list) && list.some((label) => ['porn', 'sexual', 'nudity', 'graphic-media', '!hide', '!warn'].includes(label?.val) && !label.neg);
};

// The best picture it has: one that moves, unless someone would rather not.
function pictureOf(formats: string | undefined): string | undefined {
  const { png_128: still, apng_128: apng, gif_128: gif, webp_128: webp } = mojiFormats(formats);
  const calm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return (calm && still) || apng || gif || webp || still;
}
// By way of our own image proxy, so moji.blue isn't told who is looking at what.
const urlOf = (moji: Moji): string =>
  proxied(`${config.blueEmoji}/img/${encodeURIComponent(moji.did)}/${pictureOf(moji.formats)}`);

// Each emoji's picture once it's known, and undefined for one that's gone.
type Which = Pick<IconAttrs, 'name' | 'did'>;
const keyOf = ({ name, did }: Which) => `${did}/${name}`;
const known = new Map<string, string | undefined>();
const asking = new Map<string, Promise<string | undefined>>();

export const mojiReady = (icon: Which) => known.has(keyOf(icon));
export const mojiKnown = (icon: Which) => known.get(keyOf(icon));

// The real emoji behind a name and an account, by the Bluemoji library. Only
// moji.blue is asked: the library could go on to the account's own PDS, which
// doesn't know what has been taken down.
async function lookUp({ name, did }: Which): Promise<ItemView | undefined> {
  let answered = false;
  const asked: typeof fetch = async (input, init) => {
    const response = await quietly(input, init);
    // 400 and 404: it doesn't exist, or was taken down.
    answered = response.ok || response.status === 400 || response.status === 404;
    return response;
  };
  // It throws for a name that no emoji can have.
  const found = await verifyEmojiClaim({ did: did!, name }, { appviews: [config.blueEmoji], direct: false, fetch: asked, timeoutMs: TIMEOUT_MS })
    .catch(() => { answered = true; return null; });
  if (!answered) throw new Error('Blue Emoji couldn\'t be reached.');
  return found?.item;
}

// Fails if moji.blue can't be reached, and is asked again the next time.
export function mojiUrl(icon: Which): Promise<string | undefined> {
  const key = keyOf(icon);
  if (known.has(key)) return Promise.resolve(known.get(key));
  let found = asking.get(key);
  if (!found) {
    found = (async () => {
      const moji = mojiFrom(await lookUp(icon));
      const url = moji && keyOf(moji) === key ? urlOf(moji) : undefined;
      known.set(key, url);
      return url;
    })().finally(() => asking.delete(key));
    asking.set(key, found);
  }
  return found;
}

// By whole words, in the emoji's name or description, from everyone's.
export async function searchMojis(query: string, limit = 24): Promise<Moji[]> {
  const url = new URL('/xrpc/blue.moji.collection.searchItems', config.blueEmoji);
  url.search = new URLSearchParams({ q: query.slice(0, 100), limit: String(limit) }).toString();
  const response = await quietly(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error('Emoji search failed.');
  const { items } = await response.json() as { items?: Found[] };
  const found = new Map<string, Moji>();
  for (const item of Array.isArray(items) ? items : []) {
    const moji = mojiFrom(item);
    if (!moji || found.has(keyOf(moji))) continue;
    found.set(keyOf(moji), moji);
    known.set(keyOf(moji), urlOf(moji));
  }
  return [...found.values()];
}

// Its picture, once it has loaded, in a way that lets downloads draw it.
export async function mojiImage(icon: Which): Promise<HTMLImageElement | undefined> {
  const url = await mojiUrl(icon);
  if (!url) return undefined;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.referrerPolicy = 'no-referrer';
  image.alt = '';
  image.draggable = false;
  image.src = url;
  await image.decode();
  return image;
}
