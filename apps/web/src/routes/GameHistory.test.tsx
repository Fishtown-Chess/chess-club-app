import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { HISTORY_PAGE_SIZE, type HistoryGame, type HistoryPage, type HistoryQuery } from "../profile/history";
import type { ProfileStore } from "../profile/profile";
import { GameHistory } from "./GameHistory";

const NOW = new Date("2026-11-21T15:00:00Z");
const SEASON_1 = "b0000000-0000-4000-8000-000000000001";
const WARM_UP = "b0000000-0000-4000-8000-000000000002";
const SEASONS = [
  { id: SEASON_1, name: "Season 1" },
  { id: WARM_UP, name: "Warm-up season" },
];
const second = { id: "e2", name: "Swiss night 2", startsAt: "2026-11-20T00:00:00Z" };
const first = { id: "e1", name: "Swiss night 1", startsAt: "2026-11-13T00:00:00Z" };

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = (run: () => void = () => {}) => act(() => Promise.resolve().then(run));

const game = (gameId: string, part: Partial<HistoryGame> = {}): HistoryGame => ({
  gameId,
  night: second,
  season: SEASONS[0]!,
  round: 1,
  colour: "white",
  opponent: { userId: "o1", displayName: "Priya Raman" },
  result: "1-0",
  kind: "regular",
  rating: { before: 1000, after: 1012 },
  ...part,
});

/** A full page of rated wins, numbered so each page's games can be told apart. */
const fullPage = (page: number, total: number): HistoryPage => ({
  games: Array.from({ length: Math.min(HISTORY_PAGE_SIZE, total - (page - 1) * HISTORY_PAGE_SIZE) }, (_, index) =>
    game(`p${page}-g${index}`, { round: index + 1, opponent: { userId: "o", displayName: `Page ${page} opponent ${index + 1}` } }),
  ),
  total,
  seasons: SEASONS,
});

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
}

type Answer = (query: HistoryQuery) => Promise<HistoryPage>;

/** Renders the games at an address, with a store that answers each query, and waits for the first page. */
async function show(address: string, answer: Answer | HistoryPage) {
  const loadHistory = vi.fn<ProfileStore["loadHistory"]>(typeof answer === "function" ? answer : () => Promise.resolve(answer));
  const store: ProfileStore = {
    load: () => Promise.reject(new Error("not used")),
    save: () => Promise.reject(new Error("not used")),
    agree: () => Promise.reject(new Error("not used")),
    loadRating: () => Promise.reject(new Error("not used")),
    loadHistory,
  };
  const view = render(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route path="/me" element={<GameHistory profiles={store} now={() => NOW} />} />
        <Route path="/nights/:id" element={<h1>A meetup</h1>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
  await settle();
  return { loadHistory, view };
}

const address = () => screen.getByTestId("address").textContent;
const section = () => within(screen.getByRole("region", { name: "Your games" }));
const rows = () => section().getAllByRole("listitem").map((item) => item.textContent);
/**
 * The list by night, a phone's. The same games are also in the wide screen's table, and only
 * the stylesheet, which these tests do not load, hides one of the two.
 */
const theList = () => within(document.querySelector<HTMLElement>(".history-list")!);
/** The wide screen's table. */
const theTable = () => within(section().getByRole("table", { name: "Your games" }));
const seasonField = () => screen.getByLabelText<HTMLSelectElement>("Season");
const fromField = () => screen.getByLabelText<HTMLInputElement>("From");
const toField = () => screen.getByLabelText<HTMLInputElement>("To");
const pages = () => within(screen.getByRole("navigation", { name: "More of your games" }));
const ALL: HistoryQuery = { season: null, from: null, to: null, page: 1 };

describe("the player's games", () => {
  it("says it is fetching, then lists the games by night, newest first", async () => {
    const loading = deferred<HistoryPage>();
    await show("/me", () => loading.promise);
    expect(await section().findByText("Loading your games…")).toBeInTheDocument();
    expect(section().queryByRole("list")).toBeNull();

    await settle(() =>
      loading.resolve({
        games: [
          game("g3", { night: second, round: 1, opponent: { userId: "o1", displayName: "Priya Raman" }, result: "0-1", rating: { before: 1428, after: 1398 } }),
          game("g2", { night: first, round: 2, colour: "black", opponent: { userId: "o2", displayName: "Sam Okafor" }, result: "1/2-1/2", rating: { before: 1432, after: 1428 } }),
          game("g1", { night: first, round: 1, opponent: { userId: "o3", displayName: "Owen Fitzgerald" }, result: "1-0", rating: { before: 1400, after: 1432 } }),
        ],
        total: 3,
        seasons: SEASONS,
      }),
    );
    expect(section().getByRole("status")).toHaveTextContent("3 games.");
    const nights = section().getAllByRole("region");
    expect(nights.map((night) => night.getAttribute("aria-label"))).toEqual(["Swiss night 2", "Swiss night 1"]);
    // Each night says which it was, then when and in which season, and links to its page.
    expect(within(nights[0]!).getByRole("heading", { level: 3 })).toHaveTextContent(/^Swiss night 2 Thursday, November 19 · Season 1$/);
    expect(within(nights[1]!).getByRole("heading", { level: 3 })).toHaveTextContent(/^Swiss night 1 Thursday, November 12 · Season 1$/);
    expect(within(nights[0]!).getByRole("link", { name: "Swiss night 2" })).toHaveAttribute("href", "/nights/e2");
    expect(within(nights[1]!).getByRole("link", { name: "Swiss night 1" })).toHaveAttribute("href", "/nights/e1");
    // Each game: the round, the opponent, how it went, and the change.
    expect(rows()).toEqual(["Round 1Priya RamanLost−30", "Round 2Sam OkaforDrew−4", "Round 1Owen FitzgeraldWon+32"]);
  });

  it("puts a day's year under it in the table's Date column, and a screen reader still hears one date", async () => {
    // A meetup of the year before: its day carries the year, which would widen the column on one line.
    const lastYear = { ...first, id: "e0", name: "Swiss night 0", startsAt: "2025-12-19T00:00:00Z" };
    await show("/me", { games: [game("g1", { night: second }), game("g0", { night: lastYear })], total: 2, seasons: SEASONS });
    const dates = Array.from(document.querySelectorAll(".history-table .history-date")).filter((cell) => cell.tagName === "TD");
    expect(dates.map((cell) => cell.textContent)).toEqual(["Nov 19", "Dec 18, 2025"]);
    expect(dates[0]!.querySelector(".history-year")).toBeNull();
    expect(dates[1]!.querySelector(".history-year")).toHaveTextContent("2025");
    // The comma is there for a screen reader and drawn for nobody: the year is on its own line.
    expect(dates[1]!.querySelector(".visually-hidden")).toHaveTextContent(",");
  });

  it("asks for the first page of everything when the address says nothing", async () => {
    const { loadHistory } = await show("/me", fullPage(1, 3));
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith(ALL);
  });

  it("leaves the season out of the heading for a night in none", async () => {
    await show("/me", { games: [game("g1", { season: null })], total: 1, seasons: SEASONS });
    expect(section().getByRole("heading", { level: 3 })).toHaveTextContent(/^Swiss night 2 Thursday, November 19$/);
  });

  it("says which section the player was in on a night in sections, after the season", async () => {
    await show("/me", {
      games: [game("g2", { round: 2, section: "Under 1000" }), game("g1", { section: "Under 1000" }), game("g0", { night: first })],
      total: 3,
      seasons: SEASONS,
    });
    const nights = section().getAllByRole("region");
    expect(within(nights[0]!).getByRole("heading", { level: 3 })).toHaveTextContent(/^Swiss night 2 Thursday, November 19 · Season 1 · Under 1000$/);
    expect(within(nights[1]!).getByRole("heading", { level: 3 })).toHaveTextContent(/^Swiss night 1 Thursday, November 12 · Season 1$/);
  });

  it("shows a removed opponent under their placeholder name", async () => {
    await show("/me", { games: [game("g1", { opponent: { userId: "f3", displayName: "Former player 3" } })], total: 1, seasons: SEASONS });
    expect(rows()).toEqual(["Round 1Former player 3Won+12"]);
  });
});

describe("byes, forfeits and unrated games", () => {
  const mixed: HistoryPage = {
    games: [
      game("g6", { round: 6, kind: "casual", rating: null }),
      game("g5", { round: 5, opponent: { userId: "o5", displayName: "Nora Quinn" }, result: "-/-", rating: null }),
      game("g4", { round: 4, colour: "black", opponent: { userId: "o4", displayName: "Marcus Bell" }, result: "+/-", rating: null }),
      game("g3", { round: 3, opponent: null, result: "+/-", rating: null }),
      game("g2", { round: 2, opponent: { userId: "o2", displayName: "Sam Okafor" }, result: "+/-", rating: null }),
      game("g1", { round: 1, rating: { before: 1000, after: 1000 } }),
    ],
    total: 6,
    seasons: SEASONS,
  };

  it("marks each as what it was, with no rating change beside it", async () => {
    await show("/me", mixed);
    expect(rows()).toEqual([
      "Round 6Priya RamanWon, not rated",
      "Round 5Nora QuinnNeither came",
      "Round 4Marcus BellNot there",
      "Round 3Bye",
      "Round 2Sam OkaforBye: the opponent didn't come",
      // Rated, and it moved nothing: a change of nought is still a change.
      "Round 1Priya RamanWon0",
    ]);
    const changes = section().getAllByRole("listitem").map((item) => item.querySelector(".rating-change")?.textContent ?? null);
    expect(changes).toEqual([null, null, null, null, null, "0"]);
  });

  it("says under the list that they move no rating", async () => {
    await show("/me", mixed);
    expect(section().getByText("Byes, forfeits and unrated games don't move your rating.")).toBeInTheDocument();
  });

  it("says nothing of the kind when every game on the page was rated", async () => {
    await show("/me", fullPage(1, 5));
    expect(section().queryByText(/don't move your rating/)).toBeNull();
  });
});

describe("a page at a time", () => {
  /** A hundred and thirty-seven games: seven pages. */
  const long: Answer = (query) => Promise.resolve(query.page <= 7 ? fullPage(query.page, 137) : { games: [], total: 0, seasons: SEASONS });

  it("says which games these are, and offers the older ones and the oldest", async () => {
    await show("/me", long);
    expect(section().getByRole("status")).toHaveTextContent("Games 1 to 20 of 137.");
    expect(rows()).toHaveLength(20);
    expect(pages().getByText("Page 1 of 7")).toBeInTheDocument();
    expect(pages().getByRole("link", { name: "Older games" })).toHaveAttribute("href", "/me?page=2");
    expect(pages().getByRole("link", { name: "Oldest" })).toHaveAttribute("href", "/me?page=7");
    // The newest are already here.
    expect(pages().queryByRole("link", { name: "Newer games" })).toBeNull();
    expect(pages().queryByRole("link", { name: "Newest" })).toBeNull();
  });

  it("reads the page from the address, so a reload shows the same games", async () => {
    const { loadHistory } = await show("/me?page=3", long);
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith({ ...ALL, page: 3 });
    expect(section().getByRole("status")).toHaveTextContent("Games 41 to 60 of 137.");
    expect(rows()[0]).toBe("Round 1Page 3 opponent 1Won+12");
    expect(pages().getByText("Page 3 of 7")).toBeInTheDocument();
    expect(pages().getByRole("link", { name: "Newer games" })).toHaveAttribute("href", "/me?page=2");
    expect(pages().getByRole("link", { name: "Older games" })).toHaveAttribute("href", "/me?page=4");
    // The first page is the address with no page in it.
    expect(pages().getByRole("link", { name: "Newest" })).toHaveAttribute("href", "/me");
    expect(pages().getByRole("link", { name: "Oldest" })).toHaveAttribute("href", "/me?page=7");
  });

  it("reaches the oldest game: the last page holds what is left, and offers only the way back", async () => {
    await show("/me?page=7", long);
    expect(section().getByRole("status")).toHaveTextContent("Games 121 to 137 of 137.");
    expect(rows()).toHaveLength(17);
    expect(rows().at(-1)).toBe("Round 17Page 7 opponent 17Won+12");
    expect(pages().getByRole("link", { name: "Newer games" })).toHaveAttribute("href", "/me?page=6");
    expect(pages().queryByRole("link", { name: "Older games" })).toBeNull();
    expect(pages().queryByRole("link", { name: "Oldest" })).toBeNull();
  });

  it("keeps Older games on the same side on every page", async () => {
    await show("/me", long);
    const side = () => [...screen.getByRole("navigation", { name: "More of your games" }).children].map((child) => child.textContent);
    expect(side().slice(0, 2)).toEqual(["", "Older games"]);
    fireEvent.click(pages().getByRole("link", { name: "Older games" }));
    await settle();
    expect(side().slice(0, 2)).toEqual(["Newer games", "Older games"]);
  });

  it("follows Older games to the next page, and starts it from the top of the list", async () => {
    const next = deferred<HistoryPage>();
    const { loadHistory } = await show("/me", (query) => (query.page === 2 ? next.promise : long(query)));
    const heading = section().getByRole("heading", { level: 2, name: "Your games" });
    const scrolled = vi.fn();
    heading.scrollIntoView = scrolled;

    fireEvent.click(pages().getByRole("link", { name: "Older games" }));
    expect(address()).toBe("/me?page=2");
    expect(loadHistory).toHaveBeenLastCalledWith({ ...ALL, page: 2 });
    // Until the page arrives the one before stays, marked as on its way out, and nothing jumps.
    expect(rows()[0]).toBe("Round 1Page 1 opponent 1Won+12");
    expect(section().getByRole("status")).toHaveTextContent("Games 1 to 20 of 137.");
    expect(screen.getByRole("region", { name: "Your games" }).querySelector(".history-list")).toHaveAttribute("aria-busy", "true");
    expect(scrolled).not.toHaveBeenCalled();

    await settle(() => next.resolve(fullPage(2, 137)));
    expect(rows()[0]).toBe("Round 1Page 2 opponent 1Won+12");
    expect(section().getByRole("status")).toHaveTextContent("Games 21 to 40 of 137.");
    expect(screen.getByRole("region", { name: "Your games" }).querySelector(".history-list")).toHaveAttribute("aria-busy", "false");
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "start" });
    expect(heading).toHaveFocus();
  });

  it("has no page links when everything fits on one page", async () => {
    await show("/me", fullPage(1, 20));
    expect(section().getByRole("status")).toHaveTextContent("20 games.");
    expect(screen.queryByRole("navigation", { name: "More of your games" })).toBeNull();
  });

  it("says so when the address names a page past the last, and offers the newest", async () => {
    await show("/me?page=9", long);
    expect(section().getByRole("status")).toHaveTextContent("Nothing this far back.");
    expect(section().queryByRole("list")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "More of your games" })).toBeNull();
    fireEvent.click(section().getByRole("link", { name: "Newest games" }));
    await settle();
    expect(address()).toBe("/me");
    expect(section().getByRole("status")).toHaveTextContent("Games 1 to 20 of 137.");
  });
});

describe("narrowing by season and by days", () => {
  /** Thirty games in Season 1 and twelve in the warm-up; a date range leaves five. */
  const answer: Answer = (query) => {
    const total = query.from !== null || query.to !== null ? 5 : query.season === SEASON_1 ? 30 : query.season === WARM_UP ? 12 : 42;
    return Promise.resolve(fullPage(query.page, total));
  };

  it("offers every season, and all of them to begin with", async () => {
    await show("/me", answer);
    expect([...seasonField().options].map((option) => option.text)).toEqual(["All seasons", "Season 1", "Warm-up season"]);
    expect(seasonField()).toHaveValue("");
    expect(fromField()).toHaveValue("");
    expect(toField()).toHaveValue("");
    expect(fromField()).toHaveAttribute("type", "date");
    expect(toField()).toHaveAttribute("type", "date");
    // Nothing to undo yet.
    expect(screen.queryByRole("button", { name: "Show all games" })).toBeNull();
  });

  it("reads the filters from the address, so a reload shows the same games", async () => {
    const { loadHistory } = await show(`/me?season=${WARM_UP}&from=2026-08-01&to=2026-09-30`, answer);
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith({ season: WARM_UP, from: "2026-08-01", to: "2026-09-30", page: 1 });
    expect(seasonField()).toHaveValue(WARM_UP);
    expect(fromField()).toHaveValue("2026-08-01");
    expect(toField()).toHaveValue("2026-09-30");
    expect(section().getByRole("status")).toHaveTextContent("5 games.");
  });

  it("narrows to a season as soon as it is chosen, and keeps it in the address", async () => {
    const { loadHistory } = await show("/me", answer);
    expect(section().getByRole("status")).toHaveTextContent("Games 1 to 20 of 42.");
    fireEvent.change(seasonField(), { target: { value: WARM_UP } });
    await settle();
    expect(address()).toBe(`/me?season=${WARM_UP}`);
    expect(loadHistory).toHaveBeenLastCalledWith({ ...ALL, season: WARM_UP });
    expect(section().getByRole("status")).toHaveTextContent("12 games.");
    // The field is still there, and still the one in use.
    expect(seasonField()).toHaveValue(WARM_UP);
  });

  it("narrows to a range of days, either end on its own or both", async () => {
    const { loadHistory } = await show("/me", answer);
    fireEvent.change(fromField(), { target: { value: "2026-09-01" } });
    await settle();
    expect(address()).toBe("/me?from=2026-09-01");
    expect(loadHistory).toHaveBeenLastCalledWith({ ...ALL, from: "2026-09-01" });
    fireEvent.change(toField(), { target: { value: "2026-11-30" } });
    await settle();
    expect(address()).toBe("/me?from=2026-09-01&to=2026-11-30");
    expect(loadHistory).toHaveBeenLastCalledWith({ ...ALL, from: "2026-09-01", to: "2026-11-30" });
    expect(section().getByRole("status")).toHaveTextContent("5 games.");
    // Each field keeps the other from being set the wrong side of it.
    expect(fromField()).toHaveAttribute("max", "2026-11-30");
    expect(toField()).toHaveAttribute("min", "2026-09-01");
    // Emptying a day takes it off.
    fireEvent.change(fromField(), { target: { value: "" } });
    await settle();
    expect(address()).toBe("/me?to=2026-11-30");
    expect(loadHistory).toHaveBeenLastCalledWith({ ...ALL, to: "2026-11-30" });
  });

  it("starts a new filter from its newest games, whatever page was showing", async () => {
    const { loadHistory } = await show("/me?page=2", answer);
    expect(section().getByRole("status")).toHaveTextContent("Games 21 to 40 of 42.");
    fireEvent.change(seasonField(), { target: { value: SEASON_1 } });
    await settle();
    expect(address()).toBe(`/me?season=${SEASON_1}`);
    expect(loadHistory).toHaveBeenLastCalledWith({ ...ALL, season: SEASON_1 });
    expect(section().getByRole("status")).toHaveTextContent("Games 1 to 20 of 30.");
  });

  it("carries the filters from page to page", async () => {
    const { loadHistory } = await show(`/me?season=${SEASON_1}`, answer);
    expect(pages().getByRole("link", { name: "Older games" })).toHaveAttribute("href", `/me?season=${SEASON_1}&page=2`);
    fireEvent.click(pages().getByRole("link", { name: "Older games" }));
    await settle();
    expect(loadHistory).toHaveBeenLastCalledWith({ ...ALL, season: SEASON_1, page: 2 });
    expect(section().getByRole("status")).toHaveTextContent("Games 21 to 30 of 30.");
    expect(pages().getByRole("link", { name: "Newer games" })).toHaveAttribute("href", `/me?season=${SEASON_1}`);
  });

  it("shows every game again in one tap", async () => {
    const { loadHistory } = await show(`/me?season=${WARM_UP}&from=2026-08-01&to=2026-09-30&page=2`, answer);
    fireEvent.click(screen.getByRole("button", { name: "Show all games" }));
    await settle();
    expect(address()).toBe("/me");
    expect(loadHistory).toHaveBeenLastCalledWith(ALL);
    expect(seasonField()).toHaveValue("");
    expect(fromField()).toHaveValue("");
    expect(toField()).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Show all games" })).toBeNull();
  });

  it("does not move the keyboard off the filter in use when its games arrive", async () => {
    await show("/me", answer);
    seasonField().focus();
    fireEvent.change(seasonField(), { target: { value: WARM_UP } });
    await settle();
    expect(seasonField()).toHaveFocus();
  });

  it("shows a season from the address that is not in the list as the choice it is", async () => {
    const other = "b0000000-0000-4000-8000-0000000000ff";
    await show(`/me?season=${other}`, { games: [], total: 0, seasons: SEASONS });
    expect(seasonField()).toHaveValue(other);
    expect(seasonField().selectedOptions[0]).toHaveTextContent("Another season");
  });
});

describe("when there is nothing to list", () => {
  it("says what will turn up, with nothing to narrow, when the player has no games yet", async () => {
    await show("/me", { games: [], total: 0, seasons: SEASONS });
    expect(section().getByRole("status")).toHaveTextContent("No games yet. Each one shows up here once its result is final.");
    expect(section().queryByRole("list")).toBeNull();
    expect(screen.queryByLabelText("Season")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "More of your games" })).toBeNull();
  });

  it("says nothing matches when the filters leave none, and keeps the filters to change", async () => {
    const { loadHistory } = await show(`/me?season=${WARM_UP}`, (query) =>
      Promise.resolve(query.season === null ? fullPage(1, 3) : { games: [], total: 0, seasons: SEASONS }),
    );
    expect(section().getByRole("status")).toHaveTextContent("No games match. Try another season or other days.");
    expect(section().queryByRole("list")).toBeNull();
    expect(seasonField()).toHaveValue(WARM_UP);
    fireEvent.click(screen.getByRole("button", { name: "Show all games" }));
    await settle();
    expect(loadHistory).toHaveBeenLastCalledWith(ALL);
    expect(section().getByRole("status")).toHaveTextContent("3 games.");
  });
});

describe("when the games cannot be fetched", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("says so", async () => {
    await show("/me", () => Promise.reject(new Error("offline")));
    expect(section().getByRole("alert")).toHaveTextContent("We couldn't fetch your games. Check your connection and reload.");
    expect(section().queryByRole("list")).toBeNull();
    expect(section().queryByRole("status")).toBeNull();
  });

  it("keeps the filters when a later page fails, so the player can try another", async () => {
    let offline = false;
    const { loadHistory } = await show("/me", (query) => (offline ? Promise.reject(new Error("offline")) : Promise.resolve(fullPage(query.page, 42))));
    offline = true;
    fireEvent.change(seasonField(), { target: { value: WARM_UP } });
    await settle();
    expect(section().getByRole("alert")).toHaveTextContent("We couldn't fetch your games. Check your connection and reload.");
    // The games that were on the screen answered another question, so they go.
    expect(section().queryByRole("list")).toBeNull();
    expect(seasonField()).toHaveValue(WARM_UP);
    offline = false;
    fireEvent.click(screen.getByRole("button", { name: "Show all games" }));
    await settle();
    expect(loadHistory).toHaveBeenLastCalledWith(ALL);
    expect(section().queryByRole("alert")).toBeNull();
    expect(section().getByRole("status")).toHaveTextContent("Games 1 to 20 of 42.");
  });

  it("does not show an answer that arrives after a newer question", async () => {
    const slow = deferred<HistoryPage>();
    await show("/me", (query) => (query.season === SEASON_1 ? slow.promise : Promise.resolve(fullPage(query.page, query.season === WARM_UP ? 12 : 42))));
    fireEvent.change(seasonField(), { target: { value: SEASON_1 } });
    fireEvent.change(seasonField(), { target: { value: WARM_UP } });
    await settle();
    expect(section().getByRole("status")).toHaveTextContent("12 games.");
    await settle(() => slow.resolve(fullPage(1, 30)));
    expect(section().getByRole("status")).toHaveTextContent("12 games.");
  });
});

describe("the club's voice in the games", () => {
  // design/design-system/README.md: plain words, no exclamation marks, no em dashes, no emoji.
  const offVoice = /[!—–]|\p{Extended_Pictographic}/u;

  it("holds on every state of the list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    const look = () => seen.push(screen.getByRole("region", { name: "Your games" }).textContent);

    const loading = deferred<HistoryPage>();
    const fetching = await show("/me", () => loading.promise);
    await screen.findByText("Loading your games…");
    look();
    fetching.view.unmount();

    const none: HistoryPage = { games: [], total: 0, seasons: SEASONS };
    const unrated: HistoryPage = {
      games: [game("g1", { opponent: null, result: "+/-", rating: null }), game("g2", { result: "-/+", rating: null }), game("g3", { kind: "tiebreak", rating: null })],
      total: 3,
      seasons: SEASONS,
    };
    const states: [string, HistoryPage][] = [
      ["/me", fullPage(1, 137)],
      ["/me?page=7", fullPage(7, 137)],
      ["/me?page=9", none],
      ["/me", none],
      [`/me?season=${WARM_UP}&from=2026-01-01`, none],
      ["/me", unrated],
    ];
    for (const [where, answer] of states) {
      const shown = await show(where, answer);
      look();
      shown.view.unmount();
    }
    await show("/me", () => Promise.reject(new Error("offline")));
    look();

    expect(seen).toHaveLength(8);
    for (const text of seen) {
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toMatch(offVoice);
    }
    vi.restoreAllMocks();
  });
});

describe("coming back from a night opened in the list", () => {
  const twoNights: HistoryPage = {
    games: [game("g2", { night: second }), game("g1", { night: first, round: 2 })],
    total: 2,
    seasons: SEASONS,
  };
  /** How far down the screen each night's link is: at the click, and again once the games are back. */
  let tops: Record<string, number> = {};
  /** What the page was scrolled by. */
  let scrolled: number[] = [];

  beforeEach(() => {
    tops = {};
    scrolled = [];
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: tops[this.dataset.night ?? ""] ?? 0 } as DOMRect;
    });
    let top = 0;
    Object.defineProperty(document.documentElement, "scrollTop", {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        scrolled.push(value - top);
        top = value;
      },
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete (document.documentElement as Partial<HTMLElement>).scrollTop;
    window.sessionStorage.clear();
  });

  function Back() {
    const navigate = useNavigate();
    return (
      <button type="button" onClick={() => void navigate(-1)}>
        Phone back button
      </button>
    );
  }

  /** The profile's games at /me, the history entry "k1", with a night page to open and come back from. */
  function open(answer: HistoryPage, settled = true) {
    const store: ProfileStore = {
      load: () => Promise.reject(new Error("not used")),
      save: () => Promise.reject(new Error("not used")),
      agree: () => Promise.reject(new Error("not used")),
      loadRating: () => Promise.reject(new Error("not used")),
      loadHistory: () => Promise.resolve(answer),
    };
    const tree = (isSettled: boolean) => (
      <MemoryRouter initialEntries={[{ pathname: "/me", key: "k1" }]}>
        <Routes>
          <Route path="/me" element={<GameHistory profiles={store} now={() => NOW} settled={isSettled} />} />
          <Route
            path="/nights/:id"
            element={
              <>
                <h1>A meetup</h1>
                <Back />
              </>
            }
          />
        </Routes>
        <Where />
      </MemoryRouter>
    );
    const view = render(tree(settled));
    return { view, settle: () => view.rerender(tree(true)) };
  }

  it("puts the night's link back where it was on the screen, with the keyboard on it, once", async () => {
    open(twoNights);
    await settle();
    tops = { e1: 300 };
    fireEvent.click(theList().getByRole("link", { name: "Swiss night 1" }));
    expect(address()).toBe("/nights/e1");

    // Back on the profile the list is fetched again, and the link is further down than it was.
    tops = { e1: 900 };
    fireEvent.click(screen.getByRole("button", { name: "Phone back button" }));
    await settle();
    expect(address()).toBe("/me");
    expect(scrolled).toEqual([600]);
    expect(theList().getByRole("link", { name: "Swiss night 1" })).toHaveFocus();
    // Once: the entry has forgotten it.
    expect(window.sessionStorage.length).toBe(0);
  });

  it("waits for everything above the games before it moves anything", async () => {
    window.sessionStorage.setItem("fscc:history-return:k1", JSON.stringify({ nightId: "e2", top: 120 }));
    tops = { e2: 500 };
    const { settle: aboveArrives } = open(twoNights, false);
    await settle();
    expect(scrolled).toEqual([]);
    aboveArrives();
    await settle();
    expect(scrolled).toEqual([380]);
  });

  it("leaves a new visit to the profile at the top", async () => {
    window.sessionStorage.setItem("fscc:history-return:another-visit", JSON.stringify({ nightId: "e2", top: 120 }));
    tops = { e2: 500 };
    open(twoNights);
    await settle();
    expect(scrolled).toEqual([]);
    expect(theList().getByRole("link", { name: "Swiss night 2" })).not.toHaveFocus();
  });

  it("leaves the page at the top when the night is no longer on it", async () => {
    window.sessionStorage.setItem("fscc:history-return:k1", JSON.stringify({ nightId: "e9", top: 120 }));
    open(twoNights);
    await settle();
    expect(scrolled).toEqual([]);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("makes each night's name a link that says which night it is", async () => {
    open(twoNights);
    await settle();
    expect(theList().getByRole("link", { name: "Swiss night 2" })).toHaveAttribute("data-night", "e2");
  });

  it("on a wide screen, puts back the table's link, the one on the screen", async () => {
    // Only the table has boxes, as on a laptop, where the list by night is display: none.
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
      return (this.closest("table") ? [{}] : []) as unknown as DOMRectList;
    });
    open(twoNights);
    await settle();
    tops = { e1: 300 };
    fireEvent.click(theTable().getByRole("link", { name: "Swiss night 1" }));
    tops = { e1: 450 };
    fireEvent.click(screen.getByRole("button", { name: "Phone back button" }));
    await settle();
    expect(scrolled).toEqual([150]);
    expect(theTable().getByRole("link", { name: "Swiss night 1" })).toHaveFocus();
  });
});

// On a laptop the games are a table, with a column each for the date, the
// night, the round, the opponent, the colour, how it went and the rating change. It is in the page
// beside the list by night, and the stylesheet shows one of the two by the room the shell has; the
// other is display: none, so a screen reader hears each game once.
describe("the games as a table, on a wide screen", () => {
  const twoNights: HistoryPage = {
    games: [
      game("g4", { night: second, round: 2, colour: "black", opponent: { userId: "o1", displayName: "Priya Raman" }, result: "1-0", rating: { before: 1428, after: 1418 } }),
      game("g3", { night: second, round: 1, opponent: null, result: "+/-", rating: null }),
      game("g2", { night: first, season: null, round: 2, colour: "black", opponent: { userId: "o2", displayName: "Sam Okafor" }, result: "1/2-1/2", kind: "casual", rating: null }),
      game("g1", { night: first, season: null, round: 1, opponent: { userId: "o3", displayName: "Owen Fitzgerald" }, result: "1-0", rating: { before: 1400, after: 1432 } }),
    ],
    total: 4,
    seasons: SEASONS,
  };
  const cells = (row: HTMLTableRowElement) => [...row.cells].map((cell) => cell.textContent);

  it("has a column for each thing a game is, the round and the change in mono", async () => {
    await show("/me", twoNights);
    const headers = theTable().getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual(["Date", "Meetup", "RdRound", "Opponent", "Colour", "Result", "ChangeRating change"]);
    // The short words are shown; a screen reader hears the long ones.
    expect(within(headers[2]!).getByText("Rd")).toHaveAttribute("aria-hidden", "true");
    expect(within(headers[6]!).getByText("Rating change")).toHaveClass("visually-hidden");
    expect(headers.map((header) => header.classList.contains("number"))).toEqual([false, false, true, false, false, false, true]);
  });

  it("groups each night's games, its date and its name beside them once, newest first", async () => {
    await show("/me", twoNights);
    const groups = theTable().getAllByRole("rowgroup").slice(1);
    expect(groups).toHaveLength(2);
    const [secondNight, firstNight] = groups.map((group) => within(group).getAllByRole<HTMLTableRowElement>("row"));
    expect(secondNight!.map(cells)).toEqual([
      ["Nov 19", "Swiss night 2Season 1", "2", "Priya Raman", "Black", "Lost", "−10"],
      // The bye: nobody across the board, so no colour, and no change.
      ["1", "", "", "Bye", ""],
    ]);
    expect(firstNight!.map(cells)).toEqual([
      // A night in no season says none.
      ["Nov 12", "Swiss night 1", "2", "Sam Okafor", "Black", "Drew, not rated", ""],
      ["1", "Owen Fitzgerald", "White", "Won", "+32"],
    ]);
    // The night heads its rows, and links to its page.
    const night = within(groups[0]!).getByRole("rowheader");
    expect(night).toHaveAttribute("rowspan", "2");
    expect(within(night).getByRole("link", { name: "Swiss night 2" })).toHaveAttribute("href", "/nights/e2");
  });

  it("is the same page as the list, and dims with it while the next one is fetched", async () => {
    const next = deferred<HistoryPage>();
    await show("/me", (query) => (query.page === 1 ? Promise.resolve(fullPage(1, 30)) : next.promise));
    expect(theTable().getAllByRole("row")).toHaveLength(HISTORY_PAGE_SIZE + 1);
    expect(section().getByRole("table")).toHaveAttribute("aria-busy", "false");
    fireEvent.click(pages().getByRole("link", { name: "Older games" }));
    await settle();
    expect(section().getByRole("table")).toHaveAttribute("aria-busy", "true");
    await settle(() => next.resolve(fullPage(2, 30)));
    expect(theTable().getAllByRole("row")).toHaveLength(30 - HISTORY_PAGE_SIZE + 1);
    expect(section().getByRole("table")).toHaveAttribute("aria-busy", "false");
  });

  it("is not there when there are no games", async () => {
    await show("/me", { games: [], total: 0, seasons: SEASONS });
    expect(section().queryByRole("table")).toBeNull();
  });
});
