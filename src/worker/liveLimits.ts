import { DEFAULT_CAP_HOURS, DEFAULT_USER_HOURS, type EndReason, MAX_MESSAGES, MESSAGES_PER_HOUR, monthOf } from '../shared/live.ts';

// How much live editing someone may still use this month. Time counts for
// whoever made the group or shared the document, whoever is writing in it. Two
// limits apply: their own, and one for everyone together, which is what keeps
// the cost down.

type Row = { own_seconds: number | null; own_messages: number | null; hours: number | null; seconds: number; messages: number; cap: number | null };

export const useQuery = (db: D1Database, owner: string) => db.prepare(`SELECT
    (SELECT seconds FROM live_usage WHERE month = ?1 AND owner = ?2) AS own_seconds,
    (SELECT messages FROM live_usage WHERE month = ?1 AND owner = ?2) AS own_messages,
    (SELECT hours FROM live_limits WHERE did = ?2) AS hours,
    (SELECT COALESCE(SUM(seconds), 0) FROM live_usage WHERE month = ?1) AS seconds,
    (SELECT COALESCE(SUM(messages), 0) FROM live_usage WHERE month = ?1) AS messages,
    (SELECT cap_hours FROM live_settings WHERE id = 1) AS cap`).bind(monthOf(Date.now()), owner);

// `stop`: why nobody can edit together in what they made, if so.
export type Use = { seconds: number; hours: number; everyone: boolean; stop?: EndReason };
export function useOf(result: D1Result<unknown>): Use {
  const row = result.results[0] as Row;
  const seconds = row.own_seconds ?? 0, hours = row.hours ?? DEFAULT_USER_HOURS;
  const everyone = row.seconds >= (row.cap ?? DEFAULT_CAP_HOURS) * 3600 || row.messages >= MAX_MESSAGES;
  const own = seconds >= hours * 3600 || (row.own_messages ?? 0) >= hours * MESSAGES_PER_HOUR;
  return { seconds, hours, everyone, stop: !hours ? 'withdrawn' : own || everyone ? 'cap' : undefined };
}
