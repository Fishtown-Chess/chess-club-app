import {
  cardResult,
  gameShown,
  isPlayerId,
  mayReadRating,
  percentOf,
  playerPath,
  ratingNote,
  recordOf,
  seasonPathFor,
  seasonPlace,
  shownTo,
  type CardGame,
  type PlayerCard,
  type RecordGame,
} from "./card";

const ANA = "15000000-0000-4000-8000-000000000001";

describe("the record", () => {
  const games: RecordGame[] = [
    { colour: "white", opponent: "bo", result: "1-0", change: 14 },
    { colour: "white", opponent: "cy", result: "0-1", change: -9 },
    { colour: "white", opponent: "di", result: "1/2-1/2", change: 1 },
    { colour: "black", opponent: "bo", result: "0-1", change: 12 },
    { colour: "black", opponent: "cy", result: "1/2-1/2", change: -3 },
    // A tiebreak or casual game, played to a result and not rated.
    { colour: "black", opponent: "di", result: "1-0", change: null },
    // The bye, a bye asked for, the opponent didn't come, and two absences.
    { colour: "white", opponent: null, result: "+/-", change: null },
    { colour: "white", opponent: null, result: "1/2-1/2", change: null },
    { colour: "black", opponent: "eve", result: "-/+", change: null },
    { colour: "white", opponent: "eve", result: "-/+", change: null },
    { colour: "black", opponent: "eve", result: "-/-", change: null },
  ];

  it("counts games played to a result by colour, with each one's rating change added up", () => {
    const record = recordOf(games);
    expect(record.white).toEqual({ games: 3, wins: 1, draws: 1, losses: 1, change: 6 });
    expect(record.black).toEqual({ games: 3, wins: 1, draws: 1, losses: 1, change: 9 });
  });

  it("has a total that is White and Black added together, so the columns always sum", () => {
    const { total, white, black } = recordOf(games);
    expect(total).toEqual({ games: 6, wins: 2, draws: 2, losses: 2, change: 15 });
    expect(total.wins + total.draws + total.losses).toBe(total.games);
    for (const key of ["games", "wins", "draws", "losses", "change"] as const) expect(total[key]).toBe(white[key] + black[key]);
  });

  it("counts byes and forfeits apart, as they are not games and move no rating", () => {
    expect(recordOf(games)).toMatchObject({ byes: 2, opponentAbsent: 1, absent: 2 });
  });

  it("is all noughts with no games", () => {
    expect(recordOf([])).toEqual({
      total: { games: 0, wins: 0, draws: 0, losses: 0, change: 0 },
      white: { games: 0, wins: 0, draws: 0, losses: 0, change: 0 },
      black: { games: 0, wins: 0, draws: 0, losses: 0, change: 0 },
      byes: 0,
      opponentAbsent: 0,
      absent: 0,
    });
  });

  it("writes a share of the games as a whole percent, and none for a column with no games", () => {
    expect(percentOf(110, 222)).toBe("50%");
    expect(percentOf(4, 222)).toBe("2%");
    expect(percentOf(0, 0)).toBeNull();
  });
});

describe("a season's place", () => {
  const line = (points: number, nightsPlayed = 3) => ({ points, nightsPlayed });

  it("is one more than how many have more points, so players level share a place", () => {
    expect(seasonPlace(line(36), [50, 36, 36, 20].map((points) => line(points)))).toBe(2);
    expect(seasonPlace(line(50), [line(50), line(36)])).toBe(1);
    expect(seasonPlace(line(20), [50, 36, 36, 20].map((points) => line(points)))).toBe(4);
  });

  it("puts the more meetups played first between players level on points, as the trophies go", () => {
    expect(seasonPlace(line(36, 3), [line(50, 3), line(36, 2), line(36, 3)])).toBe(2);
    expect(seasonPlace(line(36, 2), [line(50, 3), line(36, 2), line(36, 3)])).toBe(3);
  });
});

describe("who may see a hidden rating", () => {
  const card: PlayerCard = {
    player: { userId: ANA, displayName: "Ana", removed: false },
    ratingHidden: true,
    rating: { rating: 1238, gamesPlayed: 12, provisional: false },
    nights: [{ night: { id: "e1", name: "Night 1", startsAt: "2026-11-13T00:00:00Z" }, rating: 1238 }],
    record: recordOf([{ colour: "white", opponent: "bo", result: "1-0", change: 14 }]),
    seasons: [],
    gameCount: 1,
  };

  it("is the player, and staff, and nobody else", () => {
    expect(mayReadRating(card, { userId: ANA, staff: false })).toBe(true);
    expect(mayReadRating(card, { userId: "someone", staff: true })).toBe(true);
    expect(mayReadRating(card, { userId: "someone", staff: false })).toBe(false);
    expect(mayReadRating({ ...card, ratingHidden: false }, { userId: "someone", staff: false })).toBe(true);
  });

  it("takes the number, the line and every change off the card in one place, and keeps the games", () => {
    const shown = shownTo(card, { userId: "someone", staff: false });
    expect(shown).toMatchObject({ hidden: true, rating: null, nights: [], gameCount: 1 });
    expect(shown.record.total).toEqual({ games: 1, wins: 1, draws: 0, losses: 0, change: 0 });
    expect(shown.record.white.change).toBe(0);
    expect(shownTo(card, { userId: ANA, staff: false })).toEqual({ ...card, hidden: false });
  });

  it("takes each game's change off too", () => {
    const game = { rating: { before: 1200, after: 1214 } } as CardGame;
    expect(gameShown(game, true).rating).toBeNull();
    expect(gameShown(game, false)).toBe(game);
  });
});

describe("the words on the card", () => {
  it("says how many rated games the rating rests on, and whether it is settling, to the player and to anyone", () => {
    expect(ratingNote({ rating: 400, gamesPlayed: 0, provisional: true }, true)).toBe("No rated games yet. Your first game here sets it moving.");
    expect(ratingNote({ rating: 400, gamesPlayed: 0, provisional: true }, false)).toBe("No rated games yet.");
    expect(ratingNote({ rating: 520, gamesPlayed: 1, provisional: true }, true)).toBe("Still settling after 1 rated game, so each game moves it further for now.");
    expect(ratingNote({ rating: 520, gamesPlayed: 5, provisional: true }, false)).toBe("Still settling, from 5 rated games.");
    expect(ratingNote({ rating: 1238, gamesPlayed: 40, provisional: false }, false)).toBe("From 40 rated games.");
  });

  it("writes W, D or L with a word for a screen reader, and nothing of the kind for a bye or a forfeit", () => {
    const opponent = { userId: "bo", displayName: "Bo" };
    expect(cardResult({ result: "1-0", colour: "white", opponent })).toEqual({ letter: "W", words: "won" });
    expect(cardResult({ result: "1/2-1/2", colour: "black", opponent })).toEqual({ letter: "D", words: "drew" });
    expect(cardResult({ result: "1-0", colour: "black", opponent })).toEqual({ letter: "L", words: "lost" });
    expect(cardResult({ result: "+/-", colour: "white", opponent: null })).toBeNull();
    expect(cardResult({ result: "-/+", colour: "white", opponent })).toBeNull();
  });
});

describe("where a card is", () => {
  it("is /players/ and the player's id, and a season's table with their row marked", () => {
    expect(playerPath(ANA)).toBe(`/players/${ANA}`);
    expect(seasonPathFor("s1", ANA)).toBe(`/season/s1?player=${ANA}`);
  });

  it("takes only a player's id from an address", () => {
    expect(isPlayerId(ANA)).toBe(true);
    expect(isPlayerId("not-a-player")).toBe(false);
    expect(isPlayerId(`${ANA},white_id.neq.x`)).toBe(false);
  });
});
