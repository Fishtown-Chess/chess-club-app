// The organizer's night page on a Ladder night: seating the quads with the
// server's preview, the quads with their results boards and tables, taking the seating back, the
// armageddon pick, and closing with it.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { LadderNightStatus } from "@fscc/rules";
import { AuthContext, type AuthValue, type Session } from "../../auth/auth";
import type { Attendee, Board, BoardPlayer, BoardResult, EventStore, NightQuad, Round, Tonight } from "../../events/events";
import { FunctionError, type ClubFunctions, type NightStatus } from "../../functions/functions";
import { UNSEAT_STARTED } from "../../ladder/ladder";
import type { OrganizerNight, OrganizerStore } from "../../organize/organize";
import type { Settled } from "../../organize/settled";
import { OrganizeNightRoute } from "./OrganizeNight";

const session: Session = {
  user: { id: "u-olu", email: "olu.adeyemi@example.com" },
  profile: { displayName: "Olu Adeyemi", confirmed: true },
  roles: ["organizer"],
};
const auth: AuthValue = { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
const NOW = new Date("2026-11-21T00:30:00Z");

const ladderNight: OrganizerNight = {
  id: "e2",
  name: "Ladder night 2",
  status: "open",
  format: "ladder",
  startsAt: "2026-11-21T00:00:00Z",
  checkinOpensAt: "2026-11-20T23:00:00Z",
  checkinClosesAt: "2026-11-21T00:00:00Z",
  location: "The back room",
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
  seasonId: "ladder-season",
};

const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: 1000 });
const ann = player("u-ann", "Ann Lee");
const ben = player("u-ben", "Ben Ode");
const cy = player("u-cy", "Cy Park");
const dee = player("u-dee", "Dee Moss");
const attendee = (who: BoardPlayer): Attendee => ({ ...who, signedUp: true, checkedIn: true });

function board(n: number, white: BoardPlayer, black: BoardPlayer, result: BoardResult | null = null): Board {
  return {
    board: n,
    gameId: `g-${white.userId}-${black.userId}`,
    quad: 1,
    white,
    black,
    result,
    status: result === null ? "pending" : "final",
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
  };
}

const quad: NightQuad = { number: 1, label: "Quad 1", players: ["u-ann", "u-ben", "u-cy", "u-dee"], pick: null };

/** One quad of four, as rounds() plays it: 1v4 2v3, 3v1 4v2, 1v2 3v4. */
function rounds(results: (BoardResult | null)[] = [null, null, null, null, null, null]): Round[] {
  return [
    { number: 1, boards: [board(1, ann, dee, results[0]), board(2, ben, cy, results[1])] },
    { number: 2, boards: [board(1, cy, ann, results[2]), board(2, dee, ben, results[3])] },
    { number: 3, boards: [board(1, ann, ben, results[4]), board(2, cy, dee, results[5])] },
  ];
}

const tonight = (played: Round[], quads: NightQuad[] = played.length > 0 ? [quad] : []): Tonight => ({
  night: ladderNight,
  attendees: [ann, ben, cy, dee].map(attendee),
  rounds: played,
  final: null,
  quads,
});

const ladderStatus = (more: Partial<LadderNightStatus> = {}): LadderNightStatus => ({
  seated: false,
  canSeat: true,
  seatBlockers: [],
  ifSeatedNow: [["u-ann", "u-ben", "u-cy", "u-dee"]],
  canUnseat: false,
  quads: [],
  canClose: false,
  closeBlockers: [{ kind: "not-seated" }],
  ...more,
});

const status = (ladder: LadderNightStatus): NightStatus => ({
  eventId: "e2",
  name: "Ladder night 2",
  status: "open",
  format: "ladder",
  rounds: null,
  roundsPaired: 0,
  nextRound: null,
  checkedIn: 4,
  canPair: false,
  blockers: [{ kind: "not-swiss", format: "ladder" }],
  nextBye: null,
  ladder,
});

function fakes(details: Tonight, ladder: LadderNightStatus) {
  const organize = {
    loadNights: vi.fn(() => Promise.resolve([ladderNight])),
    loadNight: vi.fn(() => Promise.resolve(ladderNight)),
    createNight: vi.fn(() => Promise.resolve("e9")),
    updateNight: vi.fn(() => Promise.resolve()),
    setNightStatus: vi.fn(() => Promise.resolve()),
    createSeason: vi.fn(() => Promise.resolve("s9")),
    updateSeason: vi.fn(() => Promise.resolve()),
    findMembers: vi.fn(() => Promise.resolve([])),
    setResult: vi.fn(() => Promise.resolve()),
    reopenGame: vi.fn(() => Promise.resolve()),
    restoreReport: vi.fn(() => Promise.resolve()),
    settleClaim: vi.fn(() => Promise.resolve()),
    settleDispute: vi.fn(() => Promise.resolve()),
    deleteDraft: vi.fn(() => Promise.resolve()),
    loadSettled: vi.fn(() => Promise.resolve(new Map<string, Settled>())),
  } satisfies OrganizerStore;
  const nothing = vi.fn(() => Promise.resolve());
  const events = {
    loadTonight: vi.fn(() => Promise.resolve(null)),
    loadPastNights: vi.fn(() => Promise.resolve([])),
    loadNight: vi.fn(() => Promise.resolve(details)),
    loadSeasons: vi.fn(() => Promise.resolve([])),
    loadSeason: vi.fn(() => Promise.resolve(null)),
    signUp: nothing,
    withdraw: nothing,
    checkIn: nothing,
    undoCheckIn: nothing,
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
  } satisfies EventStore;
  const functions = {
    nightStatus: vi.fn(() => Promise.resolve(status(ladder))),
    pairRound: vi.fn(() => Promise.reject(new Error("not on a Ladder night"))),
    unpairRound: vi.fn(() => Promise.reject(new Error("not on a Ladder night"))),
    closeNight: vi.fn(() => Promise.reject(new Error("not on a Ladder night"))),
    recomputeStandings: vi.fn(() => Promise.reject(new Error("not on a Ladder night"))),
    seatQuads: vi.fn<NonNullable<ClubFunctions["seatQuads"]>>(() => Promise.resolve({ eventId: "e2", created: true, rounds: 3, quads: [] })),
    unseatQuads: vi.fn<NonNullable<ClubFunctions["unseatQuads"]>>(() => Promise.resolve({ eventId: "e2", deleted: true })),
    closeLadderNight: vi.fn<NonNullable<ClubFunctions["closeLadderNight"]>>(() =>
      Promise.resolve({ eventId: "e2", format: "ladder", closed: true, results: [], ladder: [] }),
    ),
  } satisfies ClubFunctions;
  return { organize, events, functions };
}

async function show(made: ReturnType<typeof fakes>) {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={["/organize/nights/e2"]}>
        <Routes>
          <Route
            path="/organize/nights/:id"
            element={<OrganizeNightRoute organize={made.organize} events={made.events} functions={made.functions} now={() => NOW} />}
          />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  await screen.findByRole("heading", { level: 1 });
  await waitFor(() => expect(made.functions.nightStatus).toHaveBeenCalled());
  return made;
}

describe("a Ladder night before its quads are seated", () => {
  it("previews the seating from the server, and seats the quads", async () => {
    const made = await show(fakes(tonight([]), ladderStatus()));
    const seat = await screen.findByRole("region", { name: "Seat the quads" });
    expect(seat).toHaveTextContent("4 checked in, so 1 quad.");
    expect(within(seat).getByRole("list", { name: "If seated now" })).toHaveTextContent("Quad 1: Ann Lee, Ben Ode, Cy Park and Dee Moss.");
    // No Swiss pairing on a Ladder night.
    expect(screen.queryByRole("button", { name: /Pair round/ })).toBeNull();
    fireEvent.click(within(seat).getByRole("button", { name: "Seat the quads" }));
    await waitFor(() => expect(made.functions.seatQuads).toHaveBeenCalledWith("e2"));
  });

  it("says in words what holds seating up", async () => {
    await show(fakes(tonight([]), ladderStatus({ canSeat: false, ifSeatedNow: null, seatBlockers: [{ kind: "too-few-players", checkedIn: 1 }] })));
    const seat = await screen.findByRole("region", { name: "Seat the quads" });
    expect(within(seat).getByRole("list", { name: "Before the quads can be seated" })).toHaveTextContent(
      "Only 1 player is checked in. A quad needs at least 2.",
    );
    expect(within(seat).queryByRole("button", { name: "Seat the quads" })).toBeNull();
  });

  it("says what the server said when it refuses", async () => {
    const made = fakes(tonight([]), ladderStatus());
    made.functions.seatQuads.mockRejectedValueOnce(
      new FunctionError("cannot-seat", "The quads cannot be seated.", { blockers: [{ kind: "another-night-seated", eventId: "e1", name: "Ladder night 1" }] }),
    );
    await show(made);
    fireEvent.click(await screen.findByRole("button", { name: "Seat the quads" }));
    expect(await screen.findByText(/Ladder night 1 is seated and still open/)).toBeInTheDocument();
  });
});

describe("a seated Ladder night", () => {
  it("shows each quad's results board, round by round, with its table", async () => {
    await show(fakes(tonight(rounds()), ladderStatus({ seated: true, canSeat: false, ifSeatedNow: null, seatBlockers: [{ kind: "seated" }], canUnseat: true })));
    const results = await screen.findByRole("region", { name: "Quad 1" });
    const rows = within(results).getAllByRole("listitem").map((item) => item.querySelector("p")?.textContent?.split(" W ")[0]);
    expect(rows).toEqual(["Round 1 · Board 1", "Round 1 · Board 2", "Round 2 · Board 1", "Round 2 · Board 2", "Round 3 · Board 1", "Round 3 · Board 2"]);
    expect(results).toHaveTextContent("Needs you: 6 with no result yet (every game).");
    expect(screen.getByRole("region", { name: "Quad 1 table" })).toHaveTextContent("Not every game has a result yet");
  });

  it("takes the seating back after asking, while nobody has played", async () => {
    const made = await show(fakes(tonight(rounds()), ladderStatus({ seated: true, canSeat: false, ifSeatedNow: null, canUnseat: true })));
    fireEvent.click(await screen.findByRole("button", { name: "Take the seating back, for a late arrival" }));
    expect(screen.getByText(/Take the seating back\? Every game of the meetup goes/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, take it back" }));
    await waitFor(() => expect(made.functions.unseatQuads).toHaveBeenCalledWith("e2"));
  });

  it("keeps the seating once somebody has played", async () => {
    await show(fakes(tonight(rounds(["1-0", null, null, null, null, null])), ladderStatus({ seated: true, canSeat: false, ifSeatedNow: null, canUnseat: false })));
    expect(await screen.findByText(UNSEAT_STARTED)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Take the seating back/ })).toBeNull();
  });
});

describe("closing a Ladder night", () => {
  // Ann beats Dee and draws Cy and Ben; Ben beats Cy and draws Ann and Dee: level for first on everything.
  const tied = ["1-0", "1-0", "1/2-1/2", "1/2-1/2", "1/2-1/2", "1/2-1/2"] as const;

  it("asks who won the armageddon game, and closes with it after asking", async () => {
    const made = await show(fakes(tonight(rounds([...tied])), ladderStatus({ seated: true, canSeat: false, ifSeatedNow: null })));
    const close = await screen.findByRole("region", { name: "Close the meetup" });
    // The close leads once every game is in, and waits for the armageddon winner.
    expect(within(close).getByRole("button", { name: "Close the meetup" })).toBeDisabled();
    expect(within(close).getByRole("list", { name: "Before the meetup can close" })).toHaveTextContent(
      "Quad 1: Ann Lee and Ben Ode are tied for first. Pick who won the armageddon game.",
    );
    const pick = screen.getByRole("group", { name: /Armageddon for first/ });
    expect(pick).toHaveTextContent("Needs you");
    fireEvent.click(within(pick).getByRole("button", { name: "Ben Ode" }));
    expect(within(pick).getByRole("button", { name: "Ben Ode" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(close).getByRole("button", { name: "Close the meetup" }));
    const sheet = screen.getByRole("alertdialog");
    expect(sheet).toHaveTextContent("Close Ladder night 2? Each quad's winner moves up a quad and its last place down. Quad 1's armageddon goes to Ben Ode.");
    fireEvent.click(within(sheet).getByRole("button", { name: "Close the meetup" }));
    await waitFor(() => expect(made.functions.closeLadderNight).toHaveBeenCalledWith("e2", [{ quad: 1, winner: "u-ben" }]));
  });

  it("closes a night with no tie without asking about armageddon", async () => {
    const made = await show(fakes(tonight(rounds(["1-0", "1-0", "0-1", "0-1", "1-0", "1-0"])), ladderStatus({ seated: true, canSeat: false, ifSeatedNow: null })));
    expect(screen.queryByRole("group", { name: /Armageddon/ })).toBeNull();
    fireEvent.click(within(await screen.findByRole("region", { name: "Close the meetup" })).getByRole("button", { name: "Close the meetup" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Close the meetup" }));
    await waitFor(() => expect(made.functions.closeLadderNight).toHaveBeenCalledWith("e2", []));
  });
});
