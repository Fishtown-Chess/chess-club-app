/**
 * Closing a Ladder night as the server holds it: from the stored games to each
 * quad's table, what still holds closing up, and the night's results and new ladder.
 *
 * `close-night` closes a Ladder night with this, and `night-status` says what holds it up. The
 * ranking is `rank()`, the moves and missed weeks are `closeNight()` and the season points are the
 * season's per-game points, so nothing about how a night is played is decided here:
 * this reads the database's games the way those functions want them.
 */
import { emptyRecord, perGameScoring, type PerGamePoints } from "../season.ts";
import type { SwissResult } from "../swiss/pairing.ts";
import {
  type NightGameStatus,
  type NightLifecycle,
  type UnfinishedGames,
  unfinishedGames,
} from "../swiss/readiness.ts";
import type { EventFormat, Game, PlayerId } from "../types.ts";
import { closeNight, type LadderState } from "./night.ts";
import { rank } from "./rank.ts";

/** One game of a Ladder night as the database holds it. */
export interface LadderNightGame {
  /** 1 is the top quad. */
  quad: number;
  round: number;
  board: number;
  white: PlayerId;
  black: PlayerId;
  result: SwissResult | null;
}

/** A quad as it was seated: its players in seat order, which is ladder order, and any armageddon winner. */
export interface LadderQuadSeats {
  ids: readonly PlayerId[];
  /** Who won the armageddon game for first place, when one was played (docs/the-ladder.md, "Who wins the quad"). */
  pick?: PlayerId | null;
}

/**
 * A stored game as the Ladder's rules take it. A no-show (`+/-`, `-/+`) is the point for the
 * player who came, marked `forfeit`; a double no-show (`-/-`) scores nobody anything, so it is
 * null and left out. No result yet is a game with a null result.
 */
export function ladderGame(game: LadderNightGame): Game | null {
  const base = { round: game.round, white: game.white, black: game.black };
  switch (game.result) {
    case "1-0":
      return { ...base, result: 1 };
    case "0-1":
      return { ...base, result: 0 };
    case "1/2-1/2":
      return { ...base, result: 0.5 };
    case "+/-":
      return { ...base, result: 1, forfeit: true };
    case "-/+":
      return { ...base, result: 0, forfeit: true };
    case "-/-":
      return null;
    case null:
      return { ...base, result: null };
  }
}

/** One quad's table as it stands. */
export interface LadderQuadTable {
  /** 1 is the top quad. */
  quad: number;
  /** Its players in seat order. */
  ids: PlayerId[];
  /** First to last as it stands, by `rank()`. */
  order: PlayerId[];
  /** Points per player: 1 a win or a no-show won, a half a draw. */
  scores: Record<PlayerId, number>;
  /** Every game of the quad has a result. */
  done: boolean;
  /** Who is level for first on points, head to head and wins with Black, when more than one is. */
  tied: PlayerId[];
  /** The quad is done, players are tied for first, and no armageddon winner among them is given. */
  needsPick: boolean;
  /** The armageddon winner the order uses, or null when none is needed or the one given is not tied. */
  pick: PlayerId | null;
}

/** Each quad's table, from its seats and the night's games. Games carry their quad's number. */
export function ladderQuadTables(
  quads: readonly LadderQuadSeats[],
  games: readonly LadderNightGame[],
): LadderQuadTable[] {
  return quads.map((seats, qi) => {
    const mine = games.filter((game) => game.quad === qi + 1);
    const played = mine.map(ladderGame).filter((game) => game !== null);
    const ranking = rank({ ids: [...seats.ids], games: played, pick: seats.pick ?? null });
    const done = mine.every((game) => game.result !== null);
    const tied = ranking.top.length > 1 ? ranking.top : [];
    return {
      quad: qi + 1,
      ids: [...seats.ids],
      order: ranking.order,
      scores: ranking.scores,
      done,
      tied,
      needsPick: done && ranking.needPick,
      pick: tied.length > 0 && !ranking.needPick ? seats.pick! : null,
    };
  });
}

/** One thing in the way of closing a Ladder night. */
export type LadderClosingBlocker =
  | { kind: "not-open"; status: NightLifecycle }
  | { kind: "not-ladder"; format: EventFormat }
  | { kind: "not-seated" }
  | UnfinishedGames
  /** Players tied for first in a finished quad, with no armageddon winner given among them. */
  | { kind: "armageddon"; quad: number; tied: PlayerId[] };

/** A game of the night with where its result stands, for the checks before closing. */
export type LadderGameStatus = LadderNightGame & Omit<NightGameStatus, "round" | "board">;

export interface LadderClosingInput {
  status: NightLifecycle;
  format: EventFormat;
  quads: readonly LadderQuadSeats[];
  games: readonly LadderGameStatus[];
}

/**
 * Whether a Ladder night can be closed: it is an open Ladder night with its quads seated, every
 * game is settled with no dispute or no-show claim waiting (as for a Swiss night),
 * and every quad tied for first has its armageddon winner. Armageddon is asked for only once
 * nothing else is in the way, since until then the table can still change.
 */
export function ladderClosingReadiness(input: LadderClosingInput): {
  canClose: boolean;
  blockers: LadderClosingBlocker[];
} {
  const blockers: LadderClosingBlocker[] = [];
  if (input.status !== "open") blockers.push({ kind: "not-open", status: input.status });
  if (input.format !== "ladder") blockers.push({ kind: "not-ladder", format: input.format });
  if (input.quads.length === 0) blockers.push({ kind: "not-seated" });
  blockers.push(...unfinishedGames(input.games, { disputes: true }));
  if (blockers.length === 0) {
    for (const table of ladderQuadTables(input.quads, input.games)) {
      if (table.needsPick) blockers.push({ kind: "armageddon", quad: table.quad, tied: table.tied });
    }
  }
  return { canClose: blockers.length === 0, blockers };
}

/** One player's Ladder night, as a row of `event_results`. */
export interface LadderNightResult {
  id: PlayerId;
  /** The quad they played in, 1 the top. */
  quad: number;
  /** Their place in the quad, 1 the winner. Nobody shares a place: the tiebreaks always settle it. */
  place: number;
  /** Games played to a result over the board. */
  played: number;
  /** The quad table's points. */
  points: number;
  seasonPoints: number;
  wins: number;
  draws: number;
  losses: number;
  /** No-shows won: the opponent didn't come. */
  forfeitWins: number;
  /** No-shows lost, double no-shows included: the player wasn't there. */
  forfeitLosses: number;
}

/** A place on the ladder after the night. */
export interface LadderPosition {
  id: PlayerId;
  /** 1 is the top of the ladder. */
  rank: number;
  /** The quad the place is in on a full ladder: ranks 1 to 4 are Quad 1, 5 to 8 Quad 2, and so on. */
  quad: number;
  /** Weeks missed in a row. */
  missed: number;
}

export interface LadderCloseInput {
  /** ISO date of the night. */
  date: string;
  /** The season finale: Quad 1's winner is the champion. */
  finale: boolean;
  /** The season's ladder before tonight, top first, tonight's players on it (seating puts newcomers there). */
  ladder: readonly PlayerId[];
  /** Weeks missed in a row so far, by player. Missing is none. */
  missed: Readonly<Record<PlayerId, number>>;
  /** Drop a quad after this many missed weeks in a row; 0 never (`settings.absence`). */
  absence: number;
  quads: readonly LadderQuadSeats[];
  games: readonly LadderNightGame[];
  /** The season's per-game points. */
  points: Readonly<PerGamePoints>;
}

export interface ClosedLadderNight {
  quads: LadderQuadTable[];
  /** Everyone seated tonight, quad by quad, first to last. */
  results: LadderNightResult[];
  /** The whole ladder after tonight, top first, absent players included. */
  ladder: LadderPosition[];
  ups: PlayerId[];
  downs: PlayerId[];
  /** Dropped a quad for missed weeks. */
  drops: PlayerId[];
  /** Quad 1's winner on the finale, null on any other night. */
  champion: PlayerId | null;
}

/**
 * Close the night with `closeNight()`: winners up and last places down, missed weeks counted and
 * dropped, season points per game. Throws, as `closeNight()` does, when a quad has a game with no
 * result or needs an armageddon winner, and when a seated player is not on the ladder; the server
 * checks `ladderClosingReadiness()` first.
 */
export function closeLadderNight(input: LadderCloseInput): ClosedLadderNight {
  const onLadder = new Set(input.ladder);
  for (const seats of input.quads) {
    for (const id of seats.ids) {
      if (!onLadder.has(id)) throw new Error(`${id} is seated tonight and not on the ladder.`);
    }
  }
  const state: LadderState = {
    season: 1,
    settings: { absence: input.absence },
    ladder: [...input.ladder],
    records: Object.fromEntries(input.ladder.map((id) => [id, { ...emptyRecord(), miss: input.missed[id] ?? 0 }])),
    nights: [],
    champions: [],
  };
  const quads = input.quads.map((seats, qi) => ({
    ids: [...seats.ids],
    games: input.games.filter((game) => game.quad === qi + 1).map(ladderGame).filter((game) => game !== null),
    pick: seats.pick ?? null,
  }));
  const { state: after, night } = closeNight(state, { date: input.date, quads, finale: input.finale }, {
    scoring: perGameScoring(input.points),
  });

  const results: LadderNightResult[] = [];
  night.quads.forEach((quad, qi) => {
    const games = input.games.filter((game) => game.quad === qi + 1);
    quad.order.forEach((id, place) => {
      const row: LadderNightResult = {
        id,
        quad: qi + 1,
        place: place + 1,
        played: 0,
        points: quad.scores[id]!,
        seasonPoints: after.records[id]!.pts,
        wins: 0,
        draws: 0,
        losses: 0,
        forfeitWins: 0,
        forfeitLosses: 0,
      };
      for (const game of games) {
        if (game.white !== id && game.black !== id) continue;
        const white = game.white === id;
        switch (game.result) {
          case "1/2-1/2":
            row.played++;
            row.draws++;
            break;
          case "1-0":
          case "0-1":
            row.played++;
            if ((game.result === "1-0") === white) row.wins++;
            else row.losses++;
            break;
          case "+/-":
          case "-/+":
            if ((game.result === "+/-") === white) row.forfeitWins++;
            else row.forfeitLosses++;
            break;
          default:
            row.forfeitLosses++;
        }
      }
      results.push(row);
    });
  });

  return {
    quads: ladderQuadTables(input.quads, input.games),
    results,
    ladder: after.ladder.map((id, i) => ({ id, rank: i + 1, quad: Math.floor(i / 4) + 1, missed: after.records[id]!.miss })),
    ups: night.ups,
    downs: night.downs,
    drops: night.drops,
    champion: night.champion,
  };
}
