import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { CheckInKeptError, type Attendee, type EventStore, type Night, type Tonight as TonightData } from "../events/events";
import { Tonight } from "./Tonight";

// A player's own check-in the database kept when they took it back: its policies
// let a player take theirs back only while the night is open, so it is a night closed as they
// tapped. The screen says nothing went wrong with the connection; it looks again and shows the
// night as it is, as it did before the store could tell.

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
const CHECK_IN_OPEN = new Date("2026-11-19T23:30:00Z");
const rosa: Attendee = { userId: ME, displayName: "Rosa Rookie", rating: null, signedUp: true, checkedIn: true };
const tonight: TonightData = { night, attendees: [rosa], rounds: [], final: null };

function store(undoCheckIn: EventStore["undoCheckIn"]) {
  const nothing = () => Promise.resolve();
  return {
    loadTonight: vi.fn(() => Promise.resolve(tonight)),
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve([]),
    loadSeason: () => Promise.resolve(null),
    signUp: nothing,
    withdraw: nothing,
    checkIn: nothing,
    undoCheckIn: vi.fn(undoCheckIn),
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
  } satisfies EventStore;
}

async function show(events: EventStore) {
  render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={events} now={() => CHECK_IN_OPEN} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

describe("a player's own check-in the database kept", () => {
  it("is not said as a lost connection: the screen looks again and shows the night as it is", async () => {
    const events = store(() => Promise.reject(new CheckInKeptError()));
    await show(events);
    fireEvent.click(screen.getByRole("button", { name: "Undo check-in" }));
    await waitFor(() => expect(events.loadTonight).toHaveBeenCalledTimes(2));
    expect(events.undoCheckIn).toHaveBeenCalledWith("n1", ME);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Undo check-in" })).toBeEnabled();
  });

  it("still says so when the write did not get through", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const events = store(() => Promise.reject(new TypeError("Failed to fetch")));
    await show(events);
    fireEvent.click(screen.getByRole("button", { name: "Undo check-in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through.");
  });
});
