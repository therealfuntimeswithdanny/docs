import { resolvePds, shareDescription } from './share.ts';

// Document templates. A person's own are cc.coffeencode.docs.template records
// in their private space. Publishing one makes a public copy, a
// cc.coffeencode.docs.templateShare record in their ordinary repo with the
// same rkey, read at /app/templates/{did}/{rkey}. The public copy changes only
// when they update it. Every record made here is built field by field, never
// by copying a record whole: a private template also holds its undo history
// (which has deleted text in it) and where it came from.

export const TEMPLATE_COLLECTION = 'cc.coffeencode.docs.template';
export const TEMPLATE_SHARE_COLLECTION = 'cc.coffeencode.docs.templateShare';

// /app/templates/{rkey} is one of your own (or a starter, by its id),
// /app/templates/{rkey}/edit edits it, /app/templates/{did}/{rkey} is public.
export const TEMPLATE_ROUTE = /^\/app\/templates\/([^/]+)\/?$/;
export const TEMPLATE_EDIT_ROUTE = /^\/app\/templates\/([^/]+)\/edit\/?$/;
export const SHARED_TEMPLATE_ROUTE = /^\/app\/templates\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~:-]{1,512})\/?$/;
export const templatePath = (rkey: string) => `/app/templates/${encodeURIComponent(rkey)}`;
export const templateEditPath = (rkey: string) => `${templatePath(rkey)}/edit`;
export const sharedTemplatePath = (did: string, rkey: string) => `/app/templates/${did}/${encodeURIComponent(rkey)}`;
export const templatePreviewImagePath = (did: string, rkey: string) => `/og/template/${did}/${encodeURIComponent(rkey)}.png`;
export const templateShareUri = (did: string, rkey: string) => `at://${did}/${TEMPLATE_SHARE_COLLECTION}/${rkey}`;

export const UNTITLED_TEMPLATE = 'Untitled template';
export const TITLE_MAX = 500;
export const DESCRIPTION_MAX = 300;

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const str = (value: unknown) => (typeof value === 'string' ? value : '');

export type Template = {
  title: string;
  description: string;
  document: Rec;
  createdAt: string;
  updatedAt: string;
  // The public template this was saved from (an at:// URI).
  source?: string;
};

// The lexicons count graphemes, which are never more than the code points
// counted here.
export const cleanTitle = (value: unknown) => [...str(value).replace(/\s+/g, ' ').trim()].slice(0, TITLE_MAX).join('').trim();
export const cleanDescription = (value: unknown) => [...str(value).trim()].slice(0, DESCRIPTION_MAX).join('').trim();

// The account and record a public template's URI names, if it is one.
export function parseTemplateUri(uri: unknown): { did: string; rkey: string } | undefined {
  const match = str(uri).match(/^at:\/\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/cc\.coffeencode\.docs\.templateShare\/([a-zA-Z0-9._~:-]{1,512})$/);
  return match ? { did: match[1], rkey: match[2] } : undefined;
}

// A template record, private or public, read leniently.
export function templateFrom(record: Rec): Template {
  const document = isObject(record.document) ? record.document : {};
  const named = [record.title, document.title].map(cleanTitle).find((title) => title && title !== 'Untitled');
  const createdAt = str(record.createdAt);
  return {
    title: named || UNTITLED_TEMPLATE,
    description: cleanDescription(record.description),
    document,
    createdAt,
    updatedAt: str(record.updatedAt) || createdAt,
    ...(parseTemplateUri(record.source) ? { source: str(record.source) } : {}),
  };
}

// The body of a document under a new title and author, and nothing else.
const bodyOf = (document: Rec, title: string, author?: string): Rec => ({
  $type: 'pub.leaflet.document',
  ...(author ? { author } : {}),
  title,
  pages: Array.isArray(document.pages) ? document.pages : [],
});

// A new private template: from a document, or from someone's public template
// (then `source` says which).
export function newTemplateRecord(from: { title: string; description?: string; document: Rec; source?: string }, did: string, now: string): Rec {
  const title = cleanTitle(from.title) || UNTITLED_TEMPLATE;
  const description = cleanDescription(from.description);
  return {
    createdAt: now,
    updatedAt: now,
    title,
    ...(description ? { description } : {}),
    document: bodyOf(from.document, title, did),
    ...(parseTemplateUri(from.source) ? { source: from.source } : {}),
  };
}

// The same template under another name and description. Its undo history is
// dropped, since that has the old title in it.
export function renamedTemplateRecord(record: Rec, details: { title: string; description: string }, now: string): Rec {
  const title = cleanTitle(details.title) || UNTITLED_TEMPLATE;
  const description = cleanDescription(details.description);
  const { editorHistory: _history, description: _description, ...rest } = record;
  return {
    ...rest,
    title,
    ...(description ? { description } : {}),
    document: { ...(isObject(record.document) ? record.document : {}), title },
    updatedAt: now,
  };
}

// The public copy of a private template. `existing` is the one it replaces.
export function publicTemplateRecord(record: Rec, did: string, now: string, existing?: Rec): Rec {
  const template = templateFrom(record);
  return {
    createdAt: str(existing?.createdAt) || now,
    updatedAt: template.updatedAt || now,
    title: template.title,
    ...(template.description ? { description: template.description } : {}),
    document: bodyOf(template.document, template.title, did),
  };
}

// Whether a private template has changed since its public copy was made.
export const changedSincePublished = (record: Rec, published: Rec) =>
  templateFrom(record).updatedAt !== str(published.updatedAt);

// A new document made from a template, private or public: its name and body,
// with no folder, tags or history.
export function documentFromTemplate(template: Pick<Template, 'title' | 'document'>, did: string, now: string): Rec {
  return {
    createdAt: now,
    updatedAt: now,
    title: template.title,
    document: bodyOf(template.document, template.title, did),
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
  document: Rec;
};

export const templateShareDescription = (template: Pick<SharedTemplate, 'description' | 'document'>) =>
  template.description || shareDescription(template.document);

// Reads a public template straight from its author's PDS.
export async function fetchSharedTemplate(did: string, rkey: string, fetcher: typeof fetch = fetch): Promise<SharedTemplate | undefined> {
  const pds = await resolvePds(did, fetcher);
  if (!pds) return undefined;
  const query = new URLSearchParams({ repo: did, collection: TEMPLATE_SHARE_COLLECTION, rkey });
  const response = await fetcher(`${pds}/xrpc/com.atproto.repo.getRecord?${query}`);
  if (!response.ok) return undefined;
  const body = await response.json() as { cid?: string; value?: Rec };
  if (!body.value || !isObject(body.value.document)) return undefined;
  const { title, description, document, updatedAt } = templateFrom(body.value);
  return { did, rkey, pds, cid: body.cid, title, description, updatedAt: updatedAt || undefined, document };
}

