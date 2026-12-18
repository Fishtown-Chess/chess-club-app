// The Meetup screen on a Ladder night: before the quads are seated, the
// player's quad with their games in order and its table, the game now being their first with no
// result, reporting on it, and the other quads underneath.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { Attendee, Board, BoardPlayer, BoardResult, EventStore, Night, NightQuad, Round, Tonight as TonightData } from "../events/events";
import { LADDER_LATE, LADDER_SOON, QUAD_RULE } from "../ladder/ladder";
import { Tonight } from "./Tonight";

const ME = "u-ellie";
const session: Session = {
  user: { id: ME, email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true },
  roles: ["player"],
};
const auth: AuthValue = { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };

const ladderNight: Night = {
  id: "n1",
  name: "Ladder night 2",
  status: "open",
  format: "ladder",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
};
const DURING = new Date("2026-11-19T23:30:00Z");

const person = (userId: string, displayName: string, checkedIn = true): Attendee => ({ userId, displayName, rating: null, signedUp: true, checkedIn });
const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: 1000 });
const ellie = player(ME, "Ellie Park");
const sam = player("u-sam", "Sam Okafor");
const ann = player("u-ann", "Ann Lee");
const ben = player("u-ben", "Ben Ode");
const cy = player("u-cy", "Cy Park");
const dee = player("u-dee", "Dee Moss");

function board(n: number, white: BoardPlayer, black: BoardPlayer, quad: number, result: BoardResult | null = null): Board {
  return {
    board: n,
    gameId: `g-${white.userId}-${black.userId}`,
    quad,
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

const quads: NightQuad[] = [
  { number: 1, label: "Quad 1", players: ["u-ann", ME, "u-sam", "u-ben"], pick: null },
  { number: 2, label: "Quad 2", players: ["u-cy", "u-dee"], pick: null },
];

/** Quad 1 of four on boards 1 and 2, as rounds() plays it; Quad 2 of two on board 3, twice. */
function seated(first: BoardResult | null = null): Round[] {
  return [
    { number: 1, boards: [board(1, ann, ben, 1), board(2, ellie, sam, 1, first), board(3, cy, dee, 2)] },
    { number: 2, boards: [board(1, sam, ann, 1), board(2, ben, ellie, 1), board(3, dee, cy, 2)] },
    { number: 3, boards: [board(1, ann, ellie, 1), board(2, sam, ben, 1)] },
  ];
}

const room = [person(ME, "Ellie Park"), person("u-sam", "Sam Okafor"), person("u-ann", "Ann Lee"), person("u-ben", "Ben Ode"), person("u-cy", "Cy Park"), person("u-dee", "Dee Moss")];

function fakeStore(tonight: TonightData) {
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
    requestBye: vi.fn<NonNullable<EventStore["requestBye"]>>(write),
    withdrawBye: vi.fn<NonNullable<EventStore["withdrawBye"]>>(write),
    onChange: () => () => {},
  };
}

async function show(tonight: TonightData) {
  const store = fakeStore(tonight);
  render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={store} now={() => DURING} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
  return store;
}

const ladder = (rounds: Round[], attendees: Attendee[] = room, seatedQuads = rounds.length > 0 ? quads : []): TonightData => ({
  night: ladderNight,
  attendees,
  rounds,
  final: null,
  quads: seatedQuads,
});
const yourGame = () => screen.getByRole("status", { name: "Your game" });
const yourQuad = () => screen.getByRole("region", { name: "Your quad · Quad 1" });

describe("a Ladder night on Tonight", () => {
  it("says the quads are seated when the organizer starts, before they are", async () => {
    await show(ladder([]));
    expect(screen.getByText(`You're checked in. ${LADDER_SOON}`)).toBeInTheDocument();
    expect(screen.queryByText(/Pairings will show up here/)).toBeNull();
    expect(screen.queryByRole("button", { name: "I have to miss a round" })).toBeNull();
  });

  it("leads with the player's first game, then their quad: who is in it, every game with board and colour, and the table", async () => {
    await show(ladder(seated()));
    expect(yourGame()).toHaveTextContent("Your board 2");
    expect(yourGame()).toHaveTextContent("Sam Okafor");
    const quad = yourQuad();
    expect(quad).toHaveTextContent("Ann Lee, Ellie Park (you), Sam Okafor, Ben Ode");
    // Its games round by round, with the same boards list a Swiss round has.
    for (const round of [1, 2, 3]) expect(within(quad).getByRole("region", { name: `Quad 1, round ${round}` })).toBeInTheDocument();
    expect(within(quad).getByRole("region", { name: "Quad 1, round 3" })).toHaveTextContent("Ann Lee");
    // The table, dimmed and saying why while a game has no result.
    expect(within(quad).getByRole("table")).toBeInTheDocument();
    expect(quad).toHaveTextContent("Not every game has a result yet, so the order can still change.");
    expect(quad).toHaveTextContent(QUAD_RULE);
    // The other quad is underneath, for anyone looking round the room.
    expect(screen.getByRole("region", { name: "Quad 2" })).toHaveTextContent("Cy Park, Dee Moss");
    // A Swiss night's boards list of the latest round is not shown.
    expect(screen.queryByRole("region", { name: "Round 3" })).toBeNull();
  });

  it("moves the card to the next game once one has a result, not to the latest round's", async () => {
    await show(ladder(seated("1-0")));
    // Round 2: Ben has White, Ellie Black, on board 2. Round 3 is there too, and is not the one on the card.
    expect(yourGame()).toHaveTextContent("Your board 2");
    expect(yourGame()).toHaveTextContent("Ben Ode");
    // The table counts the win already.
    const row = within(yourQuad()).getByRole("row", { name: /Ellie Park/ });
    expect(row).toHaveTextContent("1");
    // The game played is listed under the player's earlier games, where it can still be said to be wrong.
    expect(screen.getByText("Your earlier games today")).toBeInTheDocument();
  });

  it("reports the game on the card", async () => {
    const store = await show(ladder(seated()));
    fireEvent.click(within(screen.getByRole("group", { name: "When it ends" })).getByRole("button", { name: "I won" }));
    fireEvent.click(screen.getByRole("button", { name: "Report it" }));
    await waitFor(() => expect(store.reportResult).toHaveBeenCalledWith("g-u-ellie-u-sam", ME, "1-0"));
  });

});

describe("a player in no quad", () => {
  const lateSession: Session = { ...session, user: { id: "u-late", email: "lou@example.com" }, profile: { displayName: "Late Lou", confirmed: true } };
  it("says the quads were seated before they checked in", async () => {
    const store = fakeStore(ladder(seated(), [...room, person("u-late", "Late Lou")]));
    render(
      <MemoryRouter>
        <AuthContext.Provider value={{ ...auth, state: { status: "signed-in", session: lateSession } }}>
          <Tonight events={store} now={() => DURING} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(screen.getByText(`You're checked in. ${LADDER_LATE}`)).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Your game" })).toBeNull();
    // Every quad is there to look at.
    expect(screen.getByRole("region", { name: "Quad 1" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Quad 2" })).toBeInTheDocument();
  });
});

describe("a closed Ladder night", () => {
  const final = [
    { userId: "u-ann", place: 1, gamePoints: 3, seasonPoints: 30, section: 1 },
    { userId: ME, place: 2, gamePoints: 2, seasonPoints: 22, section: 1 },
    { userId: "u-sam", place: 3, gamePoints: 1, seasonPoints: 14, section: 1 },
    { userId: "u-ben", place: 4, gamePoints: 0, seasonPoints: 6, section: 1 },
    { userId: "u-cy", place: 1, gamePoints: 2, seasonPoints: 20, section: 2 },
    { userId: "u-dee", place: 2, gamePoints: 0, seasonPoints: 4, section: 2 },
  ];
  const closed = (more: Partial<TonightData> = {}): TonightData => ({
    ...ladder(seated("1-0")),
    night: { ...ladderNight, status: "closed" },
    final,
    ...more,
  });

  it("shows the results quad by quad, with each quad's places, points, season points and who moved", async () => {
    await show(closed());
    expect(screen.getByRole("status")).toHaveTextContent("This meetup is over. You finished 2nd of 4 in Quad 1, with 2 points, and earned 22 season points.");
    const first = screen.getByRole("region", { name: "Quad 1" });
    expect(
      within(first)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent),
    ).toEqual(["1Ann Lee330Stays", "2Ellie Park (you)222Stays", "3Sam Okafor114Stays", "4Ben Ode06Down"]);
    const second = screen.getByRole("region", { name: "Quad 2" });
    expect(within(second).getAllByRole("row")[1]).toHaveTextContent("1Cy Park220Up");
    // Each quad's places are its own: no one table where four players are 1st.
    expect(screen.queryByRole("region", { name: "Final table" })).not.toBeInTheDocument();
    // Its games are under it, folded away, round by round.
    expect(within(first).getByText("Quad 1's games")).toBeInTheDocument();
    expect(within(first).getAllByRole("region", { name: /^Quad 1, round/ })).toHaveLength(3);
  });

  it("names the armageddon winner, and says where a quad's winner moves", async () => {
    await show(closed({ quads: [{ ...quads[0]!, pick: "u-ann" }, quads[1]!], final: final.map((row) => (row.userId === ME ? { ...row, place: 1 } : row.userId === "u-ann" ? { ...row, place: 2 } : row)) }));
    expect(screen.getByText("Ann Lee won the armageddon game for first.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("You won Quad 1, with 2 points, and earned 22 season points.");
  });

  it("falls back to one table when the results do not say their quad", async () => {
    await show(closed({ final: final.map(({ userId, place, gamePoints, seasonPoints }) => ({ userId, place, gamePoints, seasonPoints })) }));
    expect(screen.getByRole("heading", { name: "Final table" })).toBeInTheDocument();
  });
});
