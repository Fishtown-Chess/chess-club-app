// A league's page, the league picker on the Season page and which league it opens on, and Tonight
// naming a night's league for a player in more than one.
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { EventStore, Night, Tonight as TonightData } from "../events/events";
import type { Season, SeasonTable } from "../events/season";
import type { League, LeagueDetails, LeagueStore, PlayerLeagues } from "../leagues/leagues";
import { LeagueRoute } from "./League";
import { SeasonRoute } from "./Season";
import { Tonight } from "./Tonight";

const ME = "u-ellie";
const sessionAs = (roles: Session["roles"]): AuthValue => ({
  state: { status: "signed-in", session: { user: { id: ME, email: "ellie.park@example.com" }, profile: { displayName: "Ellie Park", confirmed: true }, roles } },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
});
// Friday 20 November 2026, in the afternoon in Rookwood.
const NOW = new Date("2026-11-20T18:00:00Z");
const now = () => NOW;

const club: League = { id: "club", name: "Rookwood Chess Club", slug: "rookwood-chess-club", place: null, description: null };
const kids: League = { id: "kids", name: "Saturday kids' league", slug: "saturday-kids-league", place: "The back room", description: "Saturday mornings.\nBring a board." };

const winter: Season = { id: "winter", name: "Winter season", startsOn: "2026-11-07", endsOn: "2027-01-09", scoringRule: "per_game", leagueId: "club" };
const autumn: Season = { id: "autumn", name: "Autumn season", startsOn: "2026-09-05", endsOn: "2026-10-31", scoringRule: "per_game", leagueId: "club" };
const spring: Season = { id: "spring", name: "Spring term", startsOn: "2026-11-14", endsOn: "2027-01-30", scoringRule: "per_game", leagueId: "kids" };

const table = (season: Season): SeasonTable => ({ season, standings: [], openNights: [] });

function eventStore(seasons: Season[] = [spring, winter, autumn], tonight: TonightData | null = null): EventStore {
  const nothing = () => Promise.resolve();
  return {
    loadTonight: () => Promise.resolve(tonight),
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve(seasons),
    loadSeason: (id) => Promise.resolve(seasons.some((season) => season.id === id) ? table(seasons.find((season) => season.id === id)!) : null),
    signUp: nothing,
    withdraw: nothing,
    checkIn: nothing,
    undoCheckIn: nothing,
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
    onChange: () => () => {},
  };
}

const nowhere: PlayerLeagues = { nextNight: null, lastPlayed: null, playedIn: [] };

function leagueStore(leagues: League[] = [club, kids], player: PlayerLeagues = nowhere, pages: LeagueDetails[] = []) {
  return {
    loadLeagues: vi.fn<LeagueStore["loadLeagues"]>(() => Promise.resolve(leagues)),
    loadLeague: vi.fn<LeagueStore["loadLeague"]>((slug) => Promise.resolve(pages.find((page) => page.league.slug === slug) ?? null)),
    loadPlayerLeagues: vi.fn<LeagueStore["loadPlayerLeagues"]>(() => Promise.resolve(player)),
    loadStaff: vi.fn<LeagueStore["loadStaff"]>(() => Promise.resolve([])),
    loadLeaguesIRun: vi.fn<LeagueStore["loadLeaguesIRun"]>(() => Promise.resolve([])),
    createLeague: vi.fn<LeagueStore["createLeague"]>(() => Promise.resolve(kids)),
    updateLeague: vi.fn<LeagueStore["updateLeague"]>(() => Promise.resolve()),
  };
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

async function show(path: string, leagues: LeagueStore | null, events: EventStore = eventStore(), auth = sessionAs(["player"])) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={auth}>
        <Routes>
          <Route path="/season" element={<SeasonRoute events={events} leagues={leagues} now={now} />} />
          <Route path="/season/:id" element={<SeasonRoute events={events} leagues={leagues} now={now} />} />
          <Route path="/leagues/:slug" element={<LeagueRoute leagues={leagues} now={now} />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { level: 1 });
}

const picker = () => screen.queryByRole("navigation", { name: "League" });

afterEach(cleanup);

describe("a league's page", () => {
  const page: LeagueDetails = {
    league: kids,
    organizers: [
      { userId: "u-jamal", displayName: "Jamal Carter" },
      { userId: "u-priya", displayName: "Priya Raman" },
    ],
    seasons: [spring, { ...autumn, id: "old", name: "Last term", leagueId: "kids" }],
  };

  it("has its name, where it plays, what it is, who runs it and its seasons", async () => {
    await show("/leagues/saturday-kids-league", leagueStore([club, kids], nowhere, [page]));
    expect(screen.getByRole("heading", { level: 1, name: "Saturday kids' league" })).toBeInTheDocument();
    expect(screen.getByText("The back room")).toBeInTheDocument();
    expect(screen.getByText(/Saturday mornings\./)).toHaveClass("league-description");
    const runs = within(screen.getByRole("region", { name: "Who runs it" }));
    expect(runs.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Jamal Carter", "/players/u-jamal"],
      ["Priya Raman", "/players/u-priya"],
    ]);
    const seasons = within(screen.getByRole("region", { name: "Seasons" }));
    const rows = seasons.getAllByRole("link");
    expect(rows.map((link) => link.getAttribute("href"))).toEqual(["/season/spring", "/season/old"]);
    // The season under way says so; the one that is over says nothing.
    expect(rows[0]).toHaveTextContent("Under way");
    expect(rows[1]).not.toHaveTextContent("Under way");
    // A player changes nothing here.
    expect(screen.queryByRole("link", { name: "Change the league" })).toBeNull();
  });

  it("offers an organizer listed for it, and an admin, the way to change it", async () => {
    const listed = { ...page, organizers: [...page.organizers, { userId: ME, displayName: "Ellie Park" }] };
    await show("/leagues/saturday-kids-league", leagueStore([club, kids], nowhere, [listed]), eventStore(), sessionAs(["organizer"]));
    expect(screen.getByRole("link", { name: "Change the league" })).toHaveAttribute("href", "/organize/leagues/saturday-kids-league");
    cleanup();
    await show("/leagues/saturday-kids-league", leagueStore([club, kids], nowhere, [page]), eventStore(), sessionAs(["admin"]));
    expect(screen.getByRole("link", { name: "Change the league" })).toHaveAttribute("href", "/organize/leagues/saturday-kids-league");
  });

  it("offers an organizer not listed for it nothing to change", async () => {
    await show("/leagues/saturday-kids-league", leagueStore([club, kids], nowhere, [page]), eventStore(), sessionAs(["organizer"]));
    expect(screen.queryByRole("link", { name: "Change the league" })).toBeNull();
  });

  it("says when nobody is listed and there is no season yet", async () => {
    await show("/leagues/rookwood-chess-club", leagueStore([club, kids], nowhere, [{ league: club, organizers: [], seasons: [] }]));
    expect(screen.getByText("Nobody is listed yet. An admin can help.")).toBeInTheDocument();
    expect(screen.getByText("No season yet. When an organizer sets one up, it shows up here.")).toBeInTheDocument();
  });

  it("says when there is no such league", async () => {
    await show("/leagues/nowhere", leagueStore());
    expect(screen.getByRole("heading", { level: 1, name: "No such league" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the season" })).toHaveAttribute("href", "/season");
  });

  it("says when it could not be fetched", async () => {
    const store = leagueStore();
    store.loadLeague.mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await show("/leagues/saturday-kids-league", store);
    expect(await screen.findByText("We couldn't fetch the league. Check your connection and reload.")).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

describe("the Season page with leagues", () => {
  it("with one league, shows its current season as before, with no picker, and the league's page at the foot", async () => {
    const store = leagueStore([club]);
    await show("/season", store, eventStore([winter, autumn]));
    expect(screen.getByRole("heading", { level: 1, name: "Winter season" })).toBeInTheDocument();
    expect(picker()).toBeNull();
    // One league asks nothing about the player.
    expect(store.loadPlayerLeagues).not.toHaveBeenCalled();
    expect(within(screen.getByRole("region", { name: "The league" })).getByRole("link")).toHaveAttribute("href", "/leagues/rookwood-chess-club");
  });

  it("with two, opens on the club's first league for a player with no nights, and offers the other", async () => {
    await show("/season", leagueStore());
    expect(screen.getByRole("heading", { level: 1, name: "Winter season" })).toBeInTheDocument();
    const links = within(picker()!).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("aria-current")])).toEqual([
      ["Rookwood Chess Club", "/season?league=rookwood-chess-club", "page"],
      ["Saturday kids' league", "/season?league=saturday-kids-league", null],
    ]);
    // Only the league's own seasons are listed under it.
    const others = within(screen.getByRole("region", { name: "Other seasons" }));
    expect(others.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/season/autumn"]);
  });

  it("opens on the league of the player's next night", async () => {
    await show("/season", leagueStore([club, kids], { nextNight: "kids", lastPlayed: "club", playedIn: ["club", "kids"] }));
    expect(screen.getByRole("heading", { level: 1, name: "Spring term" })).toBeInTheDocument();
    expect(within(picker()!).getByRole("link", { name: "Saturday kids' league" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("region", { name: "Other seasons" })).toBeNull();
  });

  it("else the league they last played in", async () => {
    await show("/season", leagueStore([club, kids], { nextNight: null, lastPlayed: "kids", playedIn: ["kids"] }));
    expect(screen.getByRole("heading", { level: 1, name: "Spring term" })).toBeInTheDocument();
  });

  it("opens on the league in the address, whatever the player's nights", async () => {
    await show("/season?league=saturday-kids-league", leagueStore([club, kids], { nextNight: "club", lastPlayed: "club", playedIn: ["club"] }));
    expect(screen.getByRole("heading", { level: 1, name: "Spring term" })).toBeInTheDocument();
  });

  it("says a league with no season yet has none, and still offers the others", async () => {
    await show("/season?league=saturday-kids-league", leagueStore(), eventStore([winter, autumn]));
    expect(screen.getByRole("heading", { level: 1, name: "No season yet" })).toBeInTheDocument();
    expect(within(picker()!).getAllByRole("link")).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "Other seasons" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "The league" })).getByRole("link")).toHaveAttribute("href", "/leagues/saturday-kids-league");
  });

  it("shows a season from the address in its own league, with that league's seasons", async () => {
    await show("/season/autumn", leagueStore());
    expect(screen.getByRole("heading", { level: 1, name: "Autumn season" })).toBeInTheDocument();
    expect(within(picker()!).getByRole("link", { name: "Rookwood Chess Club" })).toHaveAttribute("aria-current", "page");
    const others = within(screen.getByRole("region", { name: "Other seasons" }));
    expect(others.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/season/winter"]);
  });

  it("falls back to the club's first league when the player's nights can't be fetched", async () => {
    const store = leagueStore();
    store.loadPlayerLeagues.mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await show("/season", store);
    expect(screen.getByRole("heading", { level: 1, name: "Winter season" })).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

describe("Tonight names the night's league", () => {
  const night: Night = {
    id: "n1",
    name: "Swiss night 4",
    status: "open",
    format: "swiss",
    startsAt: "2026-11-21T00:00:00Z",
    checkinOpensAt: "2026-11-20T23:00:00Z",
    checkinClosesAt: "2026-11-21T00:00:00Z",
    location: "The back room",
    rounds: 5,
    timeControl: { minutes: 10, increment: 0 },
    leagueId: "kids",
  };
  const tonight: TonightData = { night, attendees: [], rounds: [], final: null };

  async function showTonight(leagues: LeagueStore | null) {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={sessionAs(["player"])}>
          <Tonight events={eventStore([], tonight)} leagues={leagues} now={now} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { level: 1, name: "Swiss night 4" });
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
  }

  it("for a player with nights in two leagues", async () => {
    await showTonight(leagueStore([club, kids], { nextNight: "kids", lastPlayed: "club", playedIn: ["club", "kids"] }));
    expect(await screen.findByText(/· Saturday kids' league$/)).toBeInTheDocument();
  });

  it("and not for a player in one, nor with one league, nor with no leagues to ask", async () => {
    await showTonight(leagueStore([club, kids], { nextNight: "kids", lastPlayed: "kids", playedIn: ["kids"] }));
    expect(screen.queryByText(/Saturday kids' league/)).toBeNull();
    cleanup();
    const one = leagueStore([club]);
    await showTonight(one);
    expect(screen.queryByText(/Rookwood Chess Club/)).toBeNull();
    expect(one.loadPlayerLeagues).not.toHaveBeenCalled();
    cleanup();
    await showTonight(null);
    expect(screen.getByRole("heading", { level: 1, name: "Swiss night 4" })).toBeInTheDocument();
  });
});
