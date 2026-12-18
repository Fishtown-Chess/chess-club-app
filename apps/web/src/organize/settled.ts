// Who settled what on the results board. The database audits every change an organizer makes
// to a game or a no-show claim; these rules read the audit rows for a night's games
// and keep the latest organizer action on each, in plain words. No React and no Supabase:
// supabase-organize.ts reads the rows, and the demo keeps its own.
import { clubTimeZone } from "../club/club";
import { clockTime, clubDate, type BoardResult } from "../events/events";

/** What an organizer last did to a game. */
export type SettledAction =
  /** Set the result: a table with no phone, a dispute settled, a correction. */
  | { kind: "result"; result: BoardResult }
  /** Sent the game back to no result, so its players report again. */
  | { kind: "reopened" }
  /** Put back the player's report their own result had taken the place of: the Undo of a result on a reported row. */
  | { kind: "restored" }
  /** Upheld or rejected a no-show claim on it. */
  | { kind: "claim"; upheld: boolean };

/** The latest thing an organizer did to one game: what, who and when. */
export interface Settled {
  gameId: string;
  action: SettledAction;
  /** The organizer's name. */
  by: string;
  /** An instant. */
  at: string;
}

/** One audit row about a game or a no-show claim, as `audit_log` holds it. */
export interface SettledAuditRow {
  /** The row's id in the log, to order rows written at the same instant. */
  id: number;
  at: string;
  actorId: string;
  table: string;
  action: string;
  oldValue: unknown;
  newValue: unknown;
}

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const RESULTS: readonly string[] = ["1-0", "0-1", "1/2-1/2", "+/-", "-/+", "-/-"];

/**
 * What an audit row says an organizer did to a game, or null when it is not an organizer settling
 * it. Not counted: a game paired or taken back, a report finalized by pairing or closing (the
 * functions write those rows with no `finalized_by`, as the players' report stands), a change that
 * leaves the result as it was (a player's account removed), a claim made rather than settled.
 */
export function settledBy(row: SettledAuditRow): { gameId: string; action: SettledAction } | null {
  if (row.action !== "UPDATE") return null;
  const before = object(row.oldValue);
  const after = object(row.newValue);
  if (row.table === "no_show_claims") {
    const gameId = after.game_id;
    if (typeof gameId !== "string" || before.status !== "pending") return null;
    if (after.status === "confirmed") return { gameId, action: { kind: "claim", upheld: true } };
    if (after.status === "rejected") return { gameId, action: { kind: "claim", upheld: false } };
    return null;
  }
  if (row.table !== "games" || typeof after.id !== "string") return null;
  const gameId = after.id;
  if (after.result_status === "pending") return before.result_status === "pending" ? null : { gameId, action: { kind: "reopened" } };
  // A final game back to a player's report, waiting or disputed: only restore_report() writes that.
  if (before.result_status === "final" && (after.result_status === "submitted" || after.result_status === "flagged")) {
    return { gameId, action: { kind: "restored" } };
  }
  if (after.result_status !== "final" || typeof after.result !== "string" || !RESULTS.includes(after.result)) return null;
  const result = after.result as BoardResult;
  // Made final by this write: by the organizer's own hand only, not by pairing or closing.
  if (before.result_status !== "final") return after.finalized_by === row.actorId ? { gameId, action: { kind: "result", result } } : null;
  // A correction to a final game.
  return before.result !== after.result ? { gameId, action: { kind: "result", result } } : null;
}

/** Which of two actions in the same instant names it: an upheld claim, then anything else, then a rejected claim. */
const rank = (action: SettledAction) => (action.kind !== "claim" ? 1 : action.upheld ? 2 : 0);

/**
 * The latest organizer action on each game, from its audit rows, with the organizer's name. When a
 * claim is upheld, the database makes the game a forfeit in the same instant; the claim says more,
 * so it wins a tie. When an organizer sets a result over a claim made a moment before, the database
 * rejects the claim in the same instant; the result is what they did, so it wins that tie.
 */
export function latestSettled(rows: readonly SettledAuditRow[], nameOf: (userId: string) => string): Map<string, Settled> {
  const latest = new Map<string, { row: SettledAuditRow; action: SettledAction }>();
  const later = (a: { row: SettledAuditRow; action: SettledAction }, b: { row: SettledAuditRow; action: SettledAction }) => {
    const at = Date.parse(a.row.at) - Date.parse(b.row.at);
    if (at !== 0) return at > 0;
    const first = rank(a.action) - rank(b.action);
    return first !== 0 ? first > 0 : a.row.id > b.row.id;
  };
  for (const row of rows) {
    const settled = settledBy(row);
    if (!settled) continue;
    const candidate = { row, action: settled.action };
    const current = latest.get(settled.gameId);
    if (!current || later(candidate, current)) latest.set(settled.gameId, candidate);
  }
  return new Map(
    [...latest].map(([gameId, { row, action }]) => [gameId, { gameId, action, by: nameOf(row.actorId), at: row.at }]),
  );
}

/** A result as "Set to ..." words it, on the results board and in the line after a result is entered. */
export const SET_TO: Record<BoardResult, string> = {
  "1-0": "1-0",
  "0-1": "0-1",
  "1/2-1/2": "½-½",
  "+/-": "1-0 by forfeit",
  "-/+": "0-1 by forfeit",
  "-/-": "neither came",
};

/** "on Thu, Nov 12" for a day other than today's, in the club's time; nothing for today. */
function dayOf(at: string, now: Date): string {
  const when = new Date(at);
  if (clubDate(when) === clubDate(now)) return "";
  const day = new Intl.DateTimeFormat("en-US", { timeZone: clubTimeZone(), weekday: "short", month: "short", day: "numeric" }).format(when);
  return ` on ${day}`;
}

/**
 * Who settled a game and when, in the club's time: "Set to ½-½ by Priya Raman at 8:42 PM.",
 * "Claim upheld by Priya Raman at 8:40 PM.". A day other than today's is named.
 */
export function settledLine(settled: Settled, now: Date): string {
  const what =
    settled.action.kind === "result"
      ? `Set to ${SET_TO[settled.action.result]}`
      : settled.action.kind === "reopened"
        ? "Sent back to no result"
        : settled.action.kind === "restored"
          ? "Put back as reported"
          : settled.action.upheld
            ? "Claim upheld"
            : "Claim rejected";
  return `${what} by ${settled.by}${dayOf(settled.at, now)} at ${clockTime(settled.at)}.`;
}
