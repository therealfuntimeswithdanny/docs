import { type Deck, deckFrom, publicDeck, storedDeck } from '../client/decks/model.ts';
import { deckDescription } from './deckShare.ts';
import { itemsFrom, settingsFrom, storedItems } from '../client/forms/model.ts';
import { type Listing, listingFrom, withListing } from './listing.ts';
import { workbookFrom } from '../client/sheets/model.ts';
import { resolvePds, shareDescription } from './share.ts';
import { isPacked } from './packedSheet.ts';
import { sheetShareDescription } from './sheetShare.ts';

// Templates for documents, spreadsheets, forms and presentations. A person's own are records
// in their private space. Publishing one makes a public copy in their ordinary
// repo with the same rkey, which changes only when they update it. All the
// kinds work alike; what differs is in TEMPLATE_KINDS and bodyOf below.
//
// Every record made here is built field by field, never by copying a record
// whole: a private template also holds its undo history (which has deleted
// text in it) and where it came from.

export type TemplateKind = 'document' | 'sheet' | 'form' | 'deck';

// What a template's public copy is called among the other public records
// (ShareKind in client/store.ts and worker/share.ts).
export type TemplateShareKind = 'template' | 'sheetTemplate' | 'formTemplate' | 'deckTemplate';

type KindInfo = {
  share: TemplateShareKind;
  // The private and the public record.
  collection: string;
  shareCollection: string;
  // The record field that holds the template's contents.
  field: string;
  // {path}/{rkey} is one of your own (or a starter, by its id),
  // {path}/{rkey}/edit edits it, {path}/{did}/{rkey} is public.
  path: string;
  // Link preview images are at /og/{image}/{did}/{rkey}.png.
  image: string;
  // What it's a template of, in a sentence.
  noun: string;
  // Where they were before. Links to it still work, and preview images are
  // still kept under it, so that ones made then are found and deleted.
  oldPath: string;
};

export const TEMPLATE_KINDS: Record<TemplateKind, KindInfo> = {
  document: {
    share: 'template', collection: 'cc.coffeencode.docs.template', shareCollection: 'cc.coffeencode.docs.templateShare',
    field: 'document', path: '/app/document/template', oldPath: '/app/templates', image: 'template', noun: 'document',
  },
  sheet: {
    share: 'sheetTemplate', collection: 'cc.coffeencode.docs.sheetTemplate', shareCollection: 'cc.coffeencode.docs.sheetTemplateShare',
    field: 'workbook', path: '/app/sheet/template', oldPath: '/app/sheet-templates', image: 'sheet-template', noun: 'spreadsheet',
  },
  form: {
    share: 'formTemplate', collection: 'cc.coffeencode.drive.formTemplate', shareCollection: 'cc.coffeencode.drive.formTemplateShare',
    field: 'form', path: '/app/form/template', oldPath: '/app/form-templates', image: 'form-template', noun: 'form',
  },
  deck: {
    share: 'deckTemplate', collection: 'cc.coffeencode.drive.deckTemplate', shareCollection: 'cc.coffeencode.drive.deckTemplateShare',
    field: 'deck', path: '/app/deck/template', oldPath: '/app/deck-templates', image: 'deck-template', noun: 'presentation',
  },
};
export const TEMPLATE_KIND_IDS = Object.keys(TEMPLATE_KINDS) as TemplateKind[];

const DID = 'did:[a-z0-9]+:[a-zA-Z0-9._:%-]+';
const RKEY = '[a-zA-Z0-9._~:-]{1,512}';
export const templatePath = (kind: TemplateKind, rkey: string) => `${TEMPLATE_KINDS[kind].path}/${encodeURIComponent(rkey)}`;
export const templateEditPath = (kind: TemplateKind, rkey: string) => `${templatePath(kind, rkey)}/edit`;
export const sharedTemplatePath = (kind: TemplateKind, did: string, rkey: string) => `${TEMPLATE_KINDS[kind].path}/${did}/${encodeURIComponent(rkey)}`;
export const templatePreviewImagePath = (kind: TemplateKind, did: string, rkey: string) => `/og/${TEMPLATE_KINDS[kind].image}/${did}/${encodeURIComponent(rkey)}.png`;
export const templateShareUri = (kind: TemplateKind, did: string, rkey: string) => `at://${did}/${TEMPLATE_KINDS[kind].shareCollection}/${rkey}`;

// Which template page a path is, if it is one. The keys come back decoded.
export type TemplateRoute = { kind: TemplateKind; rkey: string } & ({ view: 'own' | 'edit' } | { view: 'shared'; did: string });
export function templateRoute(pathname: string): TemplateRoute | undefined {
  for (const kind of TEMPLATE_KIND_IDS) {
    const { path } = TEMPLATE_KINDS[kind];
    if (!pathname.startsWith(`${path}/`)) continue;
    const rest = pathname.slice(path.length + 1);
    const shared = rest.match(new RegExp(`^(${DID})/(${RKEY})/?$`));
    if (shared) return { kind, view: 'shared', did: shared[1], rkey: decode(shared[2]) };
    const own = rest.match(/^([^/]+)(\/edit)?\/?$/);
    if (own) return { kind, view: own[2] ? 'edit' : 'own', rkey: decode(own[1]) };
  }
  return undefined;
}
// Where a template page is now, for an address from before they moved.
export function movedTemplatePath(pathname: string): string | undefined {
  for (const kind of TEMPLATE_KIND_IDS) {
    const { path, oldPath } = TEMPLATE_KINDS[kind];
    if (!pathname.startsWith(`${oldPath}/`)) continue;
    const moved = `${path}${pathname.slice(oldPath.length)}`;
    return templateRoute(moved) && moved;
  }
  return undefined;
}
const decode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

export const UNTITLED_TEMPLATE = 'Untitled template';
export const TITLE_MAX = 500;
export const DESCRIPTION_MAX = 300;

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const str = (value: unknown) => (typeof value === 'string' ? value : '');

export type Template = {
  title: string;
  description: string;
  // The contents, in the kind's own shape: a pub.leaflet.document, a
  // workbook, a form's { description, items, settings }, or a deck.
  body: Rec;
  createdAt: string;
  updatedAt: string;
  // The public template this was saved from (an at:// URI).
  source?: string;
};

// The lexicons count graphemes, which are never more than the code points
// counted here.
export const cleanTitle = (value: unknown) => [...str(value).replace(/\s+/g, ' ').trim()].slice(0, TITLE_MAX).join('').trim();
export const cleanDescription = (value: unknown) => [...str(value).trim()].slice(0, DESCRIPTION_MAX).join('').trim();

// The account and record a public template's URI names, if it is one of this kind.
export function parseTemplateUri(kind: TemplateKind, uri: unknown): { did: string; rkey: string } | undefined {
  const match = str(uri).match(new RegExp(`^at://(${DID})/([a-zA-Z0-9.]+)/(${RKEY})$`));
  return match && match[2] === TEMPLATE_KINDS[kind].shareCollection ? { did: match[1], rkey: match[3] } : undefined;
}

// A template's contents and nothing else, whoever wrote them. A form always
// starts open: whether the one it was made from still takes answers isn't
// part of the template.
function bodyOf(kind: TemplateKind, body: Rec, title: string, author?: string): Rec {
  if (kind === 'sheet') return workbookFrom(body) as unknown as Rec;
  if (kind === 'deck') return deckFrom(body) as unknown as Rec;
  if (kind === 'form') {
    const { closesAt: _closes, ...settings } = settingsFrom(body.settings);
    return {
      description: str(body.description),
      items: storedItems(itemsFrom(body.items)),
      settings: { ...settings, accepting: true },
    };
  }
  return {
    $type: 'pub.leaflet.document',
    ...(author ? { author } : {}),
    title,
    pages: Array.isArray(body.pages) ? body.pages : [],
  };
}

// The contents as a record holds them: a large deck is compressed there.
const storedBody = (kind: TemplateKind, body: Rec): Rec => (kind === 'deck' ? storedDeck(body as unknown as Deck) : body);

// What one of a person's own files holds, in the shape of a template's contents,
// for drawing a picture of it. A form keeps its questions on the record itself.
export function fileBody(kind: TemplateKind, record: Rec): Rec {
  const { field } = TEMPLATE_KINDS[kind];
  return templateFrom(kind, { [field]: kind === 'form' ? record : record[field] }).body;
}

// A template record, private or public, read leniently.
export function templateFrom(kind: TemplateKind, record: Rec): Template {
  const { field } = TEMPLATE_KINDS[kind];
  const stored = record[field];
  const raw = isObject(stored) ? stored : {};
  const named = [record.title, raw.title].map(cleanTitle).find((title) => title && title !== 'Untitled');
  const createdAt = str(record.createdAt);
  return {
    title: named || UNTITLED_TEMPLATE,
    description: cleanDescription(record.description),
    // A document's body is shown and edited as it is; the others are always
    // read through their own model.
    body: kind === 'document' ? raw : bodyOf(kind, raw, ''),
    createdAt,
    updatedAt: str(record.updatedAt) || createdAt,
    ...(parseTemplateUri(kind, record.source) ? { source: str(record.source) } : {}),
  };
}

// A new private template: from a file, or from someone's public template
// (then `source` says which).
export function newTemplateRecord(kind: TemplateKind, from: { title: string; description?: string; body: Rec; source?: string }, did: string, now: string): Rec {
  const title = cleanTitle(from.title) || UNTITLED_TEMPLATE;
  const description = cleanDescription(from.description);
  return {
    createdAt: now,
    updatedAt: now,
    title,
    ...(description ? { description } : {}),
    [TEMPLATE_KINDS[kind].field]: storedBody(kind, bodyOf(kind, from.body, title, did)),
    ...(parseTemplateUri(kind, from.source) ? { source: from.source } : {}),
  };
}

// A template with new contents, as the spreadsheet and form editors save it:
// everything they don't show (its description, where it came from) is kept.
export function editedTemplateRecord(kind: TemplateKind, template: Template, edits: { title: string; body: Rec }, did: string, now: string): Rec {
  const { description, source, createdAt } = template;
  return { ...newTemplateRecord(kind, { ...edits, description, source }, did, now), createdAt: createdAt || now };
}

// The same template under another name and description. A document's undo
// history is dropped, since that has the old title in it.
export function renamedTemplateRecord(kind: TemplateKind, record: Rec, details: { title: string; description: string }, now: string): Rec {
  const title = cleanTitle(details.title) || UNTITLED_TEMPLATE;
  const description = cleanDescription(details.description);
  const { editorHistory: _history, description: _description, ...rest } = record;
  return {
    ...rest,
    title,
    ...(description ? { description } : {}),
    // A document's body carries its title too.
    ...(kind === 'document' ? { document: { ...(isObject(record.document) ? record.document : {}), title } } : {}),
    updatedAt: now,
  };
}

// The public copy of a private template. `existing` is the one it replaces. A
// deck's speaker notes and hidden slides stay private. It's listed as the one it
// replaces was, unless `listing` says how.
export function publicTemplateRecord(kind: TemplateKind, record: Rec, did: string, now: string, existing?: Rec, listing: Listing = listingFrom(existing ?? {})): Rec {
  const template = templateFrom(kind, record);
  const body = bodyOf(kind, template.body, template.title, did);
  return withListing({
    createdAt: str(existing?.createdAt) || now,
    updatedAt: template.updatedAt || now,
    title: template.title,
    ...(template.description ? { description: template.description } : {}),
    [TEMPLATE_KINDS[kind].field]: storedBody(kind, kind === 'deck' ? publicDeck(body as unknown as Deck) as unknown as Rec : body),
  }, listing);
}

// Whether a private template has changed since its public copy was made.
export const changedSincePublished = (record: Rec, published: Rec) =>
  (str(record.updatedAt) || str(record.createdAt)) !== str(published.updatedAt);

// A new file made from a template, private or public: its name and contents,
// with no folder, tags or history. A form is a draft nobody can see yet.
export function fileFromTemplate(kind: TemplateKind, template: Pick<Template, 'title' | 'body'>, did: string, now: string): Rec {
  const body = bodyOf(kind, template.body, template.title, did);
  return {
    createdAt: now,
    updatedAt: now,
    title: template.title,
    ...(kind === 'form' ? body : { [TEMPLATE_KINDS[kind].field]: storedBody(kind, body) }),
  };
}

export type SharedTemplate = {
  did: string;
  rkey: string;
  pds: string;
  cid?: string;
  title: string;
  description: string;
  updatedAt?: string;
  body: Rec;
};

// For link previews: what its author wrote, or else what's in it.
export function templateShareDescription(kind: TemplateKind, { description, body }: Pick<SharedTemplate, 'description' | 'body'>): string {
  if (description) return description;
  if (kind === 'document') return shareDescription(body);
  if (kind === 'sheet') return sheetShareDescription(body);
  if (kind === 'deck') return deckDescription(body);
  const text = str(body.description).trim() || itemsFrom(body.items).map((item) => item.title.trim()).filter(Boolean).slice(0, 4).join(' · ');
  return text.length > 200 ? `${text.slice(0, 199).trimEnd()}…` : text;
}

// Reads a public template straight from its author's PDS. Only for its
// description, a large spreadsheet is left compressed: unpacking 3 MB is a lot
// for the Worker.
export async function fetchSharedTemplate(kind: TemplateKind, did: string, rkey: string, fetcher: typeof fetch = fetch, whole = true): Promise<SharedTemplate | undefined> {
  const pds = await resolvePds(did, fetcher);
  if (!pds) return undefined;
  const { shareCollection, field } = TEMPLATE_KINDS[kind];
  const query = new URLSearchParams({ repo: did, collection: shareCollection, rkey });
  const response = await fetcher(`${pds}/xrpc/com.atproto.repo.getRecord?${query}`);
  if (!response.ok) return undefined;
  const record = await response.json() as { cid?: string; value?: Rec };
  const stored = record.value?.[field];
  if (!record.value || !isObject(stored)) return undefined;
  const packed = !whole && isPacked(stored) ? stored : undefined;
  const { title, description, body, updatedAt } = templateFrom(kind, packed ? { ...record.value, [field]: {} } : record.value);
  return { did, rkey, pds, cid: record.cid, title, description, updatedAt: updatedAt || undefined, body: packed ?? body };
}
