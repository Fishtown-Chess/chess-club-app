// close-night's work: check the night, rank it, and close it in one transaction.
//
// The write is close_night() in the database. It settles every game,
// writes the results, closes the night and rebuilds the season under a lock on the night, and
// refuses results worked out from a night that changed meanwhile. When it refuses for a reason the
// night itself can explain, the night is read again and the checks here give the plain answer.
import { closingReadiness } from "../../../packages/rules/src/index.ts";
import type { Caller, Client } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";
import { loadNightState, loadRatingsAtStart, roundsReached } from "../_shared/night-state.ts";
import { booleanAnswer, FSC, retryWhileTheNightMoves } from "../_shared/retry.ts";
import { seenResults } from "../_shared/swiss.ts";
import { closingInput, nightResults, readResults, type ResultView, scoringFor } from "../_shared/results.ts";

export interface CloseNightAnswer {
  eventId: string;
  /** False when the night was closed already and this call changed nothing. */
  closed: boolean;
  /** The rounds the night reached: on a night in sections, by the section that played more. */
  rounds: number;
  results: ResultView[];
}

/** The refusals from close_night() the night can explain, so it is read again. */
const RETRY_ON = [FSC.NIGHT_CHANGED, FSC.NOT_SETTLED, FSC.WRONG_NIGHT];

export async function closeNight(admin: Client, caller: Caller, eventId: string): Promise<CloseNightAnswer> {
  const busy = "The meetup kept changing while it was being closed. Try again.";
  return await retryWhileTheNightMoves({ retryOn: RETRY_ON, busy }, async (write) => {
    const state = await loadNightState(admin, eventId);
    // Closed already, by a double tap or another organizer: say so, with the table.
    if (state.event.status === "closed") {
      return { eventId, closed: false, rounds: roundsReached(state), results: await readResults(admin, eventId) };
    }
    const readiness = closingReadiness(closingInput(state));
    if (!readiness.canClose) {
      throw new HttpError("cannot-close", "The meetup cannot be closed yet.", { blockers: readiness.blockers });
    }

    const points = await scoringFor(admin, state, "cannot-close");
    const results = nightResults(state, await loadRatingsAtStart(admin, state), points);
    const closed = await write(
      admin.rpc("close_night", {
        p_event: eventId,
        p_results: results,
        p_expected: seenResults(state),
        p_actor: caller.userId,
      }),
      booleanAnswer("close_night", "closed"),
    );
    return { eventId, closed, rounds: roundsReached(state), results: await readResults(admin, eventId) };
  });
}
