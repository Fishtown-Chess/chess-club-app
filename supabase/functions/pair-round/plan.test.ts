import { assertEquals, assertThrows } from "@std/assert";
import { HttpError } from "../_shared/http.ts";
import type { NightGame, NightState } from "../_shared/night-state.ts";
import { planBoards, planRound, planRoundOrRefuse, viewRound } from "./plan.ts";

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

Deno.test("round 1 pairs the top half against the bottom half, with the bye last", () => {
  const room = night({ checkedIn: ["a", "b", "c", "d", "e"] });
  const boards = planBoards(room, ratings, 5);
  assertEquals(boards.length, 3);
  assertEquals(boards.map((board) => board.board), [1, 2, 3]);
  assertEquals(boards[2], { board: 3, white: "e", black: null });
  const seated = boards.flatMap((board) => [board.white, board.black]).filter((id) => id !== null).sort();
  assertEquals(seated, ["a", "b", "c", "d", "e"]);
});

Deno.test("round 2 gives the bye to someone else, and nobody meets an opponent again", () => {
  const boards = planBoards(afterRound1, ratings, 5);
  const bye = boards.find((board) => board.black === null);
  assertEquals(bye?.white !== "e", true);
  const met = new Set(["a|b", "b|a", "c|d", "d|c"]);
  for (const board of boards) {
    if (board.black !== null) assertEquals(met.has(`${board.white}|${board.black}`), false, JSON.stringify(board));
  }
});

Deno.test("a night whose settings say accelerated pairs round 1 by the added score method", () => {
  const eight = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const rated = new Map(eight.map((id, index) => [id, 2000 - index * 50]));
  const plain = night({ checkedIn: eight });
  const pairs = (state: NightState) =>
    planBoards(state, rated, 4).map((board) => `${board.white}-${board.black}`).join(" ");
  // Off: the top half meets the bottom half.
  assertEquals(pairs(plain), "a-e f-b c-g h-d");
  assertEquals(
    pairs({ ...plain, event: { ...plain.event, settings: { rounds: 4, accelerated: false } } }),
    "a-e f-b c-g h-d",
  );
  // On: the top quarter meets the second, and the third the fourth.
  assertEquals(
    pairs({ ...plain, event: { ...plain.event, settings: { rounds: 4, accelerated: true } } }),
    "a-c d-b e-g h-f",
  );
});

Deno.test("an even room has no bye", () => {
  const room = night({ checkedIn: ["a", "b", "c", "d"] });
  assertEquals(planBoards(room, ratings, 5).every((board) => board.black !== null), true);
});

// nightStatus() is meant to say no before the rules have to. These are nights that got past it
// anyway: the organizer must still read what is wrong, with the code the screen knows, and never
// a failure that reads like a lost connection.
function refusalOf(state: NightState, number: number, roundRobin = false): HttpError {
  const quiet = console.error;
  console.error = () => {};
  try {
    return assertThrows(() => planRoundOrRefuse(state, ratings, 5, number, roundRobin), HttpError);
  } finally {
    console.error = quiet;
  }
}

Deno.test("a pairing the rules refuse is a cannot-pair refusal that says why", () => {
  // Round 1's game was sent back to no result after round 2 was played.
  const sentBack = night({
    rounds: [
      { id: "r1", number: 1, status: "complete", pairing: "swiss" },
      { id: "r2", number: 2, status: "in_progress", pairing: "swiss" },
    ],
    games: [game(1, 1, "a", "b", null), game(2, 1, "b", "a", "1-0")],
    checkedIn: ["a", "b"],
  });
  const refusal = refusalOf(sentBack, 3);
  assertEquals(refusal.code, "cannot-pair");
  assertEquals(refusal.status, 409);
  assertEquals(refusal.message, "Round 3 cannot be paired: an earlier round has a game with no result.");
  assertEquals(refusal.details, { blockers: [], nextRound: 3, problem: "round-unfinished" });
});

Deno.test("each way the rules refuse a pairing has its own sentence", () => {
  const twice = night({
    rounds: [{ id: "r1", number: 1, status: "in_progress", pairing: "swiss" }],
    games: [game(1, 1, "a", "b", "1-0"), game(1, 2, "a", "c", "0-1")],
    checkedIn: ["a", "b", "c", "d"],
  });
  assertEquals(refusalOf(twice, 2).message, "Round 2 cannot be paired: a player is on two boards in an earlier round.");
  assertEquals(refusalOf(twice, 2).details.problem, "player-twice-in-round");

  const alone = night({ checkedIn: ["a"] });
  assertEquals(refusalOf(alone, 1).message, "Round 1 cannot be paired: fewer than two players are checked in.");
  assertEquals(refusalOf(alone, 1).details.problem, "too-few-players");
});

Deno.test("a night the rules can pair is planned as planBoards() plans it, and as a Swiss round", () => {
  assertEquals(planRoundOrRefuse(afterRound1, ratings, 5, 2), {
    pairing: "swiss",
    boards: planBoards(afterRound1, ratings, 5),
  });
});

// A round robin for a small room. Five players, a to e by rating, on a five-round
// night: the Ladder's schedule, with the top seed sitting out first.
const five = night({ checkedIn: ["a", "b", "c", "d", "e"] });
const SCHEDULE = [
  [["b", "e"], ["d", "c"], ["a", null]],
  [["c", "a"], ["e", "d"], ["b", null]],
  [["d", "b"], ["a", "e"], ["c", null]],
  [["e", "c"], ["b", "a"], ["d", null]],
  [["a", "d"], ["c", "b"], ["e", null]],
] as const;
const asBoards = (round: readonly (readonly [string, string | null])[]) =>
  round.map(([white, black], index) => ({ board: index + 1, white, black }));

/** The night after its first `count` rounds, paired `how` and played, with White winning every game. */
function played(count: number, how: (number: number) => "swiss" | "round_robin" = () => "round_robin"): NightState {
  return night({
    checkedIn: ["a", "b", "c", "d", "e"],
    rounds: SCHEDULE.slice(0, count).map((_, index) => ({
      id: `r${index + 1}`,
      number: index + 1,
      status: "complete" as const,
      pairing: how(index + 1),
    })),
    games: SCHEDULE.slice(0, count).flatMap((round, index) =>
      round.map(([white, black], board) => game(index + 1, board + 1, white, black, black === null ? "+/-" : "1-0"))
    ),
  });
}

Deno.test("round 1 is planned as a round robin only when the organizer asks", () => {
  assertEquals(planRound(five, ratings, 5).pairing, "swiss");
  assertEquals(planRound(five, ratings, 5, true), { pairing: "round_robin", boards: asBoards(SCHEDULE[0]) });
});

Deno.test("each later round of a round robin comes from the schedule without asking", () => {
  for (let paired = 1; paired < 5; paired++) {
    assertEquals(planRound(played(paired), ratings, 5), {
      pairing: "round_robin",
      boards: asBoards(SCHEDULE[paired]!),
    });
    // The bye preview reads the same plan.
    assertEquals(planBoards(played(paired), ratings, 5), asBoards(SCHEDULE[paired]!));
  }
});

Deno.test("a round robin with a leaver or a late arrival is planned as a Swiss round, for whoever is in the room", () => {
  const gone = { ...played(2), checkedIn: ["a", "b", "c", "d"] };
  const without = planRound(gone, ratings, 5);
  assertEquals(without.pairing, "swiss");
  assertEquals(without.boards.flatMap((board) => [board.white, board.black]).sort(), ["a", "b", "c", "d"]);

  const arrived = { ...played(2), checkedIn: ["a", "b", "c", "d", "e", "f"] };
  const withLate = planRound(arrived, ratings, 5);
  assertEquals(withLate.pairing, "swiss");
  assertEquals(withLate.boards.flatMap((board) => [board.white, board.black]).sort(), ["a", "b", "c", "d", "e", "f"]);
});

Deno.test("once a round was paired as a Swiss the next is too, with the room as it was", () => {
  const back = played(3, (number) => (number === 3 ? "swiss" : "round_robin"));
  assertEquals(planRound(back, ratings, 5).pairing, "swiss");
});

Deno.test("a round robin that does not fit, or is asked for after round 1, is a cannot-pair refusal that says why", () => {
  const seven = night({ checkedIn: ["a", "b", "c", "d", "e", "f", "g"] });
  const tooMany = refusalOf(seven, 1, true);
  assertEquals(tooMany.code, "cannot-pair");
  assertEquals(
    tooMany.message,
    "Round 1 cannot be paired: a round robin needs three or more players, and few enough that everyone can play everyone within the meetup's rounds.",
  );
  assertEquals(tooMany.details, { blockers: [], nextRound: 1, problem: "round-robin-does-not-fit" });
  assertEquals(refusalOf(night({ checkedIn: ["a", "b"] }), 1, true).details.problem, "round-robin-does-not-fit");

  const late = refusalOf(afterRound1, 2, true);
  assertEquals(late.message, "Round 2 cannot be paired: a round robin is chosen when round 1 is paired.");
  assertEquals(late.details.problem, "round-robin-not-first-round");
  assertEquals(refusalOf(played(1), 2, true).details.problem, "round-robin-not-first-round");
});

Deno.test("a round is shown board by board, with byes and rematches marked", () => {
  const state = {
    ...afterRound1,
    rounds: [...afterRound1.rounds, {
      id: "r2",
      number: 2,
      status: "in_progress" as const,
      pairing: "round_robin" as const,
    }],
    games: [...afterRound1.games, game(2, 1, "b", "a", null), game(2, 2, "e", "c", null), game(2, 3, "d", null, "+/-")],
  };
  assertEquals(viewRound(state, 2), {
    id: "r2",
    number: 2,
    pairing: "round_robin",
    boards: [
      { board: 1, gameId: "g2-1", whiteId: "b", blackId: "a", bye: false, requested: false, rematch: true },
      { board: 2, gameId: "g2-2", whiteId: "e", blackId: "c", bye: false, requested: false, rematch: false },
      { board: 3, gameId: "g2-3", whiteId: "d", blackId: null, bye: true, requested: false, rematch: false },
    ],
  });
  assertEquals(viewRound(state, 1)?.pairing, "swiss");
  assertEquals(viewRound(state, 3), null);
});

// Requested byes ----------------------------------------------------------------------

Deno.test("a player who asked to sit the round out is left off the boards and gets a board of their own, marked", () => {
  const room = night({ checkedIn: ["a", "b", "c", "d", "e"], byeRequests: [{ player: "c", round: 1 }] });
  const planned = planRound(room, ratings, 5);
  assertEquals(planned.pairing, "swiss");
  // Four playing: two boards and no odd-room bye, then c's requested bye.
  assertEquals(planned.boards.length, 3);
  assertEquals(
    planned.boards.slice(0, 2).every((board) => board.black !== null && board.white !== "c" && board.black !== "c"),
    true,
  );
  assertEquals(planned.boards[2], { board: 3, white: "c", black: null, requested: true });
});

Deno.test("the odd-room bye comes before the requested byes, and nobody has both", () => {
  const room = night({
    checkedIn: ["a", "b", "c", "d", "e", "f", "g"],
    byeRequests: [{ player: "b", round: 1 }, { player: "f", round: 1 }],
  });
  // Seven checked in, two sitting out: five playing, so one of them has the odd-room bye.
  const boards = planBoards(room, new Map([...ratings, ["f", 1300], ["g", 1200]]), 5);
  assertEquals(boards.map((board) => board.board), [1, 2, 3, 4, 5]);
  const odd = boards.filter((board) => board.black === null && !board.requested);
  assertEquals(odd.length, 1);
  assertEquals(["b", "f"].includes(odd[0]!.white), false);
  assertEquals(boards.slice(-2), [{ board: 4, white: "b", black: null, requested: true }, {
    board: 5,
    white: "f",
    black: null,
    requested: true,
  }]);
});

Deno.test("a request for a later round waits for it, and one for a round already paired is history", () => {
  const later = night({ ...afterRound1, byeRequests: [{ player: "a", round: 3 }] });
  assertEquals(planBoards(later, ratings, 5).some((board) => board.requested), false);
  const kept = night({ ...afterRound1, byeRequests: [{ player: "a", round: 1 }] });
  assertEquals(planBoards(kept, ratings, 5).some((board) => board.requested), false);
});

Deno.test("a round robin is refused while a bye is standing, in words, never paired as a Swiss instead", () => {
  const room = night({ checkedIn: ["a", "b", "c", "d", "e"], byeRequests: [{ player: "d", round: 3 }] });
  const error = assertThrows(() => planRoundOrRefuse(room, ratings, 5, 1, true), HttpError);
  assertEquals(error.code, "cannot-pair");
  assertEquals(error.details, { blockers: [], nextRound: 1, problem: "round-robin-bye-requested" });
});

Deno.test("a requested bye reads back as one, beside the odd-room bye", () => {
  const sat = night({
    rounds: [{ id: "r1", number: 1, status: "in_progress", pairing: "swiss" }],
    games: [
      game(1, 1, "a", "b", null),
      game(1, 2, "c", "d", null),
      game(1, 3, "e", null, "+/-"),
      game(1, 4, "f", null, "1/2-1/2"),
    ],
  });
  assertEquals(viewRound(sat, 1)?.boards.map((board) => [board.board, board.bye, board.requested]), [
    [1, false, false],
    [2, false, false],
    [3, true, false],
    [4, true, true],
  ]);
});

Deno.test("a night in sections plans each section's games, then its bye, then its requested byes, boards from 1 in each", () => {
  const seven = ["a", "b", "c", "d", "e", "f", "g"];
  const rated = new Map(seven.map((id, index) => [id, 1300 - index * 100]));
  // a, b, c, d are at or above 1000 (Open); e, f, g below it. d asks to sit round 1 out.
  const state = night({
    event: {
      id: "e1",
      name: "Big night",
      status: "open",
      format: "swiss",
      settings: { rounds: 4, split_rating: 1000 },
      season_id: null,
    },
    checkedIn: seven,
    byeRequests: [{ player: "d", round: 1 }],
  });
  const { pairing, boards } = planRound(state, rated, 4);
  assertEquals(pairing, "swiss");
  assertEquals(
    boards.map(({ board, white, black, section, requested }) => [board, section, white, black, requested ?? false]),
    [
      [1, 1, "a", "b", false],
      [2, 1, "c", null, false],
      [3, 1, "d", null, true],
      [1, 2, "e", "f", false],
      [2, 2, "g", null, false],
    ],
  );
  assertThrows(
    () => planRoundOrRefuse(state, rated, 4, 1, true),
    HttpError,
    "a meetup in sections is paired as a Swiss",
  );
});

Deno.test("a night in sections keeps everyone where round 1 put them, whatever their rating now", () => {
  const sections = [{ id: "s1", number: 1, label: "Open" }, { id: "s2", number: 2, label: "Under 1000" }];
  const state = night({
    event: {
      id: "e1",
      name: "Big night",
      status: "open",
      format: "swiss",
      settings: { rounds: 4, split_rating: 1000 },
      season_id: null,
    },
    rounds: [{ id: "r1", number: 1, status: "in_progress", pairing: "swiss" }],
    games: [{ ...game(1, 1, "a", "b", "1-0"), sectionId: "s1" }, { ...game(1, 2, "c", "d", "0-1"), sectionId: "s2" }],
    checkedIn: ["a", "b", "c", "d", "e", "f"],
    sections,
  });
  // c is 1200 now, above the line, but played in Under 1000; e and f are new, one each side.
  const rated = new Map([["a", 1500], ["b", 1100], ["c", 1200], ["d", 900], ["e", 1050], ["f", 600]]);
  const boards = planBoards(state, rated, 4);
  const sectionOf = new Map(boards.flatMap((b) => [[b.white, b.section], [b.black, b.section]]));
  assertEquals([sectionOf.get("a"), sectionOf.get("b"), sectionOf.get("e")], [1, 1, 1]);
  assertEquals([sectionOf.get("c"), sectionOf.get("d"), sectionOf.get("f")], [2, 2, 2]);
  assertEquals(viewRound(state, 1)?.boards.map((b) => b.section), [1, 2]);
});

Deno.test("each section pairs its own next round while the other is still playing", () => {
  const sections = [{ id: "s1", number: 1, label: "Open" }, { id: "s2", number: 2, label: "Under 1000" }];
  const state = night({
    event: {
      id: "e1",
      name: "Big night",
      status: "open",
      format: "swiss",
      settings: { rounds: 4, split_rating: 1000 },
      season_id: null,
    },
    rounds: [
      { id: "r1", number: 1, status: "in_progress", pairing: "swiss", sectionId: "s1" },
      { id: "r2", number: 1, status: "in_progress", pairing: "swiss", sectionId: "s2" },
      { id: "r3", number: 2, status: "in_progress", pairing: "swiss", sectionId: "s1" },
    ],
    games: [
      { ...game(1, 1, "a", "c", "1-0"), roundId: "r1", sectionId: "s1" },
      { ...game(1, 2, "b", "d", "1-0"), roundId: "r1", sectionId: "s1" },
      { ...game(1, 1, "e", "g", null), roundId: "r2", sectionId: "s2", id: "u1" },
      { ...game(1, 2, "f", "h", "0-1"), roundId: "r2", sectionId: "s2", id: "u2" },
      { ...game(2, 1, "a", "b", "1/2-1/2"), roundId: "r3", sectionId: "s1" },
      { ...game(2, 2, "d", "c", "1-0"), roundId: "r3", sectionId: "s1" },
    ],
    checkedIn: ["a", "b", "c", "d", "e", "f", "g", "h", "i"],
    sections,
    byeRequests: [{ player: "c", round: 3 }, { player: "e", round: 2 }],
  });
  const rated = new Map([..."abcdefghi"].map((id, index) => [id, 1400 - index * 100]));
  // Open is on its round 3, with c sitting it out by request; i, new and at 600, is Under 1000's.
  const open = planBoards(state, rated, 4, 1);
  assertEquals(
    open.map(({ board, section, black, requested }) => [board, section, black === null, requested ?? false]),
    [
      [1, 1, false, false],
      [2, 1, true, false],
      [3, 1, true, true],
    ],
  );
  assertEquals(open.find((board) => board.requested)?.white, "c");
  // Under 1000 has a game with no result: the rules will not pair it yet.
  assertThrows(() => planBoards(state, rated, 4, 2));
  // Its round, read on its own, and round 1 read for both.
  assertEquals(viewRound(state, 2, 1)?.section, 1);
  assertEquals(viewRound(state, 2, 1)?.boards.length, 2);
  assertEquals(viewRound(state, 2, 2), null);
  assertEquals(viewRound(state, 1)?.boards.map((board) => [board.section, board.board]), [[1, 1], [1, 2], [2, 1], [
    2,
    2,
  ]]);
  assertEquals(viewRound(state, 1)?.section, undefined);
});
