import { DECK_SHARE_COLLECTION } from './deckShare.ts';
import { POST_COLLECTION } from './publishing.ts';
import { TEMPLATE_KINDS, type TemplateKind } from './templates.ts';

// Reads the permissions a sign-in was given, to tell whether it's from before
// templates of a kind existed. Nothing in a sign-in says which records of the
// private space it covers, but each kind's public record is asked for by name
// and arrived together with its private one, so that stands in for both.
//
// Servers may write what they grant differently from how it was asked for, so
// this only says a sign-in is outdated when it's sure.

// A record type the app has always asked for by name.
const ALWAYS_ASKED = 'cc.coffeencode.docs.share';

function lacks(granted: unknown, collection: string): boolean {
  let text = typeof granted === 'string' ? granted : '';
  try { text = decodeURIComponent(text); } catch { /* read it as it is */ }
  // "repo:a", "repo:a?action=create" and "repo?collection=a&collection=b" all
  // come apart into words here.
  const parts = text.split(/\s+/).filter((part) => /^repo[:?]/.test(part));
  if (parts.some((part) => /^repo:\*|[?&]collection=\*/.test(part))) return false;
  const names = new Set(parts.flatMap((part) => part.split(/[:?&=,]/)));
  // Without this one, the server isn't listing records by name: can't tell.
  return names.has(ALWAYS_ASKED) && !names.has(collection);
}

export const templateAccessOutdated = (granted: unknown, kind: TemplateKind) => lacks(granted, TEMPLATE_KINDS[kind].shareCollection);

// The same for presentations, which everyone who signed in before them is
// asked about once (see client/deckAccess.ts).
export const deckAccessOutdated = (granted: unknown) => lacks(granted, DECK_SHARE_COLLECTION);

// The same for publishing (see client/publishing/).
export const publishingAccessOutdated = (granted: unknown) => lacks(granted, POST_COLLECTION);
