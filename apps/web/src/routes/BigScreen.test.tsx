import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { AuthContext, type AuthState, type AuthValue, type Session } from "../auth/auth";
import type { Role } from "../auth/roles";
import { formatPoints, nightStandings, type Attendee, type Board, type BoardPlayer, type EventStore, type Night, type Round, type Tonight } from "../events/events";
import { REFRESH_MS } from "../lib/usePolledLoad";
import { BigScreenRoute, BigScreenSession, IDLE_MS, TURN_MS } from "./BigScreen";

const sessionAs = (role: Role): Session => ({
  user: { id: "u-priya", email: "priya.raman@example.com" },
  profile: { displayName: "Priya Raman", confirmed: true },
  roles: [role],
});
const signedIn = (role: Role = "organizer"): AuthState => ({ status: "signed-in", session: sessionAs(role) });
const authWith = (state: AuthState): AuthValue => ({ state, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() });

// Thursday 19 November 2026, half past seven in the evening in Rookwood: check-in closed at seven.
const NOW = new Date("2026-11-20T00:30:00Z");
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: 3,
  timeControl: { minutes: 10, increment: 0 },
};

const player = (name: string, rating = 1000): BoardPlayer => ({ userId: `u-${name.toLowerCase().replace(" ", "-")}`, displayName: name, rating });
const ana = player("Ana Silva", 1400);
const ben = player("Ben Okafor", 1300);
const cal = player("Cal Reyes", 1200);
const dee = player("Dee Marsh", 1100);
const eve = player("Eve Quinn", 1000);
const everyone = [ana, ben, cal, dee, eve];
const here = (who: BoardPlayer, checkedIn = true): Attendee => ({ ...who, signedUp: true, checkedIn });
const board = (n: number, white: BoardPlayer, black: BoardPlayer | null, more: Partial<Board> = {}): Board => ({
  board: n,
  gameId: `g${n}`,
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
const bye = (n: number, who: BoardPlayer) => board(n, who, null, { result: "+/-", status: "final" });

const beforeRound1: Tonight = { night, attendees: [here(ana), here(ben), here(cal, false)], rounds: [], final: null };
/** Round 1 with one result in, one game still being played, and Eve sitting out. */
const round1: Round = { number: 1, boards: [board(1, ana, ben, { result: "1-0", status: "final" }), board(2, cal, dee), bye(3, eve)] };
const duringRound1: Tonight = { night, attendees: everyone.map((who) => here(who)), rounds: [round1], final: null };
/** Round 1 with every result in, one of them reported and still inside its window. */
const round1Reported: Round = { number: 1, boards: [round1.boards[0]!, board(2, cal, dee, { result: "1/2-1/2", status: "submitted" }), bye(3, eve)] };
/** Round 1 with the draw final and disputed: it counts while an organizer looks. */
const round1Disputed: Round = {
  number: 1,
  boards: [round1.boards[0]!, board(2, cal, dee, { result: "1/2-1/2", status: "final", disputedBy: "u-dee", disputedAs: "Dee Marsh won (0-1)." }), bye(3, eve)],
};
/** Round 1 with every result final: the window passed. */
const round1Over: Round = { number: 1, boards: [round1.boards[0]!, board(2, cal, dee, { result: "1/2-1/2", status: "final" }), bye(3, eve)] };
const afterRound1: Tonight = { ...duringRound1, rounds: [round1Over] };
const closed: Tonight = {
  ...afterRound1,
  night: { ...night, status: "closed" },
  // The database's order, which is not the order the browser would work out.
  final: [eve, ana, cal, dee, ben].map((who, index) => ({ userId: who.userId, place: index + 1, gamePoints: 5 - index, seasonPoints: 10 })),
};

/** A room of `count` people in round 1: half of them on White, the rest across the board. */
function room(count: number): Tonight {
  const people = Array.from({ length: count }, (_, index) => player(`Player ${String(index + 1).padStart(2, "0")}`, 2000 - index));
  const boards = Array.from({ length: Math.floor(count / 2) }, (_, index) => board(index + 1, people[index * 2]!, people[index * 2 + 1]!));
  return { night, attendees: people.map((who) => here(who)), rounds: [{ number: 1, boards }], final: null };
}

function store(loadNight: EventStore["loadNight"], more: Partial<EventStore> = {}): EventStore {
  return {
    loadTonight: () => Promise.resolve(null),
    loadPastNights: () => Promise.resolve([]),
    loadNight,
    loadSeasons: () => Promise.resolve([]),
    loadSeason: () => Promise.resolve(null),
    signUp: () => Promise.resolve(),
    withdraw: () => Promise.resolve(),
    checkIn: () => Promise.resolve(),
    undoCheckIn: () => Promise.resolve(),
    reportResult: () => Promise.resolve(),
    disputeResult: () => Promise.resolve(),
    claimNoShow: () => Promise.resolve(),
    ...more,
  };
}
const showing = (tonight: Tonight | null) => store(() => Promise.resolve(tonight));

/** Where the router is. A span, not an <output>: an <output> is a status, and the screen has one of its own. */
function Where() {
  return <span data-testid="path">{useLocation().pathname}</span>;
}

function tree(events: EventStore | null, state: AuthState) {
  return (
    <MemoryRouter initialEntries={["/nights/n1/big-screen"]}>
      <AuthContext.Provider value={authWith(state)}>
        <Routes>
          <Route element={<BigScreenSession />}>
            <Route path="/nights/:id/big-screen" element={<BigScreenRoute events={events} now={() => NOW} />} />
          </Route>
          <Route path="*" element={<p>Another screen</p>} />
        </Routes>
        <Where />
      </AuthContext.Provider>
    </MemoryRouter>
  );
}

function show(events: EventStore | null, state: AuthState = signedIn()) {
  const rendered = render(tree(events, state));
  return { ...rendered, become: (next: AuthState) => rendered.rerender(tree(events, next)) };
}

/** Lets a look that has been asked for come back. */
const settle = () => act(() => Promise.resolve());
const rowsOf = (table: HTMLElement) => within(table).getAllByRole("row").slice(1).map((row) => row.textContent);
const listed = (name: string) => within(screen.getByRole("region", { name })).getAllByRole("listitem");
/** The night's table as the rules work it out, written the way a row of the screen reads: place, name, points. */
const tableOf = (tonight: Tonight) => nightStandings(tonight).map((row) => `${row.place}${row.displayName}${formatPoints(row.points)}`);
/** The rows on the page showing: the stylesheet hides the ones marked off. */
const onPage = (items: HTMLElement[]) => items.filter((item) => !item.classList.contains("off")).map((item) => item.textContent);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the big screen during a round", () => {
  it("names who sits the round out by request under the boards, apart from the odd-room bye", async () => {
    const sat: Round = { ...round1, boards: [...round1.boards, board(4, dee, null, { result: "1/2-1/2", status: "final" })] };
    const { container } = show(showing({ ...duringRound1, rounds: [sat] }));
    expect(await screen.findByRole("table", { name: "Round 1 pairings" })).toBeInTheDocument();
    // Each on a line of its own: the two side by side wrapped over the last board at 1280x720.
    expect([...container.querySelectorAll(".big-bye")].map((line) => line.textContent)).toEqual([
      "Bye Eve Quinn a point without a game",
      "Sitting out Dee Marsh asked to, no points",
    ]);
  });

  it("says a second bye of the night is no point, where the first is a point without a game", async () => {
    // Eve sat round 1 out with the bye, and the room gives it to her again in round 2.
    const round2: Round = { number: 2, boards: [board(1, ana, cal), board(2, ben, dee), bye(3, eve)] };
    const { container } = show(showing({ ...afterRound1, rounds: [round1Over, round2] }));
    expect(await screen.findByRole("table", { name: "Round 2 pairings" })).toBeInTheDocument();
    expect(container.querySelector(".big-bye")).toHaveTextContent("Bye Eve Quinn a second bye today, so no point");
  });

  it("posts who has asked to sit a later round out, for the whole room to see", async () => {
    // Before round 1, under who is here; during a round, under the boards; between rounds, under the table.
    const asked = [{ userId: cal.userId, round: 2 }];
    const before = show(showing({ ...beforeRound1, attendees: [here(ana), here(ben), here(cal)], byeRequests: asked }));
    expect(await screen.findByRole("region", { name: "Here" })).toBeInTheDocument();
    expect(before.container.querySelector(".big-bye")).toHaveTextContent("Sitting out Cal Reyes, round 2");
    before.unmount();
    const during = show(showing({ ...duringRound1, byeRequests: asked }));
    expect(await screen.findByRole("table", { name: "Round 1 pairings" })).toBeInTheDocument();
    // A line of its own under the bye's, so neither wraps in a row kept one line tall.
    const feet = [...during.container.querySelectorAll(".big-bye")].map((line) => line.textContent);
    expect(feet).toEqual(["Bye Eve Quinn a point without a game", "Sitting out later Cal Reyes, round 2"]);
    during.unmount();
    const between = show(showing({ ...afterRound1, byeRequests: asked }));
    expect(await screen.findByRole("region", { name: "Standings so far" })).toBeInTheDocument();
    expect(between.container.querySelector(".big-bye")).toHaveTextContent("Sitting out Cal Reyes, round 2");
  });

  it("shows the night, the round, each board with its result as it stands, the bye and the standings", async () => {
    const { container } = show(showing(duringRound1));
    expect(await screen.findByRole("heading", { level: 1, name: "Swiss night 2" })).toBeInTheDocument();
    expect(screen.getByText("Rookwood Chess Club · Thursday, November 19")).toBeInTheDocument();
    expect(screen.getByText("Round 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 boards finished")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Round 1 is being played. When your game is over, report the result on your phone.");

    const table = screen.getByRole("table", { name: "Round 1 pairings" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["#Board", "White", "Black", "Result"]);
    // Names without ratings: across the room, the name and the board number are what is looked for.
    expect(rowsOf(table)).toEqual(["1Ana SilvaBen Okafor1-0", "2Cal ReyesDee MarshStill playing"]);
    expect(container.querySelector(".big-bye")).toHaveTextContent("Bye Eve Quinn a point without a game");

    // The table the home screen shows, in the rules' order. A win and the bye count a point; the
    // game still being played counts nothing yet. Ana is ahead of Eve on Cumulative, which takes the
    // bye's point back out.
    const standings = listed("Standings so far").map((item) => item.textContent);
    expect(standings).toEqual(tableOf(duringRound1));
    expect(standings).toHaveLength(5);
    expect(standings).toEqual(expect.arrayContaining(["1Ana Silva1", "2Eve Quinn1", "4Cal Reyes0"]));
  });

  it("has no header and no navigation of the app's, only its own quiet controls", async () => {
    show(showing(duringRound1));
    await screen.findByRole("table");
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.queryByRole("banner")).not.toHaveTextContent("Sign out");
    const controls = screen.getByRole("navigation", { name: "Big screen" });
    expect(within(controls).getByRole("link", { name: "Back to the app" })).toBeInTheDocument();
  });

  it("words a no-show, a game nobody came to and a dispute as the boards list does", async () => {
    const boards = [
      board(1, ana, ben, { result: "+/-", status: "final" }),
      board(2, cal, dee, { result: "-/-", status: "final" }),
      board(3, eve, player("Fay Lund"), { result: "0-1", status: "flagged" }),
    ];
    show(showing({ ...duringRound1, rounds: [{ number: 1, boards }] }));
    const table = await screen.findByRole("table");
    expect(rowsOf(table)).toEqual(["1Ana SilvaBen OkaforBlack didn't come", "2Cal ReyesDee MarshNeither came", "3Eve QuinnFay LundDisputed"]);
    // A disputed board holds the round open.
    expect(screen.getByText("2 of 3 boards finished")).toBeInTheDocument();
  });

  // Rule 3: a result that can still change never looks like a final one.
  it("dims a result that can still change, with the phones' word for why, and says the table rests on it", async () => {
    const boards = [
      board(1, ana, ben, { result: "1-0", status: "final" }),
      board(2, cal, dee, { result: "1/2-1/2", status: "submitted" }),
      board(3, eve, player("Fay Lund"), { result: "0-1", status: "flagged" }),
    ];
    show(showing({ ...duringRound1, rounds: [{ number: 1, boards }] }));
    const table = await screen.findByRole("table");
    // Reported and inside its window: "waiting", read after the score, as on the boards list.
    expect(rowsOf(table)).toEqual(["1Ana SilvaBen Okafor1-0", "2Cal ReyesDee Marsh½-½, waiting", "3Eve QuinnFay LundDisputed"]);
    const cells = within(table).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").at(-1)!);
    expect(cells[0]).not.toHaveClass("big-unsettled");
    expect(cells[1]).toHaveClass("big-unsettled", "big-waiting");
    expect(cells[2]).toHaveClass("big-unsettled");
    expect(cells[2]).not.toHaveClass("big-waiting");
    // The table counts the reported draw as it stands and leaves the dispute out, and says so.
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(within(standings).getByRole("heading", { level: 2 })).toHaveTextContent("Standings so far · Results waiting");
  });

  // The table leaves a disputed game out until an organizer settles it, so both its
  // players' points can still change. The phones' table dims them; the room's did not.
  it("dims the points of both players of a disputed game in the table, as the phones' table does", async () => {
    const disputed: Round = { number: 1, boards: [round1.boards[0]!, board(2, cal, dee, { result: "0-1", status: "flagged" }), bye(3, eve)] };
    const tonight: Tonight = { ...duringRound1, rounds: [disputed] };
    show(showing(tonight));
    await screen.findByRole("table", { name: "Round 1 pairings" });
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(within(standings).getByRole("heading", { level: 2 })).toHaveTextContent("Standings so far · Results waiting");
    const dimmed = [...standings.querySelectorAll(".big-points.big-unsettled")].map((points) => points.closest("li")?.textContent);
    // Cal and Dee, whose game is disputed; Ana's win, Ben's loss and Eve's bye are final.
    expect(dimmed.sort()).toEqual(tableOf(tonight).filter((row) => row.includes("Cal Reyes") || row.includes("Dee Marsh")).sort());
    expect(dimmed).toHaveLength(2);
  });

  // The two meet in one round: a second bye counts nothing and waits on nothing, so it is neither a
  // point nor dimmed, while the disputed game's two players are dimmed.
  it("dims a disputed game's players, and not a second bye's, which is no point and final", async () => {
    const round2: Round = { number: 2, boards: [board(1, ana, cal, { result: "1-0", status: "final" }), board(2, ben, dee, { result: "1-0", status: "flagged" }), bye(3, eve)] };
    const tonight: Tonight = { ...afterRound1, rounds: [round1Over, round2] };
    const { container } = show(showing(tonight));
    await screen.findByRole("table", { name: "Round 2 pairings" });
    expect(container.querySelector(".big-bye")).toHaveTextContent("Bye Eve Quinn a second bye today, so no point");
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(within(standings).getByRole("heading", { level: 2 })).toHaveTextContent("Standings so far · Results waiting");
    // Eve keeps round 1's point and nothing for round 2's bye; Ben's and Dee's game is left out.
    const rows = tableOf(tonight);
    expect(rows.find((row) => row.includes("Eve Quinn"))).toMatch(/Eve Quinn1$/);
    const dimmed = [...standings.querySelectorAll(".big-points.big-unsettled")].map((points) => points.closest("li")?.textContent);
    expect(dimmed.sort()).toEqual(rows.filter((row) => row.includes("Ben Okafor") || row.includes("Dee Marsh")).sort());
  });

  it("says nothing of waiting once every result is final", async () => {
    show(showing(duringRound1));
    await screen.findByRole("table");
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(within(standings).getByRole("heading", { level: 2 })).toHaveTextContent(/^Standings so far$/);
    expect(document.querySelector(".big-unsettled")).toBeNull();
  });

  it("looks again on the timer and shows a result that has come in", async () => {
    vi.useFakeTimers();
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(duringRound1));
    show(store(loadNight));
    await settle();
    expect(loadNight).toHaveBeenCalledExactlyOnceWith("n1");
    expect(rowsOf(screen.getByRole("table"))[1]).toBe("2Cal ReyesDee MarshStill playing");

    const reported: Round = { number: 1, boards: [round1.boards[0]!, board(2, cal, dee, { result: "0-1", status: "submitted" }), bye(3, eve)] };
    loadNight.mockResolvedValue({ ...duringRound1, rounds: [reported, { number: 2, boards: [board(1, ana, dee), board(2, ben, eve), bye(3, cal)] }] });
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(loadNight).toHaveBeenCalledTimes(2);
    // Round 2 was paired meanwhile: the screen moves on to it.
    expect(screen.getByText("Round 2 of 3")).toBeInTheDocument();
    expect(rowsOf(screen.getByRole("table", { name: "Round 2 pairings" }))).toEqual(["1Ana SilvaDee MarshStill playing", "2Ben OkaforEve QuinnStill playing"]);
  });

  it("looks again when the demo says the night changed", async () => {
    let changed = () => {};
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(duringRound1));
    const unsubscribe = vi.fn();
    const { unmount } = show(
      store(loadNight, {
        onChange: (listener) => {
          changed = listener;
          return unsubscribe;
        },
      }),
    );
    await screen.findByRole("table");
    loadNight.mockResolvedValue(afterRound1);
    act(() => changed());
    expect(await screen.findByText("Round 1 is over. Round 2 shows up here when it's paired.")).toBeInTheDocument();
    unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});

describe("the big screen between rounds, before the first and after the last", () => {
  it("shows the standings and says the next round shows up when it is paired", async () => {
    show(showing(afterRound1));
    expect(await screen.findByText("Round 1 is over. Round 2 shows up here when it's paired.")).toHaveAttribute("role", "status");
    expect(screen.getByText("Every board finished")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    const standings = listed("Standings so far").map((item) => item.textContent);
    expect(standings).toEqual(tableOf(afterRound1));
    // Every result is final: nothing waits, nothing is dimmed.
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^Standings so far$/);
    expect(document.querySelector(".big-unsettled")).toBeNull();
    for (const line of ["Cal Reyes½", "Dee Marsh½", "Ben Okafor0"]) {
      expect(standings.some((row) => row?.endsWith(line))).toBe(true);
    }
  });

  // "Round 1 is over" and the boards taken down while a result could still be disputed.
  it("keeps the boards up while a report from before reports were final at once is still waiting, and says it can still change", async () => {
    show(showing({ ...duringRound1, rounds: [round1Reported] }));
    expect(await screen.findByText("Round 1's results are in. A dimmed one can still change.")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.getByText("2 of 2 boards finished")).toBeInTheDocument();
    expect(rowsOf(screen.getByRole("table", { name: "Round 1 pairings" }))).toEqual(["1Ana SilvaBen Okafor1-0", "2Cal ReyesDee Marsh½-½, waiting"]);
    // The draw counts as reported: its two players' points are dimmed, and the title says why.
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(within(standings).getByRole("heading", { level: 2 })).toHaveTextContent("Standings so far · Results waiting");
    const dimmed = [...standings.querySelectorAll(".big-points.big-unsettled")].map((points) => points.closest("li")?.textContent);
    expect(dimmed.sort()).toEqual(["3Cal Reyes½", "3Dee Marsh½"]);
  });

  it("goes on to the standings with a disputed result, which counts dimmed until an organizer settles it", async () => {
    show(showing({ ...duringRound1, rounds: [round1Disputed] }));
    expect(await screen.findByText("Round 1 is over. Round 2 shows up here when it's paired.")).toHaveAttribute("role", "status");
    const standings = screen.getByRole("region", { name: "Standings so far" });
    expect(within(standings).getByRole("heading", { level: 2 })).toHaveTextContent("Standings so far · Results waiting");
    const dimmed = [...standings.querySelectorAll(".big-points.big-unsettled")].map((points) => points.closest("li")?.textContent);
    expect(dimmed.sort()).toEqual(["3Cal Reyes½", "3Dee Marsh½"]);
  });

  it("says the table is final once an organizer closes the night, after the last round", async () => {
    show(showing({ ...afterRound1, night: { ...night, rounds: 1 } }));
    expect(await screen.findByText("That was the last round. The table is final when an organizer closes the meetup.")).toHaveAttribute("role", "status");
    expect(screen.getByText("Round 1 of 1")).toBeInTheDocument();
  });

  it("shows who is checked in before round 1, and not who only said they would come", async () => {
    show(showing(beforeRound1));
    expect(await screen.findByText("Before round 1")).toBeInTheDocument();
    expect(screen.getByText("2 checked in")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Check-in has closed. Not on the list? Find an organizer. Pairings show up here when round 1 starts.");
    expect(screen.getByRole("heading", { level: 2, name: "Here · 2" })).toBeInTheDocument();
    expect(listed("Here").map((item) => item.textContent)).toEqual(["Ana Silva", "Ben Okafor"]);
  });

  it("says so when nobody is checked in yet", async () => {
    show(showing({ ...beforeRound1, attendees: [here(cal, false)] }));
    expect(await screen.findByText("Nobody is checked in yet.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Here · 0" })).toBeInTheDocument();
  });

  it("shows the final table as the database has it once the night is closed", async () => {
    show(showing(closed));
    expect(await screen.findByText("This meetup is over. Here is how it finished.")).toHaveAttribute("role", "status");
    // Its edge is paper, not red: nothing is live (rule 2).
    expect(screen.getByText("This meetup is over. Here is how it finished.")).toHaveClass("big-notice-over");
    expect(screen.getByText("5 players")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^Final table$/);
    expect(listed("Final table").map((item) => item.textContent)).toEqual([
      "1Eve Quinn5",
      "2Ana Silva4",
      "3Cal Reyes3",
      "4Dee Marsh2",
      "5Ben Okafor1",
    ]);
  });

  it("says a cancelled night is cancelled, and shows nobody", async () => {
    show(showing({ ...beforeRound1, night: { ...night, status: "cancelled" } }));
    expect(await screen.findByText("This meetup is cancelled.")).toHaveAttribute("role", "status");
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toEqual([]);
  });

  it("says when there is no such night, with the way back", async () => {
    show(showing(null));
    expect(await screen.findByRole("heading", { level: 1, name: "No such meetup" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the app" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Print" })).toBeNull();
  });
});

describe("a room too big for the screen", () => {
  it("keeps fifteen boards on one page, in the smallest type", async () => {
    const { container } = show(showing(room(30)));
    const table = await screen.findByRole("table");
    expect(onPage(within(table).getAllByRole("row").slice(1))).toHaveLength(15);
    expect(container.querySelector(".big-panel")).toHaveClass("tier-16");
    expect(container.querySelector(".big-bye")).toBeNull();
  });

  it("turns the standings beside the boards a page at a time, and keeps every row in the document", async () => {
    vi.useFakeTimers();
    show(showing(room(30)));
    await settle();
    const rows = listed("Standings so far");
    // All thirty are there, for paper and for a narrow screen; fifteen are on the page showing.
    expect(rows).toHaveLength(30);
    expect(onPage(rows)).toHaveLength(15);
    expect(onPage(rows)[0]).toBe("1Player 010");
    expect(screen.getByText("1 to 15 of 30")).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(TURN_MS));
    expect(onPage(listed("Standings so far"))[0]).toBe("1Player 160");
    expect(screen.getByText("16 to 30 of 30")).toBeInTheDocument();

    // And round again.
    act(() => void vi.advanceTimersByTime(TURN_MS));
    expect(screen.getByText("1 to 15 of 30")).toBeInTheDocument();
  });

  it("turns the boards too when there are more than a page holds, with which boards are showing", async () => {
    vi.useFakeTimers();
    const { container } = show(showing(room(40)));
    await settle();
    const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows()).toHaveLength(20);
    expect(onPage(rows()).map((text) => text?.slice(0, 2))).toEqual(["1P", "2P", "3P", "4P", "5P", "6P", "7P", "8P", "9P", "10"]);
    expect(container.querySelector(".big-bye")).toHaveTextContent("Boards 1 to 10 of 20");
    act(() => void vi.advanceTimersByTime(TURN_MS));
    expect(onPage(rows())).toHaveLength(10);
    expect(container.querySelector(".big-bye")).toHaveTextContent("Boards 11 to 20 of 20");
  });

  it("sets thirty across the screen in three columns between rounds, with no page to turn", async () => {
    const full = room(30);
    const over: Round = { number: 1, boards: full.rounds[0]!.boards.map((each) => ({ ...each, result: "1-0", status: "final" })) };
    const { container } = show(showing({ ...full, rounds: [over] }));
    await screen.findByText("Round 1 is over. Round 2 shows up here when it's paired.");
    const rows = listed("Standings so far");
    expect(onPage(rows)).toHaveLength(30);
    const list = container.querySelector<HTMLElement>(".big-list")!;
    expect(list.style.getPropertyValue("--columns")).toBe("3");
    expect(list.style.getPropertyValue("--rows")).toBe("10");
    expect(container.querySelector(".big-panel")).toHaveClass("tier-12");
  });
});

describe("a name too long for its column", () => {
  // The test browser lays nothing out, so every width is 0. Stand in for one that does: a name
  // takes 10 a letter in a column 200 wide, and a row that is not showing has no width at all.
  function layOut() {
    const hidden = (element: HTMLElement) => element.closest(".off") !== null;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return hidden(this) ? 0 : 200;
    });
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return hidden(this) ? 0 : Math.max(200, (this.textContent ?? "").length * 10);
    });
  }
  const long = "Bartholomew Featherstonehaugh-Montgomery";
  const nameCell = (text: string) => screen.getAllByText(text).filter((element) => element.classList.contains("big-name"));

  it("sets it smaller on two lines instead of cutting it short, and leaves the names that fit alone", async () => {
    layOut();
    const bart = player(long);
    show(showing({ ...duringRound1, rounds: [{ number: 1, boards: [board(1, bart, ben), board(2, cal, dee)] }] }));
    await screen.findByRole("table");
    // On the board and in the standings.
    expect(nameCell(long)).toHaveLength(2);
    for (const cell of nameCell(long)) expect(cell).toHaveClass("big-name-long");
    for (const cell of nameCell("Ben Okafor")) expect(cell).not.toHaveClass("big-name-long");
  });

  it("measures a name on a page that was not showing when its turn comes", async () => {
    vi.useFakeTimers();
    layOut();
    const full = room(30);
    // The lowest rated player, so last in the standings: on the second page.
    const last = full.attendees.at(-1)!;
    const renamed: Tonight = {
      ...full,
      attendees: full.attendees.map((person) => (person === last ? { ...person, displayName: long } : person)),
      rounds: [{ number: 1, boards: full.rounds[0]!.boards.map((each) => (each.black?.userId === last.userId ? { ...each, black: { ...each.black, displayName: long } } : each)) }],
    };
    show(showing(renamed));
    await settle();
    const inStandings = () => within(screen.getByRole("region", { name: "Standings so far" })).getByText(long);
    expect(inStandings().closest("li")).toHaveClass("off");
    expect(inStandings()).not.toHaveClass("big-name-long");
    act(() => void vi.advanceTimersByTime(TURN_MS));
    expect(inStandings().closest("li")).not.toHaveClass("off");
    expect(inStandings()).toHaveClass("big-name-long");
  });

  it("starts again from one line when the window changes shape", async () => {
    layOut();
    show(showing({ ...duringRound1, rounds: [{ number: 1, boards: [board(1, player(long), ben)] }] }));
    await screen.findByRole("table");
    expect(nameCell(long)[0]).toHaveClass("big-name-long");
    // A wider window: now everything fits.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1000);
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(nameCell(long)[0]).not.toHaveClass("big-name-long");
  });
});

describe("a big screen left on all night", () => {
  it("keeps the last good night up with a quiet line when a look fails, and drops the line when one works", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(duringRound1));
    show(store(loadNight));
    await settle();
    expect(screen.queryByText(/Couldn't refresh/)).toBeNull();

    loadNight.mockRejectedValue(new Error("offline"));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    // The boards are still there, and the line says how old they are, in the club's time.
    expect(rowsOf(screen.getByRole("table"))).toHaveLength(2);
    expect(screen.getByText("Couldn't refresh. This is the meetup as of 7:30 PM. Still trying.")).toBeInTheDocument();
    expect(error).toHaveBeenCalled();

    loadNight.mockResolvedValue(afterRound1);
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(screen.queryByText(/Couldn't refresh/)).toBeNull();
    expect(screen.getByText("Round 1 is over. Round 2 shows up here when it's paired.")).toBeInTheDocument();
  });

  it("says so when the first look fails, keeps trying, and shows the night when one works", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.reject(new Error("offline")));
    show(store(loadNight));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't fetch the meetup. Check this computer's connection. This screen keeps trying.");

    loadNight.mockResolvedValue(duringRound1);
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("table", { name: "Round 1 pairings" })).toBeInTheDocument();
  });

  it("says so instead of going blank when a night can't be drawn, and draws the next one that can", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    // A round with no boards at all: nothing the stores send, but a TV has nobody to reload it.
    const broken = { ...duringRound1, rounds: [{ number: 1 }] } as unknown as Tonight;
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(broken));
    show(store(loadNight));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong showing the meetup. This screen tries again in a moment.");
    // The way back is still there.
    expect(screen.getByRole("link", { name: "Back to the app" })).toBeInTheDocument();

    loadNight.mockResolvedValue(duringRound1);
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("table", { name: "Round 1 pairings" })).toBeInTheDocument();
  });

  it("stops looking, turning and listening once the screen is gone", async () => {
    vi.useFakeTimers();
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(room(30)));
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const { unmount } = show(store(loadNight));
    await settle();
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS * 3 + TURN_MS * 3 + IDLE_MS));
    expect(loadNight).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    // Every listener the screen put on the window came off again.
    const names = (calls: unknown[][]) => calls.map(([name]) => name).filter((name) => name !== "error").sort();
    expect(names(removed.mock.calls)).toEqual(names(added.mock.calls));
  });

  it("asks the browser to keep the screen awake while it is up, where the browser can", async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ released: false, release }));
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
    try {
      const { unmount } = show(showing(duringRound1));
      await screen.findByRole("table");
      expect(request).toHaveBeenCalledExactlyOnceWith("screen");
      // Holding it already: coming back to the tab does not ask twice.
      fireEvent(document, new Event("visibilitychange"));
      expect(request).toHaveBeenCalledOnce();
      unmount();
      expect(release).toHaveBeenCalledOnce();
    } finally {
      Reflect.deleteProperty(navigator, "wakeLock");
    }
  });
});

describe("the big screen and signing in", () => {
  it("sends a visitor who isn't signed in to /sign-in, and never asks for the night", async () => {
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(duringRound1));
    show(store(loadNight), { status: "signed-out" });
    expect(screen.getByTestId("path")).toHaveTextContent("/sign-in");
    await settle();
    expect(loadNight).not.toHaveBeenCalled();
  });

  it("waits while the session is being read", async () => {
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(duringRound1));
    show(store(loadNight), { status: "loading" });
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
    expect(loadNight).not.toHaveBeenCalled();
  });

  it("says it is signed out when the session ends while it is up, and shows nothing of the night", async () => {
    const { become } = show(showing(duringRound1));
    await screen.findByRole("table");
    become({ status: "signed-out" });
    // Not a sign-in form in place of the night without a word: the screen stays and says so.
    expect(screen.getByTestId("path")).toHaveTextContent("/nights/n1/big-screen");
    expect(screen.getByRole("heading", { level: 1, name: "This screen is signed out" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The meetup is for signed-in members, so it can't be shown. Sign in again on this computer and it comes back on its own.",
    );
    // In a new tab: this one stays on the night's address, and picks the new session up from there.
    const signIn = screen.getByRole("link", { name: "Sign in, in a new tab" });
    expect(signIn).toHaveAttribute("href", "/sign-in");
    expect(signIn).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("Ana Silva")).toBeNull();
  });

  it("brings the night back when someone signs in again in this browser", async () => {
    const loadNight = vi.fn<EventStore["loadNight"]>(() => Promise.resolve(duringRound1));
    const { become } = show(store(loadNight));
    await screen.findByRole("table");
    become({ status: "signed-out" });
    expect(screen.queryByRole("table")).toBeNull();
    become(signedIn("player"));
    expect(await screen.findByRole("table", { name: "Round 1 pairings" })).toBeInTheDocument();
    expect(loadNight).toHaveBeenCalledTimes(2);
  });

  it("renders nothing in a build with no backend", () => {
    const { container } = show(null);
    expect(container.querySelector(".big-screen")).toBeNull();
  });
});

describe("the big screen's controls", () => {
  it("goes back to the organizer's page for an organizer", async () => {
    show(showing(duringRound1), signedIn("organizer"));
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: "Back to the app" })).toHaveAttribute("href", "/organize/nights/n1");
  });

  it("goes back to the home screen for a player while the night is on, and to the night's page once it is closed", async () => {
    const open = show(showing(duringRound1), signedIn("player"));
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: "Back to the app" })).toHaveAttribute("href", "/");
    open.unmount();
    show(showing(closed), signedIn("player"));
    await screen.findByText("Final table", { selector: ".big-round" });
    expect(screen.getByRole("link", { name: "Back to the app" })).toHaveAttribute("href", "/nights/n1");
  });

  it("prints", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    try {
      show(showing(duringRound1));
      fireEvent.click(await screen.findByRole("button", { name: "Print" }));
      expect(print).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers no full screen where the browser has none", async () => {
    show(showing(duringRound1));
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: "Full screen" })).toBeNull();
  });

  it("goes full screen and back where the browser allows it, and leaves full screen on the way back to the app", async () => {
    let element: Element | null = null;
    const page = document.documentElement;
    const request = vi.fn(() => {
      element = page;
      document.dispatchEvent(new Event("fullscreenchange"));
      return Promise.resolve();
    });
    const exit = vi.fn(() => {
      element = null;
      document.dispatchEvent(new Event("fullscreenchange"));
      return Promise.resolve();
    });
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => element });
    Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exit });
    Object.defineProperty(page, "requestFullscreen", { configurable: true, value: request });
    try {
      show(showing(duringRound1));
      fireEvent.click(await screen.findByRole("button", { name: "Full screen" }));
      expect(request).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole("button", { name: "Leave full screen" }));
      expect(exit).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: "Full screen" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
      fireEvent.click(screen.getByRole("link", { name: "Back to the app" }));
      expect(exit).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId("path")).toHaveTextContent("/organize/nights/n1");
    } finally {
      for (const name of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"]) Reflect.deleteProperty(document, name);
      Reflect.deleteProperty(page, "requestFullscreen");
    }
  });

  it("lets the controls fade once the mouse is still, and brings them back when it moves", async () => {
    vi.useFakeTimers();
    const { container } = show(showing(duringRound1));
    await settle();
    const main = container.querySelector(".big-screen")!;
    expect(main).not.toHaveClass("big-idle");
    act(() => void vi.advanceTimersByTime(IDLE_MS));
    expect(main).toHaveClass("big-idle");
    // Faded, not gone: a keyboard still reaches them.
    expect(screen.getByRole("link", { name: "Back to the app" })).toBeInTheDocument();
    fireEvent.pointerMove(window);
    expect(main).not.toHaveClass("big-idle");
    act(() => void vi.advanceTimersByTime(IDLE_MS));
    expect(main).toHaveClass("big-idle");
    fireEvent.keyDown(window, { key: "Tab" });
    expect(main).not.toHaveClass("big-idle");
  });
});

describe("a social meetup that keeps finding games on the big screen", () => {
  const social: Night = { ...night, name: "Social Sunday", format: "casual", rounds: null, boards: 5 };
  const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  /** Ana and Ben play at 1, Cal and Dee at 2, Eve has waited six minutes at 3, 4 is in use without the app, and 5 is free. */
  const roomOn: Tonight = {
    night: social,
    attendees: everyone.map((who) => here(who)),
    rounds: [{ number: 1, pairing: "casual", boards: [board(1, ana, ben, { pairedAt: ago(20) }), board(2, cal, dee, { pairedAt: ago(3) })] }],
    final: null,
    looking: [{ userId: eve.userId, board: 3, since: ago(6) }],
    inUse: [4],
  };

  it("shows the map of the boards, with who plays and who waits, and how to get a game", async () => {
    show(showing(roomOn));
    await settle();
    expect(screen.getByRole("heading", { name: "Social Sunday" })).toBeInTheDocument();
    expect(screen.getByText("Want a game? Sit at a free board, or tap Find me a game on your phone.")).toHaveAttribute("role", "status");
    expect(screen.getByText("2 games on")).toBeInTheDocument();
    expect(screen.getByText("1 waiting")).toBeInTheDocument();
    const tiles = listed("Boards");
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      "Board 1Ana SilvaBen Okafor",
      "Board 2Cal ReyesDee Marsh",
      "Board 3Eve Quinnwaiting 6 min",
      "Board 4In use",
      "Board 5FreeSit down",
    ]);
    // Five minutes and more is red on the map, and says so in words.
    expect(tiles[2]).toHaveClass("big-tile-long");
    expect(tiles.map((tile) => tile.className.replace("big-tile ", ""))).toEqual(["big-tile-playing", "big-tile-playing", "big-tile-long", "big-tile-in-use", "big-tile-free"]);
    // Nothing a league meetup's screen says.
    expect(document.body).not.toHaveTextContent(/Standings|Round 1|result/);
  });

  it("says a shorter wait is someone who wants a game", async () => {
    show(showing({ ...roomOn, looking: [{ userId: eve.userId, board: 3, since: ago(2) }] }));
    await settle();
    expect(listed("Boards")[2]).toHaveTextContent("Board 3Eve Quinnwants a game");
    expect(listed("Boards")[2]).toHaveClass("big-tile-waiting");
  });

  it("lists the first games of one with no board count, with no round, result or table", async () => {
    show(showing({ night: { ...social, boards: null }, attendees: roomOn.attendees, rounds: roomOn.rounds, final: null }));
    await settle();
    expect(screen.getByText("After your first game, play whoever's free, at whichever board opens up.")).toHaveAttribute("role", "status");
    expect(screen.getByText("Under way")).toBeInTheDocument();
    const first = screen.getByRole("table", { name: "Where everyone starts" });
    expect(within(first).getAllByRole("row").slice(1).map((row) => row.textContent)).toEqual(["1Ana SilvaBen Okafor", "2Cal ReyesDee Marsh"]);
    expect(within(first).queryByRole("columnheader", { name: "Result" })).toBeNull();
    // Three columns, so the names keep the room a result would have had.
    for (const row of within(first).getAllByRole("row")) expect(row).toHaveClass("big-board-social");
    expect(document.body).not.toHaveTextContent(/Standings|Round 1|result|finished|Still playing/i);
  });

  it("says it is over once it closes, and shows no table", async () => {
    show(showing({ ...roomOn, night: { ...social, status: "closed" }, final: [] }));
    await settle();
    expect(screen.getByText("This meetup is over. Who played whom is on the meetup's page in the app.")).toHaveAttribute("role", "status");
    expect(screen.getByText("Over")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Boards" })).toBeNull();
    expect(document.body).not.toHaveTextContent(/Final table|players/);
  });
});

describe("the big screen on a Ladder night", () => {
  const ladderNight: Night = { ...night, name: "Ladder night 2", format: "ladder", rounds: null };
  const fay = player("Fay Lund", 900);
  const gus = player("Gus Hart", 800);
  const quadBoard = (n: number, quad: number, white: BoardPlayer, black: BoardPlayer, result: Board["result"] = null) =>
    board(n, white, black, { quad, gameId: `g-${white.userId}-${black.userId}`, result, status: result === null ? "pending" : "final" });
  const quads = [
    { number: 1, label: "Quad 1", players: [ana, ben, cal, dee].map((who) => who.userId), pick: null },
    { number: 2, label: "Quad 2", players: [eve, fay, gus].map((who) => who.userId), pick: null },
  ];
  // Quad 1 is on round 2; Quad 2, of three, is still on round 1, where Gus sits out.
  const rounds: Round[] = [
    { number: 1, boards: [quadBoard(1, 1, ana, dee, "1-0"), quadBoard(2, 1, ben, cal, "1/2-1/2"), quadBoard(3, 2, eve, fay)] },
    { number: 2, boards: [quadBoard(1, 1, cal, ana), quadBoard(2, 1, dee, ben), quadBoard(3, 2, gus, eve)] },
  ];
  const seated: Tonight = { night: ladderNight, attendees: [ana, ben, cal, dee, eve, fay, gus].map((who) => here(who)), rounds, final: null, quads };

  it("waits for the quads to be seated, with who is in the room", async () => {
    show(showing({ ...seated, rounds: [], quads: [] }));
    expect(await screen.findByText("Before seating")).toBeInTheDocument();
    expect(screen.getByText("Check-in has closed. Not on the list? Find an organizer. Quads show up here when they're seated.")).toBeInTheDocument();
    expect(listed("Here")).toHaveLength(7);
  });

  it("shows every quad with its boards, its table and the games of the round it is on", async () => {
    show(showing(seated));
    expect(await screen.findByText("2 quads")).toBeInTheDocument();
    expect(screen.getByText("0 of 2 quads finished")).toBeInTheDocument();
    const first = screen.getByRole("region", { name: "Quad 1" });
    expect(within(first).getByRole("heading", { level: 2 })).toHaveTextContent("Quad 1 · Boards 1 and 2Round 2 of 2");
    expect(within(first).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["1Ana Silva1", "2Ben Okafor½", "3Cal Reyes½", "4Dee Marsh0"]);
    expect(within(first).getByRole("table", { name: "Quad 1, round 2" })).toBeInTheDocument();
    expect(within(first).getAllByRole("row").map((row) => row.textContent)).toEqual(["Board 1Cal ReyesAna SilvaStill playing", "Board 2Dee MarshBen OkaforStill playing"]);
    const second = screen.getByRole("region", { name: "Quad 2" });
    expect(within(second).getByRole("heading", { level: 2 })).toHaveTextContent("Quad 2 · Board 3Round 1 of 2");
    expect(within(second).getByText("Sits out").parentElement).toHaveTextContent("Sits out Gus Hart");
    // No Swiss standings beside them: each quad's places are its own.
    expect(screen.queryByRole("region", { name: "Standings so far" })).not.toBeInTheDocument();
  });

  it("shows each quad's final table once the night is closed, with who moves up and down", async () => {
    const final = [
      { userId: ana.userId, place: 1, gamePoints: 3, seasonPoints: 30, section: 1 },
      { userId: cal.userId, place: 2, gamePoints: 2, seasonPoints: 22, section: 1 },
      { userId: ben.userId, place: 3, gamePoints: 1, seasonPoints: 14, section: 1 },
      { userId: dee.userId, place: 4, gamePoints: 0, seasonPoints: 6, section: 1 },
      { userId: fay.userId, place: 1, gamePoints: 2, seasonPoints: 20, section: 2 },
      { userId: eve.userId, place: 2, gamePoints: 1, seasonPoints: 12, section: 2 },
      { userId: gus.userId, place: 3, gamePoints: 0, seasonPoints: 4, section: 2 },
    ];
    show(showing({ ...seated, night: { ...ladderNight, status: "closed" }, final }));
    expect(await screen.findByText("This meetup is over. Here is how each quad finished.")).toBeInTheDocument();
    expect(screen.getByText("Final tables")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Quad 1" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "1Ana Silva3Stays",
      "2Cal Reyes2Stays",
      "3Ben Okafor1Stays",
      "4Dee Marsh0Down",
    ]);
    expect(within(screen.getByRole("region", { name: "Quad 2" })).getAllByRole("listitem")[0]).toHaveTextContent("1Fay Lund2Up");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("a night in two rating sections on the big screen", () => {
  const split: Night = { ...night, splitRating: 1200 };
  const sections = [
    { number: 1, label: "Open" },
    { number: 2, label: "Under 1200" },
  ];
  // Ana 1400, Ben 1300 and Cal 1200 are Open; Dee 1100 and Eve 1000 are Under 1200.
  const sectionsBefore: Tonight = { night: split, attendees: everyone.map((who) => here(who)), rounds: [], final: null };
  const sectionsRound1: Round = {
    number: 1,
    boards: [
      board(1, ana, ben, { section: 1, result: "1-0", status: "final" }),
      board(2, dee, eve, { section: 2 }),
      board(3, cal, null, { section: 1, result: "+/-", status: "final" }),
    ],
  };
  const sectionsDuring: Tonight = { ...sectionsBefore, sections, rounds: [sectionsRound1] };
  const turnOnce = () => act(() => void vi.advanceTimersByTime(TURN_MS));

  it("shows who is checked in under each section in turn before round 1, by club rating against the split", async () => {
    vi.useFakeTimers();
    show(showing(sectionsBefore));
    await settle();
    expect(screen.getByText("Open · section 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Here · Open · 3" })).toBeInTheDocument();
    expect(listed("Here · Open").map((item) => item.textContent)).toEqual(["Ana Silva", "Ben Okafor", "Cal Reyes"]);

    turnOnce();
    expect(screen.getByText("Under 1200 · section 2 of 2")).toBeInTheDocument();
    expect(listed("Here · Under 1200").map((item) => item.textContent)).toEqual(["Dee Marsh", "Eve Quinn"]);
    expect(screen.queryByRole("region", { name: "Here · Open" })).not.toBeInTheDocument();

    // And round again.
    turnOnce();
    expect(screen.getByRole("region", { name: "Here · Open" })).toBeInTheDocument();
  });

  it("places a newcomer at the starting rating, a hidden rating by it where it can be read, and leaves the rest to round 1", async () => {
    vi.useFakeTimers();
    const newcomer: Attendee = { ...here(player("Gus Hart")), rating: null };
    const hiddenRead: Attendee = { ...here(player("Hal Moss")), rating: null, hiddenRating: 1500 };
    const hiddenUnread: Attendee = { ...here(player("Ida Penn")), rating: null, hiddenRating: null };
    show(showing({ ...sectionsBefore, attendees: [here(ana), newcomer, hiddenRead, hiddenUnread] }));
    await settle();
    expect(listed("Here · Open").map((item) => item.textContent)).toEqual(["Ana Silva", "Hal Moss"]);
    expect(screen.getByText("Placed at round 1").parentElement).toHaveTextContent("Placed at round 1 Ida Penn");
    turnOnce();
    expect(listed("Here · Under 1200").map((item) => item.textContent)).toEqual(["Gus Hart"]);
    expect(screen.getByText("Placed at round 1").parentElement).toHaveTextContent("Ida Penn");
  });

  it("says when nobody in a section is checked in yet", async () => {
    vi.useFakeTimers();
    show(showing({ ...sectionsBefore, attendees: [here(ana)] }));
    await settle();
    expect(screen.getByRole("heading", { level: 2, name: "Here · Open · 1" })).toBeInTheDocument();
    turnOnce();
    expect(screen.getByText("Nobody in Under 1200 is checked in yet.")).toBeInTheDocument();
  });

  it("shows each section in turn where its own night is: Open between rounds, Under 1200 still playing", async () => {
    vi.useFakeTimers();
    show(showing(sectionsDuring));
    await settle();
    expect(screen.getByText("Open · section 1 of 2")).toBeInTheDocument();
    // Open's round 1 is over, so it shows its standings, waiting for its own round 2.
    expect(screen.queryByRole("table", { name: "Round 1 pairings, Open" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Round 1 is over. Round 2 shows up here when it's paired.");
    expect(listed("Standings so far · Open").map((item) => item.textContent?.slice(0, 10))).toEqual(["1Ana Silva", "2Cal Reyes", "3Ben Okafo"]);
    expect(screen.queryByText("Dee Marsh")).not.toBeInTheDocument();

    turnOnce();
    expect(screen.getByText("Under 1200 · section 2 of 2")).toBeInTheDocument();
    expect(rowsOf(screen.getByRole("table", { name: "Round 1 pairings, Under 1200" }))).toEqual(["2Dee MarshEve QuinnStill playing"]);
    expect(listed("Standings so far · Under 1200")).toHaveLength(2);
    expect(screen.queryByText("Ana Silva")).not.toBeInTheDocument();

    turnOnce();
    expect(screen.getByText("Open · section 1 of 2")).toBeInTheDocument();
  });

  it("shows each section's final table in turn once the night is closed", async () => {
    vi.useFakeTimers();
    const final = [
      { userId: ana.userId, place: 1, gamePoints: 1, seasonPoints: 10, section: 1 },
      { userId: cal.userId, place: 2, gamePoints: 1, seasonPoints: 10, section: 1 },
      { userId: ben.userId, place: 3, gamePoints: 0, seasonPoints: 2, section: 1 },
      { userId: eve.userId, place: 1, gamePoints: 1, seasonPoints: 10, section: 2 },
      { userId: dee.userId, place: 2, gamePoints: 0, seasonPoints: 2, section: 2 },
    ];
    const over: Round = { ...sectionsRound1, boards: sectionsRound1.boards.map((b) => (b.board === 2 ? { ...b, result: "0-1" as const, status: "final" as const } : b)) };
    show(showing({ ...sectionsDuring, night: { ...split, status: "closed" }, rounds: [over], final }));
    await settle();
    expect(listed("Final table · Open").map((item) => item.textContent?.slice(0, 10))).toEqual(["1Ana Silva", "2Cal Reyes", "3Ben Okafo"]);
    turnOnce();
    expect(listed("Final table · Under 1200").map((item) => item.textContent?.slice(0, 10))).toEqual(["1Eve Quinn", "2Dee Marsh"]);
  });
});
