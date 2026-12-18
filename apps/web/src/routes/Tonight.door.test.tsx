import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import type { Attendee, Board, BoardPlayer, EventStore, Night, Tonight as TonightData } from "../events/events";
import { Tonight } from "./Tonight";

// The door code opens the front door, `/`, the same every week. For a player who is signed
// in, that is the home screen, so the home screen has to lead with what the player needs at that
// moment of the night: right under the night's heading, before anything else they could tap or
// read. One test for each stage of a night.

const ME = "u-rosa";
const auth: AuthValue = {
  state: { status: "signed-in", session: { user: { id: ME, email: "rosa@example.com" }, profile: { displayName: "Rosa Rookie", confirmed: true }, roles: ["player"] } },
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
  rounds: 4,
  timeControl: { minutes: 10, increment: 0 },
};
const BEFORE = new Date("2026-11-19T20:00:00Z");
const CHECK_IN_OPEN = new Date("2026-11-19T23:30:00Z");
const CHECK_IN_CLOSED = new Date("2026-11-20T00:30:00Z");

const attendee = (userId: string, displayName: string, checkedIn: boolean): Attendee => ({ userId, displayName, rating: null, signedUp: true, checkedIn });
const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: 1200 });
const rosa = player(ME, "Rosa Rookie");
const [ada, pete, iris] = [player("u-ada", "Ada Moss"), player("u-pete", "Pete Hale"), player("u-iris", "Iris Bellamy")];
const board = (n: number, white: BoardPlayer, black: BoardPlayer, result: Board["result"] = null): Board => ({
  board: n,
  gameId: `g${n}`,
  white,
  black,
  result,
  status: result === null ? "pending" : "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
const room = [attendee("u-ada", "Ada Moss", true), attendee("u-pete", "Pete Hale", true), attendee("u-iris", "Iris Bellamy", true)];

function store(tonight: TonightData): EventStore {
  const nothing = () => Promise.resolve();
  return {
    loadTonight: () => Promise.resolve(tonight),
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
}

async function show(tonight: TonightData, at: Date) {
  render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={store(tonight)} now={() => at} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

/**
 * What the screen leads with: the first thing under the night's heading that speaks to the player
 * (a line that says where they stand, their own game, a notice) and the first button. The
 * heading's own lines (when, where, what is played) and the "Updated" line are not it.
 */
function lead() {
  const heading = screen.getByRole("heading", { level: 1 });
  const after = (element: Element) => heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING;
  const said = screen
    .getAllByRole("status")
    .filter((element) => after(element) && !element.closest(".updated") && !element.closest(".your-game-status"));
  const card = document.querySelector(".your-game");
  const first = [...said, ...(card ? [card] : [])].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0];
  const firstButton = screen
    .queryAllByRole("button")
    .filter((element) => after(element) && !element.closest(".updated"))
    .map((element) => element.textContent)[0];
  return { first: first ?? null, text: first?.textContent ?? null, button: firstButton ?? null };
}

/** Whether `a` comes before `b` on the page. */
const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("the home screen, opened from the door code", () => {
  it("before check-in opens, leads with not being on the list yet and a way to say you're coming", async () => {
    await show({ night, attendees: room, rounds: [], final: null }, BEFORE);
    const { text, button } = lead();
    expect(text).toBe("You're not on the list for this meetup yet. Are you coming?");
    expect(button).toBe("Count me in");
    expect(screen.getByText("Check-in opens at 6:00 PM.")).toBeInTheDocument();
  });

  it("once check-in is open, leads a player who is not checked in with Check in", async () => {
    await show({ night, attendees: room, rounds: [], final: null }, CHECK_IN_OPEN);
    const { text, button } = lead();
    expect(text).toBe("Check-in is open until 7:00 PM. Tap when you're in the room.");
    expect(button).toBe("Check in");
  });

  it("during a round, leads a player who is playing with their own board", async () => {
    const rounds = [{ number: 1, boards: [board(1, ada, pete), board(2, rosa, iris)] }];
    await show({ night, attendees: [...room, attendee(ME, "Rosa Rookie", true)], rounds, final: null }, CHECK_IN_CLOSED);
    const { first, text } = lead();
    expect(first).toHaveClass("your-game");
    expect(text).toMatch(/^Your board 2/);
    expect(text).toContain("White: Rosa Rookie (you)");
    expect(text).toContain("Black: Iris Bellamy 1200");
    expect(text).toContain("You have White.");
    // The other boards fold behind one row while the game is on.
    expect(before(first!, screen.getByText("All 2 boards"))).toBe(true);
  });

  it("during a round, leads someone who has just walked in with Check in, above the boards", async () => {
    const rounds = [{ number: 1, boards: [board(1, ada, pete)] }];
    await show({ night, attendees: [...room, { ...attendee(ME, "Rosa Rookie", false), signedUp: false }], rounds, final: null }, CHECK_IN_OPEN);
    const { first, text, button } = lead();
    expect(text).toBe("Check-in is open until 7:00 PM. Tap when you're in the room.");
    expect(button).toBe("Check in");
    expect(before(first!, screen.getByRole("heading", { name: "Round 1, all boards" }))).toBe(true);
  });

  it("during a round after check-in has closed, tells someone not checked in who to find", async () => {
    const rounds = [{ number: 1, boards: [board(1, ada, pete)] }];
    await show({ night, attendees: room, rounds, final: null }, CHECK_IN_CLOSED);
    const { first, text } = lead();
    expect(text).toBe("Check-in has closed. Find an organizer and they'll add you.");
    expect(before(first!, screen.getByRole("heading", { name: "Round 1, all boards" }))).toBe(true);
  });

  it("after the night is closed, leads with how it finished, above the final table", async () => {
    const rounds = [{ number: 1, boards: [board(1, ada, pete, "1-0"), board(2, rosa, iris, "1-0")] }];
    const final = [
      { userId: "u-ada", place: 1, gamePoints: 1, seasonPoints: 3 },
      { userId: ME, place: 1, gamePoints: 1, seasonPoints: 3 },
      { userId: "u-pete", place: 3, gamePoints: 0, seasonPoints: 1 },
      { userId: "u-iris", place: 3, gamePoints: 0, seasonPoints: 1 },
    ];
    const players = [...room, attendee(ME, "Rosa Rookie", true)];
    await show({ night: { ...night, status: "closed" }, attendees: players, rounds, final }, CHECK_IN_CLOSED);
    const { first, text, button } = lead();
    expect(text).toMatch(/^This meetup is over\. /);
    expect(button).toBeNull();
    expect(before(first!, screen.getByRole("table"))).toBe(true);
  });
});
