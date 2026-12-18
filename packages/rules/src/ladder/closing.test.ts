import { describe, expect, it } from "vitest";
import { DEFAULT_PER_GAME_POINTS } from "../season.ts";
import type { SwissResult } from "../swiss/pairing.ts";
import {
  closeLadderNight,
  type LadderGameStatus,
  ladderClosingReadiness,
  ladderGame,
  type LadderNightGame,
  ladderQuadTables,
} from "./closing.ts";
import { ladderBoards, seatLadderNight } from "./seating.ts";

/** Tonight's games as the database would hold them, the higher seat beating the lower unless `result` says otherwise. */
function played(
  ladder: string[],
  here: string[],
  result: (game: { white: string; black: string; round: number }) => SwissResult | null = () => null,
): { quads: { ids: string[] }[]; games: LadderNightGame[] } {
  const seated = seatLadderNight({ ladder, checkedIn: here, ratings: new Map() });
  const seat = new Map(ladder.map((id, i) => [id, i]));
  const games = ladderBoards(seated.quads).map((board) => ({
    ...board,
    result: result(board) ?? (seat.get(board.white)! < seat.get(board.black)! ? "1-0" : "0-1"),
  }));
  return { quads: seated.quads.map((q) => ({ ids: q.ids })), games };
}

const eight = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

describe("ladderGame", () => {
  const game = (result: SwissResult | null): LadderNightGame => ({ quad: 1, round: 2, board: 1, white: "w", black: "b", result });
  it("reads each stored result the way the Ladder scores it", () => {
    expect(ladderGame(game("1-0"))).toEqual({ round: 2, white: "w", black: "b", result: 1 });
    expect(ladderGame(game("0-1"))).toEqual({ round: 2, white: "w", black: "b", result: 0 });
    expect(ladderGame(game("1/2-1/2"))).toEqual({ round: 2, white: "w", black: "b", result: 0.5 });
    expect(ladderGame(game("+/-"))).toEqual({ round: 2, white: "w", black: "b", result: 1, forfeit: true });
    expect(ladderGame(game("-/+"))).toEqual({ round: 2, white: "w", black: "b", result: 0, forfeit: true });
    expect(ladderGame(game("-/-"))).toBeNull();
    expect(ladderGame(game(null))).toEqual({ round: 2, white: "w", black: "b", result: null });
  });
});

describe("ladderQuadTables", () => {
  it("ranks each quad by its own games", () => {
    const { quads, games } = played(eight, eight);
    const tables = ladderQuadTables(quads, games);
    expect(tables.map((t) => [t.quad, t.order, t.done, t.tied, t.needsPick, t.pick])).toEqual([
      [1, ["p1", "p2", "p3", "p4"], true, [], false, null],
      [2, ["p5", "p6", "p7", "p8"], true, [], false, null],
    ]);
    expect(tables[0]!.scores).toEqual({ p1: 3, p2: 2, p3: 1, p4: 0 });
  });

  it("is not done while a game has no result, and asks for armageddon only once it is", () => {
    const four = ["a", "b", "c", "d"];
    // Every game a draw: all four level on everything.
    const { quads, games } = played(four, four, () => "1/2-1/2");
    const open = games.map((g, i) => (i === 0 ? { ...g, result: null } : g));
    const [before] = ladderQuadTables(quads, open);
    expect([before!.done, before!.needsPick]).toEqual([false, false]);
    const [after] = ladderQuadTables(quads, games);
    expect([after!.done, after!.tied, after!.needsPick, after!.pick]).toEqual([true, four, true, null]);
  });

  it("takes an armageddon winner who is tied, and ignores one who is not", () => {
    const four = ["a", "b", "c", "d"];
    const { games } = played(four, four, () => "1/2-1/2");
    const [picked] = ladderQuadTables([{ ids: four, pick: "c" }], games);
    expect([picked!.order[0], picked!.needsPick, picked!.pick]).toEqual(["c", false, "c"]);
    const { games: decided } = played(four, four);
    const [needless] = ladderQuadTables([{ ids: four, pick: "c" }], decided);
    expect([needless!.order[0], needless!.needsPick, needless!.pick]).toEqual(["a", false, null]);
  });

  it("counts a no-show for the player who came, never as a win with Black, and a double no-show for nobody", () => {
    const four = ["a", "b", "c", "d"];
    const { quads, games } = played(four, four, (g) => (g.white === "d" || g.black === "d" ? (g.white === "d" ? "-/+" : "+/-") : null));
    const [table] = ladderQuadTables(quads, games);
    expect(table!.scores.d).toBe(0);
    expect(table!.order.at(-1)).toBe("d");
    const both = played(four, four, () => "-/-");
    const [none] = ladderQuadTables(both.quads, both.games);
    expect(none!.scores).toEqual({ a: 0, b: 0, c: 0, d: 0 });
    expect(none!.order).toEqual(four);
  });
});

describe("ladderClosingReadiness", () => {
  const settled = (games: LadderNightGame[]): LadderGameStatus[] =>
    games.map((g) => ({ ...g, status: g.result === null ? "pending" : "final", claimed: false }));

  it("closes a seated, open Ladder night with every game settled", () => {
    const { quads, games } = played(eight, eight);
    expect(ladderClosingReadiness({ status: "open", format: "ladder", quads, games: settled(games) })).toEqual({
      canClose: true,
      blockers: [],
    });
  });

  it("names the night, the seating and the games in the way, and leaves armageddon until they are settled", () => {
    const four = ["a", "b", "c", "d"];
    const { quads, games } = played(four, four, () => "1/2-1/2");
    const status = settled(games);
    status[0] = { ...status[0]!, status: "pending", result: null };
    status[1] = { ...status[1]!, disputed: true };
    expect(ladderClosingReadiness({ status: "closed", format: "swiss", quads: [], games: status }).blockers).toEqual([
      { kind: "not-open", status: "closed" },
      { kind: "not-ladder", format: "swiss" },
      { kind: "not-seated" },
      { kind: "unreported", round: 1, boards: [1] },
      { kind: "disputed", round: 1, boards: [2] },
    ]);
    expect(ladderClosingReadiness({ status: "open", format: "ladder", quads, games: settled(games) })).toEqual({
      canClose: false,
      blockers: [{ kind: "armageddon", quad: 1, tied: four }],
    });
  });
});

describe("closeLadderNight", () => {
  const base = { date: "2027-02-04", finale: false, missed: {}, absence: 2, points: DEFAULT_PER_GAME_POINTS };

  it("moves Quad 2's winner up and Quad 1's last place down, and writes everyone's night (the-ladder.md: moving up and down)", () => {
    const { quads, games } = played(eight, eight);
    const closed = closeLadderNight({ ...base, ladder: eight, quads, games });
    expect(closed.ladder.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p5", "p4", "p6", "p7", "p8"]);
    expect(closed.ladder.map((p) => [p.rank, p.quad, p.missed])).toEqual([
      [1, 1, 0], [2, 1, 0], [3, 1, 0], [4, 1, 0], [5, 2, 0], [6, 2, 0], [7, 2, 0], [8, 2, 0],
    ]);
    expect([closed.ups, closed.downs, closed.drops, closed.champion]).toEqual([["p5"], ["p4"], [], null]);
    expect(closed.results.map((r) => [r.id, r.quad, r.place])).toEqual([
      ["p1", 1, 1], ["p2", 1, 2], ["p3", 1, 3], ["p4", 1, 4],
      ["p5", 2, 1], ["p6", 2, 2], ["p7", 2, 3], ["p8", 2, 4],
    ]);
    // the-ladder.md, "The season": 10 a win, 6 a draw, 2 a loss. Three wins is 30, three losses 6.
    expect(closed.results[0]).toEqual({
      id: "p1", quad: 1, place: 1, played: 3, points: 3, seasonPoints: 30,
      wins: 3, draws: 0, losses: 0, forfeitWins: 0, forfeitLosses: 0,
    });
    expect(closed.results[3]!.seasonPoints).toBe(6);
    expect(closed.quads.map((q) => q.order[0])).toEqual(["p1", "p5"]);
  });

  it("scores draws, a no-show for the player who came only, and a double no-show for nobody", () => {
    const four = ["a", "b", "c", "d"];
    const { quads, games } = played(four, four, (g) => {
      const has = (id: string) => g.white === id || g.black === id;
      if (has("a") && has("b")) return "-/-";
      if (has("d")) return g.white === "d" ? "-/+" : "+/-";
      return "1/2-1/2";
    });
    const closed = closeLadderNight({ ...base, ladder: four, quads, games });
    const row = (id: string) => closed.results.find((r) => r.id === id)!;
    // a: double no-show with b, a no-show win over d, a draw with c.
    expect(row("a")).toMatchObject({ played: 1, draws: 1, forfeitWins: 1, forfeitLosses: 1, points: 1.5, seasonPoints: 16 });
    // d didn't come to any of them: nothing on the night, nothing for the season.
    expect(row("d")).toMatchObject({ played: 0, forfeitLosses: 3, points: 0, seasonPoints: 0, place: 4 });
  });

  it("counts missed weeks and drops a player a quad after two in a row", () => {
    const ten = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10"];
    const here = ten.filter((id) => id !== "p2" && id !== "p9");
    const { quads, games } = played(ten, here);
    const closed = closeLadderNight({ ...base, ladder: ten, missed: { p2: 1, p9: 0, p1: 3 }, quads, games });
    expect(closed.drops).toEqual(["p2"]);
    const at = (id: string) => closed.ladder.find((p) => p.id === id)!;
    expect([at("p2").missed, at("p9").missed, at("p1").missed]).toEqual([2, 1, 0]);
    expect(at("p2").rank).toBe(6);
  });

  it("names the champion on the finale", () => {
    const { quads, games } = played(eight, eight);
    expect(closeLadderNight({ ...base, finale: true, ladder: eight, quads, games }).champion).toBe("p1");
  });

  it("refuses a night with a seated player missing from the ladder, a game with no result, or a tie with no winner", () => {
    const { quads, games } = played(eight, eight);
    expect(() => closeLadderNight({ ...base, ladder: eight.slice(1), quads, games })).toThrow(/not on the ladder/);
    const open = games.map((g, i) => (i === 0 ? { ...g, result: null } : g));
    expect(() => closeLadderNight({ ...base, ladder: eight, quads, games: open })).toThrow(/unplayed/);
    const four = ["a", "b", "c", "d"];
    const drawn = played(four, four, () => "1/2-1/2");
    expect(() => closeLadderNight({ ...base, ladder: four, ...drawn })).toThrow(/armageddon/);
    const picked = closeLadderNight({ ...base, ladder: four, games: drawn.games, quads: [{ ids: four, pick: "d" }] });
    expect(picked.results[0]!.id).toBe("d");
  });
});
