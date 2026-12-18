// recompute-standings' work: rank a closed night again after an organizer corrected a game, and
// write the table and the season again. The write is rewrite_night_results() in the database,
// which re-checks under a lock on the night.
import { unfinishedGames } from "../../../packages/rules/src/index.ts";
import type { Caller, Client } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";
import { loadNightState, loadRatingsAtStart, roundsReached } from "../_shared/night-state.ts";
import { booleanAnswer, FSC, retryWhileTheNightMoves } from "../_shared/retry.ts";
import { seenResults } from "../_shared/swiss.ts";
import { closingInput, nightResults, readResults, type ResultView, scoringFor } from "../_shared/results.ts";

export interface RecomputeAnswer {
  eventId: string;
  /** False when the table came out the same as before. */
  changed: boolean;
  rounds: number;
  results: ResultView[];
}

/** The refusals from rewrite_night_results() the night can explain, so it is read again. */
const RETRY_ON = [FSC.NIGHT_CHANGED, FSC.NOT_SETTLED, FSC.WRONG_NIGHT];

export async function recomputeStandings(admin: Client, caller: Caller, eventId: string): Promise<RecomputeAnswer> {
  const busy = "The meetup kept changing while its table was being worked out. Try again.";
  return await retryWhileTheNightMoves({ retryOn: RETRY_ON, busy }, async (write) => {
    const state = await loadNightState(admin, eventId);
    if (state.event.status !== "closed") {
      throw new HttpError("cannot-recompute", "Only a closed meetup's table is worked out again.", {
        status: state.event.status,
      });
    }
    // A Ladder night's table moved the ladder, and the nights after it moved on from there: working
    // one out again is not built.
    if (state.event.format === "ladder") {
      throw new HttpError("cannot-recompute", "A Ladder night's table is not worked out again.", {
        format: state.event.format,
      });
    }
    const unfinished = unfinishedGames(closingInput(state).games);
    if (unfinished.length > 0) {
      throw new HttpError("cannot-recompute", "A game of the meetup is not settled.", { blockers: unfinished });
    }

    const points = await scoringFor(admin, state, "cannot-recompute");
    const results = nightResults(state, await loadRatingsAtStart(admin, state), points);
    const changed = await write(
      admin.rpc("rewrite_night_results", {
        p_event: eventId,
        p_results: results,
        p_expected: seenResults(state),
        p_actor: caller.userId,
      }),
      booleanAnswer("rewrite_night_results", "changed"),
    );
    return { eventId, changed, rounds: roundsReached(state), results: await readResults(admin, eventId) };
  });
}
