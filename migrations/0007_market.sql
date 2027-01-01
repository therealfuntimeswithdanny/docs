-- The template marketplace (src/worker/market.ts): an index of the public
-- template and like records on people's own accounts, which can be made again
-- from those, and who has used a template, which can't. `seen` is when the
-- newest version of a record that we know of was seen, in microseconds, so an
-- older one never takes its place; a deleted one stays as `gone` for a while for
-- the same reason. `away`: its account is deactivated or taken down.
CREATE TABLE IF NOT EXISTS market_templates (
  uri TEXT PRIMARY KEY,
  did TEXT NOT NULL,
  kind TEXT NOT NULL,
  rkey TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  tags TEXT NOT NULL,
  search TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  listed INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  gone INTEGER NOT NULL DEFAULT 0,
  away INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  uses INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS market_templates_did ON market_templates (did);
CREATE TABLE IF NOT EXISTS market_likes (
  did TEXT NOT NULL,
  rkey TEXT NOT NULL,
  subject TEXT NOT NULL,
  seen INTEGER NOT NULL,
  gone INTEGER NOT NULL DEFAULT 0,
  away INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (did, rkey)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS market_likes_subject ON market_likes (subject);
-- `who` is a hash of the account and the template, to count each account once.
CREATE TABLE IF NOT EXISTS market_uses (
  uri TEXT NOT NULL,
  who TEXT NOT NULL,
  PRIMARY KEY (uri, who)
) WITHOUT ROWID;
-- Kept out by whoever runs the site: a template's address, or an account's DID.
CREATE TABLE IF NOT EXISTS market_hidden (
  target TEXT PRIMARY KEY,
  at INTEGER NOT NULL
) WITHOUT ROWID;
-- How far the live feed has been read, in microseconds, and when what was there
-- before it was last loaded, and last asked for.
CREATE TABLE IF NOT EXISTS market_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cursor INTEGER NOT NULL,
  filled_at INTEGER NOT NULL,
  tried_at INTEGER NOT NULL
);
