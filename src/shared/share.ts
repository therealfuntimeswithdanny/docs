// Shared documents: a public cc.coffeencode.docs.share record in the owner's
// repo, read at /app/document/{did}/{rkey}. The Worker uses this to write the
// link preview tags; the browser uses it to show the document.

import { iconIn } from './icons.ts';

export const SHARE_COLLECTION = 'cc.coffeencode.docs.share';
export const SHARED_ROUTE = /^\/app\/document\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/([a-zA-Z0-9._~:-]{1,512})\/?$/;

export const sharedPath = (did: string, rkey: string) => `/app/document/${did}/${encodeURIComponent(rkey)}`;
export const previewImagePath = (did: string, rkey: string) => `/og/${did}/${encodeURIComponent(rkey)}.png`;

export const COMMENT_COLLECTION = 'cc.coffeencode.docs.comment';
export const shareUri = (did: string, rkey: string) => `at://${did}/${SHARE_COLLECTION}/${rkey}`;

export type SharedDocument = {
  did: string;
  rkey: string;
  pds: string;
  cid?: string;
  title: string;
  updatedAt?: string;
  document: Record<string, unknown>;
  // The Commenter role: people with the link may comment.
  allowComments?: boolean;
  // Comments the owner removed (at:// URIs).
  hiddenComments?: string[];
};

export const hiddenCommentsOf = (value: unknown): string[] => (Array.isArray(value)
  ? value.filter((uri): uri is string => typeof uri === 'string' && uri.startsWith('at://')).slice(0, 1000)
  : []);

type Block = Record<string, unknown>;
const str = (value: unknown) => (typeof value === 'string' ? value : '');

// A block's text without the ":name:" its icons are stored as.
function withoutIcons(plaintext: string, facets: unknown): string {
  const ranges = (Array.isArray(facets) ? facets : [])
    .filter((facet) => iconIn(facet?.features))
    .map((facet) => facet.index as { byteStart: number; byteEnd: number })
    .sort((a, b) => b.byteStart - a.byteStart);
  if (!ranges.length) return plaintext;
  let bytes = [...new TextEncoder().encode(plaintext)];
  for (const { byteStart, byteEnd } of ranges) bytes = [...bytes.slice(0, byteStart), ...bytes.slice(byteEnd)];
  return new TextDecoder().decode(new Uint8Array(bytes));
}

// The plain text lines of a block, in reading order.
function blockLines(block: Block): string[] {
  if (typeof block.plaintext === 'string') return [withoutIcons(block.plaintext, block.facets)];
  if (Array.isArray(block.children)) {
    return block.children.flatMap((item) => {
      const entry = item as { content?: Block; children?: unknown };
      return [
        ...(entry.content ? blockLines(entry.content) : []),
        ...(Array.isArray(entry.children) ? blockLines({ children: entry.children }) : []),
      ];
    });
  }
  return [];
}

// All the text of the body, for apps that index a post. Unlike the preview
// below it has what's in tables.
export function blockText(document: Record<string, unknown>): string {
  const pages = Array.isArray(document.pages) ? document.pages as Array<{ blocks?: Array<{ block?: Block }> }> : [];
  return (pages[0]?.blocks || []).flatMap(({ block }) => {
    if (!block) return [];
    if (!Array.isArray(block.rows)) return [blockLines(block).join('\n')];
    return [(block.rows as Array<{ cells?: Block[] }>).map(({ cells }) => (cells ?? []).map((cell) => blockLines(cell).join(' ')).join('\t')).join('\n')];
  }).filter((text) => text.trim()).join('\n\n');
}

// The first two non-empty lines of the body, for the link preview.
export function shareDescription(document: Record<string, unknown>, maxLength = 200): string {
  const pages = Array.isArray(document.pages) ? document.pages as Array<{ blocks?: Array<{ block?: Block }> }> : [];
  const lines = (pages[0]?.blocks || [])
    .flatMap((wrapper) => (wrapper?.block ? blockLines(wrapper.block) : []))
    .flatMap((text) => text.split('\n'))
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 2);
  const text = lines.join(' ');
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

export const shareTitle = (record: Record<string, unknown>) => {
  const document = record.document as Record<string, unknown> | undefined;
  return (str(record.title) || str(document?.title)).trim() || 'Untitled document';
};

// Finds the PDS that hosts an account, from its DID document.
export async function resolvePds(did: string, fetcher: typeof fetch = fetch): Promise<string | undefined> {
  let url: string;
  if (did.startsWith('did:plc:')) url = `https://plc.directory/${did}`;
  else if (did.startsWith('did:web:')) {
    const host = decodeURIComponent(did.slice('did:web:'.length));
    if (!/^[a-zA-Z0-9.-]+(:\d+)?$/.test(host)) return undefined;
    url = `https://${host}/.well-known/did.json`;
  } else return undefined;
  const response = await fetcher(url);
  if (!response.ok) return undefined;
  const doc = await response.json() as { service?: Array<{ id?: string; type?: string; serviceEndpoint?: unknown }> };
  const service = doc.service?.find((entry) => entry.id?.endsWith('#atproto_pds') && entry.type === 'AtprotoPersonalDataServer');
  const endpoint = typeof service?.serviceEndpoint === 'string' ? service.serviceEndpoint.replace(/\/+$/, '') : undefined;
  return endpoint && /^https:\/\//.test(endpoint) ? endpoint : undefined;
}

// Reads a shared document straight from its owner's PDS.
export async function fetchSharedDocument(did: string, rkey: string, fetcher: typeof fetch = fetch): Promise<SharedDocument | undefined> {
  const pds = await resolvePds(did, fetcher);
  if (!pds) return undefined;
  const query = new URLSearchParams({ repo: did, collection: SHARE_COLLECTION, rkey });
  const response = await fetcher(`${pds}/xrpc/com.atproto.repo.getRecord?${query}`);
  if (!response.ok) return undefined;
  const body = await response.json() as { cid?: string; value?: Record<string, unknown> };
  const value = body.value;
  if (!value || typeof value.document !== 'object' || !value.document) return undefined;
  return {
    did, rkey, pds,
    cid: body.cid,
    title: shareTitle(value),
    updatedAt: str(value.updatedAt) || undefined,
    document: value.document as Record<string, unknown>,
    allowComments: value.allowComments === true,
    hiddenComments: hiddenCommentsOf(value.hiddenComments),
  };
}

export const publicBlobUrl = (pds: string, did: string, cid: string) =>
  `${pds}/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did, cid })}`;
