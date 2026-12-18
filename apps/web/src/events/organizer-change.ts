// What an organizer did to a result a game's two players already had:
// changed it to another, or sent it back to no result. Their cards changed with no word
// of why; now they say so (src/routes/your-game.ts words it). The database audits every change an
// organizer makes to a game, and a game's two players may read the rows about it
// (`audit_row_is_mine()`), so the Supabase store reads them; the demo keeps the same changes. Which
// of them the players are told about is worked out here, with no React and no Supabase.
import type { Board, BoardResult } from "./events";

/** A game's result and where it stands, before or after an organizer's change. */
export interface ResultState {
  result: BoardResult | null;
  status: Board["status"];
}

/** One change an organizer made to a game: what it was before and after, and when (an instant). */
export interface StaffMove {
  at: string;
  before: ResultState;
  after: ResultState;
}

/** What the game's players are told. `from` is the result they had. The board has the new one. */
export type OrganizerChange = { kind: "changed"; from: BoardResult } | { kind: "sent-back"; from: BoardResult };

/**
 * An organizer's own result taken back this soon is a slip put right: the results board offers Undo
 * for ten seconds after a first result. The players are not told of either.
 */
export const SLIP_PUT_RIGHT_MS = 60_000;

const same = (a: ResultState, b: ResultState) => a.result === b.result && a.status === b.status;

/** A result the players had: reported, or final. A disputed one was waiting for an organizer to settle it. */
const theyHad = (state: ResultState): state is ResultState & { result: BoardResult } =>
  state.result !== null && (state.status === "submitted" || state.status === "final");

/**
 * What to tell a game's players about the organizers' changes to it, given every one of them,
 * oldest first, and where the game stands now. Only the latest change says anything, and only while
 * the game still stands where it left it: a report since, or a result standing by itself, has moved
 * on from it. The players are told when an organizer:
 * - changed a result they had (reported or final) to another: "changed", from the one they had;
 * - sent a game with a result back to no result, a disputed one too: "sent-back";
 * - sent a result back and then gave the game another: one change, from the one they had.
 * Not: an organizer's first result for a game, a dispute or a no-show claim settled (the card said
 * an organizer would sort it out), a report made final as it was, by pairing or closing, and a
 * first result taken back within a minute (SLIP_PUT_RIGHT_MS).
 */
export function organizerChange(moves: readonly StaffMove[], now: ResultState): OrganizerChange | null {
  // The changes to the result or where it stands, with each slip and its Undo taken out together.
  const kept: StaffMove[] = [];
  for (const move of moves) {
    if (same(move.before, move.after)) continue;
    const slip = kept.at(-1);
    const undoes =
      slip !== undefined &&
      slip.before.status === "pending" &&
      move.after.status === "pending" &&
      same(slip.after, move.before) &&
      Date.parse(move.at) - Date.parse(slip.at) <= SLIP_PUT_RIGHT_MS;
    if (undoes) kept.pop();
    else kept.push(move);
  }
  const last = kept.at(-1);
  if (!last || !same(last.after, now)) return null;
  if (last.after.status === "pending") return last.before.result === null ? null : { kind: "sent-back", from: last.before.result };
  if (last.after.status !== "final" || last.after.result === null) return null;
  if (theyHad(last.before)) return last.before.result === last.after.result ? null : { kind: "changed", from: last.before.result };
  // Given a result straight after it was sent back: one change, from the result they had before.
  const sentBack = kept.at(-2);
  if (last.before.status === "pending" && sentBack && sentBack.after.status === "pending" && theyHad(sentBack.before)) {
    return sentBack.before.result === last.after.result ? null : { kind: "changed", from: sentBack.before.result };
  }
  return null;
}
