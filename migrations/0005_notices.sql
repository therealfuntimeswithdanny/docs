-- Notifications (src/worker/notices.ts): who was told about what, and when. No
-- names or titles: the app of whoever gets one looks those up. An empty sender
-- is AT Drive itself. Kept for 90 days.
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY,
  did TEXT NOT NULL,
  kind TEXT NOT NULL,
  sender TEXT NOT NULL,
  grp TEXT NOT NULL,
  hours INTEGER,
  at INTEGER NOT NULL,
  seen_at INTEGER,
  UNIQUE (did, kind, sender, grp)
);
CREATE INDEX IF NOT EXISTS notices_sender ON notices (sender, at);
CREATE INDEX IF NOT EXISTS notices_at ON notices (at);
CREATE TABLE IF NOT EXISTS notice_blocks (
  did TEXT NOT NULL,
  blocked TEXT NOT NULL,
  PRIMARY KEY (did, blocked)
) WITHOUT ROWID;
