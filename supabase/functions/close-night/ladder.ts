// close-night's work on a Ladder night: check the night, rank each quad, move the
// ladder, and close it all in one transaction.
//
// The write is close_ladder_night() in the database. It settles every
// game, writes the results, the armageddon winners and the season's ladder, closes the night and
// rebuilds the season under a lock on the night and the season's ladder, and refuses results
// worked out from a night or a ladder that changed meanwhile. When it refuses for a reason the
// night itself can explain, the night is read again and the checks here give the plain answer.
import {
  closeLadderNight as closeTheLadder,
  type CloseLadderNightAnswer,
  ladderClosingReadiness,
  type LadderPositionView,
  type LadderResultView,
} from "../../../packages/rules/src/index.ts";
import type { Caller, Client } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";
import { ladderSettings, loadLadderNight, quadGames, quadSeats } from "../_shared/ladder.ts";
import { loadNightState } from "../_shared/night-state.ts";
import { scoringFor } from "../_shared/results.ts";
import { booleanAnswer, FSC, retryWhileTheNightMoves } from "../_shared/retry.ts";
import { seenResults } from "../_shared/swiss.ts";

/** Who won the armageddon game for first place in a quad, as the organizer gives it. */
export interface ArmageddonWinner {
  quad: number;
  winner: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The body's `armageddon`: a list of `{ quad, winner }`, left out for none. Anything else is a 400. */
export function armageddonField(body: Record<string, unknown>): ArmageddonWinner[] {
  const value = body.armageddon;
  if (value === undefined) return [];
  const wrong = () => new HttpError("bad-request", "armageddon must be a list of { quad, winner }.");
  if (!Array.isArray(value)) throw wrong();
  return value.map((item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) throw wrong();
    const { quad, winner } = item as Record<string, unknown>;
    if (typeof quad !== "number" || !Number.isInteger(quad) || quad < 1) throw wrong();
    if (typeof winner !== "string" || !UUID.test(winner)) throw wrong();
    return { quad, winner };
  });
}

/** The refusals from close_ladder_night() the night can explain, so it is read again. */
const RETRY_ON = [FSC.NIGHT_CHANGED, FSC.NOT_SETTLED, FSC.WRONG_NIGHT];

export async function closeLadderNight(
  admin: Client,
  caller: Caller,
  eventId: string,
  armageddon: readonly ArmageddonWinner[] = [],
): Promise<CloseLadderNightAnswer> {
  const busy = "The meetup kept changing while it was being closed. Try again.";
  return await retryWhileTheNightMoves({ retryOn: RETRY_ON, busy }, async (write) => {
    const state = await loadNightState(admin, eventId);
    // Closed already, by a double tap or another organizer: say so, with the table.
    if (state.event.status === "closed") return await answer(admin, eventId, state.event.season_id, false);

    const ladder = await loadLadderNight(admin, state);
    const picks = new Map(armageddon.map((pick) => [pick.quad, pick.winner]));
    const seats = quadSeats(ladder, picks);
    const games = quadGames(state, ladder);
    const readiness = ladderClosingReadiness({
      status: state.event.status,
      format: state.event.format,
      quads: seats,
      games,
    });
    if (!readiness.canClose) {
      throw new HttpError("cannot-close", "The meetup cannot be closed yet.", { blockers: readiness.blockers });
    }

    const points = await scoringFor(admin, state, "cannot-close");
    const { absence, finale } = ladderSettings(state.event.settings);
    const seasonal = state.event.season_id !== null;
    // A night of no season has no ladder: tonight's seats stand in for one, and nothing is kept.
    const before = seasonal ? ladder.ladder : seats.flatMap((quad) => [...quad.ids]);
    const closed = closeTheLadder({
      date: ladder.date,
      finale,
      ladder: before,
      missed: ladder.missed,
      absence,
      quads: seats,
      games,
      points,
    });

    const done = await write(
      admin.rpc("close_ladder_night", {
        p_event: eventId,
        p_results: closed.results.map((result) => ({
          user_id: result.id,
          section: result.quad,
          place: result.place,
          games_played: result.played,
          game_points: result.points,
          season_points: result.seasonPoints,
          wins: result.wins,
          draws: result.draws,
          losses: result.losses,
          byes: 0,
          forfeit_wins: result.forfeitWins,
          forfeit_losses: result.forfeitLosses,
        })),
        p_ladder: seasonal
          ? closed.ladder.map((place) => ({
            user_id: place.id,
            rank: place.rank,
            quad: place.quad,
            missed_weeks: place.missed,
          }))
          : [],
        p_ladder_seen: ladder.ladder,
        // Only the winners the table used: a pick for a quad that needed none is not kept.
        p_picks: closed.quads
          .filter((table) => table.pick !== null)
          .map((table) => ({ section: ladder.sections[table.quad - 1]!.id, winner: table.pick })),
        p_expected: seenResults(state),
        p_actor: caller.userId,
      }),
      booleanAnswer("close_ladder_night", "closed"),
    );
    return await answer(admin, eventId, state.event.season_id, done);
  });
}

async function answer(
  admin: Client,
  eventId: string,
  seasonId: string | null,
  closed: boolean,
): Promise<CloseLadderNightAnswer> {
  const [results, ladder] = await Promise.all([
    admin
      .from("event_results")
      .select(
        "user_id, section, place, games_played, game_points, season_points, wins, draws, losses, forfeit_wins, forfeit_losses",
      )
      .eq("event_id", eventId)
      .order("section")
      .order("place")
      .order("user_id"),
    seasonId === null ? Promise.resolve({ data: [], error: null }) : admin
      .from("ladder_positions")
      .select("user_id, rank, quad, missed_weeks")
      .eq("season_id", seasonId)
      .order("rank")
      .order("user_id"),
  ]);
  if (results.error) throw results.error;
  if (ladder.error) throw ladder.error;
  return {
    eventId,
    format: "ladder",
    closed,
    results: results.data.map((row): LadderResultView => ({
      userId: row.user_id,
      section: row.section ?? 0,
      place: row.place ?? 0,
      gamesPlayed: row.games_played,
      gamePoints: Number(row.game_points),
      seasonPoints: Number(row.season_points),
      wins: row.wins,
      draws: row.draws,
      losses: row.losses,
      forfeitWins: row.forfeit_wins,
      forfeitLosses: row.forfeit_losses,
    })),
    ladder: ladder.data.map((row): LadderPositionView => ({
      userId: row.user_id,
      rank: row.rank ?? 0,
      quad: row.quad,
      missedWeeks: row.missed_weeks,
    })),
  };
}
