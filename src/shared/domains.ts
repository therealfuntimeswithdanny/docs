// Custom domains: people point their own domain at AT Drive and serve shared
// documents, spreadsheets, presentations and forms from it (see worker/domains.ts). The app
// and the Worker both name things as here.

// Service auth, as for the form log: the caller's own account signs each call.
export const DOMAINS_MANAGE = 'cc.coffeencode.drive.manageDomains';
export const DOMAINS_SERVICE = 'docs_domains';
export const domainsAudience = (origin: string) => `did:web:${new URL(origin).host}#${DOMAINS_SERVICE}`;
export const domainsPath = (did: string, ...parts: string[]) => `/api/domains/${[did, ...parts].map(encodeURIComponent).join('/')}`;

// What a domain's owner points it at, and where they prove it's theirs.
export const DNS_TARGET = 'docs-dns.coffeencode.cc';
export const OWN_ZONE = 'coffeencode.cc';
export const txtName = (hostname: string) => `_atdrive.${hostname}`;
export const txtValue = (did: string) => `did=${did}`;

// pending: added, the TXT record not seen yet. verified: theirs, waiting for
// the CNAME and certificate. active: serving.
export type DomainStatus = 'pending' | 'verified' | 'active';
export type Domain = { hostname: string; status: DomainStatus; createdAt: number };

export const ITEM_KINDS = ['document', 'sheet', 'deck', 'form'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
// Those shown on the domain itself. Answering a form needs signing in, which
// only works on the app's own address.
export type ServedKind = Exclude<ItemKind, 'form'>;
export type DomainItem = { kind: ItemKind; rkey: string; hostname: string; slug?: string };
// `limit`: how many they may have. `mayAsk`: whether there's someone to ask for
// more. `admin`: that's them, and this many people are waiting for an answer.
export type DomainList = {
  domains: Domain[]; items: DomainItem[]; limit: number; mayAsk: boolean;
  request?: { domains: number; askedAt: number; declined: boolean };
  admin?: { waiting: number };
};

// How many each account may have, unless the admin page says otherwise. Those
// not proved yet count too, until they're removed.
export const DEFAULT_DOMAINS = 3;
// Asking for more, in Settings.
export const MAX_ASK_DOMAINS = 50;
export const MAX_DOMAIN_NOTE = 300;
// What Cloudflare for SaaS includes. Each one after that costs money.
export const INCLUDED_DOMAINS = 100;

// For whoever runs the site, on the admin page. `total`: everyone's proved ones.
// `limit` is only there for people with one of their own.
export const DOMAINS_ADMIN_API = '/api/domains-admin';
export type DomainOverview = {
  total: number; each: number;
  requests: Array<{ did: string; domains: number; note: string; askedAt: number; used: number; has: number }>;
  people: Array<{ did: string; used: number; limit?: number }>;
};

export const isItemKind = (value: unknown): value is ItemKind => ITEM_KINDS.includes(value as ItemKind);

// "Example.com", "https://example.com/" → "example.com". Undefined for
// anything that can't be a customer's domain.
export function normalizeHostname(input: string): string | undefined {
  const typed = input.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').replace(/\.$/, '');
  if (!typed || /[\s/\\?#@:*%\[\]]/.test(typed)) return undefined;
  let host: string;
  try { host = new URL(`http://${typed}`).hostname; } catch { return undefined; }
  const labels = host.split('.');
  if (host.length > 253 || labels.length < 2 || /^\d+$/.test(labels.at(-1)!)) return undefined;
  if (!labels.every((label) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return undefined;
  const ours = [OWN_ZONE, 'workers.dev', 'localhost', 'local', 'internal'];
  if (ours.some((zone) => host === zone || host.endsWith(`.${zone}`))) return undefined;
  return host;
}

// A root domain (a guess: co.uk and the like aren't known here) needs a DNS
// provider that allows a CNAME there.
export const looksLikeRoot = (hostname: string) => hostname.split('.').length === 2;

// Paths a custom domain uses itself, so no slug may start with them.
const RESERVED = [...ITEM_KINDS, 'app', 'assets', 'og', 'api', 'favicons', 'favicon.ico', 'theme.js', 'robots.txt', 'cdn-cgi', 'oauth-client-metadata.json'];

// "/Team/Survey/" → "team/survey". Undefined if it can't be an address.
export function normalizeSlug(input: string): string | undefined {
  const slug = input.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  const parts = slug.split('/');
  if (!slug || slug.length > 100 || RESERVED.includes(parts[0])) return undefined;
  return parts.every((part) => /^[a-z0-9][a-z0-9._-]*$/.test(part)) ? slug : undefined;
}

// What a path on a custom domain asks for: /document/{rkey or slug} (and sheet,
// deck, form), or /{slug}. Undefined for the home page and anything unreadable.
export function customPath(pathname: string): { kind?: ItemKind; key: string } | undefined {
  let path: string;
  try { path = decodeURIComponent(pathname).replace(/^\/+|\/+$/g, ''); } catch { return undefined; }
  if (!path) return undefined;
  const typed = path.match(/^(document|sheet|deck|form)\/(.+)$/);
  return typed ? { kind: typed[1] as ItemKind, key: typed[2] } : { key: path };
}

// An item's address on its domain.
export const customUrl = ({ hostname, slug, kind, rkey }: DomainItem) =>
  `https://${hostname}/${slug ?? `${kind}/${encodeURIComponent(rkey)}`}`;

// What the Worker inlines into a page served on a custom domain, since the
// path there doesn't say whose file it is.
export type DomainPage = { kind: ServedKind; did: string; rkey: string; app: string };
