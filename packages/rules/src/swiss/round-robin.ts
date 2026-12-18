/**
 * A round robin for a small room: a way of pairing a Swiss night.
 *
 * When few enough players are checked in that everyone can play everyone within the night's
 * rounds, the organizer may pair round 1 as a round robin. From then on each round comes from a
 * schedule instead of from the Swiss engine, so nobody meets twice and nobody sits out twice,
 * which Swiss pairing cannot promise in a room of five or six. The night is still a Swiss night:
 * the same games and byes, the same table, season points and ratings.
 *
 * The schedule is the Ladder's, `rounds()` in ../ladder/quads.ts. This file adds what a night
 * needs around it: when a round robin fits, where everyone sits, one round of the schedule at a
 * time, and the choice between the schedule and Swiss pairing for the next round. A schedule is
 * made for the players it started with, so a late arrival or a leaver ends it, and so does its
 * last round. The rest of the night is paired by `pairSwissRound()` from the whole night so far.
 *
 * All that is kept about the schedule is how each round was paired. The seats are read back from
 * round 1's boards, and every round so far is checked against the schedule before the next one is
 * taken from it.
 *
 * A requested bye takes a player out of a round, so it ends the schedule as a
 * leaver does: the round it is for, and every round after it, are Swiss rounds. Before round 1 a
 * round robin is not offered while anyone in the room has asked to sit a round out.
 */
import { rounds as ladderRounds } from "../ladder/quads.ts";
import type { PlayerId } from "../types.ts";
import { sittingOut, type ByeRequest } from "./byes.ts";
import {
  checkNight,
  pairSwissRound,
  SwissPairingError,
  type SwissPairingOptions,
  type SwissPairings,
  type SwissPlayer,
  type SwissRound,
} from "./pairing.ts";

/** How one round of a night was paired, as the database's `round_pairing` type writes it: a casual night's one round is `casual`. */
export type RoundPairing = "swiss" | "round_robin" | "casual";

/** The fewest players a round robin is for. Two swap colours every round under Swiss pairing already. */
export const ROUND_ROBIN_MIN_PLAYERS = 3;

/**
 * How many rounds it takes for everyone to play everyone once: one fewer than the players in an
 * even room, and as many as the players in an odd one, where one sits out each round.
 */
export function roundRobinRounds(players: number): number {
  return players % 2 === 0 ? players - 1 : players;
}

/** Whether a round robin fits: three or more players, and everyone can play everyone within the night's rounds. */
export function roundRobinFits(players: number, rounds: number): boolean {
  return players >= ROUND_ROBIN_MIN_PLAYERS && roundRobinRounds(players) <= rounds;
}

/**
 * Where everyone in the room sits: the Swiss seeding, by rating, highest first, then by id, as
 * `pairSwissRound()` seeds. Anyone marked `out` has no seat.
 */
export function roundRobinSeats(players: readonly SwissPlayer[]): PlayerId[] {
  return players
    .filter((player) => !player.out)
    .sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : 1))
    .map((player) => player.id);
}

/**
 * One round of the schedule for these seats: the boards in the schedule's order, and who sits out
 * when the room is odd. `number` is 1 for the first round and at most `roundRobinRounds()`.
 *
 * What the Ladder's schedule gives a night. In an even room every player has White in half their
 * games or one fewer, nobody has the same colour three times running, and the top two seats meet
 * in the last round. In an odd room the first seat sits out round 1, the second round 2 and so on,
 * and colours alternate and come out equal.
 */
export function roundRobinRound(seats: readonly PlayerId[], number: number): SwissPairings {
  if (seats.length < 2) throw new RangeError("A round robin needs at least two players.");
  const last = roundRobinRounds(seats.length);
  if (!Number.isInteger(number) || number < 1 || number > last) {
    throw new RangeError(`A round robin of ${seats.length} has rounds 1 to ${last}, not round ${number}.`);
  }
  // The Ladder has groups of two and three go round twice; a night takes the first time round.
  const games = ladderRounds(seats).filter((game) => game.round === number);
  const playing = new Set(games.flatMap((game) => [game.white, game.black]));
  return {
    boards: games.map(({ white, black }, index) => ({ board: index + 1, white, black, rematch: false })),
    bye: seats.find((id) => !playing.has(id)) ?? null,
    requestedByes: [],
  };
}

/**
 * The seats round 1 was paired for, read back from its boards: the one seating for which
 * `roundRobinRound(seats, 1)` is that round. `first.games` must be in board order. Null for a
 * round the schedule could not have made: one with no game, or with two sitting out.
 *
 * It asks the schedule itself which seat plays where in round 1, so it holds whatever method the
 * schedule uses, as long as round 1 seats everyone.
 */
export function roundRobinSeatsFrom(first: SwissRound): PlayerId[] | null {
  if (first.games.length === 0 || first.byes.length > 1 || (first.requestedByes ?? []).length > 0) return null;
  const count = first.games.length * 2 + first.byes.length;
  // Round 1 for seats named by their own place: "0" against "5", "1" against "4", and so on.
  const places = roundRobinRound(Array.from({ length: count }, (_, place) => String(place)), 1);
  const seats = new Array<PlayerId>(count);
  places.boards.forEach((board, index) => {
    const game = first.games[index]!;
    seats[Number(board.white)] = game.white;
    seats[Number(board.black)] = game.black;
  });
  // An odd count has exactly one bye, in the schedule's round and in this one.
  if (places.bye !== null) seats[Number(places.bye)] = first.byes[0]!;
  return seats;
}

/**
 * Where a night stands with the round robin, for the organizer's screen. Null when there is
 * nothing to say: a night paired as a Swiss from round 1, or a room no round robin fits.
 */
export type RoundRobinStatus =
  /** Before round 1, and a round robin fits. `rounds` is how many it takes; `bye` is who would sit out round 1. */
  | { state: "offered"; players: number; rounds: number; bye: PlayerId | null }
  /**
   * Before round 1, and a round robin would fit, but these players in the room have asked to sit a
   * round out. A schedule needs everyone every round, so it is not offered.
   */
  | { state: "not-offered"; reason: "bye-requested"; requested: PlayerId[] }
  /** The night is a round robin and the next round, `round` of `rounds`, comes from its schedule. */
  | { state: "scheduled"; players: number; round: number; rounds: number }
  /** Everyone has played everyone, in `rounds` rounds. Any round after that is paired as a Swiss. */
  | { state: "ended"; reason: "complete"; rounds: number }
  /** Someone arrived or left since round 1, so the next round is paired as a Swiss. */
  | { state: "ended"; reason: "room-changed"; arrived: PlayerId[]; left: PlayerId[] }
  /** These players asked to sit the next round out, so it is paired as a Swiss. */
  | { state: "ended"; reason: "bye-requested"; requested: PlayerId[] }
  /** Round `since` was not paired from the schedule, so no round after it is either. */
  | { state: "ended"; reason: "paired-as-swiss"; since: number };

/** Whether a round as it was played is the round the schedule has: the same boards in the same order, the same bye. */
function isScheduled(played: SwissRound, planned: SwissPairings): boolean {
  const bye = planned.bye === null ? [] : [planned.bye];
  return (
    (played.requestedByes ?? []).length === 0 &&
    played.games.length === planned.boards.length &&
    played.games.every((game, index) => game.white === planned.boards[index]!.white && game.black === planned.boards[index]!.black) &&
    played.byes.length === bye.length &&
    played.byes[0] === bye[0]
  );
}

/** The status, with the seats the next round would be paired for when it comes from the schedule. */
function standing(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  pairings: readonly RoundPairing[],
  totalRounds: number,
  requests: readonly ByeRequest[],
): { status: RoundRobinStatus | null; seats: PlayerId[] } {
  const here = roundRobinSeats(players);
  const first = history[0];
  if (first === undefined) {
    if (!roundRobinFits(here.length, totalRounds)) return { status: null, seats: here };
    const asked = new Set(requests.map((request) => request.player));
    const requested = here.filter((id) => asked.has(id));
    if (requested.length > 0) return { status: { state: "not-offered", reason: "bye-requested", requested }, seats: here };
    const status = { state: "offered", players: here.length, rounds: roundRobinRounds(here.length), bye: roundRobinRound(here, 1).bye } as const;
    return { status, seats: here };
  }
  if (pairings[0] !== "round_robin") return { status: null, seats: here };

  const seats = roundRobinSeatsFrom(first);
  if (seats === null) return { status: { state: "ended", reason: "paired-as-swiss", since: 1 }, seats: here };
  const rounds = roundRobinRounds(seats.length);
  // Every round so far has to be the schedule's. A round paired as a Swiss ends it for good, and a
  // round marked as the schedule's that is not, which only a hand in the database could leave, is
  // not trusted either.
  for (let index = 0; index < Math.min(history.length, rounds); index++) {
    if (pairings[index] !== "round_robin" || !isScheduled(history[index]!, roundRobinRound(seats, index + 1))) {
      return { status: { state: "ended", reason: "paired-as-swiss", since: index + 1 }, seats };
    }
  }
  if (history.length >= rounds) return { status: { state: "ended", reason: "complete", rounds }, seats };

  const arrived = here.filter((id) => !seats.includes(id));
  const left = seats.filter((id) => !here.includes(id));
  if (arrived.length > 0 || left.length > 0) return { status: { state: "ended", reason: "room-changed", arrived, left }, seats };
  const requested = sittingOut(requests, history.length + 1, seats);
  if (requested.length > 0) return { status: { state: "ended", reason: "bye-requested", requested }, seats };
  return { status: { state: "scheduled", players: seats.length, round: history.length + 1, rounds }, seats };
}

/**
 * Where a night stands with the round robin.
 *
 * `players` and `history` are as for `pairSwissRound()`, each round's games in board order.
 * `pairings` is how each round of `history` was paired, in order. `totalRounds` is how many rounds
 * the night has. `requests` are the requested byes still waiting for their rounds.
 * `night-status` answers with this, and `pairNightRound()` pairs by the same reading of the night,
 * so the screen and the pairing agree.
 */
export function roundRobinStatus(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  pairings: readonly RoundPairing[],
  totalRounds: number,
  requests: readonly ByeRequest[] = [],
): RoundRobinStatus | null {
  return standing(players, history, pairings, totalRounds, requests).status;
}

export interface NightPairingOptions extends SwissPairingOptions {
  /** How each round of `history` was paired, in order. Leave it out and every round was a Swiss round. */
  pairings?: readonly RoundPairing[];
  /**
   * The organizer chose a round robin. Only round 1 can be asked for as one; the rounds after it
   * follow the night. Without `totalRounds` the number of players alone decides whether it fits.
   */
  roundRobin?: boolean;
  /**
   * The requested byes still waiting for their rounds. Those for the round being
   * paired sit it out, so the round is paired as a Swiss. Any at all refuse a round robin at round 1.
   * It takes the place of `sittingOut`, which is worked out from it.
   */
  byeRequests?: readonly ByeRequest[];
}

export interface NightPairings extends SwissPairings {
  /** How the round was paired: from the round robin's schedule, or by Swiss pairing. */
  pairing: RoundPairing;
}

/**
 * The pairings for the next round of a night, from the round robin's schedule or by Swiss pairing.
 *
 * Round 1 is paired from the schedule only when `options.roundRobin` asks for it, and then only if
 * it fits: a round robin that does not fit is refused, never quietly paired as a Swiss. A later
 * round comes from the schedule while the night is a round robin, every round so far came from the
 * schedule, it has a round left, and the players in the room are exactly the ones round 1 was
 * paired for. Every other round is `pairSwissRound()`'s, unchanged.
 *
 * `options.accelerated` is passed on to `pairSwissRound()` while every round so
 * far was paired as a Swiss. A round robin's rounds come from its schedule, and a night that began
 * as one and went back to Swiss pairing is paired without it.
 *
 * Players who asked to sit the round out (`options.byeRequests`) are left out of it,
 * so a round with any is paired as a Swiss, and so is every round after it.
 *
 * Throws `SwissPairingError` for what `pairSwissRound()` throws for, and when a round robin is
 * asked for that does not fit (`round-robin-does-not-fit`), after round 1
 * (`round-robin-not-first-round`), or while someone in the room has asked to sit a round out
 * (`round-robin-bye-requested`).
 */
export function pairNightRound(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  options: NightPairingOptions = {},
): NightPairings {
  const { totalRounds, roundRobin = false, byeRequests = [] } = options;
  if (roundRobin && history.length > 0) {
    throw new SwissPairingError("round-robin-not-first-round", "A round robin is chosen when round 1 is paired.");
  }
  const { status, seats } = standing(players, history, options.pairings ?? [], totalRounds ?? Number.POSITIVE_INFINITY, byeRequests);
  if (roundRobin && status?.state === "not-offered") {
    throw new SwissPairingError(
      "round-robin-bye-requested",
      `A round robin needs everyone every round, and ${status.requested.length} in the room asked to sit a round out.`,
    );
  }
  if (roundRobin && status === null) {
    const needs = roundRobinRounds(seats.length);
    throw new SwissPairingError(
      "round-robin-does-not-fit",
      seats.length < ROUND_ROBIN_MIN_PLAYERS
        ? `A round robin needs at least ${ROUND_ROBIN_MIN_PLAYERS} players; ${seats.length} are in.`
        : `A round robin of ${seats.length} takes ${needs} rounds and the meetup has ${totalRounds}.`,
    );
  }
  if (roundRobin || status?.state === "scheduled") {
    checkNight(players, history);
    return { pairing: "round_robin", ...roundRobinRound(seats, history.length + 1) };
  }
  const out = sittingOut(byeRequests, history.length + 1, roundRobinSeats(players));
  // Accelerated pairings are a Swiss night's, from a Swiss round 1: a night that
  // began as a round robin and went back to Swiss pairing is paired without them.
  const accelerated = options.accelerated === true && (options.pairings ?? []).every((pairing) => pairing === "swiss");
  return {
    pairing: "swiss",
    ...pairSwissRound(players, history, {
      ...(totalRounds === undefined ? {} : { totalRounds }),
      ...(out.length > 0 ? { sittingOut: out } : {}),
      ...(accelerated ? { accelerated } : {}),
    }),
  };
}
