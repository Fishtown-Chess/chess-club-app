import { describe, expect, it } from "vitest";
import { rounds, seatQuads, sizes } from "./quads.ts";
import pinned from "./__fixtures__/schedules.json";

const ids = (n: number) => ["A", "B", "C", "D", "E", "F"].slice(0, n);

describe("sizes", () => {
  it("makes quads of 4 and absorbs the remainder with 3s or a 5", () => {
    expect(sizes(8)).toEqual([4, 4]);
    expect(sizes(9)).toEqual([4, 5]);
    expect(sizes(10)).toEqual([4, 3, 3]);
    expect(sizes(11)).toEqual([4, 4, 3]);
    expect(sizes(16)).toEqual([4, 4, 4, 4]);
  });

  it("keeps 2 to 5 players together and gives nothing for fewer than 2", () => {
    expect(sizes(0)).toEqual([]);
    expect(sizes(1)).toEqual([]);
    expect(sizes(2)).toEqual([2]);
    expect(sizes(3)).toEqual([3]);
    expect(sizes(5)).toEqual([5]);
  });

  it("always seats everyone", () => {
    for (let n = 2; n <= 60; n++) {
      const s = sizes(n);
      expect(s.reduce((a, b) => a + b, 0)).toBe(n);
      for (const q of s) expect(q === 3 || q === 4 || q === 5 || (n === 2 && q === 2)).toBe(true);
    }
  });

  it("matches the pinned sizes for 0 to 25 players", () => {
    for (const [n, expected] of Object.entries(pinned.sizes)) expect(sizes(Number(n))).toEqual(expected);
  });
});

describe("rounds", () => {
  it("has four players play each other once over three rounds (the-ladder.md: one quad, 4 players, 3 rounds)", () => {
    const games = rounds(ids(4));
    expect(games).toHaveLength(6);
    expect(new Set(games.map((g) => g.round))).toEqual(new Set([1, 2, 3]));
    const pairs = games.map((g) => [g.white, g.black].sort().join("-")).sort();
    expect(pairs).toEqual(["A-B", "A-C", "A-D", "B-C", "B-D", "C-D"]);
    for (const g of games) expect(g.result).toBeNull();
  });

  it("gives everyone two games per round at most one, and balances colours in a quad of 4", () => {
    const games = rounds(ids(4));
    for (const id of ids(4)) {
      const mine = games.filter((g) => g.white === id || g.black === id);
      expect(mine.map((g) => g.round).sort()).toEqual([1, 2, 3]);
      const whites = mine.filter((g) => g.white === id).length;
      expect([1, 2]).toContain(whites);
    }
  });

  it("has a group of three play each other twice with colours reversed (FAQ: what if there aren't exactly four)", () => {
    const games = rounds(ids(3));
    expect(games).toHaveLength(6);
    for (const id of ids(3)) {
      const mine = games.filter((g) => g.white === id || g.black === id);
      expect(mine).toHaveLength(4);
      expect(mine.filter((g) => g.white === id)).toHaveLength(2);
    }
    const first = games.slice(0, 3);
    const second = games.slice(3);
    first.forEach((g, i) => {
      expect(second[i]).toEqual({ round: g.round + 3, white: g.black, black: g.white, result: null });
    });
  });

  it("has a group of five play four games each, two with each colour, with one break (FAQ: a group of five)", () => {
    const games = rounds(ids(5));
    expect(games).toHaveLength(10);
    const roundsPlayed = new Set(games.map((g) => g.round));
    expect(roundsPlayed.size).toBe(5);
    for (const id of ids(5)) {
      const mine = games.filter((g) => g.white === id || g.black === id);
      expect(mine).toHaveLength(4);
      expect(new Set(mine.map((g) => g.round)).size).toBe(4);
      expect(mine.filter((g) => g.white === id)).toHaveLength(2);
      expect(mine.filter((g) => g.black === id)).toHaveLength(2);
    }
    // Every round has exactly two boards, so exactly one player sits out, and the
    // top seat takes the first break.
    for (let r = 1; r <= 5; r++) expect(games.filter((g) => g.round === r)).toHaveLength(2);
    const resting = (r: number) => ids(5).find((id) => !games.some((g) => g.round === r && (g.white === id || g.black === id)));
    expect([1, 2, 3, 4, 5].map(resting)).toEqual(["A", "B", "C", "D", "E"]);
  });

  it("balances colours for any odd group and plays every pair once", () => {
    for (const n of [5, 7, 9]) {
      const players = Array.from({ length: n }, (_, i) => `p${i}`);
      const games = rounds(players);
      expect(games).toHaveLength((n * (n - 1)) / 2);
      expect(new Set(games.map((g) => [g.white, g.black].sort().join("-"))).size).toBe(games.length);
      for (const id of players) expect(games.filter((g) => g.white === id)).toHaveLength((n - 1) / 2);
    }
  });

  it("has two players play twice, once with each colour", () => {
    expect(rounds(ids(2))).toEqual([
      { round: 1, white: "A", black: "B", result: null },
      { round: 2, white: "B", black: "A", result: null },
    ]);
  });

  it("returns no games for one or zero players", () => {
    expect(rounds([])).toEqual([]);
    expect(rounds(["A"])).toEqual([]);
  });

  it("matches the pinned schedules and colours exactly for 2 to 6 players", () => {
    for (const [n, expected] of Object.entries(pinned.rounds)) {
      const mapped = expected.map((g) => ({ round: g.r, white: g.w, black: g.b, result: g.res }));
      expect(rounds(ids(Number(n)))).toEqual(mapped);
    }
  });
});

describe("seatQuads", () => {
  it("seats players present in ladder order and sizes the quads", () => {
    const ladder = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"];
    const quads = seatQuads(ladder, ["p9", "p2", "p3", "p5", "p6", "p7", "p8"]);
    expect(quads.map((q) => q.ids)).toEqual([
      ["p2", "p3", "p5", "p6"],
      ["p7", "p8", "p9"],
    ]);
    expect(quads[0]!.games).toEqual(rounds(["p2", "p3", "p5", "p6"]));
    expect(quads[1]!.games).toHaveLength(6);
    expect(quads.every((q) => q.pick === null)).toBe(true);
  });

  it("ignores check-ins that are not on the ladder and gives no quads for one player", () => {
    expect(seatQuads(["a", "b"], ["b", "zz"])).toEqual([]);
    expect(seatQuads(["a", "b"], ["a", "b", "zz"]).map((q) => q.ids)).toEqual([["a", "b"]]);
  });
});
