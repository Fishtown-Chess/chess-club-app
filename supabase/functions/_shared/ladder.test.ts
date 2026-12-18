import { assertEquals, assertThrows } from "@std/assert";
import { type LadderNight, ladderSettings, quadGames, quadSeats, quadViews, touchedGames } from "./ladder.ts";
import type { NightGame, NightState } from "./night-state.ts";

const game = (
  round: number,
  board: number,
  white: string,
  black: string,
  section: string,
  result: NightGame["result"] = null,
): NightGame => ({
  id: `g${round}-${board}`,
  roundId: `r${round}`,
  round,
  board,
  whiteId: white,
  blackId: black,
  result,
  resultStatus: result === null ? "pending" : "final",
  sectionId: section,
});

// Two quads of two: a and b in Quad 1, c and d in Quad 2, each playing twice.
const night: NightState = {
  event: { id: "e1", name: "Ladder night", status: "open", format: "ladder", settings: {}, season_id: "s1" },
  rounds: [
    { id: "r1", number: 1, status: "in_progress", pairing: "round_robin" },
    { id: "r2", number: 2, status: "in_progress", pairing: "round_robin" },
  ],
  games: [
    game(1, 1, "a", "b", "q1", "1-0"),
    game(1, 2, "c", "d", "q2"),
    game(2, 1, "b", "a", "q1"),
    game(2, 2, "d", "c", "q2"),
  ],
  checkedIn: ["a", "b", "c", "d"],
  claims: [],
  reportedGameIds: [],
  disputedGameIds: [],
  byeRequests: [],
};

const ladder: LadderNight = {
  sections: [
    {
      id: "q1",
      number: 1,
      label: "Quad 1",
      members: [{ userId: "a", seat: 1, wonArmageddon: false }, { userId: "b", seat: 2, wonArmageddon: true }],
    },
    {
      id: "q2",
      number: 2,
      label: "Quad 2",
      members: [{ userId: "c", seat: 1, wonArmageddon: false }, { userId: "d", seat: 2, wonArmageddon: false }],
    },
  ],
  ladder: ["a", "b", "c", "d"],
  missed: {},
  otherSeatedNight: null,
  date: "2027-01-07",
};

Deno.test("a Ladder night's settings: two missed weeks drop a quad unless it says otherwise", () => {
  assertEquals(ladderSettings({}), { absence: 2, finale: false });
  assertEquals(ladderSettings(null), { absence: 2, finale: false });
  assertEquals(ladderSettings({ absence: 0, finale: true }), { absence: 0, finale: true });
  assertEquals(ladderSettings({ absence: 1.5, finale: "yes" }), { absence: 2, finale: false });
});

Deno.test("each quad's seats, with the armageddon winner given or kept", () => {
  assertEquals(quadSeats(ladder), [{ ids: ["a", "b"], pick: "b" }, { ids: ["c", "d"], pick: null }]);
  assertEquals(quadSeats(ladder, new Map([[1, "a"], [2, "d"]])), [{ ids: ["a", "b"], pick: "a" }, {
    ids: ["c", "d"],
    pick: "d",
  }]);
});

Deno.test("the night's games carry their quad and where their results stand", () => {
  const state: NightState = {
    ...night,
    claims: [{ gameId: "g1-2", status: "pending" }, { gameId: "g2-2", status: "rejected" }],
    disputedGameIds: ["g1-1"],
  };
  assertEquals(quadGames(state, ladder), [
    {
      quad: 1,
      round: 1,
      board: 1,
      white: "a",
      black: "b",
      result: "1-0",
      status: "final",
      claimed: false,
      disputed: true,
    },
    { quad: 2, round: 1, board: 2, white: "c", black: "d", result: null, status: "pending", claimed: true },
    { quad: 1, round: 2, board: 1, white: "b", black: "a", result: null, status: "pending", claimed: false },
    { quad: 2, round: 2, board: 2, white: "d", black: "c", result: null, status: "pending", claimed: false },
  ]);
  const stray: NightState = { ...night, games: [{ ...night.games[0]!, sectionId: null }] };
  assertThrows(() => quadGames(stray, ladder), Error, "not a game of one of its quads");
});

Deno.test("each quad as the functions answer with it", () => {
  assertEquals(quadViews(night, ladder)[0], {
    sectionId: "q1",
    number: 1,
    label: "Quad 1",
    players: ["a", "b"],
    rounds: 2,
    games: [
      { gameId: "g1-1", round: 1, board: 1, whiteId: "a", blackId: "b" },
      { gameId: "g2-1", round: 2, board: 1, whiteId: "b", blackId: "a" },
    ],
  });
});

Deno.test("a game with a result, a report or a claim keeps the seating", () => {
  assertEquals(touchedGames(night), [{ round: 1, board: 1 }]);
  const state: NightState = {
    ...night,
    games: night.games.map((g) => ({ ...g, result: null, resultStatus: "pending" as const })),
    reportedGameIds: ["g2-1"],
    claims: [{ gameId: "g2-2", status: "rejected" }],
  };
  assertEquals(touchedGames(state), [{ round: 2, board: 1 }, { round: 2, board: 2 }]);
});
