import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { App } from "../App";
import type { Session, SessionSource } from "../auth/auth";
import type { Role } from "../auth/roles";
import type { Board, EventStore, Night, Tonight } from "../events/events";
import type { FeedbackStore, HomeCards } from "../feedback/feedback";
import { resetForTests } from "../install/install";
import type { OrganizerStore } from "../organize/organize";
import { AuthContext } from "../auth/auth";
import { Home } from "./Home";
import { SETTLE_MS } from "./HomeCards";
import { tellWhenTheNightCloses } from "./night-closes";

// Where the question and the organizer's screen sit in the app: on the home screen, after
// the player's next move, and under Organize, behind the same guard as the rest of it.

const sessionWith = (roles: Role[]): Session => ({
  user: { id: "u1", email: "sam@example.com" },
  profile: { displayName: "Sam Okafor", confirmed: true },
  roles,
});

function sourceOf(session: Session): SessionSource {
  return {
    load: () => Promise.resolve(session),
    subscribe: () => () => {},
    refresh: () => Promise.resolve(session),
    signOut: () => Promise.resolve(),
  };
}

// Mocks, so the tests can ask what was read; together they are a FeedbackStore.
const feedback = () => ({
  loadHome: vi.fn<FeedbackStore["loadHome"]>(() =>
    Promise.resolve({ ask: { eventId: "n4", name: "Swiss night 4", startsAt: "2026-11-01T00:00:00Z" } }),
  ),
  answer: vi.fn<FeedbackStore["answer"]>(() => Promise.resolve("key")),
  addLine: vi.fn<FeedbackStore["addLine"]>(() => Promise.resolve()),
  skip: vi.fn<FeedbackStore["skip"]>(() => Promise.resolve()),
  loadAnswers: vi.fn<FeedbackStore["loadAnswers"]>(() => Promise.resolve([])),
});

// Only what these screens read: no night planned, no nights made, no seasons.
const events = { loadTonight: () => Promise.resolve(null), loadSeasons: () => Promise.resolve([]) } as unknown as EventStore;
const organize = { loadNights: () => Promise.resolve([]) } as unknown as OrganizerStore;

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

async function renderAt(path: string, roles: Role[], store: ReturnType<typeof feedback> | null = feedback()) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App source={sourceOf(sessionWith(roles))} events={events} organize={organize} feedback={store} />
      <Where />
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
  return store;
}

const path = () => screen.getByTestId("path").textContent;

describe("the home screen's cards", () => {
  it("lead when there is no night, which keeps the page's one heading and its title", async () => {
    await renderAt("/", ["player"]);
    const heading = await screen.findByRole("heading", { level: 1, name: "No meetup on the calendar" });
    const card = await screen.findByRole("region", { name: "How was Swiss night 4?" });
    // In the page, in reading order: the question, then the night. No note from the club.
    expect(screen.queryByRole("region", { name: "You said, we did" })).toBeNull();
    expect(card.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("main")).toContainElement(card);
    expect(screen.getAllByRole("heading")).toEqual([heading]);
    expect(document.title).toBe("No meetup on the calendar · Rookwood Chess Club");
  });

  it("are not there in a build with no backend, and the night still is", async () => {
    await renderAt("/", ["player"], null);
    expect(await screen.findByRole("heading", { level: 1, name: "No meetup on the calendar" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /How was/ })).toBeNull();
  });
});

describe("what players said, under Organize", () => {
  it.each([
    ["player", "/"],
    ["organizer", "/organize/feedback"],
    ["admin", "/organize/feedback"],
  ] as const)("a %s typing /organize/feedback ends up at %s", async (role, to) => {
    await renderAt("/organize/feedback", [role]);
    expect(path()).toBe(to);
  });

  it("opens from the organizer's start, and reads the answers", async () => {
    const store = await renderAt("/organize", ["organizer"]);
    fireEvent.click(await screen.findByRole("link", { name: "What players said" }));
    expect(await screen.findByRole("heading", { level: 1, name: "What players said" })).toBeInTheDocument();
    expect(path()).toBe("/organize/feedback");
    expect(store!.loadAnswers).toHaveBeenCalledTimes(1);
    expect(document.title).toBe("What players said · Rookwood Chess Club");
  });

  it("reads nothing for a player who types its address", async () => {
    const store = await renderAt("/organize/feedback", ["player"]);
    expect(store!.loadAnswers).not.toHaveBeenCalled();
  });
});

/** A night as the home screen loads it: under way, or closed with nobody's result to show. */
function nightOf(id: string, status: Night["status"]): Tonight {
  return {
    night: {
      id,
      name: "Swiss night 4",
      status,
      format: "swiss",
      startsAt: new Date(Date.now() - 3_600_000).toISOString(),
      checkinOpensAt: new Date(Date.now() - 7_200_000).toISOString(),
      checkinClosesAt: new Date(Date.now() - 3_600_000).toISOString(),
      location: null,
      rounds: 5,
      timeControl: { minutes: 10, increment: 0 },
    },
    attendees: [],
    rounds: [],
    final: status === "closed" ? [] : null,
  };
}

describe("telling when the night on the home screen closes", () => {
  /** A store that loads these, one after the other, and then goes on loading the last. */
  function loading(...nights: (Tonight | null)[]) {
    let next = 0;
    const store = { loadTonight: () => Promise.resolve(nights[Math.min(next++, nights.length - 1)] ?? null) } as unknown as EventStore;
    const closed = vi.fn();
    return { watched: tellWhenTheNightCloses(store, closed), closed };
  }
  const now = new Date();

  it("says so once, when a night that was open is next loaded closed", async () => {
    const { watched, closed } = loading(nightOf("n4", "open"), nightOf("n4", "open"), nightOf("n4", "closed"), nightOf("n4", "closed"));
    await watched.loadTonight(now);
    await watched.loadTonight(now);
    expect(closed).not.toHaveBeenCalled();
    await expect(watched.loadTonight(now)).resolves.toMatchObject({ night: { id: "n4", status: "closed" } });
    expect(closed).toHaveBeenCalledTimes(1);
    await watched.loadTonight(now);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("says nothing about a night that was closed already when the screen opened", async () => {
    const { watched, closed } = loading(nightOf("n4", "closed"));
    await watched.loadTonight(now);
    await watched.loadTonight(now);
    expect(closed).not.toHaveBeenCalled();
  });

  it("says nothing when the screen moves on to another night, or to none", async () => {
    const { watched, closed } = loading(nightOf("n4", "open"), nightOf("n3", "closed"), null, nightOf("n5", "open"), nightOf("n5", "cancelled"));
    for (let look = 0; look < 5; look++) await watched.loadTonight(now);
    expect(closed).not.toHaveBeenCalled();
  });

  it("passes everything else through to the store", async () => {
    const signUp = vi.fn(() => Promise.resolve());
    const onChange = vi.fn(() => () => {});
    const watched = tellWhenTheNightCloses({ loadTonight: vi.fn(), signUp, onChange } as unknown as EventStore, vi.fn());
    await watched.signUp("n4", "u1");
    expect(signUp).toHaveBeenCalledWith("n4", "u1");
    const listener = () => {};
    watched.onChange?.(listener);
    expect(onChange).toHaveBeenCalledWith(listener);
  });
});

describe("the question, the moment the night closes", () => {
  it("is asked as soon as the home screen sees its night close, without waiting for the next visit", async () => {
    // The home screen looks again when the store says something changed; here, when the test says so.
    let lookAgain: () => void = () => {};
    let night = nightOf("n4", "open");
    const nights = {
      loadTonight: vi.fn(() => Promise.resolve(night)),
      onChange: (listener: () => void) => {
        lookAgain = listener;
        return () => {};
      },
    } as unknown as EventStore;
    const cards: HomeCards = { ask: null };
    const store = { ...feedback(), loadHome: vi.fn<FeedbackStore["loadHome"]>(() => Promise.resolve({ ...cards })) };
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session: sessionWith(["player"]) }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Home events={nights} feedback={store} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Swiss night 4" })).toBeInTheDocument();
    // The cards come with the night, which places them, and read once.
    await act(() => Promise.resolve());
    expect(store.loadHome).toHaveBeenCalledTimes(1);

    // Nothing has closed: a look again at the night does not read the cards again.
    await act(async () => {
      lookAgain();
      await Promise.resolve();
    });
    expect(store.loadHome).toHaveBeenCalledTimes(1);

    // An organizer closes the night, and the database now has a question for this player.
    night = nightOf("n4", "closed");
    cards.ask = { eventId: "n4", name: "Swiss night 4", startsAt: night.night.startsAt };
    await act(async () => {
      lookAgain();
      await Promise.resolve();
    });
    expect(await screen.findByRole("region", { name: "How was the meetup?" })).toBeInTheDocument();
    expect(store.loadHome).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/This meetup is over\./)).toBeInTheDocument();
  });
});

// The offer to put the app on the home screen was built into the night's screen before that
// screen had the club's cards above it and led with the player's board. Here it is
// on the home screen as it is now.
describe("the offer to go on the home screen, among the cards and the board", () => {
  const ME = "u1";
  const IPHONE_SAFARI =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
  const lastWeek: HomeCards = {
    ask: { eventId: "n4", name: "Swiss night 4", startsAt: "2026-11-01T00:00:00Z" },
  };

  /** Tonight's night with check-in open, the player checked in or not, and the rounds paired so far. */
  function tonightOf(checkedIn: boolean, rounds: Tonight["rounds"] = [], status: Night["status"] = "open"): Tonight {
    const base = nightOf("n5", status);
    return {
      ...base,
      night: { ...base.night, name: "Swiss night 5", checkinClosesAt: new Date(Date.now() + 3_600_000).toISOString() },
      attendees: [{ userId: ME, displayName: "Sam Okafor", rating: 1200, signedUp: true, checkedIn }],
      rounds,
    };
  }
  const board = (more: Partial<Board> = {}): Board => ({
    board: 1,
    gameId: "g1",
    white: { userId: ME, displayName: "Sam Okafor", rating: 1200 },
    black: { userId: "u2", displayName: "Ada Moss", rating: 1100 },
    result: null,
    status: "pending",
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
    ...more,
  });

  /** The home screen on `first`. `show` moves the night on, as a look again would find it. */
  async function home(first: Tonight, cards: HomeCards = lastWeek) {
    let shown = first;
    let lookAgain: () => void = () => {};
    const nights = {
      loadTonight: () => Promise.resolve(shown),
      checkIn: () => {
        shown = tonightOf(true);
        return Promise.resolve();
      },
      onChange: (listener: () => void) => {
        lookAgain = listener;
        return () => {};
      },
    } as unknown as EventStore;
    const store = { ...feedback(), loadHome: vi.fn<FeedbackStore["loadHome"]>(() => Promise.resolve({ ...cards })) };
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session: sessionWith(["player"]) }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Home events={nights} feedback={store} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await screen.findByRole("heading", { level: 1, name: "Swiss night 5" });
    return {
      show: async (next: Tonight) => {
        shown = next;
        await act(async () => {
          lookAgain();
          await Promise.resolve();
        });
      },
    };
  }
  const offer = () => screen.queryByRole("region", { name: "Put it on your home screen" });
  const follows = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

  beforeEach(() => {
    window.localStorage.clear();
    resetForTests();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE_SAFARI);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("waits for the check-in, then sits under it, above the room and the question about last week", async () => {
    await home(tonightOf(false));
    const question = await screen.findByRole("region", { name: "How was Swiss night 4?" });
    // At the door: the check-in first, then the club's cards, and no offer.
    expect(offer()).toBeNull();
    expect(follows(screen.getByRole("button", { name: "Check in" }), question)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    const checkedIn = await screen.findByText(/^You're checked in\./);
    const card = offer()!;
    // In reading order: tonight and the check-in, the offer, the room, then last week's question,
    // which comes after who is here, never between a player and this meetup.
    const inOrder = [
      screen.getByRole("heading", { level: 1 }),
      checkedIn,
      card,
      screen.getByRole("heading", { name: "Here · 1" }),
      question,
    ];
    inOrder.slice(1).forEach((element, index) => expect(follows(inOrder[index]!, element)).toBe(true));
    // Each card is answered on its own: a no to the offer leaves the question where it was.
    fireEvent.click(within(card).getByRole("button", { name: "No thanks" }));
    expect(offer()).toBeNull();
    expect(question).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Great" })).toBeInTheDocument();
  });

  it("gives way to the player's board once a round is paired, and stays away while the night is played", async () => {
    const screenOn = await home(tonightOf(true));
    await screen.findByText(/^You're checked in\./);
    expect(offer()).not.toBeNull();
    // Round 1 is paired: the board leads the night, and nothing else asks for the player.
    await screenOn.show(tonightOf(true, [{ number: 1, boards: [board()] }]));
    const game = await screen.findByRole("status", { name: "Your game" });
    expect(game).toHaveTextContent("Your board 1");
    expect(follows(game, screen.getByRole("heading", { name: "Round 1, all boards" }))).toBe(true);
    // The board comes before the club's cards.
    expect(follows(game, screen.getByRole("region", { name: "How was Swiss night 4?" }))).toBe(true);
    expect(offer()).toBeNull();
    // A result reported and standing, then final with the round over: still no offer.
    await screenOn.show(tonightOf(true, [{ number: 1, boards: [board({ result: "1-0", status: "submitted", reportedBy: ME })] }]));
    expect(await screen.findByRole("status", { name: "Your game" })).toBeInTheDocument();
    expect(offer()).toBeNull();
    await screenOn.show(tonightOf(true, [{ number: 1, boards: [board({ result: "1-0", status: "final" })] }]));
    expect(await screen.findByRole("status", { name: "Your game" })).toBeInTheDocument();
    expect(offer()).toBeNull();
  });

  it("keeps a line half written in the question while round 1 is paired under it", async () => {
    const screenOn = await home(tonightOf(true));
    const great = await screen.findByRole("button", { name: "Great" });
    // A card's buttons take no tap for their first moment on the screen (SETTLE_MS).
    await act(() => new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 50)));
    fireEvent.click(great);
    const line = await screen.findByLabelText("Anything you wish the meetup or the app did?");
    fireEvent.change(line, { target: { value: "More clocks" } });
    await screenOn.show(tonightOf(true, [{ number: 1, boards: [board()] }]));
    const game = await screen.findByRole("status", { name: "Your game" });
    // The card moved under the board, and what was typed is still there.
    const field = screen.getByLabelText<HTMLInputElement>("Anything you wish the meetup or the app did?");
    expect(field.value).toBe("More clocks");
    expect(follows(game, field)).toBe(true);
  });

  it("is gone once the night has closed, when the question about tonight is asked", async () => {
    const cards: HomeCards = { ask: null };
    const screenOn = await home(tonightOf(true), cards);
    await screen.findByText(/^You're checked in\./);
    expect(offer()).not.toBeNull();
    cards.ask = { eventId: "n5", name: "Swiss night 5", startsAt: tonightOf(true).night.startsAt };
    await screenOn.show(tonightOf(true, [], "closed"));
    expect(await screen.findByRole("region", { name: "How was the meetup?" })).toBeInTheDocument();
    expect(await screen.findByText(/This meetup is over\./)).toBeInTheDocument();
    expect(offer()).toBeNull();
  });
});
