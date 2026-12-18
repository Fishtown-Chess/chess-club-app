/**
 * Season scoring as a pluggable rule.
 *
 * A rule turns one player's night into season points. The Ladder scores every
 * game played, 10 for a win, 6 for a draw and 2 for a loss (docs/the-ladder.md,
 * "The season"). The points are configurable for other events.
 */
import type { GameResult, PlayerId } from "./types.ts";

/** One game from the scoring player's point of view: 1 win, 0.5 draw, 0 loss. */
export type PlayerGameResult = GameResult;

/** Everything a scoring rule may look at for one player on one night. */
export interface PlayerNightSummary {
  playerId: PlayerId;
  /** 0-based index of the player's group (quad) that night. 0 is the top group. */
  groupIndex: number;
  /** 0-based finishing place within the group. 0 won the group. */
  place: number;
  /** Results of the games the player actually played, from their point of view. */
  results: readonly PlayerGameResult[];
}

export interface SeasonScoringRule {
  /** Stable identifier, safe to store with an event. */
  readonly id: string;
  /** One sentence for organizers and the standings page. */
  readonly description: string;
  /** Season points this player earns for the night. */
  pointsForNight(summary: PlayerNightSummary): number;
}

export interface PerGamePoints {
  win: number;
  draw: number;
  loss: number;
}

/** The Ladder's points per game: 10 for a win, 6 for a draw, 2 for a loss. */
export const DEFAULT_PER_GAME_POINTS: Readonly<PerGamePoints> = { win: 10, draw: 6, loss: 2 };

/**
 * Per-game scheme: every game played earns points by its result, regardless of
 * group or finishing place. Points are configurable; see DEFAULT_PER_GAME_POINTS.
 */
export function perGameScoring(points: Partial<PerGamePoints> = {}): SeasonScoringRule {
  const p: PerGamePoints = { ...DEFAULT_PER_GAME_POINTS, ...points };
  return {
    id: "per-game",
    description: `${p.win} for a win, ${p.draw} for a draw, ${p.loss} for a loss, every game.`,
    pointsForNight(summary) {
      let total = 0;
      for (const r of summary.results) total += r === 1 ? p.win : r === 0.5 ? p.draw : p.loss;
      return total;
    },
  };
}

/**
 * The per-game points a season's `scoring_rule`, as the database stores it, stands for, or null for
 * a rule the app does not know. `per_game` (10 for a win, 6 for a draw, 2 for a loss) is the only
 * one so far, and every new season gets it.
 */
export function perGamePointsFor(rule: string): Readonly<PerGamePoints> | null {
  return rule === "per_game" ? DEFAULT_PER_GAME_POINTS : null;
}

/** The Ladder's season scoring from docs/the-ladder.md: every game played, 10 / 6 / 2. */
export const ladderSeasonScoring: SeasonScoringRule = perGameScoring();

/** A player's running record for the season. */
export interface SeasonRecord {
  pts: number;
  nights: number;
  w: number;
  d: number;
  l: number;
  quadWins: number;
  /** Nights played in Quad 1. */
  q1: number;
  /** Consecutive weeks missed. */
  miss: number;
}

export function emptyRecord(): SeasonRecord {
  return { pts: 0, nights: 0, w: 0, d: 0, l: 0, quadWins: 0, q1: 0, miss: 0 };
}

export interface SeasonStanding extends SeasonRecord {
  id: PlayerId;
  name: string;
}

/**
 * Season standings: players who have played at least one night, most points
 * first, then most nights, then by name. The leader is Regular of the Season.
 */
export function seasonStandings(
  records: Readonly<Record<PlayerId, SeasonRecord>>,
  nameOf: (id: PlayerId) => string,
): SeasonStanding[] {
  return Object.keys(records)
    .map((id) => ({ id, name: nameOf(id), ...records[id]! }))
    .filter((p) => p.nights > 0)
    .sort((a, b) => b.pts - a.pts || b.nights - a.nights || a.name.localeCompare(b.name));
}
