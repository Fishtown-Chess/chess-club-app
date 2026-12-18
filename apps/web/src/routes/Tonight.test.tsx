import { cleanup, act, fireEvent, render, screen, within } from "@testing-library/react";
import { useContext, type ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import {
  ClaimTooSoonError,
  GameChangedError,
  type Attendee,
  type Board,
  type BoardPlayer,
  type EventStore,
  type Night,
  type Round,
  type Tonight as TonightData,
} from "../events/events";
import { RecheckList } from "../lib/useNotOnList";
import { NightOnScreen } from "./night-on-screen";
import { Tonight } from "./Tonight";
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

// Thursday 19 November 2026. Check-in 6:00 to 7:00 PM in Rookwood, which is 23:00 to 00:00 UTC.
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
const BEFORE = new Date("2026-11-19T20:00:00Z");
const DURING = new Date("2026-11-19T23:30:00Z");
const AFTER = new Date("2026-11-20T00:30:00Z");

const person = (userId: string, displayName: string, signedUp: boolean, checkedIn: boolean): Attendee => ({
  userId,
  displayName,
  rating: null,
  signedUp,
  checkedIn,
});
const marcus = person("u-marcus", "Marcus Bell", true, true);
const priya = person("u-priya", "Priya Raman", true, false);
const me = (signedUp: boolean, checkedIn: boolean) => person(ME, "Ellie Park", signedUp, checkedIn);

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const settle = (run: () => void = () => {}) => act(() => Promise.resolve().then(run));

/** A night as a test gives it: with no rounds, and open, unless it says otherwise. */
type Fixture = Omit<TonightData, "rounds" | "final"> & { rounds?: Round[]; final?: TonightData["final"] };

/**
 * A store that hands back whatever `tonight` holds at the time, so a test can change it between
 * loads the way the database would after a write.
 */
function fakeStore(initial: Fixture | null) {
  const state = { tonight: initial, pending: deferred(), listeners: new Set<() => void>() };
  const write = vi.fn<(eventId: string, userId: string) => Promise<void>>(() => state.pending.promise);
  const store = {
    loadTonight: vi.fn<EventStore["loadTonight"]>(() =>
      Promise.resolve(state.tonight === null ? null : { rounds: [], final: null, ...state.tonight }),
    ),
    loadPastNights: vi.fn<EventStore["loadPastNights"]>(() => Promise.resolve([])),
    loadNight: vi.fn<EventStore["loadNight"]>(() => Promise.resolve(null)),
    loadSeasons: vi.fn<EventStore["loadSeasons"]>(() => Promise.resolve([])),
    loadSeason: vi.fn<EventStore["loadSeason"]>(() => Promise.resolve(null)),
    signUp: vi.fn<EventStore["signUp"]>(write),
    withdraw: vi.fn<EventStore["withdraw"]>(write),
    checkIn: vi.fn<EventStore["checkIn"]>(write),
    undoCheckIn: vi.fn<EventStore["undoCheckIn"]>(write),
    // A test that cares what a result write does to the night gives it an implementation.
    reportResult: vi.fn<EventStore["reportResult"]>(() => Promise.resolve()),
    disputeResult: vi.fn<EventStore["disputeResult"]>(() => Promise.resolve()),
    claimNoShow: vi.fn<EventStore["claimNoShow"]>(() => Promise.resolve()),
    onChange: (listener: () => void) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
  };
  return { store, state };
}

async function show(tonight: Fixture | null, at: Date, as: AuthValue = auth, cards: ReactNode = null) {
  const fake = fakeStore(tonight);
  const clock = { now: at };
  const now = () => clock.now;
  const view = render(
    <MemoryRouter>
      <AuthContext.Provider value={as}>
      <Tonight events={fake.store} now={now} cards={cards} />
    </AuthContext.Provider>
      </MemoryRouter>,
  );
  await settle();
  return { ...fake, clock, view };
}

const status = () => screen.getByRole("status").textContent;
const list = (name: string) => within(screen.getByRole("region", { name })).queryAllByRole("listitem").map((li) => li.textContent);
const button = (name: string) => screen.queryByRole("button", { name });
/**
 * What the player can tap about the night or their game, by name. The screen's own "Look again"
 * is on every state of it, so it is left out here and tested with the line it sits on.
 */
const buttons = () =>
  screen
    .queryAllByRole("button")
    .map((b) => b.textContent)
    // Not what a player does about the night: looking again, and the row that opens who's coming.
    .filter((name) => name !== "Look again" && !name?.startsWith("Who's coming"));

afterEach(() => {
  vi.useRealTimers();
});

/** A fact of the night: the words beside its label, "Date", "Time", "Venue" or "Format". */
// A fact's name is an icon for the eye and a word out of sight: the word finds it.
const fact = (label: string) => screen.getByText(label, { selector: "dt span" }).closest("dt")!.nextElementSibling!;

describe("the night itself", () => {
  it("says when and where it is and what is played, each on a labelled line, in the club's time", async () => {
    await show({ night, attendees: [] }, BEFORE);
    expect(screen.getByRole("heading", { level: 1, name: "Swiss night 2" })).toBeInTheDocument();
    expect(fact("Date")).toHaveTextContent(/^Today$/);
    // The time alone: when check-in opens is said once, on the player's own card.
    expect(fact("Time")).toHaveTextContent(/^7:00 PM$/);
    expect(fact("Venue")).toHaveTextContent(/^The back room$/);
    expect(fact("Format")).toHaveTextContent(/^5 rounds of Swiss, 10\+0$/);
  });

  it("notes a time control outside 10 to 30 minutes a game, as the organizer saw it", async () => {
    await show({ night: { ...night, timeControl: { minutes: 5, increment: 0 } }, attendees: [] }, BEFORE);
    expect(screen.getByText(/^Ratings are meant for games of 10 to 30 minutes each\./)).toHaveTextContent("The meetup is still rated.");
  });

  it("says nothing about the time control inside that range", async () => {
    await show({ night, attendees: [] }, BEFORE);
    expect(screen.queryByText(/Ratings are meant for games/)).toBeNull();
  });

  it("says the venue is to be announced when the night has none, or only a placeholder", async () => {
    await show({ night: { ...night, location: null, address: null }, attendees: [] }, BEFORE);
    expect(fact("Venue")).toHaveTextContent(/^To be announced$/);
    expect(fact("Format")).toHaveTextContent(/^5 rounds of Swiss, 10\+0$/);
    cleanup();
    for (const typed of ["TBD", " tba ", "To be announced."]) {
      await show({ night: { ...night, location: typed, address: null }, attendees: [] }, BEFORE);
      expect(fact("Venue")).toHaveTextContent(/^To be announced$/);
      cleanup();
    }
  });

  it("links a placeholder's address to the map under the address itself", async () => {
    await show({ night: { ...night, location: "TBD", address: "1200 Main St" }, attendees: [] }, BEFORE);
    expect(within(fact("Venue") as HTMLElement).getByRole("link")).toHaveTextContent("1200 Main St");
  });

  it("says so when no night is planned", async () => {
    await show(null, BEFORE);
    expect(screen.getByRole("heading", { level: 1, name: "No meetup on the calendar" })).toBeInTheDocument();
    expect(screen.getByText("When an organizer opens the next one, it shows up here.")).toBeInTheDocument();
    expect(buttons()).toEqual([]);
  });

  it("keeps how a night works a tap away, as the last row and shut: with a night, and without one", async () => {
    const { view } = await show({ night, attendees: [marcus, me(false, false)] }, BEFORE);
    const fold = () => screen.getByText("How a meetup works").closest("details")!;
    expect(fold().open).toBe(false);
    // Shut, it holds no steps and no headings of its own.
    expect(within(fold()).queryByRole("list", { hidden: true })).toBeNull();
    fold().open = true; // jsdom doesn't toggle a <details> on a click
    fireEvent(fold(), new Event("toggle"));
    expect(within(fold()).getByRole("region", { name: "A casual meetup" })).toBeInTheDocument();
    view.unmount();
    await show(null, BEFORE);
    expect(fold().open).toBe(false);
  });

  it("says a cancelled night is cancelled, and offers nothing to tap", async () => {
    await show({ night: { ...night, status: "cancelled" }, attendees: [marcus, me(true, false)] }, BEFORE);
    expect(screen.getByRole("heading", { level: 1, name: "Swiss night 2" })).toBeInTheDocument();
    expect(status()).toBe("This meetup is cancelled.");
    expect(buttons()).toEqual([]);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("says it is loading tonight while the first load is on its way", async () => {
    render(
      <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={{ ...fakeStore(null).store, loadTonight: () => new Promise(() => {}) }} now={() => BEFORE} />
      </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Loading the meetup…")).toBeInTheDocument();
  });

  it("says so when the night cannot be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={{ ...fakeStore(null).store, loadTonight: () => Promise.reject(new Error("offline")) }} now={() => BEFORE} />
      </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't fetch the meetup's details. Check your connection and reload.");
    error.mockRestore();
  });

  it("renders nothing in a build with no backend, or with nobody signed in", () => {
    const none = render(
      <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={null} />
      </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(none.container).toBeEmptyDOMElement();
    none.unmount();
    const out = render(
      <MemoryRouter>
      <AuthContext.Provider value={{ ...auth, state: { status: "signed-out" } }}>
        <Tonight events={fakeStore(null).store} />
      </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(out.container).toBeEmptyDOMElement();
  });
});

describe("an organizer's way to the night", () => {
  const organizer: AuthValue = { ...auth, state: { status: "signed-in", session: { ...session, roles: ["organizer"] } } };

  it("links an organizer straight to running the night", async () => {
    await show({ night, attendees: [] }, BEFORE, organizer);
    expect(screen.getByRole("link", { name: "Run this meetup" })).toHaveAttribute("href", "/organize/nights/n1");
  });

  it("links an organizer to making or opening a night when none is planned", async () => {
    await show(null, BEFORE, organizer);
    expect(screen.getByRole("link", { name: "Make or open a meetup" })).toHaveAttribute("href", "/organize");
  });

  it("shows a player neither", async () => {
    const withNight = await show({ night, attendees: [] }, BEFORE);
    expect(screen.queryByRole("link", { name: "Run this meetup" })).toBeNull();
    withNight.view.unmount();
    await show(null, BEFORE);
    expect(screen.queryByRole("link", { name: "Make or open a meetup" })).toBeNull();
  });
});

describe("the night in the player's calendar", () => {
  const calendarLink = () => screen.queryByRole("link", { name: "Add to calendar" });
  const googleLink = () => screen.queryByRole("link", { name: "Add to Google Calendar" });

  it("offers the night as a file and in Google Calendar, under its place, once the player is on the list", async () => {
    await show({ night: { ...night, address: "1200 Main St" }, attendees: [me(true, false), priya] }, BEFORE);
    const file = calendarLink()!;
    expect(file).toHaveAttribute("download", "swiss-night-2.ics");
    const ics = decodeURIComponent(file.getAttribute("href")!.split(",").slice(1).join(","));
    expect(ics).toContain("UID:n1@rookwood.example.com\r\n");
    expect(ics).toContain("DTSTART:20261120T000000Z\r\n");
    expect(ics).toContain("LOCATION:The back room\\, 1200 Main St\r\n");
    const google = new URL(googleLink()!.getAttribute("href")!);
    expect(google.hostname).toBe("calendar.google.com");
    expect(google.searchParams.get("text")).toBe("Swiss night 2");
    expect(googleLink()).toHaveAttribute("target", "_blank");
    // Under the line that says where and what, before the player's own card.
    const where = screen.getByRole("link", { name: "The back room, open in Google Maps" }).closest("dl")!;
    expect(where.nextElementSibling).toContainElement(file);
  });

  it("offers nothing to a player not on the list, nor once they are in the room", async () => {
    const away = await show({ night, attendees: [priya] }, BEFORE);
    expect(calendarLink()).toBeNull();
    expect(googleLink()).toBeNull();
    away.view.unmount();
    await show({ night, attendees: [me(true, true), priya] }, DURING);
    expect(calendarLink()).toBeNull();
  });

  it("offers nothing once the night has started", async () => {
    await show({ night, attendees: [me(true, false), priya] }, AFTER);
    expect(calendarLink()).toBeNull();
  });
});

describe("before check-in opens", () => {
  it("offers to count a player in, and lists who is coming", async () => {
    await show({ night, attendees: [marcus, priya] }, BEFORE);
    expect(status()).toBe("You're not on the list for this meetup yet. Are you coming?");
    expect(screen.getByText("Check-in opens at 6:00 PM.")).toBeInTheDocument();
    expect(button("Count me in")).toBeEnabled();
    expect(button("Check in")).toBeNull();
    // Nobody can be in the room yet, so there is one list. Marcus, whom an organizer checked in
    // early, is on it with everyone else.
    expect(screen.queryByRole("region", { name: "Here" })).toBeNull();
    expect(list("Coming")).toEqual(["Marcus Bell", "Priya Raman"]);
  });

  it("signs the player up, then shows them on the list", async () => {
    const { store, state } = await show({ night, attendees: [priya] }, BEFORE);
    fireEvent.click(button("Count me in")!);
    expect(store.signUp).toHaveBeenCalledExactlyOnceWith("n1", ME);
    expect(screen.getByRole("button", { name: "Adding you" })).toBeDisabled();

    state.tonight = { night, attendees: [me(true, false), priya] };
    await settle(state.pending.resolve);
    expect(status()).toBe("You're on the list. Check-in opens at 6:00 PM.");
    expect(list("Coming")).toEqual(["Ellie Park (you)", "Priya Raman"]);
    expect(button("Can't make it")).toBeEnabled();
    // One quiet row: the label says they're on the list, so the sentence's first half is
    // for a screen reader alone, and the way out sits beside it, in the same card.
    const row = button("Can't make it")!.closest(".on-list-row")!;
    expect(row.querySelector(".list-card-label")).toHaveTextContent("On the list");
    expect(row.querySelector(".visually-hidden")).toHaveTextContent("You're on the list.");
    expect(row.querySelector(".list-card-line")).toBeNull();
    expect(button("Count me in")).toBeNull();
  });

  it("takes the player off again", async () => {
    const { store, state } = await show({ night, attendees: [me(true, false), priya] }, BEFORE);
    fireEvent.click(button("Can't make it")!);
    expect(store.withdraw).toHaveBeenCalledExactlyOnceWith("n1", ME);
    expect(screen.getByRole("button", { name: "Taking you off" })).toBeDisabled();

    state.tonight = { night, attendees: [priya] };
    await settle(state.pending.resolve);
    expect(status()).toBe("You're not on the list for this meetup yet. Are you coming?");
    expect(list("Coming")).toEqual(["Priya Raman"]);
  });

  it("tells the two states apart at a glance: a red-edged card in words when not on the list, a quiet one with a tick when on it", async () => {
    const recheck = vi.fn();
    const fake = fakeStore({ night, attendees: [priya] });
    render(
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <RecheckList.Provider value={recheck}>
            <Tonight events={fake.store} now={() => BEFORE} />
          </RecheckList.Provider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    const card = () => screen.getByText(/the list/, { selector: ".list-card-label" }).closest(".list-card")!;
    expect(card()).toHaveClass("not-on-list");
    expect(card()).toHaveTextContent("Not on the list yet");
    fireEvent.click(button("Count me in")!);
    fake.state.tonight = { night, attendees: [me(true, false), priya] };
    await settle(fake.state.pending.resolve);
    expect(card()).toHaveClass("on-list");
    expect(card()).not.toHaveClass("not-on-list");
    expect(within(card() as HTMLElement).getByText("On the list")).toBeInTheDocument();
    // The strip and the dot elsewhere catch up at once.
    expect(recheck).toHaveBeenCalledOnce();
  });

  it("offers a second way in from the Coming list, and not once the player is on it", async () => {
    const { store } = await show({ night, attendees: [priya] }, BEFORE);
    const coming = within(screen.getByRole("region", { name: "Coming" }));
    expect(coming.getByText("You: not on the list yet")).toBeInTheDocument();
    fireEvent.click(coming.getByRole("button", { name: "Count me in from the list" }));
    expect(store.signUp).toHaveBeenCalledExactlyOnceWith("n1", ME);
  });

  it("has no second way in for a player already on the list", async () => {
    await show({ night, attendees: [me(true, false), priya] }, BEFORE);
    expect(screen.queryByText("You: not on the list yet")).toBeNull();
  });

  // Four lines said one thing on a new member's first screen: the steps' "3 Count me
  // in", "Your account is set up. Now tell us if you're coming.", the card's sentence, and a second
  // "Count me in" in the Coming list. The steps say the account is done; the card under them asks.
  it("says the account is done and the night isn't once, straight after a first profile save", async () => {
    const fake = fakeStore({ night, attendees: [priya] });
    render(
      <MemoryRouter initialEntries={[{ pathname: "/", state: { justSetUp: true } }]}>
        <AuthContext.Provider value={auth}>
          <Tonight events={fake.store} now={() => BEFORE} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    expect(screen.getByRole("list", { name: "Your first steps" })).toHaveTextContent("Account, done");
    expect(screen.queryByText(/Your account is set up/)).toBeNull();
    expect(status()).toBe("You're not on the list for this meetup yet. Are you coming?");
    expect(screen.getAllByRole("button", { name: /^Count me in/ }).map((b) => b.textContent)).toEqual(["Count me in"]);
    expect(screen.queryByText("You: not on the list yet")).toBeNull();
    // Who is coming is still there to read.
    expect(list("Coming")).toEqual(["Priya Raman"]);
  });

  it("shows a new player's three steps above the card on that first visit, the third still to do, until they count in", async () => {
    const fake = fakeStore({ night, attendees: [priya] });
    render(
      <MemoryRouter initialEntries={[{ pathname: "/", state: { justSetUp: true } }]}>
        <AuthContext.Provider value={auth}>
          <Tonight events={fake.store} now={() => BEFORE} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    const steps = () => screen.queryByRole("list", { name: "Your first steps" });
    // In words, never colour alone: a tick and "done" for the first two, a number and "still to do" for the third.
    expect(within(steps()!).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "✓Account, done",
      "✓Your name, done",
      "3Count me in, still to do",
    ]);
    // Above the card whose button is the third step: nothing between them.
    const card = screen.getByText("Not on the list yet").closest(".list-card")!;
    expect(steps()!.nextElementSibling).toBe(card);
    fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Count me in" }));
    fake.state.tonight = { night, attendees: [me(true, false), priya] };
    await settle(fake.state.pending.resolve);
    expect(steps()).toBeNull();
  });

  it("shows no steps on a later visit: the card, the strip and the dot do the asking then", async () => {
    await show({ night, attendees: [priya] }, BEFORE);
    expect(screen.getByText("Not on the list yet")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Your first steps" })).toBeNull();
  });

  it("shows no steps once check-in is open, where the way in is checking in, not counting in", async () => {
    const fake = fakeStore({ night, attendees: [priya] });
    render(
      <MemoryRouter initialEntries={[{ pathname: "/", state: { justSetUp: true } }]}>
        <AuthContext.Provider value={auth}>
          <Tonight events={fake.store} now={() => DURING} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    expect(button("Check in")).toBeEnabled();
    expect(screen.queryByRole("list", { name: "Your first steps" })).toBeNull();
  });

  it("names the third step as the card's button does: joining the waitlist on a full night", async () => {
    const full = {
      night: { ...night, spaces: 1 },
      attendees: [priya],
      spaces: { limit: 1, taken: 1, releasesAt: night.startsAt, released: false, waiting: [] },
    };
    const fake = fakeStore(full);
    render(
      <MemoryRouter initialEntries={[{ pathname: "/", state: { justSetUp: true } }]}>
        <AuthContext.Provider value={auth}>
          <Tonight events={fake.store} now={() => BEFORE} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    expect(within(screen.getByRole("list", { name: "Your first steps" })).getAllByRole("listitem")[2]).toHaveTextContent(
      "3Join the waitlist, still to do",
    );
  });

  it("says plainly, and quietly, that a player said they can't make it, with a way to change their mind", async () => {
    const recheck = vi.fn();
    const fake = fakeStore({ night, attendees: [me(true, false), priya] });
    render(
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <RecheckList.Provider value={recheck}>
            <Tonight events={fake.store} now={() => BEFORE} />
          </RecheckList.Provider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    fireEvent.click(button("Can't make it")!);
    expect(fake.store.withdraw).toHaveBeenCalledExactlyOnceWith("n1", ME);
    // As the database has it after: no sign-up, and the no kept.
    fake.state.tonight = { night, attendees: [priya], notComing: true };
    await settle(fake.state.pending.resolve);
    const card = () => screen.getByText(/^Not coming$|the list/, { selector: ".list-card-label" }).closest(".list-card")!;
    // Not red: nothing waits on the player. Said in words.
    expect(card()).toHaveClass("on-list");
    expect(card()).not.toHaveClass("not-on-list");
    expect(card()).toHaveTextContent("Not coming");
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("You said you can't make it.");
    expect(card()).toHaveTextContent("Changed your mind?");
    // Not asked again from the Coming list either.
    expect(screen.queryByText("You: not on the list yet")).toBeNull();
    expect(recheck).toHaveBeenCalledOnce();

    // Changing their mind is the same "Count me in", quiet here, the card's only button.
    expect(within(card() as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual(["Count me in"]);
    expect(within(card() as HTMLElement).getByRole("button", { name: "Count me in" })).not.toHaveClass("button-primary");
    fake.state.pending = deferred();
    // The store's writes share one stand-in: this one is the sign-up's own, to tell it from the withdrawal.
    const signUp = vi.fn<EventStore["signUp"]>(() => fake.state.pending.promise);
    fake.store.signUp = signUp;
    fireEvent.click(within(card() as HTMLElement).getByRole("button", { name: "Count me in" }));
    expect(signUp).toHaveBeenCalledExactlyOnceWith("n1", ME);
    fake.state.tonight = { night, attendees: [me(true, false), priya] };
    await settle(fake.state.pending.resolve);
    expect(card()).toHaveTextContent("On the list");
    expect(recheck).toHaveBeenCalledTimes(2);
  });

  // A member who never counted in had no way to say no, so the red card, the strip and
  // the dot stayed on until check-in opened. The same "no" as from the list.
  it("lets a player who never counted in say they can't make it, quietly, under the red card's button", async () => {
    const recheck = vi.fn();
    const fake = fakeStore({ night, attendees: [priya] });
    render(
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <RecheckList.Provider value={recheck}>
            <Tonight events={fake.store} now={() => BEFORE} />
          </RecheckList.Provider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    const card = () => screen.getByText(/^Not coming$|the list/, { selector: ".list-card-label" }).closest(".list-card")!;
    expect(card()).toHaveClass("not-on-list");
    // The one thing to do stays the primary button; saying no is the quiet one under it.
    expect(within(card() as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual(["Count me in", "Can't make it"]);
    expect(button("Can't make it")).not.toHaveClass("button-primary");
    fireEvent.click(button("Can't make it")!);
    expect(fake.store.withdraw).toHaveBeenCalledExactlyOnceWith("n1", ME);
    expect(screen.getByRole("button", { name: "Sending" })).toBeDisabled();
    fake.state.tonight = { night, attendees: [priya], notComing: true };
    await settle(fake.state.pending.resolve);
    expect(card()).toHaveClass("on-list");
    expect(card()).toHaveTextContent("Not coming");
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("You said you can't make it.");
    expect(screen.queryByText("You: not on the list yet")).toBeNull();
    // The strip and the dot elsewhere go at once.
    expect(recheck).toHaveBeenCalledOnce();
  });

  it("lets a player who said they can't make it check in all the same once check-in opens", async () => {
    await show({ night, attendees: [marcus], notComing: true }, DURING);
    expect(button("Check in")).toBeEnabled();
    expect(screen.queryByText("You said you can't make it.")).toBeNull();
  });

  it("shows an empty list plainly", async () => {
    await show({ night, attendees: [] }, BEFORE);
    expect(screen.getByRole("heading", { level: 2, name: "Coming · 0" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Coming" })).getByText("Nobody yet.")).toBeInTheDocument();
  });
});

describe("while check-in is open", () => {
  it("offers to check in, and splits who is here from who is still coming", async () => {
    await show({ night, attendees: [me(true, false), marcus, priya] }, DURING);
    expect(status()).toBe("Check-in is open until 7:00 PM. Tap when you're in the room.");
    expect(button("Check in")).toBeEnabled();
    expect(button("Can't make it")).toBeEnabled();
    expect(screen.getByRole("heading", { level: 2, name: "Here · 1" })).toBeInTheDocument();
    expect(list("Here")).toEqual(["Marcus Bell"]);
    expect(list("Coming")).toEqual(["Ellie Park (you)", "Priya Raman"]);
    // Each name opens that player's card; "(you)" stays beside the link, not in it.
    const coming = within(screen.getByRole("region", { name: "Coming" }));
    expect(coming.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Ellie Park", `/players/${ME}`],
      ["Priya Raman", `/players/${priya.userId}`],
    ]);
    expect(coming.getByRole("link", { name: "Ellie Park" })).toHaveClass("player-link");
  });

  it("says quietly, for everyone to see, who has asked to sit a round out", async () => {
    await show({ night, attendees: [me(true, false), marcus, { ...priya, checkedIn: true }], byeRequests: [{ userId: priya.userId, round: 3 }] }, DURING);
    expect(list("Here")).toEqual(["Marcus Bell", "Priya Raman · Sitting out round 3"]);
  });

  it("lets a player who never signed up check in all the same", async () => {
    await show({ night, attendees: [marcus] }, DURING);
    expect(button("Check in")).toBeEnabled();
    expect(button("Can't make it")).toBeNull();
  });

  it("checks the player in and moves them to the list of who is here", async () => {
    const { store, state } = await show({ night, attendees: [me(true, false), marcus] }, DURING);
    fireEvent.click(button("Check in")!);
    expect(store.checkIn).toHaveBeenCalledExactlyOnceWith("n1", ME);
    expect(screen.getByRole("button", { name: "Checking you in" })).toBeDisabled();
    // One thing at a time: the other button waits too.
    expect(button("Can't make it")).toBeDisabled();

    state.tonight = { night, attendees: [me(true, true), marcus] };
    await settle(state.pending.resolve);
    expect(status()).toBe("You're checked in. Pairings will show up here when round 1 starts.");
    expect(list("Here")).toEqual(["Ellie Park (you)", "Marcus Bell"]);
    expect(list("Coming")).toEqual([]);
    expect(button("Undo check-in")).toBeEnabled();
    expect(button("Check in")).toBeNull();
    expect(button("Can't make it")).toBeNull();
  });

  it("undoes a check-in", async () => {
    const { store, state } = await show({ night, attendees: [me(true, true), marcus] }, DURING);
    fireEvent.click(button("Undo check-in")!);
    expect(store.undoCheckIn).toHaveBeenCalledExactlyOnceWith("n1", ME);
    expect(screen.getByRole("button", { name: "Undoing" })).toBeDisabled();

    state.tonight = { night, attendees: [me(true, false), marcus] };
    await settle(state.pending.resolve);
    expect(button("Check in")).toBeEnabled();
    expect(list("Coming")).toEqual(["Ellie Park (you)"]);
  });

  it("ignores a second tap while the first is on its way", async () => {
    const { store } = await show({ night, attendees: [marcus] }, DURING);
    fireEvent.click(button("Check in")!);
    fireEvent.click(screen.getByRole("button", { name: "Checking you in" }));
    expect(store.checkIn).toHaveBeenCalledOnce();
  });

  it("says when a tap did not go through, and shows what the database says now", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, state } = await show({ night, attendees: [marcus] }, DURING);
    fireEvent.click(button("Check in")!);
    await settle(() => state.pending.reject(new Error("row-level security")));
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    expect(store.loadTonight).toHaveBeenCalledTimes(2);
    expect(button("Check in")).toBeEnabled();

    // Trying again clears the message.
    state.pending = deferred();
    fireEvent.click(button("Check in")!);
    expect(screen.queryByRole("alert")).toBeNull();
    error.mockRestore();
  });

  it("frees the button the moment a failed tap says so, while the look after it is still giving up", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, state } = await show({ night, attendees: [marcus] }, DURING);
    // The phone has lost the wifi: the write fails at once, and the look after it hangs for seconds.
    const look = deferred();
    store.loadTonight.mockImplementationOnce(() => look.promise.then(() => null));
    fireEvent.click(button("Check in")!);
    await settle(() => state.pending.reject(new Error("offline")));
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    // The button and the error agree: nothing is being checked in any more.
    expect(button("Checking you in")).toBeNull();
    expect(button("Check in")).toBeEnabled();

    // The wifi is back and the player taps again, before the first look has given up.
    state.pending = deferred();
    fireEvent.click(button("Check in")!);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button("Checking you in")).toBeDisabled();
    // The old look giving up now neither frees the button under the new tap nor blanks the screen.
    await settle(() => look.reject(new Error("offline")));
    expect(button("Checking you in")).toBeDisabled();
    state.tonight = { night, attendees: [me(false, true), marcus] };
    await settle(state.pending.resolve);
    expect(status()).toBe("You're checked in. Pairings will show up here when round 1 starts.");
    expect(store.checkIn).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    error.mockRestore();
  });

  it.each([
    ["Count me in", BEFORE, [marcus]],
    ["Can't make it", BEFORE, [me(true, false), marcus]],
    ["Undo check-in", DURING, [me(true, true), marcus]],
  ] as const)("frees %s the same way", async (name, at, attendees) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, state } = await show({ night, attendees: [...attendees] }, at);
    store.loadTonight.mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.click(button(name)!);
    await settle(() => state.pending.reject(new Error("offline")));
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through.");
    expect(button(name)).toBeEnabled();
    error.mockRestore();
  });
});

describe("after check-in has closed", () => {
  it("sends a player who is not checked in to find an organizer", async () => {
    await show({ night, attendees: [me(true, false), marcus] }, AFTER);
    expect(status()).toBe("Check-in has closed. Find an organizer and they'll add you.");
    expect(buttons()).toEqual([]);
    expect(list("Here")).toEqual(["Marcus Bell"]);
  });

  it("tells a checked-in player to wait for the pairings, with no way to undo", async () => {
    await show({ night, attendees: [me(true, true), marcus] }, AFTER);
    expect(status()).toBe("You're checked in. Pairings will show up here when round 1 starts.");
    expect(buttons()).toEqual([]);
  });
});

describe("keeping up without a reload", () => {
  it("looks again every twenty seconds, and follows the clock as check-in opens", async () => {
    vi.useFakeTimers();
    const { store, state, clock } = await show({ night, attendees: [priya] }, BEFORE);
    expect(store.loadTonight).toHaveBeenCalledOnce();
    expect(button("Count me in")).not.toBeNull();

    // Someone else signs up, and the clock passes 6:00 PM.
    state.tonight = { night, attendees: [marcus, priya] };
    clock.now = DURING;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(store.loadTonight).toHaveBeenCalledTimes(2);
    expect(store.loadTonight).toHaveBeenLastCalledWith(DURING);
    expect(button("Check in")).not.toBeNull();
    expect(list("Here")).toEqual(["Marcus Bell"]);
  });

  it("looks again when the store says something changed", async () => {
    const { store, state } = await show({ night, attendees: [] }, DURING);
    state.tonight = { night: { ...night, status: "cancelled" }, attendees: [] };
    await settle(() => state.listeners.forEach((listener) => listener()));
    expect(store.loadTonight).toHaveBeenCalledTimes(2);
    expect(status()).toBe("This meetup is cancelled.");
  });

  it("keeps what it was showing when a later look fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, state } = await show({ night, attendees: [marcus] }, DURING);
    store.loadTonight.mockRejectedValueOnce(new Error("offline"));
    await settle(() => state.listeners.forEach((listener) => listener()));
    expect(screen.getByRole("heading", { level: 1, name: "Swiss night 2" })).toBeInTheDocument();
    expect(list("Here")).toEqual(["Marcus Bell"]);
    error.mockRestore();
  });

  // How fresh the screen is: "Updated just now", a quiet "Look again", and what it says
  // when a look has failed.
  const STALE = "We couldn't fetch the meetup again, so this may be out of date. Check your connection.";
  const staleLine = () => screen.queryByText(STALE);
  const updated = () => screen.getByText(/^Updated /).textContent;
  const lookAgain = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Look again|Looking)$/ });
  /** Twenty seconds pass, and the look that is due fails or works as the store has been told. */
  const nextLook = (clock: { now: Date }) => {
    clock.now = new Date(clock.now.getTime() + 20_000);
    return act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
  };

  it("says when it last looked, and goes on saying just now while every look works", async () => {
    vi.useFakeTimers();
    const { store, clock } = await show({ night, attendees: [marcus] }, DURING);
    expect(updated()).toBe("Updated just now");
    expect(lookAgain()).toBeEnabled();
    expect(staleLine()).toBeNull();

    await nextLook(clock);
    await nextLook(clock);
    expect(store.loadTonight).toHaveBeenCalledTimes(3);
    expect(updated()).toBe("Updated just now");
    expect(staleLine()).toBeNull();
  });

  it("says how old the screen is, and that it may be out of date, when looks fail; and stops once one works", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, state, clock } = await show({ night, attendees: [marcus] }, DURING);

    // The phone loses its signal: two looks in a row fail. The screen keeps what it had.
    store.loadTonight.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    await nextLook(clock);
    expect(staleLine()).toBeInTheDocument();
    expect(updated()).toBe("Updated 20 seconds ago");
    expect(list("Here")).toEqual(["Marcus Bell"]);
    await nextLook(clock);
    expect(updated()).toBe("Updated 40 seconds ago");
    expect(screen.getAllByText(STALE)).toHaveLength(1);
    // Not an error the player has to deal with.
    expect(screen.queryByRole("alert")).toBeNull();

    // The signal is back, and someone has checked in meanwhile.
    state.tonight = { night, attendees: [marcus, { ...priya, checkedIn: true }] };
    await nextLook(clock);
    expect(staleLine()).toBeNull();
    expect(updated()).toBe("Updated just now");
    expect(list("Here")).toEqual(["Marcus Bell", "Priya Raman"]);
    error.mockRestore();
  });

  it("does not announce the line on every tick: only the out-of-date sentence is read out, once", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, clock } = await show({ night, attendees: [marcus] }, DURING);
    const line = screen.getByText(/^Updated /);
    // Its words change with the clock, so it is in no live region, alone or through a parent.
    expect(line.closest("[role], [aria-live]")).toBeNull();
    expect(lookAgain().closest("[role='status'], [role='alert'], [aria-live]")).toBeNull();

    store.loadTonight.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    await nextLook(clock);
    const sentence = staleLine();
    expect(sentence).toHaveAttribute("role", "status");
    await nextLook(clock);
    // The same element with the same words: a screen reader has nothing new to say.
    expect(staleLine()).toBe(sentence);
    expect(sentence).toHaveTextContent(STALE);
    expect(sentence).not.toHaveTextContent(/Updated/);
    error.mockRestore();
  });

  // The night's channel: a nudge brings a look, and while joined the line says Live.
  it("says Live while the night's channel is joined, and looks again soon after a nudge", async () => {
    vi.useFakeTimers();
    const fake = fakeStore({ night, attendees: [marcus] });
    let watch: NightWatch | null = null;
    let watched: string | null = null;
    const store: EventStore = {
      ...fake.store,
      watchNight(eventId: string, w: NightWatch) {
        watched = eventId;
        watch = w;
        return () => {
          watch = null;
        };
      },
    };
    const clock = { now: DURING };
    render(
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <Tonight events={store} now={() => clock.now} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    expect(watched).toBe(night.id);
    expect(updated()).toBe("Updated just now");

    act(() => {
      watch!.joined(true);
    });
    expect(screen.getByText("Live")).toBeInTheDocument();

    // Priya checks in on her phone: the database nudges, and the screen looks again.
    fake.state.tonight = { night, attendees: [marcus, { ...priya, checkedIn: true }] };
    act(() => {
      watch!.changed();
    });
    expect(fake.store.loadTonight).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SETTLE_MS + SPREAD_MS);
    });
    expect(fake.store.loadTonight).toHaveBeenCalledTimes(2);
    expect(list("Here")).toEqual(["Marcus Bell", "Priya Raman"]);

    // While joined, twenty seconds bring no look: the channel says when something changes.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(fake.store.loadTonight).toHaveBeenCalledTimes(2);

    // The channel drops: the line says how old the screen is again, and the timer is back to twenty seconds.
    act(() => {
      watch!.joined(false);
    });
    expect(screen.queryByText("Live")).toBeNull();
    expect(updated()).toMatch(/^Updated /);
  });

  it("looks again at once when asked, says Looking while it does, and shows what it found", async () => {
    const { store } = await show({ night, attendees: [marcus] }, DURING);
    const look = deferred();
    store.loadTonight.mockImplementationOnce(() =>
      look.promise.then(() => ({ night, attendees: [marcus, { ...priya, checkedIn: true }], rounds: [], final: null })),
    );
    fireEvent.click(lookAgain());
    expect(store.loadTonight).toHaveBeenCalledTimes(2);
    expect(lookAgain()).toHaveTextContent("Looking");
    expect(lookAgain()).toBeDisabled();
    // A second tap while it looks asks nothing more.
    fireEvent.click(lookAgain());
    expect(store.loadTonight).toHaveBeenCalledTimes(2);

    await settle(look.resolve);
    expect(lookAgain()).toHaveTextContent("Look again");
    expect(lookAgain()).toBeEnabled();
    expect(list("Here")).toEqual(["Marcus Bell", "Priya Raman"]);
    expect(updated()).toBe("Updated just now");
  });

  it("clears the out-of-date sentence when a look the player asked for works, and shows it when that look fails", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, clock } = await show({ night, attendees: [marcus] }, DURING);
    store.loadTonight.mockRejectedValueOnce(new Error("offline"));
    await nextLook(clock);
    expect(staleLine()).toBeInTheDocument();

    // Back in range, the player does not wait for the timer.
    clock.now = new Date(clock.now.getTime() + 5_000);
    fireEvent.click(lookAgain());
    await settle();
    expect(staleLine()).toBeNull();
    expect(updated()).toBe("Updated just now");

    // And a look asked for with no signal says so, and leaves the button ready for another go.
    store.loadTonight.mockRejectedValueOnce(new Error("offline"));
    clock.now = new Date(clock.now.getTime() + 12_000);
    fireEvent.click(lookAgain());
    await settle();
    expect(staleLine()).toBeInTheDocument();
    expect(updated()).toBe("Updated 10 seconds ago");
    expect(lookAgain()).toBeEnabled();
    error.mockRestore();
  });

  it("sits at the foot of the screen, and says it may be out of date above the player's own card", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, clock } = await show(
      { night, attendees: [me(true, true), marcus], rounds: [{ number: 1, boards: [board(1, marcusOnBoard, ellie)] }] },
      AFTER,
    );
    const above = (element: Element) => Boolean(element.compareDocumentPosition(yourGame()) & Node.DOCUMENT_POSITION_FOLLOWING);
    const line = screen.getByText(/^Updated /).closest(".updated")!;
    expect(above(line)).toBe(false);
    // The last thing on the screen.
    expect(document.querySelector("section.tonight")!.lastElementChild).toBe(line);
    store.loadTonight.mockRejectedValueOnce(new Error("offline"));
    await nextLook(clock);
    // Said once, where it is seen without scrolling: what is shown may be from before the opponent reported.
    expect(screen.getAllByText(STALE)).toHaveLength(1);
    expect(above(staleLine()!)).toBe(true);
    error.mockRestore();
  });

  it.each<[string, Fixture | null]>([
    ["with no meetup on the calendar", null],
    ["on a meetup that is over", { night: { ...night, status: "closed" }, attendees: [], final: [] }],
    ["on a cancelled meetup", { night: { ...night, status: "cancelled" }, attendees: [] }],
  ])("is there %s too", async (_where, tonight) => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, clock } = await show(tonight, BEFORE);
    expect(updated()).toBe("Updated just now");
    expect(lookAgain()).toBeEnabled();
    store.loadTonight.mockRejectedValueOnce(new Error("offline"));
    await nextLook(clock);
    expect(staleLine()).toBeInTheDocument();
    await nextLook(clock);
    expect(staleLine()).toBeNull();
    error.mockRestore();
  });

  it("stops looking once the screen is gone", async () => {
    vi.useFakeTimers();
    const { store, state, view } = await show({ night, attendees: [] }, DURING);
    view.unmount();
    expect(state.listeners.size).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(store.loadTonight).toHaveBeenCalledOnce();
  });
});

const player = (userId: string, displayName: string, rating: number | null): BoardPlayer => ({
  userId,
  displayName,
  rating,
});
const ellie = player(ME, "Ellie Park", 1180);
const priyaOnBoard = player("u-priya", "Priya Raman", 812);
const marcusOnBoard = player("u-marcus", "Marcus Bell", 1810);
const wes = player("u-wes", "Walk-in Wes", null);
/** A board. Its game id stays the same however often a test builds it, as the database's does. */
const board = (
  n: number,
  white: BoardPlayer,
  black: BoardPlayer | null,
  result: Board["result"] = null,
  status: Board["status"] = result === null ? "pending" : "final",
  more: Partial<Pick<Board, "reportedAt" | "reportedBy" | "noShowClaim" | "disputedAs" | "ratingChange" | "organizerChange">> = {},
): Board => ({
  board: n,
  gameId: `game-${n}-${white.userId}`,
  white,
  black,
  result,
  status,
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
  ...more,
});

const round1: Round = {
  number: 1,
  boards: [board(1, marcusOnBoard, ellie, "1-0"), board(2, priyaOnBoard, wes, "1/2-1/2")],
};
const here = [me(true, true), marcus, { ...priya, checkedIn: true }];
const tonightWith = (round2: Board[], attendees: Attendee[] = here, rounds = 5) => ({
  night: { ...night, rounds },
  attendees,
  rounds: [round1, { number: 2, boards: round2 }],
});
const yourGame = () => screen.getByRole("status", { name: "Your game" });

describe("once a round is paired", () => {
  it("leads with the player's board: its number, both players with their colour and rating, and one plain sentence", async () => {
    await show(tonightWith([board(1, marcusOnBoard, wes), board(4, priyaOnBoard, ellie)]), DURING);
    expect(yourGame()).toHaveTextContent(/^Your board 4/);
    expect(yourGame().querySelector(".your-board")).toHaveTextContent(/^4$/);
    // White first, each on a row of their own with the club rating at the right.
    const players = within(yourGame()).getAllByRole("listitem");
    expect(players.map((row) => row.textContent)).toEqual(["White: Priya Raman 812", "Black: Ellie Park (you) 1180"]);
    expect(players[0]!.querySelector(".your-player-rating")).toHaveTextContent(/^812$/);
    // A square for the colour, filled for White and outlined for Black; a screen reader hears the word.
    expect(players[0]!.querySelector(".colour-mark")).toHaveClass("colour-white");
    expect(players[1]!.querySelector(".colour-mark")).toHaveClass("colour-black");
    expect(players[1]!.querySelector(".colour-mark")).toHaveAttribute("aria-hidden", "true");
    // The names are isolated, so one written right to left keeps to its side.
    expect(players[0]!.querySelector("bdi")).toHaveTextContent(/^Priya Raman$/);
    expect(yourGame()).toHaveTextContent("You have Black. 10+0.");
    // Check-in is behind them, so it no longer asks.
    expect(button("Undo check-in")).toBeNull();
    expect(list("Round 2")).toEqual([
      "Board 1 White: Marcus Bell 1810 Playing Black: Walk-in Wes",
      "Board 4 White: Priya Raman 812 Playing Black: Ellie Park (you) 1180",
    ]);
  });

  it("says White when they have White, and the night's time control as it is", async () => {
    const first = await show(tonightWith([board(1, ellie, priyaOnBoard)]), DURING);
    expect(yourGame()).toHaveTextContent(/^Your board 1/);
    expect(within(yourGame()).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "White: Ellie Park (you) 1180",
      "Black: Priya Raman 812",
    ]);
    expect(yourGame()).toHaveTextContent("You have White. 10+0.");
    first.view.unmount();
    const quick = tonightWith([board(1, ellie, priyaOnBoard)]);
    await show({ ...quick, night: { ...quick.night, timeControl: { minutes: 25, increment: 1 } } }, DURING);
    expect(yourGame()).toHaveTextContent("You have White. 25+1.");
  });

  // A first bye of the night is a point without a game, a win's worth.
  it("says a first bye of the night counts as a win", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, null, "+/-")]), DURING);
    expect(yourGame()).toHaveTextContent("Bye");
    expect(yourGame()).toHaveTextContent(
      "There's an odd number in the room, so each round one person sits out. Your first bye of the meetup counts as a win. This round it's you.",
    );
    // Not "a point without a game": a second bye on the same night scores nothing.
    expect(list("Round 2")[1]).toBe("Board 2 White: Ellie Park (you) 1180 Bye Sitting out this round");
  });

  it("says a second bye on the same night scores nothing, and a bye asked for earlier does not make it one", async () => {
    const byeIn = (result: "+/-" | "1/2-1/2"): Round => ({ number: 1, boards: [board(1, marcusOnBoard, priyaOnBoard, "1-0"), board(2, ellie, null, result)] });
    const second = { ...tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, null, "+/-")]), rounds: [byeIn("+/-"), { number: 2, boards: [board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, null, "+/-")] }] };
    const first = await show(second, DURING);
    expect(yourGame()).toHaveTextContent(
      "There's an odd number in the room, so each round one person sits out. This round it's you again. A second bye at the same meetup scores nothing.",
    );
    expect(yourGame()).not.toHaveTextContent("counts as a win");
    first.view.unmount();
    // Once the round is over.
    const over = await show({ ...second, rounds: [second.rounds[0]!, { number: 2, boards: [board(1, marcusOnBoard, priyaOnBoard, "1-0"), board(2, ellie, null, "+/-")] }] }, AFTER);
    expect(yourGame()).toHaveTextContent("Round 2 was yours again. A second bye at the same meetup scores nothing.");
    over.view.unmount();
    // A bye she asked for in round 1 is a different thing, and leaves this one her first.
    await show({ ...second, rounds: [byeIn("1/2-1/2"), second.rounds[1]!] }, DURING);
    expect(yourGame()).toHaveTextContent("Your first bye of the meetup counts as a win. This round it's you.");
  });

  it("says a bye the player asked for is worth no points, and the boards list tells it from the odd-room bye", async () => {
    // The database writes a requested bye as a final 1/2-1/2 with no Black.
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, null, "1/2-1/2")]), DURING);
    expect(yourGame()).toHaveTextContent("Bye");
    expect(yourGame()).toHaveTextContent("You asked to sit this round out, so there are no points for it.");
    // The row as it is laid out: White's side, "Sat out" in the middle, and why on Black's side,
    // on the screen and not only to a screen reader.
    expect(list("Round 2")[1]).toBe("Board 2 White: Ellie Park (you) 1180 Sat out Asked to sit this round out");
    const why = screen.getByText("Asked to sit this round out");
    expect(why).toHaveClass("board-side", "board-black", "muted");
    expect(why).not.toHaveClass("visually-hidden");
    // While the round is on the other boards fold behind one row, as they do for the odd-room bye.
    expect(screen.getByText("1 board and the bye").closest("details")).not.toHaveAttribute("open");
  });

  it("tells a player who checked in after the pairing that they sit this one out", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)]), DURING);
    expect(yourGame()).toHaveTextContent(
      "You're not in this round: it was paired before you checked in. You'll be on a board in the next one.",
    );
    expect(screen.queryByText(/^Board \d/)).toBeNull();
  });

  it.each([
    ["while the round they missed is played", [board(1, marcusOnBoard, priyaOnBoard)], 5, DURING],
    ["once that round is over", [board(1, marcusOnBoard, priyaOnBoard, "1-0")], 5, AFTER],
    ["in the last round", [board(1, marcusOnBoard, priyaOnBoard)], 2, DURING],
  ] as const)("says first that they are checked in, %s: all they can tap is I'm leaving", async (_when, round2, rounds, at) => {
    await show(tonightWith([...round2], here, rounds), at);
    // Straight under the round, before why they have no board.
    expect(yourGame()).toHaveTextContent(/^Round 2(, done)?You're checked in\.You('re not| weren't) in /);
    expect(buttons()).toEqual(["I'm leaving"]);
  });

  it("shows a player who is not checked in the pairings, and no board of their own", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)], [me(true, false), marcus]), DURING);
    expect(screen.queryByRole("status", { name: "Your game" })).toBeNull();
    expect(status()).toBe("Check-in is open until 7:00 PM. Tap when you're in the room.");
    expect(list("Round 2")).toEqual(["Board 1 White: Marcus Bell 1810 Playing Black: Priya Raman 812"]);
  });

  it("between rounds, gives the result and says the next round is coming", async () => {
    await show(tonightWith([board(1, marcusOnBoard, wes, "1-0"), board(4, priyaOnBoard, ellie, "1-0")]), AFTER);
    expect(yourGame()).toHaveTextContent(/^Your board 4/);
    expect(yourGame()).toHaveTextContent("You had Black.");
    expect(yourGame()).not.toHaveTextContent(/\d\+\d/);
    expect(yourGame()).toHaveTextContent("Priya Raman won this one.");
    // Between rounds every board is open, under its heading.
    expect(screen.getByRole("heading", { level: 2, name: "Round 2, all boards" })).toBeInTheDocument();
    expect(screen.queryByText(/^All \d+ boards$/)).toBeNull();
    expect(yourGame()).toHaveTextContent("Round 3 shows up here when it's paired.");
  });

  it("after the last round, says the table is final when the night is closed", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, "1/2-1/2")], here, 2), AFTER);
    expect(yourGame()).toHaveTextContent("You drew with Priya Raman.");
    expect(yourGame()).toHaveTextContent("That was the last round. The table is final when an organizer closes the meetup.");
  });

  it("keeps the rounds before, with their results", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard)]), DURING);
    expect(screen.getByText("Round 1", { selector: "summary" })).toBeInTheDocument();
    expect(list("Round 1")).toEqual([
      "Board 1 White: Marcus Bell 1810 1-0 Black: Ellie Park (you) 1180",
      "Board 2 White: Priya Raman 812 ½-½ Black: Walk-in Wes",
    ]);
    // An earlier round is neither live nor waiting on the player: their board there is marked as
    // past, its edge paper; the round in play keeps the red one (rule 2).
    const ownIn = (round: string) => within(screen.getByRole("region", { name: round })).getByText("(you)").closest(".board");
    expect(ownIn("Round 1")).toHaveClass("mine", "over");
    expect(ownIn("Round 2")).toHaveClass("mine");
    expect(ownIn("Round 2")).not.toHaveClass("over");
  });

  it("picks up a new round without a reload", async () => {
    vi.useFakeTimers();
    const { state } = await show({ night, attendees: here }, DURING);
    expect(status()).toBe("You're checked in. Pairings will show up here when round 1 starts.");
    state.tonight = { night, attendees: here, rounds: [round1] };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(yourGame()).toHaveTextContent("Black: Ellie Park (you) 1180");
    expect(yourGame()).toHaveTextContent("You had Black.");
    expect(yourGame()).toHaveTextContent("Marcus Bell won this one.");
  });

  it("says whose bye it was once the round is over", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard, "1-0"), board(2, ellie, null, "+/-")]), AFTER);
    expect(yourGame()).toHaveTextContent("Round 2 was yours.");
    expect(yourGame()).toHaveTextContent("Round 3 shows up here when it's paired.");
  });

  it("after the last round, tells a late arrival they missed it", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard, "1-0")], here, 2), AFTER);
    expect(yourGame()).toHaveTextContent("You weren't in the last round: it was paired before you checked in.");
  });

  it("tells a late arrival the round they missed is over, and when they play", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard, "1-0")]), AFTER);
    expect(yourGame()).toHaveTextContent(
      "You weren't in this round: it was paired before you checked in. You'll be on a board in round 3.",
    );
  });

  it("tells a late arrival during the last round that there is no next one", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)], here, 2), DURING);
    expect(yourGame()).toHaveTextContent("You're not in the last round: it was paired before you checked in.");
  });
});

describe("leaving partway through the night", () => {
  it("lets a checked-in player leave after the round, asking first", async () => {
    const { store, state } = await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, wes, "1-0")]), DURING);
    fireEvent.click(screen.getByRole("button", { name: "I'm leaving" }));
    expect(screen.getByText("Leave after round 2? You won't be paired again, and your games count.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(store.undoCheckIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "I'm leaving" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, I'm leaving" }));
    expect(store.undoCheckIn).toHaveBeenCalledWith("n1", ME);
    await settle(() => state.pending.resolve());
  });

  it("tells a player who has left that their games count, and how to come back", async () => {
    const gone = { ...me(true, false), leftAfterRound: 1 };
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)], [gone, marcus, { ...priya, checkedIn: true }]), AFTER);
    expect(status()).toBe('You left after round 1. Your games count. Back? Tap "I\'m back in" and you\'re paired from the next round.');
    expect(button("I'm leaving")).toBeNull();
    // Coming back is checking in again, by themselves, though check-in has closed.
    expect(button("I'm back in")).toBeEnabled();
  });

  it("says on the game card that a player who left during the round won't be in the next", async () => {
    const gone = { ...me(true, false), leftAfterRound: 2 };
    await show(
      tonightWith([board(1, marcusOnBoard, priyaOnBoard, "1-0"), board(2, ellie, wes, "1-0")], [gone, marcus, { ...priya, checkedIn: true }]),
      DURING,
    );
    expect(yourGame()).toHaveTextContent("You left after round 2. Your games count.");
    expect(yourGame()).not.toHaveTextContent("Round 3 shows up here");
    expect(button("I'm leaving")).toBeNull();
  });

  // "How the night works" said there was no game left, and home went on "Check-in is
  // open... Tap when you're in the room." with a "Check in" for no round at all.
  it("tells a player not checked in once the last round is paired that no game is left, with nothing to tap", async () => {
    const lateRoom = [{ ...me(true, false) }, marcus, { ...priya, checkedIn: true }];
    const { view } = await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)], lateRoom, 2), DURING);
    expect(status()).toBe("The last round has been paired, so there's no game left for you today.");
    expect(button("Check in")).toBeNull();
    expect(button("Can't make it")).toBeNull();
    view.unmount();
    // Before the last round it is as it was: they play from the next one.
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)], lateRoom, 3), DURING);
    expect(button("Check in")).toBeEnabled();
  });

  it("waits until the player's own game has a result", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, wes)]), DURING);
    expect(button("I'm leaving")).toBeNull();
  });

  it("lets a player leave once their result is reported, even one from before reports were final at once still waiting", async () => {
    const reported = await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, wes, "1-0", "submitted", { reportedBy: ME })]), DURING);
    expect(yourGame()).toHaveTextContent("You beat Walk-in Wes.");
    fireEvent.click(screen.getByRole("button", { name: "I'm leaving" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, I'm leaving" }));
    expect(reported.store.undoCheckIn).toHaveBeenCalledWith("n1", ME);
    await settle(() => reported.state.pending.resolve());
    reported.view.unmount();
    // The other player's report, waiting on this one: with no confirm step there is nothing to
    // answer unless it's wrong, and it stands by itself, so they can leave too.
    const theirs = await show(
      tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, wes, "0-1", "submitted", { reportedBy: "u-wes" })]),
      DURING,
    );
    expect(buttons()).toEqual(["That's wrong", "I'm leaving"]);
    fireEvent.click(screen.getByRole("button", { name: "I'm leaving" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, I'm leaving" }));
    expect(theirs.store.undoCheckIn).toHaveBeenCalledWith("n1", ME);
  });

  it("waits while a claim that the opponent isn't here is with an organizer", async () => {
    const claim = { id: "c1", claimedBy: ME, absentUserId: "u-wes" };
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, wes, "1-0", "submitted", { reportedBy: ME, noShowClaim: claim })]), DURING);
    expect(button("I'm leaving")).toBeNull();
  });

  it("offers no leaving before round 1 is paired: that is still undoing the check-in", async () => {
    await show({ night, attendees: [me(true, true), marcus] }, DURING);
    expect(button("I'm leaving")).toBeNull();
    expect(button("Undo check-in")).not.toBeNull();
  });
});

describe("a player's result", () => {
  // Ellie has White against Priya on board 1 of round 2.
  const mine = (
    result: Board["result"] = null,
    status: Board["status"] = result === null ? "pending" : "final",
    more: Partial<Pick<Board, "reportedAt" | "reportedBy" | "noShowClaim" | "disputedAs" | "disputedBy" | "ratingChange" | "pairedAt">> = {},
  ) => tonightWith([board(1, ellie, priyaOnBoard, result, status, more), board(2, marcusOnBoard, wes)]);
  const asBlack = (result: Board["result"] = null, status: Board["status"] = result === null ? "pending" : "final") =>
    tonightWith([board(1, priyaOnBoard, ellie, result, status), board(2, marcusOnBoard, wes)]);
  const asBlackWith = (result: Board["result"], ratingChange: Board["ratingChange"]) =>
    tonightWith([board(1, priyaOnBoard, ellie, result, "final", { ratingChange }), board(2, marcusOnBoard, wes)]);
  const GAME = "game-1-u-ellie";
  // Who the dispute's words name, White first.
  const NAMES = { white: "Ellie Park", black: "Priya Raman" };
  const click = async (name: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await settle();
  };

  describe("nobody has reported", () => {
    it("offers I won, Draw and I lost, and a way to say the opponent isn't here", async () => {
      await show(mine(), DURING);
      // "When it ends" names the three answers, all three the same weight.
      const answers = screen.getByRole("group", { name: "When it ends" });
      expect(within(answers).getAllByRole("button").map((b) => b.textContent)).toEqual(["I won", "Draw", "I lost"]);
      for (const answer of within(answers).getAllByRole("button")) expect(answer).toHaveClass("button", { exact: true });
      expect(buttons()).toEqual(["I won", "Draw", "I lost", "My opponent isn't here"]);
      expect(yourGame()).not.toHaveTextContent("When it ends");
    });

    it("says when the player can say their opponent isn't here, until five minutes after pairing", async () => {
      await show(mine(null, "pending", { pairedAt: new Date(Date.now() - 60_000).toISOString() }), DURING);
      expect(buttons()).toEqual(["I won", "Draw", "I lost"]);
      expect(screen.getByText(/You can say Priya Raman isn't here from \d{1,2}:\d{2}/)).toBeInTheDocument();
      cleanup();
      await show(mine(null, "pending", { pairedAt: new Date(Date.now() - 6 * 60_000).toISOString() }), DURING);
      expect(buttons()).toEqual(["I won", "Draw", "I lost", "My opponent isn't here"]);
    });

    it("asks before it reports, and goes back without writing anything", async () => {
      const { store } = await show(mine(), DURING);
      await click("I won");
      expect(screen.getByText("Report that you beat Priya Raman?")).toHaveFocus();
      expect(screen.getByText("It counts straight away. If it's wrong, either of you can say so until the meetup closes.")).toBeInTheDocument();
      expect(buttons()).toEqual(["Report it", "Go back"]);
      await click("Go back");
      expect(screen.getByText("When it ends")).toHaveFocus();
      expect(buttons()).toEqual(["I won", "Draw", "I lost", "My opponent isn't here"]);

      await click("Draw");
      expect(screen.getByText("Report a draw with Priya Raman?")).toBeInTheDocument();
      await click("Go back");
      await click("I lost");
      expect(screen.getByText("Report that Priya Raman won?")).toBeInTheDocument();
      expect(store.reportResult).not.toHaveBeenCalled();
    });

    it("reports from the player's side of the board, and the result counts at once", async () => {
      const { store, state } = await show(mine(), DURING);
      store.reportResult.mockImplementation(() => {
        state.tonight = mine("1-0", "final", { reportedBy: ME });
        return Promise.resolve();
      });
      await click("I won");
      await click("Report it");
      expect(store.reportResult).toHaveBeenCalledWith(GAME, ME, "1-0");
      expect(yourGame()).toHaveTextContent("You beat Priya Raman.");
      expect(yourGame()).not.toHaveTextContent(/stands|confirm|waiting/i);
      // Nothing waits: a quiet way to say their own report is wrong, and a way to leave.
      expect(buttons()).toEqual(["That's wrong", "I'm leaving"]);
      expect(button("That's wrong")).toHaveClass("button-quiet");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    // "Report it" goes once the report is in, and focus fell to the top of the page.
    it("keeps the keyboard on the card when the button it was on goes", async () => {
      const { store, state } = await show(mine(), DURING);
      store.reportResult.mockImplementation(() => {
        state.tonight = mine("1-0", "final", { reportedBy: ME });
        return Promise.resolve();
      });
      await click("I won");
      screen.getByRole("button", { name: "Report it" }).focus();
      await click("Report it");
      expect(yourGame()).toHaveTextContent("You beat Priya Raman.");
      expect(yourGame()).toHaveFocus();
    });

    it("leaves focus alone when the game moves on while the player is elsewhere on the page", async () => {
      const { state } = await show(mine(), DURING);
      const elsewhere = screen.getByRole("link", { name: "Past meetups" });
      elsewhere.focus();
      state.tonight = mine("0-1", "final", { reportedBy: "u-priya" });
      await act(async () => {
        for (const listener of state.listeners) listener();
        await Promise.resolve();
      });
      await settle();
      expect(yourGame()).toHaveTextContent("Priya Raman won this one.");
      expect(elsewhere).toHaveFocus();
    });

    it.each([
      ["I won", "0-1"],
      ["Draw", "1/2-1/2"],
      ["I lost", "1-0"],
    ])("writes %s as Black as %s", async (say, result) => {
      const { store } = await show(asBlack(), DURING);
      await click(say);
      await click("Report it");
      expect(store.reportResult).toHaveBeenCalledWith("game-1-u-priya", ME, result);
    });

    it("says it is reporting, and holds every button, until the write is through", async () => {
      const { store, state } = await show(mine(), DURING);
      const write = deferred();
      store.reportResult.mockImplementation(() => write.promise);
      await click("I won");
      await click("Report it");
      expect(button("Reporting")).toBeDisabled();
      expect(button("Go back")).toBeDisabled();
      state.tonight = mine("1-0", "final", { reportedBy: ME });
      await settle(write.resolve);
      expect(yourGame()).toHaveTextContent("You beat Priya Raman.");
    });

    it("says it didn't go through when the write fails, and keeps the question open", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const { store } = await show(mine(), DURING);
      store.reportResult.mockRejectedValue(new Error("offline"));
      await click("I won");
      await click("Report it");
      expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
      expect(button("Report it")).toBeEnabled();
      error.mockRestore();
    });

    it("frees Report it the moment the write fails, while the look after it is still giving up", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const { store } = await show(mine(), DURING);
      store.reportResult.mockRejectedValue(new Error("offline"));
      await click("I won");
      // On a connection that has gone, the look after the failed write hangs for seconds.
      store.loadTonight.mockImplementationOnce(() => new Promise(() => {}));
      await click("Report it");
      expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
      // The button and the error agree: nothing is being reported any more.
      expect(button("Reporting")).toBeNull();
      expect(button("Report it")).toBeEnabled();
      expect(button("Go back")).toBeEnabled();
      error.mockRestore();
    });
  });

  describe("the race: both players report at the same moment", () => {
    it("shows the second player the first report to answer, not an error", async () => {
      const { store, state } = await show(mine(), DURING);
      // Priya's report got there first; Ellie's meets it and is refused.
      store.reportResult.mockImplementation(() => {
        state.tonight = mine("0-1", "final", { reportedBy: "u-priya" });
        return Promise.reject(new GameChangedError());
      });
      await click("I won");
      await click("Report it");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(yourGame()).toHaveTextContent("Priya Raman reported first. If that's wrong, say so.");
      expect(yourGame()).toHaveTextContent("Priya Raman won this one.");
      expect(buttons()).toEqual(["That's wrong", "I'm leaving"]);

      // Saying so moves the game on, and the line about the race goes with it.
      store.disputeResult.mockImplementation(() => {
        state.tonight = mine("0-1", "final", { reportedBy: "u-priya", disputedBy: ME, disputedAs: "Ellie Park won (1-0)." });
        return Promise.resolve();
      });
      await click("That's wrong");
      await click("I won");
      expect(store.disputeResult).toHaveBeenCalledWith(GAME, ME, "1-0", NAMES);
      expect(yourGame()).not.toHaveTextContent("reported first");
      expect(yourGame()).toHaveTextContent("You said that's wrong. It counts as it is until an organizer looks.");
    });

    it("calls a refusal that left the game where it was a failure, so nothing is hidden", async () => {
      const { store } = await show(mine(), DURING);
      store.reportResult.mockRejectedValue(new GameChangedError());
      await click("I won");
      await click("Report it");
      expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through.");
    });

    it("calls it a failure too when the night cannot be loaded again after", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const { store } = await show(mine(), DURING);
      store.reportResult.mockRejectedValue(new GameChangedError());
      store.loadTonight.mockRejectedValue(new Error("offline"));
      await click("I won");
      await click("Report it");
      expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through.");
      error.mockRestore();
    });
  });

  // An organizer takes back a round nobody has played on yet, to pair it again with a late arrival.
  // A player who had its game on screen can still tap: the database refuses a write about a game
  // that is gone the way it refuses one about a game that moved on.
  describe("a round taken back while the player was reporting", () => {
    const TAKEN_BACK = "An organizer took round 2 back before that got there. It shows up here when it's paired again.";
    const PAIRED_AGAIN = "An organizer paired round 2 again before that got there. Here it is as it stands now.";
    const afterRound1 = { night, attendees: here, rounds: [round1] };
    // The same round, paired again with Wes in it: new games, so new ids.
    const round2Again = tonightWith([
      { ...board(1, wes, ellie), gameId: "game-again-1" },
      { ...board(2, marcusOnBoard, priyaOnBoard), gameId: "game-again-2" },
    ]);

    it("says the round was taken back, not that the connection failed, and when the board comes back", async () => {
      const { store, state } = await show(mine(), DURING);
      store.reportResult.mockImplementation(() => {
        state.tonight = afterRound1;
        return Promise.reject(new GameChangedError());
      });
      await click("I won");
      await click("Report it");
      expect(store.reportResult).toHaveBeenCalledWith(GAME, ME, "1-0");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByText(/Check your connection/)).toBeNull();
      const line = screen.getByText(TAKEN_BACK);
      expect(line).toHaveAttribute("role", "status");
      // The card is round 1's again, and the line sits above it, where the tap was.
      expect(screen.getByText("Round 1 of 5")).toBeInTheDocument();
      expect(yourGame()).toHaveTextContent("You had Black.");
      expect(line.compareDocumentPosition(yourGame()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("stops saying so once the round is paired again and the player's board is back", async () => {
      vi.useFakeTimers();
      const { store, state } = await show(mine(), DURING);
      store.reportResult.mockImplementation(() => {
        state.tonight = afterRound1;
        return Promise.reject(new GameChangedError());
      });
      await click("I won");
      await click("Report it");
      expect(screen.getByText(TAKEN_BACK)).toBeInTheDocument();

      state.tonight = round2Again;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(screen.queryByText(TAKEN_BACK)).toBeNull();
      expect(yourGame()).toHaveTextContent("White: Walk-in WesBlack: Ellie Park (you) 1180You have Black.");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says when a claim opens if the database finds it too soon, and nothing failed", async () => {
      const { store } = await show(mine(), DURING);
      store.claimNoShow.mockRejectedValue(new ClaimTooSoonError("2026-11-19T23:42:00Z"));
      await click("My opponent isn't here");
      await click("Yes, say so");
      expect(screen.getByText(/You can say Priya Raman isn't here from \d{1,2}:42/)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says the same for a claim that the opponent isn't here", async () => {
      const { store, state } = await show(mine(), DURING);
      store.claimNoShow.mockImplementation(() => {
        state.tonight = afterRound1;
        return Promise.reject(new GameChangedError());
      });
      await click("My opponent isn't here");
      await click("Yes, say so");
      expect(screen.getByText(TAKEN_BACK)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says so when round 1 itself was taken back, over the check-in line", async () => {
      const first = { night, attendees: here, rounds: [{ number: 1, boards: [board(1, marcusOnBoard, ellie)] }] };
      const { store, state } = await show(first, DURING);
      store.reportResult.mockImplementation(() => {
        state.tonight = { night, attendees: here };
        return Promise.reject(new GameChangedError());
      });
      await click("I lost");
      await click("Report it");
      expect(screen.getByText("An organizer took round 1 back before that got there. It shows up here when it's paired again.")).toBeInTheDocument();
      expect(screen.getByText("You're checked in. Pairings will show up here when round 1 starts.")).toBeInTheDocument();
    });

    it("says the round was paired again when it already is, and stops at the player's next tap", async () => {
      const { store, state } = await show(mine(), DURING);
      store.reportResult.mockImplementationOnce(() => {
        state.tonight = round2Again;
        return Promise.reject(new GameChangedError());
      });
      await click("I won");
      await click("Report it");
      expect(screen.getByText(PAIRED_AGAIN)).toHaveAttribute("role", "status");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(yourGame()).toHaveTextContent("White: Walk-in WesBlack: Ellie Park (you) 1180You have Black.");

      store.reportResult.mockImplementation(() => {
        state.tonight = tonightWith([
          { ...board(1, wes, ellie, "0-1", "final", { reportedBy: ME }), gameId: "game-again-1" },
          { ...board(2, marcusOnBoard, priyaOnBoard), gameId: "game-again-2" },
        ]);
        return Promise.resolve();
      });
      await click("I won");
      await click("Report it");
      expect(store.reportResult).toHaveBeenLastCalledWith("game-again-1", ME, "0-1");
      expect(screen.queryByText(PAIRED_AGAIN)).toBeNull();
      expect(yourGame()).toHaveTextContent("You beat Walk-in Wes.");
    });

    it("still calls it a failure when the night was cancelled under the player", async () => {
      // The game is gone from the screen for another reason, and no round is coming back.
      const { store, state } = await show(mine(), DURING);
      store.reportResult.mockImplementation(() => {
        state.tonight = { night: { ...night, status: "cancelled" }, attendees: here };
        return Promise.reject(new GameChangedError());
      });
      await click("I won");
      await click("Report it");
      expect(screen.queryByText(/took round/)).toBeNull();
      expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through.");
    });
  });

  describe("a result that counts", () => {
    it("shows the opponent's report as a result, and a quiet way to say it's wrong", async () => {
      await show(mine("0-1", "final", { reportedBy: "u-priya" }), DURING);
      expect(yourGame()).toHaveTextContent("Priya Raman won this one.");
      expect(yourGame()).not.toHaveTextContent(/stands|confirm/i);
      expect(within(screen.getByRole("status", { name: "Your game" }).parentElement!).getAllByRole("button").map((b) => b.textContent)).toEqual([
        "That's wrong",
      ]);
      expect(buttons()).toEqual(["That's wrong", "I'm leaving"]);
      expect(button("Yes")).toBeNull();
      const won = await show(asBlack("0-1", "final"), DURING);
      expect(screen.getAllByRole("status", { name: "Your game" })[1]).toHaveTextContent("You beat Priya Raman.");
      won.view.unmount();
    });

    it("says a draw is a draw", async () => {
      await show(mine("1/2-1/2", "final", { reportedBy: "u-priya" }), DURING);
      expect(yourGame()).toHaveTextContent("You drew with Priya Raman.");
    });

    it("reads a report from before reports were final at once, still waiting, as the result it is", async () => {
      await show(mine("0-1", "submitted", { reportedBy: "u-priya" }), DURING);
      expect(yourGame()).toHaveTextContent("Priya Raman won this one.");
      expect(buttons()).toEqual(["That's wrong", "I'm leaving"]);
    });

    it("asks what it was after That's wrong, offering the other two results, and can go back", async () => {
      const { store } = await show(mine("0-1", "final", { reportedBy: "u-priya" }), DURING);
      await click("That's wrong");
      expect(screen.getByText("What was the result, then? It counts as it is until an organizer looks.")).toHaveFocus();
      expect(buttons()).toEqual(["I won", "Draw", "Go back", "I'm leaving"]);
      await click("Go back");
      expect(button("That's wrong")).toHaveFocus();
      await click("That's wrong");
      await click("Draw");
      expect(store.disputeResult).toHaveBeenCalledWith(GAME, ME, "1/2-1/2", NAMES);
    });

    it("lets the player say their own report is wrong: the mis-tap is theirs", async () => {
      const { store, state } = await show(mine("1-0", "final", { reportedBy: ME }), DURING);
      store.disputeResult.mockImplementation(() => {
        state.tonight = mine("1-0", "final", { reportedBy: ME, disputedBy: ME, disputedAs: "Priya Raman won (0-1)." });
        return Promise.resolve();
      });
      await click("That's wrong");
      expect(buttons()).toEqual(["Draw", "I lost", "Go back", "I'm leaving"]);
      await click("I lost");
      expect(store.disputeResult).toHaveBeenCalledWith(GAME, ME, "0-1", NAMES);
      expect(yourGame()).toHaveTextContent("You beat Priya Raman.You said that's wrong. It counts as it is until an organizer looks.");
      expect(button("That's wrong")).toBeNull();
    });

    it("says only the tapped answer is sending", async () => {
      const { store } = await show(mine("1/2-1/2", "final", { reportedBy: "u-priya" }), DURING);
      store.disputeResult.mockImplementation(() => new Promise(() => {}));
      await click("That's wrong");
      expect(buttons()).toEqual(["I won", "I lost", "Go back", "I'm leaving"]);
      await click("I lost");
      expect(buttons()).toEqual(["I won", "Sending", "Go back", "I'm leaving"]);
      expect(store.disputeResult).toHaveBeenCalledWith(GAME, ME, "0-1", NAMES);
    });

    it("says so when the opponent said it was wrong first", async () => {
      const { store, state } = await show(mine("0-1", "final", { reportedBy: "u-priya" }), DURING);
      store.disputeResult.mockImplementation(() => {
        state.tonight = mine("0-1", "final", { reportedBy: "u-priya", disputedBy: "u-priya", disputedAs: "It was a draw (½-½)." });
        return Promise.reject(new GameChangedError());
      });
      await click("That's wrong");
      await click("I won");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(yourGame()).toHaveTextContent("Priya Raman said it's wrong first. An organizer will look.");
      expect(yourGame()).toHaveTextContent("Priya Raman says that's wrong. It counts as it is until an organizer looks.");
    });

    describe("the night closed before the answer got there", () => {
      /** The night as it is once an organizer closed it. */
      const closedNow = () => {
        const closed = mine("0-1", "final", { reportedBy: "u-priya" });
        return { ...closed, night: { ...closed.night, status: "closed" as const } };
      };
      const SAYS_CLOSED =
        "The meetup was closed before your answer got there, so the result stands as it was reported. If it's wrong, find an organizer. They can still correct it.";

      it("says the night was closed and what to do, on the closed night, not that the connection failed", async () => {
        const { store, state } = await show(mine("0-1", "final", { reportedBy: "u-priya" }), DURING);
        // The database refuses a dispute once the night is closed: 403, 42501.
        store.disputeResult.mockImplementation(() => {
          state.tonight = closedNow();
          return Promise.reject(new GameChangedError());
        });
        await click("That's wrong");
        await click("I won");
        expect(store.disputeResult).toHaveBeenCalledWith(GAME, ME, "1-0", NAMES);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getByText(SAYS_CLOSED)).toHaveAttribute("role", "status");
        expect(screen.getByText(/^This meetup is over\./)).toBeInTheDocument();
        expect(screen.getByText(SAYS_CLOSED).compareDocumentPosition(screen.getByText(/^This meetup is over\./)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      });

      it("puts that line first, above the club's cards that lead a closed night", async () => {
        const card = <aside aria-label="How was the meetup?">How was Swiss night 2?</aside>;
        const { store, state } = await show(mine("0-1", "final", { reportedBy: "u-priya" }), DURING, auth, card);
        store.disputeResult.mockImplementation(() => {
          state.tonight = closedNow();
          return Promise.reject(new GameChangedError());
        });
        await click("That's wrong");
        await click("I won");
        const line = screen.getByText(SAYS_CLOSED);
        expect(line.compareDocumentPosition(screen.getByLabelText("How was the meetup?")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      });

      it("says the same, in other words, for a report or a claim", async () => {
        const { store, state } = await show(mine(), DURING);
        store.reportResult.mockImplementation(() => {
          state.tonight = closedNow();
          return Promise.reject(new GameChangedError());
        });
        await click("I won");
        await click("Report it");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(
          screen.getByText("The meetup was closed before that got there. If your result is wrong, find an organizer. They can still correct it."),
        ).toBeInTheDocument();
      });
    });

    // A claim met round 3, paired first.
    describe("the next round was paired before the answer got there", () => {
      const pairedNow = () => {
        const before = mine("0-1", "final", { reportedBy: "u-priya" });
        return { ...before, rounds: [...before.rounds, { number: 3, boards: [board(1, priyaOnBoard, ellie), board(2, marcusOnBoard, wes)] }] };
      };

      it("says it for a claim, not that the connection failed", async () => {
        const { store, state } = await show(mine(), DURING);
        store.claimNoShow.mockImplementation(() => {
          state.tonight = pairedNow();
          return Promise.reject(new GameChangedError());
        });
        await click("My opponent isn't here");
        await click("Yes, say so");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(
          screen.getByText("Round 3 was paired before that got there. If your round 2 result is wrong, find an organizer. They can still correct it."),
        ).toBeInTheDocument();
      });
    });

    it("says so when the opponent reported before a report got there", async () => {
      const { store, state } = await show(mine(), DURING);
      store.reportResult.mockImplementation(() => {
        state.tonight = mine("0-1", "final");
        return Promise.reject(new GameChangedError());
      });
      await click("I won");
      await click("Report it");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(yourGame()).toHaveTextContent("Priya Raman reported first. If that's wrong, say so.");
      expect(yourGame()).toHaveTextContent("Priya Raman won this one.");
    });

    it("says what comes next once every board of the round has a result", async () => {
      await show(tonightWith([board(1, ellie, priyaOnBoard, "0-1", "final", { reportedBy: "u-priya" })]), AFTER);
      expect(yourGame()).toHaveTextContent("You had White.");
      expect(yourGame()).toHaveTextContent("Round 3 shows up here when it's paired.");
    });
  });

  describe("your earlier games today", () => {
    // Round 1: Ellie beat Priya, reported by Ellie. Round 2: Ellie has White against Wes, on the card.
    const earlier = (more: Partial<Board> = {}) => ({
      night,
      attendees: here,
      rounds: [
        { number: 1, boards: [{ ...board(1, ellie, priyaOnBoard, "1-0", "final", { reportedBy: ME, ...more }), gameId: "game-r1" }] },
        { number: 2, boards: [board(1, ellie, wes), board(2, marcusOnBoard, priyaOnBoard)] },
      ],
    });

    it("folds them, with nothing in the fold to tap until it is opened", async () => {
      await show(earlier(), DURING);
      expect(screen.getByText("Your earlier games today")).toBeInTheDocument();
      expect(buttons()).toEqual(["I won", "Draw", "I lost", "My opponent isn't here"]);
    });

    it("lets the player say an earlier result is wrong, about that round's game", async () => {
      const { store, state } = await show(earlier(), DURING);
      const fold = screen.getByText("Your earlier games today").closest("details")!;
      // Opened as a browser opens it: the fold says it toggled.
      await act(async () => {
        fold.open = true;
        fireEvent(fold, new Event("toggle"));
        await Promise.resolve();
      });
      expect(fold).toHaveTextContent("Round 1 Board 1, against Priya Raman");
      expect(fold).toHaveTextContent("You beat Priya Raman.");
      store.disputeResult.mockImplementation(() => {
        state.tonight = earlier({ disputedBy: ME, disputedAs: "It was a draw (½-½)." });
        return Promise.resolve();
      });
      fireEvent.click(within(fold).getByRole("button", { name: "That's wrong" }));
      await settle();
      fireEvent.click(within(fold).getByRole("button", { name: "Draw" }));
      await settle();
      expect(store.disputeResult).toHaveBeenCalledWith("game-r1", ME, "1/2-1/2", NAMES);
      expect(screen.getByText("Your earlier games today").closest("details")).toHaveTextContent(
        "You said that's wrong. It counts as it is until an organizer looks.",
      );
      expect(screen.queryByText(/Round 3 was paired/)).toBeNull();
    });
  });

  describe("a dispute", () => {
    it("tells the player when the opponent says the result is wrong, which still counts", async () => {
      await show(mine("1-0", "final", { reportedBy: ME, disputedBy: "u-priya", disputedAs: "Priya Raman won (0-1)." }), DURING);
      expect(yourGame()).toHaveTextContent("You beat Priya Raman.Priya Raman says that's wrong. It counts as it is until an organizer looks.");
      expect(buttons()).toEqual(["I'm leaving"]);
    });

    it("reads a dispute from before reports were final at once by who reported", async () => {
      await show(mine("1-0", "flagged", { reportedBy: ME }), DURING);
      expect(yourGame()).toHaveTextContent("Priya Raman says that's wrong. It counts as it is until an organizer looks.");
      expect(buttons()).toEqual([]);
    });

    it("says an organizer will look at a dispute it can't place", async () => {
      await show(mine("1-0", "flagged"), DURING);
      expect(yourGame()).toHaveTextContent("The result is disputed. An organizer will look.");
      expect(list("Round 2")[0]).toBe("Board 1 White: Ellie Park (you) 1180 Disputed Black: Priya Raman 812");
    });

    it("offers no That's wrong on a forfeit: only an organizer sets one", async () => {
      await show(mine("+/-", "final"), DURING);
      expect(button("That's wrong")).toBeNull();
    });

    // The dispute put the round back in play, and the card back in the present: "You
    // have White. 10+0." The game is over for the player whichever way it is settled.
    it("says the game in the past once it has a result, disputed or not", async () => {
      for (const [result, status, more] of [
        ["1-0", "flagged", { reportedBy: ME }],
        ["1-0", "submitted", { reportedBy: ME }],
        ["1-0", "submitted", { reportedBy: "u-priya" }],
      ] as const) {
        const { view } = await show(mine(result, status, more), DURING);
        expect(yourGame()).toHaveTextContent("You had White.");
        expect(yourGame()).not.toHaveTextContent(/You have White|\d\+\d/);
        view.unmount();
      }
      await show(mine(), DURING);
      expect(yourGame()).toHaveTextContent("You have White. 10+0.");
    });
  });

  describe("an opponent who isn't here", () => {
    it("asks before it says so, then tells the player to find an organizer", async () => {
      const { store, state } = await show(mine(), DURING);
      await click("My opponent isn't here");
      expect(screen.getByText("Say Priya Raman isn't here?")).toHaveFocus();
      expect(
        screen.getByText("An organizer checks, and if Priya Raman hasn't come, the point is yours."),
      ).toBeInTheDocument();
      store.claimNoShow.mockImplementation(() => {
        state.tonight = mine(null, "pending", { noShowClaim: { id: "claim-1", claimedBy: ME, absentUserId: "u-priya" } });
        return Promise.resolve();
      });
      await click("Yes, say so");
      expect(store.claimNoShow).toHaveBeenCalledWith(GAME, ME, "u-priya");
      expect(yourGame()).toHaveTextContent("You said Priya Raman isn't here. Find an organizer so they can check.");
      expect(buttons()).toEqual([]);
    });

    it("goes back without a claim", async () => {
      const { store } = await show(mine(), DURING);
      await click("My opponent isn't here");
      await click("Go back");
      expect(buttons()).toEqual(["I won", "Draw", "I lost", "My opponent isn't here"]);
      expect(store.claimNoShow).not.toHaveBeenCalled();
    });

    it("tells a player the opponent says they aren't here", async () => {
      await show(mine(null, "pending", { noShowClaim: { id: "claim-1", claimedBy: "u-priya", absentUserId: ME } }), DURING);
      expect(yourGame()).toHaveTextContent("Priya Raman says you aren't here. Find an organizer to sort it out.");
      expect(buttons()).toEqual([]);
    });

    it("keeps a claim ahead of a report until an organizer settles it", async () => {
      await show(mine("1-0", "submitted", { reportedBy: ME, noShowClaim: { id: "claim-1", claimedBy: "u-priya", absentUserId: ME } }), DURING);
      expect(yourGame()).toHaveTextContent("Priya Raman says you aren't here.");
    });
  });

  describe("a settled game", () => {
    it("says how the player's rating moved once the game is counted", async () => {
      const won = await show(mine("1-0", "final", { ratingChange: { white: 18, black: -18 } }), DURING);
      expect(yourGame()).toHaveTextContent("You beat Priya Raman.Your rating went up 18.");
      won.view.unmount();
      const lost = await show(asBlackWith("1-0", { white: 7, black: -7 }), DURING);
      expect(yourGame()).toHaveTextContent("Priya Raman won this one.Your rating went down 7.");
      lost.view.unmount();
      await show(mine("1/2-1/2", "final", { ratingChange: { white: 0, black: 0 } }), DURING);
      expect(yourGame()).toHaveTextContent("You drew with Priya Raman.Your rating didn't move.");
    });

    it("says nothing about the rating for a forfeit, which moves nobody's", async () => {
      await show(mine("+/-"), DURING);
      expect(yourGame()).not.toHaveTextContent("Your rating");
    });

    it("shows the result, however it was settled", async () => {
      const won = await show(mine("1-0"), DURING);
      expect(yourGame()).toHaveTextContent("You beat Priya Raman.");
      expect(buttons()).toEqual(["That's wrong", "I'm leaving"]);
      won.view.unmount();
      await show(mine("+/-"), DURING);
      expect(yourGame()).toHaveTextContent("Priya Raman didn't come, so this round is your bye, and a point.");
    });
  });

  it("picks up the opponent's report on the next look, without a reload", async () => {
    vi.useFakeTimers();
    const { state } = await show(mine(), DURING);
    expect(buttons()).toEqual(["I won", "Draw", "I lost", "My opponent isn't here"]);
    state.tonight = mine("0-1", "final", { reportedBy: "u-priya" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(yourGame()).toHaveTextContent("Priya Raman won this one.");
  });

  it("puts a half-asked question away when the game moves on under it", async () => {
    vi.useFakeTimers();
    const { state } = await show(mine(), DURING);
    fireEvent.click(screen.getByRole("button", { name: "I won" }));
    expect(screen.getByText("Report that you beat Priya Raman?")).toBeInTheDocument();
    state.tonight = mine("0-1", "final", { reportedBy: "u-priya" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(screen.queryByText("Report that you beat Priya Raman?")).toBeNull();
    expect(buttons()).toEqual(["That's wrong", "I'm leaving"]);
  });
});

describe("a rating its player hid", () => {
  // As the store hands it over (besideName): never beside the name. Priya hid hers; the database
  // gave this viewer the number anyway, as it does the player herself and staff, and it must not
  // show on any of the player's screens.
  const priyaHidden = player("u-priya", "Priya Raman", null);
  const hiddenHere = [me(true, true), marcus, { ...priya, checkedIn: true, hiddenRating: 812 }];
  const hiddenNight = (round2: Board[]) => ({
    night,
    attendees: hiddenHere,
    rounds: [
      { number: 1, boards: [board(1, marcusOnBoard, ellie, "1-0"), board(2, priyaHidden, wes, "1/2-1/2")] },
      { number: 2, boards: round2 },
    ],
  });

  it("shows only the name on the player's board, in Your game, the rounds and the table", async () => {
    await show(hiddenNight([board(1, marcusOnBoard, wes), board(4, priyaHidden, ellie)]), DURING);
    expect(within(yourGame()).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "White: Priya Raman",
      "Black: Ellie Park (you) 1180",
    ]);
    expect(list("Round 2")).toEqual([
      "Board 1 White: Marcus Bell 1810 Playing Black: Walk-in Wes",
      "Board 4 White: Priya Raman Playing Black: Ellie Park (you) 1180",
    ]);
    expect(list("Round 1")).toEqual([
      "Board 1 White: Marcus Bell 1810 1-0 Black: Ellie Park (you) 1180",
      "Board 2 White: Priya Raman ½-½ Black: Walk-in Wes",
    ]);
    expect(within(screen.getByRole("table")).getByRole("row", { name: /Priya Raman/ })).toHaveTextContent(/^\d+Priya Raman[A-Z·]/);
    // Nowhere on the screen: not a number, not a dash or a "hidden" in its place.
    expect(document.body).not.toHaveTextContent("812");
    expect(document.body).not.toHaveTextContent(/Priya Raman \(/);
    expect(document.body).not.toHaveTextContent(/hidden/i);
  });

  it("shows only the name on the lists of who is coming and who is here", async () => {
    await show({ night, attendees: hiddenHere }, DURING);
    expect(list("Here")).toContain("Priya Raman");
    expect(document.body).not.toHaveTextContent("812");
  });

  it("still says what the game did to the player's own rating, beside a hidden opponent", async () => {
    await show(hiddenNight([board(4, priyaHidden, ellie, "0-1", "final", { ratingChange: { white: null, black: 9 } })]), DURING);
    expect(yourGame()).toHaveTextContent("You beat Priya Raman.Your rating went up 9.");
  });
});

describe("the night's table", () => {
  const rowOf = (name: RegExp) => within(screen.getByRole("table")).getByRole("row", { name });
  const firstRound = (game: Board): Fixture => ({ night, attendees: here, rounds: [{ number: 1, boards: [game] }] });

  it.each([
    ["still being played", board(1, ellie, priyaOnBoard)],
    ["disputed", board(1, ellie, priyaOnBoard, "1-0", "flagged", { reportedBy: ME })],
    ["waiting on a no-show claim", board(1, ellie, priyaOnBoard, null, "pending", { noShowClaim: { id: "c1", claimedBy: ME, absentUserId: priyaOnBoard.userId } })],
    ["disputed with a no-show claim", board(1, ellie, priyaOnBoard, "1-0", "flagged", { noShowClaim: { id: "c1", claimedBy: ME, absentUserId: priyaOnBoard.userId } })],
    ["a bye", board(1, ellie, null, "+/-")],
    ["a requested bye", board(1, ellie, null, "1/2-1/2")],
  ])("waits for the first result when the only game is %s", async (_, game) => {
    await show(firstRound(game), DURING);
    expect(screen.getByText("The table starts when the first result is in.")).toBeVisible();
    expect(screen.queryByRole("table", { hidden: true })).toBeNull();
    expect(screen.queryByText("Standings so far")).toBeNull();
    expect(screen.queryByText(/^W won, D drew/)).toBeNull();
    expect(screen.queryByText(/A reported result counts as it stands/)).toBeNull();
    expect(screen.queryByText(/^Ties go first to/)).toBeNull();
  });

  it.each([
    ["a reported win", board(1, ellie, priyaOnBoard, "1-0", "submitted", { reportedBy: ME })],
    ["a reported draw", board(1, ellie, priyaOnBoard, "1/2-1/2", "submitted", { reportedBy: ME })],
    ["a final win", board(1, ellie, priyaOnBoard, "1-0")],
    ["a forfeit", board(1, ellie, priyaOnBoard, "+/-")],
    // A result can count even when everyone's points are still zero.
    ["a double forfeit", board(1, ellie, priyaOnBoard, "-/-")],
  ])("shows the table as soon as %s counts", async (_, game) => {
    await show(firstRound(game), DURING);
    expect(screen.getByRole("region", { name: "Standings so far" })).toContainElement(screen.getByRole("table"));
    expect(screen.queryByText("The table starts when the first result is in.")).toBeNull();
    const standings = within(screen.getByRole("region", { name: "Standings so far" }));
    if (game.status === "submitted") {
      expect(standings.getByText("Results waiting: a dashed mark and dimmed points can still change.")).toBeVisible();
    } else {
      expect(standings.queryByText(/^Results waiting:/)).toBeNull();
    }
  });

  it("replaces the waiting line when the first report arrives, and restores it if disputed", async () => {
    vi.useFakeTimers();
    const { state } = await show(firstRound(board(1, ellie, priyaOnBoard)), DURING);
    expect(screen.getByText("The table starts when the first result is in.")).toBeVisible();
    state.tonight = firstRound(board(1, ellie, priyaOnBoard, "1-0", "submitted", { reportedBy: ME }));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("The table starts when the first result is in.")).toBeNull();
    state.tonight = firstRound(board(1, ellie, priyaOnBoard, "1-0", "flagged", { reportedBy: ME }));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(screen.getByText("The table starts when the first result is in.")).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the standings so far below the rounds, with the player's own row marked", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, "1-0"), board(2, marcusOnBoard, wes)]), DURING);
    expect(screen.getByRole("heading", { level: 2, name: "Standings so far" })).toBeInTheDocument();
    const mine = rowOf(/Ellie Park/);
    expect(mine).toHaveClass("mine");
    expect(mine).toHaveTextContent("Ellie Park (1180) (you)");
    // Lost round 1 to Marcus, beat Priya in round 2: one point, and each round at a glance. Marcus
    // has a point too, but Ellie's opponents scored more, so she is first.
    expect(within(mine).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
      "1",
      "Ellie Park (1180) (you)LWRound 1: lost. Round 2: won.",
      "1",
    ]);
    expect(within(rowOf(/Marcus Bell/)).getAllByRole("cell")[0]).toHaveTextContent("2");
    expect(rowOf(/Marcus Bell/)).toHaveTextContent("Round 2: still playing.");
    expect(screen.queryByRole("columnheader", { name: "Season" })).toBeNull();
    expect(screen.getByText(/A reported result counts as it stands/)).toBeInTheDocument();
    expect(screen.getByText(/^Ties go first to whoever's opponents scored more/)).toBeInTheDocument();
  });

  it("says what every mark in the table stands for, the dot too: no result yet, or not in the round", async () => {
    // Nora checked in after round 2 was paired, so she is in the table with a dot for each round.
    const nora = person("u-nora", "Nora Quinn", false, true);
    await show(tonightWith([board(1, ellie, priyaOnBoard, "1-0"), board(2, marcusOnBoard, wes)], [...here, nora]), DURING);
    const marks = (name: RegExp) => rowOf(name).querySelector(".marks")?.textContent;
    expect(marks(/Marcus Bell/)).toBe("W·");
    expect(marks(/Nora Quinn/)).toBe("··");
    expect(
      screen.getByText("W won, D drew, L lost, B a bye (an odd room, or an opponent who didn't come: the first of a meetup counts as a win, a second scores nothing), S sat out as they asked (no points), ? disputed, · no result yet, or not in that round."),
    ).toBeInTheDocument();
  });

  it("has no table before round 1 is paired", async () => {
    await show({ night, attendees: here }, DURING);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("links to the nights before", async () => {
    await show({ night, attendees: here }, DURING);
    expect(screen.getByRole("link", { name: "Past meetups" })).toHaveAttribute("href", "/nights");
    const none = await show(null, DURING);
    expect(within(none.view.container).getByRole("link", { name: "Past meetups" })).toBeInTheDocument();
  });

  describe("once the night is closed", () => {
    const closed = {
      night: { ...night, status: "closed" as const },
      attendees: here,
      rounds: [round1, { number: 2, boards: [board(1, ellie, priyaOnBoard, "1-0"), board(2, marcusOnBoard, wes, "1-0")] }],
      final: [
        { userId: "u-marcus", place: 1, gamePoints: 2, seasonPoints: 20 },
        { userId: ME, place: 2, gamePoints: 1, seasonPoints: 12 },
        { userId: "u-priya", place: 2, gamePoints: 1, seasonPoints: 12 },
        { userId: "u-wes", place: 4, gamePoints: 0.5, seasonPoints: 8 },
      ],
    };

    it("says it is over and how the player did, with the final table and the season points", async () => {
      await show(closed, AFTER);
      expect(screen.getByRole("status")).toHaveTextContent(
        "This meetup is over. You finished tied for 2nd of 4, with 1 point, and earned 12 season points.",
      );
      // Nothing live or waiting: the line's edge is paper, not red (rule 2).
      expect(screen.getByRole("status")).toHaveClass("notice", "notice-over");
      expect(screen.getByRole("heading", { level: 2, name: "Final table" })).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: "Season" })).toBeInTheDocument();
      expect(within(rowOf(/Marcus Bell/)).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
        "1",
        "Marcus Bell (1810)WWRound 1: won. Round 2: won.",
        "2",
        "20",
      ]);
      expect(screen.queryByText(/A reported result counts/)).toBeNull();
    });

    // Nothing on a closed night is live or waiting on the player, so their own board
    // in every round, and their row in the final table, keep the marking with a paper edge, not red.
    it("marks the player's own boards and row as past, not live", async () => {
      await show(closed, AFTER);
      const own = document.querySelectorAll(".board.mine");
      expect(own).toHaveLength(2);
      own.forEach((board) => expect(board).toHaveClass("over"));
      expect(rowOf(/Ellie Park/)).toHaveClass("mine", "over");
    });

    it("says what the dot stands for in a final table: the player was not in that round", async () => {
      // Wes arrived for round 2 only. Every game of a closed night has a result, so a dot is never a game.
      const lateWes = {
        ...closed,
        rounds: [{ number: 1, boards: [board(1, marcusOnBoard, ellie, "1-0")] }, closed.rounds[1]!],
        final: closed.final.map((row) => (row.userId === "u-wes" ? { ...row, gamePoints: 0, seasonPoints: 2 } : row)),
      };
      await show(lateWes, AFTER);
      expect(rowOf(/Walk-in Wes/).querySelector(".marks")?.textContent).toBe("·L");
      expect(rowOf(/Walk-in Wes/)).toHaveTextContent("Round 1: not there. Round 2: lost.");
      expect(
        screen.getByText("W won, D drew, L lost, B a bye (an odd room, or an opponent who didn't come: the first of a meetup counts as a win, a second scores nothing), S sat out as they asked (no points), · not in that round."),
      ).toBeInTheDocument();
    });

    it("folds every round away under the pairings, and offers nothing to tap but links", async () => {
      await show(closed, AFTER);
      expect(screen.getByRole("heading", { level: 2, name: "Pairings" })).toBeInTheDocument();
      expect(screen.getAllByText(/^Round \d$/, { selector: "summary" }).map((summary) => summary.textContent)).toEqual([
        "Round 1",
        "Round 2",
      ]);
      expect(buttons()).toEqual([]);
      expect(screen.queryByRole("status", { name: "Your game" })).toBeNull();
      expect(screen.getByRole("link", { name: "Past meetups" })).toBeInTheDocument();
    });

    it("says only that it is over to someone who didn't play", async () => {
      await show({ ...closed, final: closed.final.filter((row) => row.userId !== ME) }, AFTER);
      expect(screen.getByRole("status")).toHaveTextContent("This meetup is over. Here is how it finished.");
    });
  });
});

describe("the night's heading once a round is in play", () => {
  const organizer: AuthValue = { ...auth, state: { status: "signed-in", session: { ...session, roles: ["organizer"] } } };
  const inPlay = () => tonightWith([board(1, marcusOnBoard, wes), board(4, priyaOnBoard, ellie)]);
  const section = () => screen.getByRole("heading", { level: 1 }).closest("section")!;
  const follows = (first: Element, then: Element) => Boolean(first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("is in full before round 1: when, the name, where and what is played", async () => {
    await show({ night, attendees: here }, DURING);
    expect(fact("Date")).toHaveTextContent("Today");
    expect(screen.getByRole("heading", { level: 1, name: "Swiss night 2" })).toBeInTheDocument();
    expect(fact("Venue")).toHaveTextContent("The back room");
    expect(fact("Format")).toHaveTextContent("5 rounds of Swiss, 10+0");
    expect(section().querySelector(".tonight-line")).toBeNull();
  });

  it("folds to one small line, the place and Today, then the round, so the player's board comes next", async () => {
    await show(inPlay(), DURING);
    // The night's name stays the page's heading, for the browser's title and a screen reader.
    const name = screen.getByRole("heading", { level: 1, name: "Swiss night 2" });
    expect(name).toHaveClass("visually-hidden");
    expect(name.parentElement).toHaveClass("tonight-line");
    expect(screen.queryByText("Today, 7:00 PM")).toBeNull();
    expect(screen.queryByText(/5 rounds of Swiss/)).toBeNull();
    expect(screen.getByText("The back room · Today")).toBeInTheDocument();
    // The round, in red: what is live tonight (rule 2).
    expect(screen.getByText("Round 2 of 5")).toHaveClass("tonight-round");
    // That line, then the board: nothing else above it, not even how fresh the screen is,
    // which is at the foot.
    const children = [...section().children];
    expect(children[0]).toHaveClass("tonight-line");
    expect(children[0]).toHaveTextContent(/^Swiss night 2The back room · Today Round 2 of 5$/);
    expect(children[1]).toHaveClass("your-game");
    expect(within(children[1] as HTMLElement).getByRole("status", { name: "Your game" })).toHaveTextContent("Your board 4");
  });

  it("says Today alone for a night with no place, and the round alone for a night that does not say how many", async () => {
    await show({ ...inPlay(), night: { ...night, location: null, rounds: null } }, DURING);
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.getByText("Round 2")).toHaveClass("tonight-round");
  });

  it("folds the other boards behind one row while the player's game is on, and opens them once the round is over", async () => {
    const { state } = await show(inPlay(), DURING);
    const fold = screen.getByText("All 2 boards").closest("details")!;
    expect(fold).not.toHaveAttribute("open");
    expect(within(fold).getByRole("region", { name: "Round 2" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Round 2, all boards" })).toBeNull();
    // After the card.
    expect(follows(yourGame(), fold)).toBe(true);
    fireEvent.click(screen.getByText("All 2 boards"));
    expect(fold).toHaveAttribute("open");
    // Every board has a result: between rounds they stay open, under their heading.
    state.tonight = tonightWith([board(1, marcusOnBoard, wes, "1-0"), board(4, priyaOnBoard, ellie, "0-1")]);
    await act(async () => {
      for (const listener of state.listeners) listener();
      await Promise.resolve();
    });
    await settle();
    expect(screen.queryByText("All 2 boards")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Round 2, all boards" })).toBeInTheDocument();
  });

  // "All 6 boards" for four games and two byes.
  it("counts the games as boards on the fold's row, and says the byes apart", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard), board(2, marcusOnBoard, wes), board(3, player("u-rosa", "Rosa Delgado", 1520), null, "+/-")]), DURING);
    expect(screen.getByText("All 2 boards and the bye")).toBeInTheDocument();
  });

  it("leaves the boards open for someone with no board this round", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)]), DURING);
    expect(screen.queryByText(/^All \d+ boards$/)).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Round 2, all boards" })).toBeInTheDocument();
  });

  it("leaves the time control note for the full heading", async () => {
    await show({ ...inPlay(), night: { ...night, timeControl: { minutes: 5, increment: 0 } } }, DURING);
    expect(screen.queryByText(/Ratings are meant for games/)).toBeNull();
  });

  it("puts the organizer's way to the night under the card", async () => {
    await show(inPlay(), DURING, organizer);
    const run = screen.getByRole("link", { name: "Run this meetup" });
    expect(run).toHaveAttribute("href", "/organize/nights/n1");
    expect(follows(yourGame(), run)).toBe(true);
    expect(screen.getAllByRole("link", { name: "Run this meetup" })).toHaveLength(1);
  });

  it("keeps it in the full heading before round 1", async () => {
    await show({ night, attendees: here }, DURING, organizer);
    const run = screen.getByRole("link", { name: "Run this meetup" });
    expect(follows(fact("Format"), run)).toBe(true);
    expect(follows(run, screen.getByRole("region", { name: "Here" }))).toBe(true);
    // Under the organizer's own card as a player, never above it.
    expect(follows(section().querySelector(".tonight-you")!, run)).toBe(true);
  });

  it("folds a closed night's heading to Finished, the day and the place over its name, and offers the organizer a correction rather than running it", async () => {
    const closed = { ...inPlay(), night: { ...night, status: "closed" as const }, final: [] };
    await show(closed, AFTER, organizer);
    const name = screen.getByRole("heading", { level: 1, name: "Swiss night 2" });
    expect(name.previousElementSibling).toHaveTextContent(/^Finished · Today · The back room$/);
    // When, where and what are behind the player now: no labelled lines, and no map to open.
    expect(screen.queryByText("Venue", { selector: "dt span" })).toBeNull();
    expect(section().querySelector(".tonight-compact")).toBeNull();
    // What is coming up sits under the result and above the tables, with the way to the past nights.
    const comingUp = screen.getByRole("region", { name: "Coming up" });
    expect(follows(screen.getByText(/^This meetup is over\./), comingUp)).toBe(true);
    expect(follows(comingUp, screen.getByRole("heading", { name: "Pairings" }))).toBe(true);
    expect(within(comingUp).getByRole("link", { name: "Past meetups" })).toHaveAttribute("href", "/nights");
    expect(screen.queryByRole("link", { name: "Run this meetup" })).toBeNull();
    expect(screen.getByRole("link", { name: "Correct a result" })).toHaveAttribute("href", "/organize/nights/n1");
  });

  it("shows a player neither link", async () => {
    await show(inPlay(), DURING);
    expect(screen.queryByRole("link", { name: "Run this meetup" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Correct a result" })).toBeNull();
  });
});

describe("the standings before the first result", () => {
  const roundOne = (boards: Board[]) => ({ night, attendees: here, rounds: [{ number: 1, boards }] });

  it("says the table starts with the first result, in place of everyone on nothing", async () => {
    await show(roundOne([board(1, ellie, priyaOnBoard), board(2, marcusOnBoard, wes)]), DURING);
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(standings).toHaveTextContent(/^The table starts when the first result is in\.$/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the table once one game has a result, a reported one included", async () => {
    const { state } = await show(roundOne([board(1, ellie, priyaOnBoard), board(2, marcusOnBoard, wes)]), DURING);
    state.tonight = roundOne([board(1, ellie, priyaOnBoard), board(2, marcusOnBoard, wes, "1-0", "submitted", { reportedBy: "u-marcus" })]);
    await act(async () => {
      for (const listener of state.listeners) listener();
      await Promise.resolve();
    });
    await settle();
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(within(standings).getByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("The table starts when the first result is in.")).toBeNull();
  });
});

describe("a result that isn't final on the boards list", () => {
  const items = () => within(screen.getByRole("region", { name: "Round 2" })).getAllByRole("listitem");
  const cell = (n: number) => items()[n]!.querySelector(".board-result")!;
  const KEY = "1-0 final · ½-½ dimmed, still inside its window";
  // Between rounds, so every board is open on the list: Ellie's own result and Marcus's are both
  // still inside their window, Rosa's is final.
  const rosa = player("u-rosa", "Rosa Delgado", 1520);
  const waiting = () =>
    tonightWith([
      board(1, ellie, priyaOnBoard, "0-1", "submitted", { reportedBy: "u-priya" }),
      board(2, marcusOnBoard, wes, "1/2-1/2", "submitted"),
      board(3, rosa, player("u-sam", "Sam Okafor", 480), "1-0"),
    ]);

  it("puts White on the left, the result in the middle and Black on the right, each rating under its name", async () => {
    await show(waiting(), AFTER);
    const first = items()[0]!;
    const [number, white, result, black] = [...first.children];
    expect(number).toHaveTextContent(/^Board 1$/);
    expect(white).toHaveClass("board-white");
    expect(white).toHaveTextContent("White: Ellie Park (you) 1180");
    expect(result).toHaveClass("board-result");
    expect(black).toHaveClass("board-black");
    expect(black).toHaveTextContent("Black: Priya Raman 812");
    expect(black!.querySelector(".board-rating")).toHaveTextContent(/^812$/);
    // Each name is isolated, so one written right to left keeps to its own side.
    expect(black!.querySelector("bdi")).toHaveTextContent(/^Priya Raman$/);
  });

  it("dims a result still inside its window under a dashed waiting tag, and leaves a final one plain", async () => {
    await show(waiting(), AFTER);
    expect(list("Round 2")).toEqual([
      "Board 1 White: Ellie Park (you) 1180 0-1, waiting Black: Priya Raman 812",
      "Board 2 White: Marcus Bell 1810 ½-½, waiting Black: Walk-in Wes",
      "Board 3 White: Rosa Delgado 1520 1-0 Black: Sam Okafor 480",
    ]);
    // The comma is for a screen reader, which reads "0-1, waiting"; on the screen it is a tag under the score.
    const tag = cell(0).querySelector(".board-result-note")!;
    expect(tag).toHaveTextContent(/^, waiting$/);
    expect(tag.querySelector(".visually-hidden")).toHaveTextContent(",");
    // Dimmed while waiting, plain once final: the stylesheet goes by this class.
    expect(cell(0)).not.toHaveClass("settled");
    expect(cell(1)).not.toHaveClass("settled");
    expect(cell(2)).toHaveClass("settled");
    expect(cell(2).querySelector(".board-result-note")).toBeNull();
    // The player's own board is the one marked, and so the one whose tag is red.
    expect(items().map((item) => item.classList.contains("mine"))).toEqual([true, false, false]);
  });

  it("says once, under the list, what a dimmed score is, while one is waiting", async () => {
    await show(waiting(), AFTER);
    const key = screen.getByText((_, element) => element?.classList.contains("board-key") === true);
    expect(key).toHaveTextContent(KEY);
    expect(key.compareDocumentPosition(items().at(-1)!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("drops the tag and the key once every result is final", async () => {
    const { state } = await show(waiting(), AFTER);
    state.tonight = tonightWith([
      board(1, ellie, priyaOnBoard, "0-1", "final"),
      board(2, marcusOnBoard, wes, "1/2-1/2", "final"),
      board(3, rosa, player("u-sam", "Sam Okafor", 480), "1-0"),
    ]);
    await act(async () => {
      for (const listener of state.listeners) listener();
      await Promise.resolve();
    });
    await settle();
    expect(list("Round 2")[0]).toBe("Board 1 White: Ellie Park (you) 1180 0-1 Black: Priya Raman 812");
    expect(screen.queryByText(KEY)).toBeNull();
    expect(document.querySelector(".board-key")).toBeNull();
  });

  // The table below counted the waiting results with plain marks and points.
  it("marks the table's results still inside their window: a dashed mark, dimmed points, and a line that says so", async () => {
    await show(waiting(), AFTER);
    const table = screen.getByRole("region", { name: "Standings so far" });
    expect(within(table).getByText("Results waiting: a dashed mark and dimmed points can still change.")).toBeInTheDocument();
    const row = (name: RegExp) => within(table).getByRole("row", { name });
    // Ellie's round 2 loss waits; her round 1 loss to Marcus is final.
    const ellieMarks = [...row(/Ellie Park/).querySelectorAll(".marks > span")];
    expect(ellieMarks.map((mark) => [mark.textContent, mark.classList.contains("waiting")])).toEqual([
      ["L", false],
      ["L", true],
    ]);
    expect(row(/Ellie Park/)).toHaveTextContent("Round 2: lost, still waiting.");
    expect(row(/Ellie Park/).querySelector("td.number")).toHaveClass("waiting");
    // Rosa's win is final: plain.
    expect(row(/Rosa Delgado/).querySelector("td.number")).not.toHaveClass("waiting");
    expect(row(/Rosa Delgado/).querySelector(".marks .waiting")).toBeNull();
  });

  it("says nothing waits once every result is final", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, "0-1"), board(2, marcusOnBoard, wes, "1/2-1/2")]), AFTER);
    const table = screen.getByRole("region", { name: "Standings so far" });
    expect(within(table).queryByText(/^Results waiting/)).toBeNull();
    expect(table.querySelector(".waiting")).toBeNull();
  });

  it("has no key while every board is still being played", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard)], [me(true, false), marcus]), DURING);
    expect(document.querySelector(".board-key")).toBeNull();
  });
});

// An organizer's change to a result the player had arrived with no word of why.
describe("what an organizer changed on the player's games", () => {
  const corrected = { kind: "changed", from: "1-0" } as const;

  it("says on the card that an organizer changed the result, and from what to what", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, "1/2-1/2", "final", { organizerChange: corrected }), board(2, marcusOnBoard, wes)]), AFTER);
    const lines = [...yourGame().querySelectorAll("p")].map((line) => line.textContent);
    // Said before where the game is now, so the card does not change under the player without a word.
    const at = lines.indexOf("An organizer changed this result from a win for you to a draw.");
    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toBe("You drew with Priya Raman.");
  });

  it("says it from the player's own side of the board", async () => {
    // Ellie has Black: 1-0 was Priya's win, and 0-1 by forfeit is now hers.
    await show(tonightWith([board(1, priyaOnBoard, ellie, "-/+", "final", { organizerChange: corrected }), board(2, marcusOnBoard, wes)]), AFTER);
    expect(yourGame()).toHaveTextContent("An organizer changed this result from a win for Priya Raman to a win for you by forfeit.");
  });

  it("says a game sent back to no result can be reported again, and offers it", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, null, "pending", { organizerChange: { kind: "sent-back", from: "1-0" } }), board(2, marcusOnBoard, wes)]), AFTER);
    expect(yourGame()).toHaveTextContent("An organizer sent this game back to no result, so either of you can report it again.");
    expect(buttons()).toEqual(["I won", "Draw", "I lost", "My opponent isn't here"]);
  });

  it("names the round and the opponent for a game of an earlier round, on this round's card", async () => {
    // Round 1: Marcus had White against Ellie, and it was her win until an organizer made it his.
    const earlier: Round = {
      number: 1,
      boards: [board(1, marcusOnBoard, ellie, "1-0", "final", { organizerChange: { kind: "changed", from: "0-1" } }), board(2, priyaOnBoard, wes, "1/2-1/2")],
    };
    const line = "An organizer changed your round 1 game against Marcus Bell from a win for you to a win for Marcus Bell.";
    await show({ night, attendees: here, rounds: [earlier, { number: 2, boards: [board(1, ellie, priyaOnBoard)] }] }, AFTER);
    expect(yourGame()).toHaveTextContent(line);
    expect(screen.getAllByText(line)).toHaveLength(1);
  });

  it("says it on a bye's card too, and for a game sent back in an earlier round", async () => {
    const earlier: Round = {
      number: 1,
      boards: [board(1, marcusOnBoard, ellie, null, "pending", { organizerChange: { kind: "sent-back", from: "1-0" } }), board(2, priyaOnBoard, wes, "1/2-1/2")],
    };
    await show({ night, attendees: here, rounds: [earlier, { number: 2, boards: [board(1, priyaOnBoard, marcusOnBoard), board(2, ellie, null, "+/-")] }] }, AFTER);
    expect(yourGame()).toHaveTextContent("Bye");
    expect(yourGame()).toHaveTextContent("An organizer sent your round 1 game against Marcus Bell back to no result.");
  });

  it("says nothing when no organizer changed anything", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, "1/2-1/2", "final", { organizerChange: null }), board(2, marcusOnBoard, wes)]), AFTER);
    expect(yourGame()).not.toHaveTextContent(/organizer/i);
  });

  it("says it on a closed night, under how the player finished", async () => {
    const closedRounds: Round[] = [
      { number: 1, boards: [board(1, marcusOnBoard, ellie, "1-0", "final", { organizerChange: { kind: "changed", from: "0-1" } }), board(2, priyaOnBoard, wes, "1/2-1/2")] },
    ];
    const final = [ellie, marcusOnBoard, priyaOnBoard, wes].map((who, index) => ({ userId: who.userId, place: index + 1, gamePoints: 1, seasonPoints: 5 }));
    await show({ night: { ...night, status: "closed" }, attendees: here, rounds: closedRounds, final }, AFTER);
    const line = screen.getByText("An organizer changed your round 1 game against Marcus Bell from a win for you to a win for Marcus Bell.");
    // About the player, so it stays off a printed table.
    expect(line).toHaveClass("screen-only");
  });
});

// "How was the meetup?" sat under another night's card. The cards are told which night
// is on the screen, open or closed, so the question can name the night it asks about.
describe("the night the club's cards sit under", () => {
  function Probe() {
    return <p data-testid="night-on-screen">{useContext(NightOnScreen) ?? "none"}</p>;
  }

  it.each<[string, Fixture, Date]>([
    ["open", { night, attendees: [priya] }, BEFORE],
    ["closed", { night: { ...night, status: "closed" }, attendees: [], final: [] }, AFTER],
  ])("is the one on the screen, %s", async (_, tonight, at) => {
    await show(tonight, at, auth, <Probe />);
    expect(screen.getByTestId("night-on-screen")).toHaveTextContent("n1");
  });

  it("is none with no night on the calendar", async () => {
    await show(null, BEFORE, auth, <Probe />);
    expect(screen.getByTestId("night-on-screen")).toHaveTextContent("none");
  });
});

// Each of these taps takes its button away, or holds it disabled while the write goes,
// and the keyboard dropped to the top of the page. It goes to what the tap made.
describe("where the keyboard goes after a tap", () => {
  const focused = () => document.activeElement;
  /** Taps a button the way a keyboard does: it has the focus first. */
  const tap = (name: string) => {
    const target = screen.getByRole("button", { name });
    target.focus();
    fireEvent.click(target);
  };

  it.each(["Count me in", "Count me in from the list"])("goes to the card's line after \"%s\"", async (from) => {
    const { state } = await show({ night, attendees: [priya] }, BEFORE);
    tap(from);
    state.tonight = { night, attendees: [me(true, false), priya] };
    await settle(state.pending.resolve);
    // The card's sentence, which a screen reader hears whole though the eye has the label for its first half.
    expect(focused()).toHaveTextContent(/^You're on the list\. Check-in opens at 6:00 PM\.$/);
    expect(focused()).toHaveRole("status");
  });

  it.each([
    ["on the list", [me(true, false), priya]],
    ["not on it yet", [priya]],
  ])("goes to the quiet card's line after \"Can't make it\", %s", async (_, attendees) => {
    const { state } = await show({ night, attendees }, BEFORE);
    tap("Can't make it");
    state.tonight = { night, attendees: [priya], notComing: true };
    await settle(state.pending.resolve);
    expect(focused()).toBe(screen.getByText("You said you can't make it."));
  });

  it("goes to \"You're checked in\" after \"Check in\", and to check-in's line after \"Undo check-in\"", async () => {
    const { state } = await show({ night, attendees: [me(true, false), marcus] }, DURING);
    tap("Check in");
    state.tonight = { night, attendees: [me(true, true), marcus] };
    await settle(state.pending.resolve);
    expect(focused()).toBe(screen.getByText("You're checked in. Pairings will show up here when round 1 starts."));
    state.pending = deferred();
    tap("Undo check-in");
    state.tonight = { night, attendees: [me(true, false), marcus] };
    await settle(state.pending.resolve);
    expect(focused()).toBe(screen.getByText("Check-in is open until 7:00 PM. Tap when you're in the room."));
  });

  it("goes to the message when a tap didn't go through", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { state } = await show({ night, attendees: [marcus] }, DURING);
    tap("Check in");
    await settle(() => state.pending.reject(new Error("offline")));
    expect(focused()).toBe(screen.getByRole("alert"));
    expect(focused()).toHaveTextContent("That didn't go through.");
    error.mockRestore();
  });

  it("puts the question first after \"I'm leaving\", back on \"I'm leaving\" after \"Go back\", and on the card after leaving", async () => {
    const { state } = await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, wes, "1-0")]), DURING);
    fireEvent.click(screen.getByRole("button", { name: "I'm leaving" }));
    expect(focused()).toBe(screen.getByText("Leave after round 2? You won't be paired again, and your games count."));
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(focused()).toBe(screen.getByRole("button", { name: "I'm leaving" }));
    fireEvent.click(screen.getByRole("button", { name: "I'm leaving" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, I'm leaving" }));
    const gone = { ...me(true, false), leftAfterRound: 2 };
    state.tonight = tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, ellie, wes, "1-0")], [gone, marcus, { ...priya, checkedIn: true }]);
    await settle(state.pending.resolve);
    expect(focused()).toBe(yourGame());
    expect(focused()).toHaveTextContent("You left after round 2. Your games count.");
  });

  it("leaves the keyboard where it is when the screen looks again by itself", async () => {
    const { state } = await show({ night, attendees: [priya] }, BEFORE);
    const countMeIn = screen.getByRole("button", { name: "Count me in" });
    countMeIn.focus();
    state.tonight = { night, attendees: [marcus, priya] };
    await settle(() => state.listeners.forEach((listener) => listener()));
    await settle();
    expect(list("Coming")).toEqual(["Marcus Bell", "Priya Raman"]);
    expect(focused()).toBe(countMeIn);
  });
});

// A player whose own game has a result is waiting on the rest of the room, so
// the round's boards open for them, under a line that says which ones the round is waiting on.
describe("a player waiting on the rest of the round", () => {
  const rosa = player("u-rosa", "Rosa Delgado", 1520);
  const tom = player("u-tom", "Tom Reyes", 940);
  const waitsOn = () => screen.queryByText(/^Round 2 is waiting on/);

  it("opens the boards once their own game has a result, under a line that names the board still out", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, "1-0"), board(2, marcusOnBoard, wes)]), DURING);
    expect(screen.queryByText(/^All \d+ boards$/)).toBeNull();
    const heading = screen.getByRole("heading", { level: 2, name: "Round 2, all boards" });
    expect(waitsOn()).toHaveTextContent(/^Round 2 is waiting on board 2\.$/);
    expect(waitsOn()).toHaveAttribute("role", "status");
    // Straight under the card: the line, then the boards, before anything else the screen has.
    expect(yourGame().closest(".your-game")!.nextElementSibling).toBe(waitsOn());
    expect(waitsOn()!.nextElementSibling).toBe(heading);
    // And once, not again further down with the earlier rounds.
    expect(screen.getAllByRole("heading", { level: 2, name: "Round 2, all boards" })).toHaveLength(1);
  });

  it("names every board still out, in order, and leaves out the bye", async () => {
    const round = [board(3, rosa, tom), board(1, ellie, priyaOnBoard, "1/2-1/2"), board(2, marcusOnBoard, wes), board(4, player("u-odd", "Odd One", 700), null, "+/-")];
    await show(tonightWith(round), DURING);
    expect(waitsOn()).toHaveTextContent(/^Round 2 is waiting on 2 boards: 2 and 3\.$/);
  });

  it("keeps the boards folded, and says nothing of the others, while the player's own game is on", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard), board(2, marcusOnBoard, wes)]), DURING);
    expect(screen.getByText("All 2 boards").closest("details")).not.toHaveAttribute("open");
    expect(waitsOn()).toBeNull();
  });

  it("says nothing once every board has a result", async () => {
    await show(tonightWith([board(1, ellie, priyaOnBoard, "1-0"), board(2, marcusOnBoard, wes, "0-1")]), DURING);
    expect(screen.getByRole("heading", { level: 2, name: "Round 2, all boards" })).toBeInTheDocument();
    expect(waitsOn()).toBeNull();
  });

  it("says nothing to someone with no board in the round: they are not waiting on it", async () => {
    await show(tonightWith([board(1, marcusOnBoard, priyaOnBoard), board(2, rosa, wes, "1-0")]), DURING);
    expect(screen.getByRole("heading", { level: 2, name: "Round 2, all boards" })).toBeInTheDocument();
    expect(waitsOn()).toBeNull();
  });

  it("opens the boards for a player who said their opponent isn't here, and says a claim waits for an organizer", async () => {
    const claim = { noShowClaim: { id: "claim-1", claimedBy: ME, absentUserId: "u-priya" } };
    await show(tonightWith([board(1, ellie, priyaOnBoard, null, "pending", claim), board(2, marcusOnBoard, wes)]), DURING);
    expect(screen.queryByText(/^All \d+ boards$/)).toBeNull();
    expect(waitsOn()).toHaveTextContent(/^Round 2 is waiting on 2 boards: 1 and 2\. Board 1 has a no-show claim for an organizer to settle\.$/);
  });
});

// From the moment a round is paired until a no-show can be claimed, the card
// says how long the player has to get to their board. The break between rounds is those minutes.
describe("the minutes to get to a board", () => {
  const pairedAgo = (ms: number, result: Board["result"] = null) => {
    const more = { pairedAt: new Date(Date.now() - ms).toISOString() } as Partial<Pick<Board, "reportedAt">>;
    return tonightWith([board(1, ellie, priyaOnBoard, result, result === null ? "pending" : "final", more), board(2, marcusOnBoard, wes)]);
  };
  const toBoard = () => screen.queryByText(/to get to your board\.$/);

  it("says how many minutes are left, on the card and outside what is read out when the card changes", async () => {
    await show(pairedAgo(60_000), DURING);
    expect(toBoard()).toHaveTextContent(/^4 minutes to get to your board\.$/);
    expect(toBoard()!.closest(".your-game")).not.toBeNull();
    expect(yourGame()).not.toHaveTextContent("to get to your board");
  });

  it("starts at five, and says one minute through the last", async () => {
    await show(pairedAgo(5_000), DURING);
    expect(toBoard()).toHaveTextContent(/^5 minutes to get to your board\.$/);
    cleanup();
    await show(pairedAgo(4 * 60_000 + 20_000), DURING);
    expect(toBoard()).toHaveTextContent(/^1 minute to get to your board\.$/);
  });

  it("goes once the five minutes are over, when the claim opens", async () => {
    await show(pairedAgo(6 * 60_000), DURING);
    expect(toBoard()).toBeNull();
    expect(buttons()).toContain("My opponent isn't here");
  });

  it("is not there once the game has a result, nor where nobody knows when the round was paired", async () => {
    await show(pairedAgo(60_000, "1-0"), DURING);
    expect(toBoard()).toBeNull();
    cleanup();
    await show(tonightWith([board(1, ellie, priyaOnBoard), board(2, marcusOnBoard, wes)]), DURING);
    expect(toBoard()).toBeNull();
  });
});

// An account that has never checked in reads nobody else's sign-up, so the
// screen shows it the meetup's numbers in place of the names.
describe("an account that has never checked in", () => {
  const newHere: AuthValue = {
    state: { status: "signed-in", session: { ...session, newHere: true } },
    refresh: vi.fn(() => Promise.resolve()),
    signOut: () => Promise.resolve(),
  };
  const counts = { coming: 12, here: 0, waiting: 2 };

  it("sees how many are coming and waiting, as numbers, with when the names show up, and no list", async () => {
    await show({ night, attendees: [me(true, false)], counts }, BEFORE, newHere);
    const numbers = screen.getByRole("group", { name: "Who's coming" });
    expect(numbers).toHaveTextContent("12 coming · 2 waiting");
    expect(numbers).toHaveTextContent("Names show up once you've checked in to your first meetup.");
    // Nothing opens: there is no list behind it.
    expect(within(numbers).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("region", { name: "Coming" })).toBeNull();
    expect(screen.queryByText("Marcus Bell")).toBeNull();
  });

  it("leaves waiting out when nobody waits, and counts who is here once check-in is open", async () => {
    await show({ night, attendees: [me(true, false)], counts: { coming: 5, here: 3, waiting: 0 } }, DURING, newHere);
    expect(screen.getByRole("group", { name: "Who's coming" })).toHaveTextContent("3 here · 5 coming");
  });

  it("reads the session again once it sees their first check-in, so the names appear", async () => {
    const refresh = vi.fn(() => Promise.resolve());
    await show({ night, attendees: [marcus, me(true, true)], counts }, DURING, { ...newHere, refresh });
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a member the lists as before, and asks nothing of the session", async () => {
    const refresh = vi.fn(() => Promise.resolve());
    await show({ night, attendees: [marcus, me(true, true)], counts }, DURING, { ...auth, refresh });
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.queryByText("Names show up once you've checked in to your first meetup.")).toBeNull();
    expect(screen.getAllByText("Marcus Bell").length).toBeGreaterThan(0);
  });
});
