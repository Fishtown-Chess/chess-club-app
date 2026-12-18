import type { Board, BoardResult, Round, Tonight } from "../events/events";
import {
  absenceOf,
  closedQuads,
  moveKey,
  nightMoves,
  yourQuadFinish,
  describeLadderHold,
  describeSeatBlocker,
  ladderBands,
  ladderMoves,
  missedLine,
  nameList,
  nightNameOf,
  quadBoards,
  quadOf,
  quadTable,
  seatingLine,
  seatingPreview,
  tableNote,
  yourLadderGame,
  yourLadderGames,
  type LadderRow,
} from "./ladder";

const player = (id: string) => ({ userId: id, displayName: `Player ${id}`, rating: null });

function board(n: number, white: string, black: string, result: BoardResult | null = null, quad = 1): Board {
  return {
    board: n,
    gameId: `g-${white}-${black}`,
    quad,
    white: player(white),
    black: player(black),
    result,
    status: result === null ? "pending" : "final",
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
  };
}

/** A quad of four as `rounds()` plays it: 1v4 2v3, 3v1 4v2, 1v2 3v4; and a quad of two on board 3. */
function night(results: (BoardResult | null)[] = [null, null, null, null, null, null]): Tonight {
  const rounds: Round[] = [
    { number: 1, boards: [board(1, "a", "d", results[0]), board(2, "b", "c", results[1]), board(3, "e", "f", null, 2)] },
    { number: 2, boards: [board(2, "d", "b", results[3]), board(1, "c", "a", results[2])] },
    { number: 3, boards: [board(1, "a", "b", results[4]), board(2, "c", "d", results[5])] },
  ];
  return {
    night: {
      id: "n1",
      name: "Ladder night 2",
      status: "open",
      format: "ladder",
      startsAt: "2026-11-21T00:00:00Z",
      checkinOpensAt: "2026-11-20T23:00:00Z",
      checkinClosesAt: "2026-11-21T00:00:00Z",
      location: null,
      rounds: null,
      timeControl: { minutes: 10, increment: 0 },
    },
    attendees: [],
    rounds,
    final: null,
    quads: [
      { number: 1, label: "Quad 1", players: ["a", "b", "c", "d"], pick: null },
      { number: 2, label: "Quad 2", players: ["e", "f"], pick: null },
    ],
  };
}

describe("the player's quad and games", () => {
  it("finds the player's quad, and none for someone not seated", () => {
    expect(quadOf(night(), "c")?.label).toBe("Quad 1");
    expect(quadOf(night(), "z")).toBeNull();
    expect(quadOf({}, "c")).toBeNull();
  });

  it("lists a quad's games round by round, board by board", () => {
    expect(quadBoards(night(), 1).map(({ round, board: b }) => `${round}:${b.board}`)).toEqual(["1:1", "1:2", "2:1", "2:2", "3:1", "3:2"]);
    expect(quadBoards(night(), 2)).toHaveLength(1);
  });

  it("gives the player's first game with no result, round by round, not the latest round's", () => {
    // a's round 1 game is done, round 2 is not: round 2 is theirs now, though round 3 exists.
    const tonight = night(["1-0", null, null, null, null, null]);
    expect(yourLadderGames(tonight, "a").map((game) => game.round)).toEqual([1, 2, 3]);
    const game = yourLadderGame(tonight, "a")!;
    expect([game.round, game.board, game.colour, game.opponent.userId]).toEqual([2, 1, "black", "c"]);
    // Every game in: the last one stays on the card.
    expect(yourLadderGame(night(["1-0", "1-0", "0-1", "1-0", "1/2-1/2", "1-0"]), "a")!.round).toBe(3);
    expect(yourLadderGame(night(), "z")).toBeNull();
  });

  it("works the quad's table out as it stands, and says what is still open", () => {
    const nameOf = nightNameOf(night());
    const open = quadTable(night(["1-0", null, null, null, null, null]), night().quads![0]!);
    expect(open.scores.a).toBe(1);
    expect(open.done).toBe(false);
    expect(tableNote(open, nameOf)).toBe("Not every game has a result yet, so the order can still change.");

    // a beats d and c and loses to b; b beats c... a and b level on 2, a tie for first.
    const done = quadTable(night(["1-0", "1-0", "0-1", "0-1", "0-1", "1-0"]), night().quads![0]!);
    expect(done.done).toBe(true);
    expect(done.quad).toBe(1);
    expect(done.order[0]).toBe("b");
    expect(tableNote(done, nameOf)).toBeNull();
  });

  it("asks for the armageddon winner when two are level on everything, and names the winner once given", () => {
    // a beats d and draws c and b; b beats c and draws a and d: level on 2, head to head drawn, no wins with Black.
    const tied = night(["1-0", "1-0", "1/2-1/2", "1/2-1/2", "1/2-1/2", "1/2-1/2"]);
    const table = quadTable(tied, tied.quads![0]!);
    const nameOf = nightNameOf(tied);
    expect(table.needsPick).toBe(true);
    expect(table.tied).toEqual(["a", "b"]);
    expect(tableNote(table, nameOf)).toBe("Player a and Player b are tied for first. They play one armageddon game, and the organizer enters who won.");
    const picked = quadTable(tied, { ...tied.quads![0]!, pick: "b" });
    expect([picked.needsPick, picked.pick, picked.order[0]]).toEqual([false, "b", "b"]);
    expect(tableNote(picked, nameOf)).toBe("Player b won the armageddon game for first.");
  });

  it("names everyone on the night's boards and lists", () => {
    const nameOf = nightNameOf({ ...night(), attendees: [{ userId: "z", displayName: "Zed", rating: null, signedUp: true, checkedIn: true }] });
    expect(nameOf("a")).toBe("Player a");
    expect(nameOf("z")).toBe("Zed");
    expect(nameOf("nobody")).toBe("A player");
    expect(nameList(["A", "B", "C"])).toBe("A, B and C");
    expect(nameList(["A"])).toBe("A");
  });
});

describe("the words for seating and closing", () => {
  it("says what holds seating up", () => {
    expect(describeSeatBlocker({ kind: "not-open", status: "draft" })).toBe("The meetup is still a draft. Open it first.");
    expect(describeSeatBlocker({ kind: "not-open", status: "closed" })).toBe("The meetup is closed.");
    expect(describeSeatBlocker({ kind: "not-ladder", format: "swiss" })).toBe("This isn't a Ladder meetup, so it has no quads to seat.");
    expect(describeSeatBlocker({ kind: "seated" })).toBe("The quads are seated already.");
    expect(describeSeatBlocker({ kind: "too-few-players", checkedIn: 0 })).toBe("Nobody is checked in yet. A quad needs at least 2.");
    expect(describeSeatBlocker({ kind: "too-few-players", checkedIn: 1 })).toBe("Only 1 player is checked in. A quad needs at least 2.");
    expect(describeSeatBlocker({ kind: "too-few-players", checkedIn: 3 })).toBe("3 players are checked in. A quad needs at least 2.");
    expect(describeSeatBlocker({ kind: "another-night-seated", eventId: "e1", name: "Ladder night 1" })).toBe(
      "Ladder night 1 is seated and still open. The ladder moves one meetup at a time, so close that one first.",
    );
  });

  it("says what holds closing up that a Swiss night never has, and leaves the rest to the Swiss words", () => {
    expect(describeLadderHold({ kind: "not-seated" })).toBe("The quads aren't seated yet.");
    expect(describeLadderHold({ kind: "seated" })).toBe("The quads are seated already.");
    expect(describeLadderHold({ kind: "armageddon", quad: 2, tied: ["a", "b"] })).toBe("Quad 2 is tied for first. Pick who won the armageddon game.");
    expect(describeLadderHold({ kind: "armageddon", quad: 2, tied: ["a", "b"] }, (id) => id.toUpperCase())).toBe(
      "Quad 2: A and B are tied for first. Pick who won the armageddon game.",
    );
    expect(describeLadderHold({ kind: "unreported", round: 1, boards: [2] })).toBeNull();
  });

  it("previews the seating a quad a line, and says what seating does", () => {
    expect(seatingPreview([["a", "b", "c", "d"], ["e", "f"]], (id) => id.toUpperCase())).toEqual(["Quad 1: A, B, C and D.", "Quad 2: E and F."]);
    expect(seatingLine(6, 2)).toMatch(/^6 checked in, so 2 quads\. Seating writes every game/);
    expect(seatingLine(4, 1)).toMatch(/^4 checked in, so 1 quad\./);
  });
});

describe("the ladder page", () => {
  const places = [
    { userId: "a", rank: 1, quad: 1, missedWeeks: 0 },
    { userId: "e", rank: 2, quad: 1, missedWeeks: 0 },
    { userId: "b", rank: 3, quad: 1, missedWeeks: 0 },
    { userId: "c", rank: 4, quad: 1, missedWeeks: 0 },
    { userId: "d", rank: 5, quad: 2, missedWeeks: 0 },
    { userId: "f", rank: 6, quad: 2, missedWeeks: 0 },
    { userId: "x", rank: 7, quad: 2, missedWeeks: 2 },
    { userId: "y", rank: 8, quad: 2, missedWeeks: 1 },
  ];
  const lines = [
    { userId: "a", section: 1, place: 1 },
    { userId: "b", section: 1, place: 2 },
    { userId: "c", section: 1, place: 3 },
    { userId: "d", section: 1, place: 4 },
    { userId: "e", section: 2, place: 1 },
    { userId: "f", section: 2, place: 2 },
  ];

  it("says who went up, who went down, who is new and who dropped for missed weeks", () => {
    const moves = ladderMoves(places, { lines, absence: 2 }, new Set(["a", "b", "c", "d", "e"]));
    expect(Object.fromEntries(moves)).toEqual({ a: null, e: "up", b: null, c: null, d: "down", f: "new", x: "down", y: null });
  });

  it("moves nobody before a night has closed, and never drops for absence when the night says never", () => {
    expect(ladderMoves(places, null, new Set()).size).toBe(0);
    expect(ladderMoves(places, { lines, absence: 0 }, new Set(["a", "b", "c", "d", "e", "f"])).get("x")).toBeNull();
  });

  it("puts the ladder in its quad bands, and says missed weeks in words", () => {
    const rows: LadderRow[] = places.map((place) => ({ ...place, displayName: place.userId, move: null }));
    expect(ladderBands([...rows].reverse()).map(({ quad, rows: band }) => [quad, band.map((row) => row.userId)])).toEqual([
      [1, ["a", "e", "b", "c"]],
      [2, ["d", "f", "x", "y"]],
    ]);
    expect(missedLine(0)).toBeNull();
    expect(missedLine(1)).toBe("Missed last week");
    expect(missedLine(3)).toBe("Missed 3 weeks in a row");
  });

  it("reads the night's absence setting, 2 when it says nothing", () => {
    expect(absenceOf({ absence: 3 })).toBe(3);
    expect(absenceOf({ absence: 0 })).toBe(0);
    expect(absenceOf({ absence: -1 })).toBe(2);
    expect(absenceOf(null)).toBe(2);
    expect(absenceOf([])).toBe(2);
  });
});

describe("who a closed night moved, and the season's first week", () => {
  const lines = [
    { userId: "a", section: 1, place: 1 },
    { userId: "b", section: 1, place: 2 },
    { userId: "e", section: 2, place: 1 },
    { userId: "f", section: 2, place: 2 },
    { userId: "g", section: 3, place: 1 },
    { userId: "h", section: 3, place: 2 },
  ];

  it("moves each quad's winner up and last place down, but not off the top or the bottom", () => {
    expect(Object.fromEntries(nightMoves(lines))).toEqual({ a: null, b: "down", e: "up", f: "down", g: "up", h: null });
    expect(nightMoves([]).size).toBe(0);
  });

  it("calls everyone who stayed on the season's first closed night their first week, not new", () => {
    const places = lines.map((line, index) => ({ userId: line.userId, rank: index + 1, quad: Math.floor(index / 4) + 1, missedWeeks: 0 }));
    const moves = ladderMoves(places, { lines, absence: 2 }, new Set());
    expect(Object.fromEntries(moves)).toEqual({ a: "first", b: "down", e: "up", f: "down", g: "up", h: "first" });
    // A later night's newcomer is new, as before.
    expect(ladderMoves(places, { lines, absence: 2 }, new Set(["a"])).get("h")).toBe("new");
  });

  it("explains only the move words the ladder shows", () => {
    const first = moveKey([{ move: "up" }, { move: "first" }]);
    expect(first).toContain("First week: seated by club rating on the season's first meetup, and stayed there.");
    expect(first).toContain("Down: last in their quad.");
    expect(first).not.toContain("New:");
    const later = moveKey([{ move: "new" }, { move: null }]);
    expect(later).toContain("Down: last in their quad, or missed weeks in a row.");
    expect(later).toContain("New: first meetup on the ladder.");
    expect(later).not.toContain("First week");
    for (const key of [first, later]) expect(key).toMatch(/Ranks 1 to 4 are Quad 1/);
  });
});

describe("a closed Ladder night, quad by quad", () => {
  const closed = (final: Tonight["final"]): Tonight => ({
    ...night(["1-0", "0-1", "1-0", "1/2-1/2", "1-0", "0-1"]),
    final,
    quads: [
      { number: 1, label: "Quad 1", players: ["a", "b", "c", "d"], pick: "a" },
      { number: 2, label: "Quad 2", players: ["e", "f"], pick: null },
    ],
  });
  const final = [
    { userId: "d", place: 4, gamePoints: 0.5, seasonPoints: 10, section: 1 },
    { userId: "a", place: 1, gamePoints: 3, seasonPoints: 30, section: 1 },
    { userId: "f", place: 2, gamePoints: 0, seasonPoints: 2, section: 2 },
    { userId: "c", place: 2, gamePoints: 2, seasonPoints: 22, section: 1 },
    { userId: "b", place: 3, gamePoints: 0.5, seasonPoints: 10, section: 1 },
    { userId: "e", place: 1, gamePoints: 1, seasonPoints: 10, section: 2 },
  ];

  it("groups the results by quad, first to last, with who moved by them and the armageddon winner", () => {
    const quads = closedQuads(closed(final));
    expect(quads.map((quad) => [quad.label, quad.pick, quad.rows.map((row) => [row.userId, row.place, row.move])])).toEqual([
      [
        "Quad 1",
        "a",
        [
          ["a", 1, null],
          ["c", 2, null],
          ["b", 3, null],
          ["d", 4, "down"],
        ],
      ],
      [
        "Quad 2",
        null,
        [
          ["e", 1, "up"],
          ["f", 2, null],
        ],
      ],
    ]);
    expect(quads[0]!.rows[0]).toMatchObject({ displayName: "Player a", points: 3, seasonPoints: 30 });
  });

  it("names a quad it has no seats for by its number, and shows no quads for results that do not say theirs", () => {
    expect(closedQuads({ ...closed(final), quads: [] }).map((quad) => [quad.label, quad.pick])).toEqual([
      ["Quad 1", null],
      ["Quad 2", null],
    ]);
    expect(closedQuads(closed(final.map(({ userId, place, gamePoints, seasonPoints }) => ({ userId, place, gamePoints, seasonPoints }))))).toEqual([]);
    expect(closedQuads(closed([...final, { userId: "z", place: 1, gamePoints: 0, seasonPoints: 0 }]))).toEqual([]);
    expect(closedQuads(closed(null))).toEqual([]);
  });

  it("says how the player's night went in their quad, and where it moves them", () => {
    const quads = closedQuads(closed(final));
    expect(yourQuadFinish(quads, "a")).toBe("You won Quad 1, with 3 points, and earned 30 season points.");
    expect(yourQuadFinish(quads, "e")).toBe("You won Quad 2, with 1 point, and earned 10 season points. You move up a quad.");
    expect(yourQuadFinish(quads, "d")).toBe("You finished 4th of 4 in Quad 1, with ½ point, and earned 10 season points. You move down a quad.");
    expect(yourQuadFinish(quads, "c")).toBe("You finished 2nd of 4 in Quad 1, with 2 points, and earned 22 season points.");
    expect(yourQuadFinish(quads, "z")).toBeNull();
  });
});
