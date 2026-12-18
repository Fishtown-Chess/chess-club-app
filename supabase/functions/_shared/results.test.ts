import { assertEquals } from "@std/assert";
import { swissNightResults } from "../../../packages/rules/src/index.ts";
import type { NightGame, NightState } from "./night-state.ts";
import { closingInput, nightResults } from "./results.ts";

const game = (
  round: number,
  board: number,
  white: string,
  black: string | null,
  result: NightGame["result"],
  resultStatus: NightGame["resultStatus"] = result === null ? "pending" : "final",
): NightGame => ({
  id: `g${round}-${board}`,
  roundId: `r${round}`,
  round,
  board,
  whiteId: white,
  blackId: black,
  result,
  resultStatus,
});

// Two rounds: a beat b and c drew d; then a beat c, d beat b, and e, who came late, had the bye.
const night: NightState = {
  event: { id: "e1", name: "Swiss night", status: "open", format: "swiss", settings: { rounds: 5 }, season_id: null },
  rounds: [
    { id: "r1", number: 1, status: "complete", pairing: "swiss" },
    { id: "r2", number: 2, status: "in_progress", pairing: "swiss" },
  ],
  games: [
    game(1, 1, "a", "b", "1-0"),
    game(1, 2, "c", "d", "1/2-1/2", "submitted"),
    game(2, 1, "a", "c", "1-0"),
    game(2, 2, "d", "b", "1-0"),
    game(2, 3, "e", null, "+/-"),
  ],
  checkedIn: ["a", "b", "c", "d", "e"],
  claims: [],
  reportedGameIds: [],
  disputedGameIds: [],
  byeRequests: [],
};
const ratings = new Map([["a", 1800], ["b", 1700], ["c", 1600], ["d", 1500], ["e", 1400]]);
const POINTS = { win: 10, draw: 6, loss: 2 };

Deno.test("the closing checks see every game of every round, with its unsettled claims", () => {
  const state: NightState = {
    ...night,
    claims: [{ gameId: "g2-2", status: "pending" }, { gameId: "g1-1", status: "rejected" }],
  };
  assertEquals(closingInput(state), {
    status: "open",
    format: "swiss",
    roundsPaired: 2,
    games: [
      { round: 1, board: 1, status: "final", claimed: false },
      { round: 1, board: 2, status: "submitted", claimed: false },
      { round: 2, board: 1, status: "final", claimed: false },
      { round: 2, board: 2, status: "final", claimed: true },
      { round: 2, board: 3, status: "final", claimed: false },
    ],
  });
});

Deno.test("the closing checks see a dispute waiting for an organizer, in any round", () => {
  const state: NightState = { ...night, disputedGameIds: ["g1-1", "g2-1"] };
  const games = closingInput(state).games;
  assertEquals(games.filter((g) => g.disputed).map((g) => [g.round, g.board]), [[1, 1], [2, 1]]);
  assertEquals(games.filter((g) => !g.disputed).every((g) => !("disputed" in g)), true);
});

Deno.test("the results are the rules' ranking of the night, as rows for the database", () => {
  const rows = nightResults(night, ratings, POINTS);
  assertEquals(rows.map((row) => [row.user_id, row.place, row.game_points, row.season_points]), [
    ["a", 1, 2, 20],
    ["d", 2, 1.5, 16],
    // e's first bye of the night earns what a win does.
    ["e", 3, 1, 10],
    ["c", 4, 0.5, 8],
    ["b", 5, 0, 4],
  ]);
  assertEquals(rows[0], {
    user_id: "a",
    place: 1,
    games_played: 2,
    game_points: 2,
    season_points: 20,
    wins: 2,
    draws: 0,
    losses: 0,
    byes: 0,
    forfeit_wins: 0,
    forfeit_losses: 0,
  });
  assertEquals(rows.find((row) => row.user_id === "e"), {
    user_id: "e",
    place: 3,
    games_played: 0,
    game_points: 1,
    season_points: 10,
    wins: 0,
    draws: 0,
    losses: 0,
    byes: 1,
    forfeit_wins: 0,
    forfeit_losses: 0,
  });
  // The same as asking the rules directly.
  const players = [...ratings].map(([id, rating]) => ({ id, rating }));
  const history = [
    {
      games: [{ white: "a", black: "b", result: "1-0" as const }, {
        white: "c",
        black: "d",
        result: "1/2-1/2" as const,
      }],
      byes: [],
    },
    {
      games: [{ white: "a", black: "c", result: "1-0" as const }, { white: "d", black: "b", result: "1-0" as const }],
      byes: ["e"],
    },
  ];
  assertEquals(
    rows.map((row) => [row.user_id, row.place, row.season_points]),
    swissNightResults(players, history, POINTS).map((result) => [result.id, result.place, result.seasonPoints]),
  );
});

Deno.test("someone checked in who never played gets no result", () => {
  const late = { ...night, checkedIn: [...night.checkedIn, "f"] };
  assertEquals(nightResults(late, ratings, POINTS).some((row) => row.user_id === "f"), false);
});
