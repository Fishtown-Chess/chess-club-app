// The organizer's side of leagues: the leagues on Organize, the league form, and the
// league field on the season and night forms, which one league never asks about.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../../auth/auth";
import type { EventStore } from "../../events/events";
import type { Season } from "../../events/season";
import type { League, LeagueDetails, LeagueStore } from "../../leagues/leagues";
import type { OrganizerNight, OrganizerStore } from "../../organize/organize";
import { LeagueFormRoute } from "./LeagueForm";
import { NightFormRoute } from "./NightForm";
import { OrganizeHome } from "./Organize";
import { SeasonFormRoute } from "./SeasonForm";

const session: Session = {
  user: { id: "u-olu", email: "olu.adeyemi@example.com" },
  profile: { displayName: "Olu Adeyemi", confirmed: true },
  roles: ["organizer"],
};
const auth: AuthValue = { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
const admin: AuthValue = { ...auth, state: { status: "signed-in", session: { ...session, roles: ["admin"] } } };
// Friday 20 November 2026, in the afternoon in Rookwood.
const NOW = new Date("2026-11-20T18:00:00Z");
const now = () => NOW;

const club: League = { id: "club", name: "Rookwood Chess Club", slug: "rookwood-chess-club", place: null, description: null };
const kids: League = { id: "kids", name: "Saturday kids' league", slug: "saturday-kids-league", place: "The back room", description: "Saturday mornings." };

const winter: Season = { id: "winter", name: "Winter season", startsOn: "2026-11-07", endsOn: "2027-01-09", scoringRule: "per_game", leagueId: "club" };
const spring: Season = { id: "spring", name: "Spring term", startsOn: "2026-11-14", endsOn: "2027-01-30", scoringRule: "per_game", leagueId: "kids" };

const casualNight: OrganizerNight = {
  id: "e5",
  name: "Casual Thursday",
  status: "draft",
  format: "casual",
  startsAt: "2026-11-27T00:00:00Z",
  checkinOpensAt: "2026-11-26T23:00:00Z",
  checkinClosesAt: "2026-11-27T00:00:00Z",
  location: "The back room",
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
  seasonId: null,
  leagueId: "kids",
};

function organizerStore() {
  const nothing = vi.fn(() => Promise.resolve());
  return {
    loadNights: vi.fn(() => Promise.resolve([casualNight])),
    loadNight: vi.fn((id: string) => Promise.resolve(id === casualNight.id ? casualNight : null)),
    createNight: vi.fn<OrganizerStore["createNight"]>(() => Promise.resolve("e9")),
    updateNight: vi.fn<OrganizerStore["updateNight"]>(() => Promise.resolve()),
    setNightStatus: nothing,
    createSeason: vi.fn<OrganizerStore["createSeason"]>(() => Promise.resolve("s9")),
    updateSeason: vi.fn<OrganizerStore["updateSeason"]>(() => Promise.resolve()),
    findMembers: vi.fn(() => Promise.resolve([])),
    setResult: nothing,
    reopenGame: nothing,
    restoreReport: nothing,
    settleClaim: nothing,
    settleDispute: nothing,
    deleteDraft: nothing,
    loadSettled: vi.fn(() => Promise.resolve(new Map())),
  };
}

function eventStore(seasons: Season[] = [spring, winter]): EventStore {
  const nothing = () => Promise.resolve();
  return {
    loadTonight: () => Promise.resolve(null),
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve(seasons),
    loadSeason: () => Promise.resolve(null),
    signUp: nothing,
    withdraw: nothing,
    checkIn: nothing,
    undoCheckIn: nothing,
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
  };
}

/** The leagues the signed-in organizer, Olu, is listed for: both, unless a test says otherwise. */
const runs = ["club", "kids"];

const staff = [
  { userId: "u-jamal", displayName: "Jamal Carter" },
  { userId: "u-priya", displayName: "Priya Raman" },
];

function leagueStore(leagues: League[] = [club, kids], pages: LeagueDetails[] = []) {
  return {
    loadLeagues: vi.fn<LeagueStore["loadLeagues"]>(() => Promise.resolve(leagues)),
    loadLeague: vi.fn<LeagueStore["loadLeague"]>((slug) => Promise.resolve(pages.find((page) => page.league.slug === slug) ?? null)),
    loadPlayerLeagues: vi.fn<LeagueStore["loadPlayerLeagues"]>(() => Promise.resolve({ nextNight: null, lastPlayed: null, playedIn: [] })),
    loadStaff: vi.fn<LeagueStore["loadStaff"]>(() => Promise.resolve(staff)),
    loadLeaguesIRun: vi.fn<LeagueStore["loadLeaguesIRun"]>(() => Promise.resolve(runs)),
    createLeague: vi.fn<LeagueStore["createLeague"]>(() => Promise.resolve({ ...kids, id: "new", name: "Kensington meetup", slug: "kensington-meetup" })),
    updateLeague: vi.fn<LeagueStore["updateLeague"]>(() => Promise.resolve()),
  };
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

function show(path: string, leagues: LeagueStore, organize: OrganizerStore = organizerStore(), events: EventStore = eventStore(), as: AuthValue = auth) {
  return render(
    <AuthContext.Provider value={as}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/organize" element={<OrganizeHome organize={organize} events={events} leagues={leagues} now={now} />} />
          <Route path="/organize/nights/new" element={<NightFormRoute organize={organize} events={events} leagues={leagues} now={now} />} />
          <Route path="/organize/nights/:id/edit" element={<NightFormRoute organize={organize} events={events} leagues={leagues} now={now} />} />
          <Route path="/organize/seasons/new" element={<SeasonFormRoute organize={organize} events={events} leagues={leagues} />} />
          <Route path="/organize/seasons/:id" element={<SeasonFormRoute organize={organize} events={events} leagues={leagues} />} />
          <Route path="/organize/leagues/new" element={<LeagueFormRoute leagues={leagues} organize={organize} />} />
          <Route path="/organize/leagues/:slug" element={<LeagueFormRoute leagues={leagues} organize={organize} />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

afterEach(cleanup);

describe("the leagues on Organize", () => {
  it("are folded with how many there are, each opening its page, with New league for an admin", async () => {
    show("/organize", leagueStore(), organizerStore(), eventStore(), admin);
    const fold = (await screen.findByText("Leagues · 2")).closest("details")!;
    const links = within(fold).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/organize/leagues/new", "/leagues/rookwood-chess-club", "/leagues/saturday-kids-league"]);
  });

  it("offer an organizer no New league: only an admin makes one", async () => {
    show("/organize", leagueStore());
    const fold = (await screen.findByText("Leagues · 2")).closest("details")!;
    expect(within(fold).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/leagues/rookwood-chess-club", "/leagues/saturday-kids-league"]);
  });

  it("put each league's current season first and say whose each season is, with two leagues", async () => {
    show("/organize", leagueStore());
    const fold = (await screen.findByText(/^Seasons ·/)).closest("details")!;
    const rows = within(fold).getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/organize/seasons/") && !link.getAttribute("href")?.endsWith("new"));
    expect(rows.map((row) => row.getAttribute("href"))).toEqual(["/organize/seasons/winter", "/organize/seasons/spring"]);
    expect(rows[1]).toHaveTextContent("Saturday kids' league");
  });

  it("with one league, say nothing about whose a season is", async () => {
    show("/organize", leagueStore([club]), organizerStore(), eventStore([winter]));
    const fold = (await screen.findByText(/^Seasons ·/)).closest("details")!;
    expect(within(fold).getByRole("link", { name: /Winter season/ })).not.toHaveTextContent("Rookwood");
    expect(screen.getByText("Leagues · 1")).toBeInTheDocument();
  });
});

describe("the league form", () => {
  it("makes a league with who runs it, and opens its page", async () => {
    const leagues = leagueStore();
    show("/organize/leagues/new", leagues, organizerStore(), eventStore(), admin);
    await screen.findByLabelText("Name");
    type("Name", "  Kensington   meetup ");
    type("Where it plays", "The library");
    type("About it", "Thursdays at six.");
    fireEvent.click(screen.getByRole("checkbox", { name: "Priya Raman" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/leagues/kensington-meetup")).toBeInTheDocument();
    expect(leagues.createLeague).toHaveBeenCalledWith({ name: "Kensington meetup", place: "The library", description: "Thursdays at six.", organizers: ["u-priya"] });
  });

  it("refuses a name another league has before it asks the database", async () => {
    const leagues = leagueStore();
    show("/organize/leagues/new", leagues, organizerStore(), eventStore(), admin);
    await screen.findByLabelText("Name");
    type("Name", "saturday KIDS' league");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("There's already a league by that name. Give this one a name of its own.")).toBeInTheDocument();
    expect(field("Name")).toHaveFocus();
    expect(leagues.createLeague).not.toHaveBeenCalled();
  });

  it("says the database's own words when another phone got the name first", async () => {
    const leagues = leagueStore();
    leagues.createLeague.mockRejectedValue({ code: "FSN01", message: "There is already a league called Kensington meetup. Give this one a name of its own." });
    vi.spyOn(console, "error").mockImplementation(() => {});
    show("/organize/leagues/new", leagues, organizerStore(), eventStore(), admin);
    await screen.findByLabelText("Name");
    type("Name", "Kensington meetup");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("There is already a league called Kensington meetup. Give this one a name of its own.")).toHaveFocus());
    vi.restoreAllMocks();
  });

  it("changes a league from what it was, and goes back to its page", async () => {
    const leagues = leagueStore([club, kids], [{ league: kids, organizers: [staff[1]!], seasons: [spring] }]);
    show("/organize/leagues/saturday-kids-league", leagues);
    expect(await screen.findByLabelText("Name")).toHaveValue("Saturday kids' league");
    expect(field("Where it plays")).toHaveValue("The back room");
    expect(screen.getByRole("checkbox", { name: "Priya Raman" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Jamal Carter" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Priya Raman" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Jamal Carter" }));
    // Its own name, in other capitals, is still its own.
    type("Name", "Saturday Kids' League");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/leagues/saturday-kids-league")).toBeInTheDocument();
    expect(leagues.updateLeague).toHaveBeenCalledWith("kids", { name: "Saturday Kids' League", place: "The back room", description: "Saturday mornings.", organizers: ["u-jamal"] });
  });

  it("says when there is no such league", async () => {
    show("/organize/leagues/nowhere", leagueStore());
    expect(await screen.findByRole("heading", { name: "No such league" })).toBeInTheDocument();
  });
});

describe("the season form's league", () => {
  it("starts a new season in the club's first league, and saves it there", async () => {
    const organize = organizerStore();
    show("/organize/seasons/new", leagueStore(), organize);
    expect(await screen.findByLabelText("League")).toHaveValue("club");
    type("Name", "Spring season");
    type("First day", "2027-03-06");
    type("Last day", "2027-05-29");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/organize")).toBeInTheDocument();
    expect(organize.createSeason).toHaveBeenCalledWith({ name: "Spring season", leagueId: "club", startsOn: "2027-03-06", endsOn: "2027-05-29", format: "swiss" });
  });

  it("takes a name another league's season has, and not one its own league's has", async () => {
    const organize = organizerStore();
    show("/organize/seasons/new", leagueStore(), organize);
    await screen.findByLabelText("League");
    type("Name", "Spring term");
    type("First day", "2027-03-06");
    type("Last day", "2027-05-29");
    type("League", "kids");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("There's already a season by that name. Give this one a name of its own.")).toBeInTheDocument();
    // Moving it to the club's league clears the problem, and the club has no "Spring term".
    type("League", "club");
    expect(screen.queryByText("There's already a season by that name. Give this one a name of its own.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(organize.createSeason).toHaveBeenCalledWith(expect.objectContaining({ name: "Spring term", leagueId: "club" })));
  });

  it("starts a season being changed in its own league", async () => {
    show("/organize/seasons/spring", leagueStore());
    expect(await screen.findByLabelText("League")).toHaveValue("kids");
  });

  it("with one league, is filled in already", async () => {
    show("/organize/seasons/new", leagueStore([club]));
    const select = await screen.findByLabelText("League");
    expect(select).toHaveValue("club");
    expect(within(select).getAllByRole("option")).toHaveLength(1);
  });
});

describe("the night form's league", () => {
  it("is asked only for a night in no season, with two leagues, and each season says whose it is", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", leagueStore(), organize);
    const season = await screen.findByLabelText("Season");
    // Today is in the club's Winter season and the kids' Spring term: the form starts in one of them.
    expect(within(season).getByRole("option", { name: "Spring term (Saturday kids' league)" })).toBeInTheDocument();
    expect(screen.queryByLabelText("League")).toBeNull();
    type("Season", "");
    expect(field("League")).toBeInTheDocument();
    type("League", "kids");
    type("Name", "Kids' warm-up");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ seasonId: null, leagueId: "kids" })));
  });

  it("saves a night in a season in that season's league", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", leagueStore(), organize);
    await screen.findByLabelText("Season");
    type("Season", "winter");
    type("Name", "Swiss night 9");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ seasonId: "winter", leagueId: "club" })));
  });

  it("keeps a casual night's league, and asks for it", async () => {
    const organize = organizerStore();
    show("/organize/nights/e5/edit", leagueStore(), organize);
    expect(await screen.findByLabelText("League")).toHaveValue("kids");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(organize.updateNight).toHaveBeenCalledWith("e5", expect.objectContaining({ format: "casual", seasonId: null, leagueId: "kids" })));
  });

  it("with one league, asks nothing and names no league beside a season", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", leagueStore([club]), organize, eventStore([winter]));
    const season = await screen.findByLabelText("Season");
    expect(within(season).getByRole("option", { name: "Winter season" })).toBeInTheDocument();
    type("Season", "");
    expect(screen.queryByLabelText("League")).toBeNull();
    type("Name", "Swiss night 9");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ seasonId: null, leagueId: "club" })));
  });
});

describe("an organizer runs only the leagues they are listed for", () => {
  /** A league store for Olu listed for these leagues alone. */
  const listedFor = (ids: string[], pages: LeagueDetails[] = []) => {
    const leagues = leagueStore([club, kids], pages);
    leagues.loadLeaguesIRun.mockResolvedValue(ids);
    return leagues;
  };

  it("lists only those leagues' nights and seasons on Organize", async () => {
    show("/organize", listedFor(["club"]));
    const fold = (await screen.findByText(/^Seasons ·/)).closest("details")!;
    const rows = within(fold).getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/organize/seasons/") && !link.getAttribute("href")?.endsWith("new"));
    expect(rows.map((row) => row.getAttribute("href"))).toEqual(["/organize/seasons/winter"]);
    // The kids' casual night is not offered.
    expect(screen.queryByRole("link", { name: /Casual Thursday/ })).toBeNull();
    expect(screen.getByRole("link", { name: "New meetup" })).toBeInTheDocument();
    cleanup();
    show("/organize", listedFor(["club", "kids"]));
    expect(await screen.findByRole("link", { name: /Casual Thursday/ })).toBeInTheDocument();
  });

  it("offers nothing to make when they run no league, and says so", async () => {
    show("/organize", listedFor([]));
    expect(await screen.findByText("You aren't listed as running a league yet. An admin can add you to one, and its meetups and seasons show up here.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New meetup" })).toBeNull();
    expect(screen.queryByRole("link", { name: "New season" })).toBeNull();
  });

  it("shows a night of another league's form as not theirs to change", async () => {
    const organize = organizerStore();
    show("/organize/nights/e5/edit", listedFor(["club"]), organize);
    expect(await screen.findByText(/You aren't listed as running this league/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("offers only their leagues and seasons on the night form", async () => {
    show("/organize/nights/new", listedFor(["club"]));
    const season = await screen.findByLabelText("Season");
    expect(within(season).queryByRole("option", { name: /Spring term/ })).toBeNull();
    type("Season", "");
    // One league left to them: nothing to ask.
    expect(screen.queryByLabelText("League")).toBeNull();
  });

  it("offers only their leagues on the season form, and shows another league's season as not theirs", async () => {
    show("/organize/seasons/new", listedFor(["kids"]));
    const select = await screen.findByLabelText("League");
    expect(within(select).getAllByRole("option").map((option) => option.getAttribute("value"))).toEqual(["kids"]);
    cleanup();
    show("/organize/seasons/winter", listedFor(["kids"]));
    expect(await screen.findByText(/You aren't listed as running this league/)).toBeInTheDocument();
  });

  it("lets them change their own league, not another, and make none", async () => {
    const pages = [{ league: kids, organizers: [staff[1]!], seasons: [spring] }];
    show("/organize/leagues/saturday-kids-league", listedFor(["club"], pages));
    expect(await screen.findByText(/You aren't listed as running this league/)).toBeInTheDocument();
    cleanup();
    show("/organize/leagues/saturday-kids-league", listedFor(["kids"], pages));
    expect(await screen.findByLabelText("Name")).toHaveValue("Saturday kids' league");
    cleanup();
    show("/organize/leagues/new", listedFor(["kids"]));
    expect(await screen.findByText("Only an admin makes a new league. Ask one, and they can list you as running it.")).toBeInTheDocument();
  });
});
