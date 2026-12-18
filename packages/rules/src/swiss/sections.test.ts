import { describe, expect, it } from "vitest";
import { pairSwissRound, SwissPairingError, type SwissPlayer, type SwissResult, type SwissRound } from "./pairing.ts";
import { pairingReadiness } from "./readiness.ts";
import {
  DEFAULT_SPLIT_RATING,
  nightSections,
  pairSection,
  pairSectionedRound,
  placeInSections,
  sectionedNightResults,
  sectionFor,
  sectionHistory,
  splitRating,
  SPLIT_RATING_MAX,
  SPLIT_RATING_MIN,
  type SectionPairings,
} from "./sections.ts";
import { swissNightResults } from "./standings.ts";

/** Players A, B, C... rated from 1350 down in steps of 100: A to D at or above 1000, E and on below it. */
function room(n: number): SwissPlayer[] {
  return Array.from({ length: n }, (_, i) => ({ id: String.fromCharCode(65 + i), rating: 1350 - i * 100 }));
}

const SECTIONS = nightSections(1000);

/** The higher rated (earlier letter) wins. */
const higherRatedWins = (white: string, black: string): SwissResult => (white < black ? "1-0" : "0-1");

/** Every section's part of a round, played, as one round of the night. */
function play(parts: readonly SectionPairings[]): SwissRound {
  const requested = parts.flatMap((part) => part.requestedByes);
  return {
    games: parts.flatMap((part) => part.boards.map(({ white, black }) => ({ white, black, result: higherRatedWins(white, black) }))),
    byes: parts.flatMap((part) => (part.bye === null ? [] : [part.bye])),
    ...(requested.length > 0 ? { requestedByes: requested } : {}),
  };
}

const show = (part: SectionPairings) => part.boards.map((b) => `${b.white}-${b.black}`).join(" ");

describe("splitRating", () => {
  it("reads a whole club rating from 100 to 3000 from the night's settings", () => {
    expect(splitRating({ rounds: 5, split_rating: 1000 })).toBe(1000);
    expect(splitRating({ split_rating: SPLIT_RATING_MIN })).toBe(100);
    expect(splitRating({ split_rating: SPLIT_RATING_MAX })).toBe(3000);
    expect(DEFAULT_SPLIT_RATING).toBe(1000);
  });

  it("is null for a night of one section, and for anything that is not such a rating", () => {
    for (const settings of [
      null,
      undefined,
      "1000",
      [1000],
      {},
      { rounds: 5 },
      { split_rating: "1000" },
      { split_rating: 999.5 },
      { split_rating: 99 },
      { split_rating: 3001 },
      { split_rating: null },
    ]) {
      expect(splitRating(settings)).toBeNull();
    }
  });
});

describe("the sections of a night", () => {
  it("are Open on top and Under the split below it", () => {
    expect(nightSections(1000)).toEqual([
      { number: 1, label: "Open" },
      { number: 2, label: "Under 1000" },
    ]);
    expect(nightSections(1450)[1]!.label).toBe("Under 1450");
  });

  it("put a player at or above the split in the top section, and below it in the second", () => {
    expect(sectionFor(1000, 1000)).toBe(1);
    expect(sectionFor(2200, 1000)).toBe(1);
    expect(sectionFor(999, 1000)).toBe(2);
    // A newcomer starts at 400, so goes in the second section of a 1000 split.
    expect(sectionFor(400, 1000)).toBe(2);
  });

  it("keep a player where they were placed, and place anyone else by their rating now", () => {
    const players = room(6);
    // D (1050 now) was placed in section 2 when first paired, say from a lower rating, and stays there.
    const placed = new Map([["D", 2]]);
    const sections = placeInSections(players, placed, 1000);
    expect([...sections]).toEqual([
      ["A", 1],
      ["B", 1],
      ["C", 1],
      ["D", 2],
      ["E", 2],
      ["F", 2],
    ]);
    expect(placeInSections([{ id: "E", rating: 1000 }], new Map(), 1000).get("E")).toBe(1);
  });

  it("read a section's night from the whole night: its games, byes and requested byes", () => {
    const history: SwissRound[] = [
      { games: [{ white: "A", black: "B", result: "1-0" }, { white: "E", black: "F", result: "0-1" }], byes: ["C", "G"] },
      { games: [{ white: "B", black: "A", result: "1/2-1/2" }], byes: [], requestedByes: ["C", "F"] },
    ];
    expect(sectionHistory(history, new Set(["A", "B", "C"]))).toEqual([
      { games: [{ white: "A", black: "B", result: "1-0" }], byes: ["C"] },
      { games: [{ white: "B", black: "A", result: "1/2-1/2" }], byes: [], requestedByes: ["C"] },
    ]);
    expect(sectionHistory(history, new Set(["E", "F", "G"]))).toEqual([
      { games: [{ white: "E", black: "F", result: "0-1" }], byes: ["G"] },
      { games: [], byes: [], requestedByes: ["F"] },
    ]);
  });
});

describe("pairSectionedRound", () => {
  it("pairs each section as a Swiss of its own, so round 1 never crosses the line", () => {
    const players = room(10);
    const sectionOf = placeInSections(players, new Map(), 1000);
    const [open, under] = pairSectionedRound(players, [], sectionOf, SECTIONS, { totalRounds: 5 });
    expect(open!.section).toBe(1);
    expect(under!.section).toBe(2);
    // Each is what pairing that section alone would give.
    const alone = (ids: string[]) => pairSwissRound(players.filter((p) => ids.includes(p.id)), [], { totalRounds: 5 });
    expect(show(open!)).toBe(alone(["A", "B", "C", "D"]).boards.map((b) => `${b.white}-${b.black}`).join(" "));
    expect(open!.bye).toBeNull();
    expect(new Set(under!.boards.flatMap((b) => [b.white, b.black]))).toEqual(new Set(["E", "F", "G", "H", "I", "J"]));
    expect(alone(["E", "F", "G", "H", "I", "J"]).boards.length).toBe(under!.boards.length);
  });

  it("gives each odd section its own bye, and keeps every game inside its section all night", () => {
    const players = room(9);
    const sectionOf = placeInSections(players, new Map(), 1000);
    let history: SwissRound[] = [];
    for (let round = 1; round <= 5; round += 1) {
      const parts = pairSectionedRound(players, history, sectionOf, SECTIONS, { totalRounds: 5 });
      // Open has A to D, even; Under has E to I, five, so one sits out every round.
      expect(parts[0]!.bye).toBeNull();
      expect(parts[1]!.bye).not.toBeNull();
      for (const part of parts) {
        for (const board of part.boards) {
          expect(sectionOf.get(board.white)).toBe(part.section);
          expect(sectionOf.get(board.black)).toBe(part.section);
        }
      }
      history = [...history, play(parts)];
    }
    // Five players over five rounds: everyone in Under sits out once.
    expect(new Set(history.flatMap((round) => round.byes))).toEqual(new Set(["E", "F", "G", "H", "I"]));
  });

  it("takes each section's requested byes and accelerated pairings as its own", () => {
    const players = room(12);
    const sectionOf = placeInSections(players, new Map(), 1000);
    const parts = pairSectionedRound(players, [], sectionOf, SECTIONS, {
      totalRounds: 4,
      accelerated: true,
      byeRequests: [
        { player: "B", round: 1 },
        { player: "J", round: 1 },
        { player: "K", round: 2 },
      ],
    });
    expect(parts[0]!.requestedByes).toEqual(["B"]);
    expect(parts[1]!.requestedByes).toEqual(["J"]);
    // Open is A, C, D left: odd, so its bottom seed sits out with the bye.
    expect(parts[0]!.bye).toBe("D");
    const alone = pairSwissRound(
      players.filter((p) => sectionOf.get(p.id) === 2),
      [],
      { totalRounds: 4, accelerated: true, sittingOut: ["J"] },
    );
    expect(show(parts[1]!)).toBe(alone.boards.map((b) => `${b.white}-${b.black}`).join(" "));
  });

  it("gives a section's one player left the bye, and a section with nobody left no boards", () => {
    const players: SwissPlayer[] = [...room(6).slice(0, 3), { ...room(6)[4]!, out: true }, room(6)[5]!];
    const sectionOf = placeInSections(players, new Map(), 1000);
    // Open has A, B, C; Under has E (left) and F.
    const [, under] = pairSectionedRound(players, [], sectionOf, SECTIONS);
    expect(under).toEqual({ section: 2, boards: [], bye: "F", requestedByes: [] });

    const asked = pairSectionedRound(players, [], sectionOf, SECTIONS, { byeRequests: [{ player: "F", round: 1 }] });
    expect(asked[1]).toEqual({ section: 2, boards: [], bye: null, requestedByes: ["F"] });
  });

  it("puts the requested byes of a section with one player left in seeding order", () => {
    const players = room(8);
    const sectionOf = placeInSections(players, new Map(), 1000);
    const [, under] = pairSectionedRound(players, [], sectionOf, SECTIONS, {
      byeRequests: [
        { player: "H", round: 1 },
        { player: "E", round: 1 },
        { player: "G", round: 1 },
      ],
    });
    expect(under).toEqual({ section: 2, boards: [], bye: "F", requestedByes: ["E", "G", "H"] });

    // Level on rating, by id.
    const level: SwissPlayer[] = [
      ...room(2),
      { id: "Z", rating: 800 },
      { id: "Y", rating: 800 },
      { id: "X", rating: 800 },
    ];
    const asked = pairSectionedRound(level, [], placeInSections(level, new Map(), 1000), SECTIONS, {
      byeRequests: [
        { player: "Z", round: 1 },
        { player: "Y", round: 1 },
        { player: "X", round: 1 },
      ],
    });
    expect(asked[1]!.requestedByes).toEqual(["X", "Y", "Z"]);
  });

  it("refuses a player the night has put in no section, and a night the rules cannot pair from", () => {
    const players = room(4);
    expect(() => pairSectionedRound(players, [], new Map([["A", 1]]), SECTIONS)).toThrow(SwissPairingError);
    expect(() => pairSectionedRound(players, [], new Map([["A", 1], ["B", 1], ["C", 3], ["D", 2]]), SECTIONS)).toThrow(
      /in no section/,
    );
    const unfinished: SwissRound[] = [{ games: [{ white: "A", black: "B", result: null }], byes: [] }];
    expect(() => pairSectionedRound(players, unfinished, placeInSections(players, new Map(), 1000), SECTIONS)).toThrow(
      SwissPairingError,
    );
  });
});

describe("each section moving on its own", () => {
  /** One section's part of a round, played, as a round of that section. */
  const played = (part: SectionPairings): SwissRound => ({
    ...play([part]),
    section: part.section,
  });

  it("reads a section's own rounds and leaves the other section's out", () => {
    const history: SwissRound[] = [
      { games: [{ white: "A", black: "B", result: "1-0" }], byes: [], section: 1 },
      { games: [{ white: "E", black: "F", result: null }], byes: ["G"], section: 2 },
      { games: [{ white: "B", black: "A", result: "0-1" }], byes: [], section: 1 },
    ];
    expect(sectionHistory(history, new Set(["A", "B"]), 1)).toEqual([
      { games: [{ white: "A", black: "B", result: "1-0" }], byes: [] },
      { games: [{ white: "B", black: "A", result: "0-1" }], byes: [] },
    ]);
    expect(sectionHistory(history, new Set(["E", "F", "G"]), 2)).toEqual([{ games: [{ white: "E", black: "F", result: null }], byes: ["G"] }]);
    // A round of the whole room is read by each section's players.
    expect(sectionHistory([{ games: [{ white: "E", black: "F", result: "1-0" }], byes: [] }], new Set(["E", "F"]), 2)).toHaveLength(1);
  });

  it("pairs a section's next round while the other is still playing", () => {
    const players = room(8);
    const sectionOf = placeInSections(players, new Map(), 1000);
    const first = pairSectionedRound(players, [], sectionOf, SECTIONS, { totalRounds: 4 });
    // Open has played round 1; Under 1000's round 1 has a game with no result yet.
    const history: SwissRound[] = [
      played(first[0]!),
      { games: first[1]!.boards.map(({ white, black }) => ({ white, black, result: null })), byes: [], section: 2 },
    ];
    const open2 = pairSection(players, history, sectionOf, 1, { totalRounds: 4 });
    expect(open2.section).toBe(1);
    expect(open2.boards.flatMap((b) => [b.white, b.black]).sort()).toEqual(["A", "B", "C", "D"]);
    // Pairing both at once still waits for every game.
    expect(() => pairSectionedRound(players, history, sectionOf, SECTIONS, { totalRounds: 4 })).toThrow(SwissPairingError);
    // As would pairing Under 1000 now.
    expect(() => pairSection(players, history, sectionOf, 2, { totalRounds: 4 })).toThrow(SwissPairingError);
    // Open can go two rounds ahead, its rounds its own.
    const open3 = pairSection(players, [...history, played(open2)], sectionOf, 1, { totalRounds: 4 });
    expect(open3.boards).toHaveLength(2);
  });

  it("takes a section's requested byes for its own next round", () => {
    const players = room(8);
    const sectionOf = placeInSections(players, new Map(), 1000);
    const first = pairSectionedRound(players, [], sectionOf, SECTIONS, { totalRounds: 4 });
    const history = [played(first[0]!), played(first[1]!)];
    const under2 = pairSection(players, history, sectionOf, 2, {
      totalRounds: 4,
      byeRequests: [
        { player: "E", round: 2 },
        { player: "A", round: 2 },
      ],
    });
    expect(under2.requestedByes).toEqual(["E"]);
    expect(under2.bye).not.toBeNull();
  });

  it("gives a section of one the bye, and checks its own rounds", () => {
    const players: SwissPlayer[] = [...room(4), { id: "E", rating: 900 }, { id: "F", rating: 800, out: true }];
    const sectionOf = placeInSections(players, new Map(), 1000);
    expect(pairSection(players, [], sectionOf, 2)).toEqual({ section: 2, boards: [], bye: "E", requestedByes: [] });
    const unfinished: SwissRound[] = [{ games: [{ white: "E", black: "F", result: null }], byes: [], section: 2 }];
    expect(() => pairSection(players, unfinished, sectionOf, 2)).toThrow(SwissPairingError);
  });

  it("tables each section from its own rounds, whatever the other paired", () => {
    const players = room(8);
    const sectionOf = placeInSections(players, new Map(), 1000);
    const first = pairSectionedRound(players, [], sectionOf, SECTIONS, { totalRounds: 3 });
    let history = [played(first[0]!), played(first[1]!)];
    // Open plays two more rounds, Under 1000 one.
    history = [...history, played(pairSection(players, history, sectionOf, 1, { totalRounds: 3 }))];
    history = [...history, played(pairSection(players, history, sectionOf, 1, { totalRounds: 3 }))];
    history = [...history, played(pairSection(players, history, sectionOf, 2, { totalRounds: 3 }))];
    const results = sectionedNightResults(players, history, sectionOf, SECTIONS);
    expect(results.filter((r) => r.section === 1).map((r) => r.played + r.byes)).toEqual([3, 3, 3, 3]);
    expect(results.filter((r) => r.section === 2).map((r) => r.played + r.byes)).toEqual([2, 2, 2, 2]);
    expect(results.find((r) => r.id === "A")!.points).toBe(3);
  });
});

describe("sectionedNightResults", () => {
  it("tables each section on its own, places from 1 in each, top section first", () => {
    const players = room(8);
    const sectionOf = placeInSections(players, new Map(), 1000);
    let history: SwissRound[] = [];
    for (let round = 1; round <= 3; round += 1) {
      history = [...history, play(pairSectionedRound(players, history, sectionOf, SECTIONS, { totalRounds: 3 }))];
    }
    const results = sectionedNightResults(players, history, sectionOf, SECTIONS);
    expect(results.map((r) => [r.section, r.place, r.id])).toEqual([
      [1, 1, "A"],
      [1, 2, "B"],
      [1, 3, "C"],
      [1, 4, "D"],
      [2, 1, "E"],
      [2, 2, "F"],
      [2, 3, "G"],
      [2, 4, "H"],
    ]);
  });

  it("scores the same results the same season points whatever the section", () => {
    const players = room(4).concat({ id: "E", rating: 900 }, { id: "F", rating: 800 });
    const sectionOf = placeInSections(players, new Map(), 1000);
    const history: SwissRound[] = [
      {
        games: [
          { white: "A", black: "B", result: "1-0" },
          { white: "C", black: "D", result: "1/2-1/2" },
          { white: "E", black: "F", result: "1-0" },
        ],
        byes: [],
      },
    ];
    const results = sectionedNightResults(players, history, sectionOf, SECTIONS, { win: 10, draw: 6, loss: 2 });
    const of = (id: string) => results.find((r) => r.id === id)!;
    expect(of("E").seasonPoints).toBe(of("A").seasonPoints);
    expect(of("F").seasonPoints).toBe(of("B").seasonPoints);
    expect(of("C").seasonPoints).toBe(6);
    // The same as a night of one section would give for these games.
    const one = swissNightResults(players, history, { win: 10, draw: 6, loss: 2 });
    for (const result of results) expect(result.seasonPoints).toBe(one.find((r) => r.id === result.id)!.seasonPoints);
  });
});

describe("readiness of a night in sections", () => {
  const open = { status: "open" as const, format: "swiss" as const, settings: { rounds: 5 }, games: [], checkedIn: 9 };

  it("holds round 1 until each section has two to pair", () => {
    const readiness = pairingReadiness({
      ...open,
      roundsPaired: 0,
      sections: [
        { number: 1, label: "Open", playing: 8 },
        { number: 2, label: "Under 1000", playing: 1 },
      ],
    });
    expect(readiness.canPair).toBe(false);
    expect(readiness.blockers).toEqual([{ kind: "section-too-small", section: 2, label: "Under 1000", playing: 1 }]);
    expect(
      pairingReadiness({
        ...open,
        roundsPaired: 0,
        sections: [
          { number: 1, label: "Open", playing: 7 },
          { number: 2, label: "Under 1000", playing: 2 },
        ],
      }).canPair,
    ).toBe(true);
  });

  it("pairs nothing as a whole once each section pairs its own rounds", () => {
    expect(pairingReadiness({ ...open, roundsPaired: 2, bySection: true })).toEqual({
      rounds: 5,
      roundsPaired: 2,
      nextRound: null,
      canPair: false,
      blockers: [{ kind: "paired-by-section" }],
    });
    expect(pairingReadiness({ ...open, status: "closed", roundsPaired: 2, bySection: true }).blockers).toEqual([
      { kind: "not-open", status: "closed" },
      { kind: "paired-by-section" },
    ]);
    // Round 1 is still the whole room's.
    expect(pairingReadiness({ ...open, roundsPaired: 0, bySection: true }).canPair).toBe(true);
  });

  it("says only that too few are here when the whole room is short, and nothing about a section after round 1", () => {
    const sections = [
      { number: 1, label: "Open", playing: 1 },
      { number: 2, label: "Under 1000", playing: 0 },
    ];
    expect(pairingReadiness({ ...open, checkedIn: 1, roundsPaired: 0, sections }).blockers).toEqual([
      { kind: "too-few-players", checkedIn: 1 },
    ]);
    expect(
      pairingReadiness({
        ...open,
        checkedIn: 3,
        roundsPaired: 1,
        games: [{ round: 1, board: 1, status: "final", claimed: false }],
        sections,
      }).canPair,
    ).toBe(true);
  });
});
