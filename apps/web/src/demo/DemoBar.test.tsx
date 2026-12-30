import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { DemoBar, EXPIRED_LINK } from "./DemoBar";
import { demoBackend } from "./demo";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

function show() {
  const { demo, signIn, events } = demoBackend(fakeStorage(), 0);
  const reload = vi.fn<(address?: string) => void>();
  const view = render(<DemoBar demo={demo} reload={reload} />);
  const bar = within(screen.getByRole("complementary", { name: "Demo controls" }));
  return { demo, signIn: signIn!, events: events!, reload, bar, view };
}

describe("the demo bar", () => {
  it("says plainly that nothing here is real", () => {
    const { bar } = show();
    expect(bar.getByText(/Made-up people\. Nothing is sent or saved\./)).toBeInTheDocument();
  });

  it("switches who the app is looked at as", () => {
    const { demo, bar } = show();
    const view = bar.getByLabelText<HTMLSelectElement>("View as");
    expect(view).toHaveValue("out");
    expect([...view.options].map((option) => option.text)).toEqual([
      "Signed out",
      "New player, no name yet",
      "New player, signed up with Google",
      "Player",
      "Organizer",
      "Admin",
    ]);

    fireEvent.change(view, { target: { value: "admin" } });
    expect(demo.get().signedInAs).toBe("admin");
    expect(view).toHaveValue("admin");

    fireEvent.change(view, { target: { value: "out" } });
    expect(demo.get().signedInAs).toBeNull();
  });

  it("moves the made-up night through its evening", () => {
    const { demo, bar } = show();
    const night = bar.getByLabelText<HTMLSelectElement>("Meetup");
    expect(night).toHaveValue("open");
    expect([...night.options].map((option) => option.text)).toEqual([
      "No meetup planned",
      "Check-in not open yet",
      "Check-in open",
      "Check-in closed",
      "Meetup cancelled",
    ]);

    fireEvent.change(night, { target: { value: "closed" } });
    expect(demo.get().night).toBe("closed");
    expect(night).toHaveValue("closed");
  });

  // So the card before check-in can be seen on a full night, one with room, and one with no limit.
  it("sets the night's limit as an organizer would, and moves the waitlist into the room it makes", async () => {
    const { demo, events, bar } = show();
    const spaces = bar.getByLabelText<HTMLSelectElement>("Spaces");
    expect(spaces).toHaveValue("20");
    expect([...spaces.options].map((option) => option.text)).toEqual(["20 spaces, full", "30 spaces, room for more", "No limit"]);

    act(() => void fireEvent.change(spaces, { target: { value: "30" } }));
    expect(demo.get().spaces).toBe(30);
    const roomier = (await events.loadTonight(new Date()))!;
    expect(roomier.spaces).toMatchObject({ limit: 30, taken: 23, waiting: [] });

    act(() => void fireEvent.change(spaces, { target: { value: "none" } }));
    expect(demo.get().spaces).toBeNull();
    expect((await events.loadTonight(new Date()))!.spaces).toBeUndefined();
    expect(spaces).toHaveValue("none");
  });

  it("follows a sign-in that happens in the app", async () => {
    const { signIn, bar } = show();
    await signIn.signInWithGoogle();
    expect(await bar.findByDisplayValue("New player, signed up with Google")).toBeInTheDocument();
  });

  it("offers to open the email link only once a link has been asked for", async () => {
    const { demo, signIn, bar } = show();
    expect(bar.queryByRole("button", { name: "Open the email link" })).toBeNull();

    await signIn.sendMagicLink("rosa@example.com");
    fireEvent.click(await bar.findByRole("button", { name: "Open the email link" }));
    expect(demo.get()).toMatchObject({ signedInAs: "new", linkWaitingFor: null });
    expect(bar.queryByRole("button", { name: "Open the email link" })).toBeNull();
  });

  it("shows the code in the pretend email once a link has been asked for, and not after", async () => {
    const { demo, signIn, bar } = show();
    expect(bar.queryByText(/Code in the email/)).toBeNull();

    await signIn.sendMagicLink("rosa@example.com");
    const code = demo.get().codeWaiting!;
    expect(code).toMatch(/^\d{6}$/);
    expect(await bar.findByText(code)).toBeInTheDocument();

    await act(() => signIn.verifyEmailCode("rosa@example.com", code));
    expect(bar.queryByText(/Code in the email/)).toBeNull();
  });

  it("opens last season's page, where its trophies are awarded, for anyone signed in", () => {
    const { demo, reload, bar } = show();
    expect(bar.queryByRole("button", { name: "Open last season" })).toBeNull();
    act(() => demo.signInAs("organizer"));
    fireEvent.click(bar.getByRole("button", { name: "Open last season" }));
    expect(reload).toHaveBeenCalledExactlyOnceWith("/season/b0000000-0000-4000-8000-000000000002");
  });

  it("switches Google off and on, and loads the page again so the sign-in screen asks afresh", () => {
    const { demo, reload, bar } = show();
    fireEvent.click(bar.getByRole("button", { name: "Switch Google off" }));
    expect(demo.get().googleOn).toBe(false);
    expect(reload).toHaveBeenCalledExactlyOnceWith();

    fireEvent.click(bar.getByRole("button", { name: "Switch Google on" }));
    expect(demo.get().googleOn).toBe(true);
  });

  it("shows what a used or expired link looks like: signs out and loads the address Supabase would send", () => {
    const { demo, reload, bar } = show();
    demo.signInAs("admin");
    fireEvent.click(bar.getByRole("button", { name: "Try an expired link" }));
    expect(demo.get().signedInAs).toBeNull();
    expect(reload).toHaveBeenCalledOnce();
    expect(reload.mock.calls[0]![0]).toMatch(/^\/\?demo=\d+#/);
    expect(reload.mock.calls[0]![0]!.endsWith(EXPIRED_LINK)).toBe(true);
  });

  it("keeps room under the page for itself, however tall it is, and gives it back when it goes", () => {
    // jsdom has no ResizeObserver and no layout, so stand in for both.
    const observed: Element[] = [];
    let resized: () => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe(element: Element) {
          observed.push(element);
        }
        disconnect() {
          observed.length = 0;
        }
      },
    );
    let height = 182;
    const offsetHeight = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);

    const { view } = show();
    expect(observed).toHaveLength(1);
    expect(document.body.style.paddingBottom).toBe("182px");

    // A narrow phone wraps the rows and the strip grows.
    height = 226;
    resized();
    expect(document.body.style.paddingBottom).toBe("226px");

    view.unmount();
    expect(document.body.style.paddingBottom).toBe("");
    expect(observed).toHaveLength(0);
    offsetHeight.mockRestore();
    vi.unstubAllGlobals();
  });

  it("pairs the next round and plays it out, one button at a time", () => {
    const { demo, bar } = show();
    fireEvent.click(bar.getByRole("button", { name: "Pair round 1" }));
    expect(demo.get().roundToPlay).toBe(1);
    expect(bar.queryByRole("button", { name: /Pair round/ })).toBeNull();
    fireEvent.click(bar.getByRole("button", { name: "Play round 1 out" }));
    expect(bar.getByRole("button", { name: "Pair round 2" })).toBeInTheDocument();
    expect(bar.queryByRole("button", { name: /Play round/ })).toBeNull();
  });

  it("has the room report the boards nobody has, so their results wait out the window", () => {
    const { demo, bar } = show();
    expect(bar.queryByRole("button", { name: "The room reports" })).toBeNull();
    fireEvent.click(bar.getByRole("button", { name: "Pair round 1" }));
    fireEvent.click(bar.getByRole("button", { name: "The room reports" }));
    // Every board is reported and none is final: the round is over, and still to play out.
    expect(demo.get()).toMatchObject({ roomCanReport: false, roundToPlay: null });
    expect(bar.queryByRole("button", { name: "The room reports" })).toBeNull();
    expect(bar.getByRole("button", { name: "Pair round 2" })).toBeInTheDocument();
  });

  it("closes the night once every game of it is settled", () => {
    const { demo, bar } = show();
    expect(bar.queryByRole("button", { name: "Close the meetup" })).toBeNull();
    fireEvent.click(bar.getByRole("button", { name: "Pair round 1" }));
    expect(bar.queryByRole("button", { name: "Close the meetup" })).toBeNull();
    fireEvent.click(bar.getByRole("button", { name: "Play round 1 out" }));
    fireEvent.click(bar.getByRole("button", { name: "Close the meetup" }));
    expect(demo.get()).toMatchObject({ canClose: false, nextRound: null });
    expect(bar.queryByRole("button", { name: "Close the meetup" })).toBeNull();
  });

  it("offers no round to pair when nobody is in the room", () => {
    const { demo, bar } = show();
    fireEvent.change(bar.getByLabelText("Meetup"), { target: { value: "before" } });
    expect(demo.get().nextRound).toBeNull();
    expect(bar.queryByRole("button", { name: /Pair round/ })).toBeNull();
  });

  describe("the viewer's made-up opponent", () => {
    const ELLIE = "a0000000-0000-4000-8000-000000000020";
    /** Ellie checked in and round 1 paired, so she has a board and an opponent. */
    async function ellieOnABoard() {
      const shown = show();
      act(() => shown.demo.signInAs("player"));
      await act(() => shown.events.checkIn("c0000000-0000-4000-8000-000000000002", ELLIE));
      fireEvent.click(shown.bar.getByRole("button", { name: "Pair round 1" }));
      const tonight = await shown.events.loadTonight(new Date());
      const hers = tonight!.rounds[0]!.boards.find((b) => b.white.userId === ELLIE || b.black?.userId === ELLIE)!;
      return { ...shown, gameId: hers.gameId };
    }
    const opponentRow = (bar: ReturnType<typeof show>["bar"]) => bar.getByRole("group", { name: /^Your opponent, / });

    it("is not there until the viewer has a game", () => {
      const { bar } = show();
      expect(bar.queryByRole("group", { name: /^Your opponent/ })).toBeNull();
    });

    it("reports first, or arms a report that lands a moment before the viewer's", async () => {
      const { demo, bar } = await ellieOnABoard();
      const row = within(opponentRow(bar));
      const race = row.getByRole("button", { name: "Reports when you do" });
      expect(race).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(race);
      expect(race).toHaveAttribute("aria-pressed", "true");
      expect(demo.get().opponent?.racing).toBe(true);
      fireEvent.click(row.getByRole("button", { name: "Reports first" }));
      // Reported, and final at once: all the opponent can do now is say it's wrong.
      const after = within(opponentRow(bar));
      expect(after.getAllByRole("button").map((button) => button.textContent)).toEqual(["Disputes"]);
    });

    it("disputes what the viewer reported, which still counts, and has nothing to let stand", async () => {
      const { demo, bar, events, gameId } = await ellieOnABoard();
      await act(() => events.reportResult(gameId, ELLIE, "1-0"));
      const row = within(opponentRow(bar));
      expect(row.queryByRole("button", { name: "Reports first" })).toBeNull();
      expect(row.queryByRole("button", { name: "Lets it stand" })).toBeNull();
      expect(row.queryByRole("button", { name: "Confirms" })).toBeNull();
      fireEvent.click(row.getByRole("button", { name: "Disputes" }));
      expect(demo.get().opponent).toBeNull();
      const tonight = await events.loadTonight(new Date());
      expect(tonight!.rounds[0]!.boards.find((board) => board.gameId === gameId)).toMatchObject({ result: "1-0", status: "final" });
    });
  });

  // The club raising the version of the rules and terms, which the demo cannot do by itself.
  it("asks the viewer to agree to the rules and terms again, once they have agreed", () => {
    const { demo, bar } = show();
    expect(bar.queryByRole("button", { name: "Ask me to agree again" })).toBeNull();
    act(() => demo.signInAs("player"));
    fireEvent.click(bar.getByRole("button", { name: "Ask me to agree again" }));
    expect(demo.get().canAskAboutTerms).toBe(false);
    expect(bar.queryByRole("button", { name: "Ask me to agree again" })).toBeNull();
  });

  it("lets an admin take the organizer's role while the organizer looks, once", () => {
    const { demo, bar } = show();
    expect(bar.queryByRole("button", { name: "An admin makes me a player" })).toBeNull();
    act(() => demo.signInAs("organizer"));
    fireEvent.click(bar.getByRole("button", { name: "An admin makes me a player" }));
    expect(demo.get().canTakeMyRole).toBe(false);
    expect(bar.queryByRole("button", { name: "An admin makes me a player" })).toBeNull();
  });
});

describe("the demo bar's casual meetup", () => {
  const NOW = new Date();
  const button = (bar: ReturnType<typeof show>["bar"], name: string | RegExp) => bar.getByRole("button", { name });

  it("makes tonight a casual meetup with nothing paired, and a Swiss one again", async () => {
    const { bar, demo, events } = show();
    act(() => demo.signInAs("player"));
    fireEvent.click(button(bar, "Make it a social meetup"));
    expect(demo.get()).toMatchObject({ casual: true, ladder: false, night: "open", lateArrival: null });
    const tonight = (await events.loadTonight(NOW))!;
    expect(tonight.night.format).toBe("casual");
    expect(tonight.night.name).toBe("Social meetup");
    expect(tonight.rounds).toEqual([]);
    // A casual meetup is not also a Ladder one: that button goes while it is casual.
    expect(bar.queryByRole("button", { name: "Make it a Ladder meetup" })).not.toBeInTheDocument();

    fireEvent.click(button(bar, "Make it a Swiss meetup"));
    expect(demo.get()).toMatchObject({ casual: false, casualCanStart: false, lateArrival: null });
    expect((await events.loadTonight(NOW))!.night.format).toBe("swiss");
    expect(button(bar, "Make it a Ladder meetup")).toBeInTheDocument();
  });

  it("starts it for whoever is in, then pairs each late arrival with whoever has no board", async () => {
    const { bar, demo, events } = show();
    act(() => demo.signInAs("player"));
    fireEvent.click(button(bar, "Make it a social meetup"));
    // Nobody arrives late before the start: there is nothing to be late for.
    expect(bar.queryByRole("button", { name: /arrives late$/ })).not.toBeInTheDocument();

    fireEvent.click(button(bar, "Start the meetup"));
    const start = (await events.loadTonight(NOW))!;
    expect(start.rounds).toHaveLength(1);
    expect(bar.queryByRole("button", { name: "Start the meetup" })).not.toBeInTheDocument();
    // Nothing to report, play out or close on a casual meetup: those buttons are a Swiss night's.
    expect(demo.get()).toMatchObject({ nextRound: null, roundToPlay: null, roomCanReport: false, canClose: false, opponent: null });
    expect(bar.queryByRole("button", { name: /^Play round/ })).not.toBeInTheDocument();
    const here = (tonight: typeof start) => tonight.attendees.filter((person) => person.checkedIn).length;

    // The button names who walks in. Two arrivals make one more board, whether or not the start left someone waiting.
    const first = demo.get().lateArrival!;
    fireEvent.click(button(bar, `${first} arrives late`));
    const one = (await events.loadTonight(NOW))!;
    expect(one.attendees.find((person) => person.displayName === first)?.checkedIn).toBe(true);
    expect(here(one)).toBe(here(start) + 1);
    fireEvent.click(button(bar, /arrives late$/));
    const two = (await events.loadTonight(NOW))!;
    expect(two.rounds[0]!.boards).toHaveLength(start.rounds[0]!.boards.length + 1);
    expect(two.rounds[0]!.boards.slice(0, start.rounds[0]!.boards.length)).toEqual(start.rounds[0]!.boards);
    const seated = two.rounds[0]!.boards.flatMap((board) => [board.white.userId, board.black!.userId]);
    expect(new Set(seated).size).toBe(seated.length);
  });
});

describe("the demo bar's meetup that keeps finding games", () => {
  const NOW = new Date();
  const button = (bar: ReturnType<typeof show>["bar"], name: string | RegExp) => bar.getByRole("button", { name });

  it("offers a board count on a casual meetup, until it starts", async () => {
    const { bar, demo, events } = show();
    act(() => demo.signInAs("player"));
    expect(bar.queryByLabelText("Boards")).not.toBeInTheDocument();
    fireEvent.click(button(bar, "Make it a social meetup"));
    const boards = bar.getByLabelText<HTMLSelectElement>("Boards");
    expect(boards).toHaveValue("none");
    expect([...boards.options].map((option) => option.text)).toEqual(["Pairs once", "2 boards, a full room", "12 boards, room to spare"]);

    fireEvent.change(boards, { target: { value: "2" } });
    expect(demo.get().boards).toBe(2);
    expect((await events.loadTonight(NOW))!.night.boards).toBe(2);

    fireEvent.click(button(bar, "Start the meetup"));
    expect(bar.getByLabelText("Boards")).toBeDisabled();
    expect(bar.getByLabelText("Boards")).toHaveValue("2");
  });

  it("has someone ask for a game and a game end, only at a meetup that finds games", async () => {
    const { bar, demo, events } = show();
    act(() => demo.signInAs("player"));
    fireEvent.click(button(bar, "Make it a social meetup"));
    fireEvent.click(button(bar, "Start the meetup"));
    // Paired once, with no board count: nothing more for the strip to move.
    expect(bar.queryByRole("button", { name: "Someone wants a game" })).not.toBeInTheDocument();
    expect(bar.queryByRole("button", { name: "A game ends" })).not.toBeInTheDocument();

    fireEvent.click(button(bar, "Make it a Swiss meetup"));
    fireEvent.click(button(bar, "Make it a social meetup"));
    fireEvent.change(bar.getByLabelText("Boards"), { target: { value: "2" } });
    fireEvent.click(button(bar, "Start the meetup"));
    // Five are in: two games on two boards, and one next in line.
    const start = (await events.loadTonight(NOW))!;
    expect(start.rounds[0]!.boards).toHaveLength(2);
    expect(start.looking).toHaveLength(1);

    fireEvent.click(button(bar, "A game ends"));
    const ended = (await events.loadTonight(NOW))!;
    // Its board went to the one in line, who waits there for the next person.
    expect(ended.rounds[0]!.boards).toHaveLength(1);
    expect(ended.looking).toEqual([expect.objectContaining({ board: expect.any(Number) as number })]);

    fireEvent.click(button(bar, "Someone wants a game"));
    const asked = (await events.loadTonight(NOW))!;
    expect(asked.rounds[0]!.boards).toHaveLength(2);
    expect(asked.looking).toEqual([]);
  });
});
