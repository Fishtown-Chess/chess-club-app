import { clubDate } from "../events/events";
import { HISTORY_PAGE_SIZE, outcomeOf, pageCount, type HistoryGame, type HistoryQuery } from "../profile/history";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_SEASON_ID } from "./demo-night";
import { DEMO_LAST_SEASON_ID } from "./last-season";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses: the tests are not looking at "Fetching" on the screen. */
const demoOn = () => demoBackend(fakeStorage(), 0);

const ELLIE = "a0000000-0000-4000-8000-000000000020";
const ALL: HistoryQuery = { season: null, from: null, to: null, page: 1 };

/** Every page of a persona's history, strung together. */
async function everything(profiles: NonNullable<ReturnType<typeof demoOn>["profiles"]>, query: Omit<HistoryQuery, "page"> = ALL) {
  const first = await profiles.loadHistory({ ...query, page: 1 });
  const games = [...first.games];
  for (let page = 2; page <= pageCount(first.total); page++) games.push(...(await profiles.loadHistory({ ...query, page })).games);
  return { games, total: first.total, seasons: first.seasons };
}

describe("a player's game history in the demo", () => {
  it("has enough made-up games to page through: three pages for the demo's player", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const first = await profiles!.loadHistory(ALL);
    // Three nights this season and seven of last season's eight: fifty games.
    expect(first.total).toBe(50);
    expect(first.games).toHaveLength(HISTORY_PAGE_SIZE);
    expect(pageCount(first.total)).toBe(3);

    const second = await profiles!.loadHistory({ ...ALL, page: 2 });
    const last = await profiles!.loadHistory({ ...ALL, page: 3 });
    expect(second.games).toHaveLength(20);
    expect(last.games).toHaveLength(10);
    // The pages together are the whole history: no game twice, none missed.
    const ids = [...first.games, ...second.games, ...last.games].map((game) => game.gameId);
    expect(new Set(ids).size).toBe(50);
    // And the last one ends on her oldest game: round 1 of last season's first night.
    expect(last.games.at(-1)).toMatchObject({ night: { name: "Warm-up night 1" }, round: 1 });
  });

  it("answers a page past the last one as the database does: no games, and nothing to count", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    await expect(profiles!.loadHistory({ ...ALL, page: 4 })).resolves.toMatchObject({ games: [], total: 0 });
  });

  it("lists them newest first: by night, then by round", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const { games } = await everything(profiles!);
    for (let i = 0; i < games.length - 1; i++) {
      const [newer, older] = [games[i]!, games[i + 1]!];
      const gap = Date.parse(newer.night.startsAt) - Date.parse(older.night.startsAt);
      expect(gap).toBeGreaterThanOrEqual(0);
      if (gap === 0) expect(newer.round).toBeGreaterThan(older.round);
    }
    expect(games[0]!.night.name).toBe("Swiss night 3");
  });

  it("has two seasons to narrow by, and each holds its own nights", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const all = await everything(profiles!);
    expect(all.seasons).toEqual([
      { id: DEMO_SEASON_ID, name: "Season 1" },
      { id: DEMO_LAST_SEASON_ID, name: "Warm-up season" },
    ]);

    const thisSeason = await everything(profiles!, { ...ALL, season: DEMO_SEASON_ID });
    expect(thisSeason.total).toBe(15);
    expect(new Set(thisSeason.games.map((game) => game.night.name))).toEqual(new Set(["Swiss night 1", "Swiss night 2", "Swiss night 3"]));
    expect(thisSeason.games.every((game) => game.season?.name === "Season 1")).toBe(true);

    const lastSeason = await everything(profiles!, { ...ALL, season: DEMO_LAST_SEASON_ID });
    expect(lastSeason.total).toBe(35);
    // She was away for its third night.
    expect(new Set(lastSeason.games.map((game) => game.night.name))).toEqual(
      new Set([1, 2, 4, 5, 6, 7, 8].map((n) => `Warm-up night ${n}`)),
    );
    expect(lastSeason.games.every((game) => game.season?.name === "Warm-up season")).toBe(true);
    expect(thisSeason.total + lastSeason.total).toBe(all.total);

    await expect(profiles!.loadHistory({ ...ALL, season: "b0000000-0000-4000-8000-0000000000ff" })).resolves.toMatchObject({ games: [], total: 0 });
  });

  it("narrows by the club's days a night started on, both ends counted in", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const { games } = await everything(profiles!);
    const dayOf = (game: HistoryGame) => clubDate(new Date(game.night.startsAt));
    const fourth = dayOf(games.find((game) => game.night.name === "Warm-up night 4")!);
    const sixth = dayOf(games.find((game) => game.night.name === "Warm-up night 6")!);

    const oneNight = await everything(profiles!, { ...ALL, from: fourth, to: fourth });
    expect(oneNight.games.map((game) => `${game.night.name} round ${game.round}`)).toEqual(
      [5, 4, 3, 2, 1].map((round) => `Warm-up night 4 round ${round}`),
    );
    const three = await everything(profiles!, { ...ALL, from: fourth, to: sixth });
    expect(new Set(three.games.map((game) => game.night.name))).toEqual(new Set(["Warm-up night 4", "Warm-up night 5", "Warm-up night 6"]));
    expect(three.total).toBe(15);
    // Either end alone, and a season with days.
    expect((await everything(profiles!, { ...ALL, to: fourth })).games.every((game) => dayOf(game) <= fourth)).toBe(true);
    expect((await everything(profiles!, { ...ALL, from: sixth })).games.every((game) => dayOf(game) >= sixth)).toBe(true);
    expect((await everything(profiles!, { season: DEMO_SEASON_ID, from: fourth, to: sixth })).total).toBe(0);
    expect((await everything(profiles!, { ...ALL, from: "2001-01-01", to: "2001-12-31" })).total).toBe(0);
  });

  it("has a bye and a forfeit either way among them, each with no rating change", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const { games } = await everything(profiles!);
    const outcome = (wanted: string) => games.filter((game) => outcomeOf(game) === wanted);
    expect(outcome("bye").map((game) => `${game.night.name} round ${game.round}`)).toEqual(["Warm-up night 6 round 3"]);
    expect(outcome("bye")[0]).toMatchObject({ opponent: null, result: "+/-", rating: null });
    // And one she asked for: no points, no opponent, no rating change.
    expect(outcome("requested-bye").map((game) => `${game.night.name} round ${game.round}`)).toEqual(["Warm-up night 4 round 2"]);
    expect(outcome("requested-bye")[0]).toMatchObject({ opponent: null, result: "1/2-1/2", rating: null });
    expect(outcome("forfeit-won").map((game) => `${game.night.name} round ${game.round}`)).toEqual(["Warm-up night 7 round 1"]);
    expect(outcome("forfeit-lost").map((game) => `${game.night.name} round ${game.round}`)).toEqual(["Warm-up night 2 round 5"]);
    for (const game of [...outcome("forfeit-won"), ...outcome("forfeit-lost")]) {
      expect(game.rating).toBeNull();
      expect(game.opponent).not.toBeNull();
    }
    // Every game played to a result moved the rating, or could have.
    for (const game of games) {
      const played = ["won", "drew", "lost"].includes(outcomeOf(game));
      expect(game.rating !== null, `${game.night.name} round ${game.round}`).toBe(played);
    }
    expect(games.every((game) => game.opponent === null || game.opponent.displayName !== "A player")).toBe(true);
  });

  it("runs on from game to game, across the two seasons, and ends on the rating as it stands", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const { games } = await everything(profiles!);
    const rated = games.filter((game) => game.rating !== null).map((game) => game.rating!);
    const record = await profiles!.loadRating(ELLIE);
    expect(rated[0]!.after).toBe(record.rating);
    for (let i = 0; i < rated.length - 1; i++) expect(rated[i]!.before).toBe(rated[i + 1]!.after);
    // Her first game this season started from the rating the season started her on, which is
    // where last season's last game left her.
    const firstThisSeason = games.filter((game) => game.season?.id === DEMO_SEASON_ID).at(-1)!;
    expect(firstThisSeason.rating!.before).toBe(410);
    // The number on her profile rests on every rated game in the list, and has had a season to settle.
    // Forty-seven games, less the round she sat out by request.
    expect(record.gamesPlayed).toBe(rated.length);
    expect(record.gamesPlayed).toBe(46);
    expect(record.provisional).toBe(false);
  });

  it("hands the profile her last 20 rated games with the rating, oldest first, as the list has them", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const { games } = await everything(profiles!);
    const rated = games.filter((game) => game.rating !== null);
    const { recent } = await profiles!.loadRating(ELLIE);
    expect(recent).toEqual(
      rated
        .slice(0, 20)
        .reverse()
        .map((game) => ({ ...game.rating, night: { id: game.night.id, startsAt: game.night.startsAt } })),
    );
    // Each runs on from the one before.
    for (let i = 1; i < recent.length; i++) expect(recent[i]!.before).toBe(recent[i - 1]!.after);
  });

  it("shows someone who joined this season only this season's games, on one page", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("organizer");
    // Priya Raman came to the season's first two nights.
    const { games, total } = await everything(profiles!);
    expect(total).toBe(10);
    expect(new Set(games.map((game) => game.season?.name))).toEqual(new Set(["Season 1"]));
    const record = await profiles!.loadRating("a0000000-0000-4000-8000-000000000002");
    expect(record.gamesPlayed).toBe(10);
    expect(record.provisional).toBe(true);
  });

  it("is the history of whoever is signed in, and nobody's when nobody is", async () => {
    const { profiles, demo } = demoOn();
    await expect(profiles!.loadHistory(ALL)).rejects.toThrow("Nobody is signed in");
    demo.signInAs("new");
    await expect(profiles!.loadHistory(ALL)).resolves.toMatchObject({ games: [], total: 0 });
    demo.signInAs("player");
    const hers = await profiles!.loadHistory(ALL);
    demo.signInAs("admin");
    const his = await profiles!.loadHistory(ALL);
    expect(hers.total).toBe(50);
    // Marcus Bell came to the first two nights of this season.
    expect(his.total).toBe(10);
    expect(his.games.some((game) => hers.games.some((other) => other.gameId === game.gameId))).toBe(false);
  });

  it("counts tonight's games once they are final, the bye too", async () => {
    const { profiles, events, demo } = demoOn();
    demo.signInAs("player");
    // Five are in the room; Ellie makes six, and three boards.
    await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
    demo.pairNextRound();
    expect((await profiles!.loadHistory(ALL)).total).toBe(50);
    demo.playRoundOut();
    const page = await profiles!.loadHistory(ALL);
    expect(page.total).toBe(51);
    expect(page.games[0]).toMatchObject({ night: { id: DEMO_NIGHT_ID, name: "Swiss night 4" }, season: { name: "Season 1" }, round: 1 });
    // The page is still twenty, so her oldest game of the first page has moved to the second.
    expect(page.games).toHaveLength(20);
  });

  it("opens each of last season's nights from the list, with its rounds and its final table", async () => {
    const { profiles, events, demo } = demoOn();
    demo.signInAs("player");
    const { games } = await everything(profiles!, { ...ALL, season: DEMO_LAST_SEASON_ID });
    const nights = [...new Map(games.map((game) => [game.night.id, game.night])).values()];
    expect(nights).toHaveLength(7);
    for (const night of nights) {
      const opened = (await events!.loadNight(night.id))!;
      expect(opened.night).toMatchObject({ id: night.id, name: night.name, status: "closed", startsAt: night.startsAt });
      expect(opened.rounds.map((round) => round.number)).toEqual([1, 2, 3, 4, 5]);
      expect(opened.final!.length).toBeGreaterThanOrEqual(13);
    }
    // The game on the night's page is the game in the list, seen from the board.
    const game = games.find((candidate) => outcomeOf(candidate) === "won")!;
    const night = (await events!.loadNight(game.night.id))!;
    const board = night.rounds[game.round - 1]!.boards.find((candidate) => candidate.gameId === game.gameId)!;
    const [mine, theirs] = game.colour === "white" ? [board.white, board.black!] : [board.black!, board.white];
    expect(mine.userId).toBe(ELLIE);
    expect(theirs.userId).toBe(game.opponent!.userId);
    expect(board.result).toBe(game.result);
  });

  it("leaves the list of past nights and the seasons to organize as they were", async () => {
    const { events } = demoOn();
    // Last season is there for the profile's history: see last-season.ts.
    expect((await events!.loadPastNights()).map((night) => night.name)).toEqual(["Swiss night 3", "Swiss night 2", "Swiss night 1"]);
    // The kids' league's season is there too, still to come.
    expect((await events!.loadSeasons()).map((season) => season.name)).toEqual(["Spring term", "Season 1"]);
  });
});
