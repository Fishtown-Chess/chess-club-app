// pair-round's work: check the night, work the pairings out, write them in one transaction.
//
// The write is write_paired_round() in the database. It re-checks
// the night under a lock on it, and refuses a pairing worked out from results that changed
// meanwhile, or from players who are no longer the ones checked in: someone who left or arrived
// between the read here and the write there. When it refuses for
// a reason the night itself can explain, the night is read again and the checks here give the
// organizer the plain answer.
//
// One check is made here and not there: that no EARLIER round has an unsettled game. The database
// looks at the latest round's games only. It does not need the other, because a game has no result
// exactly while it is pending, a game with no result is the one kind the rules cannot pair over,
// and the database compares every game's result, in every round, with what this pairing was worked
// out from. An earlier game sent back between the read here and the write there is a changed
// result, so the write is refused and the night is read again
// (supabase/tests/25_a_game_sent_back_stops_a_stale_pairing.sql). A dispute or a no-show claim
// raised on an earlier game in that same moment changes no result and is not caught there. That
// leaves the night as it would be had it been raised a moment after the pairing: the round is
// paired from the result as reported, and the dispute holds up the round after it.
import { splitRating } from "../../../packages/rules/src/index.ts";
import type { Caller, Client } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";
import { nightStatus } from "../_shared/night.ts";
import {
  loadNightState,
  loadRatingsAtStart,
  type NightState,
  pairsBySection,
  roundSection,
  sectionState,
  statusInput,
} from "../_shared/night-state.ts";
import { booleanAnswer, FSC, retryWhileTheNightMoves } from "../_shared/retry.ts";
import { sectionPlan, seenResults } from "../_shared/swiss.ts";
import { planRoundOrRefuse, type RoundView, viewRound } from "./plan.ts";

export interface PairRoundAnswer {
  eventId: string;
  /** False when the round was already paired and this call changed nothing. */
  created: boolean;
  round: RoundView;
}

/**
 * The refusals from write_paired_round() the night can explain, so it is read again. A player
 * banned while the round was worked out is one: the ban took their check-in away, and
 * loadNightState() leaves anyone banned out of the room, so the next attempt pairs without them.
 */
export const RETRY_ON = [FSC.NIGHT_CHANGED, FSC.NOT_SETTLED, FSC.WRONG_ROUND, FSC.WRONG_NIGHT, FSC.PLAYER_BANNED];

function answer(state: NightState, number: number, created: boolean, section?: number): PairRoundAnswer {
  const round = viewRound(state, number, section);
  if (!round) throw new Error(`Round ${number} of ${state.event.id} is missing after it was written.`);
  return { eventId: state.event.id, created, round };
}

/**
 * Pairs round `number`. `roundRobin` is the organizer choosing a round robin: it
 * can only be asked of round 1, and is refused when the room does not fit one. A later round needs
 * no asking: it follows how the night has been paired so far. On a night in sections `section`
 * names the section whose next round this is, from round 2; round 1 is paired for both sections at once, and a section asked for with it is
 * not needed.
 */
export async function pairRound(
  admin: Client,
  caller: Caller,
  eventId: string,
  number: number,
  roundRobin = false,
  section?: number,
): Promise<PairRoundAnswer> {
  const busy = "The meetup kept changing while the round was being paired. Try again.";
  return await retryWhileTheNightMoves({ retryOn: RETRY_ON, busy }, async (write) => {
    const whole = await loadNightState(admin, eventId);
    const sectioned = splitRating(whole.event.settings) !== null && whole.event.format === "swiss";
    if (section !== undefined && !sectioned) {
      throw new HttpError("bad-request", "This meetup is one section: pair it without naming one.");
    }
    // From round 2 of a night in sections, the section asked for is the night pairing is about.
    const own = sectioned && section !== undefined && pairsBySection(whole) ? section : undefined;
    // Asked twice, on two phones or by a double tap: the round is there, so say so.
    if (
      whole.rounds.some((round) => round.number === number && (own === undefined || roundSection(whole, round) === own))
    ) {
      return answer(whole, number, false, own);
    }

    // A night in sections needs the ratings to say whether each section can start.
    const ratings = sectioned ? await loadRatingsAtStart(admin, whole) : null;
    const plan = ratings && own !== undefined ? sectionPlan(whole, ratings) : null;
    const state = plan && own !== undefined ? sectionState(whole, plan, own) : whole;
    const status = nightStatus(statusInput(state, ratings ?? undefined));
    if (!status.canPair) {
      throw new HttpError("cannot-pair", `Round ${number} cannot be paired yet.`, {
        blockers: status.blockers,
        nextRound: status.nextRound,
      });
    }
    if (number !== status.nextRound) {
      throw new HttpError("wrong-round", `The next round to pair is round ${status.nextRound}.`, {
        nextRound: status.nextRound,
      });
    }

    const planned = planRoundOrRefuse(
      whole,
      ratings ?? await loadRatingsAtStart(admin, whole),
      status.rounds!,
      number,
      roundRobin,
      own,
    );
    const created = await write(
      admin.rpc("write_paired_round", {
        p_event: eventId,
        p_number: number,
        p_boards: planned.boards,
        // Every game of the night, the other section's too: the database compares them all.
        p_expected: seenResults(whole),
        p_actor: caller.userId,
        p_pairing: planned.pairing,
        // Who the round was paired from: the database refuses with FSC01 if that is no longer who
        // is checked in, and the night is read again. The whole room, as it places anyone new.
        p_checked_in: whole.checkedIn,
        ...(own === undefined ? {} : { p_section: own }),
      }),
      booleanAnswer("write_paired_round", "created"),
    );
    return answer(await loadNightState(admin, eventId), number, created, own);
  });
}
