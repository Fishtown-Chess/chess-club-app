// The ladder page: a Ladder season's places in their quad bands, who moved,
// missed weeks, the empty ladder in the club's voice, and the way there from the season's page.
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { EventStore } from "../events/events";
import type { Season } from "../events/season";
import { FIRST_WEEK, LADDER_EMPTY, NO_MOVES_YET, type LadderTable } from "../ladder/ladder";
import { LadderRoute } from "./Ladder";
import { SeasonRoute } from "./Season";

const ME = "u-ellie";
const session: Session = { user: { id: ME, email: "ellie@example.com" }, profile: { displayName: "Ellie Park", confirmed: true }, roles: ["player"] };
const auth: AuthValue = { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
const NOW = new Date("2026-11-21T00:30:00Z");

const season: Season = { id: "s1", name: "The Ladder, autumn", startsOn: "2026-11-01", endsOn: "2027-01-10", scoringRule: "per_game", format: "ladder", leagueId: "l1" };
const row = (userId: string, displayName: string, rank: number, move: LadderTable["rows"][number]["move"], missedWeeks = 0) => ({
  userId,
  displayName,
  rank,
  quad: Math.floor((rank - 1) / 4) + 1,
  missedWeeks,
  move,
});
const table: LadderTable = {
  season,
  rows: [
    row("u-ann", "Ann Lee", 1, null),
    row("u-cy", "Cy Park", 2, "up"),
    row("u-ben", "Ben Ode", 3, null),
    row("u-dee", "Dee Moss", 4, null),
    row("u-sam", "Sam Okafor", 5, "down"),
    row(ME, "Ellie Park", 6, "new"),
    row("u-kim", "Kim Ito", 7, "down", 2),
  ],
  lastNight: { id: "n1", name: "Ladder night 1", startsAt: "2026-11-14T00:00:00Z" },
};

function store(answer: LadderTable | null, more: Partial<EventStore> = {}): EventStore {
  const nothing = () => Promise.resolve();
  return {
    loadTonight: () => Promise.resolve(null),
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve([season]),
    loadSeason: () => Promise.resolve({ season, standings: [], openNights: [] }),
    loadLadder: vi.fn(() => Promise.resolve(answer)),
    signUp: nothing,
    withdraw: nothing,
    checkIn: nothing,
    undoCheckIn: nothing,
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
    ...more,
  };
}

function show(events: EventStore, at = "/season/s1/ladder") {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/season/:id" element={<SeasonRoute events={events} now={() => NOW} />} />
          <Route path="/season/:id/ladder" element={<LadderRoute events={events} now={() => NOW} />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("the ladder", () => {
  it("lists everyone in their quad band, top first, with who moved and who missed weeks", async () => {
    show(store(table));
    expect(await screen.findByRole("heading", { level: 1, name: "The ladder" })).toBeInTheDocument();
    expect(screen.getByText(/Moves are from Ladder night 1, .*: each quad's winner up, its last place down\./)).toBeInTheDocument();
    const quad1 = screen.getByRole("region", { name: "Quad 1" });
    expect(within(quad1).getAllByRole("row").slice(1).map((r) => r.textContent)).toEqual(["1Ann LeeStayed", "2Cy ParkUp", "3Ben OdeStayed", "4Dee MossStayed"]);
    const quad2 = screen.getByRole("region", { name: "Quad 2" });
    expect(within(quad2).getByRole("row", { name: /Sam Okafor/ })).toHaveTextContent("Down");
    expect(within(quad2).getByRole("row", { name: /Ellie Park/ })).toHaveTextContent("Ellie Park (you)New");
    expect(within(quad2).getByRole("row", { name: /Kim Ito/ })).toHaveTextContent("Missed 2 weeks in a row");
    expect(screen.getByRole("link", { name: "The season's table" })).toHaveAttribute("href", "/season/s1");
  });

  it("calls everyone who stayed after the season's first night their first week, not new", async () => {
    const firstWeek = table.rows.slice(0, 6).map((r) => (r.move === null || r.move === "new" ? { ...r, move: "first" as const } : r));
    show(store({ ...table, rows: firstWeek }));
    expect(await screen.findByText(new RegExp(FIRST_WEEK))).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Quad 1" })).getByRole("row", { name: /Ann Lee/ })).toHaveTextContent("Ann LeeFirst week");
    expect(screen.queryByText("New")).not.toBeInTheDocument();
    expect(screen.getByText(/First week: seated by club rating on the season's first meetup, and stayed there\./)).not.toHaveTextContent("New:");
  });

  it("says nobody has moved before a night closes, and what fills an empty ladder", async () => {
    show(store({ ...table, lastNight: null, rows: table.rows.map((r) => ({ ...r, move: null })) }));
    expect(await screen.findByText(new RegExp(NO_MOVES_YET))).toBeInTheDocument();
    cleanupAndShow(store({ ...table, lastNight: null, rows: [] }));
    expect(await screen.findByText(LADDER_EMPTY)).toBeInTheDocument();
  });

  it("says a Swiss season has no ladder, and a wrong link is wrong", async () => {
    show(store({ ...table, season: { ...season, format: "swiss" } }));
    expect(await screen.findByRole("heading", { name: "No ladder here" })).toBeInTheDocument();
    expect(screen.getByText("This season is a Swiss, so it has a table and no ladder.")).toBeInTheDocument();
    cleanupAndShow(store(null));
    expect(await screen.findByText("The link may be wrong.")).toBeInTheDocument();
  });

  it("says so when it can't be fetched", async () => {
    show(store(null, { loadLadder: () => Promise.reject(new Error("offline")) }));
    expect(await screen.findByText("We couldn't fetch the ladder. Check your connection and reload.")).toBeInTheDocument();
  });

  it("opens from a Ladder season's page, and not from a Swiss one's", async () => {
    show(store(table), "/season/s1");
    expect(await screen.findByRole("link", { name: "The ladder" })).toHaveAttribute("href", "/season/s1/ladder");
    const swiss = { ...season, format: "swiss" as const };
    cleanupAndShow(
      store(table, { loadSeasons: () => Promise.resolve([swiss]), loadSeason: () => Promise.resolve({ season: swiss, standings: [], openNights: [] }) }),
      "/season/s1",
    );
    expect(await screen.findByRole("heading", { level: 1, name: "The Ladder, autumn" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "The ladder" })).toBeNull();
  });
});

function cleanupAndShow(events: EventStore, at?: string) {
  cleanup();
  show(events, at);
}
