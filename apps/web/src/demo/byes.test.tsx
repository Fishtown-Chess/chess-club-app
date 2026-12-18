// Requested byes in the demo: the made-up backend keeps the rules the
// database keeps, pairs with them through the same rules code, and the screens show them.
import { act, configure, fireEvent, getConfig, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { App } from "../App";
import { ByeRefusedError } from "../events/events";
import { DemoBar } from "./DemoBar";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID } from "./demo-night";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}
const demoOn = () => demoBackend(fakeStorage(), 0);
const seat = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ELLIE = seat(20);
const DMITRI = seat(3);

beforeEach(() => window.sessionStorage.clear());

describe("requested byes in the demo backend", () => {
  it("lets a player ask for themselves once checked in, and an organizer for anyone, by the database's rules", async () => {
    const { events, functions, demo } = demoOn();
    demo.signInAs("player");
    const refused = await events!.requestBye!(DEMO_NIGHT_ID, ELLIE, 2).catch((error: unknown) => error);
    expect((refused as ByeRefusedError).reason).toBe("not-checked-in");
    await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
    await events!.requestBye!(DEMO_NIGHT_ID, ELLIE, 2);
    // Asking again is no second request; another round is fine: there is no one-a-night limit.
    await events!.requestBye!(DEMO_NIGHT_ID, ELLIE, 2);
    await events!.requestBye!(DEMO_NIGHT_ID, ELLIE, 3);
    expect(((await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 2).catch((e: unknown) => e)) as Error).message).toMatch(/Only an organizer/);
    demo.signInAs("organizer");
    expect(((await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 6).catch((e: unknown) => e)) as ByeRefusedError).reason).toBe("not-a-bye-round");
    await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 1);
    const status = await functions!.nightStatus(DEMO_NIGHT_ID);
    // Six checked in, Dmitri sitting round 1 out: five playing, so a bye is named, and it is not his.
    expect(status).toMatchObject({ checkedIn: 6, canPair: true, byeRequests: [{ player: DMITRI, round: 1 }, { player: ELLIE, round: 2 }, { player: ELLIE, round: 3 }] });
    expect(status.nextBye).not.toBeNull();
    expect(status.nextBye).not.toBe(DMITRI);
    // A round robin would fit six, but not while a bye is standing.
    expect(status.roundRobin).toEqual({ state: "not-offered", reason: "bye-requested", requested: [seat(3), ELLIE] });
  });

  it("lets a player ask late in the night too, the last round included", async () => {
    const { events, functions, demo } = demoOn();
    demo.signInAs("player");
    await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
    demo.signInAs("organizer");
    for (const round of [1, 2, 3]) {
      await functions!.pairRound(DEMO_NIGHT_ID, round);
      demo.playRoundOut();
    }
    // Round 3 of five is paired: Ellie asks for rounds 4 and 5 herself.
    demo.signInAs("player");
    await events!.requestBye!(DEMO_NIGHT_ID, ELLIE, 4);
    await events!.requestBye!(DEMO_NIGHT_ID, ELLIE, 5);
    demo.signInAs("organizer");
    expect((await functions!.nightStatus(DEMO_NIGHT_ID)).byeRequests).toEqual([{ player: ELLIE, round: 4 }, { player: ELLIE, round: 5 }]);
  });

  it("pairs round 1 with the requests, gives each a board of their own, and keeps them when the round is taken back", async () => {
    const { events, functions, demo } = demoOn();
    demo.signInAs("organizer");
    await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 1);
    const paired = await functions!.pairRound(DEMO_NIGHT_ID, 1);
    // Five in the room, one sitting out: two boards, no odd-room bye, and Dmitri's half point.
    expect(paired.round.boards.map((board) => [board.board, board.bye, board.requested])).toEqual([
      [1, false, false],
      [2, false, false],
      [3, true, true],
    ]);
    expect(paired.round.boards[2]!.whiteId).toBe(DMITRI);
    // Too late to take it back now.
    expect(((await events!.withdrawBye!(DEMO_NIGHT_ID, DMITRI, 1).catch((e: unknown) => e)) as ByeRefusedError).reason).toBe("round-paired");
    await functions!.unpairRound(DEMO_NIGHT_ID, 1);
    const again = await functions!.pairRound(DEMO_NIGHT_ID, 1);
    expect(again.round.boards.map((board) => board.whiteId)).toEqual(paired.round.boards.map((board) => board.whiteId));
    // The table counts it as a half, and closing the night does too.
    demo.playRoundOut();
    const closed = await functions!.closeNight(DEMO_NIGHT_ID);
    expect(closed.results.find((result) => result.userId === DMITRI)).toBeUndefined();
    const night = (await events!.loadNight(DEMO_NIGHT_ID))!;
    expect(night.rounds[0]!.boards[2]).toMatchObject({ black: null, result: "1/2-1/2", status: "final" });
  });

  it("takes a request with the check-in, and a new evening starts with none", async () => {
    const { events, functions, demo } = demoOn();
    demo.signInAs("organizer");
    await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 3);
    await events!.undoCheckIn(DEMO_NIGHT_ID, DMITRI);
    expect((await functions!.nightStatus(DEMO_NIGHT_ID)).byeRequests).toEqual([]);
    await events!.checkIn(DEMO_NIGHT_ID, DMITRI);
    await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 3);
    await events!.withdrawBye!(DEMO_NIGHT_ID, DMITRI, 3);
    await events!.withdrawBye!(DEMO_NIGHT_ID, DMITRI, 3);
    await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 4);
    demo.setNight("before");
    demo.setNight("open");
    expect((await functions!.nightStatus(DEMO_NIGHT_ID)).byeRequests).toEqual([]);
  });

  it("refuses a round robin while a bye is standing, in the words pair-round uses", async () => {
    const { events, functions, demo } = demoOn();
    demo.signInAs("organizer");
    await events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 3);
    const refused = await functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true }).catch((error: unknown) => error);
    expect((refused as Error).message).toBe(
      "Round 1 cannot be paired: a round robin needs everyone every round, and someone here has asked to sit a round out. Take the bye back first.",
    );
  });
});

describe("requested byes on the demo's screens", { timeout: 20_000 }, () => {
  // The whole app on the demo backend, as a preview runs it, as in demo-app.test.tsx: slow drawing,
  // not a race. With the machine five times over-full the first walk here ran past a test's five
  // seconds, and its first screen past findBy's one second. These walks get the time that takes.
  const findByWaits = getConfig().asyncUtilTimeout;
  beforeAll(() => configure({ asyncUtilTimeout: 5_000 }));
  afterAll(() => configure({ asyncUtilTimeout: findByWaits }));

  function preview() {
    const { demo, ...backend } = demoBackend(fakeStorage(), 0);
    render(
      <>
        <MemoryRouter initialEntries={["/"]}>
          <App {...backend} />
        </MemoryRouter>
        <DemoBar demo={demo} reload={() => {}} />
      </>,
    );
    return { demo, backend };
  }

  it("lets the player ask for a round, shows it waiting, and shows the bye on their card once paired", async () => {
    const { demo } = preview();
    act(() => demo.signInAs("player"));
    fireEvent.click(await screen.findByRole("button", { name: "Check in" }));
    fireEvent.click(await screen.findByRole("button", { name: "I have to miss a round" }));
    fireEvent.click(await screen.findByRole("button", { name: "Round 1" }));
    expect(await screen.findByText("You're sitting out round 1, for no points.")).toBeInTheDocument();
    act(() => demo.pairNextRound());
    const card = await screen.findByRole("status", { name: "Your game" });
    expect(within(card).getByText("Bye")).toBeInTheDocument();
    expect(within(card).getByText("You asked to sit this round out, so there are no points for it.")).toBeInTheDocument();
    // On the boards list too, for everyone to see.
    const boards = screen.getByRole("region", { name: "Round 1" });
    expect(within(boards).getByText("Asked to sit this round out")).toBeInTheDocument();
    expect(within(boards).getByText("Sat out")).toBeInTheDocument();
  });

  it("shows the organizer who sits the next round out, before the tap", async () => {
    const { demo, ...backend } = demoBackend(fakeStorage(), 0);
    demo.signInAs("organizer");
    await backend.events!.requestBye!(DEMO_NIGHT_ID, DMITRI, 1);
    render(
      <MemoryRouter initialEntries={[`/organize/nights/${DEMO_NIGHT_ID}`]}>
        <App {...backend} />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Dmitri Volkov sits round 1 out, for no points\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Take it back: Dmitri Volkov's bye for round 1" })).toBeInTheDocument();
  });
});
