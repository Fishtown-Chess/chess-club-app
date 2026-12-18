import { describe, expect, it } from "vitest";
import {
  ACCELERATED_ROUNDS,
  acceleratedUpperHalf,
  isPlayedResult,
  pairLeftovers,
  pairSwissRound,
  SwissPairingError,
  swissPoints,
  type SwissPairingProblem,
  type SwissPairings,
  type SwissPlayer,
  type SwissResult,
  type SwissRound,
} from "./pairing.ts";

/** Players named A, B, C... with A the highest rated. */
function room(n: number, gap = 50): SwissPlayer[] {
  return Array.from({ length: n }, (_, i) => ({ id: String.fromCharCode(65 + i), rating: 2000 - i * gap }));
}

/** "A-D E-B" for a round's boards, White first, in board order. */
function show(pairings: SwissPairings): string {
  return pairings.boards.map((b) => `${b.white}-${b.black}`).join(" ");
}

/** The boards as a set, for comparing with a list written in another order. */
function boardSet(pairings: SwissPairings): Set<string> {
  return new Set(pairings.boards.map((b) => `${b.white}-${b.black}`));
}

/** Plays a round: `decide` gives each board's result. */
function play(pairings: SwissPairings, decide: (white: string, black: string) => SwissResult): SwissRound {
  return {
    games: pairings.boards.map(({ white, black }) => ({ white, black, result: decide(white, black) })),
    byes: pairings.bye === null ? [] : [pairings.bye],
  };
}

/** The player whose name comes first in the alphabet is the higher rated, and wins. */
const higherRatedWins = (white: string, black: string): SwissResult => (white < black ? "1-0" : "0-1");

/** Small seeded generator, so a "random" night is the same on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomResults(seed: number): () => SwissResult {
  const next = mulberry32(seed);
  return () => {
    const x = next();
    return x < 0.45 ? "1-0" : x < 0.85 ? "0-1" : "1/2-1/2";
  };
}

/** Plays a whole night and returns every round's pairings and the history. */
function night(players: SwissPlayer[], rounds: number, decide: (white: string, black: string) => SwissResult) {
  const history: SwissRound[] = [];
  const pairings: SwissPairings[] = [];
  for (let round = 1; round <= rounds; round++) {
    const p = pairSwissRound(players, history, { totalRounds: rounds });
    pairings.push(p);
    history.push(play(p, decide));
  }
  return { history, pairings };
}

function problemOf(run: () => unknown): SwissPairingProblem | "no error" {
  try {
    run();
  } catch (error) {
    if (error instanceof SwissPairingError) return error.problem;
    throw error;
  }
  return "no error";
}

describe("the two cases worked by hand", () => {
  it("pairs six players over three rounds as FIDE's Dutch system does", () => {
    const { pairings } = night(room(6), 3, higherRatedWins);
    // Round 1: top half against bottom half, colours alternating down the top half.
    expect(boardSet(pairings[0]!)).toEqual(new Set(["A-D", "E-B", "C-F"]));
    // Round 2: A, B and C have a point. C floats down to the players on none.
    expect(boardSet(pairings[1]!)).toEqual(new Set(["B-A", "D-C", "F-E"]));
    // Round 3: B and E are level but met in round 1, so they are paired across instead.
    expect(boardSet(pairings[2]!)).toEqual(new Set(["A-C", "F-B", "E-D"]));
    expect(pairings.every((p) => p.bye === null)).toBe(true);
  });

  it("pairs seven players, giving the bye to the lowest player who has not had one", () => {
    const { pairings, history } = night(room(7), 3, higherRatedWins);
    expect(boardSet(pairings[0]!)).toEqual(new Set(["A-D", "E-B", "C-F"]));
    expect(pairings[0]!.bye).toBe("G");
    // The plain pairing would be A-C and B-G, but A and C both want Black after round 1.
    expect(boardSet(pairings[1]!)).toEqual(new Set(["G-A", "B-C", "D-E"]));
    expect(pairings[1]!.bye).toBe("F");
    expect(boardSet(pairings[2]!)).toEqual(new Set(["A-B", "C-G", "F-D"]));
    expect(pairings[2]!.bye).toBe("E");
    // A wins three. B, C and D win two. E, F and G have a bye each and nothing else: 3, 2, 2, 2, 1, 1, 1.
    expect(swissPoints(history)).toEqual({ A: 3, B: 2, C: 2, D: 2, E: 1, F: 1, G: 1 });
  });
});

describe("board numbers", () => {
  it("puts the top seed on board 1 in round 1 and numbers from 1 with no gaps", () => {
    const p = pairSwissRound(room(8), []);
    expect(p.boards.map((b) => b.board)).toEqual([1, 2, 3, 4]);
    expect(show(p)).toBe("A-E F-B C-G H-D");
  });

  it("puts the highest scores on the top boards in later rounds", () => {
    const { pairings, history } = night(room(8), 2, higherRatedWins);
    const points = swissPoints([history[0]!]);
    const tops = pairings[1]!.boards.map((b) => Math.max(points[b.white]!, points[b.black]!));
    expect(tops).toEqual([...tops].sort((a, b) => b - a));
    expect(pairings[1]!.boards[0]).toMatchObject({ board: 1, rematch: false });
    expect([pairings[1]!.boards[0]!.white, pairings[1]!.boards[0]!.black]).toContain("A");
  });
});

describe("a full night of five rounds", () => {
  // FIDE's rules let a player with more than half the points, and whoever is paired against them,
  // break the colour limits in the last round, so the leaders can meet. Anywhere else, nobody has
  // three more of one colour than the other, or the same colour three times running.
  function checkNight(n: number, seed: number) {
    const players = room(n, 30);
    const { pairings, history } = night(players, 5, randomResults(seed));
    const met = new Set<string>();
    const byes: Record<string, number> = {};
    const colours: Record<string, string> = {};
    pairings.forEach((p, index) => {
      const before = swissPoints(history.slice(0, index));
      const seen = new Set<string>();
      expect(p.boards.map((b) => b.board)).toEqual(p.boards.map((_, i) => i + 1));
      for (const b of p.boards) {
        expect(b.rematch).toBe(false);
        expect(b.white).not.toBe(b.black);
        for (const id of [b.white, b.black]) {
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
        const key = [b.white, b.black].sort().join("-");
        expect(met.has(key)).toBe(false);
        met.add(key);
        const leaderOnBoard = index === 4 && Math.max(before[b.white] ?? 0, before[b.black] ?? 0) > 2;
        for (const [id, colour] of [
          [b.white, "w"],
          [b.black, "b"],
        ] as const) {
          colours[id] = (colours[id] ?? "") + colour;
          if (leaderOnBoard) continue;
          const whites = colours[id].split("w").length - 1;
          const blacks = colours[id].length - whites;
          expect(Math.abs(whites - blacks)).toBeLessThanOrEqual(2);
          expect(/www$|bbb$/.test(colours[id])).toBe(false);
        }
      }
      if (n % 2 === 1) {
        expect(p.bye).not.toBeNull();
        expect(seen.has(p.bye!)).toBe(false);
        seen.add(p.bye!);
        byes[p.bye!] = (byes[p.bye!] ?? 0) + 1;
        expect(byes[p.bye!]).toBe(1);
      } else {
        expect(p.bye).toBeNull();
      }
      expect(seen.size).toBe(n);
    });
  }

  it.each([9, 24])("pairs %i players with no repeat, no second bye and fair colours", { timeout: 60_000 }, (n) => {
    for (let seed = 1; seed <= 10; seed++) checkNight(n, seed);
  });

  // 120 rounds of pairing with coverage switched on take a few seconds; one real round takes about
  // 30 milliseconds for 30 players and 200 for 60.
  it("does the same for every room from 7 to 30", { timeout: 60_000 }, () => {
    for (let n = 7; n <= 30; n++) checkNight(n, n * 100 + 1);
  });
});

describe("seeding", () => {
  it("gives the same pairings whatever order the players arrive in", () => {
    const players = room(11);
    const shuffled = [players[5]!, players[10]!, players[0]!, players[7]!, players[2]!, players[9]!, players[1]!, players[4]!, players[8]!, players[3]!, players[6]!];
    const a = night(players, 4, higherRatedWins);
    const b = night(shuffled, 4, higherRatedWins);
    expect(b.pairings).toEqual(a.pairings);
  });

  it("orders players with the same rating by id, so a room of newcomers pairs the same way every time", () => {
    const newcomers: SwissPlayer[] = ["kit", "ann", "moe", "bob", "zed", "cat"].map((id) => ({ id, rating: 400 }));
    const first = pairSwissRound(newcomers, []);
    expect(pairSwissRound([...newcomers].reverse(), [])).toEqual(first);
    // Seeding by id is ann, bob, cat, kit, moe, zed: top half against bottom half.
    expect(show(first)).toBe("ann-kit moe-bob cat-zed");
  });

  it("does not change the list it was given", () => {
    const players = [
      { id: "low", rating: 500 },
      { id: "high", rating: 1500 },
    ];
    pairSwissRound(players, []);
    expect(players.map((p) => p.id)).toEqual(["low", "high"]);
  });
});

describe("players who leave, sit out or arrive late", () => {
  it("leaves out a player marked out, and keeps their earlier games in the history", () => {
    const players = room(6);
    const { history } = night(players, 2, higherRatedWins);
    const left = players.map((p) => (p.id === "A" ? { ...p, out: true } : p));
    const p = pairSwissRound(left, history, { totalRounds: 5 });
    const paired = p.boards.flatMap((b) => [b.white, b.black]);
    expect(paired).not.toContain("A");
    expect(p.bye).not.toBeNull();
    expect(new Set([...paired, p.bye])).toEqual(new Set(["B", "C", "D", "E", "F"]));
  });

  it("pairs a late arrival from the next round, on no points", () => {
    const early = room(6);
    const { history } = night(early, 1, higherRatedWins);
    const late = [...early, { id: "late", rating: 2100 }];
    const p = pairSwissRound(late, history, { totalRounds: 5 });
    const board = p.boards.find((b) => b.white === "late" || b.black === "late");
    const all = new Set([...p.boards.flatMap((b) => [b.white, b.black]), p.bye]);
    expect(all.has("late")).toBe(true);
    // The top-rated player in the room, but on no points: not on board 1.
    if (board) expect(board.board).toBeGreaterThan(1);
    expect(swissPoints(history).late).toBeUndefined();
  });
});

describe("requested byes", () => {
  const seated = (p: SwissPairings) => [...p.boards.flatMap((b) => [b.white, b.black]), ...(p.bye === null ? [] : [p.bye])];

  it("leaves a player who asked to sit the round out off every board, and names them", () => {
    const p = pairSwissRound(room(6), [], { totalRounds: 5, sittingOut: ["C"] });
    expect(p.requestedByes).toEqual(["C"]);
    expect(seated(p)).not.toContain("C");
    expect(new Set(seated(p))).toEqual(new Set(["A", "B", "D", "E", "F"]));
    // Five playing: someone else has the odd-room bye.
    expect(p.bye).not.toBeNull();
    expect(p.bye).not.toBe("C");
  });

  it("counts the room after they are taken out: an odd room with one sitting out has no bye", () => {
    const p = pairSwissRound(room(7), [], { totalRounds: 5, sittingOut: ["D"] });
    expect(p.bye).toBeNull();
    expect(p.boards).toHaveLength(3);
    // Two sitting out of seven: five playing, and a bye for one of them.
    const two = pairSwissRound(room(7), [], { totalRounds: 5, sittingOut: ["D", "E"] });
    expect(two.boards).toHaveLength(2);
    expect(["D", "E"]).not.toContain(two.bye);
    expect(two.requestedByes).toEqual(["D", "E"]);
  });

  it("gives the player who would have had the bye the half point they asked for, and nobody else the bye", () => {
    // Five players: the lowest seed sits out round 1 with the point.
    expect(pairSwissRound(room(5), [], { totalRounds: 5 }).bye).toBe("E");
    const asked = pairSwissRound(room(5), [], { totalRounds: 5, sittingOut: ["E"] });
    expect(asked.bye).toBeNull();
    expect(asked.requestedByes).toEqual(["E"]);
  });

  it("lists them in seeding order, and passes over a name that is not in the room or has left", () => {
    const players = room(6).map((p) => (p.id === "F" ? { ...p, out: true } : p));
    const p = pairSwissRound(players, [], { totalRounds: 5, sittingOut: ["E", "F", "B", "nobody"] });
    expect(p.requestedByes).toEqual(["B", "E"]);
    expect(new Set(seated(p))).toEqual(new Set(["A", "C", "D"]));
    // Nobody named: nobody sits out, as before.
    expect(pairSwissRound(room(4), [], { sittingOut: [] }).requestedByes).toEqual([]);
  });

  it("scores a requested bye nothing when the next round is paired", () => {
    const round1: SwissRound = {
      games: [
        { white: "A", black: "C", result: "1-0" },
        { white: "D", black: "B", result: "0-1" },
      ],
      byes: [],
      requestedByes: ["E"],
    };
    expect(swissPoints([round1])).toEqual({ A: 1, B: 1, C: 0, D: 0, E: 0 });
    // Back for round 2, E is paired between the winners and the losers.
    const p = pairSwissRound(room(5), [round1], { totalRounds: 5 });
    expect(seated(p)).toContain("E");
    expect(p.requestedByes).toEqual([]);
  });

  it("does not count a requested bye as having had the odd-room bye", () => {
    // E sat round 1 out by request and every game was drawn: the other four on a half.
    const round1: SwissRound = {
      games: [
        { white: "A", black: "C", result: "1/2-1/2" },
        { white: "D", black: "B", result: "1/2-1/2" },
      ],
      byes: [],
      requestedByes: ["E"],
    };
    // The requested bye scored nothing, so E alone is lowest, on 0. A requested bye is not the
    // odd-room bye, so nothing stops E having it now, and its point.
    expect(swissPoints([round1]).E).toBe(0);
    const p2 = pairSwissRound(room(5), [round1], { totalRounds: 5 });
    expect(p2.bye).toBe("E");
    // And having had the odd-room bye does not stop a player sitting a later round out by request.
    const hadTheBye: SwissRound = { games: round1.games, byes: ["E"] };
    const later = pairSwissRound(room(5), [hadTheBye], { totalRounds: 5, sittingOut: ["E"] });
    expect(later.requestedByes).toEqual(["E"]);
    expect(later.bye).toBeNull();
  });

  it("does not count a requested bye in the fallback's bye either", () => {
    // B sat round 1 out by request; C had the odd-room bye in round 2. With A, B and C left over,
    // the bye goes to whoever has had the fewest odd-room byes from the bottom up: B.
    const history: SwissRound[] = [
      { games: [{ white: "A", black: "C", result: "1-0" }], byes: [], requestedByes: ["B"] },
      { games: [{ white: "A", black: "B", result: "1-0" }], byes: ["C"] },
    ];
    const seed = new Map([
      ["A", 0],
      ["B", 1],
      ["C", 2],
    ]);
    expect(pairLeftovers(["A", "B", "C"], { seed, points: swissPoints(history), history }).bye).toBe("B");
  });

  it("needs two players who are playing, and says how many sat out", () => {
    expect(problemOf(() => pairSwissRound(room(3), [], { sittingOut: ["A", "B"] }))).toBe("too-few-players");
    try {
      pairSwissRound(room(3), [], { sittingOut: ["A", "B"] });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toBe("A round needs at least two players; 1 are in, and 2 asked to sit this round out.");
    }
    expect(problemOf(() => pairSwissRound(room(3), [], { sittingOut: ["A"] }))).toBe("no error");
  });

  it("refuses a history with a requested bye for someone not in the list, or someone on a board as well", () => {
    expect(problemOf(() => pairSwissRound(room(4), [{ games: [], byes: [], requestedByes: ["X"] }]))).toBe("unknown-player");
    const both: SwissRound = { games: [{ white: "A", black: "B", result: "1-0" }], byes: [], requestedByes: ["B"] };
    expect(problemOf(() => pairSwissRound(room(4), [both]))).toBe("player-twice-in-round");
    const twoByes: SwissRound = { games: [{ white: "A", black: "B", result: "1-0" }], byes: ["C"], requestedByes: ["C"] };
    expect(problemOf(() => pairSwissRound(room(4), [twoByes]))).toBe("player-twice-in-round");
  });
});

describe("results that were not played", () => {
  it("counts only a win, a loss or a draw as a game played over the board", () => {
    for (const result of ["1-0", "0-1", "1/2-1/2"] as const) expect(isPlayedResult(result)).toBe(true);
    for (const result of ["+/-", "-/+", "-/-", null] as const) expect(isPlayedResult(result)).toBe(false);
  });

  it("counts a forfeit win and a bye as a point, and a double forfeit as nothing", () => {
    const history: SwissRound[] = [
      {
        games: [
          { white: "A", black: "B", result: "+/-" },
          { white: "C", black: "D", result: "-/+" },
          { white: "E", black: "F", result: "-/-" },
          { white: "G", black: "H", result: "1/2-1/2" },
        ],
        byes: ["I"],
      },
    ];
    expect(swissPoints(history)).toEqual({ A: 1, B: 0, C: 0, D: 1, E: 0, F: 0, G: 0.5, H: 0.5, I: 1 });
  });

  it("pairs on after forfeits of every kind", () => {
    const history: SwissRound[] = [
      {
        games: [
          { white: "A", black: "E", result: "+/-" },
          { white: "F", black: "B", result: "-/+" },
          { white: "C", black: "G", result: "-/-" },
          { white: "H", black: "D", result: "0-1" },
        ],
        byes: [],
      },
    ];
    const p = pairSwissRound(room(8), history, { totalRounds: 5 });
    expect(p.boards).toHaveLength(4);
    expect(new Set(p.boards.flatMap((b) => [b.white, b.black])).size).toBe(8);
    // A, B and D have a point and lead the room, so board 1 has one of them on it.
    const leaders = ["A", "B", "D"];
    expect(leaders.includes(p.boards[0]!.white) || leaders.includes(p.boards[0]!.black)).toBe(true);
  });

  it("may pair two players again after a forfeit, because they never sat down", () => {
    // Two players: after a forfeit the engine pairs them again and it is not a rematch.
    const history: SwissRound[] = [{ games: [{ white: "A", black: "B", result: "+/-" }], byes: [] }];
    const p = pairSwissRound(room(2), history, { totalRounds: 5 });
    expect(p.boards).toHaveLength(1);
    expect(p.boards[0]!.rematch).toBe(false);
  });
});

describe("a room too small to avoid playing someone twice", () => {
  it("pairs two players again each round, marks it a rematch and swaps colours", () => {
    const { pairings } = night(room(2), 4, () => "1/2-1/2");
    expect(pairings.map(show)).toEqual(["A-B", "B-A", "A-B", "B-A"]);
    expect(pairings.map((p) => p.boards[0]!.rematch)).toEqual([false, true, true, true]);
    expect(pairings.every((p) => p.bye === null && p.boards[0]!.board === 1)).toBe(true);
  });

  it("keeps four players playing for five rounds", () => {
    const { pairings } = night(room(4), 5, higherRatedWins);
    for (const p of pairings) {
      expect(p.boards).toHaveLength(2);
      expect(new Set(p.boards.flatMap((b) => [b.white, b.black]))).toEqual(new Set(["A", "B", "C", "D"]));
    }
    // Three rounds are a full round robin; from round 4 every board is a rematch.
    expect(pairings.slice(0, 3).every((p) => p.boards.every((b) => !b.rematch))).toBe(true);
    expect(pairings.slice(3).every((p) => p.boards.every((b) => b.rematch))).toBe(true);
  });

  it("keeps three players playing: one board and one bye every round", () => {
    const { pairings } = night(room(3), 5, higherRatedWins);
    const byes: Record<string, number> = {};
    for (const p of pairings) {
      expect(p.boards).toHaveLength(1);
      expect(p.bye).not.toBeNull();
      expect(new Set([p.boards[0]!.white, p.boards[0]!.black, p.bye])).toEqual(new Set(["A", "B", "C"]));
      byes[p.bye!] = (byes[p.bye!] ?? 0) + 1;
    }
    // Five byes among three players: everyone has one before anyone has a second.
    expect(new Set(pairings.slice(0, 3).map((p) => p.bye))).toEqual(new Set(["A", "B", "C"]));
    expect(Math.max(...Object.values(byes))).toBe(2);
  });

  // The smallest night a fuzz pass found where the rematch boards handed out a third colour in a
  // row that a swap would have avoided: four players, round 4 of 5.
  it("does not give a third colour running on a rematch board when swapping the two avoids it", () => {
    const history: SwissRound[] = [
      { games: [{ white: "A", black: "C", result: "0-1" }, { white: "D", black: "B", result: "1-0" }], byes: [] },
      { games: [{ white: "C", black: "D", result: "1-0" }, { white: "B", black: "A", result: "1-0" }], byes: [] },
      { games: [{ white: "B", black: "C", result: "0-1" }, { white: "D", black: "A", result: "0-1" }], byes: [] },
    ];
    const round4 = pairSwissRound(room(4), history, { totalRounds: 5 });
    // A has had White, Black, Black and B has had Black, White, White. Each now gets the other colour.
    expect(show(round4)).toBe("A-C D-B");
    expect(round4.boards.every((b) => b.rematch)).toBe(true);
    expect(round4.bye).toBeNull();
  });

  // Five players, Cy away for rounds 3 and 4. Ana played Dee in round 4; pairing them again
  // in round 5 was one rematch, and so was Ana-Eli, last played in round 2.
  it("pairs the rematch played longest ago, not last round's, when the rematches are as few", () => {
    const players: SwissPlayer[] = [
      { id: "ana", rating: 1500 },
      { id: "ben", rating: 1300 },
      { id: "cy", rating: 1100 },
      { id: "dee", rating: 900 },
      { id: "eli", rating: 700 },
    ];
    const history: SwissRound[] = [
      { games: [{ white: "ana", black: "cy", result: "1-0" }, { white: "dee", black: "ben", result: "1-0" }], byes: ["eli"] },
      { games: [{ white: "eli", black: "ana", result: "0-1" }, { white: "ben", black: "cy", result: "1-0" }], byes: ["dee"] },
      { games: [{ white: "ana", black: "ben", result: "1-0" }, { white: "eli", black: "dee", result: "1-0" }], byes: [] },
      { games: [{ white: "dee", black: "ana", result: "1-0" }, { white: "ben", black: "eli", result: "1-0" }], byes: [] },
    ];
    const round5 = pairSwissRound(players, history, { totalRounds: 5 });
    expect(boardSet(round5)).toEqual(new Set(["ana-eli", "cy-dee"]));
    expect(round5.boards.map((b) => b.rematch)).toEqual([true, false]);
    expect(round5.bye).toBe("ben");
  });

  // A second odd-room bye scores nothing, so it goes
  // to someone who has had none even when that costs a rematch.
  it("gives the bye to someone who has had none, at the price of a rematch, rather than a second one", () => {
    const players: SwissPlayer[] = ["A", "B", "C", "X", "Y"].map((id, i) => ({ id, rating: 1500 - 100 * i }));
    // A, B and C have played each other and sat out once each; X and Y arrive for round 4.
    const history: SwissRound[] = [
      { games: [{ white: "A", black: "B", result: "1-0" }], byes: ["C"] },
      { games: [{ white: "C", black: "A", result: "0-1" }], byes: ["B"] },
      { games: [{ white: "B", black: "C", result: "1/2-1/2" }], byes: ["A"] },
    ];
    const round4 = pairSwissRound(players, history, { totalRounds: 5 });
    // Y, the lower of the two newcomers, sits out; X plays one of them and the other two meet again.
    expect(round4.bye).toBe("Y");
    expect(round4.boards.filter((b) => b.rematch)).toHaveLength(1);
    expect(round4.boards.flatMap((b) => [b.white, b.black]).sort()).toEqual(["A", "B", "C", "X"]);
  });

  it.each([5, 6])("leaves nobody without a game or a bye in a room of %i", (n) => {
    for (let seed = 1; seed <= 20; seed++) {
      const { pairings } = night(room(n), 5, randomResults(seed));
      for (const p of pairings) {
        const placed = [...p.boards.flatMap((b) => [b.white, b.black]), ...(p.bye === null ? [] : [p.bye])];
        expect(placed).toHaveLength(n);
        expect(new Set(placed).size).toBe(n);
      }
    }
  });
});

describe("pairLeftovers", () => {
  const seed = new Map([
    ["A", 0],
    ["B", 1],
    ["C", 2],
    ["D", 3],
  ]);

  it("pairs each player with the one they have played least", () => {
    const history: SwissRound[] = [
      { games: [{ white: "A", black: "B", result: "1-0" }, { white: "C", black: "D", result: "1-0" }], byes: [] },
      { games: [{ white: "B", black: "A", result: "1-0" }, { white: "D", black: "C", result: "1-0" }], byes: [] },
      { games: [{ white: "A", black: "C", result: "1/2-1/2" }, { white: "B", black: "D", result: "1/2-1/2" }], byes: [] },
    ];
    const out = pairLeftovers(["A", "B", "C", "D"], { seed, points: swissPoints(history), history });
    // A has played B twice, C once and D never.
    expect(out.games).toEqual([
      { white: "D", black: "A", rematch: false },
      { white: "C", black: "B", rematch: false },
    ]);
    expect(out.bye).toBeNull();
  });

  it("prefers the nearer score, then the higher seed, when nobody has met", () => {
    const points = { A: 2, B: 0, C: 2, D: 0 };
    const out = pairLeftovers(["D", "C", "B", "A"], { seed, points, history: [] });
    expect(out.games).toEqual([
      { white: "A", black: "C", rematch: false },
      { white: "B", black: "D", rematch: false },
    ]);
  });

  it("gives White to whoever has had it less, and otherwise swaps colours from last time", () => {
    const history: SwissRound[] = [
      { games: [{ white: "A", black: "B", result: "1-0" }], byes: [] },
      { games: [{ white: "A", black: "C", result: "1-0" }], byes: [] },
    ];
    // A has had White twice and B never: B gets White.
    expect(pairLeftovers(["A", "B"], { seed, points: {}, history }).games).toEqual([
      { white: "B", black: "A", rematch: true },
    ]);
    // C and B have each had Black once and have not met: the higher seed, B, gets White.
    expect(pairLeftovers(["C", "B"], { seed, points: {}, history }).games).toEqual([
      { white: "B", black: "C", rematch: false },
    ]);
    // Level on colours and they have met, B with White last time: swap.
    const level: SwissRound[] = [
      { games: [{ white: "A", black: "B", result: "1-0" }], byes: [] },
      { games: [{ white: "B", black: "A", result: "1-0" }], byes: [] },
    ];
    expect(pairLeftovers(["A", "B"], { seed, points: {}, history: level }).games).toEqual([
      { white: "A", black: "B", rematch: true },
    ]);
  });

  it("does not count a forfeit as a meeting or as a colour", () => {
    const history: SwissRound[] = [{ games: [{ white: "A", black: "B", result: "+/-" }], byes: [] }];
    expect(pairLeftovers(["A", "B"], { seed, points: {}, history }).games).toEqual([
      { white: "A", black: "B", rematch: false },
    ]);
  });

  /** A history in which each player has had these colours, in order, against people outside the room. */
  const coloursSoFar = (had: Record<string, string>): SwissRound[] => {
    const rounds = Math.max(...Object.values(had).map((colours) => colours.length));
    return Array.from({ length: rounds }, (_, round) => ({
      games: Object.entries(had).flatMap(([id, colours]) => {
        const colour = colours[round];
        if (colour === undefined) return [];
        return [colour === "W" ? { white: id, black: `x-${id}`, result: "1-0" as const } : { white: `x-${id}`, black: id, result: "1-0" as const }];
      }),
      byes: [],
    }));
  };
  const coloursFor = (had: Record<string, string>) => pairLeftovers(["A", "B"], { seed, points: {}, history: coloursSoFar(had) }).games[0]!;

  it("keeps a player off the same colour a third time running, ahead of who has had White less", () => {
    // A has had Black twice running. B has had White less than A, so the count alone gives B White
    // and A a third Black; the other way round nobody gets a third.
    expect(coloursFor({ A: "WWBB", B: "BWB" })).toMatchObject({ white: "A", black: "B" });
    // The same for White, whichever of the two it is: the one with White twice running has had
    // White less than the other, and still takes Black.
    expect(coloursFor({ A: "WBW", B: "BBWW" })).toMatchObject({ white: "A", black: "B" });
    expect(coloursFor({ A: "BBWW", B: "WBW" })).toMatchObject({ white: "B", black: "A" });
  });

  it("reads a player's colours from the games they played: a forfeit in between is not a colour", () => {
    // A: Black, a forfeit (down as White, never played), Black. That is Black twice running, and two
    // more Blacks than Whites. B has two more Blacks as well, so neither way round is clean and A,
    // level with B on the count, has White as the higher seed. Were the forfeit a White, B would.
    const history = coloursSoFar({ A: "BWB", B: "BBWB" });
    history[1] = { games: [{ white: "A", black: "x-A", result: "+/-" }, { white: "x-B", black: "B", result: "1-0" }], byes: [] };
    expect(pairLeftovers(["A", "B"], { seed, points: {}, history }).games[0]).toMatchObject({ white: "A", black: "B" });
  });

  it("goes by who has had White less when a third colour running cannot be avoided, or is not in question", () => {
    // Both have had White twice running: one of them gets a third, and it is the one with fewer Whites.
    expect(coloursFor({ A: "BWW", B: "WW" })).toMatchObject({ white: "A", black: "B" });
    expect(coloursFor({ A: "WW", B: "BWW" })).toMatchObject({ white: "B", black: "A" });
    // A would get a third White running, B a third White more than Blacks: neither way round is
    // clean, so the count decides, as it always did.
    expect(coloursFor({ A: "BBWW", B: "WWBW" })).toMatchObject({ white: "A", black: "B" });
    // Nobody is near either limit: B has had White less.
    expect(coloursFor({ A: "WB", B: "B" })).toMatchObject({ white: "B", black: "A" });
  });

  it("keeps a player from three more of one colour than the other when the swap is clean", () => {
    // A has two more Whites than Blacks, B is level: A takes Black, though A is the higher seed.
    expect(coloursFor({ A: "WWBW", B: "WBWB" })).toMatchObject({ white: "B", black: "A" });
    expect(coloursFor({ A: "BBWB", B: "BWBW" })).toMatchObject({ white: "A", black: "B" });
  });

  it("gives an odd one out the bye: the lowest-placed player with the fewest byes", () => {
    const history: SwissRound[] = [{ games: [{ white: "A", black: "B", result: "1-0" }], byes: ["C"] }];
    const points = swissPoints(history);
    const out = pairLeftovers(["A", "B", "C"], { seed, points, history });
    // C is level with A on a point and has had a bye. B, on nothing, has not.
    expect(out.bye).toBe("B");
    expect(out.games).toHaveLength(1);
    expect(new Set([out.games[0]!.white, out.games[0]!.black])).toEqual(new Set(["A", "C"]));
  });

  it("places a player it has no seeding for after everyone else", () => {
    const out = pairLeftovers(["stray", "B", "A", "C"], { seed, points: {}, history: [] });
    expect(out.games).toEqual([
      { white: "A", black: "B", rematch: false },
      { white: "C", black: "stray", rematch: false },
    ]);
  });
});

describe("input the wrapper refuses", () => {
  const finished: SwissRound = {
    games: [
      { white: "A", black: "C", result: "1-0" },
      { white: "D", black: "B", result: "0-1" },
    ],
    byes: [],
  };

  it("needs two players who are in", () => {
    expect(problemOf(() => pairSwissRound([], []))).toBe("too-few-players");
    expect(problemOf(() => pairSwissRound(room(1), []))).toBe("too-few-players");
    expect(problemOf(() => pairSwissRound([{ id: "A", rating: 900 }, { id: "B", rating: 800, out: true }], []))).toBe(
      "too-few-players",
    );
  });

  it("refuses a player listed twice", () => {
    expect(problemOf(() => pairSwissRound([...room(4), { id: "B", rating: 1 }], []))).toBe("duplicate-player");
  });

  it("refuses a history that names someone who is not in the list", () => {
    const stranger: SwissRound = { games: [{ white: "A", black: "X", result: "1-0" }], byes: [] };
    expect(problemOf(() => pairSwissRound(room(4), [stranger]))).toBe("unknown-player");
    expect(problemOf(() => pairSwissRound(room(4), [{ games: [], byes: ["X"] }]))).toBe("unknown-player");
  });

  it("refuses a round in which a player appears twice", () => {
    const twice: SwissRound = {
      games: [
        { white: "A", black: "B", result: "1-0" },
        { white: "C", black: "A", result: "1-0" },
      ],
      byes: [],
    };
    expect(problemOf(() => pairSwissRound(room(4), [twice]))).toBe("player-twice-in-round");
    const againstSelf: SwissRound = { games: [{ white: "A", black: "A", result: "1-0" }], byes: [] };
    expect(problemOf(() => pairSwissRound(room(4), [againstSelf]))).toBe("player-twice-in-round");
    const gameAndBye: SwissRound = { games: [{ white: "A", black: "B", result: "1-0" }], byes: ["B"] };
    expect(problemOf(() => pairSwissRound(room(4), [gameAndBye]))).toBe("player-twice-in-round");
  });

  it("refuses to pair while a game of an earlier round has no result", () => {
    const waiting: SwissRound = {
      games: [
        { white: "A", black: "C", result: "1-0" },
        { white: "D", black: "B", result: null },
      ],
      byes: [],
    };
    expect(problemOf(() => pairSwissRound(room(4), [waiting]))).toBe("round-unfinished");
    expect(problemOf(() => pairSwissRound(room(4), [finished]))).toBe("no error");
  });

  it("says what went wrong in words, for the log", () => {
    try {
      pairSwissRound(room(1), []);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SwissPairingError);
      expect((error as SwissPairingError).name).toBe("SwissPairingError");
      expect((error as Error).message).toBe("A round needs at least two players; 1 are in.");
    }
  });
});

describe("the last round", () => {
  it("treats every round as the last when the number of rounds is not given", () => {
    const players = room(8);
    const { history } = night(players, 2, higherRatedWins);
    expect(pairSwissRound(players, history)).toEqual(pairSwissRound(players, history, { totalRounds: 3 }));
  });
});

describe("accelerated pairings (US Chess rule 28R1)", () => {
  /** A night paired and played with the same options every round. */
  function nightWith(players: SwissPlayer[], rounds: number, decide: (white: string, black: string) => SwissResult, accelerated: boolean) {
    const history: SwissRound[] = [];
    const pairings: SwissPairings[] = [];
    for (let round = 1; round <= rounds; round++) {
      const p = pairSwissRound(players, history, { totalRounds: rounds, accelerated });
      pairings.push(p);
      history.push(play(p, decide));
    }
    return { history, pairings };
  }

  it("adds its point in rounds 1 and 2 only", () => {
    expect(ACCELERATED_ROUNDS).toBe(2);
  });

  it("changes nothing when it is off, on any night", () => {
    for (const n of [2, 5, 8, 13, 20]) {
      for (const seed of [1, 2, 3]) {
        const plain = night(room(n), 5, randomResults(seed * 100 + n));
        // The same rounds again, one at a time, with the setting given as off.
        const history: SwissRound[] = [];
        for (const [index, round] of plain.history.entries()) {
          expect(pairSwissRound(room(n), history, { totalRounds: 5, accelerated: false })).toEqual(plain.pairings[index]);
          history.push(round);
        }
      }
    }
  });

  describe("round 1", () => {
    it("pairs the top quarter against the second, and the third against the fourth, in an even room", () => {
      const p = pairSwissRound(room(8), [], { totalRounds: 4, accelerated: true });
      // Without it, the top half meets the bottom half: A-E F-B C-G H-D.
      expect(show(p)).toBe("A-C D-B E-G H-F");
      expect(p.bye).toBeNull();
      const sixteen = pairSwissRound(room(16), [], { totalRounds: 4, accelerated: true });
      expect(show(sixteen)).toBe("A-E F-B C-G H-D I-M N-J K-O P-L");
    });

    it("gives the bye to the bottom seed first and halves the rest, in an odd room", () => {
      const p = pairSwissRound(room(7), [], { totalRounds: 4, accelerated: true });
      expect(p.bye).toBe("G");
      // A, B and C are the top half of the six left: C floats down to the top of the bottom half.
      expect(show(p)).toBe("A-B C-D E-F");
      expect(acceleratedUpperHalf(room(7), [], room(7))).toEqual(new Set(["A", "B", "C"]));
      const nine = pairSwissRound(room(9), [], { totalRounds: 4, accelerated: true });
      expect(nine.bye).toBe("I");
      expect(show(nine)).toBe("A-C D-B E-G H-F");
    });

    it("leaves the players who asked to sit round 1 out out of the halves", () => {
      // H sits out: seven left, so G has the bye and A, B and C are the top half.
      const p = pairSwissRound(room(8), [], { totalRounds: 4, accelerated: true, sittingOut: ["H"] });
      expect(p.requestedByes).toEqual(["H"]);
      expect(p.bye).toBe("G");
      expect(show(p)).toBe("A-B C-D E-F");
      // A sits out: B to H, seven left, H has the bye, and B, C and D are the top half.
      const top = pairSwissRound(room(8), [], { totalRounds: 4, accelerated: true, sittingOut: ["A"] });
      expect(top.bye).toBe("H");
      expect(show(top)).toBe("B-C D-E F-G");
    });

    it("pairs a room of two or three as it would without it", () => {
      for (const n of [2, 3]) {
        expect(pairSwissRound(room(n), [], { totalRounds: 4, accelerated: true })).toEqual(pairSwissRound(room(n), [], { totalRounds: 4 }));
      }
    });
  });

  describe("round 2", () => {
    it("pairs as if the top half had a point more: winners on top, the top half's losers with the bottom half's winners", () => {
      const { pairings, history } = nightWith(room(8), 2, higherRatedWins, true);
      // After A-C D-B E-G H-F: A and B on 1 and a point ahead; C and D on 0 and a point ahead, with E
      // and F on 1; G and H on 0. That is the top eighth against the second, the second quarter
      // against the third, and the seventh eighth against the last, as 28R1 describes.
      expect(boardSet(pairings[1]!)).toEqual(new Set(["B-A", "C-E", "F-D", "G-H"]));
      // The table is the real one: the point was for pairing only.
      expect(swissPoints([history[0]!])).toEqual({ A: 1, B: 1, C: 0, D: 0, E: 1, F: 1, G: 0, H: 0 });
    });

    it("numbers the boards by the real points, not the added one", () => {
      const { pairings, history } = nightWith(room(16), 2, higherRatedWins, true);
      const points = swissPoints([history[0]!]);
      const tops = pairings[1]!.boards.map((b) => Math.max(points[b.white]!, points[b.black]!));
      expect(tops).toEqual([...tops].sort((a, b) => b - a));
      expect(pairings[1]!.boards.map((b) => b.board)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("gives the bye to the bottom half, where the lowest pairing score is", () => {
      const { pairings } = nightWith(room(9), 2, higherRatedWins, true);
      expect(pairings[0]!.bye).toBe("I");
      // A, B, C and D are the top half. Whoever sits out round 2 is not one of them, and not I again.
      expect(["E", "F", "G", "H"]).toContain(pairings[1]!.bye);
    });

    it("reads the halves back from round 1's boards: a late arrival and a player who sat round 1 out are in neither", () => {
      const players = room(8);
      const round1 = pairSwissRound(players, [], { totalRounds: 4, accelerated: true, sittingOut: ["A"] });
      const history = [{ ...play(round1, higherRatedWins), requestedByes: ["A"] }];
      const late = [...players, { id: "Z", rating: 2400 }];
      expect(acceleratedUpperHalf(late, history, late)).toEqual(new Set(["B", "C", "D"]));
      const p = pairSwissRound(late, history, { totalRounds: 4, accelerated: true });
      const seated = new Set([...p.boards.flatMap((b) => [b.white, b.black]), p.bye]);
      expect(seated.has("A") && seated.has("Z")).toBe(true);
      // B won and is a point ahead: on board 1.
      expect([p.boards[0]!.white, p.boards[0]!.black]).toContain("B");
    });

    it("leaves out a player who has left, and keeps the halves as round 1 had them", () => {
      const { history } = nightWith(room(8), 1, higherRatedWins, true);
      const left = room(8).map((player) => (player.id === "B" ? { ...player, out: true } : player));
      expect(acceleratedUpperHalf(left, history, left.filter((player) => !player.out))).toEqual(new Set(["A", "B", "C", "D"]));
      const p = pairSwissRound(left, history, { totalRounds: 4, accelerated: true });
      expect(p.boards.flatMap((b) => [b.white, b.black])).not.toContain("B");
      expect(p.bye).not.toBeNull();
    });

    it("honours a requested bye in round 2 without changing the halves", () => {
      const { history } = nightWith(room(8), 1, higherRatedWins, true);
      const p = pairSwissRound(room(8), history, { totalRounds: 4, accelerated: true, sittingOut: ["A"] });
      expect(p.requestedByes).toEqual(["A"]);
      expect(p.boards.flatMap((b) => [b.white, b.black])).not.toContain("A");
      expect(p.bye).not.toBeNull();
      expect(acceleratedUpperHalf(room(8), history, room(8))).toEqual(new Set(["A", "B", "C", "D"]));
    });
  });

  describe("round 3 and after", () => {
    it("pairs from the real points, exactly as a night without it would from the same rounds", () => {
      for (const n of [8, 9, 16, 21]) {
        const { history } = nightWith(room(n), 5, randomResults(n), true);
        for (let played = ACCELERATED_ROUNDS; played < 5; played++) {
          const sofar = history.slice(0, played);
          expect(acceleratedUpperHalf(room(n), sofar, room(n)).size).toBe(0);
          expect(pairSwissRound(room(n), sofar, { totalRounds: 5, accelerated: true })).toEqual(pairSwissRound(room(n), sofar, { totalRounds: 5 }));
        }
      }
    });

    it("leaves fewer perfect scores after round 2 in a big room where the higher rated wins", () => {
      const perfect = (accelerated: boolean) => {
        const { history } = nightWith(room(32), 2, higherRatedWins, accelerated);
        return Object.values(swissPoints(history)).filter((points) => points === 2).length;
      };
      // Without it every top-half player beats a bottom-half one twice; with it, the top quarter meet.
      expect(perfect(false)).toBe(8);
      expect(perfect(true)).toBe(4);
    });
  });

  it("plays whole nights in rooms big enough with nobody meeting twice and nobody left off", () => {
    for (const n of [10, 15, 24, 31]) {
      for (const seed of [7, 8]) {
        const { pairings, history } = nightWith(room(n), 5, randomResults(seed * n), true);
        const met = new Set<string>();
        for (const p of pairings) {
          for (const b of p.boards) {
            const key = [b.white, b.black].sort().join("-");
            expect(met.has(key)).toBe(false);
            met.add(key);
          }
          expect(p.boards.length * 2 + (p.bye === null ? 0 : 1)).toBe(n);
        }
        // A point a game and a point a first bye: nothing added.
        const total = Object.values(swissPoints(history)).reduce((a, b) => a + b, 0);
        expect(total).toBe(pairings.reduce((sum, p) => sum + p.boards.length + (p.bye === null ? 0 : 1), 0));
      }
    }
  });

  it("pairs a room too small for new opponents with rematches, the fallback reading the pairing points", () => {
    const { pairings } = nightWith(room(4), 4, higherRatedWins, true);
    expect(pairings.map(show)).toEqual(["A-B C-D", "C-A B-D", "D-A B-C", "A-B D-C"]);
    expect(pairings[3]!.boards.every((b) => b.rematch)).toBe(true);
  });
});
