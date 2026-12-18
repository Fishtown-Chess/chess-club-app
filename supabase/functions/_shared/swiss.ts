// A night as packages/rules reads it: the history of its rounds, who has been part of it, and their
// ratings at the start of the night. Pure. pair-round pairs from these and close-night ranks from
// them, so a night is seen the same way by both.
import {
  type ByeRequest,
  DEFAULT_INITIAL_RATING,
  type NightSection,
  nightSections,
  placeInSections,
  type RoundPairing,
  splitRating,
  type SwissPlayer,
  type SwissResult,
  type SwissRound,
} from "../../../packages/rules/src/index.ts";
import type { NightState } from "./night-state.ts";

/**
 * Whether a game with no Black is a requested bye: marked 1/2-1/2 and worth no
 * points, where the odd-room bye is a final `+/-`, a full one.
 */
export function isRequestedBye(game: { blackId: string | null; result: SwissResult | null }): boolean {
  return game.blackId === null && game.result === "1/2-1/2";
}

/**
 * The night so far, as the rules read it: each round's games in board order, who had the bye, and
 * who sat it out by request. A round nobody sat out by request says nothing about it, as before. On
 * a night in sections each section's round says which it is, so the rules read each
 * section's rounds as its own.
 */
export function historyOf(state: NightState): SwissRound[] {
  const sectionNumber = new Map((state.sections ?? []).map((section) => [section.id, section.number]));
  return state.rounds.map((round) => {
    const games = state.games.filter((game) => game.roundId === round.id);
    const requested = games.filter(isRequestedBye).map((game) => game.whiteId);
    const section = round.sectionId ? sectionNumber.get(round.sectionId) : undefined;
    return {
      games: games
        .filter((game) => game.blackId !== null)
        .map((game) => ({ white: game.whiteId, black: game.blackId!, result: game.result })),
      byes: games.filter((game) => game.blackId === null && !isRequestedBye(game)).map((game) => game.whiteId),
      ...(requested.length > 0 ? { requestedByes: requested } : {}),
      ...(section === undefined ? {} : { section }),
    };
  });
}

/**
 * The requested byes still waiting for their rounds: those for a round not yet
 * paired. Of one section's part of a night in sections (sectionState()), its own rounds.
 */
export function waitingByes(state: Pick<NightState, "rounds" | "byeRequests">): ByeRequest[] {
  const paired = state.rounds.reduce((highest, round) => Math.max(highest, round.number), 0);
  return state.byeRequests.filter((request) => request.round > paired);
}

/** How each round of the night was paired, in order, for the rules to tell a round robin from a Swiss. */
export function pairingsOf(state: NightState): RoundPairing[] {
  return state.rounds.map((round) => round.pairing);
}

/**
 * Everyone who has been part of the night: whoever is checked in, and whoever played an earlier
 * round. Someone who played earlier and is no longer checked in has left, and is `out`. A rating
 * missing from `ratings` is the club's starting rating.
 */
export function playersFor(state: NightState, ratings: ReadonlyMap<string, number>): SwissPlayer[] {
  const here = new Set(state.checkedIn);
  const ids = new Set(state.checkedIn);
  for (const game of state.games) {
    ids.add(game.whiteId);
    if (game.blackId !== null) ids.add(game.blackId);
  }
  return [...ids].sort().map((id) => {
    const player: SwissPlayer = { id, rating: ratings.get(id) ?? DEFAULT_INITIAL_RATING };
    if (!here.has(id)) player.out = true;
    return player;
  });
}

/** A night in sections as the rules take it: its sections and everyone's place in them. */
export interface SectionPlan {
  split: number;
  sections: NightSection[];
  /** Everyone who has been part of the night, and anyone checked in: the section they are in, or would be placed in now. */
  sectionOf: Map<string, number>;
}

/**
 * Where everyone is on a night in sections, or null for a night of one section. A
 * player who has a game tonight is in that game's section, as the database placed them; anyone
 * else is placed by their club rating at the start of the night, as pairing them now would place
 * them. The labels are the rules' for the split, which are the ones the database writes.
 */
export function sectionPlan(state: NightState, ratings: ReadonlyMap<string, number>): SectionPlan | null {
  const split = state.event.format === "swiss" ? splitRating(state.event.settings) : null;
  if (split === null) return null;
  const numberOf = new Map((state.sections ?? []).map((section) => [section.id, section.number]));
  const placed = new Map<string, number>();
  for (const game of state.games) {
    const number = game.sectionId ? numberOf.get(game.sectionId) : undefined;
    if (number === undefined) continue;
    placed.set(game.whiteId, number);
    if (game.blackId !== null) placed.set(game.blackId, number);
  }
  return {
    split,
    sections: nightSections(split),
    sectionOf: placeInSections(playersFor(state, ratings), placed, split),
  };
}

/**
 * Every game of the night, its result and who played it: what a pairing or a table is worked out
 * from. The database's night_matches() refuses the write when any of it changed meanwhile. Black is
 * null for a bye.
 */
export function seenResults(state: NightState): [string, string | null, string, string | null][] {
  return state.games.map((game) => [game.id, game.result, game.whiteId, game.blackId]);
}

/**
 * Each player's club rating as it was when the night started, so the seeding does not shuffle as
 * results come in. For a player with a rated game tonight that is the rating before their first one,
 * in replay order; for anyone else it is their rating now.
 */
export function ratingsAtStart(
  state: NightState,
  current: ReadonlyMap<string, number>,
  history: readonly { userId: string; gameId: string; ratingBefore: number }[],
): Map<string, number> {
  const order = new Map(state.games.map((game, index) => [game.id, index]));
  const first = new Map<string, { at: number; rating: number }>();
  for (const row of history) {
    const at = order.get(row.gameId);
    if (at === undefined) continue;
    const seen = first.get(row.userId);
    if (!seen || at < seen.at) first.set(row.userId, { at, rating: row.ratingBefore });
  }
  const ratings = new Map(current);
  for (const [userId, { rating }] of first) ratings.set(userId, rating);
  return ratings;
}
