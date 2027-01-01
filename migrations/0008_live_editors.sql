-- Live editing in Atmosphere Groups (src/worker/live.ts). Who's in one is read
-- from the group itself. Who of them may edit its files is told by the group
-- when it's set up: 'everyone' or 'admins'.
CREATE TABLE IF NOT EXISTS live_editors (
  owner TEXT NOT NULL,
  grp TEXT NOT NULL,
  editors TEXT NOT NULL,
  PRIMARY KEY (owner, grp)
) WITHOUT ROWID;
