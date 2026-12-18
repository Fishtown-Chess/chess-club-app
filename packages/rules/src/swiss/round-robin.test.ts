import { describe, expect, it } from "vitest";
import { pairSwissRound, SwissPairingError, type SwissPairingProblem, type SwissPairings, type SwissPlayer, type SwissResult, type SwissRound } from "./pairing.ts";
import {
  pairNightRound,
  ROUND_ROBIN_MIN_PLAYERS,
  roundRobinFits,
  roundRobinRound,
  roundRobinRounds,
  roundRobinSeats,
  roundRobinSeatsFrom,
  roundRobinStatus,
  type NightPairings,
  type RoundPairing,
} from "./round-robin.ts";
import { swissStandings } from "./standings.ts";

/** Players named A, B, C... with A the highest rated, as in pairing.test.ts. */
function room(n: number, gap = 50): SwissPlayer[] {
  return Array.from({ length: n }, (_, i) => ({ id: String.fromCharCode(65 + i), rating: 2000 - i * gap }));
}

const ids = (n: number) => room(n).map((player) => player.id);

/** "A-F B-E D-C" for a round's boards, White first, in board order, with "bye A" when someone sits out. */
function show(pairings: SwissPairings): string {
  const boards = pairings.boards.map((b) => `${b.white}-${b.black}`).join(" ");
  return pairings.bye === null ? boards : `${boards} bye ${pairings.bye}`;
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

/** Every round of the schedule for a room of `n`, in order. */
const schedule = (n: number) => Array.from({ length: roundRobinRounds(n) }, (_, i) => roundRobinRound(ids(n), i + 1));

/** The two players of a board, in the alphabet's order, so "A-B" and "B-A" are the same meeting. */
const meeting = (board: { white: string; black: string }) => [board.white, board.black].sort().join("-");

/** A player's colours over rounds, in order: "W", "B", or "-" for a round sat out. */
function coloursOf(id: string, rounds: readonly SwissPairings[]): string {
  return rounds.map((round) => (round.boards.some((b) => b.white === id) ? "W" : round.boards.some((b) => b.black === id) ? "B" : "-")).join("");
}

/**
 * The first `rounds` rounds of a night of `totalRounds`, played round by round the way pair-round
 * drives the rules: each round is paired from the night so far, and how it was paired is kept for
 * the next. The organizer asks for a round robin at round 1. `players` says who is checked in for
 * each round, by number.
 */
function night(
  players: (round: number) => SwissPlayer[],
  rounds: number,
  decide: (white: string, black: string) => SwissResult,
  totalRounds = rounds,
): { history: SwissRound[]; pairings: RoundPairing[]; paired: NightPairings[] } {
  const history: SwissRound[] = [];
  const pairings: RoundPairing[] = [];
  const paired: NightPairings[] = [];
  for (let number = 1; number <= rounds; number++) {
    const p = pairNightRound(players(number), history, { totalRounds, pairings, ...(number === 1 ? { roundRobin: true } : {}) });
    paired.push(p);
    pairings.push(p.pairing);
    history.push(play(p, decide));
  }
  return { history, pairings, paired };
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

describe("roundRobinRounds", () => {
  it("is one round fewer than the players in an even room, and as many rounds as players in an odd one", () => {
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10].map(roundRobinRounds)).toEqual([1, 3, 3, 5, 5, 7, 7, 9, 9]);
  });
});

describe("roundRobinFits", () => {
  const fitting = (rounds: number) => Array.from({ length: 13 }, (_, n) => n).filter((n) => roundRobinFits(n, rounds));

  it("fits three to six players on a five-round night", () => {
    expect(fitting(5)).toEqual([3, 4, 5, 6]);
  });

  it("follows the night's rounds: everyone has to be able to play everyone within them", () => {
    expect(fitting(1)).toEqual([]);
    expect(fitting(2)).toEqual([]);
    expect(fitting(3)).toEqual([3, 4]);
    expect(fitting(4)).toEqual([3, 4]);
    expect(fitting(6)).toEqual([3, 4, 5, 6]);
    expect(fitting(7)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(fitting(9)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("is never for two players, who swap colours every round under Swiss pairing already", () => {
    expect(ROUND_ROBIN_MIN_PLAYERS).toBe(3);
    expect(roundRobinFits(2, 9)).toBe(false);
  });
});

describe("roundRobinSeats", () => {
  it("seats the room in the Swiss seeding: rating, highest first, then id", () => {
    const players: SwissPlayer[] = [
      { id: "new-b", rating: 400 },
      { id: "strong", rating: 1800 },
      { id: "new-a", rating: 400 },
      { id: "middle", rating: 1200 },
    ];
    expect(roundRobinSeats(players)).toEqual(["strong", "middle", "new-a", "new-b"]);
    expect(roundRobinSeats([...players].reverse())).toEqual(["strong", "middle", "new-a", "new-b"]);
  });

  it("leaves out whoever is not in the room", () => {
    expect(roundRobinSeats([{ id: "a", rating: 900 }, { id: "b", rating: 800, out: true }, { id: "c", rating: 700 }])).toEqual(["a", "c"]);
  });
});

describe("roundRobinRound", () => {
  it("has everyone meet everyone exactly once, in rooms of 3 to 10", () => {
    for (let n = 3; n <= 10; n++) {
      const rounds = schedule(n);
      const meetings = rounds.flatMap((round) => round.boards.map(meeting));
      expect(meetings, `${n} players`).toHaveLength((n * (n - 1)) / 2);
      expect(new Set(meetings).size, `${n} players`).toBe(meetings.length);
      for (const round of rounds) {
        const seated = [...round.boards.flatMap((b) => [b.white, b.black]), ...(round.bye === null ? [] : [round.bye])];
        expect([...seated].sort(), `${n} players`).toEqual(ids(n));
        expect(round.boards.map((b) => b.board)).toEqual(round.boards.map((_, i) => i + 1));
        expect(round.boards.every((b) => !b.rematch)).toBe(true);
      }
    }
  });

  it("has nobody sit out in an even room", () => {
    for (const n of [4, 6, 8, 10]) expect(schedule(n).map((round) => round.bye)).toEqual(Array(n - 1).fill(null));
  });

  it("shares the byes evenly in an odd room: one each, the top seed first and then down the seeding", () => {
    for (const n of [3, 5, 7, 9]) expect(schedule(n).map((round) => round.bye)).toEqual(ids(n));
  });

  it("balances colours in an odd room: the same number of Whites and Blacks, never the same colour twice running", () => {
    for (const n of [3, 5, 7, 9]) {
      for (const id of ids(n)) {
        const had = coloursOf(id, schedule(n)).replace("-", "");
        expect(had.split("W").length - 1, `${id} of ${n}`).toBe((n - 1) / 2);
        expect(had, `${id} of ${n}`).not.toMatch(/WW|BB/);
      }
    }
  });

  it("balances colours in an even room: half the games with White or one fewer, never the same colour three times running", () => {
    for (const n of [4, 6, 8, 10]) {
      for (const id of ids(n)) {
        const had = coloursOf(id, schedule(n));
        expect([n / 2, n / 2 - 1], `${id} of ${n}`).toContain(had.split("W").length - 1);
        expect(had, `${id} of ${n}`).not.toMatch(/WWW|BBB/);
      }
    }
  });

  it("has the top two seeds meet in the last round of an even room", () => {
    for (const n of [4, 6, 8, 10]) expect(schedule(n).at(-1)!.boards.map(meeting)).toContain("A-B");
  });

  it("is the Ladder's schedule: five players, a bye each, written out", () => {
    expect(schedule(5).map(show)).toEqual(["B-E D-C bye A", "C-A E-D bye B", "D-B A-E bye C", "E-C B-A bye D", "A-D C-B bye E"]);
  });

  it("is the Ladder's schedule: six players fill five rounds exactly", () => {
    expect(schedule(6).map(show)).toEqual(["A-F B-E D-C", "E-A F-D C-B", "A-D E-C B-F", "C-A D-B F-E", "A-B C-F E-D"]);
  });

  it("plays three and four over three rounds", () => {
    expect(schedule(3).map(show)).toEqual(["B-C bye A", "C-A bye B", "A-B bye C"]);
    expect(schedule(4).map(show)).toEqual(["A-D B-C", "C-A D-B", "A-B C-D"]);
  });

  it("has one round for two players", () => {
    expect(show(roundRobinRound(["A", "B"], 1))).toBe("A-B");
  });

  it("refuses a round the schedule does not have, and a room of fewer than two", () => {
    expect(() => roundRobinRound(ids(6), 6)).toThrow(RangeError);
    expect(() => roundRobinRound(ids(6), 6)).toThrow("A round robin of 6 has rounds 1 to 5, not round 6.");
    expect(() => roundRobinRound(ids(6), 0)).toThrow(RangeError);
    expect(() => roundRobinRound(ids(6), 1.5)).toThrow(RangeError);
    expect(() => roundRobinRound(ids(3), 4)).toThrow(RangeError);
    expect(() => roundRobinRound(["A", "B"], 2)).toThrow(RangeError);
    expect(() => roundRobinRound(["A"], 1)).toThrow("A round robin needs at least two players.");
    expect(() => roundRobinRound([], 1)).toThrow(RangeError);
  });
});

describe("roundRobinSeatsFrom", () => {
  it("reads the seats back from round 1, for any room and any seating", () => {
    const next = mulberry32(160);
    for (let n = 2; n <= 10; n++) {
      for (let again = 0; again < 5; again++) {
        const seats = ids(n)
          .map((id) => ({ id, at: next() }))
          .sort((a, b) => a.at - b.at)
          .map(({ id }) => id);
        const first = play(roundRobinRound(seats, 1), higherRatedWins);
        expect(roundRobinSeatsFrom(first), `${n} players`).toEqual(seats);
      }
    }
  });

  it("gives the same schedule for the rounds after it", () => {
    for (let n = 3; n <= 10; n++) {
      const seats = roundRobinSeatsFrom(play(roundRobinRound(ids(n), 1), higherRatedWins))!;
      for (let number = 2; number <= roundRobinRounds(n); number++) {
        expect(roundRobinRound(seats, number)).toEqual(roundRobinRound(ids(n), number));
      }
    }
  });

  it("has no seats for a round the schedule could not have made: no game, or two sitting out", () => {
    expect(roundRobinSeatsFrom({ games: [], byes: ["A"] })).toBeNull();
    expect(roundRobinSeatsFrom({ games: [], byes: [] })).toBeNull();
    expect(roundRobinSeatsFrom({ games: [{ white: "A", black: "B", result: "1-0" }], byes: ["C", "D"] })).toBeNull();
  });
});

describe("roundRobinStatus", () => {
  /** Round 1 of a round robin for `n`, played, with the higher rated winning. */
  const first = (n: number) => play(roundRobinRound(ids(n), 1), higherRatedWins);
  /** The first `count` rounds of the schedule for `n`, played. */
  const played = (n: number, count: number) => schedule(n).slice(0, count).map((round) => play(round, higherRatedWins));
  const robin = (count: number): RoundPairing[] => Array<RoundPairing>(count).fill("round_robin");

  it("offers a round robin before round 1 when it fits, and says what it would be", () => {
    expect(roundRobinStatus(room(6), [], [], 5)).toEqual({ state: "offered", players: 6, rounds: 5, bye: null });
    expect(roundRobinStatus(room(5), [], [], 5)).toEqual({ state: "offered", players: 5, rounds: 5, bye: "A" });
    expect(roundRobinStatus(room(4), [], [], 5)).toEqual({ state: "offered", players: 4, rounds: 3, bye: null });
    expect(roundRobinStatus(room(3), [], [], 5)).toEqual({ state: "offered", players: 3, rounds: 3, bye: "A" });
  });

  it("has nothing to say before round 1 when it does not fit", () => {
    expect(roundRobinStatus(room(7), [], [], 5)).toBeNull();
    expect(roundRobinStatus(room(2), [], [], 5)).toBeNull();
    expect(roundRobinStatus(room(4), [], [], 2)).toBeNull();
    expect(roundRobinStatus([], [], [], 5)).toBeNull();
  });

  it("counts who is in the room, not who has been part of the night", () => {
    const players = room(7).map((player) => (player.id === "G" ? { ...player, out: true } : player));
    expect(roundRobinStatus(players, [], [], 5)).toEqual({ state: "offered", players: 6, rounds: 5, bye: null });
  });

  it("has nothing to say about a night whose round 1 was paired as a Swiss", () => {
    const swiss = play(pairSwissRound(room(6), []), higherRatedWins);
    expect(roundRobinStatus(room(6), [swiss], ["swiss"], 5)).toBeNull();
    expect(roundRobinStatus(room(6), [swiss], [], 5)).toBeNull();
  });

  it("says the next round comes from the schedule while the room is the one round 1 was paired for", () => {
    expect(roundRobinStatus(room(6), played(6, 1), robin(1), 5)).toEqual({ state: "scheduled", players: 6, round: 2, rounds: 5 });
    expect(roundRobinStatus(room(5), played(5, 4), robin(4), 5)).toEqual({ state: "scheduled", players: 5, round: 5, rounds: 5 });
  });

  it("ends the schedule when someone arrives, and names them", () => {
    expect(roundRobinStatus([...room(6), { id: "late", rating: 400 }], played(6, 2), robin(2), 5)).toEqual({
      state: "ended",
      reason: "room-changed",
      arrived: ["late"],
      left: [],
    });
  });

  it("ends the schedule when someone leaves, and names them", () => {
    const players = room(5).map((player) => (player.id === "C" ? { ...player, out: true } : player));
    expect(roundRobinStatus(players, played(5, 1), robin(1), 5)).toEqual({ state: "ended", reason: "room-changed", arrived: [], left: ["C"] });
  });

  it("names both when one arrives as another leaves", () => {
    const players = [...room(6).map((player) => (player.id === "B" || player.id === "E" ? { ...player, out: true } : player)), { id: "late", rating: 2100 }];
    expect(roundRobinStatus(players, played(6, 1), robin(1), 5)).toEqual({
      state: "ended",
      reason: "room-changed",
      arrived: ["late"],
      left: ["B", "E"],
    });
  });

  it("carries on when someone who left is back before the next round is paired", () => {
    const gone = room(6).map((player) => (player.id === "D" ? { ...player, out: true } : player));
    expect(roundRobinStatus(gone, played(6, 2), robin(2), 5)?.state).toBe("ended");
    expect(roundRobinStatus(room(6), played(6, 2), robin(2), 5)).toEqual({ state: "scheduled", players: 6, round: 3, rounds: 5 });
  });

  it("does not go back to the schedule once a round has been paired as a Swiss, whoever is in the room", () => {
    const history = played(6, 2);
    const without = room(6).map((player) => (player.id === "F" ? { ...player, out: true } : player));
    history.push(play(pairSwissRound(without, history, { totalRounds: 5 }), higherRatedWins));
    expect(roundRobinStatus(room(6), history, [...robin(2), "swiss"], 5)).toEqual({ state: "ended", reason: "paired-as-swiss", since: 3 });
  });

  it("does not trust a round marked as the schedule's that is not: the night is paired as a Swiss from there", () => {
    // Round 2 as someone might write it by hand: the right players, the wrong boards.
    const history = [first(6), { games: [...played(6, 2)[1]!.games].reverse(), byes: [] }];
    expect(roundRobinStatus(room(6), history, robin(2), 5)).toEqual({ state: "ended", reason: "paired-as-swiss", since: 2 });
    // The bye in the wrong hands.
    const [one, two] = played(5, 2) as [SwissRound, SwissRound];
    expect(roundRobinStatus(room(5), [one, { ...two, byes: ["E"] }], robin(2), 5)).toEqual({ state: "ended", reason: "paired-as-swiss", since: 2 });
    expect(roundRobinStatus(room(5), [one, { ...two, byes: [] }], robin(2), 5)).toEqual({ state: "ended", reason: "paired-as-swiss", since: 2 });
    // A board missing, and colours the other way round.
    expect(roundRobinStatus(room(6), [first(6), { games: played(6, 2)[1]!.games.slice(1), byes: [] }], robin(2), 5)?.state).toBe("ended");
    const swapped = played(6, 2)[1]!.games.map((game) => ({ ...game, white: game.black, black: game.white }));
    expect(roundRobinStatus(room(6), [first(6), { games: swapped, byes: [] }], robin(2), 5)).toEqual({ state: "ended", reason: "paired-as-swiss", since: 2 });
  });

  it("says so when round 1 is marked a round robin and could not have been one", () => {
    expect(roundRobinStatus(room(3), [{ games: [], byes: ["A"] }], robin(1), 5)).toEqual({ state: "ended", reason: "paired-as-swiss", since: 1 });
  });

  it("says when everyone has played everyone, and keeps saying it for the rounds after", () => {
    expect(roundRobinStatus(room(4), played(4, 3), robin(3), 5)).toEqual({ state: "ended", reason: "complete", rounds: 3 });
    const history = played(4, 3);
    history.push(play(pairSwissRound(room(4), history, { totalRounds: 5 }), higherRatedWins));
    expect(roundRobinStatus(room(4), history, [...robin(3), "swiss"], 5)).toEqual({ state: "ended", reason: "complete", rounds: 3 });
    // Whoever is in the room by then.
    expect(roundRobinStatus([...room(4), { id: "late", rating: 400 }], played(4, 3), robin(3), 5)).toEqual({ state: "ended", reason: "complete", rounds: 3 });
  });
});

describe("pairNightRound", () => {
  it("pairs a Swiss round exactly as pairSwissRound() does unless a round robin is asked for", () => {
    for (const n of [2, 5, 6, 9, 14]) {
      const history: SwissRound[] = [];
      const pairings: RoundPairing[] = [];
      for (let number = 1; number <= 5; number++) {
        const swiss = pairSwissRound(room(n), history, { totalRounds: 5 });
        expect(pairNightRound(room(n), history, { totalRounds: 5, pairings })).toEqual({ pairing: "swiss", ...swiss });
        history.push(play(swiss, higherRatedWins));
        pairings.push("swiss");
      }
    }
  });

  it("pairs a Swiss round with no options at all, as pairSwissRound() does", () => {
    expect(pairNightRound(room(6), [])).toEqual({ pairing: "swiss", ...pairSwissRound(room(6), []) });
  });

  it("passes accelerated pairings on to pairSwissRound() on a Swiss night", () => {
    const round1 = pairNightRound(room(8), [], { totalRounds: 5, accelerated: true });
    expect(round1).toEqual({ pairing: "swiss", ...pairSwissRound(room(8), [], { totalRounds: 5, accelerated: true }) });
    expect(show(round1)).toBe("A-C D-B E-G H-F");
    const history = [play(round1, higherRatedWins)];
    expect(pairNightRound(room(8), history, { totalRounds: 5, pairings: ["swiss"], accelerated: true })).toEqual({
      pairing: "swiss",
      ...pairSwissRound(room(8), history, { totalRounds: 5, accelerated: true }),
    });
  });

  it("pairs without acceleration once a round has come from a round robin's schedule", () => {
    // Six players on a five-round night, round 1 a round robin; a seventh arrives and round 2 is a Swiss.
    const first = pairNightRound(room(6), [], { totalRounds: 5, roundRobin: true, accelerated: true });
    expect(first.pairing).toBe("round_robin");
    const history = [play(first, higherRatedWins)];
    const seven = [...room(6), { id: "G", rating: 1500 }];
    const second = pairNightRound(seven, history, { totalRounds: 5, pairings: ["round_robin"], accelerated: true });
    expect(second).toEqual({ pairing: "swiss", ...pairSwissRound(seven, history, { totalRounds: 5 }) });
  });

  it("pairs round 1 from the schedule when the organizer asks and it fits", () => {
    const p = pairNightRound(room(6), [], { totalRounds: 5, roundRobin: true });
    expect(p.pairing).toBe("round_robin");
    expect(show(p)).toBe("A-F B-E D-C");
    expect(show(pairNightRound(room(5), [], { totalRounds: 5, roundRobin: true }))).toBe("B-E D-C bye A");
  });

  it("then pairs every later round from the schedule with no asking, whatever the results", () => {
    for (const decide of [higherRatedWins, randomResults(7), (): SwissResult => "1/2-1/2", (): SwissResult => "+/-"]) {
      const { paired, pairings } = night(() => room(6), 5, decide);
      expect(pairings).toEqual(["round_robin", "round_robin", "round_robin", "round_robin", "round_robin"]);
      expect(paired.map(show)).toEqual(["A-F B-E D-C", "E-A F-D C-B", "A-D E-C B-F", "C-A D-B F-E", "A-B C-F E-D"]);
    }
  });

  it("gives rooms of 3 to 10 a night with no rematch and no second bye when nobody comes or goes", () => {
    for (let n = 3; n <= 10; n++) {
      const rounds = roundRobinRounds(n);
      const { paired } = night(() => room(n), rounds, randomResults(n));
      expect(paired.every((p) => p.pairing === "round_robin"), `${n} players`).toBe(true);
      const meetings = paired.flatMap((p) => p.boards.map(meeting));
      expect(new Set(meetings).size, `${n} players`).toBe((n * (n - 1)) / 2);
      const byes = paired.flatMap((p) => (p.bye === null ? [] : [p.bye]));
      expect(new Set(byes).size, `${n} players`).toBe(byes.length);
      expect(byes, `${n} players`).toHaveLength(n % 2 === 0 ? 0 : n);
    }
  });

  it("is the same whatever order the night is read in", () => {
    const { history, pairings } = night(() => room(5), 2, higherRatedWins, 5);
    const p = pairNightRound(room(5), history, { totalRounds: 5, pairings });
    expect(pairNightRound([...room(5)].reverse(), history, { totalRounds: 5, pairings })).toEqual(p);
    expect(pairNightRound([...room(6)].reverse(), [], { totalRounds: 5, roundRobin: true })).toEqual(pairNightRound(room(6), [], { totalRounds: 5, roundRobin: true }));
  });

  it("pairs the rounds after the schedule as a Swiss: four players get rematches from round 4", () => {
    const { paired, pairings, history } = night(() => room(4), 5, higherRatedWins);
    expect(pairings).toEqual(["round_robin", "round_robin", "round_robin", "swiss", "swiss"]);
    expect(paired[3]!.boards.every((b) => b.rematch)).toBe(true);
    // Exactly what pairSwissRound() makes of the same night.
    expect(paired[4]).toEqual({ pairing: "swiss", ...pairSwissRound(room(4), history.slice(0, 4), { totalRounds: 5 }) });
  });

  it("lets four players go round twice on a six-round night: rounds 4 to 6 pair everyone once more", () => {
    for (const decide of [higherRatedWins, randomResults(4), randomResults(44)]) {
      const { paired } = night(() => room(4), 6, decide);
      const times = new Map<string, number>();
      for (const p of paired) for (const b of p.boards) times.set(meeting(b), (times.get(meeting(b)) ?? 0) + 1);
      expect([...times.values()]).toEqual([2, 2, 2, 2, 2, 2]);
    }
  });

  it("takes the count alone when it is not told the night's rounds", () => {
    expect(pairNightRound(room(8), [], { roundRobin: true }).pairing).toBe("round_robin");
  });

  it("refuses a round robin that does not fit, so the organizer is never given a Swiss they did not ask for", () => {
    expect(problemOf(() => pairNightRound(room(7), [], { totalRounds: 5, roundRobin: true }))).toBe("round-robin-does-not-fit");
    expect(problemOf(() => pairNightRound(room(2), [], { totalRounds: 5, roundRobin: true }))).toBe("round-robin-does-not-fit");
    expect(problemOf(() => pairNightRound(room(4), [], { totalRounds: 2, roundRobin: true }))).toBe("round-robin-does-not-fit");
    expect(() => pairNightRound(room(7), [], { totalRounds: 5, roundRobin: true })).toThrow(
      "A round robin of 7 takes 7 rounds and the meetup has 5.",
    );
    expect(() => pairNightRound(room(2), [], { totalRounds: 5, roundRobin: true })).toThrow("A round robin needs at least 3 players; 2 are in.");
  });

  it("refuses a round robin asked for after round 1: the choice is made when round 1 is paired", () => {
    const swiss = play(pairSwissRound(room(6), []), higherRatedWins);
    expect(problemOf(() => pairNightRound(room(6), [swiss], { totalRounds: 5, pairings: ["swiss"], roundRobin: true }))).toBe("round-robin-not-first-round");
    const { history, pairings } = night(() => room(6), 1, higherRatedWins, 5);
    expect(problemOf(() => pairNightRound(room(6), history, { totalRounds: 5, pairings, roundRobin: true }))).toBe("round-robin-not-first-round");
  });

  it("pairs a Swiss round for a late arrival, and stays with Swiss pairing after that", () => {
    const late: SwissPlayer = { id: "late", rating: 1000 };
    const { paired, pairings, history } = night((number) => (number >= 3 ? [...room(6), late] : room(6)), 5, higherRatedWins);
    expect(pairings).toEqual(["round_robin", "round_robin", "swiss", "swiss", "swiss"]);
    // Round 3 is what pairSwissRound() makes of rounds 1 and 2: the late arrival is in, with no points.
    expect(paired[2]).toEqual({ pairing: "swiss", ...pairSwissRound([...room(6), late], history.slice(0, 2), { totalRounds: 5 }) });
    const seated = [...paired[2]!.boards.flatMap((b) => [b.white, b.black]), paired[2]!.bye];
    expect(seated).toContain("late");
    expect(seated).toHaveLength(7);
    // Nobody meets twice in the rounds a Swiss pairs: it reads who has played whom from the schedule's rounds.
    expect(paired.slice(2).flatMap((p) => p.boards.filter((b) => b.rematch))).toEqual([]);
  });

  it("pairs a Swiss round once someone has left, without them", () => {
    const without = (id: string) => room(6).map((player) => (player.id === id ? { ...player, out: true } : player));
    const { paired, pairings, history } = night((number) => (number >= 2 ? without("C") : room(6)), 5, higherRatedWins);
    expect(pairings).toEqual(["round_robin", "swiss", "swiss", "swiss", "swiss"]);
    expect(paired[1]).toEqual({ pairing: "swiss", ...pairSwissRound(without("C"), history.slice(0, 1), { totalRounds: 5 }) });
    for (const p of paired.slice(1)) {
      const seated = [...p.boards.flatMap((b) => [b.white, b.black]), p.bye];
      expect([...seated].sort()).toEqual(["A", "B", "D", "E", "F"]);
    }
  });

  it("stays with Swiss pairing when the room is as it was again after a Swiss round", () => {
    const without = room(6).map((player) => (player.id === "C" ? { ...player, out: true } : player));
    const { pairings } = night((number) => (number === 2 ? without : room(6)), 5, higherRatedWins);
    expect(pairings).toEqual(["round_robin", "swiss", "swiss", "swiss", "swiss"]);
  });

  it("refuses to pair from the schedule over a game with no result, as Swiss pairing does", () => {
    const { history, pairings } = night(() => room(6), 2, higherRatedWins, 5);
    const sentBack = [history[0]!, { ...history[1]!, games: history[1]!.games.map((game, i) => (i === 0 ? { ...game, result: null } : game)) }];
    expect(problemOf(() => pairNightRound(room(6), sentBack, { totalRounds: 5, pairings }))).toBe("round-unfinished");
  });

  it("refuses a player listed twice, whichever way the round would be paired", () => {
    const twice = [...room(6), room(6)[0]!];
    expect(problemOf(() => pairNightRound(twice, [], { totalRounds: 9, roundRobin: true }))).toBe("duplicate-player");
    expect(problemOf(() => pairNightRound(twice, [], { totalRounds: 9 }))).toBe("duplicate-player");
  });
});

describe("requested byes on a night that may be a round robin", () => {
  const robin = (count: number): RoundPairing[] => Array<RoundPairing>(count).fill("round_robin");
  /** A round as it was played, with whoever sat it out by request. */
  const played = (p: NightPairings, decide = higherRatedWins): SwissRound => ({ ...play(p, decide), requestedByes: p.requestedByes });
  const scheduled = (n: number, count: number) => schedule(n).slice(0, count).map((round) => play(round, higherRatedWins));

  it("is not offered before round 1 while anyone in the room has asked to sit a round out, and names them", () => {
    const requests = [
      { player: "D", round: 3 },
      { player: "B", round: 1 },
      { player: "gone", round: 2 },
    ];
    expect(roundRobinStatus(room(5), [], [], 5, requests)).toEqual({ state: "not-offered", reason: "bye-requested", requested: ["B", "D"] });
    // A room no round robin fits has nothing to say, bye or no bye.
    expect(roundRobinStatus(room(7), [], [], 5, requests)).toBeNull();
    // Taken back, the offer is there again.
    expect(roundRobinStatus(room(5), [], [], 5, [])).toEqual({ state: "offered", players: 5, rounds: 5, bye: "A" });
    // Someone who has asked and is not in the room holds nothing up.
    expect(roundRobinStatus(room(5), [], [], 5, [{ player: "gone", round: 2 }])).toMatchObject({ state: "offered" });
  });

  it("refuses a round robin while a bye is standing, and pairs a Swiss round with the bye when asked plainly", () => {
    const requests = [{ player: "C", round: 1 }];
    expect(problemOf(() => pairNightRound(room(6), [], { totalRounds: 5, roundRobin: true, byeRequests: requests }))).toBe("round-robin-bye-requested");
    expect(() => pairNightRound(room(6), [], { totalRounds: 5, roundRobin: true, byeRequests: requests })).toThrow(
      "A round robin needs everyone every round, and 1 in the room asked to sit a round out.",
    );
    // One for a later round holds round 1 up as a round robin just the same.
    expect(problemOf(() => pairNightRound(room(6), [], { totalRounds: 5, roundRobin: true, byeRequests: [{ player: "C", round: 3 }] }))).toBe(
      "round-robin-bye-requested",
    );
    const swiss = pairNightRound(room(6), [], { totalRounds: 5, byeRequests: requests });
    expect(swiss).toEqual({ pairing: "swiss", ...pairSwissRound(room(6), [], { totalRounds: 5, sittingOut: ["C"] }) });
    expect(swiss.requestedByes).toEqual(["C"]);
  });

  it("ends the schedule at the round someone asked to sit out, which is paired as a Swiss, and so is the rest of the night", () => {
    const first = pairNightRound(room(6), [], { totalRounds: 5, roundRobin: true });
    const history = [played(first)];
    const requests = [{ player: "E", round: 2 }];
    expect(roundRobinStatus(room(6), history, robin(1), 5, requests)).toEqual({ state: "ended", reason: "bye-requested", requested: ["E"] });
    const second = pairNightRound(room(6), history, { totalRounds: 5, pairings: robin(1), byeRequests: requests });
    expect(second).toEqual({ pairing: "swiss", ...pairSwissRound(room(6), history, { totalRounds: 5, sittingOut: ["E"] }) });
    expect(second.requestedByes).toEqual(["E"]);
    // Round 3, with E back and nobody sitting out: still a Swiss round.
    const after = [...history, played(second)];
    expect(roundRobinStatus(room(6), after, [...robin(1), "swiss"], 5, [])).toEqual({ state: "ended", reason: "paired-as-swiss", since: 2 });
    expect(pairNightRound(room(6), after, { totalRounds: 5, pairings: [...robin(1), "swiss"] }).pairing).toBe("swiss");
  });

  it("keeps the schedule for the rounds before a bye asked for a later round, and gives it back if the bye is taken back", () => {
    const requests = [{ player: "B", round: 4 }];
    expect(roundRobinStatus(room(6), scheduled(6, 2), robin(2), 5, requests)).toEqual({ state: "scheduled", players: 6, round: 3, rounds: 5 });
    expect(roundRobinStatus(room(6), scheduled(6, 3), robin(3), 5, requests)).toMatchObject({ reason: "bye-requested", requested: ["B"] });
    expect(roundRobinStatus(room(6), scheduled(6, 3), robin(3), 5, [])).toEqual({ state: "scheduled", players: 6, round: 4, rounds: 5 });
  });

  it("does not trust a round marked as the schedule's that had a requested bye in it", () => {
    const rounds = scheduled(6, 2);
    rounds[1] = { ...rounds[1]!, requestedByes: ["A"] };
    expect(roundRobinStatus(room(6), rounds, robin(2), 5)).toEqual({ state: "ended", reason: "paired-as-swiss", since: 2 });
    // Nor a round 1 with one: no seating of the schedule has anyone sit out by request.
    expect(roundRobinSeatsFrom({ ...rounds[0]!, requestedByes: ["A"] })).toBeNull();
  });

  it("gives the schedule no requested byes of its own", () => {
    expect(roundRobinRound(ids(5), 1).requestedByes).toEqual([]);
  });
});

describe("the table of a finished round robin", () => {
  // In a finished all-play-all, Modified Median and Solkoff cannot separate
  // players level on points, because everyone's opponents are everyone else and a bye counts the
  // same for everyone. So the order falls to Cumulative, then to the result between them.
  it("gives players level on points the same Modified Median and Solkoff, in even and odd rooms", () => {
    for (let n = 3; n <= 10; n++) {
      for (let seed = 1; seed <= 20; seed++) {
        const { history } = night(() => room(n), roundRobinRounds(n), randomResults(n * 100 + seed));
        const table = swissStandings(room(n), history);
        for (const row of table) {
          for (const other of table.filter((candidate) => candidate.points === row.points)) {
            expect([other.modifiedMedian, other.solkoff], `${n} players, seed ${seed}`).toEqual([row.modifiedMedian, row.solkoff]);
          }
        }
      }
    }
  });

  it("separates two players level on points by Cumulative, before the game between them", () => {
    // A and B both finish on two points. A beat D and C in rounds 1 and 2 and lost to B in round 3
    // (running 1, 2, 2: Cumulative 5); B beat C, lost to D and beat A (1, 1, 2: 4). Cumulative
    // comes before the result between them (34E), so A is first though B won their game.
    const winner: Record<string, string> = { AB: "B", AC: "A", AD: "A", BC: "B", BD: "D", CD: "nobody" };
    const { history } = night(() => room(4), 3, (white, black) => {
      const won = winner[[white, black].sort().join("")];
      return won === "nobody" ? "1/2-1/2" : won === white ? "1-0" : "0-1";
    });
    const table = swissStandings(room(4), history);
    expect(table.map((row) => [row.id, row.points, row.place])).toEqual([
      ["A", 2, 1],
      ["B", 2, 2],
      ["D", 1.5, 3],
      ["C", 0.5, 4],
    ]);
    const [a, b] = table as [(typeof table)[number], (typeof table)[number]];
    expect([a.modifiedMedian, a.solkoff]).toEqual([b.modifiedMedian, b.solkoff]);
    expect([a.cumulative, b.cumulative]).toEqual([5, 4]);
    expect([a.resultAmongTied, b.resultAmongTied]).toEqual([null, null]);
  });
});
