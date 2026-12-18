// What close-night and recompute-standings share: from a finished night's rows to its results
// (closingInput() and nightResults() are pure, and tested on their own), the season's scoring rule,
// and the table as the database holds it. The ranking is swissNightResults() in packages/rules.
import {
  type ClosingInput,
  type PerGamePoints,
  perGamePointsFor,
  sectionedNightResults,
  type SwissNightResult,
  swissNightResults,
} from "../../../packages/rules/src/index.ts";
import type { Client } from "./auth.ts";
import { HttpError } from "./http.ts";
import { type NightState, roundSection } from "./night-state.ts";
import { historyOf, playersFor, sectionPlan } from "./swiss.ts";

/**
 * One row of event_results as close_night() and rewrite_night_results() take it. A type rather
 * than an interface so that it is plain JSON to the generated database types.
 */
export type ResultRow = {
  user_id: string;
  /** On a night in sections, the player's section, 1 the top; `place` is in it. Left out otherwise. */
  section?: number;
  place: number;
  games_played: number;
  game_points: number;
  season_points: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  forfeit_wins: number;
  forfeit_losses: number;
};

/** One player's night as the functions answer with it. */
export interface ResultView {
  userId: string;
  /** On a night in sections, the player's section, 1 the top; `place` is in it. Left out otherwise. */
  section?: number;
  place: number;
  gamesPlayed: number;
  gamePoints: number;
  seasonPoints: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  forfeitWins: number;
  forfeitLosses: number;
}

/**
 * What the closing checks need from a night: every game of every round, its claims, and the
 * disputes an organizer has still to settle. On a night in sections every game of
 * both sections, each naming its section, since each numbers its own rounds and boards:
 * the night closes once both are settled.
 */
export function closingInput(state: NightState): ClosingInput {
  const claimed = new Set(state.claims.filter((claim) => claim.status === "pending").map((claim) => claim.gameId));
  const disputed = new Set(state.disputedGameIds);
  const sectionOf = new Map(state.rounds.map((round) => [round.id, roundSection(state, round)]));
  return {
    status: state.event.status,
    format: state.event.format,
    roundsPaired: state.rounds.length,
    games: state.games.map((game) => {
      const section = sectionOf.get(game.roundId) ?? null;
      return {
        round: game.round,
        board: game.board,
        status: game.resultStatus,
        claimed: claimed.has(game.id),
        ...(disputed.has(game.id) ? { disputed: true } : {}),
        ...(section === null ? {} : { section }),
      };
    }),
  };
}

/**
 * The night's results, as rows for the database, for everyone who took part. A night in sections
 * is tabled section by section, each row with its section and its place in it.
 */
export function nightResults(
  state: NightState,
  ratings: ReadonlyMap<string, number>,
  points: Readonly<PerGamePoints>,
): ResultRow[] {
  const plan = sectionPlan(state, ratings);
  const results: (SwissNightResult & { section?: number })[] = plan === null
    ? swissNightResults(playersFor(state, ratings), historyOf(state), points)
    : sectionedNightResults(playersFor(state, ratings), historyOf(state), plan.sectionOf, plan.sections, points);
  return results.map((result) => ({
    user_id: result.id,
    ...(result.section === undefined ? {} : { section: result.section }),
    place: result.place,
    games_played: result.played,
    game_points: result.points,
    season_points: result.seasonPoints,
    wins: result.wins,
    draws: result.draws,
    losses: result.losses,
    byes: result.byes,
    forfeit_wins: result.forfeitWins,
    forfeit_losses: result.forfeitLosses,
  }));
}

/**
 * The season points the night is scored by: its season's scoring rule, or the club's per-game
 * points for a night that belongs to no season. A rule the app does not know refuses with `code`,
 * since scoring by a guess would be worse than not closing.
 */
export async function scoringFor(
  admin: Client,
  state: NightState,
  code: "cannot-close" | "cannot-recompute",
): Promise<Readonly<PerGamePoints>> {
  let rule = "per_game";
  if (state.event.season_id !== null) {
    const season = await admin.from("seasons").select("scoring_rule").eq("id", state.event.season_id).single();
    if (season.error) throw season.error;
    rule = season.data.scoring_rule;
  }
  const points = perGamePointsFor(rule);
  if (!points) {
    throw new HttpError(code, `The meetup's season scores by "${rule}", which the app does not know.`, {
      scoringRule: rule,
    });
  }
  return points;
}

/** The night's results as the database holds them, in order. */
export async function readResults(admin: Client, eventId: string): Promise<ResultView[]> {
  const rows = await admin
    .from("event_results")
    .select(
      "user_id, section, place, games_played, game_points, season_points, wins, draws, losses, byes, forfeit_wins, forfeit_losses",
    )
    .eq("event_id", eventId)
    .order("section", { nullsFirst: true })
    .order("place")
    .order("user_id");
  if (rows.error) throw rows.error;
  return rows.data.map((row) => ({
    userId: row.user_id,
    ...(row.section === null ? {} : { section: row.section }),
    place: row.place ?? 0,
    gamesPlayed: row.games_played,
    gamePoints: Number(row.game_points),
    seasonPoints: Number(row.season_points),
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    byes: row.byes,
    forfeitWins: row.forfeit_wins,
    forfeitLosses: row.forfeit_losses,
  }));
}
