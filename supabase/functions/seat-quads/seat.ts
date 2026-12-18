// seat-quads' work: seat a Ladder night's quads, or take the seating back, in one transaction.
//
// The writes are seat_quads() and unseat_quads() in the database. They
// re-check the night, who is checked in and the season's ladder under a lock on the night, and
// refuse a seating worked out from any of them as they no longer are. When they refuse for a
// reason the night itself can explain, the night is read again and the checks here give the
// organizer the plain answer.
import {
  ladderBoards,
  ladderSeatingReadiness,
  seatLadderNight,
  type SeatQuadsAnswer,
  type UnseatQuadsAnswer,
} from "../../../packages/rules/src/index.ts";
import type { Caller, Client } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";
import { clubRatings, loadLadderNight, quadViews, touchedGames } from "../_shared/ladder.ts";
import { loadNightState } from "../_shared/night-state.ts";
import { booleanAnswer, FSC, retryWhileTheNightMoves } from "../_shared/retry.ts";

/**
 * The refusals from seat_quads() the night can explain, so it is read again: who is checked in or
 * the ladder changed, another night of the season was seated, the night changed status, or a player
 * was banned meanwhile (the ban took their check-in away).
 */
const SEAT_RETRY_ON = [FSC.NIGHT_CHANGED, FSC.WRONG_NIGHT, FSC.PLAYER_BANNED];

/** The refusals from unseat_quads() the night can explain: someone played, or the night changed status. */
const UNSEAT_RETRY_ON = [FSC.NOT_SETTLED, FSC.WRONG_NIGHT];

async function answer(admin: Client, eventId: string, created: boolean): Promise<SeatQuadsAnswer> {
  const state = await loadNightState(admin, eventId);
  const quads = quadViews(state, await loadLadderNight(admin, state));
  return { eventId, created, rounds: state.rounds.length, quads };
}

/**
 * Seats the night: from the season's ladder, tonight's newcomers joining it by club rating
 * (seatLadderNight() in packages/rules), with every game of every quad written at once.
 */
export async function seatQuads(admin: Client, caller: Caller, eventId: string): Promise<SeatQuadsAnswer> {
  const busy = "The meetup kept changing while the quads were being seated. Try again.";
  return await retryWhileTheNightMoves({ retryOn: SEAT_RETRY_ON, busy }, async (write) => {
    const state = await loadNightState(admin, eventId);
    const ladder = await loadLadderNight(admin, state);
    // Asked twice, on two phones or by a double tap: the quads are there, so say so.
    if (ladder.sections.length > 0) return await answer(admin, eventId, false);

    const readiness = ladderSeatingReadiness({
      status: state.event.status,
      format: state.event.format,
      seated: false,
      checkedIn: state.checkedIn.length,
      otherSeatedNight: ladder.otherSeatedNight,
    });
    if (!readiness.canSeat) {
      throw new HttpError("cannot-seat", "The quads cannot be seated.", { blockers: readiness.blockers });
    }

    const ratings = await clubRatings(admin, [...ladder.ladder, ...state.checkedIn]);
    const seating = seatLadderNight({ ladder: ladder.ladder, checkedIn: state.checkedIn, ratings });
    const created = await write(
      admin.rpc("seat_quads", {
        p_event: eventId,
        p_quads: seating.quads.map((quad, i) => ({ number: i + 1, label: `Quad ${i + 1}`, players: quad.ids })),
        p_boards: ladderBoards(seating.quads).map(({ quad, round, board, white, black }) => ({
          quad,
          round,
          board,
          white,
          black,
        })),
        // A night of no season has no ladder to join: the seating is by rating alone.
        p_ladder: state.event.season_id === null ? [] : seating.ladder,
        p_ladder_seen: ladder.ladder,
        p_checked_in: state.checkedIn,
        p_actor: caller.userId,
      }),
      booleanAnswer("seat_quads", "created"),
    );
    return await answer(admin, eventId, created);
  });
}

/** Takes the seating back while nobody has played, so an organizer can seat a late arrival. */
export async function unseatQuads(admin: Client, caller: Caller, eventId: string): Promise<UnseatQuadsAnswer> {
  const busy = "The meetup kept changing while the seating was being taken back. Try again.";
  return await retryWhileTheNightMoves({ retryOn: UNSEAT_RETRY_ON, busy }, async (write) => {
    const state = await loadNightState(admin, eventId);
    const ladder = await loadLadderNight(admin, state);
    if (ladder.sections.length === 0) return { eventId, deleted: false };
    if (state.event.status !== "open") {
      throw new HttpError("cannot-unseat", `The meetup is ${state.event.status}.`, { status: state.event.status });
    }
    const games = touchedGames(state);
    if (games.length > 0) {
      throw new HttpError(
        "cannot-unseat",
        `The meetup has started: ${games.map((game) => `round ${game.round} board ${game.board}`).join(", ")}.`,
        { games },
      );
    }
    const deleted = await write(
      admin.rpc("unseat_quads", { p_event: eventId, p_actor: caller.userId }),
      booleanAnswer("unseat_quads", "deleted"),
    );
    return { eventId, deleted };
  });
}
