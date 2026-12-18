import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ByeRefusedError, type Board, type ByeRequest, type Night, type Round, type Tonight } from "../events/events";
import { AskForABye } from "./AskForABye";

const ME = "u-ellie";
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: null,
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
const player = (userId: string) => ({ userId, displayName: userId, rating: null });
const board = (n: number, white: string, black: string | null, result: Board["result"] = null): Board => ({
  board: n,
  gameId: `g-${n}-${white}`,
  white: player(white),
  black: black === null ? null : player(black),
  result,
  status: result === null ? "pending" : "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});

function tonight(more: { rounds?: Round[]; byeRequests?: ByeRequest[]; checkedIn?: boolean; status?: Night["status"] } = {}): Tonight {
  return {
    night: { ...night, status: more.status ?? "open" },
    attendees: [{ userId: ME, displayName: "Ellie Park", rating: null, signedUp: true, checkedIn: more.checkedIn ?? true }],
    rounds: more.rounds ?? [],
    final: null,
    byeRequests: more.byeRequests ?? [],
  };
}

/** The card, with a store whose writes the test lets finish, and a clock it moves. */
function show(initial: Tonight) {
  const state = { tonight: initial, clock: 1_000_000 };
  const requestBye = vi.fn<(eventId: string, userId: string, round: number) => Promise<void>>(() => Promise.resolve());
  const withdrawBye = vi.fn<(eventId: string, userId: string, round: number) => Promise<void>>(() => Promise.resolve());
  const view = render(<div />);
  const draw = () =>
    view.rerender(
      <AskForABye events={{ requestBye, withdrawBye }} tonight={state.tonight} userId={ME} reload={reload} now={() => state.clock} />,
    );
  // Looking again draws the card with whatever the night is now, as the screen does.
  const reload = vi.fn(() => {
    draw();
    return Promise.resolve();
  });
  draw();
  return { state, requestBye, withdrawBye, reload, draw };
}
const settle = () => act(() => Promise.resolve());
const tap = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const names = () => screen.queryAllByRole("button").map((b) => b.textContent);

describe("AskForABye (a zero-point bye, no limits)", () => {
  it("offers a quiet way to ask, then every round not yet paired, the last included", async () => {
    show(tonight({ rounds: [{ number: 1, boards: [board(1, ME, "u-bo")] }] }));
    expect(names()).toEqual(["I have to miss a round"]);
    await tap("I have to miss a round");
    expect(screen.getByText("Which round will you miss?")).toHaveFocus();
    expect(screen.getByText("You sit it out for no points, at the meetup or for the season. Come back for any round after it.")).toBeInTheDocument();
    expect(names()).toEqual(["Round 2", "Round 3", "Round 4", "Round 5", "Go back"]);
    await tap("Go back");
    expect(names()).toEqual(["I have to miss a round"]);
  });

  it("asks with one tap, then says so and offers to take it back, which is the undo", async () => {
    const card = show(tonight());
    await tap("I have to miss a round");
    card.requestBye.mockImplementation(() => {
      card.state.tonight = tonight({ byeRequests: [{ userId: ME, round: 3 }] });
      return Promise.resolve();
    });
    await tap("Round 3");
    expect(card.requestBye).toHaveBeenCalledWith("n1", ME, 3);
    expect(screen.getByRole("status")).toHaveTextContent("You're sitting out round 3, for no points.");
    expect(screen.getByText("You can take it back until round 3 is paired.")).toBeInTheDocument();
    // It appeared under the finger: a second tap a moment later is not taken as taking it back.
    expect(screen.getByRole("button", { name: "Take it back" })).toBeDisabled();
    card.state.clock += 2_000;
    card.draw();
    expect(screen.getByRole("button", { name: "Take it back" })).toBeEnabled();
    // And another round can be asked for too.
    expect(names()).toEqual(["Take it back", "I have to miss another round"]);
  });

  it("keeps more than one, each with its own Take it back", async () => {
    const card = show(tonight({ byeRequests: [{ userId: ME, round: 2 }, { userId: ME, round: 4 }] }));
    expect(screen.getByText("You're sitting out round 2, for no points.")).toBeInTheDocument();
    expect(screen.getByText("You're sitting out round 4, for no points.")).toBeInTheDocument();
    expect(names()).toEqual(["Take it back", "Take it back", "I have to miss another round"]);
    card.withdrawBye.mockImplementation(() => {
      card.state.tonight = tonight({ byeRequests: [{ userId: ME, round: 2 }] });
      return Promise.resolve();
    });
    await tap("Take it back: round 4");
    expect(card.withdrawBye).toHaveBeenCalledWith("n1", ME, 4);
    expect(screen.getByText("You'll play round 4 after all.")).toBeInTheDocument();
    expect(screen.getByText("You're sitting out round 2, for no points.")).toBeInTheDocument();
  });

  it("takes it back with one tap, and leaves Undo for a few seconds, which asks again", async () => {
    const card = show(tonight({ byeRequests: [{ userId: ME, round: 2 }] }));
    card.withdrawBye.mockImplementation(() => {
      card.state.tonight = tonight();
      return Promise.resolve();
    });
    await tap("Take it back");
    expect(card.withdrawBye).toHaveBeenCalledWith("n1", ME, 2);
    expect(screen.getByRole("status")).toHaveTextContent("You'll play round 2 after all.");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    card.state.clock += 2_000;
    card.draw();
    card.requestBye.mockImplementation(() => {
      card.state.tonight = tonight({ byeRequests: [{ userId: ME, round: 2 }] });
      return Promise.resolve();
    });
    await tap("Undo");
    expect(card.requestBye).toHaveBeenCalledWith("n1", ME, 2);
    expect(screen.getByRole("status")).toHaveTextContent("You're sitting out round 2");
  });

  it("lets Undo go after about ten seconds", async () => {
    const card = show(tonight({ byeRequests: [{ userId: ME, round: 2 }] }));
    card.withdrawBye.mockImplementation(() => {
      card.state.tonight = tonight();
      return Promise.resolve();
    });
    await tap("Take it back");
    card.state.clock += 10_000;
    card.draw();
    expect(names()).toEqual(["I have to miss a round"]);
  });

  it("says what a refusal means, in words, and shows the night as it is", async () => {
    const card = show(tonight());
    await tap("I have to miss a round");
    card.requestBye.mockImplementation(() => {
      card.state.tonight = tonight({ rounds: [{ number: 1, boards: [board(1, ME, "u-bo")] }, { number: 2, boards: [board(1, ME, "u-cy")] }] });
      return Promise.reject(new ByeRefusedError("round-paired", 2));
    });
    await tap("Round 2");
    expect(screen.getByRole("alert")).toHaveTextContent("Round 2 was paired before that got there, so it stands as paired.");
    expect(card.reload).toHaveBeenCalled();
  });

  it("says a lost connection is one", async () => {
    const card = show(tonight({ byeRequests: [{ userId: ME, round: 2 }] }));
    card.withdrawBye.mockRejectedValue(new Error("offline"));
    await tap("Take it back");
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    // Still there: nothing was taken back.
    expect(screen.getByRole("button", { name: "Take it back" })).toBeEnabled();
  });

  it("offers the rounds left late in the night too, and after a bye already sat out", async () => {
    const paired = (through: number) => Array.from({ length: through }, (_, i) => ({ number: i + 1, boards: [board(1, ME, "u-bo", "1-0")] }));
    show(tonight({ rounds: paired(3) }));
    await tap("I have to miss a round");
    expect(names()).toEqual(["Round 4", "Round 5", "Go back"]);
    const sat: Round = { number: 1, boards: [board(1, "u-bo", "u-cy"), board(2, ME, null, "1/2-1/2")] };
    cleanup();
    show(tonight({ rounds: [sat] }));
    expect(names()).toEqual(["I have to miss a round"]);
  });

  it("says nothing when every round is paired, or when the player is not checked in, or the night is not open", () => {
    const { draw, state } = show(tonight({ rounds: [1, 2, 3, 4, 5].map((number) => ({ number, boards: [board(1, ME, "u-bo", "1-0")] })) }));
    expect(names()).toEqual([]);
    state.tonight = tonight({ checkedIn: false });
    draw();
    expect(names()).toEqual([]);
    state.tonight = tonight({ status: "closed" });
    draw();
    expect(names()).toEqual([]);
  });

  it("does not count the odd-room bye against asking", () => {
    const odd: Round = { number: 1, boards: [board(1, "u-bo", "u-cy"), board(2, ME, null, "+/-")] };
    show(tonight({ rounds: [odd] }));
    expect(names()).toEqual(["I have to miss a round"]);
  });
});

// Each tap draws the card anew, and the keyboard dropped to the top of the page.
describe("where the keyboard goes after a tap on the bye card", () => {
  /** Taps a button the way a keyboard does: it has the focus first. */
  const press = async (name: string) => {
    const target = screen.getByRole("button", { name });
    target.focus();
    fireEvent.click(target);
    await settle();
  };

  it("goes to what the card says after asking, and after taking it back", async () => {
    const card = show(tonight());
    await press("I have to miss a round");
    card.requestBye.mockImplementation(() => {
      card.state.tonight = tonight({ byeRequests: [{ userId: ME, round: 3 }] });
      return Promise.resolve();
    });
    await press("Round 3");
    expect(screen.getByText("You're sitting out round 3, for no points.")).toHaveFocus();
    card.state.clock += 2_000;
    card.draw();
    card.withdrawBye.mockImplementation(() => {
      card.state.tonight = tonight();
      return Promise.resolve();
    });
    await press("Take it back");
    expect(screen.getByText("You'll play round 3 after all.")).toHaveFocus();
  });

  it("goes back to \"I have to miss a round\" after \"Go back\"", async () => {
    show(tonight());
    await press("I have to miss a round");
    await press("Go back");
    expect(screen.getByRole("button", { name: "I have to miss a round" })).toHaveFocus();
  });

  it("goes to the message when it didn't go through", async () => {
    const card = show(tonight({ byeRequests: [{ userId: ME, round: 2 }] }));
    card.withdrawBye.mockRejectedValue(new Error("offline"));
    await press("Take it back");
    expect(screen.getByRole("alert")).toHaveFocus();
  });
});
