import { describe, expect, it } from "vitest";
import type { GameResult } from "../types.ts";
import { blackWins, done, miniScores, rank, scores } from "./rank.ts";
import { rounds, type Quad } from "./quads.ts";

/** Build a quad from results keyed "white-black" => result, on the standard schedule. */
function quad(ids: string[], results: Record<string, GameResult | null>, pick: string | null = null): Quad {
  const games = rounds(ids).map((g) => {
    const key = `${g.white}-${g.black}`;
    if (!(key in results)) throw new Error(`no result for ${key}`);
    return { ...g, result: results[key] ?? null };
  });
  return { ids, games, pick };
}

// Schedule for A,B,C,D: A-D, B-C, C-A, D-B, A-B, C-D (white listed first).
const docNight = quad(["Ana", "Ben", "Cal", "Dee"], {
  "Ana-Dee": 0, // Dee beats Ana
  "Ben-Cal": 1, // Ben beats Cal
  "Cal-Ana": 0, // Ana beats Cal
  "Dee-Ben": 0, // Ben beats Dee
  "Ana-Ben": 1, // Ana beats Ben
  "Cal-Dee": 1, // Cal beats Dee
});

describe("scores", () => {
  it("gives 1 for a win, half for a draw, 0 for a loss (the-ladder.md: who wins the quad)", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": 0.5, "C-A": 0, "D-B": 0.5, "A-B": 0.5, "C-D": 0 });
    expect(scores(q)).toEqual({ A: 2.5, B: 1.5, C: 0.5, D: 1.5 });
  });

  it("counts a game for a player who is not seated in the quad, as the prototype did", () => {
    const q = {
      ids: ["A", "B"],
      games: [
        { round: 1, white: "A", black: "Z", result: 1 as const },
        { round: 2, white: "Y", black: "A", result: 0.5 as const },
      ],
    };
    expect(scores(q)).toEqual({ A: 1.5, B: 0, Z: 0, Y: 0.5 });
  });

  it("counts unplayed games as nothing", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": null, "C-A": null, "D-B": null, "A-B": null, "C-D": null });
    expect(scores(q)).toEqual({ A: 1, B: 0, C: 0, D: 0 });
  });
});

describe("miniScores", () => {
  it("only counts games among the group", () => {
    expect(miniScores(docNight, ["Ana", "Ben"])).toEqual({ Ana: 1, Ben: 0 });
    expect(miniScores(docNight, ["Cal", "Dee"])).toEqual({ Cal: 1, Dee: 0 });
    expect(miniScores(docNight, ["Ana", "Ben", "Dee"])).toEqual({ Ana: 1, Ben: 1, Dee: 1 });
  });

  it("skips unplayed games", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": null, "C-A": null, "D-B": null, "A-B": null, "C-D": null });
    expect(miniScores(q, ["A", "B"])).toEqual({ A: 0, B: 0 });
  });
});

describe("blackWins", () => {
  it("counts wins with the black pieces for players in the group only", () => {
    // Dee beat Ana as Black; Ana beat Cal as Black; Ben beat Dee as Black.
    expect(blackWins(docNight, ["Ana", "Ben", "Cal", "Dee"])).toEqual({ Ana: 1, Ben: 1, Cal: 0, Dee: 1 });
    expect(blackWins(docNight, ["Cal", "Dee"])).toEqual({ Cal: 0, Dee: 1 });
  });

  it("skips unplayed games and draws", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 0.5, "B-C": null, "C-A": 0, "D-B": null, "A-B": null, "C-D": null });
    expect(blackWins(q, ["A", "B", "C", "D"])).toEqual({ A: 1, B: 0, C: 0, D: 0 });
  });
});

describe("rank", () => {
  it("breaks a tie for first head to head (the-ladder.md example quad)", () => {
    const r = rank(docNight);
    expect(r.scores).toEqual({ Ana: 2, Ben: 2, Cal: 1, Dee: 1 });
    expect(r.order).toEqual(["Ana", "Ben", "Cal", "Dee"]);
    expect(r.top).toEqual(["Ana"]);
    expect(r.needPick).toBe(false);
  });

  it("orders by points before anything else", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 0, "B-C": 0, "C-A": 1, "D-B": 1, "A-B": 0.5, "C-D": 0.5 });
    // A 0.5, B 0.5, C 2.5, D 2.5 ... C beat A, D beat B, C-D drew: tie for first stays tied.
    const r = rank(q);
    expect(r.scores).toEqual({ A: 0.5, B: 0.5, C: 2.5, D: 2.5 });
    expect(r.order.slice(0, 2).sort()).toEqual(["C", "D"]);
    expect(r.top.sort()).toEqual(["C", "D"]);
    expect(r.needPick).toBe(true);
  });

  it("asks for an armageddon pick when the tie for first survives head to head", () => {
    // Everyone draws everyone: four-way tie.
    const q = quad(["A", "B", "C", "D"], { "A-D": 0.5, "B-C": 0.5, "C-A": 0.5, "D-B": 0.5, "A-B": 0.5, "C-D": 0.5 });
    const r = rank(q);
    expect(r.top).toEqual(["A", "B", "C", "D"]);
    expect(r.needPick).toBe(true);
    expect(r.order).toEqual(["A", "B", "C", "D"]);
  });

  it("puts the armageddon winner first when the pick is one of the tied players", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 0.5, "B-C": 0.5, "C-A": 0.5, "D-B": 0.5, "A-B": 0.5, "C-D": 0.5 }, "C");
    const r = rank(q);
    expect(r.order).toEqual(["C", "A", "B", "D"]);
    expect(r.needPick).toBe(false);
    expect(r.top).toEqual(["A", "B", "C", "D"]);
  });

  it("ignores a pick that names someone not tied for first", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 0, "B-C": 0, "C-A": 1, "D-B": 1, "A-B": 0.5, "C-D": 0.5 }, "A");
    const r = rank(q);
    expect(r.needPick).toBe(true);
    expect(r.order.slice(2).sort()).toEqual(["A", "B"]);
  });

  it("breaks a tie for first by most wins with Black when head to head is level (the-ladder.md: who wins the quad)", () => {
    // A beats B, B beats C, C beats A; all three beat D. Three-way tie at 2, mini-score 1 each.
    // Only B won a game with Black (against D), so B wins the quad without an armageddon game.
    const q = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": 1, "C-A": 1, "D-B": 0, "A-B": 1, "C-D": 1 });
    const r = rank(q);
    expect(r.scores).toEqual({ A: 2, B: 2, C: 2, D: 0 });
    expect(r.top).toEqual(["B"]);
    expect(r.needPick).toBe(false);
    // A and C are still level on everything, so seating order places A second.
    expect(r.order).toEqual(["B", "A", "C", "D"]);
  });

  it("breaks a two-way tie for first by wins with Black after a drawn head to head", () => {
    // A and B draw each other and finish on 2. A's win came with White, B's with Black.
    const q = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": 0.5, "C-A": 0.5, "D-B": 0, "A-B": 0.5, "C-D": 0 });
    const r = rank(q);
    expect(r.scores).toEqual({ A: 2, B: 2, C: 1, D: 1 });
    expect(r.order).toEqual(["B", "A", "D", "C"]);
    expect(r.top).toEqual(["B"]);
    expect(r.needPick).toBe(false);
  });

  it("settles a tie for last by wins with Black, then ladder position, never by armageddon", () => {
    // A group of five, where the colours allow it. Schedule: B-E, D-C | C-A, E-D | D-B, A-E | E-C, B-A | A-D, C-B.
    // D and E draw each other and win one game each, D's with Black (against A), E's with White (against C).
    // A and C also tie, on 2, with a drawn head to head; C's win came with Black.
    const q = quad(["A", "B", "C", "D", "E"], {
      "B-E": 1, "D-C": 0, "C-A": 0.5, "E-D": 0.5, "D-B": 0, "A-E": 1, "E-C": 1, "B-A": 0.5, "A-D": 0, "C-B": 0.5,
    });
    const r = rank(q);
    expect(r.scores).toEqual({ A: 2, B: 3, C: 2, D: 1.5, E: 1.5 });
    expect(blackWins(q, q.ids)).toEqual({ A: 0, B: 1, C: 1, D: 1, E: 0 });
    expect(r.order).toEqual(["B", "C", "A", "D", "E"]);
    expect(r.top).toEqual(["B"]);
    expect(r.needPick).toBe(false);
    // When both of those wins come with White, D and E are level on everything and ladder order keeps D above E.
    const level = quad(["A", "B", "C", "D", "E"], {
      "B-E": 1, "D-C": 0, "C-A": 0.5, "E-D": 0.5, "D-B": 1, "A-E": 1, "E-C": 1, "B-A": 0.5, "A-D": 1, "C-B": 0.5,
    });
    expect(rank(level).scores).toMatchObject({ D: 1.5, E: 1.5 });
    expect(rank(level).order.slice(3)).toEqual(["D", "E"]);
    expect(rank(level).needPick).toBe(false);
  });

  it("still asks for an armageddon pick when wins with Black are level too", () => {
    // C and D tie on 2.5 with a drawn head to head and one win with Black each.
    const q = quad(["A", "B", "C", "D"], { "A-D": 0, "B-C": 0, "C-A": 1, "D-B": 1, "A-B": 0.5, "C-D": 0.5 });
    const r = rank(q);
    expect(r.top.sort()).toEqual(["C", "D"]);
    expect(r.needPick).toBe(true);
  });

  it("breaks ties for the lower places by head to head then seating order when nobody won with Black", () => {
    // A wins all. B, C, D each 0.5 from draws among themselves? B-C draw, D-B draw, C-D draw.
    const q = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": 0.5, "C-A": 0, "D-B": 0.5, "A-B": 1, "C-D": 0.5 });
    const r = rank(q);
    expect(r.order).toEqual(["A", "B", "C", "D"]);
    expect(r.needPick).toBe(false);
    // Now D beats B head to head: D climbs above B and C? D 1.5, B 0.5, C 1: D second, C third, B last.
    const q2 = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": 0.5, "C-A": 0, "D-B": 1, "A-B": 1, "C-D": 0.5 });
    expect(rank(q2).order).toEqual(["A", "D", "C", "B"]);
  });

  it("ranks a partly played quad and an empty quad without complaint", () => {
    const q = quad(["A", "B", "C", "D"], { "A-D": 1, "B-C": null, "C-A": null, "D-B": null, "A-B": null, "C-D": null });
    expect(rank(q).order).toEqual(["A", "B", "C", "D"]);
    expect(rank({ ids: [], games: [] })).toEqual({ order: [], scores: {}, top: [], needPick: false });
  });

  it("works for a group of three that plays twice", () => {
    // A-B schedule for 3: B-C, C-A, A-B, then reversed.
    const q = quad(["A", "B", "C"], { "B-C": 1, "C-A": 0, "A-B": 0.5, "C-B": 0, "A-C": 1, "B-A": 0.5 });
    const r = rank(q);
    expect(r.scores).toEqual({ A: 3, B: 3, C: 0 });
    expect(r.top.sort()).toEqual(["A", "B"]);
    expect(r.needPick).toBe(true);
  });
});

describe("done", () => {
  it("is true only when every game has a result", () => {
    expect(done(docNight)).toBe(true);
    expect(done({ games: [{ round: 1, white: "A", black: "B", result: null }] })).toBe(false);
    expect(done({ games: [] })).toBe(true);
  });
});
