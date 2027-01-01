import type { OAuthSession } from '@atproto/oauth-client-browser';
import { cdnAvatar } from '../shared/cdn.ts';
import type { TextAnchor } from '../shared/anchors.ts';
import { cellAnchorFrom, type CellAnchor } from '../shared/cellAnchor.ts';
import { iconFacets, type PlacedIcon, placedIcons } from '../shared/commentIcons.ts';
import { type SlideAnchor, slideAnchorFrom } from '../shared/slideAnchor.ts';
import { COMMENT_COLLECTION, resolvePds } from '../shared/share.ts';
import { PermissionError } from './store.ts';

// Comments on shared documents, spreadsheets and presentations. Each one is a public cc.coffeencode.docs.comment
// record in the commenter's own repo, pointing at the share record. AT Drive: Docs finds
// them through Constellation's backlink index, then reads each from its
// author's PDS (so a deleted comment disappears even if the index lags).

const CONSTELLATION = 'https://constellation.microcosm.blue';
const MAX_PAGES = 5;
export const MAX_COMMENT_LENGTH = 3000;

export type CommentAuthor = { did: string; handle?: string; displayName?: string; avatar?: string };
export type DocComment = {
  uri: string;
  did: string;
  rkey: string;
  text: string;
  // The ":name:"s in the text that are icons.
  icons?: PlacedIcon[];
  anchor?: TextAnchor;
  // On a spreadsheet, the cell it's on.
  cell?: CellAnchor;
  // On a presentation, the slide or the thing on it.
  slide?: SlideAnchor;
  createdAt: string;
  author: CommentAuthor;
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');

const pdsCache = new Map<string, Promise<string | undefined>>();
const pdsFor = (did: string) => {
  let pending = pdsCache.get(did);
  if (!pending) { pending = resolvePds(did).catch(() => undefined); pdsCache.set(did, pending); }
  return pending;
};

async function backlinks(subject: string): Promise<Array<{ did: string; rkey: string }>> {
  const found: Array<{ did: string; rkey: string }> = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ subject, source: `${COMMENT_COLLECTION}:subject.uri`, limit: '100' });
    if (cursor) query.set('cursor', cursor);
    const response = await fetch(`${CONSTELLATION}/xrpc/blue.microcosm.links.getBacklinks?${query}`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`The comment index is unavailable (${response.status}).`);
    const body = await response.json() as { records?: Array<{ did?: unknown; rkey?: unknown }>; cursor?: unknown };
    for (const record of body.records || []) {
      if (typeof record.did === 'string' && typeof record.rkey === 'string') found.push({ did: record.did, rkey: record.rkey });
    }
    cursor = typeof body.cursor === 'string' && body.cursor ? body.cursor : undefined;
    if (!cursor) break;
  }
  return found;
}

const parseAnchor = (value: unknown): TextAnchor | undefined => {
  const anchor = value as Record<string, unknown> | undefined;
  const quote = str(anchor?.quote);
  return quote ? { quote, prefix: str(anchor?.prefix), suffix: str(anchor?.suffix) } : undefined;
};

async function readComment(did: string, rkey: string, subject: string): Promise<DocComment | undefined> {
  const pds = await pdsFor(did);
  if (!pds) return undefined;
  const query = new URLSearchParams({ repo: did, collection: COMMENT_COLLECTION, rkey });
  const response = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${query}`).catch(() => undefined);
  if (!response?.ok) return undefined;
  const { value } = await response.json() as { value?: Record<string, unknown> };
  const text = str(value?.text).trim().slice(0, MAX_COMMENT_LENGTH);
  if (!value || !text || str((value.subject as { uri?: unknown } | undefined)?.uri) !== subject) return undefined;
  return {
    uri: `at://${did}/${COMMENT_COLLECTION}/${rkey}`,
    did,
    rkey,
    text,
    icons: placedIcons(str(value.text), value.facets, text),
    anchor: parseAnchor(value.anchor),
    cell: cellAnchorFrom(value.cell),
    slide: slideAnchorFrom(value.slide),
    createdAt: str(value.createdAt),
    author: { did },
  };
}

// Handles, names and avatars, 25 accounts per request.
async function withAuthors(comments: DocComment[]): Promise<DocComment[]> {
  const dids = [...new Set(comments.map((comment) => comment.did))];
  const profiles = new Map<string, CommentAuthor>();
  for (let index = 0; index < dids.length; index += 25) {
    const query = new URLSearchParams();
    dids.slice(index, index + 25).forEach((did) => query.append('actors', did));
    try {
      const response = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?${query}`);
      if (!response.ok) continue;
      const body = await response.json() as { profiles?: Array<Record<string, unknown>> };
      for (const profile of body.profiles || []) {
        const did = str(profile.did);
        if (did) profiles.set(did, { did, handle: str(profile.handle) || undefined, displayName: str(profile.displayName).trim() || undefined, avatar: cdnAvatar(profile.avatar) });
      }
    } catch { /* names are a nicety */ }
  }
  return comments.map((comment) => ({ ...comment, author: profiles.get(comment.did) || comment.author }));
}

// `subject`: the address of the share record they're on.
export async function listComments(subject: string, hidden: string[] = []): Promise<DocComment[]> {
  const hiddenSet = new Set(hidden);
  const links = (await backlinks(subject)).filter((link) => !hiddenSet.has(`at://${link.did}/${COMMENT_COLLECTION}/${link.rkey}`));
  const comments: DocComment[] = [];
  // A few at a time, so a long thread doesn't open a hundred connections.
  for (let index = 0; index < links.length; index += 8) {
    const batch = await Promise.all(links.slice(index, index + 8).map((link) => readComment(link.did, link.rkey, subject)));
    comments.push(...batch.filter((comment): comment is DocComment => Boolean(comment)));
  }
  return withAuthors(comments.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
}

async function call(session: OAuthSession, nsid: string, body: Record<string, unknown>) {
  const response = await session.fetchHandler(`/xrpc/${nsid}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (response.ok) return payload || {};
  const text = [payload?.error, payload?.message].filter((part) => typeof part === 'string').join(': ') || `${response.status}`;
  if (response.status === 401 || response.status === 403 || /scope|Forbidden|AuthMissing/i.test(text)) {
    throw new PermissionError('AT Drive: Docs doesn\'t have permission to post comments yet. Sign out, then sign in again and approve the new permission.');
  }
  throw new Error(text);
}

export async function postComment(
  session: OAuthSession,
  subject: { uri: string; cid: string },
  text: string,
  on: { anchor?: TextAnchor; cell?: CellAnchor; slide?: SlideAnchor } = {},
  // Says which icons the text has (commentIcons.ts).
  findIcons?: (text: string) => Promise<PlacedIcon[]>,
): Promise<DocComment> {
  const trimmed = text.trim().slice(0, MAX_COMMENT_LENGTH);
  if (!trimmed) throw new Error('Write a comment first.');
  const icons = await findIcons?.(trimmed) ?? [];
  const createdAt = new Date().toISOString();
  const record: Record<string, unknown> = { $type: COMMENT_COLLECTION, subject, text: trimmed, createdAt };
  if (icons.length) record.facets = iconFacets(trimmed, icons);
  if (on.anchor) record.anchor = on.anchor;
  if (on.cell) record.cell = on.cell;
  if (on.slide) record.slide = on.slide;
  const result = await call(session, 'com.atproto.repo.createRecord', { repo: session.did, collection: COMMENT_COLLECTION, record, validate: false });
  const uri = str(result.uri);
  return {
    uri, did: session.did, rkey: uri.split('/').pop() || '', text: trimmed, icons, ...on, createdAt, author: { did: session.did },
  };
}

export async function deleteComment(session: OAuthSession, rkey: string) {
  await call(session, 'com.atproto.repo.deleteRecord', { repo: session.did, collection: COMMENT_COLLECTION, rkey });
}

// The signed-in commenter's own name and avatar for a comment just posted.
export async function withMyName(comment: DocComment): Promise<DocComment> {
  try {
    const response = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(comment.did)}`);
    if (!response.ok) return comment;
    const profile = await response.json() as { handle?: string; displayName?: string; avatar?: string };
    return { ...comment, author: { did: comment.did, handle: profile.handle, displayName: profile.displayName?.trim() || undefined, avatar: cdnAvatar(profile.avatar) } };
  } catch { return comment; }
}

export const authorName = (author: CommentAuthor) => author.displayName || (author.handle ? `@${author.handle}` : author.did);
