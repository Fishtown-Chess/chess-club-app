import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../../auth/auth";
import type { EventStore } from "../../events/events";
import type { Season } from "../../events/season";
import { StaleError, type OrganizerNight, type OrganizerStore } from "../../organize/organize";
import { onALaptop, onAPhone } from "../../test-widths";
import { NightFormRoute, SEATED_SEASON } from "./NightForm";
import { OrganizeHome } from "./Organize";
import { SeasonFormRoute } from "./SeasonForm";

const session: Session = {
  user: { id: "u-olu", email: "olu.adeyemi@example.com" },
  profile: { displayName: "Olu Adeyemi", confirmed: true },
  roles: ["organizer"],
};
const auth: AuthValue = {
  state: { status: "signed-in", session },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};
// Friday 20 November 2026, in the afternoon in Rookwood.
const NOW = new Date("2026-11-20T18:00:00Z");
const now = () => NOW;

const winter: Season = { id: "winter", name: "Winter season", startsOn: "2026-11-07", endsOn: "2027-01-09", scoringRule: "per_game", leagueId: "club" };
const autumn: Season = { id: "autumn", name: "Autumn season", startsOn: "2026-09-05", endsOn: "2026-10-31", scoringRule: "per_game", leagueId: "club" };

const night = (id: string, name: string, status: OrganizerNight["status"], startsAt: string): OrganizerNight => ({
  id,
  name,
  status,
  format: "swiss",
  startsAt,
  checkinOpensAt: new Date(Date.parse(startsAt) - 3_600_000).toISOString(),
  checkinClosesAt: startsAt,
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  seasonId: "winter",
});
const nights = [
  night("e3", "Swiss night 3", "draft", "2026-11-27T00:00:00Z"),
  night("e2", "Swiss night 2", "open", "2026-11-21T00:00:00Z"),
  night("e1", "Swiss night 1", "closed", "2026-11-14T00:00:00Z"),
];

function organizerStore(overrides: Partial<OrganizerStore> = {}) {
  const store = {
    loadNights: vi.fn(() => Promise.resolve(nights)),
    loadNight: vi.fn((id: string) => Promise.resolve(nights.find((candidate) => candidate.id === id) ?? null)),
    createNight: vi.fn(() => Promise.resolve("e9")),
    updateNight: vi.fn(() => Promise.resolve()),
    setNightStatus: vi.fn(() => Promise.resolve()),
    createSeason: vi.fn(() => Promise.resolve("s9")),
    updateSeason: vi.fn(() => Promise.resolve()),
    findMembers: vi.fn(() => Promise.resolve([])),
    setResult: vi.fn(() => Promise.resolve()),
    reopenGame: vi.fn(() => Promise.resolve()),
    restoreReport: vi.fn(() => Promise.resolve()),
    settleClaim: vi.fn(() => Promise.resolve()),
    settleDispute: vi.fn(() => Promise.resolve()),
    deleteDraft: vi.fn(() => Promise.resolve()),
    loadSettled: vi.fn(() => Promise.resolve(new Map())),
    ...overrides,
  };
  return store;
}

function eventStore(seasons: Season[] = [winter, autumn], roundsPaired = 0): EventStore {
  const nothing = () => Promise.resolve();
  return {
    loadTonight: () => Promise.resolve(null),
    loadPastNights: () => Promise.resolve([]),
    loadNight: (id) =>
      Promise.resolve({
        night: nights.find((candidate) => candidate.id === id)!,
        attendees: [],
        rounds: Array.from({ length: roundsPaired }, (_, index) => ({ number: index + 1, boards: [] })),
        final: null,
      }),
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

/** Where the screen has sent the organizer, for the tests to read. */
function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

function show(path: string, organize: OrganizerStore, events: EventStore = eventStore()) {
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/organize" element={<OrganizeHome organize={organize} events={events} now={now} />} />
          <Route path="/organize/nights/new" element={<NightFormRoute organize={organize} events={events} now={now} />} />
          <Route path="/organize/nights/:id/edit" element={<NightFormRoute organize={organize} events={events} now={now} />} />
          <Route path="/organize/seasons/new" element={<SeasonFormRoute organize={organize} events={events} />} />
          <Route path="/organize/seasons/:id" element={<SeasonFormRoute organize={organize} events={events} />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
/**
 * Waits for the line a save that failed shows, with the keyboard on it. The form moves the keyboard
 * there in an effect, which React runs in a task of its own after it has drawn the line: on a busy
 * machine findByText hands the line back before that task has run.
 */
const keyboardOn = (line: string) => waitFor(() => expect(screen.getByText(line)).toHaveFocus());

describe("OrganizeHome", () => {
  it("is headed Nights, with New night beside the heading", async () => {
    show("/organize", organizerStore());
    const heading = await screen.findByRole("heading", { level: 1, name: "Meetups" });
    expect(heading.parentElement).toHaveClass("page-top");
    expect(within(heading.parentElement!).getByRole("link", { name: "New meetup" })).toHaveAttribute("href", "/organize/nights/new");
  });

  it("lists every night, drafts too, by day: tonight's, those coming up, and the past", async () => {
    onAPhone();
    show("/organize", organizerStore());
    const list = within(await screen.findByRole("region", { name: "Meetups" }));
    const group = (name: string) => within(list.getByRole("region", { name })).getAllByRole("link");
    // Each row names the night, its day and time and its status, in that order, for a screen reader
    // in full: the row shows the day short, in capitals.
    expect(group("Today")).toEqual([list.getByRole("link", { name: "Swiss night 2 Today, 7:00 PM Open" })]);
    expect(group("Coming up")).toEqual([list.getByRole("link", { name: "Swiss night 3 Thursday, November 26, 7:00 PM Draft" })]);
    expect(group("Past")).toEqual([list.getByRole("link", { name: "Swiss night 1 Friday, November 13, 7:00 PM Closed" })]);
    expect(list.getByRole("link", { name: /^Swiss night 2/ })).toHaveAttribute("href", "/organize/nights/e2");
    expect(list.getByRole("link", { name: /^Swiss night 3/ })).toHaveAttribute("href", "/organize/nights/e3");
    const shown = (name: RegExp) => list.getByRole("link", { name }).querySelector(".link-row-when");
    expect(shown(/^Swiss night 2/)).toHaveTextContent("Today · 7:00 PM");
    expect(shown(/^Swiss night 3/)).toHaveTextContent("Thu Nov 26 · 7:00 PM");
  });

  it("says on each row how many are coming, or played, from the list's own read", async () => {
    onAPhone();
    const counted = nights.map((n) => ({ ...n, counts: { coming: 6, here: 0, played: 14 } }));
    const organize = organizerStore({ loadNights: vi.fn(() => Promise.resolve(counted)) });
    show("/organize", organize);
    const list = within(await screen.findByRole("region", { name: "Meetups" }));
    const shown = (name: RegExp) => list.getByRole("link", { name }).querySelector(".link-row-when");
    expect(shown(/^Swiss night 2/)).toHaveTextContent("Today · 7:00 PM · 6 coming");
    expect(shown(/^Swiss night 1/)).toHaveTextContent("Fri Nov 13 · 14 played");
    // A draft has no count.
    expect(shown(/^Swiss night 3/)).toHaveTextContent("Thu Nov 26 · 7:00 PM");
    expect(list.getByRole("link", { name: "Swiss night 2 Today, 7:00 PM, 6 coming Open" })).toBeInTheDocument();
    expect(organize.loadNights).toHaveBeenCalledTimes(1);
    expect(organize.loadNight).not.toHaveBeenCalled();
  });

  it("draws tonight's open night as the one card, its status filled; a draft outlined, a closed night a muted word", async () => {
    show("/organize", organizerStore());
    const list = within(await screen.findByRole("region", { name: "Meetups" }));
    const row = (name: RegExp) => list.getByRole("link", { name }).closest("li")!;
    expect(list.getAllByRole("listitem").filter((item) => item.classList.contains("link-row-card"))).toEqual([row(/^Swiss night 2/)]);
    expect(within(row(/^Swiss night 2/)).getByText("Open")).toHaveClass("link-row-tag-filled");
    expect(within(row(/^Swiss night 3/)).getByText("Draft")).toHaveClass("link-row-tag-outlined");
    expect(within(row(/^Swiss night 1/)).getByText("Closed")).toHaveClass("link-row-tag-muted");
  });

  // On a laptop the list goes wide, a column each for the day, the format, who came, the rounds and
  // the status. The phone's line under the name gives way to the day's column.
  describe("on a wide screen", () => {
    const counted = nights.map((n) => ({ ...n, counts: { coming: 6, here: 0, played: 14 } }));

    it("names each row's columns, in order, once each, with the day and time alone in the first", async () => {
      onALaptop();
      show("/organize", organizerStore({ loadNights: vi.fn(() => Promise.resolve(counted)) }));
      const list = within(await screen.findByRole("region", { name: "Meetups" }));
      expect(list.getByRole("link", { name: "Swiss night 1 Friday, November 13, 7:00 PM Swiss 14 played 5 rounds Closed" })).toHaveAttribute("href", "/organize/nights/e1");
      expect(list.getByRole("link", { name: "Swiss night 2 Today, 7:00 PM Swiss 6 coming 5 rounds Open" })).toBeInTheDocument();
      // A draft has no count: its players' cell is empty.
      expect(list.getByRole("link", { name: "Swiss night 3 Thursday, November 26, 7:00 PM Swiss 5 rounds Draft" })).toBeInTheDocument();
    });

    it("has headings for the eye over the columns, and marks the parts that take the shell's width", async () => {
      show("/organize", organizerStore());
      const region = await screen.findByRole("region", { name: "Meetups" });
      const head = region.querySelector(".wide-head")!;
      expect(head).toHaveAttribute("aria-hidden", "true");
      expect([...head.children].map((cell) => cell.textContent)).toEqual(["Date", "Meetup", "Format", "Players", "Rounds", "Status", ""]);
      expect(region).toHaveClass("goes-wide");
      expect(region.closest("section.tonight")).toHaveClass("wide");
      expect(within(region).getAllByRole("list").every((list) => list.classList.contains("night-columns"))).toBe(true);
      // The phone's line under the name is the phone's alone; the cells are the laptop's alone.
      const row = within(region).getByRole("link", { name: /^Swiss night 1/ });
      expect(row.querySelector(".link-row-when")).toHaveClass("phone-only");
      // The day is shown short, unbroken, and said in full.
      expect([...row.querySelectorAll(".wide-only")].map((cell) => cell.textContent?.replace(/\u00a0/g, " "))).toEqual(["Fri Nov 13 · 7:00 PMFriday, November 13, 7:00 PM", "Swiss", "", "5 rounds"]);
    });
  });

  it("folds the seasons into one row at the foot that says how many are running, and lists the one under way first", async () => {
    show("/organize", organizerStore(), eventStore([autumn, winter]));
    const fold = (await screen.findByText("Seasons · 1 running")).closest("details")!;
    expect(fold).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Seasons · 1 running"));
    const links = within(fold)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/organize/seasons/"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/organize/seasons/new", "/organize/seasons/winter", "/organize/seasons/autumn"]);
  });

  it("links to what players said and to who came back, at the foot of the page", async () => {
    show("/organize", organizerStore());
    await screen.findByRole("region", { name: "Meetups" });
    expect(screen.getByRole("link", { name: "What players said" })).toHaveAttribute("href", "/organize/feedback");
    expect(screen.getByRole("link", { name: "Who came back" })).toHaveAttribute("href", "/organize/came-back");
  });

  it("says what to do first when there is nothing yet", async () => {
    show("/organize", organizerStore({ loadNights: vi.fn(() => Promise.resolve([])) }), eventStore([]));
    expect(await screen.findByText("No meetups yet. Make one, then open it so players can see it.")).toBeInTheDocument();
    expect(screen.getByText(/No seasons yet\./)).toBeInTheDocument();
  });

  it("says when the nights could not be fetched", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show("/organize", organizerStore({ loadNights: vi.fn(() => Promise.reject(new Error("offline"))) }));
    expect(await screen.findByText("We couldn't fetch that. Check your connection and reload.")).toBeInTheDocument();
  });
});

describe("the night form", () => {
  it("starts a new night today at 7 PM, in the season under way, five rounds of 10+0", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByRole("heading", { name: "New meetup" });
    expect(await screen.findByLabelText("Date")).toHaveValue("2026-11-20");
    expect(field("Starts")).toHaveValue("19:00");
    expect(field("Check-in opens")).toHaveValue("18:00");
    expect(field("Check-in closes")).toHaveValue("19:00");
    expect(field("Season")).toHaveValue("winter");
    expect(field("Rounds")).toHaveValue("5");
    expect(field("Minutes")).toHaveValue("10");
    expect(field("+ sec, added a move")).toHaveValue("0");
    expect(screen.getByText("Swiss, about 2 hours. Players see it once you open it.")).toBeInTheDocument();
  });

  it("updates the estimate with every game setting, and waits for valid settings", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByLabelText("Rounds");
    type("Rounds", "3");
    expect(screen.getByText("Swiss, about 1 hour 15 minutes. Players see it once you open it.")).toBeInTheDocument();
    type("Minutes", "15");
    expect(screen.getByText("Swiss, about 1 hour 45 minutes. Players see it once you open it.")).toBeInTheDocument();
    type("+ sec, added a move", "10");
    expect(screen.getByText("Swiss, about 2 hours 30 minutes. Players see it once you open it.")).toBeInTheDocument();
    type("+ sec, added a move", "");
    expect(screen.queryByText(/^Swiss, about/)).toBeNull();
    type("+ sec, added a move", "0");
    expect(screen.getByText("Swiss, about 1 hour 45 minutes. Players see it once you open it.")).toBeInTheDocument();
    type("Rounds", "0");
    expect(screen.queryByText(/^Swiss, about/)).toBeNull();
  });

  it("says what a night in no season means, and how to make a season", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByLabelText("Name");
    // The season under way is chosen to start with, so nothing is said.
    expect(screen.queryByRole("note", { name: "No season" })).toBeNull();
    fireEvent.change(field("Season"), { target: { value: "" } });
    const note = screen.getByRole("note", { name: "No season" });
    expect(note).toHaveTextContent("its points count toward no season table, and a closed meetup can't be moved into a season.");
    expect(within(note).getByRole("link", { name: "Make a season" })).toHaveAttribute("href", "/organize/seasons/new");
  });

  it("starts a new night in the last night's venue and address, offers the map, and saves both", async () => {
    const last = { ...nights[0]!, startsAt: "2026-12-30T00:00:00Z", location: "The Back Room", address: "1200 Main St, Rookwood, PA 19000" };
    const organize = organizerStore({ loadNights: vi.fn(() => Promise.resolve([...nights, last])) });
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    expect(field("Venue")).toHaveValue("The Back Room");
    expect(field("Address")).toHaveValue("1200 Main St, Rookwood, PA 19000");
    expect(screen.getByRole("link", { name: "Check on Google Maps" })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=The%20Back%20Room%2C%201200%20Main%20St%2C%20Rookwood%2C%20PA%2019000",
    );
    type("Address", "");
    expect(screen.queryByRole("link", { name: "Check on Google Maps" })).toBeNull();
    type("Address", "41 Elm St");
    type("Name", "Swiss night 5");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ location: "The Back Room", address: "41 Elm St" }));
  });

  it("says to make a season first when there is none", async () => {
    show("/organize/nights/new", organizerStore(), eventStore([]));
    await screen.findByLabelText("Name");
    expect(screen.getByRole("note", { name: "No season" })).toHaveTextContent(/^There's no season yet\..*Make a season first, then come back\.$/);
  });

  it("saves a new night as a draft and opens its page", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    type("Venue", "The back room");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith({
      name: "Swiss night 4",
      format: "swiss",
      autoRounds: true,
      accelerated: false,
      seasonId: "winter",
      leagueId: "club",
      location: "The back room",
      address: null,
      startsAt: "2026-11-21T00:00:00.000Z",
      checkinOpensAt: "2026-11-20T23:00:00.000Z",
      checkinClosesAt: "2026-11-21T00:00:00.000Z",
      rounds: 5,
      minutes: 10,
      increment: 0,
      spaces: null,
      spacesGraceMinutes: 5,
      boards: null,
    });
  });

  it("makes a night in a Ladder season a Ladder night, with no rounds to plan", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize, eventStore([{ ...winter, format: "ladder" }, autumn]));
    await screen.findByLabelText("Name");
    expect(screen.getByRole("radio", { name: "The Ladder" })).toBeChecked();
    expect(screen.getByText(/Its season is played as the Ladder: quads seated from the ladder/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Rounds")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Start the next round/ })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Accelerated pairings/ })).toBeNull();
    // A Ladder night's sections are its quads: it offers no rating sections.
    expect(screen.queryByRole("radio", { name: "Two, split at a club rating" })).toBeNull();
    type("Name", "Ladder night 1");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ format: "ladder", autoRounds: false, accelerated: false }));
    expect(vi.mocked(organize.createNight).mock.calls[0]?.[0]).not.toHaveProperty("splitRating");
  });

  // Accelerated pairings: a box on a Swiss night, off unless ticked.
  it("saves a Swiss night with accelerated pairings when the box is ticked, and says what they do", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Big night");
    const box = screen.getByRole("checkbox", { name: "Accelerated pairings for a big room" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(
      "Rounds 1 and 2 pair the top half by rating as a point ahead, so the strongest meet sooner. Nobody's score changes.",
    );
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ name: "Big night", format: "swiss", accelerated: true }));
  });

  it("has no accelerated pairings on a casual night, and saves none even if the box was ticked first", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Casual Thursday");
    fireEvent.click(screen.getByRole("checkbox", { name: "Accelerated pairings for a big room" }));
    fireEvent.click(screen.getByRole("radio", { name: "Social" }));
    expect(screen.queryByRole("checkbox", { name: "Accelerated pairings for a big room" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ format: "casual", accelerated: false }));
  });

  it("says what is wrong and saves nothing", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Check-in closes", "17:00");
    type("Rounds", "0");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(screen.getByText("A name needs 1 to 80 characters.")).toBeInTheDocument();
    expect(screen.getByText("Check-in has to close after it opens.")).toBeInTheDocument();
    expect(screen.getByText("Rounds are a whole number from 1 to 9.")).toBeInTheDocument();
    expect(field("Name")).toHaveAttribute("aria-invalid", "true");
    expect(organize.createNight).not.toHaveBeenCalled();
  });

  // Save is at the foot of a long form, a screen or two below the field that is wrong.
  it("puts the keyboard on the first field with a problem", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByLabelText("Name");
    type("Check-in closes", "17:00");
    type("Rounds", "0");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(field("Name")).toHaveFocus();

    // With the name put right, the next one down the form.
    type("Name", "Swiss night 4");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(field("Check-in closes")).toHaveFocus();
    expect(field("Check-in closes")).toHaveAccessibleDescription("Check-in has to close after it opens.");
  });

  it("puts the venue and address under the name, the times two across under When, and the games three across, each field with its own problem", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByLabelText("Name");
    const labels = (row: Element) => Array.from(row.querySelectorAll("label")).map((label) => label.textContent);
    expect(Array.from(document.querySelectorAll(".field-row")).map(labels)).toEqual([
      ["Date", "Starts"],
      ["Check-in opens", "Check-in closes"],
      ["Rounds", "Minutes", "+ sec, added a move"],
    ]);
    expect(screen.getByRole("group", { name: "When" })).toContainElement(field("Check-in closes"));
    expect(screen.getByRole("group", { name: "Time control" })).toContainElement(field("Rounds"));
    // Shown short: "Closes" and "+ sec", each read out in full.
    expect(document.querySelector('label[for="night-checkinCloses"] .visually-hidden')).toHaveTextContent("Check-in");
    expect(document.querySelector('label[for="night-increment"] .visually-hidden')).toHaveTextContent(", added a move");
    expect(field("Starts")).toHaveAttribute("type", "time");
    type("Starts", "");
    type("Check-in opens", "");
    type("+ sec, added a move", "200");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(field("Starts")).toHaveAccessibleDescription("Pick when the meetup starts.");
    expect(field("Check-in opens")).toHaveAccessibleDescription("Pick when check-in opens.");
    expect(field("Check-in closes")).not.toHaveAttribute("aria-invalid", "true");
    expect(field("+ sec, added a move")).toHaveAccessibleDescription("Seconds a move are a whole number from 0 to 120.");
  });

  it("takes away a field's problem as soon as the field is changed, not at the next Save", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByLabelText("Name");
    type("Check-in closes", "17:00");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(screen.getByText("A name needs 1 to 80 characters.")).toBeInTheDocument();
    type("Name", "Pilot meetup");
    expect(screen.queryByText("A name needs 1 to 80 characters.")).toBeNull();
    expect(field("Name")).toHaveAttribute("aria-invalid", "false");
    // A check-in that closes before it opens is put right from either time.
    expect(screen.getByText("Check-in has to close after it opens.")).toBeInTheDocument();
    type("Check-in opens", "16:00");
    expect(screen.queryByText("Check-in has to close after it opens.")).toBeNull();
  });

  it("has Cancel at the top left and the heading small beside it, and says Save as draft for a new night, Save for a saved one", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByLabelText("Name");
    const top = document.querySelector(".form-top")!;
    expect(within(top as HTMLElement).getByRole("link", { name: "Cancel, back to Organize" })).toHaveTextContent(/^Cancel/);
    expect(within(top as HTMLElement).getByRole("heading", { level: 1, name: "New meetup" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save as draft" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("button", { name: "Save as draft" }).closest(".form-foot")).not.toBeNull();
    cleanup();
    show("/organize/nights/e2/edit", organizerStore());
    await screen.findByLabelText("Name");
    expect(screen.getByRole("heading", { level: 1, name: "Change the meetup" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save as draft" })).toBeNull();
  });

  it("goes back to Organize without saving, or to the night when changing one", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    fireEvent.click(screen.getByRole("link", { name: "Cancel, back to Organize" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/organize");
    expect(organize.createNight).not.toHaveBeenCalled();
    cleanup();
    show("/organize/nights/e2/edit", organizerStore());
    await screen.findByLabelText("Name");
    expect(screen.getByRole("link", { name: "Cancel, back to the meetup" })).toHaveAttribute("href", "/organize/nights/e2");
  });

  it("notes a time control outside 10 to 30 minutes, and saves it all the same", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    expect(screen.queryByRole("note")).toBeNull();
    type("Minutes", "5");
    expect(screen.getByRole("note")).toHaveTextContent("Ratings are meant for games of 10 to 30 minutes each.");
    expect(screen.getByText("Swiss, about 1 hour 15 minutes. Players see it once you open it.")).toBeInTheDocument();
    type("+ sec, added a move", "5");
    expect(screen.queryByRole("note")).toBeNull();
    type("Minutes", "45");
    type("+ sec, added a move", "0");
    expect(screen.getByRole("note")).toHaveTextContent("The meetup is still rated.");
    type("Name", "Slow meetup");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await screen.findByText("/organize/nights/e9");
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ minutes: 45, increment: 0 }));
  });

  it("changes a saved night, starting from what it was saved with", async () => {
    const organize = organizerStore();
    show("/organize/nights/e2/edit", organize);
    await screen.findByRole("heading", { name: "Change the meetup" });
    expect(await screen.findByLabelText("Name")).toHaveValue("Swiss night 2");
    expect(field("Date")).toHaveValue("2026-11-20");
    // Swiss night 2 is open: players see it already, so the line stops at the estimate.
    expect(screen.getByText("Swiss, about 2 hours.")).toBeInTheDocument();
    type("Rounds", "4");
    expect(screen.getByText("Swiss, about 1 hour 45 minutes.")).toBeInTheDocument();
    expect(screen.queryByText(/once you open it/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/organize/nights/e2")).toBeInTheDocument();
    expect(organize.updateNight).toHaveBeenCalledWith("e2", expect.objectContaining({ name: "Swiss night 2", rounds: 4 }));
    expect(organize.createNight).not.toHaveBeenCalled();
  });

  it("says so when it did not save, and keeps what was typed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show("/organize/nights/new", organizerStore({ createNight: vi.fn(() => Promise.reject(new Error("offline"))) }));
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("That didn't save. Check your connection and try again.")).toBeInTheDocument();
    expect(field("Name")).toHaveValue("Swiss night 4");
  });

  // The message is under Save, which can be past the foot of the screen.
  it("puts the keyboard on the message when it did not save, each time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show("/organize/nights/new", organizerStore({ createNight: vi.fn(() => Promise.reject(new Error("offline"))) }));
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await keyboardOn("That didn't save. Check your connection and try again.");

    field("Name").focus();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await keyboardOn("That didn't save. Check your connection and try again.");
  });

  it("going straight from one night's form to another's, starts the second from its own night", async () => {
    // The second night is slow to arrive: until it does, the form must not show the first one's draft.
    let arrive!: () => void;
    const slow = new Promise<void>((resolve) => (arrive = resolve));
    const organize = organizerStore({
      loadNight: vi.fn(async (id: string) => {
        if (id === "e3") await slow;
        return nights.find((candidate) => candidate.id === id) ?? null;
      }),
    });
    const events = eventStore();
    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={["/organize/nights/e2/edit"]}>
          <Routes>
            <Route path="/organize/nights/:id/edit" element={<NightFormRoute organize={organize} events={events} now={now} />} />
          </Routes>
          <Link to="/organize/nights/e3/edit">The other meetup</Link>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(await screen.findByLabelText("Name")).toHaveValue("Swiss night 2");
    fireEvent.click(screen.getByRole("link", { name: "The other meetup" }));
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(await screen.findByText("Loading the meetup…")).toBeInTheDocument();
    await act(() => Promise.resolve().then(() => arrive()));
    expect(await screen.findByLabelText("Name")).toHaveValue("Swiss night 3");
  });

  it("says when there is no such night", async () => {
    show("/organize/nights/nope/edit", organizerStore());
    expect(await screen.findByRole("heading", { name: "No such meetup" })).toBeInTheDocument();
  });

  it("won't change a closed night: its table and the season are written", async () => {
    const organize = organizerStore();
    show("/organize/nights/e1/edit", organize);
    expect(await screen.findByText(/A closed meetup can't be changed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to the meetup" })).toHaveAttribute("href", "/organize/nights/e1");
  });

  it("fixes the date and times once round 1 is paired, and keeps the rounds already paired", async () => {
    const organize = organizerStore();
    show("/organize/nights/e2/edit", organize, eventStore([winter, autumn], 2));
    expect(await screen.findByLabelText("Date")).toBeDisabled();
    expect(field("Starts")).toBeDisabled();
    expect(field("Check-in closes")).toBeDisabled();
    expect(field("Name")).toBeEnabled();
    expect(screen.getByText(/The date and times are fixed once round 1 is paired/)).toBeInTheDocument();
    type("Rounds", "1");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("A meetup can't have fewer rounds than it has already paired.")).toBeInTheDocument();
    expect(organize.updateNight).not.toHaveBeenCalled();
  });

  it("keeps a seated Ladder night in its season, and says why and what would free it", async () => {
    const ladderSeason = { ...winter, format: "ladder" as const };
    const ladderNights = nights.map((each) => (each.id === "e2" ? { ...each, format: "ladder" as const, rounds: null } : each));
    const organize = organizerStore({ loadNight: vi.fn((id: string) => Promise.resolve(ladderNights.find((each) => each.id === id) ?? null)) });
    const seatedStore: EventStore = {
      ...eventStore([ladderSeason, autumn]),
      loadNight: (id) =>
        Promise.resolve({
          night: ladderNights.find((each) => each.id === id)!,
          attendees: [],
          rounds: [{ number: 1, boards: [] }],
          final: null,
          quads: [{ number: 1, label: "Quad 1", players: ["u1", "u2"], pick: null }],
        }),
    };
    show("/organize/nights/e2/edit", organize, seatedStore);
    const season = await screen.findByLabelText("Season");
    expect(season).toBeDisabled();
    expect(season).toHaveAccessibleDescription(SEATED_SEASON);
    // A Swiss night with rounds keeps the season box, as before.
    cleanup();
    show("/organize/nights/e2/edit", organizerStore(), eventStore([winter, autumn], 2));
    expect(await screen.findByLabelText("Season")).toBeEnabled();
  });

  it("says the database's words when it refuses to move a seated Ladder night", async () => {
    const refused = Object.assign(
      new Error("Swiss night 2 has its quads seated, so it stays in its season: the seating read that season's ladder. Take the seating back first, while nobody has played."),
      { code: "FSN01" },
    );
    const organize = organizerStore({ updateNight: vi.fn(() => Promise.reject(refused)) });
    show("/organize/nights/e2/edit", organize);
    fireEvent.change(await screen.findByLabelText("Season"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(refused.message)).toBeInTheDocument();
  });

  it("starts a saved night's box from its setting, and fixes it once round 1 is paired", async () => {
    const accelerated = nights.map((each) => (each.id === "e2" ? { ...each, accelerated: true } : each));
    const organize = organizerStore({ loadNight: vi.fn((id: string) => Promise.resolve(accelerated.find((each) => each.id === id) ?? null)) });
    show("/organize/nights/e2/edit", organize);
    const box = await screen.findByRole("checkbox", { name: "Accelerated pairings for a big room" });
    expect(box).toBeChecked();
    expect(box).toBeEnabled();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(organize.updateNight).toHaveBeenCalledWith("e2", expect.objectContaining({ accelerated: false })));
    cleanup();
    show("/organize/nights/e2/edit", organizerStore({ loadNight: organize.loadNight }), eventStore([winter, autumn], 2));
    const fixed = await screen.findByRole("checkbox", { name: "Accelerated pairings for a big room" });
    expect(fixed).toBeChecked();
    expect(fixed).toBeDisabled();
    expect(fixed).toHaveAccessibleDescription("Fixed once round 1 is paired: the top half is round 1's.");
  });

  it("says so when the night changed on another phone before the save", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show("/organize/nights/e2/edit", organizerStore({ updateNight: vi.fn(() => Promise.reject(new StaleError())) }));
    await screen.findByLabelText("Name");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("That meetup changed on another phone: it may have been closed or cancelled. Nothing was saved.")).toBeInTheDocument();
  });

  it("says so when an admin took the organizer's role away before the save", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stillOrganizer = vi.fn(() => Promise.resolve(false));
    show("/organize/nights/e2/edit", organizerStore({ updateNight: vi.fn(() => Promise.reject(new StaleError())), stillOrganizer }));
    await screen.findByLabelText("Name");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await keyboardOn("You aren't an organizer any more, so nothing was saved. If that's a mistake, ask an admin.");
    expect(stillOrganizer).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});

describe("the season form", () => {
  it("saves a new season and goes back to the list", async () => {
    const organize = organizerStore();
    show("/organize/seasons/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Spring season");
    type("First day", "2027-03-06");
    type("Last day", "2027-05-29");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/organize")).toBeInTheDocument();
    expect(organize.createSeason).toHaveBeenCalledWith({ name: "Spring season", leagueId: null, startsOn: "2027-03-06", endsOn: "2027-05-29", format: "swiss" });
  });

  it("goes back to Organize without saving", async () => {
    const organize = organizerStore();
    show("/organize/seasons/new", organize);
    await screen.findByLabelText("Name");
    expect(screen.getByRole("link", { name: "Cancel, back to Organize" })).toHaveAttribute("href", "/organize");
    cleanup();
    show("/organize/seasons/winter", organizerStore(), eventStore([autumn, winter]));
    await screen.findByLabelText("Name");
    expect(screen.getByRole("link", { name: "Cancel, back to Organize" })).toHaveAttribute("href", "/organize");
  });

  it("starts a new season as a Swiss, and can make it the Ladder", async () => {
    const organize = organizerStore();
    show("/organize/seasons/new", organize);
    expect(await screen.findByRole("radio", { name: "Swiss" })).toBeChecked();
    const ladder = screen.getByRole("radio", { name: "The Ladder" });
    expect(ladder).toBeEnabled();
    fireEvent.click(ladder);
    expect(ladder).toBeChecked();
    expect(screen.getByRole("group", { name: "Format" })).toHaveAccessibleDescription(
      "Quads of four by the ladder, three games each. Winners move up a quad and last places down, week to week.",
    );
    type("Name", "Ladder season");
    type("First day", "2027-03-06");
    type("Last day", "2027-05-29");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(organize.createSeason).toHaveBeenCalledWith({ name: "Ladder season", leagueId: null, startsOn: "2027-03-06", endsOn: "2027-05-29", format: "ladder" }),
    );
  });

  it("refuses a last day before the first", async () => {
    const organize = organizerStore();
    show("/organize/seasons/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Spring season");
    type("First day", "2027-05-29");
    type("Last day", "2027-03-06");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("The last day can't be before the first.")).toBeInTheDocument();
    expect(organize.createSeason).not.toHaveBeenCalled();
  });

  it("puts the keyboard on the first field with a problem", async () => {
    show("/organize/seasons/new", organizerStore());
    await screen.findByLabelText("Name");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(field("Name")).toHaveFocus();

    type("Name", "Spring season");
    type("First day", "2027-05-29");
    type("Last day", "2027-03-06");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(field("Last day")).toHaveFocus();
  });

  it("puts the keyboard on the message when it did not save", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show("/organize/seasons/new", organizerStore({ createSeason: vi.fn(() => Promise.reject(new Error("offline"))) }));
    await screen.findByLabelText("Name");
    type("Name", "Spring season");
    type("First day", "2027-03-06");
    type("Last day", "2027-05-29");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await keyboardOn("That didn't save. Check your connection and try again.");
  });

  it("says so when the database refuses because the organizer's role was taken away", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const refused = Object.assign(new Error("new row violates row-level security policy for table \"seasons\""), { code: "42501" });
    show("/organize/seasons/new", organizerStore({ createSeason: vi.fn(() => Promise.reject(refused)), stillOrganizer: () => Promise.resolve(false) }));
    await screen.findByLabelText("Name");
    type("Name", "Spring season");
    type("First day", "2027-03-06");
    type("Last day", "2027-05-29");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await keyboardOn("You aren't an organizer any more, so nothing was saved. If that's a mistake, ask an admin.");
    vi.restoreAllMocks();
  });

  it("says so when a change to a season saved nothing because the organizer's role was taken away", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // The policies refuse an update by changing no row: the store says that as it says a guarded write's.
    const stillOrganizer = vi.fn(() => Promise.resolve(false));
    show("/organize/seasons/winter", organizerStore({ updateSeason: vi.fn(() => Promise.reject(new StaleError())), stillOrganizer }));
    expect(await screen.findByLabelText("Name")).toHaveValue("Winter season");
    type("Last day", "2027-01-16");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await keyboardOn("You aren't an organizer any more, so nothing was saved. If that's a mistake, ask an admin.");
    expect(stillOrganizer).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("changes a season's name and dates", async () => {
    const organize = organizerStore();
    show("/organize/seasons/winter", organize);
    expect(await screen.findByLabelText("Name")).toHaveValue("Winter season");
    expect(field("Last day")).toHaveValue("2027-01-09");
    type("Last day", "2027-01-16");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("/organize");
    expect(organize.updateSeason).toHaveBeenCalledWith("winter", {
      name: "Winter season",
      leagueId: "club",
      startsOn: "2026-11-07",
      endsOn: "2027-01-16",
      format: "swiss",
    });
  });
});

describe("the night form's edges", () => {
  async function newNight(organize: OrganizerStore, events: EventStore = eventStore()) {
    show("/organize/nights/new", organize, events);
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
  }

  it("refuses a date that has passed, and saves nothing", async () => {
    const organize = organizerStore();
    await newNight(organize);
    // Last week: in the season, and gone.
    type("Date", "2026-11-13");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(screen.getByText("That date has passed. Pick today or a day to come.")).toBeInTheDocument();
    expect(field("Date")).toHaveFocus();
    expect(organize.createNight).not.toHaveBeenCalled();
  });

  it("still saves a night whose saved date has passed, when the date is left as it was", async () => {
    // A draft saved for a day that has gone by now.
    const past = night("e3", "Swiss night 3", "draft", "2026-11-14T00:00:00Z");
    const store = organizerStore({ loadNight: vi.fn(() => Promise.resolve(past)) });
    show("/organize/nights/e3/edit", store);
    expect(await screen.findByLabelText("Date")).toHaveValue("2026-11-13");
    type("Name", "Swiss night 3, renamed");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/organize/nights/e3")).toBeInTheDocument();
    expect(store.updateNight).toHaveBeenCalledWith("e3", expect.objectContaining({ name: "Swiss night 3, renamed", startsAt: "2026-11-14T00:00:00.000Z" }));
  });

  it("takes a check-in that runs past midnight, says when it closes, and saves it on the next day", async () => {
    const organize = organizerStore();
    await newNight(organize);
    type("Starts", "22:00");
    type("Check-in opens", "21:00");
    type("Check-in closes", "00:30");
    expect(screen.getByText("Check-in closes the next morning, at 12:30 AM.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await screen.findByText("/organize/nights/e9");
    expect(organize.createNight).toHaveBeenCalledWith(
      expect.objectContaining({
        startsAt: "2026-11-21T03:00:00.000Z",
        checkinOpensAt: "2026-11-21T02:00:00.000Z",
        checkinClosesAt: "2026-11-21T05:30:00.000Z",
      }),
    );
  });

  it("refuses a time the clocks skip in March, in words that say why", async () => {
    const spring: Season = { id: "spring", name: "Spring season", startsOn: "2027-03-01", endsOn: "2027-05-29", scoringRule: "per_game", leagueId: "club" };
    const organize = organizerStore();
    await newNight(organize, eventStore([winter, spring]));
    fireEvent.change(field("Season"), { target: { value: "spring" } });
    type("Date", "2027-03-14");
    type("Starts", "02:30");
    type("Check-in opens", "01:00");
    type("Check-in closes", "03:30");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(screen.getByText("There's no 2:30 AM on March 14: the clocks go forward an hour at 2 AM. Pick another time.")).toBeInTheDocument();
    expect(organize.createNight).not.toHaveBeenCalled();
  });

  it("refuses a night outside its season's days, saying the season's days, until the season or the date is changed", async () => {
    const organize = organizerStore();
    await newNight(organize);
    type("Date", "2027-03-12");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    const said = "Winter season runs from November 7, 2026 to January 9, 2027, and this meetup isn't on one of its days. Pick the season it is in, or No season.";
    expect(screen.getByText(said)).toBeInTheDocument();
    expect(field("Season")).toHaveAttribute("aria-invalid", "true");
    expect(field("Season")).toHaveFocus();
    expect(organize.createNight).not.toHaveBeenCalled();
    // Put right from the date as well as the season.
    type("Date", "2026-12-04");
    expect(screen.queryByText(said)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await screen.findByText("/organize/nights/e9");
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ seasonId: "winter" }));
  });

  it("starts a new night in no season when no season holds today, not in one that has ended", async () => {
    show("/organize/nights/new", organizerStore(), eventStore([autumn]));
    expect(await screen.findByLabelText("Season")).toHaveValue("");
  });

  it("says the database's own words when another phone got there first", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const refused = Object.assign(new Error("Winter season runs from November 7, 2026 to January 9, 2027, and this meetup is on January 15, 2027. Put the meetup in the season it falls in, or in no season."), { code: "FSN01" });
    await newNight(organizerStore({ createNight: vi.fn(() => Promise.reject(refused)) }));
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await keyboardOn("Winter season runs from November 7, 2026 to January 9, 2027, and this meetup is on January 15, 2027. Put the meetup in the season it falls in, or in no season.");
    vi.restoreAllMocks();
  });
});

describe("the season form's edges", () => {
  it("refuses a name another season has, whatever the capitals", async () => {
    const organize = organizerStore();
    show("/organize/seasons/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "winter  SEASON");
    type("First day", "2027-03-06");
    type("Last day", "2027-05-29");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("There's already a season by that name. Give this one a name of its own.")).toBeInTheDocument();
    expect(field("Name")).toHaveFocus();
    expect(organize.createSeason).not.toHaveBeenCalled();
  });

  it("refuses days that leave out one of its nights, and names it", async () => {
    const organize = organizerStore();
    show("/organize/seasons/winter", organize);
    expect(await screen.findByLabelText("Name")).toHaveValue("Winter season");
    // Swiss night 3 starts at 7 PM on Thursday, November 26, in Rookwood.
    type("Last day", "2026-11-25");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // The day carries its year once the test is run in a later one than the night's.
    expect(
      screen.getByText(
        /^Swiss night 3, on Thursday, November 26(, 2026)?, is in this season\. Keep the days around it, or move the meetup to another season first\.$/,
      ),
    ).toBeInTheDocument();
    expect(field("Last day")).toHaveFocus();
    expect(organize.updateSeason).not.toHaveBeenCalled();
    type("Last day", "2026-11-26");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("/organize");
    expect(organize.updateSeason).toHaveBeenCalledWith("winter", {
      name: "Winter season",
      leagueId: "club",
      startsOn: "2026-11-07",
      endsOn: "2026-11-26",
      format: "swiss",
    });
  });
});

describe("the night form's kind of night and its rounds", () => {
  it("makes a casual night: no rounds, no season, saved as casual in none", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Casual Thursday");
    expect(screen.getByLabelText("Rounds")).toBeInTheDocument();
    expect(screen.getByLabelText("Season")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Social" }));
    expect(screen.queryByLabelText("Rounds")).toBeNull();
    expect(screen.queryByLabelText("Season")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Start the next round by itself" })).toBeNull();
    expect(screen.queryByRole("note", { name: "No season" })).toBeNull();
    expect(
      screen.getByText("Social: one board each at the start, and a board for whoever checks in later. Then play whoever's free. No set time control: players pick their own speed."),
    ).toBeInTheDocument();
    // No time control to set on a casual night.
    expect(screen.queryByLabelText("Minutes")).toBeNull();
    expect(screen.queryByLabelText(/^\+ sec/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ name: "Casual Thursday", format: "casual", seasonId: null }));
  });

  it("asks a social meetup how many boards are in the room, and saves the count", async () => {
    // A club that runs the meetup rooms: its store has the organizer's taps.
    const organize = organizerStore({ roomTap: vi.fn(() => Promise.resolve(null)) });
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Social Sunday");
    // A Swiss night has no board count.
    expect(screen.queryByLabelText("Boards in the room")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Social" }));
    expect(field("Boards in the room")).toHaveValue("");
    expect(field("Boards in the room")).toHaveAccessibleDescription(
      "With a number, the app keeps finding games after the first one. Blank, everyone is paired once at the start.",
    );
    type("Boards in the room", "0");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(screen.getByText("Boards are a whole number from 1 to 99, or blank to pair once at the start.")).toBeInTheDocument();
    expect(field("Boards in the room")).toHaveAttribute("aria-invalid", "true");
    expect(organize.createNight).not.toHaveBeenCalled();
    type("Boards in the room", "25");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ format: "casual", boards: 25 }));
  });

  it("does not ask for a board count where the club runs no meetup rooms", async () => {
    show("/organize/nights/new", organizerStore());
    await screen.findByLabelText("Name");
    fireEvent.click(screen.getByRole("radio", { name: "Social" }));
    expect(screen.queryByLabelText("Boards in the room")).toBeNull();
  });

  it("saves a Swiss night set to start each round by hand", async () => {
    const organize = organizerStore();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    const auto = screen.getByRole("checkbox", { name: "Start the next round by itself" });
    expect(auto).toBeChecked();
    expect(screen.getByText(/As soon as a round's last result is in, the next one is paired\./)).toBeInTheDocument();
    fireEvent.click(auto);
    expect(screen.getByText("You pair each round yourself.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ format: "swiss", autoRounds: false, rounds: 5 }));
  });

  it("keeps a night's kind once a round is paired", async () => {
    show("/organize/nights/e2/edit", organizerStore(), eventStore([winter, autumn], 1));
    await screen.findByLabelText("Name");
    expect(screen.getByRole("radio", { name: "Swiss" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Social" })).toBeDisabled();
  });

  it("lets an unpaired night change its kind", async () => {
    show("/organize/nights/e3/edit", organizerStore());
    await screen.findByLabelText("Name");
    expect(screen.getByRole("radio", { name: "Swiss" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Social" })).toBeEnabled();
  });
});
