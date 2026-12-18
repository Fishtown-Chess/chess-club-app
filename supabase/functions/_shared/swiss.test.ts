import { assertEquals } from "@std/assert";
import type { NightGame, NightState } from "./night-state.ts";
import {
  historyOf,
  isRequestedBye,
  pairingsOf,
  playersFor,
  ratingsAtStart,
  seenResults,
  waitingByes,
} from "./swiss.ts";

function night(overrides: Partial<NightState> = {}): NightState {
  return {
    event: { id: "e1", name: "Swiss night", status: "open", format: "swiss", settings: { rounds: 5 }, season_id: null },
    rounds: [],
    games: [],
    checkedIn: [],
    claims: [],
    reportedGameIds: [],
    disputedGameIds: [],
    byeRequests: [],
    ...overrides,
  };
}

const game = (round: number, board: number, white: string, black: string | null, result: NightGame["result"]) => ({
  id: `g${round}-${board}`,
  roundId: `r${round}`,
  round,
  board,
  whiteId: white,
  blackId: black,
  result,
  resultStatus: result === null ? "pending" as const : "final" as const,
});

// Round 1 of five: a beat b, c drew d, e had the bye.
const afterRound1 = night({
  rounds: [{ id: "r1", number: 1, status: "in_progress", pairing: "swiss" }],
  games: [game(1, 1, "a", "b", "1-0"), game(1, 2, "c", "d", "1/2-1/2"), game(1, 3, "e", null, "+/-")],
  checkedIn: ["a", "b", "c", "d", "e"],
});
const ratings = new Map([["a", 1800], ["b", 1700], ["c", 1600], ["d", 1500], ["e", 1400]]);

Deno.test("the history reads each round's games and who had the bye", () => {
  assertEquals(historyOf(afterRound1), [
    {
      games: [{ white: "a", black: "b", result: "1-0" }, { white: "c", black: "d", result: "1/2-1/2" }],
      byes: ["e"],
    },
  ]);
  assertEquals(historyOf(night()), []);
});

Deno.test("how each round was paired is read in round order", () => {
  assertEquals(pairingsOf(night()), []);
  assertEquals(pairingsOf(afterRound1), ["swiss"]);
  const robin = night({
    rounds: [
      { id: "r1", number: 1, status: "complete", pairing: "round_robin" },
      { id: "r2", number: 2, status: "complete", pairing: "round_robin" },
      { id: "r3", number: 3, status: "in_progress", pairing: "swiss" },
    ],
  });
  assertEquals(pairingsOf(robin), ["round_robin", "round_robin", "swiss"]);
});

Deno.test("the players are everyone checked in and everyone who played; whoever left is out", () => {
  const left = { ...afterRound1, checkedIn: ["a", "b", "c", "e", "f"] };
  assertEquals(playersFor(left, ratings), [
    { id: "a", rating: 1800 },
    { id: "b", rating: 1700 },
    { id: "c", rating: 1600 },
    { id: "d", rating: 1500, out: true },
    { id: "e", rating: 1400 },
    { id: "f", rating: 400 },
  ]);
});

Deno.test("what the pairing saw is every game, its result and who played it", () => {
  assertEquals(seenResults(afterRound1), [
    ["g1-1", "1-0", "a", "b"],
    ["g1-2", "1/2-1/2", "c", "d"],
    ["g1-3", "+/-", "e", null],
  ]);
});

Deno.test("ratings are as they were before each player's first rated game tonight", () => {
  const current = new Map([["a", 1830], ["b", 1670], ["c", 1600], ["d", 1500], ["e", 1400]]);
  const history = [
    { userId: "a", gameId: "g1-1", ratingBefore: 1800 },
    { userId: "b", gameId: "g1-1", ratingBefore: 1700 },
    // A later game of a's, and a game from another night, change nothing.
    { userId: "a", gameId: "g2-1", ratingBefore: 1830 },
    { userId: "c", gameId: "elsewhere", ratingBefore: 1234 },
  ];
  const state = {
    ...afterRound1,
    games: [...afterRound1.games, game(2, 1, "a", "c", "1-0")],
  };
  assertEquals(
    ratingsAtStart(state, current, history),
    new Map([["a", 1800], ["b", 1700], ["c", 1600], ["d", 1500], ["e", 1400]]),
  );
  // Rows in any order: the first game in replay order wins.
  assertEquals(ratingsAtStart(state, current, [...history].reverse()).get("a"), 1800);
});

Deno.test("the history tells a requested bye from the odd-room bye by its half point", () => {
  const sat = night({
    rounds: [{ id: "r1", number: 1, status: "in_progress", pairing: "swiss" }],
    games: [game(1, 1, "a", "b", "1-0"), game(1, 2, "e", null, "+/-"), game(1, 3, "c", null, "1/2-1/2")],
  });
  assertEquals(historyOf(sat), [{
    games: [{ white: "a", black: "b", result: "1-0" }],
    byes: ["e"],
    requestedByes: ["c"],
  }]);
  assertEquals(isRequestedBye({ blackId: null, result: "1/2-1/2" }), true);
  assertEquals(isRequestedBye({ blackId: null, result: "+/-" }), false);
  // A drawn game is a game.
  assertEquals(isRequestedBye({ blackId: "b", result: "1/2-1/2" }), false);
});

Deno.test("the requests still waiting are those for a round not yet paired", () => {
  const requests = [{ player: "a", round: 1 }, { player: "b", round: 2 }, { player: "c", round: 4 }];
  assertEquals(waitingByes(night({ byeRequests: requests })), requests);
  assertEquals(waitingByes({ ...afterRound1, byeRequests: requests }), requests.slice(1));
});
