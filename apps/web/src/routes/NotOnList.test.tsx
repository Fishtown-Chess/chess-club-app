import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { App } from "../App";
import type { Session, SessionSource } from "../auth/auth";
import type { Attendee, EventStore, Night, Tonight } from "../events/events";
import type { Spaces } from "../events/spaces";
import { FIRST_RUN_PATH, FIRST_RUN_STATE } from "../first-run/first-run";
import { listAsk, notOnList } from "../lib/useNotOnList";
import { onALaptop, onAPhone } from "../test-widths";

const ME = "u1";
const NOW = new Date("2026-11-19T20:00:00Z");
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: null,
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
const me = (signedUp: boolean, checkedIn: boolean): Attendee => ({ userId: ME, displayName: "Sam", rating: null, signedUp, checkedIn });
const tonight = (attendees: Attendee[], more: Partial<Night> = {}): Tonight => ({ night: { ...night, ...more }, attendees, rounds: [], final: null });

// The dot is on the Meetup link in a laptop's row of links, and on the menu's button on a phone.
// jsdom has both in the page, so each test says which screen it is on: a
// laptop's unless it says otherwise, as these tests were written for the link.
beforeEach(onALaptop);

describe("whether the player still has to say they're coming", () => {
  it("is so before check-in opens, until they count in or are checked in early", () => {
    expect(notOnList(tonight([]), ME, NOW)).toBe(true);
    expect(notOnList(tonight([me(true, false)]), ME, NOW)).toBe(false);
    expect(notOnList(tonight([me(false, true)]), ME, NOW)).toBe(false);
  });

  it("is not once check-in opens, or for a night that is cancelled or closed", () => {
    expect(notOnList(tonight([]), ME, new Date("2026-11-19T23:30:00Z"))).toBe(false);
    expect(notOnList(tonight([], { status: "cancelled" }), ME, NOW)).toBe(false);
    expect(notOnList(tonight([], { status: "closed" }), ME, NOW)).toBe(false);
  });

  it("is not for a player who said they can't make it: they answered, and aren't asked again that night", () => {
    expect(notOnList({ ...tonight([]), notComing: true }, ME, NOW)).toBe(false);
    expect(notOnList({ ...tonight([]), notComing: false }, ME, NOW)).toBe(true);
  });
});

describe("the strip and the dot", () => {
  const session: Session = { user: { id: ME, email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] };
  const source: SessionSource = {
    load: () => Promise.resolve(session),
    subscribe: () => () => {},
    refresh: () => Promise.resolve(session),
    signOut: () => Promise.resolve(),
  };
  // Check-in a day from now, whenever the test runs: the strip reads the real clock.
  const later = (attendees: Attendee[]): Tonight => {
    const opens = Date.now() + 86_400_000;
    return tonight(attendees, {
      checkinOpensAt: new Date(opens).toISOString(),
      checkinClosesAt: new Date(opens + 3_600_000).toISOString(),
      startsAt: new Date(opens + 3_600_000).toISOString(),
    });
  };
  const events = (value: Tonight) =>
    ({
      loadTonight: () => Promise.resolve(value),
      loadSeasons: () => Promise.resolve([]),
      loadSeason: () => Promise.resolve(null),
    }) as unknown as EventStore;

  async function at(path: string, value: Tonight) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<App source={source} events={events(value)} />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
  }

  it("shows the strip on other pages and the dot on Tonight while the player isn't on the list", async () => {
    await at("/season", later([]));
    expect(await screen.findByRole("link", { name: /Not on the list.*Count me in/ })).toHaveAttribute("href", "/");
    expect(screen.getByRole("img", { name: "Action needed" })).toBeInTheDocument();
  });

  // Outside every landmark, a screen reader moving by landmark passed it by.
  it("puts the strip in a landmark of its own, between the header and the page", async () => {
    await at("/season", later([]));
    const strip = await screen.findByRole("complementary", { name: "Reminder" });
    expect(strip).toContainElement(screen.getByRole("link", { name: /Not on the list/ }));
    expect(screen.getByRole("banner").compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.compareDocumentPosition(screen.getByRole("main")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // The first tab is "Tonight", and the dot is part of it: the link is read as the tab and
  // what it is waiting on, two words apart.
  it("puts the dot inside the Meetup tab, which is read as \"Meetup Action needed\"", async () => {
    await at("/season", later([]));
    const tab = await screen.findByRole("link", { name: "Meetup Action needed" });
    expect(tab).toHaveAttribute("href", "/");
    expect(tab).toContainElement(screen.getByRole("img", { name: "Action needed" }));
    expect(screen.queryByRole("link", { name: "Meetup" })).toBeNull();
  });

  // On a phone the links are behind the menu's button, so the button carries the dot, and
  // the Meetup row of the menu says what is waiting.
  it("puts the dot on the menu's button on a phone, and on the Meetup row of the menu", async () => {
    await at("/season", later([]));
    onAPhone();
    const button = await screen.findByRole("button", { name: "Menu Action needed" });
    expect(screen.queryByRole("link", { name: "Meetup Action needed" })).toBeNull();
    act(() => button.click());
    const menu = within(screen.getByRole("dialog", { name: "Menu" }));
    expect(menu.getByRole("link", { name: "Meetup Action needed You haven't said if you're coming" })).toHaveAttribute("href", "/");
  });

  it("names the tab plain \"Meetup\" again once they're on the list", async () => {
    await at("/season", later([me(true, false)]));
    expect(screen.getByRole("link", { name: "Meetup" })).toHaveAttribute("href", "/");
  });

  it("shows neither once they're on the list", async () => {
    await at("/season", later([me(true, false)]));
    expect(screen.queryByRole("link", { name: /Not on the list/ })).toBeNull();
    expect(screen.queryByRole("img", { name: "Action needed" })).toBeNull();
  });

  it("shows neither once they said they can't make it, on any page, Tonight too", async () => {
    await at("/season", { ...later([]), notComing: true });
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Not on the list/ })).toBeNull();
    expect(screen.queryByRole("img", { name: "Action needed" })).toBeNull();
    expect(screen.getByRole("link", { name: "Meetup" })).toHaveAttribute("href", "/");
  });
});

describe("the strip and the dot after \"Can't make it\"", () => {
  const session: Session = { user: { id: ME, email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] };
  const source: SessionSource = {
    load: () => Promise.resolve(session),
    subscribe: () => () => {},
    refresh: () => Promise.resolve(session),
    signOut: () => Promise.resolve(),
  };

  it("go the moment the player says they can't make it, and stay away; counting in again keeps them away", async () => {
    const opens = Date.now() + 86_400_000;
    let value: Tonight = tonight([me(true, false)], {
      checkinOpensAt: new Date(opens).toISOString(),
      checkinClosesAt: new Date(opens + 3_600_000).toISOString(),
      startsAt: new Date(opens + 3_600_000).toISOString(),
    });
    // As the database does: saying no takes the sign-up away and keeps the no; saying yes, the other way about.
    const store = {
      loadTonight: () => Promise.resolve(value),
      loadSeasons: () => Promise.resolve([]),
      loadSeason: () => Promise.resolve(null),
      withdraw: () => {
        value = { ...value, attendees: [], notComing: true };
        return Promise.resolve();
      },
      signUp: () => {
        value = { ...value, attendees: [me(true, false)], notComing: false };
        return Promise.resolve();
      },
    } as unknown as EventStore;
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="*" element={<App source={source} events={store} />} />
        </Routes>
      </MemoryRouter>,
    );
    const dot = () => screen.queryByRole("img", { name: "Action needed" });
    const cantMakeIt = await screen.findByRole("button", { name: "Can't make it" });
    await act(async () => {
      cantMakeIt.click();
      await Promise.resolve();
    });
    expect(await screen.findByText("You said you can't make it.")).toBeInTheDocument();
    expect(dot()).toBeNull();
    // Every other page too: no strip.
    await act(async () => {
      screen.getByRole("link", { name: "Season" }).click();
      await Promise.resolve();
    });
    expect(screen.queryByRole("link", { name: /Not on the list/ })).toBeNull();
    expect(dot()).toBeNull();
    await act(async () => {
      screen.getByRole("link", { name: "Meetup" }).click();
      await Promise.resolve();
    });
    const countMeIn = await screen.findByRole("button", { name: "Count me in" });
    await act(async () => {
      countMeIn.click();
      await Promise.resolve();
    });
    expect(await screen.findByText(/^You're on the list\./)).toBeInTheDocument();
    expect(dot()).toBeNull();
  });
});

// Every page change looked at the night again for the strip and the dot, some thirteen
// requests a tap, and Tonight's page looked twice. They share Tonight's looks, and one look answers
// for a minute of pages; a tap that changes the list still shows at once.
describe("how often the strip and the dot look at the night", () => {
  const session: Session = { user: { id: ME, email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] };
  const source: SessionSource = {
    load: () => Promise.resolve(session),
    subscribe: () => () => {},
    refresh: () => Promise.resolve(session),
    signOut: () => Promise.resolve(),
  };
  const dayAhead = (attendees: Attendee[]): Tonight => {
    const opens = Date.now() + 86_400_000;
    return tonight(attendees, {
      checkinOpensAt: new Date(opens).toISOString(),
      checkinClosesAt: new Date(opens + 3_600_000).toISOString(),
      startsAt: new Date(opens + 3_600_000).toISOString(),
    });
  };
  function storeOf(first: Tonight) {
    const state = { value: first };
    const store = {
      loadTonight: vi.fn(() => Promise.resolve(state.value)),
      loadSeasons: () => Promise.resolve([]),
      loadSeason: () => Promise.resolve(null),
      signUp: () => {
        state.value = { ...state.value, attendees: [me(true, false)] };
        return Promise.resolve();
      },
    };
    return { state, store, events: store as unknown as EventStore };
  }
  function Where() {
    return <p data-testid="path">{useLocation().pathname}</p>;
  }
  async function open(path: string, events: EventStore) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <App source={source} events={events} />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
  }
  const go = async (name: string | RegExp, path: string) => {
    await act(async () => {
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name }).click();
      await Promise.resolve();
    });
    await act(() => Promise.resolve());
    expect(screen.getByTestId("path")).toHaveTextContent(path);
  };
  const strip = () => screen.queryByRole("link", { name: /Not on the list/ });
  const dot = () => screen.queryByRole("img", { name: "Action needed" });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("looks once on Tonight's page, sharing the screen's own look", async () => {
    const { store, events } = storeOf(dayAhead([]));
    await open("/", events);
    expect(await screen.findByRole("img", { name: "Action needed" })).toBeInTheDocument();
    expect(store.loadTonight).toHaveBeenCalledOnce();
  });

  it("looks once for a minute of pages, then again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { store, events } = storeOf(dayAhead([]));
    await open("/season", events);
    expect(await screen.findByRole("link", { name: /Not on the list/ })).toBeInTheDocument();
    expect(store.loadTonight).toHaveBeenCalledOnce();
    await go("Sam", "/me");
    await go("Season", "/season");
    expect(strip()).toBeInTheDocument();
    expect(store.loadTonight).toHaveBeenCalledOnce();
    vi.setSystemTime(Date.now() + 61_000);
    await go("Sam", "/me");
    expect(store.loadTonight).toHaveBeenCalledTimes(2);
    expect(strip()).toBeInTheDocument();
  });

  it("is never left asking by an old look once the player counts in on Tonight", async () => {
    const { events } = storeOf(dayAhead([]));
    await open("/season", events);
    expect(await screen.findByRole("link", { name: /Not on the list/ })).toBeInTheDocument();
    await go(/^Meetup/, "/");
    const countMeIn = await screen.findByRole("button", { name: "Count me in" });
    await act(async () => {
      countMeIn.click();
      await Promise.resolve();
    });
    expect(await screen.findByText(/^You're on the list\./)).toBeInTheDocument();
    expect(dot()).toBeNull();
    await go("Season", "/season");
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(strip()).toBeNull();
    expect(dot()).toBeNull();
  });

  it("looks at nothing on the organizer's and the admin's pages, which show neither", async () => {
    const { store, events } = storeOf(dayAhead([]));
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="*" element={<App source={{ ...source, load: () => Promise.resolve({ ...session, roles: ["admin"] }) }} events={events} />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(store.loadTonight).not.toHaveBeenCalled();
  });
});

// A night with a limit: someone on the waitlist is not among the attendees, only in the spaces.
const spaced = (attendees: Attendee[], spaces: Partial<Spaces>, more: Partial<Night> = {}): Tonight => {
  const base = tonight(attendees, { spaces: 2, ...more });
  return {
    ...base,
    spaces: {
      limit: 2,
      taken: attendees.filter((person) => person.signedUp || person.checkedIn).length,
      releasesAt: base.night.startsAt,
      released: false,
      waiting: [],
      ...spaces,
    },
  };
};
const ana: Attendee = { userId: "u-ana", displayName: "Ana Silva", rating: null, signedUp: true, checkedIn: false };
const ben: Attendee = { userId: "u-ben", displayName: "Ben Okafor", rating: null, signedUp: true, checkedIn: false };
const waitingMe = { userId: ME, displayName: "Sam", rating: null };

describe("whether the player still has to say they're coming, on a night with a limit", () => {
  it("is so while there is room, and on a full night, where saying so joins the waitlist", () => {
    expect(notOnList(spaced([ana], {}), ME, NOW)).toBe(true);
    expect(listAsk(spaced([ana], {}), ME)).toBe("Count me in");
    expect(notOnList(spaced([ana, ben], {}), ME, NOW)).toBe(true);
    expect(listAsk(spaced([ana, ben], {}), ME)).toBe("Join the waitlist");
  });

  it("is not for a player on the waitlist, who has said they're coming, or for one with a space", () => {
    expect(notOnList(spaced([ana, ben], { waiting: [waitingMe] }), ME, NOW)).toBe(false);
    expect(notOnList(spaced([ana, me(true, false)], {}), ME, NOW)).toBe(false);
    expect(notOnList(spaced([ana, ben, me(false, true)], {}), ME, NOW)).toBe(false);
  });

  it("asks a player on a night with no limit to count in, as before", () => {
    expect(listAsk(tonight([]), ME)).toBe("Count me in");
  });
});

describe("where the strip and the dot stay away, and what the strip asks", () => {
  const sam: Session = { user: { id: ME, email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] };
  const sourceOf = (session: Session): SessionSource => ({
    load: () => Promise.resolve(session),
    subscribe: () => () => {},
    refresh: () => Promise.resolve(session),
    signOut: () => Promise.resolve(),
  });
  // Check-in a day from now, whenever the test runs: the strip reads the real clock.
  const dayAhead = (): Partial<Night> => {
    const opens = Date.now() + 86_400_000;
    return {
      checkinOpensAt: new Date(opens).toISOString(),
      checkinClosesAt: new Date(opens + 3_600_000).toISOString(),
      startsAt: new Date(opens + 3_600_000).toISOString(),
    };
  };
  const eventsOf = (value: Tonight) =>
    ({
      loadTonight: () => Promise.resolve(value),
      loadSeasons: () => Promise.resolve([]),
      loadSeason: () => Promise.resolve(null),
    }) as unknown as EventStore;

  async function open(path: string | { pathname: string; state: unknown }, value: Tonight, session: Session = sam) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<App source={sourceOf(session)} events={eventsOf(value)} />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
  }
  const strip = () => screen.queryByRole("link", { name: /Not on the list/ });
  const dot = () => screen.queryByRole("img", { name: "Action needed" });

  it("asks a player not on a full night's list to join the waitlist, which is what the card asks", async () => {
    await open("/season", spaced([ana, ben], {}, dayAhead()));
    expect(await screen.findByRole("link", { name: /Not on the list.*Join the waitlist/ })).toHaveAttribute("href", "/");
    expect(dot()).toBeInTheDocument();
  });

  it("stays away from a player on the waitlist, who has said they're coming", async () => {
    await open("/season", spaced([ana, ben], { waiting: [waitingMe] }, dayAhead()));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(strip()).toBeNull();
    expect(dot()).toBeNull();
  });

  it("stays away from a suspended player", async () => {
    await open("/privacy", tonight([], dayAhead()), { ...sam, suspended: { until: null } });
    expect(screen.getByRole("heading", { level: 1, name: "What we keep about you" })).toBeInTheDocument();
    expect(strip()).toBeNull();
    expect(dot()).toBeNull();
  });

  it("stays away from a player asked to agree to the rules and terms again", async () => {
    await open("/privacy", tonight([], dayAhead()), { ...sam, profile: { displayName: "Sam", confirmed: true, termsVersion: 0 } });
    expect(screen.getByRole("heading", { level: 1, name: "What we keep about you" })).toBeInTheDocument();
    expect(strip()).toBeNull();
    expect(dot()).toBeNull();
  });

  // An organizer running a full night she wasn't playing in was asked, in red above
  // the night's own controls, to join its waitlist. On the pages for running nights, neither asks.
  it.each(["/organize", "/organize/nights/n1", "/admin"])("stays off %s, where the person is running the night", async (path) => {
    const admin: Session = { ...sam, roles: ["admin"] };
    await open(path, tonight([], dayAhead()), admin);
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(strip()).toBeNull();
    expect(dot()).toBeNull();
    expect(screen.getByRole("link", { name: "Meetup" })).toHaveAttribute("href", "/");
  });

  it("still asks an organizer on the player's pages, where she may be coming to play", async () => {
    await open("/season", tonight([], dayAhead()), { ...sam, roles: ["organizer"] });
    expect(await screen.findByRole("link", { name: /Not on the list/ })).toBeInTheDocument();
    expect(dot()).toBeInTheDocument();
  });

  it("stays off \"How the night works\", whose one button goes to the card", async () => {
    await open({ pathname: FIRST_RUN_PATH, state: FIRST_RUN_STATE }, tonight([], dayAhead()));
    expect(screen.getByRole("heading", { level: 1, name: "How the meetup works" })).toBeInTheDocument();
    expect(strip()).toBeNull();
    // The dot in the header still pulls the player back, and the button goes to the card.
    expect(dot()).toBeInTheDocument();
  });
});
