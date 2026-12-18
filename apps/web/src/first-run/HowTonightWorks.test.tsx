import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { App } from "../App";
import type { Session, SessionSource } from "../auth/auth";
import type { EventStore, Night, Tonight } from "../events/events";
import type { LoadedProfile, ProfileStore } from "../profile/profile";
import { FIRST_RUN_STATE } from "./first-run";

// The first minutes of a new account, through the whole app: the profile screen it sees
// once, then "how tonight works", once, then the home screen.

const ID = "0c875af8-1111-4222-8333-444455556666";
const NAME = "Rosa Rookie";
// The database names an email sign-up "Player " plus the first eight characters of its id.
const NEW: Session = { user: { id: ID, email: "rosa@example.com" }, profile: { displayName: "Player 0c875af8", confirmed: false }, roles: ["player"] };
const SAVED: Session = { ...NEW, profile: { displayName: NAME, confirmed: true } };

// Thursday 19 November 2026, 6:30 PM in Rookwood. The test's clock is held there: with the real
// one, a night half an hour away was the next day's from 11:30 PM, and the screen said so.
const NOW = new Date("2026-11-19T23:30:00Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
// Check-in is open and round 1 is not paired yet: what a newcomer at the door finds.
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: at(30),
  checkinOpensAt: at(-30),
  checkinClosesAt: at(30),
  location: "The back room",
  rounds: 4,
  timeControl: { minutes: 15, increment: 5 },
};
const tonight: Tonight = { night, attendees: [], rounds: [], final: null };

function backend(start: Session) {
  // The database's side: the profile as it is stored, and the session read from it.
  let session = start;
  let listener: (s: Session | null) => void = () => {};
  const source: SessionSource = {
    load: () => Promise.resolve(session),
    subscribe: (cb) => {
      listener = cb;
      return () => {};
    },
    refresh: () => Promise.resolve(session),
    signOut: () => {
      listener(null);
      return Promise.resolve();
    },
  };
  const profiles: ProfileStore = {
    load: (): Promise<LoadedProfile> =>
      Promise.resolve({ displayName: session.profile!.displayName, rating: null, ratingSource: null, ratingHidden: false, confirmed: session.profile!.confirmed }),
    save: vi.fn((_: string, profile: { displayName: string }) => {
      session = { ...session, profile: { displayName: profile.displayName, confirmed: true } };
      return Promise.resolve();
    }),
    agree: () => Promise.resolve(),
    loadRating: () => Promise.resolve({ rating: 400, gamesPlayed: 0, provisional: true, recent: [] }),
    loadHistory: () => Promise.resolve({ games: [], total: 0, seasons: [] }),
  };
  const nothing = () => Promise.resolve();
  const loadTonight = vi.fn(() => Promise.resolve(tonight));
  const events: EventStore = {
    loadTonight,
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve([]),
    loadSeason: () => Promise.resolve(null),
    signUp: nothing,
    withdraw: nothing,
    checkIn: nothing,
    undoCheckIn: nothing,
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
  };
  return { source, profiles, events, loadTonight };
}

/** Where the router is, and a way back, as a phone's back button. */
function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="path">{location.pathname}</output>
      <output data-testid="state">{JSON.stringify(location.state)}</output>
      <button type="button" onClick={() => void navigate(-1)}>
        Phone back button
      </button>
    </>
  );
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

async function open(entry: string | { pathname: string; state: unknown }, start: Session) {
  const parts = backend(start);
  const view = render(
    <MemoryRouter initialEntries={[entry]}>
      <App source={parts.source} profiles={parts.profiles} events={parts.events} />
      <Where />
    </MemoryRouter>,
  );
  await settle();
  await settle();
  return { ...parts, view };
}

const path = () => screen.getByTestId("path").textContent;
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

/** A new account at the front door, through the profile screen, as far as "how tonight works". */
async function throughTheProfile() {
  const opened = await open("/", NEW);
  expect(path()).toBe("/me");
  fireEvent.change(screen.getByLabelText("Name at the board"), { target: { value: NAME } });
  // The first save agrees to the rules and terms.
  fireEvent.click(screen.getByRole("checkbox", { name: /^I'm \d+ or older/ }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await settle();
  await settle();
  return opened;
}

beforeEach(() => {
  window.sessionStorage.clear();
  // Only the date: the screens' timers, and settle(), keep the real ones.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

describe("a new account's first minutes", () => {
  it("goes from the profile screen to how tonight works, with the night's own rounds and clock", async () => {
    const { loadTonight } = await throughTheProfile();
    expect(path()).toBe("/welcome");
    expect(heading()).toBe("How the meetup works");
    const lines = within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("Today is 4 rounds, 15+5. Win or lose, you're in every round.");
    expect(lines[1]).toMatch(/board number/);
    expect(lines[2]).toMatch(/reports the result/);
    expect(loadTonight).toHaveBeenCalled();
    // The header is back: the profile is saved, and the name is the player's own.
    expect(screen.getByRole("link", { name: NAME })).toBeInTheDocument();
  });

  it("is skipped with one tap, which lands on the home screen leading with check-in", async () => {
    await throughTheProfile();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await settle();
    expect(path()).toBe("/");
    expect(heading()).toBe("Swiss night 2");
    expect(screen.getByRole("button", { name: "Check in" })).toBeInTheDocument();
  });

  // The screen takes its note off the history entry in an effect, which React runs a moment after
  // the screen is shown. A tap in that moment used to be undone by it, and the screen stayed: the
  // demo's Google sign-up test met it under load. Here React schedules its work as in a browser
  // (outside act, as Testing Library's own waits do), and the tap is made from inside the change
  // that shows the button, so nothing else can run in between, every time.
  it("goes home on a tap in the moment it appears, before its note is off the history entry", async () => {
    await open("/", NEW);
    fireEvent.change(screen.getByLabelText("Name at the board"), { target: { value: NAME } });
    fireEvent.click(screen.getByRole("checkbox", { name: /^I'm \d+ or older/ }));
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined };
    const before = environment.IS_REACT_ACT_ENVIRONMENT;
    let tapped = false;
    const watch = new MutationObserver(() => {
      const button = screen.queryByRole("button", { name: "Got it" });
      if (button && !tapped) {
        tapped = true;
        button.click();
      }
    });
    try {
      environment.IS_REACT_ACT_ENVIRONMENT = false;
      watch.observe(document.body, { childList: true, subtree: true });
      screen.getByRole("button", { name: "Save" }).click();
      await waitFor(() => expect(tapped).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      watch.disconnect();
      environment.IS_REACT_ACT_ENVIRONMENT = before;
    }
    await settle();
    expect(path()).toBe("/");
    expect(heading()).toBe("Swiss night 2");
    // And the tap still carries the note that the account is set up, for the card.
    expect(screen.getByTestId("state")).toHaveTextContent('{"justSetUp":true}');
  });

  it("lands a new player who isn't on the list on the card, saying the account is set up", async () => {
    const parts = backend(NEW);
    // Check-in opens in two hours: a newcomer who made an account at home.
    const later: Tonight = { ...tonight, night: { ...night, checkinOpensAt: at(120), checkinClosesAt: at(180), startsAt: at(180) } };
    parts.events.loadTonight = () => Promise.resolve(later);
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App source={parts.source} profiles={parts.profiles} events={parts.events} />
        <Where />
      </MemoryRouter>,
    );
    await settle();
    await settle();
    fireEvent.change(screen.getByLabelText("Name at the board"), { target: { value: NAME } });
    fireEvent.click(screen.getByRole("checkbox", { name: /^I'm \d+ or older/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await settle();
    await settle();
    expect(path()).toBe("/welcome");
    // "How the night works" has numbered lines of its own: the three steps wait for the card.
    expect(screen.queryByRole("list", { name: "Your first steps" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await settle();
    expect(path()).toBe("/");
    expect(screen.getByTestId("state")).toHaveTextContent('{"justSetUp":true}');
    const card = screen.getByText("Not on the list yet").closest(".list-card");
    expect(card).toHaveClass("not-on-list");
    expect(within(card as HTMLElement).getByRole("button", { name: "Count me in" })).toHaveClass("button-primary");
    // Above it, the account and the name ticked, and the card's button the third step, still to do.
    const steps = screen.getByRole("list", { name: "Your first steps" });
    expect(steps.nextElementSibling).toBe(card);
    expect(steps).toHaveTextContent("Count me in, still to do");
  });

  it("can be skipped before the night has loaded", async () => {
    const parts = backend(SAVED);
    parts.events.loadTonight = () => new Promise(() => {});
    render(
      <MemoryRouter initialEntries={[{ pathname: "/welcome", state: FIRST_RUN_STATE }]}>
        <App source={parts.source} profiles={parts.profiles} events={parts.events} />
        <Where />
      </MemoryRouter>,
    );
    await settle();
    expect(await screen.findByText("Loading the meetup…")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await settle();
    expect(path()).toBe("/");
  });

  // A new account made after round 1 was paired plays from round 2, not every round.
  it("tells a late arrival the round they play from", async () => {
    const parts = backend(SAVED);
    const paired: Tonight = { ...tonight, rounds: [{ number: 1, boards: [] }] };
    parts.events.loadTonight = () => Promise.resolve(paired);
    render(
      <MemoryRouter initialEntries={[{ pathname: "/welcome", state: FIRST_RUN_STATE }]}>
        <App source={parts.source} profiles={parts.profiles} events={parts.events} />
      </MemoryRouter>,
    );
    await settle();
    await settle();
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(
      "Today is 4 rounds, 15+5. Round 1 has been paired, so once you check in you play from round 2. Win or lose, you're in every round after that.",
    );
  });

  it("says how a night works without numbers when the night can't be fetched", async () => {
    const parts = backend(SAVED);
    parts.events.loadTonight = () => Promise.reject(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter initialEntries={[{ pathname: "/welcome", state: FIRST_RUN_STATE }]}>
        <App source={parts.source} profiles={parts.profiles} events={parts.events} />
      </MemoryRouter>,
    );
    await settle();
    await settle();
    expect(heading()).toBe("How the meetup works");
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(/^A club meetup is a few rounds/);
  });

  it("does not show again: not after a reload, not with the back button", async () => {
    await throughTheProfile();
    expect(path()).toBe("/welcome");
    // The note that brought the player here is gone from the page's history entry already, so
    // loading this entry again would go home.
    expect(screen.getByTestId("state").textContent).toBe("null");
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    await settle();
    fireEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Season" }));
    await settle();
    expect(path()).toBe("/season");
    fireEvent.click(screen.getByRole("button", { name: "Phone back button" }));
    await settle();
    expect(path()).toBe("/");
    expect(heading()).toBe("Swiss night 2");
  });

  it("is not there for an address typed or kept: that goes home", async () => {
    await open("/welcome", SAVED);
    expect(path()).toBe("/");
    expect(heading()).toBe("Swiss night 2");
  });

  it("is never seen by an account that has saved its profile, on this phone or another", async () => {
    // A second phone, or an account from before this: it signs in to a profile already saved.
    const { loadTonight } = await open("/", SAVED);
    expect(path()).toBe("/");
    expect(heading()).toBe("Swiss night 2");
    // Saving the profile again later is an edit: it stays on the profile and says so.
    fireEvent.click(screen.getByRole("link", { name: NAME }));
    await settle();
    fireEvent.change(screen.getByLabelText("Name at the board"), { target: { value: "Rosa R." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await settle();
    await settle();
    expect(path()).toBe("/me");
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /works$/ })).toBeNull();
    // Once, for the home screen: the strip that says whether the player is on the list shares
    // that look, and the profile a moment later needs none of its own. None for
    // "How the night works".
    expect(loadTonight).toHaveBeenCalledOnce();
  });

  it("waits for the profile: an account that has not saved one is sent to it first", async () => {
    await open({ pathname: "/welcome", state: FIRST_RUN_STATE }, NEW);
    expect(path()).toBe("/me");
  });
});
