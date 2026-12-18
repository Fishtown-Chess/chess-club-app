import { describe, expect, it } from "vitest";
import { pairSwissRound, swissPoints, type SwissGame, type SwissPlayer, type SwissResult, type SwissRound } from "./pairing.ts";
import { swissNightResults, swissSeasonPoints, swissStandings, type SwissStanding } from "./standings.ts";

/** Players named A, B, C... with A the highest rated. */
function room(n: number): SwissPlayer[] {
  return Array.from({ length: n }, (_, i) => ({ id: String.fromCharCode(65 + i), rating: 2000 - i * 50 }));
}

/** "A-D 1-0" is A with White against D, White winning. */
function round(games: string[], byes: string[] = []): SwissRound {
  return {
    games: games.map((text): SwissGame => {
      const [pair, result] = text.split(" ") as [string, string | undefined];
      const [white, black] = pair.split("-") as [string, string];
      return { white, black, result: (result ?? null) as SwissResult | null };
    }),
    byes,
  };
}

/** "A 3 (1)" per player: id, points, place. */
const table = (rows: SwissStanding[]) => rows.map((r) => `${r.id} ${r.points} (${r.place})`);
const row = (rows: SwissStanding[], id: string) => rows.find((r) => r.id === id)!;

describe("the six-player night, worked by hand", () => {
  // The higher-rated player wins every game.
  const history = [
    round(["A-D 1-0", "E-B 0-1", "C-F 1-0"]),
    round(["B-A 0-1", "D-C 0-1", "F-E 0-1"]),
    round(["A-C 1-0", "F-B 0-1", "E-D 0-1"]),
  ];
  const rows = swissStandings(room(6), history);

  it("orders by points, then by the tiebreaks of US Chess rule 34E", () => {
    // B and C both have 2 points, and the same opponents' scores. C won its first two and B lost
    // its second, so C is ahead on Cumulative.
    expect(table(rows)).toEqual(["A 3 (1)", "C 2 (2)", "B 2 (3)", "D 1 (4)", "E 1 (5)", "F 0 (6)"]);
  });

  it("adds up each player's opponents for Solkoff, and leaves one end out for Modified Median", () => {
    // Every round was played, so the opponents' scores are their points. Three rounds, so half the
    // most possible is 1.5: a player above it leaves out their lowest opponent, one below it the highest.
    //   A met D, B, C (1, 2, 2):  Solkoff 5, Median leaves out D's 1: 4.
    //   C met F, D, A (0, 1, 3):  Solkoff 4, Median leaves out F's 0: 4.
    //   B met E, A, F (1, 3, 0):  Solkoff 4, Median leaves out F's 0: 4.
    //   D met A, C, E (3, 2, 1):  Solkoff 6, Median leaves out A's 3: 3.
    //   E met B, F, D (2, 0, 1):  Solkoff 3, Median leaves out B's 2: 1.
    //   F met C, E, B (2, 1, 2):  Solkoff 5, Median leaves out a 2:   3.
    expect(rows.map((r) => [r.id, r.modifiedMedian, r.solkoff])).toEqual([
      ["A", 4, 5],
      ["C", 4, 4],
      ["B", 4, 4],
      ["D", 3, 6],
      ["E", 1, 3],
      ["F", 3, 5],
    ]);
  });

  it("adds up the running score for Cumulative, and the opponents' Cumulative after it", () => {
    // Running scores: A 1, 2, 3 (6). C 1, 2, 2 (5). B 1, 1, 2 (4). D 0, 0, 1 (1). E 0, 1, 1 (2). F 0.
    // Opposition: A D 1 + B 4 + C 5 = 10. C F 0 + D 1 + A 6 = 7. B E 2 + A 6 + F 0 = 8.
    // D A 6 + C 5 + E 2 = 13. E B 4 + F 0 + D 1 = 5. F C 5 + E 2 + B 4 = 11.
    expect(rows.map((r) => [r.id, r.cumulative, r.opponentsCumulative])).toEqual([
      ["A", 6, 10],
      ["C", 5, 7],
      ["B", 4, 8],
      ["D", 1, 13],
      ["E", 2, 5],
      ["F", 0, 11],
    ]);
  });

  it("puts D above E on one point each, on Modified Median, before Cumulative", () => {
    // E is ahead on Cumulative (2 to 1), but Median comes first (3 to 1).
    expect(row(rows, "D").place).toBe(4);
    expect(row(rows, "E").place).toBe(5);
  });

  it("counts wins, draws and losses, and keeps each round's opponent and colour", () => {
    expect(row(rows, "B")).toMatchObject({ played: 3, wins: 2, draws: 0, losses: 1, byes: 0, forfeitWins: 0, forfeitLosses: 0 });
    expect(row(rows, "B").rounds).toEqual([
      { round: 1, outcome: "win", opponent: "E", colour: "black" },
      { round: 2, outcome: "loss", opponent: "A", colour: "white" },
      { round: 3, outcome: "win", opponent: "F", colour: "black" },
    ]);
  });
});

describe("Cumulative (34E3)", () => {
  it("puts the player who scored earlier first", () => {
    // P beat Q, Q beat R, R beat P, and all three beat S. Two points each, and each one's opponents
    // scored 2, 2 and 0: Median 4 and Solkoff 4 for all three. Running scores: P won rounds 1 and 2
    // (1, 2, 2: 5); R won rounds 1 and 3 (1, 1, 2: 4); Q won rounds 2 and 3 (0, 1, 2: 3).
    const players: SwissPlayer[] = ["P", "Q", "R", "S"].map((id, i) => ({ id, rating: 1000 - i }));
    const rows = swissStandings(players, [
      round(["P-Q 1-0", "R-S 1-0"]),
      round(["Q-R 1-0", "P-S 1-0"]),
      round(["R-P 1-0", "Q-S 1-0"]),
    ]);
    expect(rows.map((r) => [r.id, r.points, r.modifiedMedian, r.solkoff, r.cumulative, r.place])).toEqual([
      ["P", 2, 4, 4, 5, 1],
      ["R", 2, 4, 4, 4, 2],
      ["Q", 2, 4, 4, 3, 3],
      ["S", 0, 4, 6, 0, 4],
    ]);
    // Cumulative settled it, so the last step never ran.
    expect(rows.every((r) => r.resultAmongTied === null)).toBe(true);
  });

  it("takes out the point of a forfeit win, and counts the rounds after it", () => {
    // Two rounds. A wins by forfeit against B, then beats C; C beat D first.
    //   A: running 1, 2 (3), less the forfeit win's point: 2.
    //   C: running 1, 1: 2.
    const rows = swissStandings(room(4), [round(["A-B +/-", "C-D 1-0"]), round(["A-C 1-0", "B-D 1-0"])]);
    expect(row(rows, "A")).toMatchObject({ points: 2, cumulative: 2 });
    expect(row(rows, "C")).toMatchObject({ points: 1, cumulative: 2 });
  });
});

describe("the result between the tied players (34E5)", () => {
  it("decides between two players level on everything else who have played each other", () => {
    // A round robin of four, worked by hand.
    //   Round 1: P beat Q, R drew S.  Round 2: R beat P, Q beat S.  Round 3: P drew S, Q beat R.
    // Points: Q 2, P 1.5, R 1.5, S 1. Every round was played, so the opponents' scores are their points.
    // P and R are on exactly half of three rounds, so Median leaves out both ends:
    //   P met Q 2, R 1.5, S 1: Median 1.5, Solkoff 4.5.  R met S 1, P 1.5, Q 2: the same.
    // Cumulative: P 1, 1, 1.5 (3.5); R 0.5, 1.5, 1.5 (3.5). Opposition: Q's is 3 and S's 2, so
    // P has Q 3 + R 3.5 + S 2 = 8.5 and R has S 2 + P 3.5 + Q 3 = 8.5.
    // R beat P, so the lower-rated R is second.
    const players: SwissPlayer[] = ["P", "Q", "R", "S"].map((id, i) => ({ id, rating: 1000 - i }));
    const rows = swissStandings(players, [
      round(["P-Q 1-0", "R-S 1/2-1/2"]),
      round(["R-P 1-0", "Q-S 1-0"]),
      round(["P-S 1/2-1/2", "Q-R 1-0"]),
    ]);
    expect(rows.map((r) => [r.id, r.points, r.modifiedMedian, r.solkoff, r.cumulative, r.opponentsCumulative, r.place])).toEqual([
      ["Q", 2, 3, 4, 3, 9, 1],
      ["R", 1.5, 1.5, 4.5, 3.5, 8.5, 2],
      ["P", 1.5, 1.5, 4.5, 3.5, 8.5, 3],
      ["S", 1, 3, 5, 2, 10, 4],
    ]);
    // Each row it separated says what the step gave it, so a table can show it.
    expect(rows.map((r) => [r.id, r.resultAmongTied])).toEqual([
      ["Q", null],
      ["R", 1],
      ["P", -1],
      ["S", null],
    ]);
  });

  it("orders three players level on everything else by wins minus losses among them", () => {
    // A finished round robin of six, worked by hand.
    //   Round 1: A drew F, E beat B, C beat D.   Round 2: B beat A, F beat C, D beat E.
    //   Round 3: A beat C, B drew D, F beat E.   Round 4: A drew D, C beat E, B drew F.
    //   Round 5: A drew E, D drew F, B drew C.
    // Points: F 3.5; A, B, C, D 2.5; E 1.5. In an all-play-all everyone level on points met the same
    // opponents, so Median (7.5) and Solkoff (12.5) cannot tell A, B, C and D apart.
    // Running scores: C 1, 1, 1, 2, 2.5 (7.5); A 0.5, 0.5, 1.5, 2, 2.5 (7); B 0, 1, 1.5, 2, 2.5 (7);
    // D 0, 1, 1.5, 2, 2.5 (7). So C is second, and A, B and D are level on Opposition too (38 each).
    // Among them B beat A, B drew D and D drew A: B +1, D 0, A -1.
    const rows = swissStandings(room(6), [
      round(["A-F 1/2-1/2", "B-E 0-1", "C-D 1-0"]),
      round(["B-A 1-0", "F-C 1-0", "E-D 0-1"]),
      round(["A-C 1-0", "D-B 1/2-1/2", "E-F 0-1"]),
      round(["D-A 1/2-1/2", "C-E 1-0", "B-F 1/2-1/2"]),
      round(["A-E 1/2-1/2", "F-D 1/2-1/2", "B-C 1/2-1/2"]),
    ]);
    expect(rows.map((r) => [r.id, r.points, r.modifiedMedian, r.solkoff, r.cumulative, r.opponentsCumulative, r.resultAmongTied, r.place])).toEqual([
      ["F", 3.5, 10, 11.5, 11, 34, null, 1],
      ["C", 2.5, 7.5, 12.5, 7.5, 37.5, null, 2],
      ["B", 2.5, 7.5, 12.5, 7, 38, 1, 3],
      ["D", 2.5, 7.5, 12.5, 7, 38, 0, 4],
      ["A", 2.5, 7.5, 12.5, 7, 38, -1, 5],
      ["E", 1.5, 10, 13.5, 5.5, 39.5, null, 6],
    ]);
  });

  it("can leave players sharing a place, by pairs", () => {
    // Six players, three rounds, worked by hand.
    //   Round 1: D beat C, E beat B, F drew A.   Round 2: B drew C, F beat E, A beat D.
    //   Round 3: C beat A, D drew E, B beat F.
    // Everyone has 1.5, half of three rounds, and every opponent scored 1.5: Median 1.5 and Solkoff
    // 4.5 for all. Cumulative: A, D, E and F 3.5; B and C 2. Opposition: 9 for everyone.
    // Among A, D, E and F: A drew F and beat D, F beat E, D drew E. A and F are +1, D and E -1.
    // B and C drew each other, which separates nobody, so they have no result between them.
    const rows = swissStandings(room(6), [
      round(["C-D 0-1", "B-E 0-1", "F-A 1/2-1/2"]),
      round(["C-B 1/2-1/2", "F-E 1-0", "D-A 0-1"]),
      round(["C-A 1-0", "D-E 1/2-1/2", "B-F 1-0"]),
    ]);
    expect(rows.map((r) => [r.id, r.cumulative, r.opponentsCumulative, r.resultAmongTied, r.place])).toEqual([
      ["A", 3.5, 9, 1, 1],
      ["F", 3.5, 9, 1, 1],
      ["D", 3.5, 9, -1, 3],
      ["E", 3.5, 9, -1, 3],
      ["B", 2, 9, null, 5],
      ["C", 2, 9, null, 5],
    ]);
  });

  it("separates nobody when the players still level never met", () => {
    // P beat R and drew S; Q beat S and drew R. P and Q never met, nor did R and S.
    // P and Q: 1.5 each, opponents on 0.5 and 0.5 (Median 0.5, Solkoff 1), running 1, 1.5 (2.5),
    // opposition 0.5 + 0.5 = 1. R and S: 0.5 each, opponents on 1.5 and 1.5 (Median 1.5, Solkoff 3),
    // running 0, 0.5 (0.5), opposition 2.5 + 2.5 = 5.
    const players: SwissPlayer[] = ["P", "Q", "R", "S"].map((id, i) => ({ id, rating: 1000 - i }));
    const rows = swissStandings(players, [round(["P-R 1-0", "Q-S 1-0"]), round(["S-P 1/2-1/2", "R-Q 1/2-1/2"])]);
    expect(table(rows)).toEqual(["P 1.5 (1)", "Q 1.5 (1)", "R 0.5 (3)", "S 0.5 (3)"]);
    expect(rows.map((r) => [r.modifiedMedian, r.solkoff, r.cumulative, r.opponentsCumulative, r.resultAmongTied])).toEqual([
      [0.5, 1, 2.5, 1, null],
      [0.5, 1, 2.5, 1, null],
      [1.5, 3, 0.5, 5, null],
      [1.5, 3, 0.5, 5, null],
    ]);
  });
});

describe("rounds without a game", () => {
  // Five players, two rounds, worked by hand.
  //   Round 1: A beat B. D did not turn up against C. E had the bye.
  //   Round 2: A drew C. E beat B. D had gone home.
  const history = [round(["A-B 1-0", "C-D +/-"], ["E"]), round(["A-C 1/2-1/2", "B-E 0-1"])];
  const rows = swissStandings(room(5), history);

  it("gives a point for a bye and for a forfeit win, and counts neither as a game", () => {
    expect(row(rows, "E")).toMatchObject({ points: 2, played: 1, wins: 1, byes: 1 });
    expect(row(rows, "C")).toMatchObject({ points: 1.5, played: 1, draws: 1, forfeitWins: 1 });
    expect(row(rows, "D")).toMatchObject({ points: 0, played: 0, forfeitLosses: 1 });
    expect(row(rows, "E").rounds[0]).toEqual({ round: 1, outcome: "bye", opponent: null, colour: null });
    expect(row(rows, "C").rounds[0]).toEqual({ round: 1, outcome: "forfeit-win", opponent: "D", colour: "white" });
    expect(row(rows, "D").rounds).toEqual([
      { round: 1, outcome: "forfeit-loss", opponent: "C", colour: "black" },
      { round: 2, outcome: "absent", opponent: null, colour: null },
    ]);
  });


  it("counts unplayed rounds in the tiebreaks as US Chess rule 34E says", () => {
    // Points: E 2, A 1.5, C 1.5, B 0, D 0. Two rounds, so half the most possible is 1.
    // Opponents' scores, adjusted (34E1): a game counts its result, a round without one a half.
    //   A 1 + 0.5 = 1.5; B 0 + 0 = 0; C 0.5 (the forfeit win) + 0.5 = 1; D 0.5 (the forfeit loss)
    //   + 0.5 (absent) = 1; E 0.5 (the bye) + 1 = 1.5.
    // Each player's own entries count a round without a game as an opponent who scored 0:
    //   A met B and C:        0, 1:   Solkoff 1,   Median leaves out the lowest: 1
    //   B met A and E:        1.5, 1.5: Solkoff 3, Median leaves out the highest: 1.5
    //   C: forfeit win, met A: 0, 1.5: Solkoff 1.5, Median leaves out the lowest: 1.5
    //   D: forfeit loss, absent: 0, 0: 0 and 0
    //   E: bye, met B:        0, 0:   0 and 0
    // Cumulative (34E3), less a point for each unplayed round that scored one:
    //   A 1, 1.5 (2.5); B 0; C 1, 1.5 (2.5) less 1: 1.5; D 0; E 1, 2 (3) less 1: 2.
    // E first on points; C ahead of A on Median (1.5 to 1); B above D on Median.
    expect(rows.map((r) => [r.id, r.points, r.modifiedMedian, r.solkoff, r.cumulative, r.opponentsCumulative])).toEqual([
      ["E", 2, 0, 0, 2, 0],
      ["C", 1.5, 1.5, 1.5, 1.5, 2.5],
      ["A", 1.5, 1, 1, 2.5, 1.5],
      ["B", 0, 1.5, 3, 0, 4.5],
      ["D", 0, 0, 0, 0, 0],
    ]);
    expect(rows.map((r) => r.place)).toEqual([1, 2, 3, 4, 5]);
  });

  it("reads a forfeit by White and a double forfeit", () => {
    const rows2 = swissStandings(room(4), [round(["A-B -/+", "C-D -/-"])]);
    expect(row(rows2, "A").rounds[0]!.outcome).toBe("forfeit-loss");
    expect(row(rows2, "B").rounds[0]!.outcome).toBe("forfeit-win");
    expect(row(rows2, "C").rounds[0]!.outcome).toBe("forfeit-loss");
    expect(row(rows2, "D").rounds[0]!.outcome).toBe("forfeit-loss");
    expect(table(rows2)).toEqual(["B 1 (1)", "A 0 (2)", "C 0 (2)", "D 0 (2)"]);
  });
});

describe("a night in progress", () => {
  it("has everyone level on nothing before the first round, listed by rating and then by id", () => {
    const players: SwissPlayer[] = [
      { id: "kit", rating: 400 },
      { id: "top", rating: 1500 },
      { id: "ann", rating: 400 },
      { id: "bob", rating: 400 },
    ];
    const rows = swissStandings(players, []);
    expect(table(rows)).toEqual(["top 0 (1)", "ann 0 (1)", "bob 0 (1)", "kit 0 (1)"]);
    expect(rows[0]).toMatchObject({ played: 0, modifiedMedian: 0, solkoff: 0, cumulative: 0, rounds: [] });
  });

  it("counts a game with no result yet for nothing, so the table can be shown mid-round", () => {
    const rows = swissStandings(room(4), [round(["A-C 1-0", "D-B 0-1"]), round(["B-A 1/2-1/2", "C-D"])]);
    expect(row(rows, "C").rounds[1]).toEqual({ round: 2, outcome: "playing", opponent: "D", colour: "white" });
    // C and D each met one opponent on 1.5; the game between them adds nothing yet.
    expect(row(rows, "C")).toMatchObject({ points: 0, played: 1, solkoff: 1.5 });
    expect(row(rows, "D")).toMatchObject({ points: 0, played: 1, solkoff: 1.5 });
    expect(table(rows)).toEqual(["A 1.5 (1)", "B 1.5 (1)", "C 0 (3)", "D 0 (3)"]);
  });

  it("keeps a standing for a player who has left", () => {
    const players = room(4).map((p) => (p.id === "B" ? { ...p, out: true } : p));
    const rows = swissStandings(players, [round(["A-C 1-0", "D-B 0-1"])]);
    expect(row(rows, "B")).toMatchObject({ points: 1, place: 1 });
  });

  it("does not change the list it was given", () => {
    const players = [
      { id: "low", rating: 500 },
      { id: "high", rating: 1500 },
    ];
    swissStandings(players, []);
    expect(players.map((p) => p.id)).toEqual(["low", "high"]);
  });
});

describe("a full night paired by pairSwissRound", () => {
  it("adds up: a point per board per round, places in order, the unbeaten top seed first", () => {
    const players = room(9);
    const history: SwissRound[] = [];
    for (let r = 1; r <= 5; r++) {
      const p = pairSwissRound(players, history, { totalRounds: 5 });
      history.push({
        games: p.boards.map(({ white, black }) => ({ white, black, result: white < black ? "1-0" : "0-1" })),
        byes: p.bye === null ? [] : [p.bye],
      });
    }
    const rows = swissStandings(players, history);
    // Four boards and a bye each round: five points a round, twenty-five in all.
    expect(rows.reduce((sum, r) => sum + r.points, 0)).toBe(25);
    expect(rows[0]).toMatchObject({ id: "A", points: 5, place: 1, wins: 5 });
    expect(rows.map((r) => r.points)).toEqual([...rows.map((r) => r.points)].sort((a, b) => b - a));
    expect(rows.map((r) => r.place)).toEqual([...rows.map((r) => r.place)].sort((a, b) => a - b));
    expect(rows.reduce((sum, r) => sum + r.byes, 0)).toBe(5);
    expect(Math.max(...rows.map((r) => r.byes))).toBe(1);
  });
});

describe("swissSeasonPoints", () => {
  const history = [round(["A-B 1-0", "C-D +/-"], ["E"]), round(["A-C 1/2-1/2", "B-E 0-1"])];
  const rows = swissStandings(room(5), history);

  it("gives 10 for a win, 6 for a draw and 2 for a loss, every game", () => {
    expect(swissSeasonPoints(row(rows, "A"))).toBe(16); // a win and a draw
    expect(swissSeasonPoints(row(rows, "B"))).toBe(4); // two losses: showing up still counts
  });

  it("gives a first bye what a win earns, and a forfeit win what a win earns", () => {
    expect(swissSeasonPoints(row(rows, "E"))).toBe(20); // the bye (10) and a win (10)
    expect(swissSeasonPoints(row(rows, "C"))).toBe(16); // the forfeit win (10) and a draw (6)
  });

  it("gives nothing for a game the player did not turn up to, or a round they were not there for", () => {
    expect(swissSeasonPoints(row(rows, "D"))).toBe(0);
  });

  it("takes other points per game", () => {
    expect(swissSeasonPoints(row(rows, "A"), { win: 3, draw: 1, loss: 0 })).toBe(4);
    expect(swissSeasonPoints(row(rows, "E"), { win: 3, draw: 1, loss: 0 })).toBe(6);
  });
});

describe("byes: the first of a night scores as a win, a second scores nothing", () => {
  it("gives everyone in a room of five one bye over five rounds, each worth a point and a win's season points", () => {
    // The organizer's example. Every game is drawn, so the only difference a bye could make shows.
    const history: SwissRound[] = [];
    for (let n = 0; n < 5; n += 1) {
      const { boards, bye } = pairSwissRound(room(5), history, { totalRounds: 5 });
      history.push({
        games: boards.map(({ white, black }) => ({ white, black, result: "1/2-1/2" as const })),
        byes: bye === null ? [] : [bye],
      });
    }
    const results = swissNightResults(room(5), history);
    expect(results.map((r) => r.byes)).toEqual([1, 1, 1, 1, 1]);
    // Four draws (2 points, 24 season points) and the bye (1 point, 10 season points).
    expect(results.map((r) => [r.points, r.seasonPoints])).toEqual(Array.from({ length: 5 }, () => [3, 34]));
  });

  it("scores nothing for a second bye, on the night or in the season", () => {
    // Three players, three rounds, and C sits out twice.
    const history = [round(["A-B 1-0"], ["C"]), round(["B-A 1-0"], ["C"])];
    const c = swissStandings(room(3), history).find((r) => r.id === "C")!;
    expect(c).toMatchObject({ byes: 2, points: 1 });
    expect(swissSeasonPoints(c)).toBe(10);
    expect(swissPoints(history)).toMatchObject({ C: 1 });
    expect(swissPoints([round(["A-B 1-0"], ["C"])])).toMatchObject({ C: 1 });
  });

  it("does not count a requested bye when it tells a first bye from a second", () => {
    // C asks to sit round 1 out, and the odd room then gives C the bye in round 2: C's first odd-room
    // bye, a point and a win's season points, beside nothing at all for the one asked for.
    const asked: SwissRound[] = [{ ...round(["A-B 1-0"]), requestedByes: ["C"] }, round(["B-A 1-0"], ["C"])];
    // The same two the other way round.
    const given: SwissRound[] = [round(["A-B 1-0"], ["C"]), { ...round(["B-A 1-0"]), requestedByes: ["C"] }];
    for (const history of [asked, given]) {
      const c = swissStandings(room(3), history).find((r) => r.id === "C")!;
      expect(c).toMatchObject({ byes: 1, requestedByes: 1, points: 1 });
      expect(swissSeasonPoints(c)).toBe(10);
      expect(swissPoints(history)).toMatchObject({ C: 1 });
    }
  });


  it("counts a first and a second bye alike in the tiebreaks, except what Cumulative takes back (34E1, 34E3)", () => {
    // C has the bye in rounds 1 and 2 and loses to A in round 3, when B has the bye. Worked by hand:
    //   adjusted scores: A 1 + 0 + 1 = 2; B 0 + 1 + 0.5 (the bye) = 1.5; C 0.5 + 0.5 (both byes) + 0 = 1.
    //   A met B twice (1.5, 1.5) and C (1): Solkoff 4, Median leaves out C's 1: 3.
    //   B met A twice (2, 2), and the bye is a 0: Solkoff 4, Median leaves out the 0: 4.
    //   C: the two byes are 0s, and met A (2): Solkoff 2, Median (a minus score) leaves out A's 2: 0.
    //   Cumulative: A 1, 1, 2 (4). B 0, 1, 2 (3) less the bye's point: 2. C 1, 1, 1 (3) less the
    //   first bye's point, and nothing for the second, which scored nothing: 2.
    // A and B are level on points, and B is ahead on Median, so B is first.
    const history = [round(["A-B 1-0"], ["C"]), round(["B-A 1-0"], ["C"]), round(["A-C 1-0"], ["B"])];
    expect(swissStandings(room(3), history).map((r) => [r.id, r.place, r.points, r.modifiedMedian, r.solkoff, r.cumulative])).toEqual([
      ["B", 1, 2, 4, 4, 2],
      ["A", 2, 2, 3, 4, 4],
      ["C", 3, 1, 0, 2, 2],
    ]);
  });
});

describe("a no-show counts as a bye: the first free round of a night scores, any other not", () => {
  // Three players. A beats B in round 1; round 2 C does not come against A (+/-), and B has the bye.
  it("scores an opponent who did not come as a first bye: a win, a point and a win's season points", () => {
    const history = [round(["A-B 1-0"], ["C"]), round(["A-C +/-"], ["B"])];
    const a = row(swissStandings(room(3), history), "A");
    expect(a).toMatchObject({ points: 2, wins: 1, forfeitWins: 1, byes: 0 });
    expect(swissSeasonPoints(a)).toBe(20);
    expect(swissPoints(history)).toMatchObject({ A: 2, B: 1, C: 1 });
  });

  it("scores nothing for a no-show after the player's odd-room bye, and nothing for a bye after a no-show", () => {
    // C has the bye in round 1, then B does not come against C in round 2.
    const byeFirst = [round(["A-B 1-0"], ["C"]), round(["C-B +/-"], ["A"])];
    const c = row(swissStandings(room(3), byeFirst), "C");
    expect(c).toMatchObject({ points: 1, byes: 1, forfeitWins: 1 });
    expect(swissSeasonPoints(c)).toBe(10);
    expect(swissPoints(byeFirst).C).toBe(1);
    // The other way round: stood up in round 1, then the odd-room bye in round 2.
    const noShowFirst = [round(["C-B +/-"], ["A"]), round(["A-B 1-0"], ["C"])];
    const c2 = row(swissStandings(room(3), noShowFirst), "C");
    expect(c2).toMatchObject({ points: 1, byes: 1, forfeitWins: 1 });
    expect(swissSeasonPoints(c2)).toBe(10);
  });

  it("gives the player who did not come nothing, as an absence, and a double no-show nobody anything", () => {
    const history = [round(["A-B -/+", "C-D -/-"])];
    const rows = swissStandings(room(4), history);
    expect(row(rows, "A")).toMatchObject({ points: 0, forfeitLosses: 1, losses: 0, played: 0 });
    expect(row(rows, "B")).toMatchObject({ points: 1, forfeitWins: 1 });
    expect([row(rows, "C").points, row(rows, "D").points]).toEqual([0, 0]);
    expect(swissSeasonPoints(row(rows, "A"))).toBe(0);
  });

  it("does not count a requested bye: a no-show after one still scores as a win", () => {
    const history: SwissRound[] = [{ ...round(["A-B 1-0"]), requestedByes: ["C"] }, round(["C-A +/-"], ["B"])];
    expect(row(swissStandings(room(3), history), "C")).toMatchObject({ points: 1, forfeitWins: 1 });
  });
});

describe("swissNightResults", () => {
  it("gives the hand-worked six-player night its places and season points", () => {
    const history = [
      round(["A-D 1-0", "E-B 0-1", "C-F 1-0"]),
      round(["B-A 0-1", "D-C 0-1", "F-E 0-1"]),
      round(["A-C 1-0", "F-B 0-1", "E-D 0-1"]),
    ];
    const results = swissNightResults(room(6), history);
    expect(results.map((r) => [r.id, r.place, r.points, r.seasonPoints])).toEqual([
      ["A", 1, 3, 30],
      ["C", 2, 2, 22],
      ["B", 3, 2, 22],
      ["D", 4, 1, 14],
      ["E", 5, 1, 14],
      ["F", 6, 0, 6],
    ]);
    expect(results[0]).toEqual({
      id: "A",
      place: 1,
      points: 3,
      played: 3,
      wins: 3,
      draws: 0,
      losses: 0,
      byes: 0,
      requestedByes: 0,
      forfeitWins: 0,
      forfeitLosses: 0,
      seasonPoints: 30,
    });
  });

  it("leaves out a player who never came, and keeps everyone else's place", () => {
    // C did not turn up for round 1, so D won by forfeit, and C was not there for round 2.
    const history = [round(["A-B 1-0", "C-D -/+"]), round(["A-D 1-0"], ["B"])];
    const results = swissNightResults(room(4), history);
    // B (a loss and the bye) and D (a forfeit win and a loss) have a point each, exactly half of two
    // rounds, so Modified Median leaves out both of each one's entries (A's 2, and a 0 for the round
    // without a game): 0 each. Solkoff: 2 each. Cumulative (34E3): D 1, 1 (2) less the forfeit win's
    // point: 1. B 0, 1 (1) less the bye's point: 0. D scored first, so D is second and B third.
    expect(results.map((r) => [r.id, r.place, r.points, r.seasonPoints])).toEqual([
      ["A", 1, 2, 20],
      ["D", 2, 1, 12],
      // B's first bye of the night now earns a win's 10 season points, not a draw's 6.
      ["B", 3, 1, 12],
    ]);
    expect(results.find((r) => r.id === "D")).toMatchObject({ played: 1, forfeitWins: 1, losses: 1 });
    expect(swissStandings(room(4), history).find((r) => r.id === "C")).toMatchObject({ points: 0, forfeitLosses: 1 });
  });

  it("scores the season by the points it is given", () => {
    const results = swissNightResults(room(2), [round(["A-B 1/2-1/2"])], { win: 3, draw: 1, loss: 0 });
    expect(results.map((r) => [r.id, r.place, r.seasonPoints])).toEqual([
      ["A", 1, 1],
      ["B", 1, 1],
    ]);
  });
});

describe("requested byes", () => {
  // Five players, three rounds, worked by hand. C asked to sit round 1 out; E and then D had the
  // odd-room bye.
  //   Round 1: A beat D, B beat E, C sat out by request.
  //   Round 2: A beat B, C beat D, E had the bye.
  //   Round 3: C beat A, B drew E, D had the bye.
  // Points: A 2, C 2 (two wins; the requested bye is worth nothing), B 1.5, E 1.5, D 1.
  const history: SwissRound[] = [
    { ...round(["A-D 1-0", "B-E 1-0"]), requestedByes: ["C"] },
    round(["A-B 1-0", "C-D 1-0"], ["E"]),
    round(["C-A 1-0", "B-E 1/2-1/2"], ["D"]),
  ];
  const rows = swissStandings(room(5), history);

  it("scores a requested bye nothing and says which round it was", () => {
    expect(row(rows, "C")).toMatchObject({ points: 2, played: 2, wins: 2, byes: 0, requestedByes: 1 });
    expect(row(rows, "C").rounds[0]).toEqual({ round: 1, outcome: "requested-bye", opponent: null, colour: null });
    expect(row(rows, "E")).toMatchObject({ byes: 1, requestedByes: 0 });
  });

  it("counts it in the tiebreaks as any round without a game, as US Chess rule 34E says", () => {
    // Adjusted scores (34E1): a game counts its result, and every round without one a half, the
    // requested bye and the odd-room byes alike: A 2, B 1.5, C 0.5 + 1 + 1 = 2.5,
    // D 0 + 0 + 0.5 = 0.5, E 0 + 0.5 + 0.5 = 1. Three rounds, so half the most possible is 1.5.
    //   A met D, B, C:          0.5, 1.5, 2.5: Solkoff 4.5, Median leaves out D's 0.5:   4
    //   C sat out, met D and A: 0, 0.5, 2:     Solkoff 2.5, Median leaves out the 0:     2.5
    //   E met B, had the bye, met B: 1.5, 0, 1.5: Solkoff 3, on half, so both ends out: 1.5
    //   B met E, A, E:          1, 2, 1:       Solkoff 4,   on half, so both ends out:   1
    //   D met A and C, had the bye: 2, 2.5, 0: Solkoff 4.5, Median leaves out C's 2.5:  2
    // A and C are level on 2; A is ahead on Median. E and B are level on 1.5; E is ahead on Median.
    expect(rows.map((r) => [r.id, r.points, r.modifiedMedian, r.solkoff, r.place])).toEqual([
      ["A", 2, 4, 4.5, 1],
      ["C", 2, 2.5, 2.5, 2],
      ["E", 1.5, 1.5, 3, 3],
      ["B", 1.5, 1, 4, 4],
      ["D", 1, 2, 4.5, 5],
    ]);
    // Cumulative takes out what each round without a game scored: nothing for C's requested bye
    // (0, 1, 2: 3), a point for E's bye (0, 1, 1.5 less 1: 1.5) and D's (0, 0, 1 less 1: 0).
    expect(rows.map((r) => r.cumulative)).toEqual([5, 3, 1.5, 3.5, 0]);
  });

  it("earns no season points, so sitting out never pays more than playing and losing", () => {
    expect(swissSeasonPoints(row(rows, "C"))).toBe(20);
    // Had C played round 1 and lost, it would have earned 2 more.
    expect(swissSeasonPoints({ ...row(rows, "C"), requestedByes: 0, losses: 1 })).toBe(22);
  });

  it("puts a player who took part on the night's table, with nothing for the round they sat out", () => {
    const results = swissNightResults(room(5), history);
    expect(results.map((r) => [r.id, r.place, r.points, r.seasonPoints])).toEqual([
      ["A", 1, 2, 22],
      ["C", 2, 2, 20],
      // E's and D's odd-room byes are each their first of the night, so each earns a win's 10
      // season points, not a draw's 6. C's requested bye still earns nothing.
      ["E", 3, 1.5, 18],
      ["B", 4, 1.5, 18],
      ["D", 5, 1, 14],
    ]);
    expect(results[1]).toMatchObject({ id: "C", requestedByes: 1, byes: 0, played: 2 });
  });

  it("gives no line to a player whose only round was a requested bye", () => {
    // C asked to sit round 1 out, then went home before round 2.
    const players = room(3).map((p) => (p.id === "C" ? { ...p, out: true } : p));
    const short: SwissRound[] = [{ ...round(["A-B 1-0"]), requestedByes: ["C"] }, round(["B-A 1/2-1/2"])];
    expect(swissNightResults(players, short).map((r) => r.id)).toEqual(["A", "B"]);
    expect(row(swissStandings(players, short), "C")).toMatchObject({ points: 0, requestedByes: 1, played: 0 });
  });
});

describe("rounds without a game in the tiebreaks, by US Chess rule 34E", () => {
  it("counts a bye as a half for the opponents and a zero for the player", () => {
    // Three players, three rounds, each with the odd-room bye once.
    //   Round 1: A beat B, C had the bye.  Round 2: A beat C, B had the bye.  Round 3: B beat C, A had the bye.
    // Points: A 3, B 2, C 1. Adjusted scores (34E1), the bye a half whatever it scored:
    // A 1 + 1 + 0.5 = 2.5, B 0 + 0.5 + 1 = 1.5, C 0.5 + 0 + 0 = 0.5.
    //   A: B 1.5, C 0.5 and the bye's 0: Solkoff 2, Median (a plus score) leaves out the 0: 2.
    //   B: A 2.5, the bye's 0 and C 0.5: Solkoff 3, Median leaves out the 0: 3.
    //   C: the bye's 0, A 2.5 and B 1.5: Solkoff 4, Median (a minus score) leaves out A's 2.5: 1.5.
    // Cumulative takes the bye's point back out: A 1, 2, 3 (6) less 1: 5. B 0, 1, 2 (3) less 1: 2.
    // C 1, 1, 1 (3) less 1: 2.
    const rows = swissStandings(room(3), [round(["A-B 1-0"], ["C"]), round(["A-C 1-0"], ["B"]), round(["B-C 1-0"], ["A"])]);
    expect(rows.map((r) => [r.id, r.points, r.modifiedMedian, r.solkoff, r.cumulative])).toEqual([
      ["A", 3, 2, 2, 5],
      ["B", 2, 3, 3, 2],
      ["C", 1, 1.5, 4, 2],
    ]);
  });

  it("ranks a player with a bye below an equal one without on Solkoff, though Median drops the bye", () => {
    // Five players, two rounds.
    //   Round 1: A beat B, C drew D, E had the bye.  Round 2: A beat C, E beat D, B had the bye.
    // Points: A 2, E 2, B 1, C 0.5, D 0.5. Adjusted: B 0 + 0.5 = 0.5, C 0.5 + 0 = 0.5, D 0.5 + 0 = 0.5.
    //   A met B and C (0.5, 0.5): Solkoff 1, Median leaves out one: 0.5.
    //   E: the bye's 0, and met D (0.5): Solkoff 0.5, Median leaves out the 0: 0.5.
    // Level on Median; A is ahead on Solkoff, one opponent to E's none.
    // B is on 1, exactly half of two rounds, so Median leaves out both ends of A's 2 (B's
    // opponent is A, adjusted 2) and the bye's 0: nothing left, 0. Solkoff 2.
    const rows = swissStandings(room(5), [round(["A-B 1-0", "C-D 1/2-1/2"], ["E"]), round(["A-C 1-0", "E-D 1-0"], ["B"])]);
    expect(rows.map((r) => [r.id, r.points, r.modifiedMedian, r.solkoff, r.place])).toEqual([
      ["A", 2, 0.5, 1, 1],
      ["E", 2, 0.5, 0.5, 2],
      ["B", 1, 0, 2, 3],
      ["C", 0.5, 0.5, 2.5, 4],
      ["D", 0.5, 0.5, 2, 5],
    ]);
  });

  it("leaves out two at each end of Modified Median from nine rounds", () => {
    // A and B draw every game, so each is on exactly half and every entry is the other's score.
    const draws = (n: number) => Array.from({ length: n }, () => round(["A-B 1/2-1/2"]));
    // Eight rounds: eight entries of 4, one left out at each end.
    expect(row(swissStandings(room(2), draws(8)), "A")).toMatchObject({ points: 4, modifiedMedian: 24, solkoff: 32 });
    // Nine rounds: nine entries of 4.5, two left out at each end.
    expect(row(swissStandings(room(2), draws(9)), "A")).toMatchObject({ points: 4.5, modifiedMedian: 22.5, solkoff: 40.5 });
  });

  it("counts a requested bye and the rounds after a player goes home as halves for the opponents", () => {
    // Four players, three rounds. C asks to sit round 2 out and then goes home before round 3.
    //   Round 1: A beat C; B drew D.
    //   Round 2: C sat out by request; A beat B; D had the odd-room bye.
    //   Round 3: C not there; A drew D; B had the odd-room bye.
    // Points: A 2.5, D 2, B 1.5, C 0. Adjusted: C 0 + 0.5 + 0.5 = 1, B 0.5 + 0 + 0.5 = 1,
    // D 0.5 + 0.5 + 0.5 = 1.5.
    //   A met C 1, B 1, D 1.5: Solkoff 3.5, Median leaves out a 1: 2.5.
    //   C met A 2.5, then two 0s: Solkoff 2.5, Median (a minus score) leaves out A's 2.5: 0.
    const rows = swissStandings(room(4), [
      round(["A-C 1-0", "B-D 1/2-1/2"]),
      { ...round(["A-B 1-0"], ["D"]), requestedByes: ["C"] },
      round(["A-D 1/2-1/2"], ["B"]),
    ]);
    expect(row(rows, "A")).toMatchObject({ points: 2.5, modifiedMedian: 2.5, solkoff: 3.5 });
    expect(row(rows, "C")).toMatchObject({ points: 0, requestedByes: 1, modifiedMedian: 0, solkoff: 2.5, cumulative: 0 });
  });

  it("counts a double forfeit as a half for each player's opponents and a zero for each player", () => {
    // Two rounds. Round 1: neither C nor D turned up; A beat B. Round 2: A beat C; D beat B.
    // Points: A 2, D 1, B 0, C 0. Adjusted: C 0.5 + 0 = 0.5, D 0.5 + 1 = 1.5, B 0.
    //   A met B 0 and C 0.5: Solkoff 0.5, Median leaves out B's 0: 0.5.
    //   C: the forfeit's 0 and A 2: Solkoff 2, Median leaves out A's 2: 0.
    //   D: the forfeit's 0 and B 0: Solkoff 0; D is on half, so Median leaves out both: 0.
    //   A forfeit loss scored nothing, so Cumulative takes nothing out: D 0, 1 (1).
    const rows = swissStandings(room(4), [round(["A-B 1-0", "C-D -/-"]), round(["A-C 1-0", "D-B 1-0"])]);
    expect(row(rows, "A")).toMatchObject({ points: 2, modifiedMedian: 0.5, solkoff: 0.5 });
    expect(row(rows, "C")).toMatchObject({ points: 0, modifiedMedian: 0, solkoff: 2, cumulative: 0 });
    expect(row(rows, "D")).toMatchObject({ points: 1, modifiedMedian: 0, solkoff: 0, cumulative: 1 });
  });
});
