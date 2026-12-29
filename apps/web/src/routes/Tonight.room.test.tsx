// The Meetup screen at a social meetup that keeps finding games:
// which card a player gets, what the boards list is called, and what leaving asks. The card itself
// is FindAGame.test.tsx's.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { Attendee, Board, BoardPlayer, EventStore, Night, Round, Tonight as TonightData } from "../events/events";
import { CASUAL_AFTER, CASUAL_SOON } from "./casual-night";
import { FINDS_SOON, LEAVE_ROOM, ON_THE_BOARDS } from "./find-a-game";
import { Tonight } from "./Tonight";

const ME = "u-ellie";
const session: Session = {
  user: { id: ME, email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true },
  roles: ["player"],
};
const auth: AuthValue = { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };

const night: Night = {
  id: "n1",
  name: "Social Sunday",
  status: "open",
  format: "casual",
  boards: 12,
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
};
const DURING = new Date("2026-11-19T23:30:00Z");
const LATER = new Date("2026-11-20T00:30:00Z");

const person = (userId: string, displayName: string, checkedIn = true): Attendee => ({ userId, displayName, rating: null, signedUp: true, checkedIn });
const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: null });
const board = (n: number, white: BoardPlayer, black: BoardPlayer): Board => ({
  board: n,
  gameId: `game-${n}`,
  white,
  black,
  result: null,
  status: "pending",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
  pairedAt: "2026-11-20T00:00:00Z",
  heldBy: null,
});
const ellie = player(ME, "Ellie Park");
const sam = player("u-sam", "Sam Okafor");
const ann = player("u-ann", "Ann Lee");
const ben = player("u-ben", "Ben Ode");
const room = [person(ME, "Ellie Park"), person("u-sam", "Sam Okafor"), person("u-ann", "Ann Lee"), person("u-ben", "Ben Ode")];

function fakeStore(tonight: TonightData, taps = true) {
  const write = vi.fn(() => Promise.resolve());
  return {
    loadTonight: vi.fn<EventStore["loadTonight"]>(() => Promise.resolve(tonight)),
    loadPastNights: vi.fn<EventStore["loadPastNights"]>(() => Promise.resolve([])),
    loadNight: vi.fn<EventStore["loadNight"]>(() => Promise.resolve(null)),
    loadSeasons: vi.fn<EventStore["loadSeasons"]>(() => Promise.resolve([])),
    loadSeason: vi.fn<EventStore["loadSeason"]>(() => Promise.resolve(null)),
    signUp: vi.fn<EventStore["signUp"]>(write),
    withdraw: vi.fn<EventStore["withdraw"]>(write),
    checkIn: vi.fn<EventStore["checkIn"]>(write),
    undoCheckIn: vi.fn<EventStore["undoCheckIn"]>(write),
    reportResult: vi.fn<EventStore["reportResult"]>(write),
    disputeResult: vi.fn<EventStore["disputeResult"]>(write),
    claimNoShow: vi.fn<EventStore["claimNoShow"]>(write),
    ...(taps
      ? {
          roomTap: vi.fn<NonNullable<EventStore["roomTap"]>>(() => Promise.resolve("tap-1")),
          takeBackTap: vi.fn<NonNullable<EventStore["takeBackTap"]>>(write),
        }
      : {}),
    onChange: () => () => {},
  };
}

async function show(tonight: TonightData, at: Date, taps = true) {
  const store = fakeStore(tonight, taps);
  render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={store} now={() => at} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
  return store;
}

const meetup = (rounds: Round[], more: Partial<TonightData> = {}): TonightData => ({ night, attendees: room, rounds, final: null, looking: [], ...more });
const started = (...boards: Board[]): Round[] => [{ number: 1, boards }];
const yourGame = () => screen.getByRole("status", { name: "Your game" });

describe("a social meetup that keeps finding games on the Meetup screen", () => {
  it("tells a checked-in player before the start that the app finds them games after it", async () => {
    await show(meetup([]), DURING);
    expect(screen.getByText(`You're checked in. ${FINDS_SOON}`)).toBeInTheDocument();
    // With more people than boards the last to check in start in line: nobody is promised a board.
    expect(FINDS_SOON).toMatch(/^At the start you get a board, or a place in line for the next one free\. /);
    expect(screen.queryByText(new RegExp(CASUAL_SOON))).toBeNull();
  });

  it("gives a player in a game the card with the one button", async () => {
    await show(meetup(started(board(1, ann, ben), board(2, ellie, sam))), LATER);
    expect(yourGame()).toHaveTextContent("Your board 2");
    expect(yourGame()).toHaveTextContent("You have White against Sam Okafor.");
    expect(yourGame()).not.toHaveTextContent(CASUAL_AFTER);
    expect(screen.getByRole("button", { name: "Find me a game" })).toBeInTheDocument();
    expect(screen.queryByText(/You're checked in/)).toBeNull();
  });

  it("calls the games that are on what they are, for a player in none of them", async () => {
    await show(meetup(started(board(1, ann, ben))), LATER);
    expect(yourGame()).toHaveTextContent("You're not in a game.");
    expect(screen.getByRole("heading", { name: ON_THE_BOARDS })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: ON_THE_BOARDS })).toHaveTextContent("Ann Lee");
    expect(screen.queryByRole("heading", { name: "Where everyone starts" })).toBeNull();
  });

  it("lists no boards while no game is on", async () => {
    await show(meetup(started(), { looking: [{ userId: ME, board: 3, since: "2026-11-20T00:20:00Z" }] }), LATER);
    expect(yourGame()).toHaveTextContent("Your board 3");
    expect(screen.queryByRole("heading", { name: ON_THE_BOARDS })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Where everyone starts" })).toBeNull();
  });

  it("sends a tap for this meetup and reads it again", async () => {
    const store = await show(meetup(started(board(1, ann, ben))), LATER);
    const before = store.loadTonight.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Find me a game" }));
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(store.roomTap).toHaveBeenCalledExactlyOnceWith("n1", { kind: "find", endingGameId: null });
    expect(store.loadTonight.mock.calls.length).toBeGreaterThan(before);
  });

  it("asks someone leaving about the meetup, not about a round", async () => {
    await show(meetup(started(board(2, ellie, sam))), LATER);
    fireEvent.click(screen.getByRole("button", { name: "I'm leaving" }));
    expect(screen.getByText(LEAVE_ROOM)).toBeInTheDocument();
    expect(screen.queryByText(/Leave after round/)).toBeNull();
  });

  it("keeps the check-in card for someone who is not checked in", async () => {
    const away = room.map((each) => (each.userId === ME ? person(ME, "Ellie Park", false) : each));
    await show(meetup(started(board(1, ann, ben)), { attendees: away }), LATER);
    expect(screen.queryByRole("button", { name: "Find me a game" })).toBeNull();
    expect(screen.queryByRole("status", { name: "Your game" })).toBeNull();
  });

  it("tells a player who left that they left the meetup, and lets them back in by themselves after check-in closes", async () => {
    const gone = room.map((each) => (each.userId === ME ? { ...person(ME, "Ellie Park", false), leftAfterRound: 1 } : each));
    await show(meetup(started(board(1, ann, ben)), { attendees: gone }), LATER);
    expect(screen.getByText('You left the meetup. Back? Tap "I\'m back in" and the app finds you a game.')).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I'm back in" })).toBeInTheDocument();
    expect(screen.queryByText(/after round|Your games count/)).toBeNull();
  });

  it("keeps the card of a meetup that pairs once where the store cannot send taps", async () => {
    await show(meetup(started(board(1, ann, ben), board(2, ellie, sam))), LATER, false);
    expect(yourGame()).toHaveTextContent(CASUAL_AFTER);
    expect(screen.queryByRole("button", { name: "Find me a game" })).toBeNull();
  });

  it("keeps the card and the words of a meetup with no board count", async () => {
    const once: TonightData = { night: { ...night, boards: null }, attendees: room, rounds: started(board(1, ann, ben)), final: null };
    await show(once, LATER);
    expect(screen.queryByRole("button", { name: "Find me a game" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Where everyone starts" })).toBeInTheDocument();
  });
});
