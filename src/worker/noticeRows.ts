import type { NoticeKind } from '../shared/notices.ts';

// Leaving someone a notification. The same one again takes the place of the
// last, as new. `sender` is empty when it's from AT Drive itself: whoever runs
// the site isn't named.
type Row = { did: string; kind: NoticeKind; sender?: string; key?: string; hours?: number };

// `when`: a condition on the database (?1 is `did`), to leave it only if that's so.
export const noticeRow = (db: D1Database, { did, kind, sender = '', key = '', hours }: Row, when = '1') => db.prepare(`
    INSERT INTO notices (did, kind, sender, grp, hours, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
    WHERE NOT EXISTS (SELECT 1 FROM notice_blocks WHERE did = ?1 AND blocked = ?3) AND ${when}
    ON CONFLICT (did, kind, sender, grp) DO UPDATE SET hours = excluded.hours, at = excluded.at, seen_at = NULL`)
  .bind(did, kind, sender, key, hours ?? null, Date.now());
