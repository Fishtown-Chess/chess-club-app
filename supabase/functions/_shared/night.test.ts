import { assertEquals } from "@std/assert";
import { plannedRounds } from "../../../packages/rules/src/index.ts";
import { type NightInput, nightStatus } from "./night.ts";

const EVENT = { id: "e1", name: "Swiss night 2", status: "open", format: "swiss", settings: { rounds: 5 } } as const;

function input(overrides: Partial<NightInput> = {}): NightInput {
  return { event: EVENT, rounds: [], games: [], pendingClaimGameIds: [], checkedIn: 9, ...overrides };
}

const round = (number: number) => ({ id: `r${number}`, number });
const game = (round: number, board: number, resultStatus: NightInput["games"][number]["resultStatus"]) => ({
  id: `g${round}-${board}`,
  round,
  board,
  resultStatus,
});

Deno.test("before round 1, with players checked in, round 1 can be paired", () => {
  const status = nightStatus(input());
  assertEquals(status, {
    eventId: "e1",
    name: "Swiss night 2",
    status: "open",
    format: "swiss",
    rounds: 5,
    roundsPaired: 0,
    nextRound: 1,
    checkedIn: 9,
    canPair: true,
    blockers: [],
  });
});

Deno.test("fewer than two players checked in holds round 1", () => {
  for (const checkedIn of [0, 1]) {
    const status = nightStatus(input({ checkedIn }));
    assertEquals(status.canPair, false);
    assertEquals(status.blockers, [{ kind: "too-few-players", checkedIn }]);
  }
  assertEquals(nightStatus(input({ checkedIn: 2 })).canPair, true);
});

Deno.test("those sitting the round out by request are not playing, so they can leave too few to pair", () => {
  assertEquals(nightStatus(input({ checkedIn: 4, sittingOut: 2 })).canPair, true);
  assertEquals(nightStatus(input({ checkedIn: 3, sittingOut: 2 })).blockers, [{
    kind: "too-few-players",
    checkedIn: 3,
    sittingOut: 2,
  }]);
  // Nobody sitting out reads as before.
  assertEquals(nightStatus(input({ checkedIn: 1, sittingOut: 0 })).blockers, [{
    kind: "too-few-players",
    checkedIn: 1,
  }]);
});

Deno.test("a round whose games are all final or reported lets the next one be paired", () => {
  const status = nightStatus(input({
    rounds: [round(1), round(2)],
    games: [
      game(1, 1, "final"),
      game(1, 2, "final"),
      game(2, 1, "final"),
      game(2, 2, "submitted"),
      game(2, 3, "final"),
    ],
  }));
  assertEquals(status.roundsPaired, 2);
  assertEquals(status.nextRound, 3);
  assertEquals(status.canPair, true);
});

Deno.test("unreported, disputed and claimed games are each named by board, in order", () => {
  const status = nightStatus(input({
    rounds: [round(1)],
    games: [
      game(1, 4, "pending"),
      game(1, 1, "flagged"),
      game(1, 2, "pending"),
      game(1, 3, "final"),
      game(1, 6, "pending"),
      game(1, 5, "flagged"),
    ],
    pendingClaimGameIds: ["g1-6"],
  }));
  assertEquals(status.canPair, false);
  assertEquals(status.blockers, [
    { kind: "unreported", boards: [2, 4] },
    { kind: "disputed", boards: [1, 5] },
    { kind: "no-show-claim", boards: [6] },
  ]);
});

// "Send back to no result" works on any round of an open night. The pairing reads every round, so
// an earlier round's game with no result holds the next round up, and is named with its round.
Deno.test("an earlier round's game sent back to no result holds the next round up, by round and board", () => {
  const status = nightStatus(input({
    rounds: [round(1), round(2)],
    games: [game(1, 1, "final"), game(1, 2, "pending"), game(2, 1, "final"), game(2, 2, "submitted")],
  }));
  assertEquals(status.roundsPaired, 2);
  assertEquals(status.nextRound, 3);
  assertEquals(status.canPair, false);
  assertEquals(status.blockers, [{ kind: "unreported", round: 1, boards: [2] }]);
});

Deno.test("the latest round is named by board alone, then earlier rounds with their number, claims included", () => {
  const status = nightStatus(input({
    rounds: [round(1), round(2), round(3)],
    games: [
      game(1, 1, "flagged"),
      game(1, 2, "final"),
      game(2, 1, "submitted"),
      game(2, 2, "pending"),
      game(3, 1, "pending"),
      game(3, 2, "final"),
    ],
    pendingClaimGameIds: ["g2-1", "g2-2"],
  }));
  assertEquals(status.canPair, false);
  assertEquals(status.blockers, [
    { kind: "unreported", boards: [1] },
    { kind: "disputed", round: 1, boards: [1] },
    { kind: "no-show-claim", round: 2, boards: [1, 2] },
  ]);
});

Deno.test("once every planned round is paired there is no next round", () => {
  const status = nightStatus(input({
    rounds: [round(3), round(1), round(2)],
    event: { ...EVENT, settings: { rounds: 3 } },
    games: [game(3, 1, "final")],
  }));
  assertEquals(status.roundsPaired, 3);
  assertEquals(status.nextRound, null);
  assertEquals(status.blockers, [{ kind: "all-rounds-paired", rounds: 3 }]);
});

Deno.test("a night that is not open, or not Swiss, cannot be paired", () => {
  for (const status of ["draft", "closed", "cancelled"] as const) {
    assertEquals(nightStatus(input({ event: { ...EVENT, status } })).blockers, [{ kind: "not-open", status }]);
  }
  const ladder = nightStatus(input({ event: { ...EVENT, format: "ladder" } }));
  assertEquals(ladder.rounds, null);
  assertEquals(ladder.nextRound, 1);
  assertEquals(ladder.blockers, [{ kind: "not-swiss", format: "ladder" }]);
});

Deno.test("a Swiss night with no rounds setting is planned for the default five", () => {
  assertEquals(plannedRounds("swiss", {}), 5);
  assertEquals(plannedRounds("swiss", null), 5);
  assertEquals(plannedRounds("swiss", [3]), 5);
  assertEquals(plannedRounds("swiss", { rounds: "3" }), 5);
  assertEquals(plannedRounds("swiss", { rounds: 0 }), 5);
  assertEquals(plannedRounds("swiss", { rounds: 7 }), 7);
  assertEquals(plannedRounds("ladder", { rounds: 7 }), null);
});
