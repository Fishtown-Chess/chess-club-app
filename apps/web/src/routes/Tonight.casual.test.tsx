// The Meetup screen on a casual night (no ratings beside names), and
// the next round counting down on a Swiss one.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { Attendee, Board, BoardPlayer, EventStore, Night, Round, Tonight as TonightData } from "../events/events";
import { CASUAL_AFTER, CASUAL_NO_BOARD } from "./casual-night";
import { Tonight } from "./Tonight";

const ME = "u-ellie";
const session: Session = {
  user: { id: ME, email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true },
  roles: ["player"],
};
const auth: AuthValue = { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };

const casualNight: Night = {
  id: "n1",
  name: "Casual Thursday",
  status: "open",
  format: "casual",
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
const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: 1000 });
const board = (n: number, white: BoardPlayer, black: BoardPlayer, more: Partial<Board> = {}): Board => ({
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
  ...more,
});
const ellie = player(ME, "Ellie Park");
const sam = player("u-sam", "Sam Okafor");
const ann = player("u-ann", "Ann Lee");
const ben = player("u-ben", "Ben Ode");
const room = [person(ME, "Ellie Park"), person("u-sam", "Sam Okafor"), person("u-ann", "Ann Lee"), person("u-ben", "Ben Ode"), person("u-cy", "Cy Park")];

function fakeStore(tonight: TonightData) {
  const write = vi.fn(() => Promise.resolve());
  const store = {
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
  return store;
}

async function show(tonight: TonightData, at: Date) {
  const store = fakeStore(tonight);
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

const casual = (rounds: Round[], attendees: Attendee[] = room): TonightData => ({ night: casualNight, attendees, rounds, final: null });
const paired: Round = { number: 1, boards: [board(1, ann, ben), board(2, ellie, sam)] };
const yourGame = () => screen.getByRole("status", { name: "Your game" });

describe("a casual night on Tonight", () => {
  it("tells a checked-in player they get a board at the start", async () => {
    await show(casual([]), DURING);
    expect(
      screen.getByText("You're checked in. Social meetup: you'll get a board at the start. After your first game, play whoever's free."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Pairings will show up here/)).toBeNull();
  });

  it("shows the player's board, colour and opponent, and asks for no result", async () => {
    await show(casual([paired]), LATER);
    expect(yourGame()).toHaveTextContent("Board 2. You have White against Sam Okafor.");
    expect(yourGame()).toHaveTextContent(CASUAL_AFTER);
    // A casual meetup has no rounds to count: the chip says it is under way.
    expect(screen.getByText("Under way")).toBeInTheDocument();
    expect(screen.queryByText("Round 1")).toBeNull();
    expect(screen.queryByRole("group", { name: "When it ends" })).toBeNull();
    for (const name of ["I won", "Draw", "I lost", "My opponent isn't here", "That's wrong"]) expect(screen.queryByRole("button", { name })).toBeNull();
    // No table, no byes to ask for, and the boards say where everyone starts.
    expect(screen.queryByRole("heading", { name: /Standings/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "I have to miss a round" })).toBeNull();
    expect(screen.queryByRole("heading", { name: /all boards/ })).toBeNull();
    // A casual player can go whenever they like.
    expect(screen.getByRole("button", { name: /leaving/i })).toBeInTheDocument();
  });

  it("tells a player with no board they play the next person to check in, and who else has none", async () => {
    await show(casual([{ number: 1, boards: [board(1, ann, ben), board(2, sam, player("u-dee", "Dee Fox"))] }]), LATER);
    expect(yourGame()).toHaveTextContent(CASUAL_NO_BOARD);
    expect(yourGame()).toHaveTextContent("Also without a board: Cy Park. Find each other and play.");
  });

  it("names nobody else when the player is the only one without a board", async () => {
    await show(casual([{ number: 1, boards: [board(1, ann, ben), board(2, sam, player("u-cy", "Cy Park"))] }]), LATER);
    expect(yourGame()).toHaveTextContent(CASUAL_NO_BOARD);
    expect(yourGame()).not.toHaveTextContent("Also without a board");
  });

  it("says who played whom once it is over: no round, no result, no table", async () => {
    await show({ ...casual([paired]), night: { ...casualNight, status: "closed" } }, LATER);
    expect(screen.getByText("This meetup is over. Here is who played whom.")).toHaveAttribute("role", "status");
    expect(screen.getByRole("heading", { name: "Who played whom" })).toBeInTheDocument();
    const list = screen.getByRole("region", { name: "Who played whom" });
    // As a screen reader hears a row: the colours are said, the result's place says only that they played.
    expect(list).toHaveTextContent("Board 1 White: Ann Lee played Black: Ben Ode");
    expect(list).toHaveTextContent("Board 2 White: Ellie Park (you) played Black: Sam Okafor");
    // Nothing a league night's page says: it had no rounds to name, and no game of it is still being played.
    expect(document.body).not.toHaveTextContent("Playing");
    expect(document.body).not.toHaveTextContent("Round 1");
    expect(document.body).not.toHaveTextContent("how it finished");
    expect(screen.queryByRole("heading", { name: "Pairings" })).toBeNull();
  });

  describe("at a meetup that kept finding games", () => {
    const cy = player("u-cy", "Cy Park");
    const dee = player("u-dee", "Dee Fox");
    const eve = player("u-eve", "Eve Moss");
    const finn = player("u-finn", "Finn Walsh");
    const gus = player("u-gus", "Gus Fenn");
    const hal = player("u-hal", "Hal Ruiz");
    const ivy = player("u-ivy", "Ivy Chen");
    const at = (minutes: number) => new Date(Date.parse(casualNight.startsAt) + minutes * 60_000).toISOString();
    const game = (id: number, n: number, white: BoardPlayer, black: BoardPlayer, minutes: number) => board(n, white, black, { gameId: `game-${id}`, pairedAt: at(minutes) });
    // As the store reads a closed meetup with a board count: every game, by board, then in the order made.
    const evening: Round = {
      number: 1,
      boards: [
        game(1, 1, ann, ben, 0),
        game(7, 1, ben, dee, 25),
        game(12, 1, cy, hal, 55),
        game(2, 2, ellie, sam, 0),
        game(10, 2, sam, ivy, 40),
        game(3, 3, cy, dee, 0),
        game(8, 3, eve, gus, 30),
        game(13, 3, ellie, ivy, 60),
        game(4, 4, eve, finn, 0),
        game(6, 4, ann, cy, 20),
        game(11, 4, ben, eve, 50),
        game(5, 5, gus, hal, 0),
        game(9, 5, finn, hal, 35),
      ],
    };
    const over = () => ({ ...casual([evening]), night: { ...casualNight, status: "closed" as const, boards: 5 } });
    const rows = () => within(screen.getByRole("region", { name: "Who played whom" })).getAllByRole("listitem", { hidden: true });

    it("lists every game in the order played, a board once for each game on it", async () => {
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      await show(over(), LATER);
      expect(rows().map((row) => row.querySelector(".board-number")?.textContent)).toEqual(
        ["1", "2", "3", "4", "5", "4", "1", "3", "5", "2", "4", "1", "3"].map((n) => `Board ${n}`),
      );
      expect(rows()[5]).toHaveTextContent("Board 4 White: Ann Lee played Black: Cy Park");
      expect(rows()[10]).toHaveTextContent("Board 4 White: Ben Ode played Black: Eve Moss");
      // One row for each game: none lost to another with the same board.
      expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key/);
      errors.mockRestore();
    });

    it("shows the first ten and every game of the player's own, and the rest when asked", async () => {
      await show(over(), LATER);
      const shown = () => within(screen.getByRole("region", { name: "Who played whom" })).getAllByRole("listitem");
      // The first ten, and the player's last game, made after them.
      expect(shown()).toHaveLength(11);
      expect(shown()[10]).toHaveTextContent("Board 3 White: Ellie Park (you) played Black: Ivy Chen");
      expect(shown()[10]).toHaveClass("mine");
      const more = screen.getByRole("button", { name: "Show all 13 games" });
      expect(more).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(more);
      expect(shown()).toHaveLength(13);
      expect(screen.getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
      expect(shown()).toHaveLength(11);
    });

    it("folds nothing when only one game would be hidden", async () => {
      const short = { ...evening, boards: evening.boards.filter((one) => one.gameId !== "game-12") };
      await show({ ...over(), rounds: [short] }, LATER);
      expect(within(screen.getByRole("region", { name: "Who played whom" })).getAllByRole("listitem")).toHaveLength(12);
      expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
    });
  });

  it("says only that it is over when it closed before anyone was paired", async () => {
    await show({ ...casual([]), night: { ...casualNight, status: "closed" } }, LATER);
    expect(screen.getByText("This meetup is over.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("heading", { name: "Who played whom" })).toBeNull();
  });

  it("shows no rating beside a name, on the lists or the boards", async () => {
    const rated = room.map((attendee) => ({ ...attendee, rating: 1000 }));
    await show(casual([paired], rated), LATER);
    expect(screen.getAllByText("Sam Okafor").length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent("1000");
  });

  it("still shows them on a Swiss night", async () => {
    const rated = room.map((attendee) => ({ ...attendee, rating: 1000 }));
    await show({ ...casual([paired], rated), night: { ...casualNight, format: "swiss", rounds: 5 } }, LATER);
    expect(document.body).toHaveTextContent("1000");
  });
});

describe("a round over and the next not paired", () => {
  const swiss: Night = { ...casualNight, name: "Swiss night 2", format: "swiss", rounds: 5 };
  const done = (b: Board): Board => ({ ...b, result: "1-0", status: "final" });
  const round1: Round = { number: 1, boards: [done(board(1, ann, ben)), done(board(2, ellie, sam))] };

  it("says the next round waits for an organizer", async () => {
    await show({ night: { ...swiss, nextRoundHeld: true }, attendees: room, rounds: [round1], final: null }, LATER);
    expect(screen.getByText("Round 2 waits for an organizer to pair it.")).toBeInTheDocument();
  });

  it("says nothing of it while the round is being played", async () => {
    const playing: Round = { number: 1, boards: [done(board(1, ann, ben)), board(2, ellie, sam)] };
    await show({ night: swiss, attendees: room, rounds: [playing], final: null }, LATER);
    expect(screen.queryByText(/waits for an organizer/)).toBeNull();
  });

  it("is never shown on a casual night", async () => {
    await show({ ...casual([{ number: 1, boards: [done(board(1, ann, ben))] }]) }, LATER);
    expect(screen.queryByText(/waits for an organizer/)).toBeNull();
  });
});
