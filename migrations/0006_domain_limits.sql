-- Custom domains (src/worker/domains.ts): how many someone may have when it
-- isn't the usual number, and who has asked for more. As 0004 does for live
-- editing.
CREATE TABLE IF NOT EXISTS domain_limits (
  did TEXT PRIMARY KEY,
  domains INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS domain_requests (
  did TEXT PRIMARY KEY,
  domains INTEGER NOT NULL,
  note TEXT NOT NULL,
  asked_at INTEGER NOT NULL,
  declined_at INTEGER
) WITHOUT ROWID;
