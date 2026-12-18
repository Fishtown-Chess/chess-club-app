/**
 * Standings for a Swiss night: who is where, and why.
 *
 * `swissStandings()` works for a night in progress and for a finished one. The order is US Chess
 * rule 34E's default for a Swiss, with the result between the tied players after it
 * (see "Tiebreaks, in plain words" in the package README for the same list):
 *
 *   1. points;
 *   2. Modified Median (34E1): the opponents' scores added up, leaving out the highest, the lowest
 *      or both, by whether the player's own score is below, above or exactly half the most possible;
 *   3. Solkoff (34E2): the opponents' scores, all of them;
 *   4. Cumulative (34E3): the player's running score after each round, added up, so points scored
 *      early count for more;
 *   5. Cumulative of Opposition (34E9): the opponents' Cumulative scores, added up;
 *   6. the result between the tied players (34E5): wins minus losses in the games among the
 *      players still level.
 *
 * Players still level after all six share a place.
 *
 * A round without a game (an odd-room bye, a requested bye, a forfeit either way, a round the
 * player was not there for) counts as 34E1 says: half a point in the player's score as their
 * opponents see it, and an opponent scoring nothing in the player's own Median and Solkoff. In
 * Cumulative, what it awarded is taken back out (34E3); see `swissStandings()`.
 */
import { DEFAULT_PER_GAME_POINTS, type PerGamePoints } from "../season.ts";
import type { PlayerId } from "../types.ts";
import type { SwissPlayer, SwissRound } from "./pairing.ts";

/** What one round was for one player. */
export type SwissRoundOutcome =
  | "win"
  | "draw"
  | "loss"
  /** Sat out because the room was odd. The first of a night scores a point; a second scores nothing. */
  | "bye"
  /** Sat out because they asked to: no points. */
  | "requested-bye"
  /** A point because the opponent did not turn up. */
  | "forfeit-win"
  /** Did not turn up for the game. */
  | "forfeit-loss"
  /** Paired, and the game has no result yet. */
  | "playing"
  /** Not in the round at all: arrived later, left earlier, or sat out. */
  | "absent";

export interface SwissRoundResult {
  /** 1 for the first round. */
  round: number;
  outcome: SwissRoundOutcome;
  /** Null for a bye, a requested bye or an absence. */
  opponent: PlayerId | null;
  colour: "white" | "black" | null;
}

export interface SwissStanding {
  id: PlayerId;
  /** 1 for first. Players level on every tiebreak share a place, and the next place is skipped. */
  place: number;
  points: number;
  /** Games that were played to a result. Byes and forfeits are not games. */
  played: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  /** Rounds sat out, for no points, because the player asked to. */
  requestedByes: number;
  forfeitWins: number;
  forfeitLosses: number;
  /**
   * Modified Median (US Chess 34E1): the player's entries (each opponent's adjusted score, and 0 for
   * each round without a game) added up, leaving out the lowest for a plus score, the highest for a
   * minus score and both for an even score (exactly half the rounds); two each side from nine rounds.
   */
  modifiedMedian: number;
  /** Solkoff (34E2): the same entries, all of them. */
  solkoff: number;
  /**
   * Cumulative (34E3): the running score after each round, added up, less what each round without
   * a game awarded (a first bye or a scoring forfeit win 1, anything else nothing).
   */
  cumulative: number;
  /** Cumulative of Opposition (34E9): the Cumulative of each opponent met over the board, added up. */
  opponentsCumulative: number;
  /**
   * The last tiebreak, the result between the tied players (34E5): wins minus losses in the games
   * played among the players still level with this one after the five numbers above. Null when it
   * did not separate them: nobody was level with this player, none of those level had played each
   * other, or the games among them left them all level.
   */
  resultAmongTied: number | null;
  /** One entry per round of the night so far, in order. */
  rounds: SwissRoundResult[];
}

const POINTS: Record<SwissRoundOutcome, number> = {
  win: 1,
  draw: 0.5,
  loss: 0,
  bye: 1,
  "requested-bye": 0,
  "forfeit-win": 1,
  "forfeit-loss": 0,
  playing: 0,
  absent: 0,
};

/** One player's round, from the round's games and byes. */
function roundFor(id: PlayerId, round: SwissRound, number: number): SwissRoundResult {
  if (round.byes.includes(id)) return { round: number, outcome: "bye", opponent: null, colour: null };
  if (round.requestedByes?.includes(id)) return { round: number, outcome: "requested-bye", opponent: null, colour: null };
  const game = round.games.find((g) => g.white === id || g.black === id);
  if (!game) return { round: number, outcome: "absent", opponent: null, colour: null };
  const white = game.white === id;
  const base = { round: number, opponent: white ? game.black : game.white, colour: white ? "white" : "black" } as const;
  switch (game.result) {
    case null:
      return { ...base, outcome: "playing" };
    case "1/2-1/2":
      return { ...base, outcome: "draw" };
    case "1-0":
      return { ...base, outcome: white ? "win" : "loss" };
    case "0-1":
      return { ...base, outcome: white ? "loss" : "win" };
    case "+/-":
      return { ...base, outcome: white ? "forfeit-win" : "forfeit-loss" };
    case "-/+":
      return { ...base, outcome: white ? "forfeit-loss" : "forfeit-win" };
    default:
      return { ...base, outcome: "forfeit-loss" };
  }
}

const wasPlayed = (outcome: SwissRoundOutcome) => outcome === "win" || outcome === "draw" || outcome === "loss";
/** A round without a game: an odd-room bye, a requested bye, a forfeit either way, or a round the player was not there for. */
const wasUnplayed = (outcome: SwissRoundOutcome) => !wasPlayed(outcome) && outcome !== "playing";
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/**
 * Everyone's standing after the rounds in `history`.
 *
 * `players` is everyone who has been part of the night, as for `pairSwissRound()`; a player
 * marked `out` still has a standing. A game with no result yet scores nothing and counts for
 * nothing, so the table can be shown while a round is being played. A night in progress is ranked
 * as if it ended with the rounds in `history`.
 *
 * The tiebreaks are US Chess rule 34E's. Every round without a game counts the same
 * way, whichever kind it is (a first or second odd-room bye, a requested bye, a forfeit win or
 * loss, a round the player was not there for):
 *
 *   - In a player's score as their opponents' Median and Solkoff see it (34E1), it counts a half,
 *     whatever it awarded; a game counts its result. The adjusted score is for tiebreaks only.
 *   - In the player's own Median and Solkoff (34E1), it is an opponent who scored nothing.
 *   - In Cumulative (34E3), the running score counts what it awarded, and then that is subtracted
 *     once: a point for a first bye or a scoring forfeit win, nothing for a second bye, a requested
 *     bye, a forfeit loss or an absence.
 *
 * So a bye or a forfeit win is worth its point in the score, and is never a game anywhere in the
 * tiebreaks.
 */
export function swissStandings(players: readonly SwissPlayer[], history: readonly SwissRound[]): SwissStanding[] {
  const seeded = [...players].sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : 1));
  const rounds = new Map<PlayerId, SwissRoundResult[]>(
    seeded.map((p) => [p.id, history.map((round, index) => roundFor(p.id, round, index + 1))]),
  );
  const count = (id: PlayerId, outcome: SwissRoundOutcome) => rounds.get(id)!.filter((r) => r.outcome === outcome).length;
  /**
   * What each round awarded the player: POINTS for its outcome, but nothing for a second free round (a bye or a no-show win) on the
   * same night, since only the first scores. The score and Cumulative both start from this.
   */
  const awarded = (id: PlayerId) => {
    let hadFree = false;
    return rounds.get(id)!.map((r) => {
      // An opponent who did not come counts as a bye: the first free round scores, any other not.
      const free = r.outcome === "bye" || r.outcome === "forfeit-win";
      const unscored = free && hadFree;
      hadFree ||= free;
      return unscored ? 0 : POINTS[r.outcome];
    });
  };
  /**
   * A player's score as their opponents' Median and Solkoff see it (34E1): a game counts its result,
   * a round without a game a half, whatever it awarded, and a game still being played nothing.
   */
  const uscfAdjusted = (id: PlayerId) =>
    sum(rounds.get(id)!.map((r) => (wasPlayed(r.outcome) ? POINTS[r.outcome] : wasUnplayed(r.outcome) ? 0.5 : 0)));
  /** Cumulative (34E3): the running score after each round, added up, less what each round without a game awarded. */
  const cumulative = (id: PlayerId) => {
    const mine = rounds.get(id)!;
    let running = 0;
    return sum(
      awarded(id).map((value, index) => {
        running += value;
        return running - (wasUnplayed(mine[index]!.outcome) ? value : 0);
      }),
    );
  };
  // How many entries Modified Median leaves out at an end: two from nine rounds (34E1).
  const cut = history.length >= 9 ? 2 : 1;
  const half = history.length / 2;

  const rows = seeded.map((p): SwissStanding => {
    const mine = rounds.get(p.id)!;
    const own = sum(awarded(p.id));
    // The player's entries (34E1): each opponent met over the board on their adjusted score, and an
    // opponent scoring nothing for each round without a game. A game still being played has none.
    const entries = mine
      .flatMap((r) => (wasPlayed(r.outcome) ? [uscfAdjusted(r.opponent!)] : wasUnplayed(r.outcome) ? [0] : []))
      .sort((a, b) => a - b);
    // A plus score leaves out the lowest, a minus score the highest, an even score both.
    const low = own >= half ? cut : 0;
    const high = own <= half ? cut : 0;
    return {
      id: p.id,
      place: 0,
      points: own,
      played: mine.filter((r) => wasPlayed(r.outcome)).length,
      wins: count(p.id, "win"),
      draws: count(p.id, "draw"),
      losses: count(p.id, "loss"),
      byes: count(p.id, "bye"),
      requestedByes: count(p.id, "requested-bye"),
      forfeitWins: count(p.id, "forfeit-win"),
      forfeitLosses: count(p.id, "forfeit-loss"),
      modifiedMedian: sum(entries.slice(low, Math.max(low, entries.length - high))),
      solkoff: sum(entries),
      cumulative: cumulative(p.id),
      opponentsCumulative: sum(mine.filter((r) => wasPlayed(r.outcome)).map((r) => cumulative(r.opponent!))),
      resultAmongTied: null,
      rounds: mine,
    };
  });

  /**
   * The result between the tied players (34E5): wins minus losses in the games played among
   * `group`. Written on the rows when it tells any of them apart.
   */
  const resultAmongTied = (group: readonly SwissStanding[]): ((row: SwissStanding) => number) => {
    const ids = new Set(group.map((row) => row.id));
    const score = new Map<PlayerId, number>();
    for (const row of group) {
      const met = row.rounds.filter((r) => wasPlayed(r.outcome) && ids.has(r.opponent!));
      score.set(row.id, met.filter((r) => r.outcome === "win").length - met.filter((r) => r.outcome === "loss").length);
    }
    // Written on the row, so a table can show it beside the other tiebreaks.
    if (new Set(score.values()).size > 1) for (const row of group) row.resultAmongTied = score.get(row.id)!;
    return (row) => score.get(row.id)!;
  };

  // Each step splits the groups that are still level, best first. The rows inside a group stay in
  // seeding order, which is the order players sharing a place are listed in.
  type Step = (group: readonly SwissStanding[]) => (row: SwissStanding) => number;
  const steps: Step[] = [
    () => (row) => row.points,
    () => (row) => row.modifiedMedian,
    () => (row) => row.solkoff,
    () => (row) => row.cumulative,
    () => (row) => row.opponentsCumulative,
    resultAmongTied,
  ];
  let groups: SwissStanding[][] = [rows];
  for (const step of steps) {
    groups = groups.flatMap((group) => {
      const value = step(group);
      const split = new Map<number, SwissStanding[]>();
      for (const row of group) split.set(value(row), [...(split.get(value(row)) ?? []), row]);
      return [...split.entries()].sort((a, b) => b[0] - a[0]).map(([, members]) => members);
    });
  }

  let place = 1;
  for (const group of groups) {
    for (const row of group) row.place = place;
    place += group.length;
  }
  return groups.flat();
}

/**
 * Season points for one player's Swiss night: every game played earns points by its result, 10
 * for a win, 6 for a draw and 2 for a loss unless told otherwise.
 *
 * Rounds without a game, which the Ladder never had:
 *   - a player's first free round of the night earns what a win does, and any other earns nothing
 *     (the organizer's call): in a room of five playing five rounds everyone sits
 *     out once and scores it as a win, so nobody loses by the room being odd. A free round is the
 *     odd-room bye, or an opponent who did not come, which counts as a bye;
 *   - a no-show earns nothing, as an absence, and neither does a round the player was not there for;
 *   - a requested bye earns nothing: it is worth nothing on the night either, a
 *     zero-point bye, so stepping out is free and never pays. FIDE and US Chess have no season
 *     points; this is the club's own.
 */
export function swissSeasonPoints(standing: SwissStanding, points: Readonly<PerGamePoints> = DEFAULT_PER_GAME_POINTS): number {
  return (
    (standing.wins + Math.min(standing.byes + standing.forfeitWins, 1)) * points.win +
    standing.draws * points.draw +
    standing.losses * points.loss
  );
}

/** One player's finished night, as the close-night function writes it. */
export interface SwissNightResult {
  id: PlayerId;
  /** 1 for first, among the players who took part. Players level on every tiebreak share a place. */
  place: number;
  /** Points scored tonight: 1 for a win, a forfeit win or a first bye, a half for a draw; a second bye or a requested bye nothing. */
  points: number;
  /** Games played to a result. */
  played: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  /** Rounds sat out by request. The database keeps no column for it; it scores nothing. */
  requestedByes: number;
  forfeitWins: number;
  forfeitLosses: number;
  /** Season points earned tonight, by `swissSeasonPoints()`. */
  seasonPoints: number;
}

/**
 * A finished night's results: everyone who took part, in the order of `swissStandings()`.
 *
 * Taking part is playing a game, having a bye or winning by forfeit. A player whose every round
 * was a no-show or an absence gets no result, so the night does not count as one they played. A
 * requested bye alone is not taking part either: someone who asked to sit a round
 * out and went home before playing has no line.
 * Places are numbered over the players who took part, so leaving someone out never leaves a gap,
 * and players level on every tiebreak still share a place.
 */
export function swissNightResults(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  points: Readonly<PerGamePoints> = DEFAULT_PER_GAME_POINTS,
): SwissNightResult[] {
  const results: SwissNightResult[] = [];
  let previous: SwissStanding | null = null;
  let place = 0;
  for (const standing of swissStandings(players, history)) {
    if (standing.played + standing.byes + standing.forfeitWins === 0) continue;
    if (previous === null || standing.place !== previous.place) place = results.length + 1;
    previous = standing;
    results.push({
      id: standing.id,
      place,
      points: standing.points,
      played: standing.played,
      wins: standing.wins,
      draws: standing.draws,
      losses: standing.losses,
      byes: standing.byes,
      requestedByes: standing.requestedByes,
      forfeitWins: standing.forfeitWins,
      forfeitLosses: standing.forfeitLosses,
      seasonPoints: swissSeasonPoints(standing, points),
    });
  }
  return results;
}
