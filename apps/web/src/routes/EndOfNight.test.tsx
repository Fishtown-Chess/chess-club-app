// The end-of-night card on the home screen: its three lines and one button, the tap that
// counts the player in for the next night, the setting that turns it off, and its place after the
// night's question, never beside it.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import { EndOfNightDue, type EndOfNightFacts } from "../end-of-night/end-of-night";
import type { Attendee, Board, BoardPlayer, EventStore, Night, Round, Tonight as TonightData } from "../events/events";
import type { FeedbackStore, HomeCards as Cards } from "../feedback/feedback";
import { EndOfNight } from "./EndOfNight";
import { HomeCards } from "./HomeCards";
import { Tonight } from "./Tonight";

const ME = "u-ellie";
const session: Session = {
  user: { id: ME, email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true },
  roles: ["player"],
};
const auth: AuthValue = { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };

const player = (userId: string, displayName: string, rating: number | null = 1400): BoardPlayer => ({ userId, displayName, rating });
const ellie = player(ME, "Ellie Park", null);
const sam = player("u-sam", "Sam Okafor");
const priya = player("u-priya", "Priya Raman");
const board = (n: number, white: BoardPlayer, black: BoardPlayer, result: Board["result"] = "1-0"): Board => ({
  board: n,
  gameId: `game-${white.userId}-${n}`,
  white,
  black,
  result,
  status: result === null ? "pending" : "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
const person = (userId: string, more: Partial<Attendee> = {}): Attendee => ({ userId, displayName: userId, rating: null, signedUp: true, checkedIn: true, ...more });

const NIGHT: Night = {
  id: "n4",
  name: "Swiss night 4",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-19T00:00:00Z",
  checkinOpensAt: "2026-11-18T23:30:00Z",
  checkinClosesAt: "2026-11-19T00:15:00Z",
  location: null,
  rounds: 2,
  timeControl: { minutes: 10, increment: 0 },
};
const LATE = new Date("2026-11-19T02:00:00Z");
const rounds: Round[] = [
  { number: 1, boards: [board(1, sam, ellie, "0-1")] },
  { number: 2, boards: [board(1, ellie, priya, "1/2-1/2")] },
];
const tonight: TonightData = { night: NIGHT, attendees: [person(ME), person("u-sam"), person("u-priya")], rounds, final: null };

// Wednesday 25 Nov, 7 PM in Rookwood.
const NEXT: Night = { ...NIGHT, id: "n5", name: "Swiss night 5", startsAt: "2026-11-26T00:00:00Z", checkinOpensAt: "2026-11-25T23:30:00Z", checkinClosesAt: "2026-11-26T00:15:00Z" };
const nextNight = (attendees: Attendee[], spaces: TonightData["spaces"] = null): TonightData => ({
  night: { ...NEXT, spaces: spaces ? spaces.limit : null },
  attendees,
  rounds: [],
  final: null,
  spaces,
});
const regular: EndOfNightFacts = {
  on: true,
  nightsBefore: 5,
  seasonNightsBefore: 3,
  gamesBefore: 20,
  next: nextNight([person("u-sam", { checkedIn: false })]),
};

function fakeEvents(facts: EndOfNightFacts, more: { [K in keyof EventStore]?: EventStore[K] | undefined } = {}) {
  let now = facts;
  const events = {
    loadTonight: vi.fn<EventStore["loadTonight"]>(() => Promise.resolve(tonight)),
    loadEndOfNight: vi.fn<NonNullable<EventStore["loadEndOfNight"]>>(() => Promise.resolve(now)),
    // As the database does it: a place on the list, or on the waitlist when it is full.
    signUp: vi.fn<EventStore["signUp"]>(() => {
      const next = now.next!;
      const full = next.spaces && next.spaces.taken >= next.spaces.limit;
      now = {
        ...now,
        next: full
          ? { ...next, spaces: { ...next.spaces!, waiting: [...next.spaces!.waiting, ellie] } }
          : { ...next, attendees: [...next.attendees, person(ME, { checkedIn: false })] },
      };
      return Promise.resolve();
    }),
  };
  // The store the screens take, and its mocks to look at, kept apart.
  const store = { ...events, onChange: () => () => {}, ...more } as unknown as EventStore;
  return { store, ...events };
}

const settle = () => act(() => Promise.resolve());
const card = () => screen.queryByRole("region", { name: "Today, and the next meetup" });

async function showCard(events: { store: EventStore }, data: TonightData = tonight) {
  const view = render(<EndOfNight events={events.store} tonight={data} userId={ME} fallback={<p>Thanks.</p>} />);
  await settle();
  return view;
}

describe("the end-of-night card", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says three lines and offers the next night in one tap", async () => {
    const events = fakeEvents(regular);
    await showCard(events);
    expect(events.loadEndOfNight).toHaveBeenCalledWith({ id: "n4", startsAt: NIGHT.startsAt }, ME);
    expect([...card()!.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "Your 4th meetup this season.",
      "Sam Okafor, who you played today, is coming on Wednesday 25 Nov.",
      "Next meetup: Wednesday 25 Nov, 7 PM.",
    ]);
    expect(within(card()!).getAllByRole("button").map((button) => button.textContent)).toEqual(["Count me in"]);
  });

  it("leaves the next night to the screen's own list when that sits under the result", async () => {
    render(<EndOfNight events={fakeEvents(regular).store} tonight={tonight} userId={ME} nextBelow />);
    await settle();
    // Its own two lines; the next night, and "Count me in", are said once, on the list below.
    expect([...card()!.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "Your 4th meetup this season.",
      "Sam Okafor, who you played today, is coming on Wednesday 25 Nov.",
    ]);
    expect(within(card()!).queryByRole("button")).toBeNull();
  });

  it("counts the player in as Tonight's button does, then says they're on the list", async () => {
    const events = fakeEvents(regular);
    await showCard(events);
    fireEvent.click(screen.getByRole("button", { name: "Count me in" }));
    expect(screen.getByRole("button", { name: "Adding you" })).toBeDisabled();
    await settle();
    await settle();
    expect(events.signUp).toHaveBeenCalledExactlyOnceWith("n5", ME);
    expect(events.loadEndOfNight).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Next meetup: Wednesday 25 Nov, 7 PM. You're on the list.");
    expect(within(card()!).queryByRole("button")).toBeNull();
  });

  it("puts the player on the waitlist when the next night is full", async () => {
    const full = { limit: 1, taken: 1, releasesAt: NEXT.startsAt, released: false, waiting: [] };
    const events = fakeEvents({ ...regular, next: nextNight([person("u-sam", { checkedIn: false })], full) });
    await showCard(events);
    expect(screen.getByRole("status")).toHaveTextContent("It's full, so counting in puts you on the waitlist.");
    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));
    await settle();
    await settle();
    expect(events.signUp).toHaveBeenCalledExactlyOnceWith("n5", ME);
    expect(screen.getByRole("status")).toHaveTextContent("You're 1st on the waitlist.");
  });

  it("gives a first-timer their first night and no empty line about who is coming", async () => {
    await showCard(fakeEvents({ on: true, nightsBefore: 0, seasonNightsBefore: 0, gamesBefore: 0, next: nextNight([]) }));
    expect([...card()!.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "Your first meetup at the club.",
      "Next meetup: Wednesday 25 Nov, 7 PM.",
    ]);
  });

  it("says when no next night is open yet, with nothing to tap", async () => {
    await showCard(fakeEvents({ ...regular, next: null }));
    expect(screen.getByRole("status")).toHaveTextContent("The next meetup isn't open yet. It shows up here when an organizer opens it.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows nothing of a hidden rating, the player's own or an opponent's", async () => {
    await showCard(fakeEvents(regular));
    expect(card()!.textContent).not.toMatch(/1400|\(\d/);
  });

  it("is not there when the player turned it off: only what was there before", async () => {
    await showCard(fakeEvents({ ...regular, on: false }));
    expect(card()).toBeNull();
    expect(screen.getByText("Thanks.")).toBeInTheDocument();
  });

  it("says when the tap didn't go through, and keeps the button", async () => {
    const events = fakeEvents(regular, { signUp: vi.fn<EventStore["signUp"]>(() => Promise.reject(new Error("offline"))) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await showCard(events);
    fireEvent.click(screen.getByRole("button", { name: "Count me in" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    expect(screen.getByRole("button", { name: "Count me in" })).toBeEnabled();
  });

  it("shows nothing when it cannot be read, or the store cannot read it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await showCard(fakeEvents(regular, { loadEndOfNight: () => Promise.reject(new Error("offline")) }));
    expect(card()).toBeNull();
    await showCard(fakeEvents(regular, { loadEndOfNight: undefined }));
    expect(card()).toBeNull();
  });
});

describe("the end-of-night card and the night's question", () => {
  function fakeFeedback(start: Cards) {
    const state = { ...start };
    return {
      loadHome: vi.fn<FeedbackStore["loadHome"]>(() => Promise.resolve({ ...state })),
      answer: vi.fn<FeedbackStore["answer"]>(() => {
        state.ask = null;
        return Promise.resolve("key");
      }),
      addLine: vi.fn<FeedbackStore["addLine"]>(() => Promise.resolve()),
      skip: vi.fn<FeedbackStore["skip"]>(() => {
        state.ask = null;
        return Promise.resolve();
      }),
      loadAnswers: vi.fn<FeedbackStore["loadAnswers"]>(() => Promise.resolve([])),
    };
  }
  const ask = { eventId: "n4", name: "Swiss night 4", startsAt: NIGHT.startsAt };

  async function showCards(feedback: FeedbackStore, events: { store: EventStore }) {
    render(
      <AuthContext.Provider value={auth}>
        <EndOfNightDue.Provider value={{ events: events.store, tonight: { ...tonight, night: { ...NIGHT, status: "closed" } } }}>
          <HomeCards feedback={feedback} now={() => LATE} settleMs={0} />
        </EndOfNightDue.Provider>
      </AuthContext.Provider>,
    );
    await settle();
    await settle();
  }

  it("asks the question first, and shows the card once it is answered", async () => {
    const events = fakeEvents(regular);
    await showCards(fakeFeedback({ ask }), events);
    expect(screen.getByRole("region", { name: "How was the meetup?" })).toBeInTheDocument();
    expect(card()).toBeNull();
    expect(events.loadEndOfNight).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Great" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "No, that's all" }));
    await settle();
    await settle();
    expect(screen.queryByRole("region", { name: "How was the meetup?" })).toBeNull();
    expect(card()).toBeInTheDocument();
  });

  it("shows the card in the question's place once it is skipped", async () => {
    await showCards(fakeFeedback({ ask }), fakeEvents(regular));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await settle();
    await settle();
    expect(card()).toBeInTheDocument();
  });

  it("shows the card at once when there is no question", async () => {
    await showCards(fakeFeedback({ ask: null }), fakeEvents(regular));
    expect(card()).toBeInTheDocument();
  });

  it("leaves the screen as it was when the card is off", async () => {
    await showCards(fakeFeedback({ ask: null }), fakeEvents({ ...regular, on: false }));
    expect(card()).toBeNull();
  });
});

describe("Tonight says when the card is due", () => {
  /** Stands in for the home screen's cards: says whether the card is due, as HomeCards reads it. */
  function Probe() {
    return (
      <EndOfNightDue.Consumer>{(due) => <p data-testid="due">{due ? `due on ${due.tonight.night.id}` : "not due"}</p>}</EndOfNightDue.Consumer>
    );
  }

  async function showTonight(data: TonightData) {
    const events = fakeEvents(regular, { loadTonight: vi.fn<EventStore["loadTonight"]>(() => Promise.resolve(data)) });
    render(
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <Tonight events={events.store} cards={<Probe />} now={() => LATE} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    await settle();
    return screen.getByTestId("due").textContent;
  }

  it("once the player's last game has a result", async () => {
    await expect(showTonight(tonight)).resolves.toBe("due on n4");
  });

  it("not while their last game is on", async () => {
    const playing = { ...tonight, rounds: [rounds[0]!, { number: 2, boards: [board(1, ellie, priya, null)] }] };
    await expect(showTonight(playing)).resolves.toBe("not due");
  });

  it("once the night is closed", async () => {
    await expect(showTonight({ ...tonight, night: { ...NIGHT, status: "closed" } })).resolves.toBe("due on n4");
  });
});
