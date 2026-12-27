-- Live editing (src/worker/live.ts). Which group creators have it, who is in
-- their groups, how much has been used, and the monthly limit. No file names
-- and nothing anyone typed. (0002 is custom domains.)
CREATE TABLE IF NOT EXISTS live_creators (
  did TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS live_members (
  owner TEXT NOT NULL,
  grp TEXT NOT NULL,
  did TEXT NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (owner, grp, did)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS live_usage (
  month TEXT NOT NULL,
  owner TEXT NOT NULL,
  seconds INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (month, owner)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS live_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cap_hours INTEGER NOT NULL
);
