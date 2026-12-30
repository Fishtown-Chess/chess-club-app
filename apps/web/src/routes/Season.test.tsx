import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { EventStore } from "../events/events";
import { SeasonOverError, SuspendedError, type Season, type SeasonStanding, type SeasonTable } from "../events/season";
import { NOT_AWARDED, type SeasonHonours, type TrophyStore } from "../trophies/trophies";
import { SeasonRoute } from "./Season";
import { SETTLE_MS, SPREAD_MS, type NightWatch } from "../lib/useNightChannel";

const ME = "u-ellie";
const session: Session = {
  user: { id: ME, email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true },
  roles: ["player"],
};
const auth: AuthValue = {
  state: { status: "signed-in", session },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};
// Friday 20 November 2026, in the afternoon in Rookwood.
const NOW = new Date("2026-11-20T18:00:00Z");

const winter: Season = { id: "winter", name: "Winter season", startsOn: "2026-11-07", endsOn: "2027-01-09", scoringRule: "per_game", leagueId: "club" };
const autumn: Season = { id: "autumn", name: "Autumn season", startsOn: "2026-09-05", endsOn: "2026-10-31", scoringRule: "per_game", leagueId: "club" };

const standing = (userId: string, displayName: string, points: number, more: Partial<SeasonStanding> = {}): SeasonStanding => ({
  userId,
  displayName,
  points,
  nightsPlayed: 2,
  wins: 4,
  draws: 2,
  losses: 4,
  rating: null,
  nights: [],
  ...more,
});
const winterTable: SeasonTable = {
  season: winter,
  standings: [
    standing("u-marcus", "Marcus Bell", 34),
    standing(ME, "Ellie Park", 20, {
      nights: [
        { eventId: "e2", name: "Swiss night 2", startsAt: "2026-11-20T00:00:00Z", place: 3, gamePoints: 3.5, seasonPoints: 12 },
        { eventId: "e1", name: "Swiss night 1", startsAt: "2026-11-13T00:00:00Z", place: 1, gamePoints: 1, seasonPoints: 8 },
      ],
    }),
    standing("u-priya", "Priya Raman", 34),
  ],
  // Friday 27 November at 7:00 PM in Rookwood; its check-in opens an hour before.
  openNights: [{ id: "e3", name: "Swiss night 3", startsAt: "2026-11-28T00:00:00Z", paired: false }],
};

function store(overrides: Partial<EventStore> = {}): EventStore {
  return {
    loadTonight: () => Promise.resolve(null),
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve([winter, autumn]),
    loadSeason: (id) => Promise.resolve(id === "winter" ? winterTable : id === "autumn" ? { season: autumn, standings: [], openNights: [] } : null),
    signUp: () => Promise.resolve(),
    withdraw: () => Promise.resolve(),
    checkIn: () => Promise.resolve(),
    undoCheckIn: () => Promise.resolve(),
    reportResult: () => Promise.resolve(),
    disputeResult: () => Promise.resolve(),
    claimNoShow: () => Promise.resolve(),
    ...overrides,
  };
}

function at(path: string, events: EventStore | null, now = NOW) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={auth}>
        <Routes>
          <Route path="/season" element={<SeasonRoute events={events} now={() => now} />} />
          <Route path="/season/:id" element={<SeasonRoute events={events} now={() => now} />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const rows = () => within(screen.getByRole("table")).getAllByRole<HTMLTableRowElement>("row").slice(1);

describe("the season", () => {
  it("watches the night under way, and shows the closed night's table once the close nudges it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let watch: NightWatch | null = null;
    let watched: string | null = null;
    let table: SeasonTable = winterTable;
    const events = store({
      loadSeason: () => Promise.resolve(table),
      watchNight(eventId, w) {
        watched = eventId;
        watch = w;
        return () => {
          watch = null;
        };
      },
    });
    at("/season", events);
    expect(await screen.findByRole("heading", { level: 1, name: "Winter season" })).toBeInTheDocument();
    await waitFor(() => expect(watched).toBe("e3"));

    // The organizer closes night 3: Ellie's points go up, and the night is no longer open.
    table = { ...winterTable, openNights: [], standings: winterTable.standings.map((row) => (row.userId === ME ? { ...row, points: 40 } : row)) };
    act(() => {
      watch!.changed();
    });
    await act(() => vi.advanceTimersByTimeAsync(SETTLE_MS + SPREAD_MS));
    await waitFor(() => expect(rows()[0]).toHaveTextContent("Ellie Park"));
    vi.useRealTimers();
  });

  it("opens on the season under way, with its dates and its table in order", async () => {
    at("/season", store());
    expect(await screen.findByRole("heading", { level: 1, name: "Winter season" })).toBeInTheDocument();
    expect(screen.getByText("Under way · November 7, 2026 to January 9, 2027")).toBeInTheDocument();
    // Place, the name with the season line under it, the wide table's nights, W, D, L and club
    // rating, and the points.
    expect(rows().map((row) => [...row.cells].map((cell) => cell.textContent))).toEqual([
      ["1", "Marcus Bell2 meetups · 4W 2D 4L4 won, 2 drawn, 4 lost", "2", "4", "2", "4", "", "34"],
      ["1", "Priya Raman2 meetups · 4W 2D 4L4 won, 2 drawn, 4 lost", "2", "4", "2", "4", "", "34"],
      ["3", "Ellie Park (you)2 meetups · 4W 2D 4L4 won, 2 drawn, 4 lost", "2", "4", "2", "4", "", "20"],
    ]);
    expect(rows()[2]).toHaveClass("mine");
  });

  // "8 won · 5 drawn · 2 lost" left "2 lost" alone on a second line of a phone.
  it("writes each player's games in the night table's shorthand, and says the words to a screen reader", async () => {
    at("/season", store());
    const line = (await screen.findAllByText("4W 2D 4L"))[0]!.parentElement!;
    expect(line).toHaveTextContent(/^2 meetups · 4W 2D 4L/);
    expect(within(line).getByText("4W 2D 4L")).toHaveAttribute("aria-hidden", "true");
    expect(within(line).getByText("4 won, 2 drawn, 4 lost")).toHaveClass("visually-hidden");
  });

  it("says how points are earned, and that ratings are separate", async () => {
    at("/season", store());
    expect(await screen.findByText(/^Every game earns season points: 10 for a win, 6 for a draw, 2 for a loss\./)).toHaveTextContent(
      "Ratings are separate.",
    );
  });

  it("opens a player's card from their name, a link, with the player's own marked (you)", async () => {
    at("/season", store());
    const mine = await screen.findByRole("link", { name: "Ellie Park (you)" });
    expect(mine).toHaveAttribute("href", `/players/${ME}`);
    expect(screen.getByRole("link", { name: "Marcus Bell" })).toHaveAttribute("href", "/players/u-marcus");
    // No toggle any more: the card has the player's nights.
    expect(within(screen.getByRole("table")).queryByRole("button")).toBeNull();
    expect(screen.getByText("Tap a name to open that player's card: their rating, their meetups and every game.")).toBeInTheDocument();
  });

  it("marks the row a player card's link names, and brings it into view", async () => {
    const DMITRI = "a0000000-0000-4000-8000-000000000003";
    const table = { ...winterTable, standings: [...winterTable.standings, standing(DMITRI, "Dmitri Volkov", 12)] };
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    try {
      at(`/season/winter?player=${DMITRI}`, store({ loadSeason: () => Promise.resolve(table) }));
      const link = await screen.findByRole("link", { name: "Dmitri Volkov" });
      const row = link.closest("tr")!;
      expect(row).toHaveAttribute("aria-current", "true");
      expect(row).toHaveClass("marked");
      // The scroll is an effect, and the row can be in the page a moment before it runs.
      await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: "center" }));
      // Only that row.
      expect(rows().filter((other) => other.getAttribute("aria-current") === "true")).toEqual([row]);
    } finally {
      // jsdom has none of its own: take the stand-in away again, passed or not. Left behind, it
      // hides the one the tests further down put on Element, and they fail too.
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("marks nothing for an address that names no player", async () => {
    at("/season/winter?player=not-a-player", store());
    await screen.findByRole("table");
    expect(rows().some((row) => row.hasAttribute("aria-current"))).toBe(false);
  });

  it("asks the store for a season the list leaves out, as a card's link may name one", async () => {
    const hidden: Season = { id: "warm-up", name: "Warm-up season", startsOn: "2026-06-01", endsOn: "2026-07-31", scoringRule: "per_game", leagueId: "club" };
    const loadSeason = vi.fn<EventStore["loadSeason"]>((id) => Promise.resolve(id === "warm-up" ? { season: hidden, standings: [standing(ME, "Ellie Park", 8)], openNights: [] } : null));
    at("/season/warm-up", store({ loadSeason }));
    expect(await screen.findByRole("heading", { level: 1, name: "Warm-up season" })).toBeInTheDocument();
    expect(loadSeason).toHaveBeenCalledWith("warm-up");
  });

  // On a laptop the table gains real columns. Which of the two shows is the
  // stylesheet's to decide, by the room the shell has: the wide cells are .wide-only, and the
  // season line under the name goes. Whichever is hidden is display: none, so out of what a
  // screen reader hears, and each number is heard once.
  describe("on a wide screen", () => {
    const rated = {
      ...winterTable,
      standings: [
        standing("u-marcus", "Marcus Bell", 34, { nightsPlayed: 3, wins: 8, draws: 5, losses: 2, rating: 1623 }),
        // Hidden, or none yet: the store hands over null either way.
        standing(ME, "Ellie Park", 20, { rating: null }),
      ],
    };

    it("has a column each for the nights, the games won, drawn and lost, and the club rating", async () => {
      at("/season", store({ loadSeason: () => Promise.resolve(rated) }));
      const table = await screen.findByRole("table");
      const headers = within(table).getAllByRole("columnheader");
      expect(headers.map((header) => header.textContent)).toEqual(["#Place", "Player", "Meetups", "WWon", "DDrawn", "LLost", "Club rating", "Pts"]);
      // The letters are shown; a screen reader hears the words.
      expect(within(headers[3]!).getByText("W")).toHaveAttribute("aria-hidden", "true");
      expect(within(headers[3]!).getByText("Won")).toHaveClass("visually-hidden");
      // Only the wide columns are wide-only: the phone's place, name and points are always there.
      expect(headers.map((header) => header.classList.contains("wide-only"))).toEqual([false, false, true, true, true, true, true, false]);
      expect(table).toHaveClass("season-table");
      expect(table.closest("section.tonight")).toHaveClass("wide");
    });

    it("puts each player's record and rating in its column, in the number style, and leaves a hidden rating empty", async () => {
      at("/season", store({ loadSeason: () => Promise.resolve(rated) }));
      await screen.findByRole("table");
      const [marcus, ellie] = rows();
      const wide = (row: HTMLTableRowElement) => [...row.cells].filter((cell) => cell.classList.contains("wide-only"));
      expect(wide(marcus!).map((cell) => cell.textContent)).toEqual(["3", "8", "5", "2", "1623"]);
      expect(wide(marcus!).every((cell) => cell.classList.contains("number"))).toBe(true);
      // No dash and no "hidden": the cell is empty, as for a player with no rating yet.
      expect(wide(ellie!).at(-1)).toBeEmptyDOMElement();
      // The phone's season line is still there, for the narrow table.
      expect(within(marcus!).getByText("8W 5D 2L").closest(".season-line")).not.toBeNull();
    });

    it("says which section each player played in on their last night, on a season with nights in sections", async () => {
      const night = (section?: string) => ({
        eventId: "e2",
        name: "Swiss night 2",
        startsAt: "2026-11-20T00:00:00Z",
        place: 1,
        gamePoints: 3,
        seasonPoints: 12,
        ...(section === undefined ? {} : { section }),
      });
      const sectioned = {
        ...winterTable,
        standings: [
          standing("u-marcus", "Marcus Bell", 34, { nights: [night("Open")] }),
          standing(ME, "Ellie Park", 20, { nights: [night("Under 1000")] }),
          // Played only on a night of one section.
          standing("u-priya", "Priya Raman", 6, { nights: [night()] }),
        ],
      };
      at("/season", store({ loadSeason: () => Promise.resolve(sectioned) }));
      const table = await screen.findByRole("table");
      const headers = within(table).getAllByRole("columnheader").map((header) => header.textContent);
      expect(headers).toContain("Last played in");
      const [marcus, ellie, priya] = rows();
      expect(within(marcus!).getByText("Last played in Open").closest(".season-line")).not.toBeNull();
      expect(within(ellie!).getByText("Last played in Under 1000")).toBeInTheDocument();
      const column = (row: HTMLTableRowElement) => [...row.cells].find((cell) => cell.classList.contains("season-section"))!;
      expect(column(ellie!)).toHaveTextContent("Under 1000");
      expect(column(priya!)).toBeEmptyDOMElement();
      expect(within(priya!).queryByText(/Last played in/)).toBeNull();
    });

    it("has no section column on a season with no night in sections", async () => {
      at("/season", store({ loadSeason: () => Promise.resolve(rated) }));
      const table = await screen.findByRole("table");
      expect(within(table).queryByRole("columnheader", { name: "Last played in" })).toBeNull();
    });
  });

  it("says a night that has started counts once it is closed", async () => {
    at("/season", store(), new Date("2026-11-28T01:00:00Z"));
    expect(await screen.findByText("Swiss night 3 has started. It counts once an organizer closes it.")).toHaveAttribute(
      "role",
      "status",
    );
  });

  it("says nothing of a night that has not started, though its check-in has been open for half an hour", async () => {
    at("/season", store(), new Date("2026-11-27T23:30:00Z"));
    await screen.findByRole("table");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/Swiss night 3/)).toBeNull();
  });

  it("says so of a night whose first round was paired before its start time", async () => {
    const table = { ...winterTable, openNights: winterTable.openNights.map((night) => ({ ...night, paired: true })) };
    at("/season", store({ loadSeason: () => Promise.resolve(table) }), new Date("2026-11-27T23:50:00Z"));
    expect(await screen.findByText("Swiss night 3 has started. It counts once an organizer closes it.")).toBeInTheDocument();
  });

  it("lists the other seasons, and opens one with no nights counted", async () => {
    at("/season", store());
    const other = await screen.findByRole("link", { name: /Autumn season/ });
    expect(other).toHaveAttribute("href", "/season/autumn");
    expect(other).toHaveTextContent("September 5 to October 31, 2026");
  });

  it("shows a finished season, and says so when none of its nights was counted", async () => {
    at("/season/autumn", store());
    expect(await screen.findByRole("heading", { level: 1, name: "Autumn season" })).toBeInTheDocument();
    expect(screen.getByText("Finished · September 5 to October 31, 2026")).toBeInTheDocument();
    expect(screen.getByText("No meetup of this season has been closed yet. The table starts with the first.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Winter season/ })).toHaveAttribute("href", "/season/winter");
  });

  it("says when there is no season yet", async () => {
    at("/season", store({ loadSeasons: () => Promise.resolve([]) }));
    expect(await screen.findByRole("heading", { level: 1, name: "No season yet" })).toBeInTheDocument();
    expect(screen.getByText("When an organizer sets one up, its table shows up here.")).toBeInTheDocument();
  });

  it("says when the season in the address is not there", async () => {
    at("/season/nope", store());
    expect(await screen.findByRole("heading", { level: 1, name: "No such season" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Winter season/ })).toBeInTheDocument();
  });

  it("says when the season could not be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    at("/season", store({ loadSeason: () => Promise.reject(new Error("offline")) }));
    // The loading line waits 300ms before it says anything, and the load fails first.
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch the season. Check your connection and reload.");
    error.mockRestore();
  });

  it("leaves out how points are earned under a rule it does not know", async () => {
    const ladder = { ...winterTable, season: { ...winter, scoringRule: "ladder_v1" } };
    at("/season", store({ loadSeason: () => Promise.resolve(ladder) }));
    await screen.findByRole("table");
    expect(screen.queryByText(/Every game earns season points/)).toBeNull();
    // The key to W, D and L holds whatever the rule, so the fold is still there with it inside.
    expect(within(screen.getByText("How this table works").closest("details")!).getByText("W won, D drew, L lost.")).toBeInTheDocument();
  });

  it("renders nothing in a build with no backend", () => {
    const { container } = at("/season", null);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the player's place above a long season table", () => {
  // Fifteen players; Ellie is 14th with 6 points.
  const longTable: SeasonTable = {
    ...winterTable,
    standings: [
      ...Array.from({ length: 13 }, (_, i) => standing(`u-${i}`, `Player ${i + 1}`, 60 - i * 4)),
      standing(ME, "Ellie Park", 6),
      standing("u-last", "Last Lou", 2),
    ],
  };
  const longStore = () => store({ loadSeason: (id) => Promise.resolve(id === "winter" ? longTable : null) });
  const scrolled = vi.fn();
  beforeEach(() => {
    // jsdom does no layout, so it has no scrollIntoView; a browser does.
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => {
    scrolled.mockReset();
  });

  it("says where the player is, and jumps to their row", async () => {
    at("/season", longStore());
    // The card above a season's table leads with the player's own season: their nights, their
    // games, and the place and points as the small line under them.
    await screen.findByRole("table");
    // As tiles, in that order; a screen reader hears each in words.
    const tiles = within(document.querySelector<HTMLElement>(".your-place")!);
    expect(tiles.getAllByRole("term").map((term) => term.textContent)).toEqual(["Meetups", "W D L", "Place", "Points"]);
    expect(tiles.getAllByRole("definition").map((said) => said.querySelector(".visually-hidden")?.textContent)).toEqual([
      "2 meetups, 10 games",
      "4 won, 2 drawn, 4 lost",
      "14th of 15 players",
      "6 points",
    ]);
    expect(screen.queryByText("Your first meetup puts you in the table.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Jump to your row$/i }));
    const mine = rows()[13]!;
    expect(mine).toHaveClass("mine");
    expect(scrolled.mock.contexts[0]).toBe(mine);
    expect(mine).toHaveFocus();
  });

  it("says nothing of the kind to someone not in the table, or above a short one", async () => {
    const without = at("/season", store({ loadSeason: () => Promise.resolve({ ...longTable, standings: longTable.standings.filter((s) => s.userId !== ME) }) }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(document.querySelector(".your-place")).toBeNull();
    // One line where the card would be.
    expect(screen.getByText("Your first meetup puts you in the table.")).toBeInTheDocument();
    without.unmount();
    at("/season", store());
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(document.querySelector(".your-place")).toBeNull();
  });

  it("counts one night and one game in the singular", async () => {
    const first = { ...longTable, standings: longTable.standings.map((s) => (s.userId === ME ? standing(ME, "Ellie Park", 1, { nightsPlayed: 1, wins: 0, draws: 1, losses: 0 }) : s)) };
    at("/season", store({ loadSeason: () => Promise.resolve(first) }));
    await screen.findByRole("table");
    expect(document.querySelector(".your-place")).toHaveTextContent(/^Meetup1 1 game1 meetup, 1 gameW D L0-1-00 won, 1 drawn, 0 lost/);
  });

  it("folds how points are earned behind one row", async () => {
    at("/season", store());
    const points = await screen.findByText(/^Every game earns season points/);
    expect(points.closest("details")).not.toHaveAttribute("open");
    expect(within(points.closest("details")!).getByText("How this table works")).toBeInTheDocument();
    // The key to the rows' shorthand is in the same fold, first, as on a night's table.
    const fold = within(points.closest("details")!);
    expect(fold.getByText("W won, D drew, L lost.").compareDocumentPosition(points) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText("W won, D drew, L lost.")).toHaveLength(1);
    // How to use the table stays in sight.
    expect(screen.getByText(/^Tap a name to open that player's card/).closest("details")).toBeNull();
  });
});

describe("signing up for the whole season", () => {
  const SIGN_UP = "Sign me up for the season";
  const withSignUps = (signUps: string[], overrides: Partial<EventStore> = {}) =>
    store({
      loadSeason: (id) =>
        Promise.resolve(id === "winter" ? { ...winterTable, signUps } : { season: autumn, standings: [], openNights: [], signUps: [] }),
      signUpForSeason: vi.fn(() => Promise.resolve()),
      leaveSeason: vi.fn(() => Promise.resolve()),
      ...overrides,
    });

  it("offers it above the table to a player who hasn't, and says what it does", async () => {
    const signUpForSeason = vi.fn(() => Promise.resolve());
    at("/season", withSignUps([], { signUpForSeason }));
    const button = await screen.findByRole("button", { name: SIGN_UP });
    expect(
      screen.getByText(
        "One tap for every meetup of Winter season: the ones open now and each one we open later. A full meetup puts you on its waitlist.",
      ),
    ).toBeInTheDocument();
    // The player's next move on the page comes before the table (rule 1).
    expect(button.compareDocumentPosition(screen.getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Signing you up" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("status")).toHaveFocus());
    expect(signUpForSeason).toHaveBeenCalledExactlyOnceWith("winter", ME);
    expect(screen.getByRole("status")).toHaveTextContent(
      "You're signed up for every meetup of Winter season, and for each one we open later. Can't make one? Say so on that meetup, and you stay signed up for the rest.",
    );
    expect(screen.getByRole("button", { name: "Take me off the season" })).toBeInTheDocument();
  });

  it("asks before taking a player off, and says it takes them off every night still to come", async () => {
    const leaveSeason = vi.fn(() => Promise.resolve());
    at("/season", withSignUps([ME], { leaveSeason }));
    fireEvent.click(await screen.findByRole("button", { name: "Take me off the season" }));
    expect(leaveSeason).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "Take you off the season? That takes you off every meetup of it still to come, a space or the waitlist. The meetups you've played stay.",
      ),
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(leaveSeason).not.toHaveBeenCalled();
    // The keyboard goes back to the button that asked, on the next frame.
    await waitFor(() => expect(screen.getByRole("button", { name: "Take me off the season" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Take me off the season" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, take me off" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveFocus());
    expect(leaveSeason).toHaveBeenCalledExactlyOnceWith("winter", ME);
    expect(screen.getByRole("status")).toHaveTextContent(
      "You're off the season, and off its meetups still to come. You can still sign up for a meetup on its own.",
    );
    expect(screen.getByRole("button", { name: SIGN_UP })).toBeEnabled();
  });

  it("says plainly when a ban stops it, and when the season is over", async () => {
    at("/season", withSignUps([], { signUpForSeason: () => Promise.reject(new SuspendedError()) }));
    fireEvent.click(await screen.findByRole("button", { name: SIGN_UP }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    expect(screen.getByRole("alert")).toHaveTextContent("An admin has suspended your account, so you can't sign up for the season.");
    expect(screen.getByRole("button", { name: SIGN_UP })).toBeEnabled();
    cleanup();

    at("/season", withSignUps([ME], { leaveSeason: () => Promise.reject(new SeasonOverError()) }));
    fireEvent.click(await screen.findByRole("button", { name: "Take me off the season" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, take me off" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This season is over, so its sign-ups can't change now."));
  });

  it("says when it didn't go through, and frees the button", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    at("/season", withSignUps([], { signUpForSeason: () => Promise.reject(new Error("offline")) }));
    fireEvent.click(await screen.findByRole("button", { name: SIGN_UP }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again."));
    expect(screen.getByRole("button", { name: SIGN_UP })).toBeEnabled();
    error.mockRestore();
  });

  it("is not offered once the season is over, nor by a store without it", async () => {
    at("/season/autumn", withSignUps([]));
    expect(await screen.findByRole("heading", { level: 1, name: "Autumn season" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: SIGN_UP })).toBeNull();
    cleanup();
    at("/season", store());
    expect(await screen.findByRole("heading", { level: 1, name: "Winter season" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: SIGN_UP })).toBeNull();
  });
});

describe("a season that is over", () => {
  // Autumn ended on 31 October and was awarded the next day.
  const autumnTable: SeasonTable = {
    season: autumn,
    standings: [standing("u-marcus", "Marcus Bell", 50), standing("u-priya", "Priya Raman", 40), standing(ME, "Ellie Park", 30)],
    openNights: [],
  };
  const honours: SeasonHonours = {
    awardedAt: "2026-11-01T02:00:00Z",
    trophies: autumnTable.standings.map((row, index) => ({
      userId: row.userId,
      displayName: row.displayName,
      place: (index + 1) as 1 | 2 | 3,
      points: row.points,
      nightsPlayed: 2,
    })),
    awards: [{ award: "meetups", userId: ME, displayName: "Ellie Park", meetups: 8 }],
  };
  const trophies = {
    loadHonours: (id: string) => Promise.resolve(id === "autumn" ? honours : NOT_AWARDED),
  } as unknown as TrophyStore;

  function open(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <AuthContext.Provider value={auth}>
          <Routes>
            <Route
              path="/season/:id"
              element={<SeasonRoute events={store({ loadSeason: (id) => Promise.resolve(id === "autumn" ? autumnTable : winterTable) })} trophies={trophies} now={() => NOW} />}
            />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
  }

  it("shows its trophies and awards above its table", async () => {
    open("/season/autumn");
    const heading = await screen.findByRole("heading", { name: "Trophies" });
    // The first visit plays the reveal; skipped, the three stand and the result is said.
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByText("First: Marcus Bell, 50 points. Second: Priya Raman, 40 points. Third: Ellie Park, 30 points.")).toBeInTheDocument();
    expect(screen.getByText("Ellie Park, 8 meetups")).toBeInTheDocument();
    expect(heading.compareDocumentPosition(screen.getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows none on a season that has not been awarded, and offers a player nothing", async () => {
    open("/season/winter");
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Trophies" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Award the trophies" })).toBeNull();
  });
});
