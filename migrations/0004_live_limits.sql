-- Live editing for everyone (src/worker/live.ts): the hours a month someone has
-- when it isn't the usual number (0 turns it off for them), and who has asked
-- for more. live_creators, from when it was by approval, isn't used any more.
CREATE TABLE IF NOT EXISTS live_limits (
  did TEXT PRIMARY KEY,
  hours INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS live_requests (
  did TEXT PRIMARY KEY,
  hours INTEGER NOT NULL,
  note TEXT NOT NULL,
  asked_at INTEGER NOT NULL,
  declined_at INTEGER
) WITHOUT ROWID;
