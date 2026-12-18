import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import type { Attendee, Board, EventStore, Night, Tonight as TonightData } from "../events/events";
import { Tonight } from "../routes/Tonight";
import { resetForTests, watchInstallPrompt } from "./install";

// The offer to put the app on the home screen, on the home screen itself: after the
// player's check-in, never at the door, never again after a no, never in the installed app, and
// nothing in a browser that can do neither.

const ME = "u-rosa";
const auth: AuthValue = {
  state: { status: "signed-in", session: { user: { id: ME, email: "rosa@example.com" }, profile: { displayName: "Rosa Rookie", confirmed: true }, roles: ["player"] } },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};

// Check-in 6:00 to 7:00 PM in Rookwood; it is 6:30.
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: null,
  rounds: 4,
  timeControl: { minutes: 10, increment: 0 },
};
const NOW = new Date("2026-11-19T23:30:00Z");

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  androidChrome: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0",
};

/** A store whose check-in writes what the database would, so the screen moves on after it. */
function store(checkedIn: boolean, rounds: TonightData["rounds"] = []) {
  const me: Attendee = { userId: ME, displayName: "Rosa Rookie", rating: null, signedUp: false, checkedIn };
  const state = { me };
  const nothing = () => Promise.resolve();
  const events: EventStore = {
    loadTonight: () => Promise.resolve({ night, attendees: [state.me], rounds, final: null }),
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve([]),
    loadSeason: () => Promise.resolve(null),
    signUp: nothing,
    withdraw: nothing,
    checkIn: () => {
      state.me = { ...state.me, checkedIn: true };
      return Promise.resolve();
    },
    undoCheckIn: nothing,
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
  };
  return events;
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

async function home(events: EventStore) {
  const view = render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={events} now={() => NOW} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await settle();
  return view;
}

const offer = () => screen.queryByRole("region", { name: "Put it on your home screen" });

function browser(userAgent: string, maxTouchPoints = 5) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  // jsdom has no touch screen to speak of.
  Object.defineProperty(navigator, "maxTouchPoints", { value: maxTouchPoints, configurable: true });
}

/** Chrome's install event, with a prompt that answers `outcome`. */
function chromeOffers(outcome: "accepted" | "dismissed") {
  const event = new Event("beforeinstallprompt", { cancelable: true });
  const prompt = vi.fn(() => Promise.resolve());
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
  act(() => {
    window.dispatchEvent(event);
  });
  return { event, prompt };
}

beforeEach(() => {
  window.localStorage.clear();
  resetForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "maxTouchPoints");
});

describe("on an iPhone, in Safari", () => {
  beforeEach(() => browser(UA.iphoneSafari));

  it("is not offered at the door, and is offered once the player has checked in", async () => {
    await home(store(false));
    expect(offer()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await settle();
    expect(screen.getByText(/You're checked in\./)).toBeInTheDocument();
    const card = within(offer()!);
    expect(card.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Tap Share", "Tap Add to Home Screen"]);
    // A picture of each button, beside its step.
    expect(card.getAllByRole("listitem").map((li) => li.querySelector("svg"))).not.toContain(null);
    // The installed app keeps its own storage: say how to get in again, and why not by the link.
    expect(card.getByText(/sign in once more there, with the code from the email/)).toBeInTheDocument();
  });

  it("is not offered again after a no, on this phone", async () => {
    const first = await home(store(true));
    fireEvent.click(within(offer()!).getByRole("button", { name: "No thanks" }));
    expect(offer()).toBeNull();
    first.unmount();
    await home(store(true));
    expect(offer()).toBeNull();
    expect(window.localStorage.getItem("fscc-install-offer")).toBe("declined");
  });

  it("is not offered again once the player says they've done it", async () => {
    const first = await home(store(true));
    fireEvent.click(within(offer()!).getByRole("button", { name: "Done" }));
    first.unmount();
    await home(store(true));
    expect(offer()).toBeNull();
  });

  it("is never offered in the app running from the home screen", async () => {
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    try {
      await home(store(true));
      expect(offer()).toBeNull();
    } finally {
      Reflect.deleteProperty(navigator, "standalone");
    }
  });

  it("waits while the player has a game under way", async () => {
    const board: Board = {
      board: 1,
      gameId: "g1",
      white: { userId: ME, displayName: "Rosa Rookie", rating: null },
      black: { userId: "u-ada", displayName: "Ada Moss", rating: null },
      result: null,
      status: "pending",
      reportedBy: null,
      noShowClaim: null,
      disputedAs: null,
      ratingChange: null,
    };
    await home(store(true, [{ number: 1, boards: [board] }]));
    expect(screen.getByRole("status", { name: "Your game" })).toHaveTextContent(/^Your board 1/);
    expect(offer()).toBeNull();
  });
});

describe("on Android, in Chrome", () => {
  beforeEach(() => {
    browser(UA.androidChrome);
    watchInstallPrompt(window);
  });

  it("keeps Chrome's offer from showing itself, and offers one button that opens it", async () => {
    const { event, prompt } = chromeOffers("accepted");
    // Chrome's own bar is held back: the page shows the offer when it is time.
    expect(event.defaultPrevented).toBe(true);
    await home(store(true));
    const card = within(offer()!);
    expect(card.getAllByRole("button").map((b) => b.textContent)).toEqual(["Add to home screen", "No thanks"]);
    fireEvent.click(card.getByRole("button", { name: "Add to home screen" }));
    await settle();
    expect(prompt).toHaveBeenCalledOnce();
    expect(offer()).toBeNull();
    expect(window.localStorage.getItem("fscc-install-offer")).toBe("done");
  });

  it("takes Chrome's own Cancel as a no", async () => {
    chromeOffers("dismissed");
    await home(store(true));
    fireEvent.click(within(offer()!).getByRole("button", { name: "Add to home screen" }));
    await settle();
    expect(offer()).toBeNull();
    expect(window.localStorage.getItem("fscc-install-offer")).toBe("declined");
  });

  it("shows nothing until Chrome says the app can be installed", async () => {
    await home(store(true));
    expect(offer()).toBeNull();
  });

  it("goes when Chrome says the app was installed some other way", async () => {
    chromeOffers("accepted");
    await home(store(true));
    expect(offer()).not.toBeNull();
    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    expect(offer()).toBeNull();
  });
});

describe("in a browser that can do neither", () => {
  it("shows nothing", async () => {
    browser(UA.androidFirefox);
    await home(store(true));
    expect(offer()).toBeNull();
    expect(screen.getByText(/You're checked in\./)).toBeInTheDocument();
  });
});
