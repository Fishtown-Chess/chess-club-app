import { organizerChange, SLIP_PUT_RIGHT_MS, type ResultState, type StaffMove } from "./organizer-change";

// An organizer's change to a result its players had arrived with no word of why.

const pending: ResultState = { result: null, status: "pending" };
const reported = (result: ResultState["result"]): ResultState => ({ result, status: "submitted" });
const disputed = (result: ResultState["result"]): ResultState => ({ result, status: "flagged" });
const final = (result: ResultState["result"]): ResultState => ({ result, status: "final" });

/** Changes a second apart from 8:00 PM, or `gap` milliseconds apart. */
function moves(steps: [ResultState, ResultState][], gap = 1_000): StaffMove[] {
  const start = Date.parse("2026-11-20T01:00:00Z");
  return steps.map(([before, after], index) => ({ at: new Date(start + index * gap).toISOString(), before, after }));
}

describe("what a game's players are told an organizer did", () => {
  it("is nothing when no organizer touched the game", () => {
    expect(organizerChange([], final("1-0"))).toBeNull();
    expect(organizerChange([], pending)).toBeNull();
  });

  it("says a final result was changed, and from what", () => {
    expect(organizerChange(moves([[final("1-0"), final("1/2-1/2")]]), final("1/2-1/2"))).toEqual({ kind: "changed", from: "1-0" });
    // A forfeit counts as a result too.
    expect(organizerChange(moves([[final("+/-"), final("0-1")]]), final("0-1"))).toEqual({ kind: "changed", from: "+/-" });
  });

  it("says a reported result was changed before it stood", () => {
    expect(organizerChange(moves([[reported("1-0"), final("0-1")]]), final("0-1"))).toEqual({ kind: "changed", from: "1-0" });
  });

  it("says nothing of a report made final as it was, by pairing or closing", () => {
    expect(organizerChange(moves([[reported("1-0"), final("1-0")]]), final("1-0"))).toBeNull();
  });

  it("says a result was sent back to no result, a disputed one too", () => {
    expect(organizerChange(moves([[final("1-0"), pending]]), pending)).toEqual({ kind: "sent-back", from: "1-0" });
    expect(organizerChange(moves([[reported("0-1"), pending]]), pending)).toEqual({ kind: "sent-back", from: "0-1" });
    expect(organizerChange(moves([[disputed("1-0"), pending]]), pending)).toEqual({ kind: "sent-back", from: "1-0" });
  });

  it("tells a result sent back and then given another as one change", () => {
    const steps = moves([
      [final("1-0"), pending],
      [pending, final("1/2-1/2")],
    ]);
    expect(organizerChange(steps, final("1/2-1/2"))).toEqual({ kind: "changed", from: "1-0" });
    // Given the same one back: nothing changed after all.
    const back = moves([
      [final("1-0"), pending],
      [pending, final("1-0")],
    ]);
    expect(organizerChange(back, final("1-0"))).toBeNull();
  });

  it("says nothing of an organizer's first result, a dispute settled or a claim upheld", () => {
    // A table with no phone, or a no-show claim upheld: the game had no result.
    expect(organizerChange(moves([[pending, final("1-0")]]), final("1-0"))).toBeNull();
    expect(organizerChange(moves([[pending, final("+/-")]]), final("+/-"))).toBeNull();
    // The card said an organizer would sort the dispute out.
    expect(organizerChange(moves([[disputed("1-0"), final("0-1")]]), final("0-1"))).toBeNull();
  });

  it("says a later correction of a settled dispute", () => {
    const steps = moves([
      [disputed("1-0"), final("0-1")],
      [final("0-1"), final("1/2-1/2")],
    ]);
    expect(organizerChange(steps, final("1/2-1/2"))).toEqual({ kind: "changed", from: "0-1" });
  });

  it("says a correction of an organizer's own result, once it has stood a while", () => {
    const steps = moves(
      [
        [pending, final("1-0")],
        [final("1-0"), final("0-1")],
      ],
      30 * 60_000,
    );
    expect(organizerChange(steps, final("0-1"))).toEqual({ kind: "changed", from: "1-0" });
  });

  it("says nothing of a first result taken back at once with Undo, and nothing of the slip after it", () => {
    const undone = moves([
      [pending, final("1-0")],
      [final("1-0"), pending],
    ]);
    expect(organizerChange(undone, pending)).toBeNull();
    // Then the right one: the organizer's first result, as far as the players are concerned.
    const righted = moves([
      [pending, final("1-0")],
      [final("1-0"), pending],
      [pending, final("1/2-1/2")],
    ]);
    expect(organizerChange(righted, final("1/2-1/2"))).toBeNull();
    // A slip on top of a result sent back leaves the sending back.
    const onTop = moves([
      [final("1-0"), pending],
      [pending, final("0-1")],
      [final("0-1"), pending],
    ]);
    expect(organizerChange(onTop, pending)).toEqual({ kind: "sent-back", from: "1-0" });
  });

  it("says a first result taken back later than that was sent back", () => {
    const late = moves(
      [
        [pending, final("1-0")],
        [final("1-0"), pending],
      ],
      SLIP_PUT_RIGHT_MS + 1_000,
    );
    expect(organizerChange(late, pending)).toEqual({ kind: "sent-back", from: "1-0" });
  });

  it("says nothing once the game has moved on from the change", () => {
    // Sent back, then reported again by a player, and then standing by itself: no organizer did those.
    const sentBack = moves([[final("1-0"), pending]]);
    expect(organizerChange(sentBack, reported("0-1"))).toBeNull();
    expect(organizerChange(sentBack, final("0-1"))).toBeNull();
    // Sent back, reported again, and made final as reported by pairing: the last change says nothing.
    const thenPaired = moves([
      [final("1-0"), pending],
      [reported("0-1"), final("0-1")],
    ]);
    expect(organizerChange(thenPaired, final("0-1"))).toBeNull();
  });

  it("goes by the latest change, and ignores one that leaves the result as it was", () => {
    const steps = moves([
      [final("1-0"), final("0-1")],
      [final("0-1"), final("1/2-1/2")],
      // A player's account removed: the game's row changes, its result does not.
      [final("1/2-1/2"), final("1/2-1/2")],
    ]);
    expect(organizerChange(steps, final("1/2-1/2"))).toEqual({ kind: "changed", from: "0-1" });
  });
});
