import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Attendee, Board, ByeRequest, Round, Tonight } from "../../events/events";
import { sittingOutLine, type JustDone, type OrganizerNight, type Undoing } from "../../organize/organize";
import { SittingOut } from "./SittingOut";

const night: OrganizerNight = {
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
  seasonId: null,
};
const here = (userId: string, displayName: string): Attendee => ({ userId, displayName, rating: null, signedUp: true, checkedIn: true });
const ana = here("u-ana", "Ana Quill");
const bo = here("u-bo", "Bo Lane");
const cy = here("u-cy", "Cy Ito");
const board = (n: number, white: string, black: string | null, result: Board["result"]): Board => ({
  board: n,
  gameId: `g${n}`,
  white: { userId: white, displayName: white, rating: null },
  black: black === null ? null : { userId: black, displayName: black, rating: null },
  result,
  status: "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
const details = (byeRequests: ByeRequest[], rounds: Round[] = []): Tonight => ({
  night,
  attendees: [ana, bo, cy],
  rounds,
  final: null,
  byeRequests,
});

function show(tonight: Tonight, done: JustDone[] = [], armed = true) {
  const act = vi.fn<(name: string, run: () => Promise<unknown>, about?: string, done?: Omit<JustDone, "at">) => void>((_, run) => void run());
  const requestBye = vi.fn(() => Promise.resolve());
  const withdrawBye = vi.fn(() => Promise.resolve());
  const undo = vi.fn<Undoing["undo"]>((_, run) => void run());
  const undoing: Undoing = { done, armed: () => armed, undo };
  render(<SittingOut night={night} details={tonight} busy={null} act={act} events={{ requestBye, withdrawBye }} undoing={undoing} />);
  return { act, requestBye, withdrawBye, undo };
}

describe("sittingOutLine", () => {
  it("names who sits the next round out, for the line above Pair", () => {
    expect(sittingOutLine(details([]))).toBeNull();
    expect(sittingOutLine(details([{ userId: "u-ana", round: 1 }]))).toBe("Ana Quill sits round 1 out, for no points.");
    expect(sittingOutLine(details([{ userId: "u-ana", round: 1 }, { userId: "u-cy", round: 1 }, { userId: "u-bo", round: 3 }]))).toBe(
      "Ana Quill and Cy Ito sit round 1 out, for no points.",
    );
    // After round 1 is paired, its requests are history: the next round is 2.
    const paired: Round = { number: 1, boards: [board(1, "u-bo", "u-cy", "1-0"), board(2, "u-ana", null, "1/2-1/2")] };
    expect(sittingOutLine(details([{ userId: "u-ana", round: 1 }], [paired]))).toBeNull();
  });
});

describe("SittingOut", () => {
  it("lists who asked to sit out, the next round first, each with Take it back, which is one tap with Undo", () => {
    const { act, withdrawBye } = show(details([{ userId: "u-bo", round: 3 }, { userId: "u-ana", round: 1 }]));
    const rows = within(screen.getByRole("region", { name: "Asked to sit out" })).getAllByRole("listitem");
    expect(rows.map((row) => row.firstChild?.textContent)).toEqual(["Ana Quill, round 1", "Bo Lane, round 3"]);
    fireEvent.click(screen.getByRole("button", { name: "Take it back: Bo Lane's bye for round 3" }));
    expect(withdrawBye).toHaveBeenCalledWith("n1", "u-bo", 3);
    expect(act.mock.calls[0]![3]).toEqual({ key: "bye-u-bo:3", text: "Bo Lane plays round 3 after all.", detail: "out:3", name: "Bo Lane" });
  });

  it("gives someone in the room a bye: who, then which round, then one tap", () => {
    // Ana has round 2, and can be given another; Cy can be given any round, the last included.
    const { act, requestBye } = show(details([{ userId: "u-ana", round: 2 }]));
    const who = screen.getByLabelText("Give someone a bye");
    expect(within(who).getAllByRole("option").map((o) => o.textContent)).toEqual(["Who", "Ana Quill", "Bo Lane", "Cy Ito"]);
    const which = screen.getByLabelText("Which round");
    expect(which).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sit them out" })).toBeDisabled();
    fireEvent.change(who, { target: { value: "u-cy" } });
    expect(within(which).getAllByRole("option").map((o) => o.textContent)).toEqual(["Round", "Round 1", "Round 2", "Round 3", "Round 4", "Round 5"]);
    fireEvent.change(which, { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Sit them out" }));
    expect(requestBye).toHaveBeenCalledWith("n1", "u-cy", 4);
    expect(act.mock.calls[0]![3]).toEqual({ key: "bye-u-cy:4", text: "Cy Ito sits round 4 out.", detail: "in:4", name: "Cy Ito" });
  });

  it("shows the line for a tap just made where its row was, and Undo does the other write", () => {
    const given: JustDone = { key: "bye-u-cy:4", text: "Cy Ito sits round 4 out.", detail: "in:4", name: "Cy Ito", at: 0 };
    const { undo, withdrawBye } = show(details([{ userId: "u-cy", round: 4 }]), [given]);
    expect(screen.getByRole("status")).toHaveTextContent("Cy Ito sits round 4 out.");
    // The row it stands in for is not shown twice.
    expect(screen.queryByRole("button", { name: /Take it back: Cy Ito's bye/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalled();
    expect(withdrawBye).toHaveBeenCalledWith("n1", "u-cy", 4);
  });

  it("asks for the bye again when a take-back is undone", () => {
    const taken: JustDone = { key: "bye-u-bo:3", text: "Bo Lane plays round 3 after all.", detail: "out:3", name: "Bo Lane", at: 0 };
    const { requestBye } = show(details([]), [taken]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(requestBye).toHaveBeenCalledWith("n1", "u-bo", 3);
  });

  it("says when nobody has asked, and offers nothing once nobody can be given one", () => {
    show(details([]));
    expect(screen.getByText("Nobody has asked for a bye.")).toBeInTheDocument();
  });

  it("says a bye is worth no points, and can be asked for any round, as many as a player likes", () => {
    show(details([]));
    expect(
      screen.getByText("A bye asked for is worth no points. Players can ask for any round not yet paired, as many as they like, and take one back until its round is paired."),
    ).toBeInTheDocument();
  });

  it("gives a bye late in the night, the last round included", () => {
    const played = [1, 2, 3].map((number) => ({ number, boards: [board(1, "u-ana", "u-bo", "1-0")] }));
    const { requestBye } = show(details([], played));
    fireEvent.change(screen.getByLabelText("Give someone a bye"), { target: { value: "u-bo" } });
    expect(within(screen.getByLabelText("Which round")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Round", "Round 4", "Round 5"]);
    fireEvent.change(screen.getByLabelText("Which round"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Sit them out" }));
    expect(requestBye).toHaveBeenCalledWith("n1", "u-bo", 5);
  });

  it("keeps one player's two byes apart: a tap on one leaves the other's row", () => {
    const given: JustDone = { key: "bye-u-bo:4", text: "Bo Lane sits round 4 out.", detail: "in:4", name: "Bo Lane", at: 0 };
    show(details([{ userId: "u-bo", round: 2 }, { userId: "u-bo", round: 4 }]), [given]);
    expect(screen.getByRole("button", { name: "Take it back: Bo Lane's bye for round 2" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take it back: Bo Lane's bye for round 4" })).toBeNull();
  });

  it("is not there at all when nobody has asked and no round is left for one", () => {
    const played = [1, 2, 3, 4, 5].map((number) => ({ number, boards: [board(1, "u-ana", "u-bo", "1-0")] }));
    show(details([], played));
    expect(screen.queryByRole("region", { name: "Asked to sit out" })).toBeNull();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});
