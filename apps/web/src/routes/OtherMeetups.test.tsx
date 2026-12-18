// The other open meetups on the Meetup screen: what is listed, where the player stands on
// each, and that counting in and backing out are the screen's own writes.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { Attendee, EventStore, Night, Tonight, UpcomingNight } from "../events/events";
import type { Spaces } from "../events/spaces";
import { NONE_OPEN, OtherMeetups } from "./OtherMeetups";

const ME = "u-ellie";
const NOW = new Date("2026-11-22T22:00:00Z");

const night = (id: string, name: string, startsAt: string): Night => ({
  id,
  name,
  status: "open",
  format: "casual",
  startsAt,
  checkinOpensAt: startsAt,
  checkinClosesAt: startsAt,
  location: "The back room",
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
});
const person = (userId: string): Attendee => ({ userId, displayName: userId, rating: null, signedUp: true, checkedIn: false });
const meetup = (id: string, name: string, startsAt: string, more: Partial<Tonight> = {}): Tonight => ({
  night: night(id, name, startsAt),
  attendees: [person("u-ann"), person("u-ben")],
  rounds: [],
  final: null,
  ...more,
});
const full = (waiting: string[] = []): Spaces => ({
  limit: 2,
  taken: 2,
  releasesAt: "2026-12-14T00:00:00Z",
  released: false,
  waiting: waiting.map((userId) => ({ userId, displayName: userId, rating: null })),
});

const SUNDAY = "2026-12-13T21:00:00Z";
const LATER = "2026-12-20T21:00:00Z";

/** A store over these meetups, whose sign-up and withdrawal change what the next read finds. */
function storeOf(meetups: Tonight[]) {
  const now = new Map(meetups.map((one) => [one.night.id, one]));
  const upcoming = (): UpcomingNight[] =>
    [...now.values()].map(({ night: n }) => ({ ...n, coming: 0, spaces: null, spacesLeft: null }));
  const store = {
    loadUpcoming: vi.fn(() => Promise.resolve(upcoming())),
    loadNight: vi.fn((id: string) => Promise.resolve(now.get(id) ?? null)),
    signUp: vi.fn((id: string, userId: string) => {
      const one = now.get(id)!;
      now.set(id, { ...one, attendees: [...one.attendees, person(userId)] });
      return Promise.resolve();
    }),
    withdraw: vi.fn((id: string, userId: string) => {
      const one = now.get(id)!;
      now.set(id, { ...one, attendees: one.attendees.filter((each) => each.userId !== userId), notComing: true });
      return Promise.resolve();
    }),
  };
  return store;
}

async function show(store: ReturnType<typeof storeOf>, { over = false, shown = "shown", settleMs = 0 } = {}) {
  render(
    <MemoryRouter>
      <OtherMeetups events={store as unknown as EventStore} userId={ME} shown={shown} over={over} now={NOW} settleMs={settleMs} />
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
}

const section = () => screen.getByRole("region", { name: /coming up/i });
const cards = () => within(section()).getAllByRole("listitem");
const tap = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: `${name}, Sunday Swiss` }));
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
};

describe("the other open meetups", () => {
  it("lists them as the homepage's cards, soonest first, without the one on the screen", async () => {
    await show(storeOf([meetup("shown", "Swiss night 5", "2026-12-06T21:00:00Z"), meetup("a", "Sunday Swiss", SUNDAY), meetup("b", "Casual Sunday", LATER)]));
    expect(section()).toHaveAccessibleName("Also coming up");
    const [first, second] = cards();
    expect(within(first!).getByRole("heading", { level: 3, name: "Sunday Swiss" })).toBeInTheDocument();
    expect(first).toHaveTextContent("DateSunday, December 13Time4:00 PMVenueThe back roomFormatCasual meetup, unrated");
    expect(first).toHaveTextContent("2 coming");
    expect(within(second!).getByRole("heading", { level: 3, name: "Casual Sunday" })).toBeInTheDocument();
    expect(cards()).toHaveLength(2);
    // A card is a meetup at a glance: when check-in opens is on its own screen.
    expect(first).not.toHaveTextContent("check-in");
  });

  it("keeps the way to the past nights in the section's head", async () => {
    await show(storeOf([meetup("a", "Sunday Swiss", SUNDAY)]));
    expect(within(section()).getByRole("link", { name: "Past meetups" })).toHaveAttribute("href", "/nights");
    expect(screen.getAllByRole("link", { name: "Past meetups" })).toHaveLength(1);
  });

  it("is only the way to the past nights when nothing else is open and the night on the screen is still to play", async () => {
    await show(storeOf([meetup("shown", "Swiss night 5", SUNDAY)]));
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.getByRole("link", { name: "Past meetups" })).toHaveAttribute("href", "/nights");
  });

  it("says so when the night on the screen is over and nothing else is open", async () => {
    await show(storeOf([]), { over: true });
    expect(section()).toHaveAccessibleName("Coming up");
    expect(within(section()).getByText(NONE_OPEN)).toBeInTheDocument();
    expect(within(section()).getByRole("link", { name: "Past meetups" })).toBeInTheDocument();
  });

  it("counts the player in with the screen's own sign-up, then says they're on the list", async () => {
    const store = storeOf([meetup("a", "Sunday Swiss", SUNDAY)]);
    await show(store);
    await tap("Count me in");
    expect(store.signUp).toHaveBeenCalledWith("a", ME);
    const said = within(cards()[0]!).getByRole("status");
    expect(said).toHaveTextContent("On the list");
    // What the card says now takes the focus, so a screen reader hears it and the keyboard is not lost.
    expect(said).toHaveFocus();
    expect(cards()[0]).toHaveTextContent("3 coming");
    expect(screen.queryByRole("button", { name: /^Count me in/ })).toBeNull();
  });

  it("takes them off again with \"Can't make it\", and says they said so", async () => {
    const store = storeOf([meetup("a", "Sunday Swiss", SUNDAY, { attendees: [person("u-ann"), person(ME)] })]);
    await show(store);
    expect(within(cards()[0]!).getByRole("status")).toHaveTextContent("On the list");
    await tap("Can't make it");
    expect(store.withdraw).toHaveBeenCalledWith("a", ME);
    expect(within(cards()[0]!).getByRole("status")).toHaveTextContent("You said you can't make it.");
    expect(screen.getByRole("button", { name: "Count me in, Sunday Swiss" })).toBeInTheDocument();
  });

  it("offers the waitlist on a full meetup, and a place in line once they are on it", async () => {
    await show(storeOf([meetup("a", "Sunday Swiss", SUNDAY, { spaces: full() }), meetup("b", "Casual Sunday", LATER, { spaces: full(["u-cy", ME]) })]));
    const [fullOne, waitingOne] = cards();
    expect(fullOne).toHaveTextContent("Full. Join the waitlist and you move up when a spot opens.");
    expect(fullOne).toHaveTextContent("2 coming · 2 spots");
    expect(within(fullOne!).getByRole("button", { name: "Join the waitlist, Sunday Swiss" })).toBeInTheDocument();
    expect(waitingOne).toHaveTextContent("On the waitlist");
    expect(within(waitingOne!).getByRole("status")).toHaveTextContent("You're 2nd on the waitlist.");
    expect(within(waitingOne!).getByRole("button", { name: "Take me off the waitlist, Casual Sunday" })).toBeInTheDocument();
  });

  it("makes the next meetup's Count me in the main button once the night on the screen is over, and only that one", async () => {
    await show(storeOf([meetup("a", "Sunday Swiss", SUNDAY), meetup("b", "Casual Sunday", LATER)]), { over: true });
    const [first, second] = screen.getAllByRole("button", { name: /^Count me in, / });
    expect(first).toHaveClass("button-primary");
    expect(second).not.toHaveClass("button-primary");
  });

  it("has no main button while the night on the screen is still the player's next move", async () => {
    await show(storeOf([meetup("a", "Sunday Swiss", SUNDAY)]));
    expect(screen.getByRole("button", { name: "Count me in, Sunday Swiss" })).not.toHaveClass("button-primary");
  });

  it("says when a tap didn't go through, and leaves the card as it was", async () => {
    const store = storeOf([meetup("a", "Sunday Swiss", SUNDAY)]);
    store.signUp.mockRejectedValueOnce(new Error("offline"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await show(store);
    await tap("Count me in");
    expect(within(cards()[0]!).getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    expect(screen.getByRole("button", { name: "Count me in, Sunday Swiss" })).toBeEnabled();
    quiet.mockRestore();
  });

  it("holds its buttons for the cards' first moment, so a thumb on its way elsewhere does not land on one", async () => {
    vi.useFakeTimers();
    try {
      await show(storeOf([meetup("a", "Sunday Swiss", SUNDAY)]), { settleMs: 600 });
      expect(screen.getByRole("button", { name: "Count me in, Sunday Swiss" })).toBeDisabled();
      await act(() => vi.advanceTimersByTimeAsync(600));
      expect(screen.getByRole("button", { name: "Count me in, Sunday Swiss" })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows nothing but the way back when the list can't be read", async () => {
    const store = storeOf([meetup("a", "Sunday Swiss", SUNDAY)]);
    store.loadUpcoming.mockRejectedValueOnce(new Error("offline"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await show(store);
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.getByRole("link", { name: "Past meetups" })).toBeInTheDocument();
    quiet.mockRestore();
  });
});
