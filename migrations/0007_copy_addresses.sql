-- Emailed copies of form responses (src/worker/formCopy.ts): an address gets a
-- code first, and copies once whoever asked has typed it. `who` is a hash of
-- their account and the address together, so neither is kept as it is.
CREATE TABLE IF NOT EXISTS copy_codes (
  who TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  tries INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS copy_addresses (
  who TEXT PRIMARY KEY,
  confirmed_at INTEGER NOT NULL
) WITHOUT ROWID;
