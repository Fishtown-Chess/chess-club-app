import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { Board, BoardPlayer, EventStore, Night, Tonight } from "../events/events";
import { onALaptop, onAPhone, phoneText } from "../test-widths";
import { NightRoute, PastNights } from "./Nights";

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
const NOW = new Date("2026-11-20T15:00:00Z");

const night = (id: string, name: string, startsAt: string, status: Night["status"] = "closed"): Night => ({
  id,
  name,
  status,
  format: "swiss",
  startsAt,
  checkinOpensAt: startsAt,
  checkinClosesAt: startsAt,
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
});
const second = night("n2", "Swiss night 2", "2026-11-20T00:00:00Z");
const first = night("n1", "Swiss night 1", "2026-11-13T00:00:00Z");

const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: 1000 });
const ellie = player(ME, "Ellie Park");
const priya = player("u-priya", "Priya Raman");
const board = (white: BoardPlayer, black: BoardPlayer, result: Board["result"]): Board => ({
  board: 1,
  gameId: "g1",
  white,
  black,
  result,
  status: "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
const played: Tonight = {
  night: second,
  attendees: [],
  rounds: [{ number: 1, boards: [board(priya, ellie, "0-1")] }],
  final: [
    { userId: ME, place: 1, gamePoints: 1, seasonPoints: 10 },
    { userId: "u-priya", place: 2, gamePoints: 0, seasonPoints: 2 },
  ],
};

function store(overrides: Partial<EventStore> = {}): EventStore {
  return {
    loadTonight: () => Promise.resolve(null),
    loadPastNights: () => Promise.resolve([second, first]),
    loadNight: (id) => Promise.resolve(id === "n2" ? played : null),
    loadSeasons: () => Promise.resolve([]),
    loadSeason: () => Promise.resolve(null),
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

function at(path: string, events: EventStore | null) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={auth}>
        <Routes>
          <Route path="/nights" element={<PastNights events={events} now={() => NOW} />} />
          <Route path="/nights/:id" element={<NightRoute events={events} now={() => NOW} />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("past nights", () => {
  it("lists every closed night, newest first, each linking to its page", async () => {
    at("/nights", store());
    expect(screen.getByRole("heading", { level: 1, name: "Past meetups" })).toBeInTheDocument();
    const links = await screen.findAllByRole("link", { name: /Swiss night/ });
    expect(links.map((link) => [phoneText(link), link.getAttribute("href")])).toEqual([
      ["Swiss night 2 Thursday, November 19", "/nights/n2"],
      ["Swiss night 1 Thursday, November 12", "/nights/n1"],
    ]);
    expect(screen.getByRole("link", { name: "Meetup" })).toHaveAttribute("href", "/");
  });

  // On a laptop the list goes wide, with a column for the day, the format, the rounds and the status.
  // The list reads no counts, so it has no players' column.
  describe("on a wide screen", () => {
    it("names each row's columns once each: the night, the day, the format, the rounds and the status", async () => {
      onALaptop();
      at("/nights", store());
      expect(await screen.findByRole("link", { name: "Swiss night 2 Thursday, November 19 Swiss 5 rounds Closed" })).toHaveAttribute("href", "/nights/n2");
    });

    it("keeps the phone's row as it was, the cells out of it", async () => {
      onAPhone();
      at("/nights", store());
      expect(await screen.findByRole("link", { name: "Swiss night 2 Thursday, November 19" })).toHaveAttribute("href", "/nights/n2");
    });

    it("has headings for the eye, with no players' column, and takes the shell's width", async () => {
      at("/nights", store());
      const list = (await screen.findAllByRole("link", { name: /Swiss night/ }))[0]!.closest("ul")!;
      expect(list).toHaveClass("past-nights", "goes-wide", "night-columns", "without-players");
      const head = list.previousElementSibling!;
      expect(head).toHaveClass("wide-head");
      expect(head).toHaveAttribute("aria-hidden", "true");
      expect([...head.children].map((cell) => cell.textContent)).toEqual(["Date", "Meetup", "Format", "Rounds", "Status", ""]);
      expect(list.closest("section")).toHaveClass("tonight", "wide");
    });
  });

  it("says so when no night has finished yet", async () => {
    at("/nights", store({ loadPastNights: () => Promise.resolve([]) }));
    expect(await screen.findByText("No meetup has finished yet. Once one is closed, its table is here.")).toBeInTheDocument();
  });

  it("says it is setting up, then that the list could not be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    at("/nights", store({ loadPastNights: () => Promise.reject(new Error("offline")) }));
    // The loading line waits 300ms before it says anything, and the load fails first.
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch that. Check your connection and reload.");
    error.mockRestore();
  });

  it("renders nothing in a build with no backend", () => {
    const { container } = at("/nights", null);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("a past night's page", () => {
  it("shows the final table and the pairings, and how the player did", async () => {
    at("/nights/n2", store());
    expect(await screen.findByRole("heading", { level: 1, name: "Swiss night 2" })).toBeInTheDocument();
    expect(screen.getByText("Thursday, November 19")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "This meetup is over. You finished 1st of 2, with 1 point, and earned 10 season points.",
    );
    // Not red: nothing about a night long over is live.
    expect(screen.getByRole("status")).toHaveClass("notice-over");
    const table = screen.getByRole("table");
    // Place, the name with each round's mark under it, the wide table's round and its tiebreaks
    // (the stylesheet shows one or the other), the points, and the season points.
    expect(within(table).getAllByRole<HTMLTableRowElement>("row").slice(1).map((row) => [...row.cells].map((cell) => cell.textContent))).toEqual([
      ["1", "Ellie Park (1000) (you)WRound 1: won.", "W2won against Priya Raman, 2nd.", "1", "0", "0", "1", "0", "", "10"],
      ["2", "Priya Raman (1000)LRound 1: lost.", "L1lost against Ellie Park, 1st.", "0", "0", "1", "0", "1", "", "2"],
    ]);
    expect(screen.getByText("Round 1", { selector: "summary" })).toBeInTheDocument();
    // The way back at the top and the foot of the page.
    const back = screen.getAllByRole("link", { name: "All past meetups" });
    expect(back.map((link) => link.getAttribute("href"))).toEqual(["/nights", "/nights"]);
    expect(back[0]!.compareDocumentPosition(screen.getByRole("heading", { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // On a laptop a past night goes wide. Which form shows is the stylesheet's
  // to decide, by the room the shell has: the wide cells are .wide-only, and the marks under each
  // name go. Whichever is hidden is display: none, so a screen reader hears each round once.
  describe("on a wide screen", () => {
    it("is a .wide screen, and its table has a column for each round and each tiebreak, in the rules' order", async () => {
      at("/nights/n2", store());
      const table = await screen.findByRole("table");
      expect(table).toHaveClass("night-table");
      expect(table.closest("section.tonight")).toHaveClass("wide");
      const headers = within(table).getAllByRole("columnheader");
      expect(headers.map((header) => header.textContent)).toEqual([
        "#Place",
        "Player",
        "R1Round 1",
        "Pts",
        "Median",
        "Solkoff",
        "Cumulative",
        "Opp. cumulative",
        "Between them",
        "Season",
      ]);
      // The round's number is shown short; a screen reader hears the word.
      expect(within(headers[2]!).getByText("R1")).toHaveAttribute("aria-hidden", "true");
      // Only the round and the tiebreaks are wide-only: the phone's columns are always there.
      expect(headers.map((header) => header.classList.contains("wide-only"))).toEqual([false, false, true, false, true, true, true, true, true, false]);
      // The phone's marks and words under the name are still there, for the narrow table.
      expect(within(table).getAllByText("Round 1: won.")[0]).toHaveClass("round-words");
      // The key says what the number beside a mark is.
      expect(screen.getByText("Beside each round's mark, the place of the player they met.")).toHaveClass("wide-note");
    });

    it("lays every round's boards out open, beside the folded ones a phone shows", async () => {
      at("/nights/n2", store());
      await screen.findByRole("table");
      const across = document.querySelector(".rounds-across")!;
      expect(within(across as HTMLElement).getByRole("heading", { level: 3, name: "Round 1" })).toBeInTheDocument();
      expect(within(across as HTMLElement).getByRole("region", { name: "Round 1" })).toHaveTextContent("Priya Raman");
      // The phone's fold is still there; the stylesheet shows one of the two.
      expect(screen.getByText("Round 1", { selector: "summary" }).closest("details")!.parentElement).toBe(across.parentElement);
    });
  });

  it("says when there is no such night", async () => {
    at("/nights/nope", store());
    expect(await screen.findByRole("heading", { level: 1, name: "No such meetup" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "All past meetups" })).toHaveLength(2);
    // A wrong or mangled address is the link's fault: nothing here is about the connection.
    expect(screen.getByText("The link may be wrong. Every meetup that has finished is in the list.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends a night still being played back to the Meetup screen, and says a cancelled one was cancelled", async () => {
    const open = at("/nights/n2", store({ loadNight: () => Promise.resolve({ ...played, night: { ...second, status: "open" }, final: null }) }));
    expect(await screen.findByText("This meetup isn't over yet. Its standings are on the Meetup screen.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("table")).toBeNull();
    open.unmount();
    at("/nights/n2", store({ loadNight: () => Promise.resolve({ ...played, night: { ...second, status: "cancelled" }, final: null }) }));
    expect(await screen.findByText("This meetup was cancelled.")).toHaveAttribute("role", "status");
  });

  // Next week's night said its standings were on the home screen.
  it("says a night still to come has not started yet", async () => {
    const nextWeek = { ...second, id: "n3", status: "open" as const, startsAt: "2026-11-27T00:00:00Z", sequence: 3 };
    at("/nights/n3", store({ loadNight: () => Promise.resolve({ night: nextWeek, attendees: [], rounds: [], final: null }) }));
    expect(await screen.findByText("This meetup hasn't started yet. It's on the Meetup screen once it's the next one.")).toHaveAttribute(
      "role",
      "status",
    );
    // Not a past night: the way back, top and foot, goes to the Meetup screen it names.
    expect(screen.getAllByRole("link", { name: "Meetup" }).map((link) => link.getAttribute("href"))).toEqual(["/", "/"]);
    expect(screen.queryByRole("link", { name: "All past meetups" })).toBeNull();
  });

  it("offers a night still to come for the calendar of a player who has a place on it, and nobody else", async () => {
    const nextWeek = { ...second, id: "n3", status: "open" as const, startsAt: "2026-11-27T00:00:00Z", sequence: 3 };
    const attendee = (signedUp: boolean) => ({ userId: ME, displayName: "Ellie Park", rating: null, signedUp, checkedIn: false });
    const coming = at("/nights/n3", store({ loadNight: () => Promise.resolve({ night: nextWeek, attendees: [attendee(true)], rounds: [], final: null }) }));
    const file = await screen.findByRole("link", { name: "Add to calendar" });
    expect(file).toHaveAttribute("download", "swiss-night-2.ics");
    // The night's calendar_sequence, so adding it again after a move outranks the feed's copy.
    expect(decodeURIComponent(file.getAttribute("href")!)).toContain("SEQUENCE:3\r\n");
    expect(screen.getByRole("link", { name: "Add to Google Calendar" })).toHaveAttribute("href", expect.stringContaining("calendar.google.com"));
    coming.unmount();
    at("/nights/n3", store({ loadNight: () => Promise.resolve({ night: nextWeek, attendees: [attendee(false)], rounds: [], final: null }) }));
    await screen.findByText("This meetup hasn't started yet. It's on the Meetup screen once it's the next one.");
    expect(screen.queryByRole("link", { name: "Add to calendar" })).toBeNull();
  });

  it("says when the night could not be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    at("/nights/n2", store({ loadNight: () => Promise.reject(new Error("offline")) }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch that.");
    error.mockRestore();
  });

  it("links to the night on the big screen, closed or still being played, and not when it was cancelled", async () => {
    const closed = at("/nights/n2", store());
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: "Show it on the big screen" })).toHaveAttribute("href", "/nights/n2/big-screen");
    closed.unmount();
    const open = at("/nights/n2", store({ loadNight: () => Promise.resolve({ ...played, night: { ...second, status: "open" }, final: null }) }));
    expect(await screen.findByRole("link", { name: "Show it on the big screen" })).toHaveAttribute("href", "/nights/n2/big-screen");
    open.unmount();
    at("/nights/n2", store({ loadNight: () => Promise.resolve({ ...played, night: { ...second, status: "cancelled" }, final: null }) }));
    await screen.findByText("This meetup was cancelled.");
    expect(screen.queryByRole("link", { name: "Show it on the big screen" })).toBeNull();
  });

  it("asks for the night in the address", async () => {
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(played));
    at("/nights/n2", store({ loadNight }));
    await screen.findByRole("table");
    expect(loadNight).toHaveBeenCalledExactlyOnceWith("n2");
  });

  it("renders nothing in a build with no backend", () => {
    const { container } = at("/nights/n2", null);
    expect(container).toBeEmptyDOMElement();
  });
});
