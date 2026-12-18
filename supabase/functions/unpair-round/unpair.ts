// unpair-round's work: take back the latest round while nobody has touched it, so an organizer can
// add a late arrival and pair again. The delete is unpair_round() in the database, which re-checks
// under a lock on the night; when it refuses for a reason the night can explain, the night is read
// again and the checks here give the plain answer.
import { splitRating } from "../../../packages/rules/src/index.ts";
import type { Caller, Client } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";
import { loadNightState, type NightState, pairsBySection, roundSection } from "../_shared/night-state.ts";
import { booleanAnswer, FSC, retryWhileTheNightMoves } from "../_shared/retry.ts";

export interface UnpairRoundAnswer {
  eventId: string;
  round: number;
  /** On a night in sections, the section whose round it was; left out for the night's round and round 1. */
  section?: number;
  /** False when the round was already gone and this call changed nothing. */
  deleted: boolean;
}

/** The refusals from unpair_round() the night can explain, so it is read again. */
const RETRY_ON = [FSC.NOT_SETTLED, FSC.WRONG_ROUND, FSC.WRONG_NIGHT];

/**
 * Boards of a round that someone has played on: a result, a report or a no-show claim. A bye does
 * not count. `roundIds` is every round being taken back: round 1 of a night in sections is two.
 */
export function touchedBoards(state: NightState, roundIds: string | readonly string[]): number[] {
  const reported = new Set(state.reportedGameIds);
  const claimed = new Set(state.claims.map((claim) => claim.gameId));
  const ids = new Set(typeof roundIds === "string" ? [roundIds] : roundIds);
  return [
    ...new Set(
      state.games
        .filter((game) => ids.has(game.roundId))
        .filter((game) =>
          (game.blackId !== null && game.resultStatus !== "pending") || reported.has(game.id) || claimed.has(game.id)
        )
        .map((game) => game.board),
    ),
  ]
    .sort((a, b) => a - b);
}

/**
 * Takes back round `number`. On a night in sections `section` names the section
 * whose round it is from round 2; round 1 is both sections', taken back together.
 */
export async function unpairRound(
  admin: Client,
  caller: Caller,
  eventId: string,
  number: number,
  section?: number,
): Promise<UnpairRoundAnswer> {
  const busy = "The meetup kept changing while the round was being unpaired. Try again.";
  return await retryWhileTheNightMoves({ retryOn: RETRY_ON, busy }, async (write) => {
    const state = await loadNightState(admin, eventId);
    const sectioned = state.event.format === "swiss" && splitRating(state.event.settings) !== null;
    if (section !== undefined && !sectioned) {
      throw new HttpError("bad-request", "This meetup is one section: take its round back without naming one.");
    }
    const own = sectioned && number > 1 ? section : undefined;
    if (sectioned && number > 1 && own === undefined && pairsBySection(state)) {
      throw new HttpError("bad-request", "From round 2 each section's rounds are its own: name the section.");
    }
    // The section's rounds, or the night's: round 1 of a night in sections is one for each section.
    const mine = state.rounds.filter((round) => own === undefined || roundSection(state, round) === own);
    const rounds = mine.filter((candidate) => candidate.number === number);
    if (rounds.length === 0) {
      return { eventId, round: number, deleted: false, ...(own === undefined ? {} : { section: own }) };
    }

    if (state.event.status !== "open") {
      throw new HttpError("cannot-unpair", `The meetup is ${state.event.status}.`, { status: state.event.status });
    }
    // A Ladder night's rounds are every quad's games, and go with its seating (seat-quads).
    if (state.event.format === "ladder") {
      throw new HttpError("cannot-unpair", "A Ladder night's rounds are taken back with its seating.", {
        status: state.event.status,
      });
    }
    const latest = mine.reduce((highest, round) => Math.max(highest, round.number), 0);
    if (latest !== number) {
      throw new HttpError(
        "wrong-round",
        sectioned && own === undefined
          ? "Round 1 is taken back only while neither section has paired round 2."
          : `Only the latest round, round ${latest}, can be unpaired.`,
        { latestRound: latest },
      );
    }
    const boards = touchedBoards(state, rounds.map((round) => round.id));
    if (boards.length > 0) {
      throw new HttpError(
        "cannot-unpair",
        `Round ${number} has started: ${boards.length === 1 ? "board" : "boards"} ${boards.join(", ")}.`,
        { boards },
      );
    }

    const deleted = await write(
      admin.rpc("unpair_round", {
        p_event: eventId,
        p_number: number,
        p_actor: caller.userId,
        ...(own === undefined ? {} : { p_section: own }),
      }),
      booleanAnswer("unpair_round", "deleted"),
    );
    return { eventId, round: number, deleted, ...(own === undefined ? {} : { section: own }) };
  });
}
