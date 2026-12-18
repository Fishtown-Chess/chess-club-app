import { describe, expect, it } from "vitest";
import { rounds } from "./quads.ts";
import { ladderBoards, ladderSeatingReadiness, seatLadderNight } from "./seating.ts";

const ratings = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe("seatLadderNight", () => {
  it("seats a first night by club rating, highest first (the-ladder.md: how a night works)", () => {
    const seated = seatLadderNight({
      ladder: [],
      checkedIn: ["a", "b", "c", "d", "e", "f", "g", "h"],
      ratings: ratings({ a: 400, b: 1600, c: 1100, d: 1550, e: 700, f: 1100, g: 950, h: 300 }),
    });
    expect(seated.newcomers).toEqual(["b", "d", "c", "f", "g", "e", "a", "h"]);
    expect(seated.ladder).toEqual(seated.newcomers);
    expect(seated.quads.map((q) => q.ids)).toEqual([
      ["b", "d", "c", "f"],
      ["g", "e", "a", "h"],
    ]);
    expect(seated.quads[0]!.games).toEqual(rounds(["b", "d", "c", "f"]));
  });

  it("keeps the ladder's order for those on it and leaves absent players off tonight's quads", () => {
    const seated = seatLadderNight({
      ladder: ["p1", "p2", "p3", "p4", "p5", "p6"],
      checkedIn: ["p6", "p5", "p3", "p2", "p1"],
      ratings: ratings({ p1: 100, p2: 2000, p3: 900, p4: 1500, p5: 1200, p6: 800 }),
    });
    expect(seated.newcomers).toEqual([]);
    expect(seated.ladder).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
    expect(seated.quads.map((q) => q.ids)).toEqual([["p1", "p2", "p3", "p5", "p6"]]);
  });

  it("puts a newcomer after everyone in their rating band or a higher one, the stronger newcomer first", () => {
    const seated = seatLadderNight({
      ladder: ["p1", "p2", "p3", "p4"],
      // p1 and p2 are in the 1000 band, p3 below 500, p4 has no rating at all.
      checkedIn: ["p1", "p2", "p3", "p4", "n1", "n2", "n3"],
      ratings: ratings({ p1: 1200, p2: 1000, p3: 450, n1: 1100, n2: 1300, n3: 1300 }),
    });
    // n2 and n3 tie on rating and go by id; n1 joins after them, in the same band.
    expect(seated.newcomers).toEqual(["n2", "n3", "n1"]);
    expect(seated.ladder).toEqual(["p1", "p2", "n2", "n3", "n1", "p3", "p4"]);
    expect(seated.quads.map((q) => q.ids)).toEqual([
      ["p1", "p2", "n2", "n3"],
      ["n1", "p3", "p4"],
    ]);
  });

  it("puts a newcomer with no rating at the bottom, and orders unrated newcomers by id", () => {
    const seated = seatLadderNight({ ladder: ["p1"], checkedIn: ["z", "p1", "y"], ratings: ratings({ p1: 300 }) });
    expect(seated.newcomers).toEqual(["y", "z"]);
    expect(seated.ladder).toEqual(["p1", "y", "z"]);
  });

  it("seats nobody with fewer than two players", () => {
    expect(seatLadderNight({ ladder: [], checkedIn: ["a"], ratings: new Map() }).quads).toEqual([]);
  });
});

describe("ladderBoards", () => {
  it("keeps each quad at its own boards every round, with no board for the player sitting out", () => {
    const seated = seatLadderNight({
      ladder: ["a", "b", "c", "d", "e", "f", "g"],
      checkedIn: ["a", "b", "c", "d", "e", "f", "g"],
      ratings: new Map(),
    });
    expect(seated.quads.map((q) => q.ids.length)).toEqual([4, 3]);
    const boards = ladderBoards(seated.quads);
    // Four players: three rounds of two boards. Three players: six rounds of one board, after Quad 1's two.
    expect(boards.filter((b) => b.quad === 1).map((b) => [b.round, b.board])).toEqual([
      [1, 1], [1, 2], [2, 1], [2, 2], [3, 1], [3, 2],
    ]);
    expect(boards.filter((b) => b.quad === 2).map((b) => [b.round, b.board])).toEqual([
      [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3],
    ]);
    expect(boards.map((b) => b.round)).toEqual([...boards.map((b) => b.round)].sort((x, y) => x - y));
    expect(boards[0]).toEqual({ quad: 1, round: 1, board: 1, ...pair(seated.quads[0]!.games[0]!) });
  });

  it("gives a quad of five two boards", () => {
    const boards = ladderBoards([{ ids: ["a", "b", "c", "d", "e"], games: rounds(["a", "b", "c", "d", "e"]) }]);
    expect(new Set(boards.map((b) => b.board))).toEqual(new Set([1, 2]));
    expect(boards).toHaveLength(10);
  });
});

function pair(game: { white: string; black: string }) {
  return { white: game.white, black: game.black };
}

describe("ladderSeatingReadiness", () => {
  it("seats an open Ladder night with two or more checked in", () => {
    expect(
      ladderSeatingReadiness({ status: "open", format: "ladder", seated: false, checkedIn: 2, otherSeatedNight: null }),
    ).toEqual({ canSeat: true, blockers: [] });
  });

  it("names everything in the way", () => {
    expect(
      ladderSeatingReadiness({
        status: "draft",
        format: "swiss",
        seated: true,
        checkedIn: 1,
        otherSeatedNight: { eventId: "e2", name: "Week 2" },
      }),
    ).toEqual({
      canSeat: false,
      blockers: [
        { kind: "not-open", status: "draft" },
        { kind: "not-ladder", format: "swiss" },
        { kind: "seated" },
        { kind: "too-few-players", checkedIn: 1 },
        { kind: "another-night-seated", eventId: "e2", name: "Week 2" },
      ],
    });
  });
});
