-- Custom domains (see src/worker/domains.ts). Anyone may add a hostname, but
-- only one account can have proved it's theirs.
CREATE TABLE IF NOT EXISTS domains (
  hostname TEXT NOT NULL,
  did TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  cf_id TEXT,
  created_at INTEGER NOT NULL,
  activated_at INTEGER,
  PRIMARY KEY (hostname, did)
);
CREATE UNIQUE INDEX IF NOT EXISTS domains_owner ON domains (hostname) WHERE status <> 'pending';
CREATE INDEX IF NOT EXISTS domains_did ON domains (did);
-- What each account serves from its domains: a file is on one domain at most.
CREATE TABLE IF NOT EXISTS domain_items (
  did TEXT NOT NULL,
  kind TEXT NOT NULL,
  rkey TEXT NOT NULL,
  hostname TEXT NOT NULL,
  slug TEXT,
  PRIMARY KEY (did, kind, rkey)
);
CREATE UNIQUE INDEX IF NOT EXISTS domain_items_slug ON domain_items (hostname, slug);
