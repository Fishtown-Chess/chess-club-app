import {
  byNight,
  dayRange,
  hasFilters,
  HISTORY_PAGE_SIZE,
  historySearch,
  historySummary,
  isDay,
  NO_FILTERS,
  outcomeOf,
  outcomeWords,
  pageCount,
  ratingChange,
  readHistoryQuery,
  type HistoryGame,
  type HistoryQuery,
} from "./history";

const game = (part: Partial<HistoryGame> = {}): HistoryGame => ({
  gameId: "g1",
  night: { id: "n1", name: "Swiss night 1", startsAt: "2026-11-13T00:00:00Z" },
  season: { id: "s1", name: "Season 1" },
  round: 1,
  colour: "white",
  opponent: { userId: "o", displayName: "Priya Raman" },
  result: "1-0",
  kind: "regular",
  rating: { before: 1000, after: 1012 },
  ...part,
});

describe("how a game went, from the player's side", () => {
  it.each([
    ["1-0", "white", "won", "Won"],
    ["1-0", "black", "lost", "Lost"],
    ["0-1", "white", "lost", "Lost"],
    ["0-1", "black", "won", "Won"],
    ["1/2-1/2", "white", "drew", "Drew"],
    ["1/2-1/2", "black", "drew", "Drew"],
    // A forfeit: `+/-` is a win for White that was not played for.
    ["+/-", "white", "forfeit-won", "Bye: the opponent didn't come"],
    ["+/-", "black", "forfeit-lost", "Not there"],
    ["-/+", "white", "forfeit-lost", "Not there"],
    ["-/+", "black", "forfeit-won", "Bye: the opponent didn't come"],
    ["-/-", "white", "neither-came", "Neither came"],
    ["-/-", "black", "neither-came", "Neither came"],
  ] as const)("%s with %s is %s: %j", (result, colour, outcome, words) => {
    expect(outcomeOf(game({ result, colour }))).toBe(outcome);
    expect(outcomeWords(game({ result, colour }))).toBe(words);
  });

  it("calls a game with nobody across the board the bye, though it is stored as a forfeit win", () => {
    const bye = game({ opponent: null, result: "+/-", rating: null });
    expect(outcomeOf(bye)).toBe("bye");
    expect(outcomeWords(bye)).toBe("Bye");
  });

  it("says when a game played to a result was not rated", () => {
    expect(outcomeWords(game({ kind: "casual", rating: null }))).toBe("Won, not rated");
    expect(outcomeWords(game({ kind: "tiebreak", result: "1/2-1/2", rating: null }))).toBe("Drew, not rated");
    // A forfeit is never rated, whatever its kind: the words for it already say why.
    expect(outcomeWords(game({ kind: "casual", result: "+/-", rating: null }))).toBe("Bye: the opponent didn't come");
  });

  it("works a rating change out from the rating before and after, and has none for a game that moved nothing", () => {
    expect(ratingChange(game({ rating: { before: 1000, after: 1012 } }))).toBe(12);
    expect(ratingChange(game({ rating: { before: 1000, after: 993 } }))).toBe(-7);
    expect(ratingChange(game({ rating: { before: 1000, after: 1000 } }))).toBe(0);
    expect(ratingChange(game({ rating: null }))).toBeNull();
  });

  it("groups the games by night, keeping the order they came in", () => {
    const night = (id: string) => ({ id, name: id, startsAt: "2026-11-13T00:00:00Z" });
    const grouped = byNight([
      game({ gameId: "g5", night: night("n2") }),
      game({ gameId: "g4", night: night("n2") }),
      game({ gameId: "g3", night: night("n1") }),
      game({ gameId: "g1", night: night("n1") }),
    ]);
    expect(grouped.map(({ night: n, games }) => [n.id, games.map((g) => g.gameId)])).toEqual([
      ["n2", ["g5", "g4"]],
      ["n1", ["g3", "g1"]],
    ]);
    expect(byNight([])).toEqual([]);
  });
});

describe("the filters and the page in the address", () => {
  const SEASON = "b0000000-0000-4000-8000-000000000001";
  const read = (search: string) => readHistoryQuery(new URLSearchParams(search));

  it("reads nothing as everything, from the newest", () => {
    expect(read("")).toEqual({ season: null, from: null, to: null, page: 1 });
  });

  it("reads a season, the days and the page", () => {
    expect(read(`?season=${SEASON}&from=2026-09-01&to=2026-11-30&page=3`)).toEqual({
      season: SEASON,
      from: "2026-09-01",
      to: "2026-11-30",
      page: 3,
    });
  });

  it.each([
    ["season=not-a-season", { season: null }],
    ["season=", { season: null }],
    // The database would refuse anything but a uuid, so nothing else gets that far.
    [`season=${SEASON}'%20or%201=1`, { season: null }],
    ["from=yesterday", { from: null }],
    ["from=2026-02-31", { from: null }],
    ["from=2026-13-01", { from: null }],
    ["to=2026-9-1", { to: null }],
    ["to=20260901", { to: null }],
    ["page=0", { page: 1 }],
    ["page=-2", { page: 1 }],
    ["page=two", { page: 1 }],
    ["page=2.5", { page: 1 }],
    ["page=1e3", { page: 1 }],
    ["page=", { page: 1 }],
    ["page=99999999999999999999", { page: 1 }],
  ])("leaves out what it cannot read: %s", (search, expected) => {
    expect(read(search)).toMatchObject(expected);
  });

  it("stops at a page far past any history", () => {
    expect(read("page=999999999").page).toBe(100_000);
    expect(read("page=100000").page).toBe(100_000);
    expect(read("page=4821").page).toBe(4821);
  });

  it("knows a real calendar day", () => {
    expect(["2026-11-14", "2028-02-29", "2026-01-01"].every(isDay)).toBe(true);
    expect(["2026-02-29", "2026-04-31", "2026-00-10", "14 November", ""].some(isDay)).toBe(false);
  });

  it("writes the address back, leaving out what is not set and the first page", () => {
    const none = new URLSearchParams();
    const query: HistoryQuery = { season: SEASON, from: "2026-09-01", to: null, page: 2 };
    expect(historySearch(none, query)).toBe(`?season=${SEASON}&from=2026-09-01&page=2`);
    expect(historySearch(none, { ...NO_FILTERS, page: 1 })).toBe("");
    expect(historySearch(none, { ...NO_FILTERS, page: 4 })).toBe("?page=4");
    expect(historySearch(none, { ...query, page: 1 })).toBe(`?season=${SEASON}&from=2026-09-01`);
  });

  it("takes out what was there and is no longer wanted, and keeps anything else the address held", () => {
    const before = new URLSearchParams(`?from=2026-09-01&to=2026-09-30&page=7&ref=door`);
    expect(historySearch(before, { season: null, from: null, to: "2026-10-31", page: 1 })).toBe("?to=2026-10-31&ref=door");
    // The address it was given is not changed.
    expect(before.get("page")).toBe("7");
  });

  it("reads back what it wrote", () => {
    const query: HistoryQuery = { season: SEASON, from: "2026-09-01", to: "2026-11-30", page: 12 };
    expect(read(historySearch(new URLSearchParams(), query))).toEqual(query);
  });

  it("knows whether anything narrows the games", () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, season: SEASON })).toBe(true);
    expect(hasFilters({ ...NO_FILTERS, from: "2026-09-01" })).toBe(true);
    expect(hasFilters({ ...NO_FILTERS, to: "2026-09-01" })).toBe(true);
  });
});

describe("the days as the database compares them", () => {
  it("asks for nothing when no day is set", () => {
    expect(dayRange(null, null)).toEqual({ from: null, before: null });
  });

  it("runs from the first moment of the first day to the first moment after the last, on the club's clock", () => {
    // Winter in Rookwood is five hours behind UTC.
    expect(dayRange("2026-11-19", "2026-11-19")).toEqual({ from: "2026-11-19T05:00:00.000Z", before: "2026-11-20T05:00:00.000Z" });
  });

  it("so a night that starts at 7 PM in Rookwood is on that day, though it is tomorrow in UTC", () => {
    const sevenPm = Date.parse("2026-11-20T00:00:00Z");
    const { from, before } = dayRange("2026-11-19", "2026-11-19");
    expect(sevenPm).toBeGreaterThanOrEqual(Date.parse(from!));
    expect(sevenPm).toBeLessThan(Date.parse(before!));
    // And not on the day after.
    expect(sevenPm).toBeLessThan(Date.parse(dayRange("2026-11-20", null).from!));
  });

  it("follows the clocks when they change", () => {
    // Summer time: four hours behind. The clocks go back on 1 November 2026, so that day is 25 hours long.
    expect(dayRange("2026-07-15", "2026-07-15")).toEqual({ from: "2026-07-15T04:00:00.000Z", before: "2026-07-16T04:00:00.000Z" });
    expect(dayRange("2026-11-01", "2026-11-01")).toEqual({ from: "2026-11-01T04:00:00.000Z", before: "2026-11-02T05:00:00.000Z" });
  });

  it("carries the day after the last over the end of a month and a year", () => {
    expect(dayRange(null, "2026-12-31").before).toBe("2027-01-01T05:00:00.000Z");
    expect(dayRange(null, "2028-02-28").before).toBe("2028-02-29T05:00:00.000Z");
  });
});

describe("the line above the list", () => {
  const all: HistoryQuery = { ...NO_FILTERS, page: 1 };
  const games = (count: number) => Array.from({ length: count }, (_, index) => game({ gameId: `g${index}` }));

  it("says what will turn up when there are no games yet", () => {
    expect(historySummary({ games: [], total: 0 }, all)).toBe("No games yet. Each one shows up here once its result is final.");
  });

  it("says nothing matches when the filters leave none, and what to try", () => {
    expect(historySummary({ games: [], total: 0 }, { ...all, season: "s" })).toBe("No games match. Try another season or other days.");
    expect(historySummary({ games: [], total: 0 }, { ...all, to: "2020-01-01" })).toBe("No games match. Try another season or other days.");
  });

  it("counts the games when they fit on one page", () => {
    expect(historySummary({ games: games(1), total: 1 }, all)).toBe("1 game.");
    expect(historySummary({ games: games(12), total: 12 }, all)).toBe("12 games.");
    expect(historySummary({ games: games(HISTORY_PAGE_SIZE), total: HISTORY_PAGE_SIZE }, all)).toBe("20 games.");
  });

  it("says which games these are when there are more pages", () => {
    expect(historySummary({ games: games(20), total: 137 }, all)).toBe("Games 1 to 20 of 137.");
    expect(historySummary({ games: games(20), total: 137 }, { ...all, page: 2 })).toBe("Games 21 to 40 of 137.");
    expect(historySummary({ games: games(17), total: 137 }, { ...all, page: 7 })).toBe("Games 121 to 137 of 137.");
  });

  it("says so when the address names a page past the last", () => {
    expect(historySummary({ games: [], total: 0 }, { ...all, page: 9 })).toBe("Nothing this far back.");
  });

  it("counts the pages, and never fewer than one", () => {
    expect([0, 1, 20, 21, 40, 137].map(pageCount)).toEqual([1, 1, 1, 2, 2, 7]);
  });
});
